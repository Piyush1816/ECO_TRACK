import { Type } from '@google/genai';
import { PICKUP_STATUSES, ROLES } from '../../utils/constants.js';
import { calculateHaversineDistanceKm } from '../../utils/geo.js';
import { AGENT_IDS } from '../agentRegistry.js';
import { validateAndNormalizeAgentResponse } from '../validators/aiValidators.js';
import { defaultLogisticsContextProvider } from '../context/logisticsContextProvider.js';

export const LIVE_LOGISTICS_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    answer: {
      type: Type.STRING,
      description:
        'Fact-based explanation of the real e-waste journey status, milestones, partner location status, detected delays/exceptions, and recommended action. Never invent GPS coordinates, ETAs, or incidents.',
    },
    keyPoints: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '2 to 5 concise bullet points summarizing the verified logistics state.',
    },
    suggestedFollowUps: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '2 to 3 relevant follow-up questions.',
    },
    disclaimer: {
      type: Type.STRING,
      description:
        'Advisory reminder that the Live Logistics Agent monitors real PostgreSQL events and never fabricates GPS coordinates or auto-confirms physical collection/delivery without partner/recycler verification.',
    },
  },
  required: ['answer', 'keyPoints', 'suggestedFollowUps', 'disclaimer'],
};

function elapsedMinutesSince(isoTimestamp, referenceTime = new Date()) {
  if (!isoTimestamp) return null;
  const ts = new Date(isoTimestamp).getTime();
  const nowMs =
    referenceTime instanceof Date ? referenceTime.getTime() : new Date(referenceTime).getTime();
  if (!Number.isFinite(ts) || !Number.isFinite(nowMs)) return null;
  return Math.max(0, Number(((nowMs - ts) / 60000).toFixed(1)));
}

/**
 * Deterministic Journey Evaluator for the Live Logistics Agent.
 * Inspects real pickup status, timestamps, append-only logistics events, and partner location
 * logs to detect the 8 canonical operational conditions without ever inventing incidents or GPS data.
 */
export function evaluateJourneyLogisticsDeterministically({
  pickup,
  events = [],
  locationLogs = [],
  milestones = [],
  dispatchSettings = {},
  referenceTime = new Date(),
} = {}) {
  const staleThresholdMinutes = Number(dispatchSettings.staleLocationThresholdMinutes || 15);
  const journeyStartDelayMinutes = Number(dispatchSettings.journeyStartDelayMinutes || 30);
  const pickupTransitDelayMinutes = Number(dispatchSettings.pickupTransitDelayMinutes || 60);
  const deliveryTransitDelayMinutes = Number(dispatchSettings.deliveryTransitDelayMinutes || 90);

  if (!pickup) {
    return {
      evaluationMode: 'SINGLE_JOURNEY',
      pickupFound: false,
      requestCode: null,
      currentJourneyStatus: 'NO_ACTIVE_PICKUP_FOUND',
      observedEvents: [],
      detectedIssues: [],
      potentialIssue: 'No matching pickup request was found for this account.',
      riskLevel: 'UNKNOWN',
      explanation:
        'No active or historical pickup request was found in PostgreSQL for your query. Submit a pickup request first or specify a valid request code.',
      recommendedAction:
        'Create a pickup request via the Citizen AI Pickup Intake tab or Schedule Pickup form.',
      humanInterventionRequired: false,
      milestones: [],
      locationTelemetry: {
        trackingState: 'NO_PICKUP',
        locationSharingEnabled: false,
        isStale: false,
        lastUpdatedAt: null,
        coordinates: null,
        routeEstimate: null,
        honestyNote: 'No pickup record available; no GPS coordinates or ETA can be reported.',
      },
    };
  }

  const observedEvents = events.slice(-10).map((e) => ({
    eventType: e.eventType,
    summary: e.summary,
    timestamp: e.createdAt,
  }));

  const detectedIssues = [];
  const status = pickup.status;
  const effectiveAccepted =
    Boolean(pickup.partnerAcceptedAt) ||
    [
      PICKUP_STATUSES.ACCEPTED,
      PICKUP_STATUSES.PICKUP_IN_PROGRESS,
      PICKUP_STATUSES.COLLECTED,
      PICKUP_STATUSES.DELIVERY_IN_PROGRESS,
      PICKUP_STATUSES.AWAITING_RECYCLER_VERIFICATION,
      PICKUP_STATUSES.DELIVERED,
      PICKUP_STATUSES.RECYCLED,
    ].includes(status);

  // Condition 0: Unassigned / Reassignment Required
  if (
    status === PICKUP_STATUSES.UNASSIGNED ||
    status === PICKUP_STATUSES.REASSIGNMENT_REQUIRED ||
    status === PICKUP_STATUSES.PENDING
  ) {
    detectedIssues.push({
      code: 'PARTNER_ASSIGNMENT_PENDING',
      severity: status === PICKUP_STATUSES.REASSIGNMENT_REQUIRED ? 'HIGH' : 'MEDIUM',
      title:
        status === PICKUP_STATUSES.REASSIGNMENT_REQUIRED
          ? 'Partner Reassignment Required'
          : 'Awaiting Eligible Collection Partner Assignment',
      detail:
        'No eligible available collection partner is currently assigned to this request.',
      humanInterventionRequired: true,
      recommendedAction:
        'Administrator should review partner availability/service areas or trigger manual partner assignment.',
    });
  }

  // Condition 1: Partner has not accepted assignment
  if (status === PICKUP_STATUSES.ASSIGNED && !pickup.partnerAcceptedAt) {
    const expiresMs = pickup.acceptanceExpiresAt
      ? new Date(pickup.acceptanceExpiresAt).getTime()
      : NaN;
    const nowMs =
      referenceTime instanceof Date ? referenceTime.getTime() : new Date(referenceTime).getTime();
    const isOverdue = Number.isFinite(expiresMs) && nowMs >= expiresMs;
    const assignedElapsed = elapsedMinutesSince(pickup.createdAt, referenceTime);

    detectedIssues.push({
      code: isOverdue ? 'ASSIGNMENT_ACCEPTANCE_OVERDUE' : 'ASSIGNMENT_ACCEPTANCE_PENDING',
      severity: isOverdue ? 'HIGH' : 'MEDIUM',
      title: isOverdue
        ? 'Partner Acceptance Deadline Elapsed'
        : 'Partner Has Not Yet Accepted Assignment',
      detail: isOverdue
        ? `Assigned partner (${pickup.assignedPartner?.fullName || 'Partner'}) has not accepted the offer and the acceptance window expired at ${pickup.acceptanceExpiresAt}.`
        : `Assigned partner (${pickup.assignedPartner?.fullName || 'Partner'}) was assigned ${assignedElapsed !== null ? `${assignedElapsed} min ago` : 'recently'} and has not yet confirmed acceptance.`,
      humanInterventionRequired: isOverdue,
      recommendedAction: isOverdue
        ? 'Run expired-offer reassignment sweep or manually reassign another available partner.'
        : 'Wait for partner acceptance before the deadline or contact the assigned partner.',
    });
  }

  // Condition 2: Partner accepted but has not started journey
  if (
    (status === PICKUP_STATUSES.ACCEPTED ||
      (status === PICKUP_STATUSES.ASSIGNED && pickup.partnerAcceptedAt)) &&
    !pickup.pickupStartedAt
  ) {
    const sinceAcceptMin = elapsedMinutesSince(
      pickup.partnerAcceptedAt || pickup.updatedAt,
      referenceTime
    );
    if (sinceAcceptMin !== null && sinceAcceptMin >= journeyStartDelayMinutes) {
      detectedIssues.push({
        code: 'JOURNEY_START_DELAYED',
        severity: sinceAcceptMin >= journeyStartDelayMinutes * 2 ? 'HIGH' : 'MEDIUM',
        title: 'Partner Accepted But Has Not Started Pickup Journey',
        detail: `${pickup.assignedPartner?.fullName || 'Assigned partner'} accepted the assignment ${sinceAcceptMin} minutes ago (threshold: ${journeyStartDelayMinutes} min) without starting travel to the pickup address.`,
        humanInterventionRequired: sinceAcceptMin >= journeyStartDelayMinutes * 2,
        recommendedAction:
          'Prompt the assigned partner to click "Start Pickup" and enable browser GPS location sharing, or reassign if unavailable.',
      });
    }
  }

  // Condition 3: Partner location has become stale or missing during active transit
  const isActiveTransit = [
    PICKUP_STATUSES.ACCEPTED,
    PICKUP_STATUSES.PICKUP_IN_PROGRESS,
    PICKUP_STATUSES.COLLECTED,
    PICKUP_STATUSES.DELIVERY_IN_PROGRESS,
  ].includes(status);

  const liveLoc = pickup.partnerLiveLocation || {};
  if (isActiveTransit && pickup.assignedPartner) {
    if (!pickup.assignedPartner.locationSharingEnabled) {
      detectedIssues.push({
        code: 'PARTNER_LOCATION_SHARING_DISABLED',
        severity: 'LOW',
        title: 'Partner Live GPS Sharing Not Enabled',
        detail:
          'The assigned partner has not enabled browser GPS location sharing. Progress is currently tracked through manual milestone confirmations only.',
        humanInterventionRequired: false,
        recommendedAction:
          'Partner can enable "Browser GPS Location Sharing" in the Partner Portal while en route.',
      });
    } else if (liveLoc.trackingState === 'STALE_GPS' || liveLoc.isStale) {
      detectedIssues.push({
        code: 'PARTNER_LOCATION_STALE',
        severity:
          liveLoc.ageMinutes !== null && liveLoc.ageMinutes > staleThresholdMinutes * 3
            ? 'MEDIUM'
            : 'LOW',
        title: 'Partner GPS Location Update Is Stale',
        detail: `Last partner GPS ping was received ${liveLoc.ageMinutes !== null ? `${liveLoc.ageMinutes} minutes ago` : 'earlier'}, exceeding the ${staleThresholdMinutes}-minute freshness threshold.`,
        humanInterventionRequired: false,
        recommendedAction:
          'Request a fresh GPS ping from the partner dashboard or verify journey progress via partner milestone updates.',
      });
    } else if (liveLoc.trackingState === 'NO_GPS_RECORDED') {
      detectedIssues.push({
        code: 'PARTNER_GPS_UNAVAILABLE',
        severity: 'LOW',
        title: 'No Partner GPS Coordinates Recorded Yet',
        detail:
          'Location sharing is enabled, but no GPS coordinates have been received from the partner browser.',
        humanInterventionRequired: false,
        recommendedAction:
          'Ensure browser location permission is granted on the Collection Partner device.',
      });
    }
  }

  // Condition 4: Pickup is delayed (in PICKUP_IN_PROGRESS beyond transit threshold)
  if (status === PICKUP_STATUSES.PICKUP_IN_PROGRESS && !pickup.arrivedAtPickupAt) {
    const transitMin = elapsedMinutesSince(
      pickup.pickupStartedAt || pickup.updatedAt,
      referenceTime
    );
    if (transitMin !== null && transitMin >= pickupTransitDelayMinutes) {
      detectedIssues.push({
        code: 'PICKUP_DELAYED',
        severity: transitMin >= pickupTransitDelayMinutes * 2 ? 'HIGH' : 'MEDIUM',
        title: 'Pickup Transit Delayed',
        detail: `Partner started pickup travel ${transitMin} minutes ago (threshold: ${pickupTransitDelayMinutes} min) and has not yet confirmed arrival at the pickup location.`,
        humanInterventionRequired: transitMin >= pickupTransitDelayMinutes * 2,
        recommendedAction:
          'Check partner live location or contact the partner to confirm arrival at the citizen pickup address.',
      });
    }
  }

  // Condition 5: Partner arrived at pickup but collection not confirmed
  if (
    status === PICKUP_STATUSES.PICKUP_IN_PROGRESS &&
    pickup.arrivedAtPickupAt &&
    !pickup.collectionRecord
  ) {
    const onSiteMin = elapsedMinutesSince(pickup.arrivedAtPickupAt, referenceTime);
    if (onSiteMin !== null && onSiteMin >= 30) {
      detectedIssues.push({
        code: 'COLLECTION_CONFIRMATION_PENDING',
        severity: onSiteMin >= 90 ? 'HIGH' : 'MEDIUM',
        title: 'Partner Arrived at Pickup — Collection Confirmation Pending',
        detail: `Partner marked arrival at pickup ${onSiteMin} minutes ago, but actual collected weight and device handover have not yet been submitted.`,
        humanInterventionRequired: onSiteMin >= 90,
        recommendedAction:
          'Partner must weigh the e-waste, verify device tags, and submit the "Record Collection" form to confirm collection.',
      });
    }
  }

  // Condition 6: Delivery to recycler is delayed
  if (status === PICKUP_STATUSES.COLLECTED || status === PICKUP_STATUSES.DELIVERY_IN_PROGRESS) {
    const baseTime =
      status === PICKUP_STATUSES.DELIVERY_IN_PROGRESS
        ? pickup.deliveryStartedAt || pickup.collectionRecord?.collectionDate
        : pickup.collectionRecord?.collectionDate || pickup.updatedAt;
    const deliveryMin = elapsedMinutesSince(baseTime, referenceTime);

    if (deliveryMin !== null && deliveryMin >= deliveryTransitDelayMinutes) {
      detectedIssues.push({
        code: 'DELIVERY_DELAYED',
        severity: deliveryMin >= deliveryTransitDelayMinutes * 2 ? 'HIGH' : 'MEDIUM',
        title:
          status === PICKUP_STATUSES.COLLECTED
            ? 'Collected Consignment Awaiting Recycler Transit Start'
            : 'Delivery to Recycling Centre Delayed',
        detail: `E-waste was collected ${deliveryMin} minutes ago (threshold: ${deliveryTransitDelayMinutes} min) and handover to ${pickup.assignedRecycler?.facilityName || 'the recycling centre'} is not yet completed.`,
        humanInterventionRequired: deliveryMin >= deliveryTransitDelayMinutes * 2,
        recommendedAction:
          status === PICKUP_STATUSES.COLLECTED
            ? 'Partner should start delivery transit to the designated recycling facility.'
            : 'Verify partner transit to the recycling centre and submit handover confirmation.',
      });
    }
  }

  // Condition 7: Partner arrived at recycler / delivery submitted but recycler handover not confirmed
  if (
    (status === PICKUP_STATUSES.DELIVERY_IN_PROGRESS && pickup.arrivedAtRecyclerAt) ||
    status === PICKUP_STATUSES.AWAITING_RECYCLER_VERIFICATION
  ) {
    const handoverBase =
      pickup.deliveredAt || pickup.arrivedAtRecyclerAt || pickup.updatedAt;
    const waitMin = elapsedMinutesSince(handoverBase, referenceTime);
    if (
      status === PICKUP_STATUSES.DELIVERY_IN_PROGRESS &&
      pickup.arrivedAtRecyclerAt &&
      (waitMin === null || waitMin >= 20)
    ) {
      detectedIssues.push({
        code: 'PARTNER_DELIVERY_SUBMISSION_PENDING',
        severity: 'MEDIUM',
        title: 'Partner Arrived at Recycler — Handover Submission Pending',
        detail:
          'Partner confirmed arrival at the recycling facility but has not yet submitted the delivered weight and handover acknowledgement reference.',
        humanInterventionRequired: false,
        recommendedAction:
          'Partner should click "Confirm Delivery" and enter delivered weight and handover reference.',
      });
    } else if (
      status === PICKUP_STATUSES.AWAITING_RECYCLER_VERIFICATION &&
      waitMin !== null &&
      waitMin >= 60
    ) {
      detectedIssues.push({
        code: 'RECYCLER_HANDOVER_VERIFICATION_DELAYED',
        severity: waitMin >= 240 ? 'HIGH' : 'MEDIUM',
        title: 'Awaiting Recycler Receipt Verification',
        detail: `Consignment was delivered to ${pickup.assignedRecycler?.facilityName || 'the recycling centre'} ${waitMin} minutes ago and is awaiting recycler weight inspection and verification.`,
        humanInterventionRequired: waitMin >= 240,
        recommendedAction:
          'Assigned Recycler should inspect the incoming consignment and confirm received weight in the Recycler Portal.',
      });
    }
  }

  // Condition 8: Unexpected route deviation (ONLY when >= 2 recent GPS logs and destination coordinates exist)
  if (isActiveTransit && Array.isArray(locationLogs) && locationLogs.length >= 2) {
    const isDeliveryLeg =
      status === PICKUP_STATUSES.COLLECTED || status === PICKUP_STATUSES.DELIVERY_IN_PROGRESS;
    const targetLat = isDeliveryLeg
      ? pickup.assignedRecycler?.latitude ?? null
      : pickup.pickupLatitude ?? null;
    const targetLng = isDeliveryLeg
      ? pickup.assignedRecycler?.longitude ?? null
      : pickup.pickupLongitude ?? null;

    if (targetLat !== null && targetLng !== null) {
      const latestLog = locationLogs[0];
      const previousLog = locationLogs[1];
      const latestDistKm = calculateHaversineDistanceKm(
        latestLog.latitude,
        latestLog.longitude,
        targetLat,
        targetLng
      );
      const prevDistKm = calculateHaversineDistanceKm(
        previousLog.latitude,
        previousLog.longitude,
        targetLat,
        targetLng
      );
      if (
        latestDistKm !== null &&
        prevDistKm !== null &&
        latestDistKm - prevDistKm >= 1.5
      ) {
        const deltaKm = Number((latestDistKm - prevDistKm).toFixed(2));
        detectedIssues.push({
          code: 'UNEXPECTED_ROUTE_DEVIATION',
          severity: deltaKm >= 4 ? 'HIGH' : 'MEDIUM',
          title: 'Potential Route Deviation Observed',
          detail: `Recent partner GPS logs show distance to destination increased by ${deltaKm} km (from ${prevDistKm} km to ${latestDistKm} km).`,
          humanInterventionRequired: deltaKm >= 4,
          recommendedAction:
            'Monitor next GPS update or contact the partner to verify if a road detour is in effect.',
        });
      }
    }
  }

  // Delivery rejection alert
  if (pickup.deliveryRecord?.deliveryStatus === 'REJECTED') {
    detectedIssues.push({
      code: 'RECYCLER_DELIVERY_REJECTED',
      severity: 'HIGH',
      title: 'Recycler Rejected Delivery Handover',
      detail: `Recycler rejected the delivery handover${pickup.deliveryRecord.rejectionReason ? `: "${pickup.deliveryRecord.rejectionReason}"` : '.'}`,
      humanInterventionRequired: true,
      recommendedAction:
        'Partner and Admin must review the rejection reason, reconcile weight/evidence, and re-submit delivery confirmation.',
    });
  }

  // Determine overall riskLevel & humanInterventionRequired
  let riskLevel = 'LOW';
  if (detectedIssues.some((i) => i.severity === 'HIGH')) {
    riskLevel = 'HIGH';
  } else if (detectedIssues.some((i) => i.severity === 'MEDIUM')) {
    riskLevel = 'MEDIUM';
  } else if (
    isActiveTransit &&
    (!pickup.assignedPartner?.locationSharingEnabled ||
      liveLoc.trackingState === 'NO_GPS_RECORDED')
  ) {
    // When GPS is unavailable during transit and no delay threshold is breached, report UNKNOWN or LOW honestly
    riskLevel = detectedIssues.length > 0 ? 'LOW' : 'UNKNOWN';
  }

  const humanInterventionRequired =
    !pickup.exceptionResolvedAt &&
    detectedIssues.some((i) => Boolean(i.humanInterventionRequired));

  const primaryIssue = detectedIssues[0] || null;
  const completedCount = milestones.filter((m) => m.completed).length;

  let statusDescription = `Request ${pickup.requestCode} is currently in ${status} status (${completedCount}/${milestones.length || 11} milestones completed).`;
  if (pickup.assignedPartner) {
    statusDescription += ` Assigned partner: ${pickup.assignedPartner.fullName} (${ effectiveAccepted ? 'Accepted' : 'Pending Acceptance' }).`;
  }
  if (pickup.assignedRecycler) {
    statusDescription += ` Designated recycling facility: ${pickup.assignedRecycler.facilityName}.`;
  }

  return {
    evaluationMode: 'SINGLE_JOURNEY',
    pickupFound: true,
    pickupId: pickup.id,
    requestCode: pickup.requestCode,
    status: pickup.status,
    currentJourneyStatus: statusDescription,
    observedEvents,
    detectedIssues,
    potentialIssue: primaryIssue
      ? `${primaryIssue.title}: ${primaryIssue.detail}`
      : 'No active delays or logistics exceptions detected.',
    riskLevel,
    explanation: primaryIssue
      ? `${statusDescription} Observed condition: ${primaryIssue.detail}`
      : `${statusDescription} All recorded milestones are progressing within configured operational thresholds.`,
    recommendedAction: primaryIssue
      ? primaryIssue.recommendedAction
      : status === PICKUP_STATUSES.DELIVERED || status === PICKUP_STATUSES.RECYCLED
        ? 'Journey completed and verified by the recycling facility. No further logistics action required.'
        : 'Continue normal journey monitoring; milestones update automatically as the partner and recycler confirm each step.',
    humanInterventionRequired,
    exceptionResolvedAt: pickup.exceptionResolvedAt ?? null,
    exceptionResolutionNotes: pickup.exceptionResolutionNotes ?? null,
    milestones,
    locationTelemetry: {
      trackingState: liveLoc.trackingState || 'UNAVAILABLE',
      locationSharingEnabled: Boolean(liveLoc.locationSharingEnabled),
      isStale: Boolean(liveLoc.isStale),
      ageMinutes: liveLoc.ageMinutes ?? null,
      lastUpdatedAt: liveLoc.lastUpdatedAt ?? null,
      coordinates: liveLoc.authorized ? liveLoc.coordinates : null,
      routeEstimate: liveLoc.authorized ? liveLoc.routeEstimate : null,
      honestyNote: liveLoc.statusMessage || 'Location telemetry reflects database records only.',
    },
  };
}

/**
 * Evaluates fleet-wide active journeys for Admin queries ("Show all delayed pickups",
 * "Which partners have stale location updates?", "Which journeys need intervention?").
 */
export function evaluateFleetLogisticsDeterministically({
  activeJourneys = [],
  partners = [],
  dispatchSettings = {},
  referenceTime = new Date(),
} = {}) {
  const journeyEvaluations = activeJourneys.map((pickup) =>
    evaluateJourneyLogisticsDeterministically({
      pickup,
      events: [],
      locationLogs: [],
      milestones: [],
      dispatchSettings,
      referenceTime,
    })
  );

  const delayedJourneys = journeyEvaluations.filter((j) =>
    j.detectedIssues.some((i) =>
      [
        'ASSIGNMENT_ACCEPTANCE_OVERDUE',
        'JOURNEY_START_DELAYED',
        'PICKUP_DELAYED',
        'COLLECTION_CONFIRMATION_PENDING',
        'DELIVERY_DELAYED',
        'RECYCLER_HANDOVER_VERIFICATION_DELAYED',
      ].includes(i.code)
    )
  );

  const interventionJourneys = journeyEvaluations.filter(
    (j) => j.humanInterventionRequired
  );

  const unassignedJourneys = activeJourneys.filter((p) =>
    [
      PICKUP_STATUSES.PENDING,
      PICKUP_STATUSES.UNASSIGNED,
      PICKUP_STATUSES.REASSIGNMENT_REQUIRED,
    ].includes(p.status)
  );

  const stalePartners = partners.filter(
    (p) => p.isActive && (!p.hasCoordinates || p.isLocationStale)
  );

  let riskLevel = 'LOW';
  if (interventionJourneys.length > 0) {
    riskLevel = 'HIGH';
  } else if (delayedJourneys.length > 0 || unassignedJourneys.length > 0) {
    riskLevel = 'MEDIUM';
  }

  const summaryText = `Fleet Monitor evaluated ${activeJourneys.length} pickup journey(s) and ${partners.length} collection partner(s): ${delayedJourneys.length} delayed journey(s), ${interventionJourneys.length} requiring Admin intervention, ${unassignedJourneys.length} unassigned/reassignment-needed request(s), and ${stalePartners.length} partner(s) with missing or stale GPS updates.`;

  return {
    evaluationMode: 'FLEET_MONITOR',
    pickupFound: activeJourneys.length > 0,
    requestCode: activeJourneys[0]?.requestCode || null,
    currentJourneyStatus: summaryText,
    observedEvents: activeJourneys.slice(0, 8).map((p) => ({
      eventType: p.status,
      summary: `${p.requestCode}: ${p.status} (${p.assignedPartner?.fullName || 'Unassigned'})`,
      timestamp: p.updatedAt || p.createdAt,
    })),
    detectedIssues: [
      ...interventionJourneys.flatMap((j) =>
        j.detectedIssues.map((issue) => ({
          ...issue,
          requestCode: j.requestCode,
        }))
      ),
    ].slice(0, 10),
    potentialIssue:
      interventionJourneys.length > 0
        ? `${interventionJourneys.length} journey(s) require administrator intervention (${interventionJourneys.map((j) => j.requestCode).join(', ')}).`
        : delayedJourneys.length > 0
          ? `${delayedJourneys.length} journey(s) show transit or acceptance delays (${delayedJourneys.map((j) => j.requestCode).join(', ')}).`
          : 'No stalled journeys or high-risk logistics exceptions detected across active operations.',
    riskLevel,
    explanation: summaryText,
    recommendedAction:
      interventionJourneys.length > 0
        ? `Review and reassign or resolve exceptions for: ${interventionJourneys.map((j) => j.requestCode).join(', ')}.`
        : unassignedJourneys.length > 0
          ? `Assign an available collection partner to unassigned request(s): ${unassignedJourneys.map((p) => p.requestCode).join(', ')}.`
          : 'Continue standard fleet monitoring.',
    humanInterventionRequired: interventionJourneys.length > 0,
    fleetSummary: {
      totalEvaluatedJourneys: activeJourneys.length,
      delayedCount: delayedJourneys.length,
      interventionRequiredCount: interventionJourneys.length,
      unassignedCount: unassignedJourneys.length,
      stalePartnerLocationsCount: stalePartners.length,
      automationPaused: Boolean(dispatchSettings.automationPaused),
      delayedRequestCodes: delayedJourneys.map((j) => j.requestCode),
      interventionRequestCodes: interventionJourneys.map((j) => j.requestCode),
      stalePartners: stalePartners.map((p) => ({
        id: p.id,
        fullName: p.fullName,
        availabilityStatus: p.availabilityStatus,
        locationSharingEnabled: p.locationSharingEnabled,
        lastLocationUpdatedAt: p.lastLocationUpdatedAt,
        locationAgeMinutes: p.locationAgeMinutes,
      })),
    },
    milestones: [],
    locationTelemetry: {
      trackingState: 'FLEET_OVERVIEW',
      locationSharingEnabled: partners.some((p) => p.locationSharingEnabled),
      isStale: stalePartners.length > 0,
      lastUpdatedAt: null,
      coordinates: null,
      routeEstimate: null,
      honestyNote:
        'Fleet summary aggregates real PostgreSQL pickup and partner location timestamps without fabricating GPS telemetry.',
    },
  };
}

/**
 * Creates the operational Live Logistics Agent (`live-logistics-agent`).
 */
export function createLiveLogisticsAgent({
  geminiClient,
  logisticsContextProvider = defaultLogisticsContextProvider,
} = {}) {
  async function execute({
    user,
    prompt = '',
    pickupId = null,
    requestCode = null,
    referenceTime = new Date(),
  }) {
    const context = await logisticsContextProvider.resolveLogisticsContext({
      user,
      pickupId,
      requestCode,
      prompt,
      referenceTime,
    });

    const deterministicReport =
      context.mode === 'FLEET_MONITOR'
        ? evaluateFleetLogisticsDeterministically({
            activeJourneys: context.activeJourneys,
            partners: context.partners,
            dispatchSettings: context.dispatchSettings,
            referenceTime,
          })
        : evaluateJourneyLogisticsDeterministically({
            pickup: context.targetPickup,
            events: context.events,
            locationLogs: context.locationLogs,
            milestones: context.milestones,
            dispatchSettings: context.dispatchSettings,
            referenceTime,
          });

    const systemInstruction = `You are the EcoTrack Live Logistics Agent (${AGENT_IDS.LIVE_LOGISTICS_AGENT}).
Your role is to interpret real e-waste collection and recycler delivery journeys using ONLY the verified deterministic PostgreSQL telemetry provided below.

NON-NEGOTIABLE RULES:
1. Never invent or fabricate GPS coordinates, ETAs, partner names, delays, or route deviations that are not present in DETERMINISTIC_LOGISTICS_ANALYSIS.
2. If partner GPS coordinates are missing, disabled, or stale, explicitly state that live GPS is unavailable or stale and that tracking relies on verified milestone timestamps.
3. Never claim that GPS proximity automatically marks e-waste as collected or delivered; physical collection and recycler handover require explicit partner/recycler confirmation.
4. Tailor your explanation to the authenticated user's role (${user?.role || ROLES.CITIZEN}).
5. Return valid JSON matching the required schema (answer, keyPoints, suggestedFollowUps, disclaimer).`;

    const structuredPrompt = `USER QUESTION:
${prompt || 'Analyze the current live logistics journey and milestone progress.'}

DETERMINISTIC_LOGISTICS_ANALYSIS:
${JSON.stringify(deterministicReport, null, 2)}`;

    const rawResult = await geminiClient.generateStructuredResponse({
      prompt: structuredPrompt,
      systemInstruction,
      responseSchema: LIVE_LOGISTICS_RESPONSE_SCHEMA,
    });

    const normalized = validateAndNormalizeAgentResponse(
      rawResult.rawText ?? rawResult.text
    );

    return {
      output: normalized,
      response: normalized,
      logisticsAnalysis: {
        advisoryOnly: true,
        mutationPerformed: false,
        evaluatedAt: new Date().toISOString(),
        ...deterministicReport,
      },
      model: rawResult.model,
      latencyMs: rawResult.latencyMs,
    };
  }

  return {
    id: AGENT_IDS.LIVE_LOGISTICS_AGENT,
    execute,
  };
}
