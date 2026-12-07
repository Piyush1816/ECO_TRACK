import crypto from 'crypto';
import {
  query,
  withTransaction,
  ensurePickupDeviceItemsSchema,
  ensureLogisticsDispatchSchema,
  ensurePickupIdempotencySchema,
  ensureLiveLogisticsSchema,
} from '../config/db.js';
import {
  DISPATCH_ASSIGNMENT_SOURCES,
  DISPATCH_OFFER_STATUSES,
  LOGISTICS_EVENT_TYPES,
  PICKUP_STATUSES,
  ROLES,
} from '../utils/constants.js';
import { escapeLikePattern } from '../utils/validators.js';
import { extractStoredDeviceItems } from '../utils/deviceItems.js';
import { calculateHaversineDistanceKm } from '../utils/geo.js';
import {
  autoAssignPickupInTransaction,
  fetchPickupLogisticsEvents,
  getDispatchSettings,
  processExpiredAssignments,
  recordLogisticsEvent,
} from './dispatchService.js';

const EDITABLE_PICKUP_STATUSES = new Set([
  PICKUP_STATUSES.PENDING,
  PICKUP_STATUSES.UNASSIGNED,
  PICKUP_STATUSES.REASSIGNMENT_REQUIRED,
]);

const CANCELLABLE_PICKUP_STATUSES = new Set([
  PICKUP_STATUSES.PENDING,
  PICKUP_STATUSES.UNASSIGNED,
  PICKUP_STATUSES.REASSIGNMENT_REQUIRED,
  PICKUP_STATUSES.ASSIGNED,
  PICKUP_STATUSES.ACCEPTED,
  PICKUP_STATUSES.PICKUP_IN_PROGRESS,
]);

const NON_CANCELLABLE_COMPLETED_STATUSES = new Set([
  PICKUP_STATUSES.COLLECTED,
  PICKUP_STATUSES.DELIVERY_IN_PROGRESS,
  PICKUP_STATUSES.AWAITING_RECYCLER_VERIFICATION,
  PICKUP_STATUSES.DELIVERED,
  PICKUP_STATUSES.RECYCLED,
]);

const ACTIVE_CITIZEN_LOCATION_VISIBILITY_STATUSES = new Set([
  PICKUP_STATUSES.ACCEPTED,
  PICKUP_STATUSES.PICKUP_IN_PROGRESS,
  PICKUP_STATUSES.COLLECTED,
  PICKUP_STATUSES.DELIVERY_IN_PROGRESS,
]);

function createHttpError(statusCode, message, details = null) {
  const err = new Error(message);
  err.statusCode = statusCode;
  if (details) {
    err.details = details;
  }
  return err;
}

/**
 * Generates a unique human-readable pickup request code matching EcoTrack conventions
 * (e.g., REQ-2026-A3F91C2E).
 */
export function generatePickupRequestCode(referenceDate = new Date()) {
  const year = referenceDate.getUTCFullYear();
  const randomSuffix = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `REQ-${year}-${randomSuffix}`;
}

/**
 * Computes authorized partner live location telemetry for citizen & tracking consumers.
 * Strictly enforces:
 * 1. Partner location is ONLY exposed during active assigned journey statuses
 *    (ACCEPTED, PICKUP_IN_PROGRESS, COLLECTED, DELIVERY_IN_PROGRESS).
 * 2. Partner must have explicit location_sharing_enabled = true.
 * 3. Stale locations (> staleThresholdMinutes) are never reported as live.
 * 4. Haversine distance & estimated arrival window are computed ONLY when valid
 *    non-stale partner coordinates and destination coordinates exist.
 */
export function buildAuthorizedPartnerLiveLocation(
  row,
  { referenceTime = new Date(), staleThresholdMinutes = 15 } = {}
) {
  if (!row.assigned_partner_id) {
    return {
      authorized: false,
      trackingState: 'UNASSIGNED',
      locationSharingEnabled: false,
      isStale: false,
      ageMinutes: null,
      staleThresholdMinutes,
      lastUpdatedAt: null,
      coordinates: null,
      routeEstimate: null,
      statusMessage: 'No collection partner is assigned yet.',
    };
  }

  const effectiveStatus =
    row.status === PICKUP_STATUSES.ASSIGNED && row.partner_accepted_at
      ? PICKUP_STATUSES.ACCEPTED
      : row.status;

  const isInActiveTransitWindow =
    ACTIVE_CITIZEN_LOCATION_VISIBILITY_STATUSES.has(effectiveStatus);
  const sharingEnabled = Boolean(row.assigned_partner_location_sharing_enabled);
  const lastUpdatedAt = row.assigned_partner_last_location_updated_at ?? null;

  if (!isInActiveTransitWindow) {
    return {
      authorized: false,
      trackingState: 'OUTSIDE_ACTIVE_TRANSIT',
      locationSharingEnabled: sharingEnabled,
      isStale: false,
      ageMinutes: null,
      staleThresholdMinutes,
      lastUpdatedAt: null,
      coordinates: null,
      routeEstimate: null,
      statusMessage:
        effectiveStatus === PICKUP_STATUSES.ASSIGNED
          ? 'Partner location becomes visible once the partner accepts the pickup assignment and enables location sharing.'
          : 'Active transit journey has concluded; live partner GPS sharing is closed.',
    };
  }

  if (!sharingEnabled) {
    return {
      authorized: false,
      trackingState: 'SHARING_DISABLED',
      locationSharingEnabled: false,
      isStale: false,
      ageMinutes: null,
      staleThresholdMinutes,
      lastUpdatedAt,
      coordinates: null,
      routeEstimate: null,
      statusMessage:
        'Assigned partner has not enabled live browser GPS sharing. Journey progress is tracked via verified milestone updates.',
    };
  }

  const partnerLat =
    row.assigned_partner_latitude !== null && row.assigned_partner_latitude !== undefined
      ? Number(row.assigned_partner_latitude)
      : null;
  const partnerLng =
    row.assigned_partner_longitude !== null && row.assigned_partner_longitude !== undefined
      ? Number(row.assigned_partner_longitude)
      : null;

  if (partnerLat === null || partnerLng === null || !Number.isFinite(partnerLat) || !Number.isFinite(partnerLng)) {
    return {
      authorized: false,
      trackingState: 'NO_GPS_RECORDED',
      locationSharingEnabled: true,
      isStale: false,
      ageMinutes: null,
      staleThresholdMinutes,
      lastUpdatedAt,
      coordinates: null,
      routeEstimate: null,
      statusMessage:
        'Location sharing is enabled, awaiting first GPS coordinate ping from partner browser.',
    };
  }

  const nowMs =
    referenceTime instanceof Date ? referenceTime.getTime() : new Date(referenceTime).getTime();
  const updatedMs = lastUpdatedAt ? new Date(lastUpdatedAt).getTime() : NaN;
  const ageMinutes = Number.isFinite(updatedMs)
    ? Math.max(0, Number(((nowMs - updatedMs) / 60000).toFixed(1)))
    : null;
  const isStale =
    ageMinutes === null || ageMinutes > Number(staleThresholdMinutes || 15);

  const isDeliveryLeg =
    effectiveStatus === PICKUP_STATUSES.COLLECTED ||
    effectiveStatus === PICKUP_STATUSES.DELIVERY_IN_PROGRESS;

  const destLat = isDeliveryLeg
    ? row.assigned_recycler_latitude !== null && row.assigned_recycler_latitude !== undefined
      ? Number(row.assigned_recycler_latitude)
      : null
    : row.pickup_latitude !== null && row.pickup_latitude !== undefined
      ? Number(row.pickup_latitude)
      : null;
  const destLng = isDeliveryLeg
    ? row.assigned_recycler_longitude !== null && row.assigned_recycler_longitude !== undefined
      ? Number(row.assigned_recycler_longitude)
      : null
    : row.pickup_longitude !== null && row.pickup_longitude !== undefined
      ? Number(row.pickup_longitude)
      : null;

  let routeEstimate = null;
  if (
    destLat !== null &&
    destLng !== null &&
    Number.isFinite(destLat) &&
    Number.isFinite(destLng)
  ) {
    const distanceRemainingKm = calculateHaversineDistanceKm(
      partnerLat,
      partnerLng,
      destLat,
      destLng
    );
    if (distanceRemainingKm !== null) {
      // Conservative urban e-waste collection van speed range: 18 - 28 km/h + 3 min buffer
      const minMinutes = Math.max(2, Math.round((distanceRemainingKm / 28) * 60) + 2);
      const maxMinutes = Math.max(minMinutes + 3, Math.round((distanceRemainingKm / 18) * 60) + 5);
      routeEstimate = {
        leg: isDeliveryLeg ? 'TO_RECYCLING_CENTRE' : 'TO_CITIZEN_PICKUP',
        destinationLabel: isDeliveryLeg
          ? row.assigned_recycler_facility_name ||
            row.assigned_recycler_name ||
            'Designated Recycling Centre'
          : row.pickup_address || 'Citizen Pickup Address',
        destinationLatitude: destLat,
        destinationLongitude: destLng,
        distanceRemainingKm,
        // Never claim a live ETA if the partner's location is stale
        estimatedArrivalMinutesRange: isStale ? null : { min: minMinutes, max: maxMinutes },
        isEstimated: true,
        calculationBasis: 'Haversine straight-line distance at 18–28 km/h urban transit speed',
      };
    }
  }

  return {
    authorized: true,
    trackingState: isStale ? 'STALE_GPS' : 'LIVE_GPS',
    locationSharingEnabled: true,
    isStale,
    ageMinutes,
    staleThresholdMinutes,
    lastUpdatedAt,
    coordinates: {
      latitude: partnerLat,
      longitude: partnerLng,
      accuracyM:
        row.assigned_partner_location_accuracy_m !== null &&
        row.assigned_partner_location_accuracy_m !== undefined
          ? Number(row.assigned_partner_location_accuracy_m)
          : null,
    },
    routeEstimate,
    statusMessage: isStale
      ? `Last known partner GPS was recorded ${ageMinutes !== null ? `${ageMinutes} min ago` : 'earlier'} (stale threshold: ${staleThresholdMinutes} min). Browser geolocation may pause when the partner's browser tab is closed or backgrounded.`
      : `Live partner GPS updated ${ageMinutes !== null ? `${ageMinutes} min ago` : 'recently'}.`,
  };
}

/**
 * Formats a joined PostgreSQL pickup_requests row into a safe API response object.
 * Never exposes password hashes, unauthorized partner coordinates, or internal admin secrets.
 */
export function formatPickupRequest(row, options = {}) {
  const partnerLiveLocation = buildAuthorizedPartnerLiveLocation(row, options);

  return {
    id: row.id,
    requestCode: row.request_code,
    citizenId: row.citizen_id,
    category: {
      id: row.category_id,
      code: row.category_code,
      name: row.category_name,
    },
    itemsSummary: row.items_summary,
    deviceItems: extractStoredDeviceItems(row.device_items),
    estimatedWeightKg: Number(row.estimated_weight_kg),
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
    preferredPickupDate: row.preferred_pickup_date,
    status: row.status,
    notes: row.notes ?? null,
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
          fullName: row.assigned_partner_name ?? null,
          availabilityStatus: row.assigned_partner_availability_status ?? null,
          locationSharingEnabled: Boolean(row.assigned_partner_location_sharing_enabled),
          lastLocationUpdatedAt: row.assigned_partner_last_location_updated_at ?? null,
        }
      : null,
    partnerLiveLocation,
    assignedRecycler: row.assigned_recycler_id
      ? {
          id: row.assigned_recycler_id,
          fullName: row.assigned_recycler_name ?? null,
          facilityName: row.assigned_recycler_facility_name || row.assigned_recycler_name || null,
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
 * Builds the 11-step canonical journey milestone summary from real pickup timestamps and append-only events.
 */
export function buildCanonicalJourneyMilestones(pickup, events = []) {
  const eventMap = {};
  for (const evt of events) {
    if (evt?.eventType) {
      if (evt.eventType === LOGISTICS_EVENT_TYPES.ADMIN_MANUAL_ASSIGNED) {
        eventMap[LOGISTICS_EVENT_TYPES.PARTNER_ASSIGNED] = evt;
      } else {
        eventMap[evt.eventType] = evt;
      }
    }
  }

  const statusOrder = {
    PENDING: 1,
    UNASSIGNED: 1,
    REASSIGNMENT_REQUIRED: 1,
    ASSIGNED: 2,
    ACCEPTED: 3,
    PICKUP_IN_PROGRESS: 4,
    COLLECTED: 7,
    DELIVERY_IN_PROGRESS: 8,
    AWAITING_RECYCLER_VERIFICATION: 10,
    DELIVERED: 11,
    RECYCLED: 11,
    CANCELLED: 0,
  };

  let activeRank = statusOrder[pickup.status] ?? 1;
  if (pickup.status === PICKUP_STATUSES.PICKUP_IN_PROGRESS) {
    if (pickup.collectionStartedAt || eventMap[LOGISTICS_EVENT_TYPES.COLLECTION_STARTED]) {
      activeRank = 6;
    } else if (
      pickup.arrivedAtPickupAt ||
      eventMap[LOGISTICS_EVENT_TYPES.PARTNER_ARRIVED_AT_PICKUP]
    ) {
      activeRank = 5;
    }
  } else if (pickup.status === PICKUP_STATUSES.DELIVERY_IN_PROGRESS) {
    if (
      pickup.arrivedAtRecyclerAt ||
      eventMap[LOGISTICS_EVENT_TYPES.PARTNER_ARRIVED_AT_RECYCLER]
    ) {
      activeRank = 9;
    }
  }

  const steps = [
    {
      stepNumber: 1,
      key: 'REQUEST_CREATED',
      label: 'Request Created',
      timestamp:
        eventMap[LOGISTICS_EVENT_TYPES.REQUEST_SUBMITTED]?.createdAt || pickup.createdAt || null,
      confirmationSource: 'SYSTEM_RECORD',
    },
    {
      stepNumber: 2,
      key: 'PARTNER_ASSIGNED',
      label: 'Partner Assigned',
      timestamp:
        eventMap[LOGISTICS_EVENT_TYPES.PARTNER_ASSIGNED]?.createdAt ||
        (pickup.assignedPartner ? pickup.createdAt : null),
      confirmationSource: 'AUTOMATIC_OR_ADMIN_DISPATCH',
    },
    {
      stepNumber: 3,
      key: 'PARTNER_ACCEPTED',
      label: 'Partner Accepted',
      timestamp:
        pickup.partnerAcceptedAt ||
        eventMap[LOGISTICS_EVENT_TYPES.PARTNER_ACCEPTED]?.createdAt ||
        null,
      confirmationSource: 'MANUAL_PARTNER_CONFIRMATION',
    },
    {
      stepNumber: 4,
      key: 'PARTNER_EN_ROUTE_TO_PICKUP',
      label: 'Partner En Route to Pickup',
      timestamp:
        pickup.pickupStartedAt ||
        eventMap[LOGISTICS_EVENT_TYPES.PICKUP_STARTED]?.createdAt ||
        null,
      confirmationSource: 'MANUAL_PARTNER_CONFIRMATION',
    },
    {
      stepNumber: 5,
      key: 'PARTNER_ARRIVED_AT_PICKUP',
      label: 'Partner Arrived at Pickup',
      timestamp:
        pickup.arrivedAtPickupAt ||
        eventMap[LOGISTICS_EVENT_TYPES.PARTNER_ARRIVED_AT_PICKUP]?.createdAt ||
        null,
      confirmationSource: 'MANUAL_PARTNER_CONFIRMATION',
    },
    {
      stepNumber: 6,
      key: 'COLLECTION_IN_PROGRESS',
      label: 'Collection In Progress',
      timestamp:
        pickup.collectionStartedAt ||
        eventMap[LOGISTICS_EVENT_TYPES.COLLECTION_STARTED]?.createdAt ||
        null,
      confirmationSource: 'MANUAL_PARTNER_CONFIRMATION',
    },
    {
      stepNumber: 7,
      key: 'EWASTE_COLLECTED',
      label: 'E-Waste Collected',
      timestamp:
        pickup.collectionRecord?.collectionDate ||
        eventMap[LOGISTICS_EVENT_TYPES.EWASTE_COLLECTED]?.createdAt ||
        null,
      confirmationSource: 'PARTNER_WEIGHT_AND_DEVICE_VERIFICATION',
    },
    {
      stepNumber: 8,
      key: 'EN_ROUTE_TO_RECYCLING_CENTRE',
      label: 'En Route to Recycling Centre',
      timestamp:
        pickup.deliveryStartedAt ||
        pickup.deliveryRecord?.startedAt ||
        eventMap[LOGISTICS_EVENT_TYPES.DELIVERY_STARTED]?.createdAt ||
        null,
      confirmationSource: 'MANUAL_PARTNER_CONFIRMATION',
    },
    {
      stepNumber: 9,
      key: 'ARRIVED_AT_RECYCLING_CENTRE',
      label: 'Arrived at Recycling Centre',
      timestamp:
        pickup.arrivedAtRecyclerAt ||
        eventMap[LOGISTICS_EVENT_TYPES.PARTNER_ARRIVED_AT_RECYCLER]?.createdAt ||
        null,
      confirmationSource: 'MANUAL_PARTNER_CONFIRMATION',
    },
    {
      stepNumber: 10,
      key: 'DELIVERED_TO_RECYCLING_CENTRE',
      label: 'Delivered to Recycling Centre',
      timestamp:
        pickup.deliveredAt ||
        pickup.deliveryRecord?.deliveredAt ||
        eventMap[LOGISTICS_EVENT_TYPES.DELIVERY_SUBMITTED]?.createdAt ||
        null,
      confirmationSource: 'PARTNER_HANDOVER_SUBMISSION',
    },
    {
      stepNumber: 11,
      key: 'RECYCLER_VERIFIED_HANDOVER',
      label: 'Recycler Verified Handover',
      timestamp:
        pickup.recyclerVerifiedAt ||
        pickup.deliveryRecord?.verifiedAt ||
        eventMap[LOGISTICS_EVENT_TYPES.RECYCLER_DELIVERY_VERIFIED]?.createdAt ||
        null,
      confirmationSource: 'RECYCLER_RECEIPT_VERIFICATION',
    },
  ];

  const isCancelled = pickup.status === PICKUP_STATUSES.CANCELLED;

  return steps.map((s) => {
    const completed = !isCancelled && (s.stepNumber <= activeRank || Boolean(s.timestamp));
    const current = !isCancelled && s.stepNumber === activeRank;
    return {
      ...s,
      completed,
      current,
    };
  });
}

export const HYDRATED_PICKUP_SELECT = `
  SELECT
    pr.id,
    pr.request_code,
    pr.citizen_id,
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
    dr.started_at AS delivery_record_started_at,
    dr.delivered_at AS delivery_record_delivered_at,
    dr.verified_at AS delivery_record_verified_at
  FROM pickup_requests pr
  INNER JOIN ewaste_categories ec ON ec.id = pr.category_id
  LEFT JOIN users partner ON partner.id = pr.assigned_partner_id
  LEFT JOIN users recycler ON recycler.id = pr.assigned_recycler_id
  LEFT JOIN collection_records cr ON cr.pickup_request_id = pr.id
  LEFT JOIN delivery_records dr ON dr.pickup_request_id = pr.id
`;

async function resolveActiveCategory(dbClient, { categoryId, categoryCode }) {
  const exec = dbClient ? dbClient.query.bind(dbClient) : query;

  if (categoryId && categoryCode) {
    const result = await exec(
      `SELECT id, code, name
       FROM ewaste_categories
       WHERE id = $1 AND UPPER(code) = $2 AND is_active = TRUE`,
      [categoryId.trim(), categoryCode.trim().toUpperCase()]
    );
    if (result.rows.length === 0) {
      throw createHttpError(
        400,
        'The supplied categoryId and categoryCode do not match an active e-waste category.'
      );
    }
    return result.rows[0];
  }

  if (categoryId) {
    const result = await exec(
      `SELECT id, code, name
       FROM ewaste_categories
       WHERE id = $1 AND is_active = TRUE`,
      [categoryId.trim()]
    );
    if (result.rows.length === 0) {
      throw createHttpError(400, 'Selected e-waste category does not exist or is inactive.');
    }
    return result.rows[0];
  }

  if (categoryCode) {
    const result = await exec(
      `SELECT id, code, name
       FROM ewaste_categories
       WHERE UPPER(code) = $1 AND is_active = TRUE`,
      [categoryCode.trim().toUpperCase()]
    );
    if (result.rows.length === 0) {
      throw createHttpError(400, 'Selected e-waste category code does not exist or is inactive.');
    }
    return result.rows[0];
  }

  throw createHttpError(400, 'A valid e-waste category (categoryId or categoryCode) is required.');
}

async function fetchHydratedPickupById(dbClient, pickupId, citizenId) {
  const exec = dbClient ? dbClient.query.bind(dbClient) : query;
  const result = await exec(
    `${HYDRATED_PICKUP_SELECT}
     WHERE pr.id = $1 AND pr.citizen_id = $2`,
    [pickupId, citizenId]
  );
  return result.rows[0] || null;
}

/**
 * Creates a new pickup request for an authenticated citizen and immediately runs
 * the server-side Automatic Partner Assignment Engine inside the transaction.
 */
export async function createPickupRequest({
  citizenId,
  categoryId = null,
  categoryCode = null,
  deviceItems = null,
  itemsSummary,
  estimatedWeightKg,
  preferredPickupDate,
  pickupAddress,
  pickupLatitude = null,
  pickupLongitude = null,
  serviceArea = null,
  notes = null,
  idempotencyKey = null,
}) {
  await ensurePickupDeviceItemsSchema();
  await ensureLogisticsDispatchSchema();
  await ensureLiveLogisticsSchema();

  const normalizedIdempotencyKey =
    typeof idempotencyKey === 'string' && idempotencyKey.trim().length > 0
      ? idempotencyKey.trim().slice(0, 128)
      : null;

  let idempotencyColumnReady = false;
  if (normalizedIdempotencyKey) {
    const schemaResult = await ensurePickupIdempotencySchema();
    idempotencyColumnReady = Boolean(schemaResult?.applied);
  }

  return withTransaction(async (client) => {
    if (normalizedIdempotencyKey && idempotencyColumnReady) {
      const existingRes = await client.query(
        `SELECT id
         FROM pickup_requests
         WHERE citizen_id = $1 AND idempotency_key = $2
         LIMIT 1`,
        [citizenId, normalizedIdempotencyKey]
      );
      if (existingRes.rows.length > 0) {
        const existingRow = await fetchHydratedPickupById(
          client,
          existingRes.rows[0].id,
          citizenId
        );
        if (existingRow) {
          const existingPickup = formatPickupRequest(existingRow);
          return {
            pickup: existingPickup,
            dispatch: existingPickup.assignedPartner
              ? {
                  assigned: true,
                  status: existingPickup.status,
                  partner: {
                    id: existingPickup.assignedPartner.id,
                    fullName: existingPickup.assignedPartner.fullName,
                    distanceKm: existingPickup.assignmentDistanceKm,
                    matchMode:
                      existingPickup.assignmentDistanceKm !== null
                        ? 'HAVERSINE_DISTANCE'
                        : 'SERVICE_AREA',
                  },
                }
              : {
                  assigned: false,
                  status: existingPickup.status,
                  reason: 'NO_ELIGIBLE_PARTNER',
                },
            idempotentReplay: true,
          };
        }
      }
    }

    const category = await resolveActiveCategory(client, { categoryId, categoryCode });

    const maxAttempts = 3;
    let createdId = null;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const requestCode = generatePickupRequestCode();
      const savepointName = `sp_create_pickup_${attempt}`;

      await client.query(`SAVEPOINT ${savepointName}`);
      try {
        const insertSql =
          normalizedIdempotencyKey && idempotencyColumnReady
            ? `INSERT INTO pickup_requests (
                 request_code,
                 citizen_id,
                 category_id,
                 assigned_partner_id,
                 items_summary,
                 device_items,
                 estimated_weight_kg,
                 pickup_address,
                 pickup_latitude,
                 pickup_longitude,
                 service_area,
                 preferred_pickup_date,
                 status,
                 notes,
                 idempotency_key
               )
               VALUES ($1, $2, $3, NULL, $4, $5::jsonb, $6, $7, $8, $9, $10, $11::date, $12, $13, $14)
               RETURNING id`
            : `INSERT INTO pickup_requests (
                 request_code,
                 citizen_id,
                 category_id,
                 assigned_partner_id,
                 items_summary,
                 device_items,
                 estimated_weight_kg,
                 pickup_address,
                 pickup_latitude,
                 pickup_longitude,
                 service_area,
                 preferred_pickup_date,
                 status,
                 notes
               )
               VALUES ($1, $2, $3, NULL, $4, $5::jsonb, $6, $7, $8, $9, $10, $11::date, $12, $13)
               RETURNING id`;

        const insertParams = [
          requestCode,
          citizenId,
          category.id,
          itemsSummary.trim(),
          deviceItems ? JSON.stringify(deviceItems) : null,
          estimatedWeightKg,
          pickupAddress.trim(),
          pickupLatitude,
          pickupLongitude,
          serviceArea,
          preferredPickupDate.trim(),
          PICKUP_STATUSES.PENDING,
          notes !== null && notes !== undefined && notes.trim() !== ''
            ? notes.trim()
            : null,
        ];
        if (normalizedIdempotencyKey && idempotencyColumnReady) {
          insertParams.push(normalizedIdempotencyKey);
        }

        const insertResult = await client.query(insertSql, insertParams);
        await client.query(`RELEASE SAVEPOINT ${savepointName}`);
        createdId = insertResult.rows[0].id;
        break;
      } catch (error) {
        await client.query(`ROLLBACK TO SAVEPOINT ${savepointName}`);

        const isIdempotencyCollision =
          normalizedIdempotencyKey &&
          idempotencyColumnReady &&
          error.code === '23505' &&
          typeof error.constraint === 'string' &&
          error.constraint.includes('idempotency');

        if (isIdempotencyCollision) {
          const existingRes = await client.query(
            `SELECT id
             FROM pickup_requests
             WHERE citizen_id = $1 AND idempotency_key = $2
             LIMIT 1`,
            [citizenId, normalizedIdempotencyKey]
          );
          if (existingRes.rows.length > 0) {
            const existingRow = await fetchHydratedPickupById(
              client,
              existingRes.rows[0].id,
              citizenId
            );
            if (existingRow) {
              const existingPickup = formatPickupRequest(existingRow);
              return {
                pickup: existingPickup,
                dispatch: existingPickup.assignedPartner
                  ? {
                      assigned: true,
                      status: existingPickup.status,
                      partner: {
                        id: existingPickup.assignedPartner.id,
                        fullName: existingPickup.assignedPartner.fullName,
                        distanceKm: existingPickup.assignmentDistanceKm,
                        matchMode:
                          existingPickup.assignmentDistanceKm !== null
                            ? 'HAVERSINE_DISTANCE'
                            : 'SERVICE_AREA',
                      },
                    }
                  : {
                      assigned: false,
                      status: existingPickup.status,
                      reason: 'NO_ELIGIBLE_PARTNER',
                    },
                idempotentReplay: true,
              };
            }
          }
        }

        const isRequestCodeCollision =
          error.code === '23505' &&
          typeof error.constraint === 'string' &&
          error.constraint.includes('request_code');

        if (!isRequestCodeCollision || attempt === maxAttempts) {
          throw error;
        }
      }
    }

    await recordLogisticsEvent(client, {
      pickupRequestId: createdId,
      eventType: LOGISTICS_EVENT_TYPES.REQUEST_SUBMITTED,
      actorId: citizenId,
      actorRole: ROLES.CITIZEN,
      fromStatus: null,
      toStatus: PICKUP_STATUSES.PENDING,
      summary: `Pickup request submitted for ${itemsSummary.trim()} (est. ${estimatedWeightKg} kg).`,
      metadata: {
        estimatedWeightKg,
        hasCoordinates: pickupLatitude !== null && pickupLongitude !== null,
        serviceArea,
      },
    });

    // Run automatic server-side partner dispatch
    const dispatch = await autoAssignPickupInTransaction(client, {
      pickupId: createdId,
      source: DISPATCH_ASSIGNMENT_SOURCES.AUTO_DISPATCH,
      actorId: citizenId,
      actorRole: ROLES.CITIZEN,
      fallbackStatus: PICKUP_STATUSES.UNASSIGNED,
    });

    const hydratedRow = await fetchHydratedPickupById(client, createdId, citizenId);
    return {
      pickup: formatPickupRequest(hydratedRow),
      dispatch,
      idempotentReplay: false,
    };
  });
}

/**
 * Returns paginated pickup requests owned exclusively by the authenticated citizen.
 */
export async function getCitizenPickupRequests({
  citizenId,
  page = 1,
  limit = 10,
  status = null,
  categoryId = null,
  categoryCode = null,
  search = null,
}) {
  await ensureLiveLogisticsSchema();
  // Opportunistically process any expired dispatch acceptance windows
  await processExpiredAssignments().catch(() => {});

  const conditions = ['pr.citizen_id = $1'];
  const params = [citizenId];

  if (status) {
    params.push(status);
    conditions.push(`pr.status = $${params.length}`);
  }

  if (categoryId) {
    params.push(categoryId.trim());
    conditions.push(`pr.category_id = $${params.length}`);
  }

  if (categoryCode) {
    params.push(categoryCode.trim().toUpperCase());
    conditions.push(`UPPER(ec.code) = $${params.length}`);
  }

  if (search) {
    const escapedSearch = `%${escapeLikePattern(search.trim())}%`;
    params.push(escapedSearch);
    const paramIndex = params.length;
    conditions.push(
      `(pr.request_code ILIKE $${paramIndex} ESCAPE '\\' OR pr.items_summary ILIKE $${paramIndex} ESCAPE '\\' OR ec.name ILIKE $${paramIndex} ESCAPE '\\')`
    );
  }

  const whereClause = `WHERE ${conditions.join(' AND ')}`;

  const countResult = await query(
    `SELECT COUNT(*)::int AS total_items
     FROM pickup_requests pr
     INNER JOIN ewaste_categories ec ON ec.id = pr.category_id
     ${whereClause}`,
    params
  );

  const totalItems = countResult.rows[0]?.total_items ?? 0;
  const totalPages = totalItems === 0 ? 0 : Math.ceil(totalItems / limit);
  const offset = (page - 1) * limit;

  const listParams = [...params, limit, offset];
  const limitParamIdx = params.length + 1;
  const offsetParamIdx = params.length + 2;

  const listResult = await query(
    `${HYDRATED_PICKUP_SELECT}
     ${whereClause}
     ORDER BY pr.created_at DESC, pr.id DESC
     LIMIT $${limitParamIdx} OFFSET $${offsetParamIdx}`,
    listParams
  );

  return {
    items: listResult.rows.map((r) => formatPickupRequest(r)),
    pagination: {
      page,
      limit,
      totalItems,
      totalPages,
      hasNextPage: page < totalPages,
      hasPreviousPage: page > 1,
    },
  };
}

/**
 * Returns a single pickup request owned by the authenticated citizen.
 */
export async function getCitizenPickupRequestById({ citizenId, pickupId }) {
  await ensureLiveLogisticsSchema();
  const row = await fetchHydratedPickupById(null, pickupId, citizenId);
  if (!row) {
    throw createHttpError(404, 'Pickup request not found.');
  }
  return formatPickupRequest(row);
}

/**
 * Returns the citizen's pickup request along with its sanitized chronological
 * logistics timeline events and 11-step canonical journey summary.
 * Verifies strict citizen ownership.
 */
export async function getCitizenPickupTimeline({ citizenId, pickupId }) {
  await ensureLiveLogisticsSchema();
  await processExpiredAssignments().catch(() => {});

  const [row, settings] = await Promise.all([
    fetchHydratedPickupById(null, pickupId, citizenId),
    getDispatchSettings(),
  ]);
  if (!row) {
    throw createHttpError(404, 'Pickup request not found.');
  }

  const events = await fetchPickupLogisticsEvents(pickupId, {
    includeInternalMetadata: false,
  });

  const pickup = formatPickupRequest(row, {
    staleThresholdMinutes: settings.staleLocationThresholdMinutes || 15,
  });
  const milestones = buildCanonicalJourneyMilestones(pickup, events);

  return {
    pickup,
    events,
    journeySummary: {
      milestones,
      partnerLiveLocation: pickup.partnerLiveLocation,
      completedStepsCount: milestones.filter((m) => m.completed).length,
      totalStepsCount: milestones.length,
    },
  };
}

/**
 * Updates editable fields of a citizen's pickup request inside a transaction.
 * Permitted only before partner assignment/acceptance (PENDING, UNASSIGNED, REASSIGNMENT_REQUIRED).
 */
export async function updateCitizenPickupRequest({ citizenId, pickupId, updates }) {
  return withTransaction(async (client) => {
    const existingResult = await client.query(
      `SELECT id, citizen_id, status
       FROM pickup_requests
       WHERE id = $1 AND citizen_id = $2
       FOR UPDATE`,
      [pickupId, citizenId]
    );

    if (existingResult.rows.length === 0) {
      throw createHttpError(404, 'Pickup request not found.');
    }

    const existing = existingResult.rows[0];
    if (!EDITABLE_PICKUP_STATUSES.has(existing.status)) {
      throw createHttpError(
        409,
        `Pickup request cannot be edited once it is in ${existing.status} status. Only unassigned or pending requests can be updated.`
      );
    }

    const collectionResult = await client.query(
      `SELECT id FROM collection_records WHERE pickup_request_id = $1 FOR UPDATE`,
      [pickupId]
    );
    if (collectionResult.rows.length > 0) {
      throw createHttpError(
        409,
        'Pickup request cannot be edited because a collection record already exists.'
      );
    }

    const setClauses = [];
    const params = [];

    if (updates.categoryId !== undefined || updates.categoryCode !== undefined) {
      const category = await resolveActiveCategory(client, {
        categoryId: updates.categoryId,
        categoryCode: updates.categoryCode,
      });
      params.push(category.id);
      setClauses.push(`category_id = $${params.length}`);
    }

    if (updates.itemsSummary !== undefined) {
      params.push(updates.itemsSummary.trim());
      setClauses.push(`items_summary = $${params.length}`);
    }

    if (updates.deviceItems !== undefined) {
      params.push(updates.deviceItems ? JSON.stringify(updates.deviceItems) : null);
      setClauses.push(`device_items = $${params.length}::jsonb`);
    }

    if (updates.estimatedWeightKg !== undefined) {
      params.push(updates.estimatedWeightKg);
      setClauses.push(`estimated_weight_kg = $${params.length}`);
    }

    if (updates.preferredPickupDate !== undefined) {
      params.push(updates.preferredPickupDate.trim());
      setClauses.push(`preferred_pickup_date = $${params.length}::date`);
    }

    if (updates.pickupAddress !== undefined) {
      params.push(updates.pickupAddress.trim());
      setClauses.push(`pickup_address = $${params.length}`);
    }

    if (updates.pickupLatitude !== undefined) {
      params.push(updates.pickupLatitude);
      setClauses.push(`pickup_latitude = $${params.length}`);
    }

    if (updates.pickupLongitude !== undefined) {
      params.push(updates.pickupLongitude);
      setClauses.push(`pickup_longitude = $${params.length}`);
    }

    if (updates.serviceArea !== undefined) {
      params.push(updates.serviceArea);
      setClauses.push(`service_area = $${params.length}`);
    }

    if (updates.notes !== undefined) {
      const normalizedNotes =
        updates.notes === null || updates.notes.trim() === ''
          ? null
          : updates.notes.trim();
      params.push(normalizedNotes);
      setClauses.push(`notes = $${params.length}`);
    }

    if (setClauses.length === 0) {
      throw createHttpError(400, 'At least one editable field must be provided.');
    }

    params.push(pickupId);
    const idParamIdx = params.length;
    params.push(citizenId);
    const citizenParamIdx = params.length;

    await client.query(
      `UPDATE pickup_requests
       SET ${setClauses.join(', ')}
       WHERE id = $${idParamIdx}
         AND citizen_id = $${citizenParamIdx}`,
      params
    );

    const dispatchLocationUpdated =
      updates.serviceArea !== undefined ||
      updates.pickupLatitude !== undefined ||
      updates.pickupLongitude !== undefined;

    if (dispatchLocationUpdated) {
      await autoAssignPickupInTransaction(client, {
        pickupId,
        source: DISPATCH_ASSIGNMENT_SOURCES.AUTO_RETRY,
        actorId: citizenId,
        actorRole: ROLES.CITIZEN,
        fallbackStatus: existing.status,
        recordFailureEvent: false,
      });
    }

    const updatedRow = await fetchHydratedPickupById(client, pickupId, citizenId);
    return formatPickupRequest(updatedRow);
  });
}

/**
 * Cancels an eligible citizen pickup request inside a transaction.
 * Preserves the row in PostgreSQL (status -> CANCELLED) and cancels any open offer.
 */
export async function cancelCitizenPickupRequest({
  citizenId,
  pickupId,
  reason = null,
}) {
  return withTransaction(async (client) => {
    const existingResult = await client.query(
      `SELECT id, request_code, citizen_id, status, notes
       FROM pickup_requests
       WHERE id = $1 AND citizen_id = $2
       FOR UPDATE`,
      [pickupId, citizenId]
    );

    if (existingResult.rows.length === 0) {
      throw createHttpError(404, 'Pickup request not found.');
    }

    const existing = existingResult.rows[0];

    if (existing.status === PICKUP_STATUSES.CANCELLED) {
      throw createHttpError(409, 'This pickup request has already been cancelled.');
    }

    if (NON_CANCELLABLE_COMPLETED_STATUSES.has(existing.status)) {
      throw createHttpError(
        409,
        `Cannot cancel a pickup request that is already in ${existing.status} status.`
      );
    }

    if (!CANCELLABLE_PICKUP_STATUSES.has(existing.status)) {
      throw createHttpError(
        409,
        `Pickup request in ${existing.status} status is not eligible for cancellation.`
      );
    }

    const collectionResult = await client.query(
      `SELECT id, verification_status
       FROM collection_records
       WHERE pickup_request_id = $1
       FOR UPDATE`,
      [pickupId]
    );

    if (collectionResult.rows.length > 0) {
      throw createHttpError(
        409,
        'Cannot cancel a pickup request that already has a recorded or verified collection.'
      );
    }

    let nextNotes = existing.notes;
    if (reason && reason.trim().length > 0) {
      const cancellationLine = `[Cancelled by citizen]: ${reason.trim()}`;
      nextNotes = existing.notes
        ? `${existing.notes}\n${cancellationLine}`
        : cancellationLine;
    }

    await client.query(
      `UPDATE dispatch_assignments
       SET offer_status = $1,
           responded_at = COALESCE(responded_at, NOW())
       WHERE pickup_request_id = $2
         AND offer_status IN ($3, $4)`,
      [
        DISPATCH_OFFER_STATUSES.CANCELLED,
        pickupId,
        DISPATCH_OFFER_STATUSES.PENDING,
        DISPATCH_OFFER_STATUSES.ACCEPTED,
      ]
    );

    await client.query(
      `UPDATE pickup_requests
       SET status = $1,
           acceptance_expires_at = NULL,
           notes = $2
       WHERE id = $3 AND citizen_id = $4`,
      [PICKUP_STATUSES.CANCELLED, nextNotes, pickupId, citizenId]
    );

    await recordLogisticsEvent(client, {
      pickupRequestId: pickupId,
      eventType: LOGISTICS_EVENT_TYPES.REQUEST_CANCELLED,
      actorId: citizenId,
      actorRole: ROLES.CITIZEN,
      fromStatus: existing.status,
      toStatus: PICKUP_STATUSES.CANCELLED,
      summary: reason
        ? `Pickup request cancelled by citizen: ${reason.trim()}`
        : 'Pickup request cancelled by citizen.',
      metadata: {},
    });

    const cancelledRow = await fetchHydratedPickupById(client, pickupId, citizenId);
    return formatPickupRequest(cancelledRow);
  });
}
