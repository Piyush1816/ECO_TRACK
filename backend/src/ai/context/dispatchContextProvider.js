import {
  query as defaultQuery,
  isDatabaseConfigured as defaultIsDatabaseConfigured,
} from '../../config/db.js';
import { env } from '../../config/env.js';
import {
  DISPATCH_OFFER_STATUSES,
  ROLES,
} from '../../utils/constants.js';
import { ACTIVE_WORKLOAD_STATUSES } from '../../services/dispatchService.js';
import { extractPickupReferenceFromInput } from './pickupContextProvider.js';

function createContextError(statusCode, message, code) {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

const DISPATCH_PICKUP_SELECT_SQL = `
  SELECT
    pr.id,
    pr.request_code,
    pr.citizen_id,
    pr.category_id,
    ec.code AS category_code,
    ec.name AS category_name,
    pr.items_summary,
    pr.estimated_weight_kg,
    pr.pickup_address,
    pr.pickup_latitude,
    pr.pickup_longitude,
    pr.service_area,
    TO_CHAR(pr.preferred_pickup_date, 'YYYY-MM-DD') AS preferred_pickup_date,
    pr.status,
    pr.assigned_partner_id,
    partner.full_name AS assigned_partner_name,
    pr.assignment_distance_km,
    pr.acceptance_expires_at,
    pr.created_at
  FROM pickup_requests pr
  LEFT JOIN ewaste_categories ec ON ec.id = pr.category_id
  LEFT JOIN users partner ON partner.id = pr.assigned_partner_id
`;

function sanitizeDispatchPickupRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    requestCode: row.request_code,
    citizenId: row.citizen_id,
    category: {
      id: row.category_id ?? null,
      code: row.category_code ?? null,
      name: row.category_name ?? null,
    },
    itemsSummary: row.items_summary ?? null,
    estimatedWeightKg:
      row.estimated_weight_kg !== null && row.estimated_weight_kg !== undefined
        ? Number(row.estimated_weight_kg)
        : null,
    pickupAddress: row.pickup_address ?? null,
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
    status: row.status ?? null,
    assignedPartnerId: row.assigned_partner_id ?? null,
    assignedPartnerName: row.assigned_partner_name ?? null,
    assignmentDistanceKm:
      row.assignment_distance_km !== null &&
      row.assignment_distance_km !== undefined
        ? Number(row.assignment_distance_km)
        : null,
  };
}

/**
 * Modular read-only context provider for the Phase 2 Intelligent Dispatch Agent.
 * - Uses parameterized SQL only.
 * - Never mutates pickup_requests, dispatch_assignments, or partner records.
 * - Restricts sensitive cross-partner dispatch recommendations and fleet comparisons to ADMIN.
 * - Degrades safely when PostgreSQL is unavailable without fabricating partners or coordinates.
 */
export function createDispatchContextProvider({
  query = defaultQuery,
  isDatabaseConfigured = defaultIsDatabaseConfigured,
} = {}) {
  async function loadDispatchSettings() {
    try {
      const res = await query(
        `SELECT acceptance_timeout_minutes, max_active_jobs_per_partner, default_service_radius_km
         FROM dispatch_settings
         WHERE id = 1`
      );
      if (res.rows.length > 0) {
        return {
          acceptanceTimeoutMinutes: Number(res.rows[0].acceptance_timeout_minutes),
          maxActiveJobsPerPartner: Number(res.rows[0].max_active_jobs_per_partner),
          defaultServiceRadiusKm: Number(res.rows[0].default_service_radius_km),
        };
      }
    } catch {
      // Fallback to env defaults
    }
    return {
      acceptanceTimeoutMinutes: env.dispatch?.acceptanceTimeoutMinutes || 15,
      maxActiveJobsPerPartner: env.dispatch?.maxActiveJobsPerPartner || 3,
      defaultServiceRadiusKm: env.dispatch?.defaultServiceRadiusKm || 25,
    };
  }

  async function getDispatchEvaluationContext({
    user,
    pickupId = null,
    requestCode = null,
    simulatedPickup = null,
    requireAdminForFleet = false,
    prompt = '',
  }) {
    if (!user || !user.id || !user.role) {
      throw createContextError(
        403,
        'Authenticated user context is required for dispatch evaluation.',
        'AI_UNAUTHORIZED_ROLE'
      );
    }

    if (
      user.role !== ROLES.ADMIN &&
      user.role !== ROLES.COLLECTION_PARTNER
    ) {
      throw createContextError(
        403,
        `Your role (${user.role}) is not authorized to access the Intelligent Dispatch Agent. Allowed roles: ADMIN, COLLECTION_PARTNER.`,
        'AI_ROLE_FORBIDDEN'
      );
    }

    const ref = extractPickupReferenceFromInput({ pickupId, requestCode, prompt });
    const asksForFleetComparisonOrRecommendation =
      requireAdminForFleet ||
      Boolean(ref.pickupId || ref.requestCode || simulatedPickup) ||
      /\b(?:recommend|best\s+collection\s+partner|best\s+partner|compare\s+(?:the\s+)?(?:workloads|eligible\s+partners|partners)|which\s+(?:available\s+)?(?:collection\s+)?partners?\s+(?:is|are)|ineligible\s+partners?)\b/i.test(
        prompt
      );

    // Sensitive Admin dispatch analysis (cross-partner comparison & pickup recommendations) is Admin-only
    if (asksForFleetComparisonOrRecommendation && user.role !== ROLES.ADMIN) {
      throw createContextError(
        403,
        'Sensitive multi-partner dispatch recommendations and partner fleet comparisons are restricted to ADMIN users.',
        'AI_ROLE_FORBIDDEN'
      );
    }

    // For COLLECTION_PARTNER asking general methodology questions ("How is partner eligibility evaluated?")
    if (user.role === ROLES.COLLECTION_PARTNER) {
      return {
        mode: 'GENERAL_DISPATCH_EXPLANATION',
        databaseAvailable: isDatabaseConfigured(),
        dispatchSettings: {
          acceptanceTimeoutMinutes: env.dispatch?.acceptanceTimeoutMinutes || 15,
          maxActiveJobsPerPartner: env.dispatch?.maxActiveJobsPerPartner || 3,
          defaultServiceRadiusKm: env.dispatch?.defaultServiceRadiusKm || 25,
        },
        targetPickup: null,
        partners: [],
        excludedPartnerIds: [],
      };
    }

    if (!isDatabaseConfigured()) {
      return {
        mode: asksForFleetComparisonOrRecommendation
          ? 'LIVE_DISPATCH_RECOMMENDATION'
          : 'GENERAL_DISPATCH_EXPLANATION',
        databaseAvailable: false,
        databaseUnavailableReason:
          'PostgreSQL database is not configured or temporarily unavailable. Live partner fleet and pickup coordinates cannot be queried.',
        dispatchSettings: {
          acceptanceTimeoutMinutes: env.dispatch?.acceptanceTimeoutMinutes || 15,
          maxActiveJobsPerPartner: env.dispatch?.maxActiveJobsPerPartner || 3,
          defaultServiceRadiusKm: env.dispatch?.defaultServiceRadiusKm || 25,
        },
        targetPickup: simulatedPickup || null,
        partners: [],
        excludedPartnerIds: [],
      };
    }

    try {
      const dispatchSettings = await loadDispatchSettings();

      // Load all collection partners (both active/inactive and available/unavailable) so the
      // Dispatch Agent can deterministically evaluate BOTH eligible and ineligible partners
      const partnersRes = await query(
        `SELECT
           u.id,
           u.full_name,
           u.role,
           u.is_active,
           u.availability_status,
           u.latitude,
           u.longitude,
           u.service_area,
           u.service_radius_km,
           u.max_active_jobs,
           COALESCE(w.active_jobs_count, 0)::int AS active_jobs_count
         FROM users u
         LEFT JOIN (
           SELECT assigned_partner_id, COUNT(*)::int AS active_jobs_count
           FROM pickup_requests
           WHERE assigned_partner_id IS NOT NULL
             AND status = ANY($1::text[])
           GROUP BY assigned_partner_id
         ) w ON w.assigned_partner_id = u.id
         WHERE u.role = $2
         ORDER BY u.full_name ASC, u.id ASC`,
        [ACTIVE_WORKLOAD_STATUSES, ROLES.COLLECTION_PARTNER]
      );

      const partners = partnersRes.rows.map((row) => ({
        id: row.id,
        fullName: row.full_name,
        role: row.role,
        isActive: Boolean(row.is_active),
        availabilityStatus: row.availability_status || 'UNAVAILABLE',
        latitude:
          row.latitude !== null && row.latitude !== undefined
            ? Number(row.latitude)
            : null,
        longitude:
          row.longitude !== null && row.longitude !== undefined
            ? Number(row.longitude)
            : null,
        serviceArea: row.service_area || null,
        serviceRadiusKm:
          row.service_radius_km !== null && row.service_radius_km !== undefined
            ? Number(row.service_radius_km)
            : dispatchSettings.defaultServiceRadiusKm,
        maxActiveJobs:
          row.max_active_jobs !== null && row.max_active_jobs !== undefined
            ? Number(row.max_active_jobs)
            : dispatchSettings.maxActiveJobsPerPartner,
        activeJobsCount: Number(row.active_jobs_count || 0),
      }));

      let targetPickup = null;
      let excludedPartnerIds = [];

      if (simulatedPickup && typeof simulatedPickup === 'object') {
        targetPickup = {
          id: simulatedPickup.id || null,
          requestCode: simulatedPickup.requestCode || 'SIMULATED-PICKUP',
          pickupAddress: simulatedPickup.pickupAddress || null,
          pickupLatitude:
            simulatedPickup.pickupLatitude !== undefined &&
            simulatedPickup.pickupLatitude !== null &&
            simulatedPickup.pickupLatitude !== ''
              ? Number(simulatedPickup.pickupLatitude)
              : null,
          pickupLongitude:
            simulatedPickup.pickupLongitude !== undefined &&
            simulatedPickup.pickupLongitude !== null &&
            simulatedPickup.pickupLongitude !== ''
              ? Number(simulatedPickup.pickupLongitude)
              : null,
          serviceArea: simulatedPickup.serviceArea || null,
          preferredPickupDate: simulatedPickup.preferredPickupDate || null,
          itemsSummary: simulatedPickup.itemsSummary || null,
          estimatedWeightKg:
            simulatedPickup.estimatedWeightKg !== undefined &&
            simulatedPickup.estimatedWeightKg !== null &&
            simulatedPickup.estimatedWeightKg !== ''
              ? Number(simulatedPickup.estimatedWeightKg)
              : null,
          status: simulatedPickup.status || 'UNASSIGNED',
          assignedPartnerId: simulatedPickup.assignedPartnerId || null,
          assignedPartnerName: simulatedPickup.assignedPartnerName || null,
        };
      } else if (ref.pickupId || ref.requestCode) {
        const pickupRes = ref.pickupId
          ? await query(
              `${DISPATCH_PICKUP_SELECT_SQL}
               WHERE pr.id = $1
               LIMIT 1`,
              [ref.pickupId]
            )
          : await query(
              `${DISPATCH_PICKUP_SELECT_SQL}
               WHERE UPPER(pr.request_code) = $1
               LIMIT 1`,
              [ref.requestCode.toUpperCase()]
            );

        if (pickupRes.rows.length === 0) {
          throw createContextError(
            404,
            `Pickup request "${ref.requestCode || ref.pickupId}" was not found for dispatch evaluation.`,
            'AI_PICKUP_NOT_FOUND'
          );
        }
        targetPickup = sanitizeDispatchPickupRow(pickupRes.rows[0]);
      } else if (asksForFleetComparisonOrRecommendation) {
        // Select the chronologically most recent active pickup request (including newly created ASSIGNED pickups)
        const latestRes = await query(
          `${DISPATCH_PICKUP_SELECT_SQL}
           ORDER BY
             CASE
               WHEN pr.status IN ('UNASSIGNED', 'REASSIGNMENT_REQUIRED', 'PENDING', 'ASSIGNED', 'ACCEPTED') THEN 0
               WHEN pr.status NOT IN ('CANCELLED', 'RECYCLED') THEN 1
               ELSE 2
             END ASC,
             pr.created_at DESC
           LIMIT 1`
        );
        targetPickup = sanitizeDispatchPickupRow(latestRes.rows[0] || null);
      }

      if (targetPickup?.id) {
        try {
          const priorRes = await query(
            `SELECT DISTINCT partner_id
             FROM dispatch_assignments
             WHERE pickup_request_id = $1
               AND offer_status IN ($2, $3)`,
            [
              targetPickup.id,
              DISPATCH_OFFER_STATUSES.REJECTED,
              DISPATCH_OFFER_STATUSES.TIMED_OUT,
            ]
          );
          excludedPartnerIds = priorRes.rows.map((r) => String(r.partner_id));
        } catch {
          excludedPartnerIds = [];
        }
      }

      return {
        mode: targetPickup
          ? 'LIVE_DISPATCH_RECOMMENDATION'
          : 'FLEET_WORKLOAD_EVALUATION',
        databaseAvailable: true,
        dispatchSettings,
        targetPickup,
        partners,
        excludedPartnerIds,
      };
    } catch (err) {
      if (err.statusCode) {
        throw err;
      }
      return {
        mode: 'LIVE_DISPATCH_RECOMMENDATION',
        databaseAvailable: false,
        databaseUnavailableReason:
          'PostgreSQL database is temporarily unreachable. Live dispatch partner evaluation is unavailable.',
        dispatchSettings: {
          acceptanceTimeoutMinutes: env.dispatch?.acceptanceTimeoutMinutes || 15,
          maxActiveJobsPerPartner: env.dispatch?.maxActiveJobsPerPartner || 3,
          defaultServiceRadiusKm: env.dispatch?.defaultServiceRadiusKm || 25,
        },
        targetPickup: null,
        partners: [],
        excludedPartnerIds: [],
      };
    }
  }

  return {
    getDispatchEvaluationContext,
  };
}

export const defaultDispatchContextProvider = createDispatchContextProvider();
