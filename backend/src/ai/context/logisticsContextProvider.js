import {
  isDatabaseConfigured as defaultIsDatabaseConfigured,
  query as defaultQuery,
  ensureLiveLogisticsSchema as defaultEnsureLiveLogisticsSchema,
} from '../../config/db.js';
import { PICKUP_STATUSES, ROLES } from '../../utils/constants.js';
import { isValidUuid } from '../../utils/validators.js';
import { extractStoredDeviceItems } from '../../utils/deviceItems.js';
import {
  buildAuthorizedPartnerLiveLocation,
  buildCanonicalJourneyMilestones,
} from '../../services/pickupService.js';

const ACTIVE_JOURNEY_STATUSES = Object.freeze([
  PICKUP_STATUSES.PENDING,
  PICKUP_STATUSES.UNASSIGNED,
  PICKUP_STATUSES.REASSIGNMENT_REQUIRED,
  PICKUP_STATUSES.ASSIGNED,
  PICKUP_STATUSES.ACCEPTED,
  PICKUP_STATUSES.PICKUP_IN_PROGRESS,
  PICKUP_STATUSES.COLLECTED,
  PICKUP_STATUSES.DELIVERY_IN_PROGRESS,
  PICKUP_STATUSES.AWAITING_RECYCLER_VERIFICATION,
]);

const JOURNEY_SELECT_SQL = `
  SELECT
    pr.id,
    pr.request_code,
    pr.citizen_id,
    citizen.full_name AS citizen_name,
    pr.category_id,
    ec.code AS category_code,
    ec.name AS category_name,
    pr.assigned_partner_id,
    partner.full_name AS assigned_partner_name,
    partner.availability_status AS assigned_partner_availability_status,
    partner.location_sharing_enabled AS assigned_partner_location_sharing_enabled,
    partner.latitude AS assigned_partner_latitude,
    partner.longitude AS assigned_partner_longitude,
    partner.location_accuracy_m AS assigned_partner_location_accuracy_m,
    partner.last_location_updated_at AS assigned_partner_last_location_updated_at,
    pr.assigned_recycler_id,
    recycler.full_name AS assigned_recycler_name,
    recycler.facility_name AS assigned_recycler_facility_name,
    recycler.facility_address AS assigned_recycler_facility_address,
    recycler.service_area AS assigned_recycler_service_area,
    recycler.latitude AS assigned_recycler_latitude,
    recycler.longitude AS assigned_recycler_longitude,
    pr.items_summary,
    pr.device_items,
    pr.estimated_weight_kg,
    pr.pickup_address,
    pr.pickup_latitude,
    pr.pickup_longitude,
    pr.service_area,
    TO_CHAR(pr.preferred_pickup_date, 'YYYY-MM-DD') AS preferred_pickup_date,
    pr.status,
    pr.notes,
    pr.partner_accepted_at,
    pr.pickup_started_at,
    pr.arrived_at_pickup_at,
    pr.collection_started_at,
    pr.delivery_started_at,
    pr.arrived_at_recycler_at,
    pr.delivered_at,
    pr.recycler_verified_at,
    pr.exception_resolved_at,
    pr.exception_resolution_notes,
    pr.acceptance_expires_at,
    pr.assignment_distance_km,
    pr.created_at,
    pr.updated_at,
    cr.id AS collection_record_id,
    cr.actual_weight_kg,
    cr.collection_date,
    cr.verification_status AS collection_verification_status,
    dr.id AS delivery_record_id,
    dr.delivery_status,
    dr.delivered_weight_kg,
    dr.received_weight_kg,
    dr.weight_discrepancy_kg,
    dr.acknowledgement_ref,
    dr.rejection_reason AS delivery_rejection_reason,
    dr.started_at AS delivery_record_started_at,
    dr.delivered_at AS delivery_record_delivered_at,
    dr.verified_at AS delivery_record_verified_at
  FROM pickup_requests pr
  INNER JOIN ewaste_categories ec ON ec.id = pr.category_id
  LEFT JOIN users citizen ON citizen.id = pr.citizen_id
  LEFT JOIN users partner ON partner.id = pr.assigned_partner_id
  LEFT JOIN users recycler ON recycler.id = pr.assigned_recycler_id
  LEFT JOIN collection_records cr ON cr.pickup_request_id = pr.id
  LEFT JOIN delivery_records dr ON dr.pickup_request_id = pr.id
`;

function formatJourneyRow(row, { referenceTime = new Date(), staleThresholdMinutes = 15 } = {}) {
  const partnerLiveLocation = buildAuthorizedPartnerLiveLocation(row, {
    referenceTime,
    staleThresholdMinutes,
  });

  return {
    id: row.id,
    requestCode: row.request_code,
    citizenId: row.citizen_id,
    citizenName: row.citizen_name ?? null,
    categoryName: row.category_name ?? null,
    categoryCode: row.category_code ?? null,
    itemsSummary: row.items_summary,
    deviceItems: extractStoredDeviceItems(row.device_items),
    estimatedWeightKg:
      row.estimated_weight_kg !== null && row.estimated_weight_kg !== undefined
        ? Number(row.estimated_weight_kg)
        : null,
    pickupAddress: row.pickup_address,
    pickupLatitude:
      row.pickup_latitude !== null && row.pickup_latitude !== undefined
        ? Number(row.pickup_latitude)
        : null,
    pickupLongitude:
      row.pickup_longitude !== null && row.pickup_longitude !== undefined
        ? Number(row.pickup_longitude)
        : null,
    serviceArea: row.service_area ?? null,
    preferredPickupDate: row.preferred_pickup_date ?? null,
    status: row.status,
    partnerAcceptedAt: row.partner_accepted_at ?? null,
    pickupStartedAt: row.pickup_started_at ?? null,
    arrivedAtPickupAt: row.arrived_at_pickup_at ?? null,
    collectionStartedAt: row.collection_started_at ?? null,
    deliveryStartedAt: row.delivery_started_at ?? null,
    arrivedAtRecyclerAt: row.arrived_at_recycler_at ?? null,
    deliveredAt: row.delivered_at ?? null,
    recyclerVerifiedAt: row.recycler_verified_at ?? null,
    exceptionResolvedAt: row.exception_resolved_at ?? null,
    exceptionResolutionNotes: row.exception_resolution_notes ?? null,
    acceptanceExpiresAt: row.acceptance_expires_at ?? null,
    assignmentDistanceKm:
      row.assignment_distance_km !== null && row.assignment_distance_km !== undefined
        ? Number(row.assignment_distance_km)
        : null,
    assignedPartner: row.assigned_partner_id
      ? {
          id: row.assigned_partner_id,
          fullName: row.assigned_partner_name ?? 'Collection Partner',
          availabilityStatus: row.assigned_partner_availability_status ?? 'UNAVAILABLE',
          locationSharingEnabled: Boolean(row.assigned_partner_location_sharing_enabled),
          lastLocationUpdatedAt: row.assigned_partner_last_location_updated_at ?? null,
          // Raw coordinates are used internally by deterministic monitor; citizen-safe view is partnerLiveLocation
          rawLatitude:
            row.assigned_partner_latitude !== null && row.assigned_partner_latitude !== undefined
              ? Number(row.assigned_partner_latitude)
              : null,
          rawLongitude:
            row.assigned_partner_longitude !== null && row.assigned_partner_longitude !== undefined
              ? Number(row.assigned_partner_longitude)
              : null,
        }
      : null,
    partnerLiveLocation,
    assignedRecycler: row.assigned_recycler_id
      ? {
          id: row.assigned_recycler_id,
          fullName: row.assigned_recycler_name ?? null,
          facilityName:
            row.assigned_recycler_facility_name || row.assigned_recycler_name || 'Recycling Centre',
          facilityAddress: row.assigned_recycler_facility_address ?? null,
          serviceArea: row.assigned_recycler_service_area ?? null,
          latitude:
            row.assigned_recycler_latitude !== null && row.assigned_recycler_latitude !== undefined
              ? Number(row.assigned_recycler_latitude)
              : null,
          longitude:
            row.assigned_recycler_longitude !== null &&
            row.assigned_recycler_longitude !== undefined
              ? Number(row.assigned_recycler_longitude)
              : null,
        }
      : null,
    collectionRecord: row.collection_record_id
      ? {
          id: row.collection_record_id,
          actualWeightKg: Number(row.actual_weight_kg),
          collectionDate: row.collection_date,
          verificationStatus: row.collection_verification_status,
        }
      : null,
    deliveryRecord: row.delivery_record_id
      ? {
          id: row.delivery_record_id,
          deliveryStatus: row.delivery_status,
          deliveredWeightKg:
            row.delivered_weight_kg !== null && row.delivered_weight_kg !== undefined
              ? Number(row.delivered_weight_kg)
              : null,
          receivedWeightKg:
            row.received_weight_kg !== null && row.received_weight_kg !== undefined
              ? Number(row.received_weight_kg)
              : null,
          weightDiscrepancyKg:
            row.weight_discrepancy_kg !== null && row.weight_discrepancy_kg !== undefined
              ? Number(row.weight_discrepancy_kg)
              : null,
          acknowledgementRef: row.acknowledgement_ref ?? null,
          rejectionReason: row.delivery_rejection_reason ?? null,
          startedAt: row.delivery_record_started_at ?? null,
          deliveredAt: row.delivery_record_delivered_at ?? null,
          verifiedAt: row.delivery_record_verified_at ?? null,
        }
      : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Extracts a pickup request code (e.g., REQ-2026-A1B2C3D4 or PR-2026-0001) from free text.
 */
export function extractLogisticsRequestCodeFromPrompt(promptText) {
  if (typeof promptText !== 'string') return null;
  const match = promptText.match(/\b((?:REQ|PR)-\d{4}-[A-Z0-9-]{3,16})\b/i);
  return match ? match[1].toUpperCase() : null;
}

/**
 * Determines if an Admin prompt is requesting fleet-wide logistics monitoring rather than a single pickup.
 */
export function isFleetMonitoringPrompt(promptText) {
  if (typeof promptText !== 'string') return false;
  return /\b(?:all\s+delayed|delayed\s+pickups|which\s+partners|stale\s+location|summarize\s+today|collection\s+operations|which\s+journeys|need\s+intervention|fleet|active\s+journeys|stalled\s+journeys|unassigned\s+requests)\b/i.test(
    promptText
  );
}

/**
 * Read-only context provider for the Live Logistics Agent.
 * Strictly enforces user ownership: a Citizen can NEVER access another citizen's pickup journey.
 */
export function createLogisticsContextProvider({
  isDatabaseConfigured = defaultIsDatabaseConfigured,
  query = defaultQuery,
  ensureSchema = defaultEnsureLiveLogisticsSchema,
} = {}) {
  async function loadDispatchSettings() {
    try {
      const res = await query(`SELECT * FROM dispatch_settings WHERE id = 1`);
      if (res.rows && res.rows.length > 0) {
        const r = res.rows[0];
        return {
          acceptanceTimeoutMinutes: Number(r.acceptance_timeout_minutes ?? 15),
          maxActiveJobsPerPartner: Number(r.max_active_jobs_per_partner ?? 3),
          defaultServiceRadiusKm: Number(r.default_service_radius_km ?? 25),
          automationPaused: Boolean(r.automation_paused),
          staleLocationThresholdMinutes: Number(r.stale_location_threshold_minutes ?? 15),
          journeyStartDelayMinutes: Number(r.journey_start_delay_minutes ?? 30),
          pickupTransitDelayMinutes: Number(r.pickup_transit_delay_minutes ?? 60),
          deliveryTransitDelayMinutes: Number(r.delivery_transit_delay_minutes ?? 90),
        };
      }
    } catch {
      // Fallback defaults
    }
    return {
      acceptanceTimeoutMinutes: 15,
      maxActiveJobsPerPartner: 3,
      defaultServiceRadiusKm: 25,
      automationPaused: false,
      staleLocationThresholdMinutes: 15,
      journeyStartDelayMinutes: 30,
      pickupTransitDelayMinutes: 60,
      deliveryTransitDelayMinutes: 90,
    };
  }

  async function loadPickupEventsAndLocationLogs(pickupId, partnerId) {
    let events = [];
    let locationLogs = [];

    try {
      const eventsRes = await query(
        `SELECT
           e.id,
           e.pickup_request_id,
           e.event_type,
           e.actor_role,
           e.from_status,
           e.to_status,
           e.summary,
           e.metadata,
           e.created_at
         FROM pickup_logistics_events e
         WHERE e.pickup_request_id = $1
         ORDER BY e.created_at ASC, e.id ASC`,
        [pickupId]
      );
      events = (eventsRes.rows || []).map((row) => ({
        id: row.id,
        pickupRequestId: row.pickup_request_id,
        eventType: row.event_type,
        actorRole: row.actor_role ?? null,
        fromStatus: row.from_status ?? null,
        toStatus: row.to_status ?? null,
        summary: row.summary,
        metadata: row.metadata || {},
        createdAt: row.created_at,
      }));
    } catch {
      events = [];
    }

    if (partnerId) {
      try {
        const logsRes = await query(
          `SELECT id, partner_id, pickup_request_id, latitude, longitude, accuracy_m, source, recorded_at
           FROM partner_location_logs
           WHERE partner_id = $1
             AND (pickup_request_id = $2 OR pickup_request_id IS NULL)
           ORDER BY recorded_at DESC
           LIMIT 10`,
          [partnerId, pickupId]
        );
        locationLogs = (logsRes.rows || []).map((l) => ({
          id: l.id,
          partnerId: l.partner_id,
          pickupRequestId: l.pickup_request_id ?? null,
          latitude: Number(l.latitude),
          longitude: Number(l.longitude),
          accuracyM: l.accuracy_m !== null ? Number(l.accuracy_m) : null,
          source: l.source,
          recordedAt: l.recorded_at,
        }));
      } catch {
        locationLogs = [];
      }
    }

    return { events, locationLogs };
  }

  async function resolveLogisticsContext({
    user,
    pickupId = null,
    requestCode = null,
    prompt = '',
    referenceTime = new Date(),
  }) {
    if (!user || !user.id || !user.role) {
      const err = new Error('Authentication is required to access live logistics telemetry.');
      err.statusCode = 401;
      err.code = 'AI_UNAUTHENTICATED';
      throw err;
    }

    const effectiveCode = requestCode || extractLogisticsRequestCodeFromPrompt(prompt);
    const wantsFleetOverview =
      !pickupId && !effectiveCode && isFleetMonitoringPrompt(prompt);

    // Block non-admins from requesting fleet-wide delayed pickups or partner staleness across all users
    if (
      user.role !== ROLES.ADMIN &&
      /\b(?:all\s+delayed\s+pickups|which\s+partners\s+have\s+stale|which\s+journeys\s+need\s+intervention|all\s+citizens)\b/i.test(
        prompt
      )
    ) {
      const err = new Error(
        'Fleet-wide logistics monitoring across all pickup journeys is restricted to EcoTrack Administrators. Citizens can track their own pickup requests.'
      );
      err.statusCode = 403;
      err.code = 'AI_LOGISTICS_FORBIDDEN';
      throw err;
    }

    if (!isDatabaseConfigured()) {
      return {
        mode: user.role === ROLES.ADMIN && wantsFleetOverview ? 'FLEET_MONITOR' : 'SINGLE_JOURNEY',
        databaseAvailable: false,
        dispatchSettings: {
          acceptanceTimeoutMinutes: 15,
          maxActiveJobsPerPartner: 3,
          defaultServiceRadiusKm: 25,
          automationPaused: false,
          staleLocationThresholdMinutes: 15,
          journeyStartDelayMinutes: 30,
          pickupTransitDelayMinutes: 60,
          deliveryTransitDelayMinutes: 90,
        },
        targetPickup: null,
        events: [],
        locationLogs: [],
        milestones: [],
        activeJourneys: [],
        partners: [],
      };
    }

    await ensureSchema().catch(() => null);
    const dispatchSettings = await loadDispatchSettings();

    // 1. Admin Fleet Monitor Mode when no specific pickup is requested
    if (user.role === ROLES.ADMIN && (wantsFleetOverview || (!pickupId && !effectiveCode))) {
      try {
        const [journeysRes, partnersRes] = await Promise.all([
          query(
            `${JOURNEY_SELECT_SQL}
             WHERE pr.status = ANY($1::text[])
                OR pr.created_at >= CURRENT_DATE
             ORDER BY pr.updated_at DESC
             LIMIT 35`,
            [ACTIVE_JOURNEY_STATUSES]
          ),
          query(
            `SELECT
               u.id,
               u.full_name,
               u.is_active,
               u.availability_status,
               u.location_sharing_enabled,
               u.latitude,
               u.longitude,
               u.last_location_updated_at,
               u.service_area,
               u.service_radius_km,
               u.max_active_jobs
             FROM users u
             WHERE u.role = $1
             ORDER BY u.is_active DESC, u.full_name ASC`,
            [ROLES.COLLECTION_PARTNER]
          ),
        ]);

        const activeJourneys = (journeysRes.rows || []).map((r) =>
          formatJourneyRow(r, {
            referenceTime,
            staleThresholdMinutes: dispatchSettings.staleLocationThresholdMinutes,
          })
        );

        const partners = (partnersRes.rows || []).map((p) => {
          const updatedMs = p.last_location_updated_at
            ? new Date(p.last_location_updated_at).getTime()
            : NaN;
          const nowMs =
            referenceTime instanceof Date
              ? referenceTime.getTime()
              : new Date(referenceTime).getTime();
          const ageMinutes = Number.isFinite(updatedMs)
            ? Math.max(0, Number(((nowMs - updatedMs) / 60000).toFixed(1)))
            : null;
          const isStale =
            ageMinutes === null || ageMinutes > dispatchSettings.staleLocationThresholdMinutes;
          return {
            id: p.id,
            fullName: p.full_name,
            isActive: Boolean(p.is_active),
            availabilityStatus: p.availability_status || 'UNAVAILABLE',
            locationSharingEnabled: Boolean(p.location_sharing_enabled),
            hasCoordinates: p.latitude !== null && p.longitude !== null,
            lastLocationUpdatedAt: p.last_location_updated_at ?? null,
            locationAgeMinutes: ageMinutes,
            isLocationStale: isStale,
            serviceArea: p.service_area ?? null,
          };
        });

        return {
          mode: 'FLEET_MONITOR',
          databaseAvailable: true,
          dispatchSettings,
          targetPickup: activeJourneys[0] || null,
          events: [],
          locationLogs: [],
          milestones: activeJourneys[0]
            ? buildCanonicalJourneyMilestones(activeJourneys[0], [])
            : [],
          activeJourneys,
          partners,
        };
      } catch {
        return {
          mode: 'FLEET_MONITOR',
          databaseAvailable: false,
          dispatchSettings,
          targetPickup: null,
          events: [],
          locationLogs: [],
          milestones: [],
          activeJourneys: [],
          partners: [],
        };
      }
    }

    // 2. Single Journey Mode (with strict role-based ownership check)
    let row = null;

    if (pickupId || effectiveCode) {
      let lookupSql = '';
      let lookupParam = '';
      if (pickupId && isValidUuid(pickupId)) {
        lookupSql = `${JOURNEY_SELECT_SQL} WHERE pr.id = $1 LIMIT 1`;
        lookupParam = pickupId;
      } else {
        const codeCandidate = (effectiveCode || pickupId || '').trim().toUpperCase();
        lookupSql = `${JOURNEY_SELECT_SQL} WHERE UPPER(pr.request_code) = $1 LIMIT 1`;
        lookupParam = codeCandidate;
      }

      const res = await query(lookupSql, [lookupParam]);
      if (!res.rows || res.rows.length === 0) {
        const notFoundErr = new Error(
          `Pickup request '${effectiveCode || pickupId}' was not found in EcoTrack.`
        );
        notFoundErr.statusCode = 404;
        notFoundErr.code = 'AI_LOGISTICS_PICKUP_NOT_FOUND';
        throw notFoundErr;
      }

      row = res.rows[0];

      // Enforce strict ownership per role
      if (user.role === ROLES.CITIZEN && row.citizen_id !== user.id) {
        const forbiddenErr = new Error(
          'You are not authorized to access tracking or logistics details for another citizen\'s pickup request.'
        );
        forbiddenErr.statusCode = 403;
        forbiddenErr.code = 'AI_LOGISTICS_FORBIDDEN';
        throw forbiddenErr;
      }
      if (user.role === ROLES.COLLECTION_PARTNER && row.assigned_partner_id !== user.id) {
        const forbiddenErr = new Error(
          'Collection partners can only analyze logistics journeys assigned to their account.'
        );
        forbiddenErr.statusCode = 403;
        forbiddenErr.code = 'AI_LOGISTICS_FORBIDDEN';
        throw forbiddenErr;
      }
      if (user.role === ROLES.RECYCLER && row.assigned_recycler_id !== user.id) {
        const forbiddenErr = new Error(
          'Recyclers can only analyze logistics journeys assigned to their recycling facility.'
        );
        forbiddenErr.statusCode = 403;
        forbiddenErr.code = 'AI_LOGISTICS_FORBIDDEN';
        throw forbiddenErr;
      }
    } else {
      // Auto-select latest relevant pickup for the authenticated user
      let latestSql = '';
      let latestParams = [];

      if (user.role === ROLES.CITIZEN) {
        latestSql = `${JOURNEY_SELECT_SQL} WHERE pr.citizen_id = $1 ORDER BY pr.created_at DESC LIMIT 1`;
        latestParams = [user.id];
      } else if (user.role === ROLES.COLLECTION_PARTNER) {
        latestSql = `${JOURNEY_SELECT_SQL} WHERE pr.assigned_partner_id = $1 ORDER BY pr.updated_at DESC LIMIT 1`;
        latestParams = [user.id];
      } else if (user.role === ROLES.RECYCLER) {
        latestSql = `${JOURNEY_SELECT_SQL} WHERE pr.assigned_recycler_id = $1 ORDER BY pr.updated_at DESC LIMIT 1`;
        latestParams = [user.id];
      } else {
        latestSql = `${JOURNEY_SELECT_SQL} ORDER BY pr.created_at DESC LIMIT 1`;
        latestParams = [];
      }

      const res = await query(latestSql, latestParams);
      row = res.rows?.[0] || null;
    }

    if (!row) {
      return {
        mode: 'SINGLE_JOURNEY',
        databaseAvailable: true,
        dispatchSettings,
        targetPickup: null,
        events: [],
        locationLogs: [],
        milestones: [],
        activeJourneys: [],
        partners: [],
      };
    }

    const targetPickup = formatJourneyRow(row, {
      referenceTime,
      staleThresholdMinutes: dispatchSettings.staleLocationThresholdMinutes,
    });

    const { events, locationLogs } = await loadPickupEventsAndLocationLogs(
      targetPickup.id,
      targetPickup.assignedPartner?.id || null
    );
    const milestones = buildCanonicalJourneyMilestones(targetPickup, events);

    return {
      mode: 'SINGLE_JOURNEY',
      databaseAvailable: true,
      dispatchSettings,
      targetPickup,
      events,
      locationLogs,
      milestones,
      activeJourneys: [targetPickup],
      partners: [],
    };
  }

  return {
    resolveLogisticsContext,
  };
}

export const defaultLogisticsContextProvider = createLogisticsContextProvider();
