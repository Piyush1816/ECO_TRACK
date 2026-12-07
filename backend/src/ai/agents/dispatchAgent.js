import { Type } from '@google/genai';
import {
  calculateHaversineDistanceKm,
  doServiceAreasMatch,
  normalizeServiceArea,
  rankEligiblePartners,
} from '../../utils/geo.js';
import { defaultDispatchContextProvider } from '../context/dispatchContextProvider.js';
import { validateAndNormalizeAgentResponse } from '../validators/aiValidators.js';

export const DISPATCH_RESPONSE_SCHEMA = Object.freeze({
  type: Type.OBJECT,
  properties: {
    answer: {
      type: Type.STRING,
      description:
        'Clear advisory explanation of the dispatch evaluation and partner recommendation grounded strictly in the deterministic calculations.',
    },
    keyPoints: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '2 to 5 concise takeaways covering recommended partner, workload, distance, and eligibility.',
    },
    suggestedFollowUps: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '2 to 3 relevant follow-up questions.',
    },
    disclaimer: {
      type: Type.STRING,
      description:
        'Explicit advisory reminder: "AI Recommendation — Not an Actual Assignment. The Stage 9 dispatch engine remains authoritative."',
    },
  },
  required: ['answer', 'keyPoints', 'suggestedFollowUps', 'disclaimer'],
});

export const SCORING_METHODOLOGY_DESCRIPTION =
  'Stage 9 Deterministic Eligibility + Advisory Scoring (0–100): Only active, AVAILABLE collection partners below maxActiveJobs who have not previously rejected/timed-out for the pickup and satisfy either Haversine distance <= serviceRadiusKm (primary) or explicit case-insensitive serviceArea match (fallback) are eligible. For GPS-matched partners, Dispatch Score = Proximity Score (0–60 pts: 60 * (1 - distanceKm / serviceRadiusKm)) + Workload Capacity Headroom Score (0–40 pts: 40 * (1 - activeJobsCount / maxActiveJobs)). For service-area fallback matches where GPS coordinates are unavailable, Base Area Score = 45 pts + Workload Capacity Headroom Score (0–40 pts, max 85). Ineligible partners receive a score of 0.';

function hasValidCoordinates(lat, lng) {
  return (
    lat !== null &&
    lat !== undefined &&
    lng !== null &&
    lng !== undefined &&
    Number.isFinite(Number(lat)) &&
    Number.isFinite(Number(lng))
  );
}

/**
 * Deterministically evaluates all collection partners for a pickup request
 * using EcoTrack's Stage 9 Haversine, service-radius, workload-cap, and
 * service-area fallback rules.
 *
 * Never mutates pickup_requests or dispatch_assignments.
 */
export function evaluateDispatchDeterministically({
  targetPickup,
  partners = [],
  excludedPartnerIds = [],
  dispatchSettings = {
    acceptanceTimeoutMinutes: 15,
    maxActiveJobsPerPartner: 3,
    defaultServiceRadiusKm: 25,
  },
}) {
  const defaultMaxJobs = Number(dispatchSettings?.maxActiveJobsPerPartner || 3);
  const defaultRadiusKm = Number(dispatchSettings?.defaultServiceRadiusKm || 25);
  const excludedSet = new Set((excludedPartnerIds || []).map((id) => String(id)));
  const missingData = [];

  const pickupHasCoords = hasValidCoordinates(
    targetPickup?.pickupLatitude,
    targetPickup?.pickupLongitude
  );
  const pickupAreaNorm = normalizeServiceArea(targetPickup?.serviceArea);

  if (!targetPickup) {
    missingData.push(
      'No specific pickup request was selected; evaluating general partner fleet availability and workload capacity.'
    );
  } else {
    if (!pickupHasCoords) {
      missingData.push(
        'Pickup GPS coordinates (pickupLatitude, pickupLongitude) are unavailable; Haversine distance-based ranking cannot be calculated reliably.'
      );
    }
    if (!pickupAreaNorm) {
      missingData.push(
        'Pickup serviceArea is not specified; service-area fallback matching is unavailable if GPS coordinates are missing.'
      );
    }
  }

  const partnersMissingCoords = (partners || []).filter(
    (p) => !hasValidCoordinates(p?.latitude, p?.longitude)
  );
  if (partnersMissingCoords.length > 0) {
    missingData.push(
      `${partnersMissingCoords.length} collection partner(s) (${partnersMissingCoords
        .map((p) => p.fullName || p.id)
        .join(', ')}) do not have GPS coordinates configured.`
    );
  }

  // Normalize partner objects so both { id, fullName } and { partnerId, partnerName } work seamlessly
  const normalizedPartners = (partners || []).map((p) => {
    if (!p || typeof p !== 'object') return p;
    return {
      ...p,
      id: p.id || p.partnerId,
      partnerId: p.partnerId || p.id,
      fullName: p.fullName || p.partnerName,
      partnerName: p.partnerName || p.fullName,
    };
  });

  // Use authoritative Stage 9 rankEligiblePartners when targetPickup is provided
  const stage9Ranked = targetPickup
    ? rankEligiblePartners({
        pickup: {
          pickupLatitude: pickupHasCoords ? Number(targetPickup.pickupLatitude) : null,
          pickupLongitude: pickupHasCoords ? Number(targetPickup.pickupLongitude) : null,
          serviceArea: targetPickup.serviceArea || null,
          pickupAddress: targetPickup.pickupAddress || '',
        },
        partners: normalizedPartners,
        excludedPartnerIds,
        defaultMaxActiveJobs: defaultMaxJobs,
        defaultServiceRadiusKm: defaultRadiusKm,
      })
    : [];

  const stage9EligibleById = new Map();
  stage9Ranked.forEach((entry, index) => {
    stage9EligibleById.set(String(entry.id), {
      rank: index + 1,
      matchMode: entry.matchMode,
      distanceKm: entry.distanceKm ?? null,
    });
  });

  const eligiblePartners = [];
  const ineligiblePartners = [];

  for (const partner of normalizedPartners) {
    if (!partner || !partner.id) continue;

    const partnerId = String(partner.id);
    const partnerName = partner.fullName || null;
    const isActive = partner.isActive !== false;
    const role = partner.role || 'COLLECTION_PARTNER';
    const availabilityStatus = partner.availabilityStatus || 'UNAVAILABLE';
    const activeWorkload = Number(partner.activeJobsCount ?? 0);
    const maxJobCapacity = Number(partner.maxActiveJobs ?? defaultMaxJobs);
    const serviceRadiusKm = Number(partner.serviceRadiusKm ?? defaultRadiusKm);
    const partnerHasCoords = hasValidCoordinates(partner.latitude, partner.longitude);
    const partnerAreaNorm = normalizeServiceArea(partner.serviceArea);

    const distanceKm =
      pickupHasCoords && partnerHasCoords
        ? calculateHaversineDistanceKm(
            targetPickup.pickupLatitude,
            targetPickup.pickupLongitude,
            partner.latitude,
            partner.longitude
          )
        : null;

    const ineligibilityReasons = [];

    if (role !== 'COLLECTION_PARTNER') {
      ineligibilityReasons.push(`Account role is ${role} (must be COLLECTION_PARTNER).`);
    }
    if (!isActive) {
      ineligibilityReasons.push('Partner account is inactive (is_active = false).');
    }
    if (availabilityStatus !== 'AVAILABLE') {
      ineligibilityReasons.push(
        `Partner availability status is ${availabilityStatus} (must be AVAILABLE).`
      );
    }
    if (excludedSet.has(partnerId)) {
      ineligibilityReasons.push(
        'Partner previously rejected or timed out on an assignment offer for this pickup request.'
      );
    }
    if (!Number.isFinite(activeWorkload) || activeWorkload >= maxJobCapacity) {
      ineligibilityReasons.push(
        `Partner is at maximum active job capacity (${activeWorkload}/${maxJobCapacity} active jobs).`
      );
    }

    if (targetPickup) {
      if (pickupHasCoords) {
        if (partnerHasCoords) {
          if (distanceKm !== null && distanceKm > serviceRadiusKm) {
            // Check if partner was rescued by service-area fallback when zero geo matches existed
            if (!stage9EligibleById.has(partnerId)) {
              ineligibilityReasons.push(
                `Estimated distance (${distanceKm.toFixed(2)} km) exceeds partner service radius (${serviceRadiusKm} km).`
              );
            }
          }
        } else if (!stage9EligibleById.has(partnerId)) {
          ineligibilityReasons.push(
            'Partner lacks GPS coordinates for Haversine distance evaluation and was not matched by service-area fallback.'
          );
        }
      } else {
        // Pickup lacks GPS coordinates -> requires explicit serviceArea match
        if (!pickupAreaNorm) {
          ineligibilityReasons.push(
            'Pickup lacks both GPS coordinates and serviceArea; automatic spatial/area matching cannot verify coverage.'
          );
        } else if (!partnerAreaNorm || !doServiceAreasMatch(targetPickup.serviceArea, partner.serviceArea)) {
          ineligibilityReasons.push(
            `Partner service area ("${partner.serviceArea || 'unconfigured'}") does not match pickup service area ("${targetPickup.serviceArea}").`
          );
        }
      }
    }

    const stage9Match = stage9EligibleById.get(partnerId);
    const isEligible = targetPickup
      ? Boolean(stage9Match) && ineligibilityReasons.length === 0
      : ineligibilityReasons.length === 0;

    if (isEligible) {
      const matchMode = stage9Match?.matchMode || (partnerHasCoords ? 'FLEET_AVAILABLE' : 'SERVICE_AREA_ONLY');
      const proximityScore =
        distanceKm !== null && serviceRadiusKm > 0
          ? Math.max(
              0,
              Math.round(60 * (1 - Math.min(distanceKm, serviceRadiusKm) / serviceRadiusKm))
            )
          : 45; // Capped base score when GPS distance is unavailable
      const capacityScore =
        maxJobCapacity > 0
          ? Math.max(0, Math.round(40 * (1 - activeWorkload / maxJobCapacity)))
          : 0;
      const dispatchScore = Math.min(100, proximityScore + capacityScore);

      const reasons = [];
      if (distanceKm !== null) {
        reasons.push(
          `Within service radius: ${distanceKm.toFixed(2)} km away (limit: ${serviceRadiusKm} km).`
        );
      } else if (matchMode === 'SERVICE_AREA_MATCH') {
        reasons.push(
          `Matched by explicit service area ("${partner.serviceArea}") because GPS distance was unavailable.`
        );
      }
      reasons.push(
        `Status is AVAILABLE with ${activeWorkload}/${maxJobCapacity} active jobs (${maxJobCapacity - activeWorkload} job slot(s) free).`
      );

      eligiblePartners.push({
        partnerId,
        partnerName,
        estimatedDistanceKm: distanceKm,
        availabilityStatus,
        currentActiveWorkload: activeWorkload,
        maximumJobCapacity: maxJobCapacity,
        serviceRadiusKm,
        serviceArea: partner.serviceArea || null,
        coordinatesAvailable: partnerHasCoords,
        matchMode,
        rank: stage9Match?.rank || eligiblePartners.length + 1,
        dispatchScore,
        scoreBreakdown: {
          proximityOrAreaScore: proximityScore,
          capacityHeadroomScore: capacityScore,
          totalScore: dispatchScore,
        },
        eligibilityResult: 'ELIGIBLE',
        reasons,
        note: reasons.join(' '),
      });
    } else {
      if (ineligibilityReasons.length === 0 && targetPickup) {
        ineligibilityReasons.push(
          'Not selected in primary geographic tier because another eligible partner matched via Haversine GPS distance.'
        );
      }
      ineligiblePartners.push({
        partnerId,
        partnerName,
        estimatedDistanceKm: distanceKm,
        availabilityStatus,
        currentActiveWorkload: activeWorkload,
        maximumJobCapacity: maxJobCapacity,
        serviceRadiusKm,
        serviceArea: partner.serviceArea || null,
        coordinatesAvailable: partnerHasCoords,
        dispatchScore: 0,
        eligibilityResult: 'INELIGIBLE',
        ineligibilityReasons,
        reasons: ineligibilityReasons,
      });
    }
  }

  // Sort eligiblePartners in authoritative Stage 9 rank order (or lowest workload if no targetPickup)
  eligiblePartners.sort((a, b) => {
    if (a.rank !== b.rank) return a.rank - b.rank;
    if (a.currentActiveWorkload !== b.currentActiveWorkload) {
      return a.currentActiveWorkload - b.currentActiveWorkload;
    }
    return String(a.partnerId).localeCompare(String(b.partnerId));
  });

  const recommended = eligiblePartners[0] || null;
  const alternatives = eligiblePartners.slice(1);

  const reasonsForRecommendation = [];
  if (recommended) {
    if (recommended.estimatedDistanceKm !== null) {
      reasonsForRecommendation.push(
        `Nearest eligible AVAILABLE partner at ${recommended.estimatedDistanceKm.toFixed(2)} km (within ${recommended.serviceRadiusKm} km service radius).`
      );
    } else {
      reasonsForRecommendation.push(
        `Eligible AVAILABLE partner matching service area "${recommended.serviceArea || 'configured area'}" (GPS distance unavailable).`
      );
    }
    reasonsForRecommendation.push(
      `Active workload is ${recommended.currentActiveWorkload}/${recommended.maximumJobCapacity} jobs (below maximum cap of ${recommended.maximumJobCapacity}).`
    );
    reasonsForRecommendation.push(
      `Advisory Dispatch Score: ${recommended.dispatchScore}/100 (Proximity/Area: ${recommended.scoreBreakdown.proximityOrAreaScore}/60, Capacity Headroom: ${recommended.scoreBreakdown.capacityHeadroomScore}/40).`
    );
    if (alternatives.length > 0) {
      reasonsForRecommendation.push(
        `Ranked ahead of ${alternatives.length} alternative eligible partner(s) using Stage 9 primary distance and secondary workload tie-breaking rules.`
      );
    }
  } else {
    reasonsForRecommendation.push(
      'No collection partner currently satisfies all Stage 9 eligibility requirements (active account, AVAILABLE status, below maxActiveJobs cap, not previously rejected/timed-out, and within service radius or matching service area).'
    );
    if (!pickupHasCoords && !pickupAreaNorm && targetPickup) {
      reasonsForRecommendation.push(
        'Pickup lacks both GPS coordinates and an explicit serviceArea, so automatic spatial/area matching cannot verify partner coverage.'
      );
    }
  }

  const confidenceLevel = !targetPickup
    ? 'MEDIUM'
    : pickupHasCoords && recommended?.estimatedDistanceKm !== null
      ? 'HIGH'
      : pickupAreaNorm
        ? 'MEDIUM'
        : 'LOW';

  return {
    advisoryBanner: 'AI Recommendation — Not an Actual Assignment',
    advisoryOnly: true,
    mutationPerformed: false,
    recommendedPartnerId: recommended ? recommended.partnerId : null,
    recommendedPartnerName: recommended ? recommended.partnerName : null,
    estimatedDistanceKm: recommended ? recommended.estimatedDistanceKm : null,
    availabilityStatus: recommended ? recommended.availabilityStatus : null,
    currentActiveWorkload: recommended ? recommended.currentActiveWorkload : null,
    maximumJobCapacity: recommended ? recommended.maximumJobCapacity : null,
    eligibilityResult: recommended
      ? 'ELIGIBLE_PARTNER_FOUND'
      : 'NO_ELIGIBLE_PARTNER',
    reasonsForRecommendation,
    recommendedPartner: recommended,
    alternativeEligiblePartners: alternatives,
    ineligiblePartners,
    scoringMethodology: SCORING_METHODOLOGY_DESCRIPTION,
    confidenceLevel,
    missingData,
    dispatchSettings,
    targetPickup: targetPickup
      ? {
          id: targetPickup.id || null,
          requestCode: targetPickup.requestCode || null,
          status: targetPickup.status || null,
          pickupAddress: targetPickup.pickupAddress || null,
          pickupLatitude: pickupHasCoords ? Number(targetPickup.pickupLatitude) : null,
          pickupLongitude: pickupHasCoords ? Number(targetPickup.pickupLongitude) : null,
          serviceArea: targetPickup.serviceArea || null,
          preferredPickupDate: targetPickup.preferredPickupDate || null,
          itemsSummary: targetPickup.itemsSummary || null,
          estimatedWeightKg:
            targetPickup.estimatedWeightKg !== null &&
            targetPickup.estimatedWeightKg !== undefined
              ? Number(targetPickup.estimatedWeightKg)
              : null,
          existingAssignedPartnerId:
            targetPickup.assignedPartnerId ||
            targetPickup.existingAssignedPartnerId ||
            null,
          existingAssignedPartnerName:
            targetPickup.assignedPartnerName ||
            targetPickup.existingAssignedPartnerName ||
            null,
        }
      : null,
  };
}

/**
 * Factory creating the Phase 2 Operational Intelligent Dispatch Agent.
 * - Uses deterministic Stage 9 Haversine, radius, workload, and availability calculations.
 * - Uses Gemini only to explain and interpret the deterministic results.
 * - Never executes SQL, never alters dispatch_assignments or pickup_requests, and never claims an assignment occurred.
 */
export function createDispatchAgent({
  geminiClient,
  contextProvider,
  dispatchContextProvider,
} = {}) {
  const resolvedProvider =
    dispatchContextProvider || contextProvider || defaultDispatchContextProvider;

  async function execute({
    user,
    prompt,
    pickupId = null,
    requestCode = null,
    simulatedPickup = null,
    requireAdminForFleet = false,
  }) {
    const context = await resolvedProvider.getDispatchEvaluationContext({
      user,
      pickupId,
      requestCode,
      simulatedPickup,
      requireAdminForFleet,
      prompt,
    });

    if (
      context.mode === 'LIVE_DISPATCH_RECOMMENDATION' &&
      !context.databaseAvailable &&
      (!Array.isArray(context.partners) || context.partners.length === 0)
    ) {
      const dbOfflineDispatch = {
        advisoryBanner: 'AI Recommendation — Not an Actual Assignment',
        advisoryOnly: true,
        mutationPerformed: false,
        recommendedPartnerId: null,
        recommendedPartnerName: null,
        estimatedDistanceKm: null,
        availabilityStatus: null,
        currentActiveWorkload: null,
        maximumJobCapacity: null,
        eligibilityResult: 'DATABASE_UNAVAILABLE',
        reasonsForRecommendation: [
          context.databaseUnavailableReason ||
            'Live database access is temporarily unavailable; partner availability, coordinates, and workloads could not be queried.',
        ],
        recommendedPartner: null,
        alternativeEligiblePartners: [],
        ineligiblePartners: [],
        scoringMethodology: SCORING_METHODOLOGY_DESCRIPTION,
        confidenceLevel: 'LOW',
        missingData: ['partnerFleet: UNKNOWN (DATABASE_UNAVAILABLE)'],
        targetPickup: null,
      };

      const systemInstruction = `You are the EcoTrack Phase 2 Operational Intelligent Dispatch Agent.
The user requested a live dispatch recommendation, but the PostgreSQL database is temporarily unreachable.
State clearly that live operational partner evaluation is unavailable and never fabricate partner names, coordinates, or workloads.
Return valid JSON with answer, keyPoints, suggestedFollowUps, and disclaimer.`;

      const { rawText, model } = await geminiClient.generateStructuredResponse({
        prompt: `${prompt}\n\nBACKEND CONTEXT:\n${JSON.stringify(dbOfflineDispatch)}`,
        systemInstruction,
        responseSchema: DISPATCH_RESPONSE_SCHEMA,
      });

      const validatedOutput = validateAndNormalizeAgentResponse(rawText);
      return {
        output: {
          ...validatedOutput,
          dispatchRecommendation: dbOfflineDispatch,
        },
        model,
        dispatchRecommendation: dbOfflineDispatch,
        contextMetadata: {
          mode: context.mode,
          databaseAvailable: Boolean(context.databaseAvailable),
        },
      };
    }

    const dispatchRecommendation =
      context.mode !== 'GENERAL_DISPATCH_EXPLANATION'
        ? evaluateDispatchDeterministically({
            targetPickup: context.targetPickup,
            partners: context.partners,
            excludedPartnerIds: context.excludedPartnerIds,
            dispatchSettings: context.dispatchSettings,
          })
        : null;

    const systemInstruction = `You are the EcoTrack Phase 2 Operational Intelligent Dispatch Agent.
ROLE & NON-NEGOTIABLE SAFETY BOUNDARIES:
1. You are strictly advisory ("AI Recommendation — Not an Actual Assignment"). The deterministic Stage 9 dispatch engine remains authoritative.
2. Never claim that a recommendation is a confirmed assignment, and never claim to have modified pickup status, partner availability, or dispatch_assignments.
3. Never invent or override the deterministic Haversine distances, service-radius checks, active job counts, maxActiveJobs caps, or eligibility results provided below.
4. When location/GPS coordinates are missing, explicitly note that distance-based ranking cannot be calculated reliably and explain whether service-area fallback applied.

DISPATCH EVALUATION MODE: ${context.mode}
DETERMINISTIC DISPATCH EVALUATION DATA:
${dispatchRecommendation ? JSON.stringify(dispatchRecommendation, null, 2) : `General Dispatch Explanation Mode (Dispatch Settings: acceptanceTimeoutMinutes=${context.dispatchSettings.acceptanceTimeoutMinutes}, maxActiveJobsPerPartner=${context.dispatchSettings.maxActiveJobsPerPartner}, defaultServiceRadiusKm=${context.dispatchSettings.defaultServiceRadiusKm} km). Scoring Methodology: ${SCORING_METHODOLOGY_DESCRIPTION}`}`;

    const { rawText, model } = await geminiClient.generateStructuredResponse({
      prompt,
      systemInstruction,
      responseSchema: DISPATCH_RESPONSE_SCHEMA,
    });

    const validatedOutput = validateAndNormalizeAgentResponse(rawText);

    return {
      output: {
        ...validatedOutput,
        dispatchRecommendation,
      },
      model,
      dispatchRecommendation,
      contextMetadata: {
        mode: context.mode,
        databaseAvailable: Boolean(context.databaseAvailable),
      },
    };
  }

  return {
    execute,
  };
}
