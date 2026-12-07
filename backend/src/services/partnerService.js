import {
  query,
  withTransaction,
  ensureLogisticsDispatchSchema,
  ensureLiveLogisticsSchema,
} from '../config/db.js';
import {
  PICKUP_STATUSES,
  PARTNER_WORKFLOW_STAGES,
  PARTNER_STAGE_STATUSES,
  ACCEPTED_OR_BEYOND_STATUSES,
  resolvePartnerWorkflowStage,
  COLLECTION_VERIFICATION_STATUSES,
  DELIVERY_STATUSES,
  DISPATCH_ASSIGNMENT_SOURCES,
  DISPATCH_OFFER_STATUSES,
  LOGISTICS_EVENT_TYPES,
  NOTIFICATION_TYPES,
  PARTNER_AVAILABILITY_STATUSES,
  ROLES,
} from '../utils/constants.js';
import { escapeLikePattern } from '../utils/validators.js';
import { extractStoredDeviceItems } from '../utils/deviceItems.js';
import {
  ACTIVE_WORKLOAD_STATUSES,
  assignDesignatedRecyclerInTransaction,
  autoAssignPickupInTransaction,
  processExpiredAssignments,
  recordLogisticsEvent,
  retryEligibleUnassignedPickups,
} from './dispatchService.js';
import { createNotification, createNotificationIfNotExists } from './notificationService.js';

function createHttpError(statusCode, message, details = null) {
  const err = new Error(message);
  err.statusCode = statusCode;
  if (details) {
    err.details = details;
  }
  return err;
}

/**
 * Formats an assigned pickup row for Collection Partner consumption.
 */
export function formatPartnerPickup(row) {
  const effectiveStatus =
    row.status === PICKUP_STATUSES.ASSIGNED && row.partner_accepted_at
      ? PICKUP_STATUSES.ACCEPTED
      : row.status;
  const isAccepted =
    Boolean(row.partner_accepted_at) || ACCEPTED_OR_BEYOND_STATUSES.includes(effectiveStatus);
  const workflowStage = resolvePartnerWorkflowStage({
    status: effectiveStatus,
    partnerAcceptedAt: row.partner_accepted_at ?? null,
  });

  return {
    id: row.id,
    requestCode: row.request_code,
    status: effectiveStatus,
    workflowStage,
    assignedPartnerId: row.assigned_partner_id,
    partnerAcceptedAt: row.partner_accepted_at ?? null,
    isAccepted,
    pickupStartedAt: row.pickup_started_at ?? null,
    arrivedAtPickupAt: row.arrived_at_pickup_at ?? null,
    collectionStartedAt: row.collection_started_at ?? null,
    deliveryStartedAt: row.delivery_started_at ?? null,
    arrivedAtRecyclerAt: row.arrived_at_recycler_at ?? null,
    deliveredAt: row.delivered_at ?? null,
    recyclerVerifiedAt: row.recycler_verified_at ?? null,
    acceptanceExpiresAt: row.acceptance_expires_at ?? null,
    assignmentDistanceKm:
      row.assignment_distance_km !== null && row.assignment_distance_km !== undefined
        ? Number(row.assignment_distance_km)
        : null,
    category: {
      id: row.category_id,
      code: row.category_code,
      name: row.category_name,
    },
    citizen: {
      id: row.citizen_id,
      fullName: row.citizen_name,
      phone: row.citizen_phone ?? null,
    },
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
    notes: row.notes ?? null,
    collectionRecord: row.collection_record_id
      ? {
          id: row.collection_record_id,
          actualWeightKg: Number(row.actual_weight_kg),
          collectionDate: row.collection_date,
          verificationStatus: row.collection_verification_status,
          notes: row.collection_notes ?? null,
          collectedDeviceItems: extractStoredDeviceItems(row.collected_device_items),
          proofPhotoMeta: row.collection_proof_photo_meta ?? null,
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
          deliveryNotes: row.delivery_notes ?? null,
          receiptNotes: row.receipt_notes ?? null,
          rejectionReason: row.delivery_rejection_reason ?? null,
          proofPhotoMeta: row.delivery_proof_photo_meta ?? null,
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
 * Formats a collection_records row with its linked pickup details.
 */
export function formatPartnerCollectionRecord(row) {
  return {
    id: row.id,
    pickupRequestId: row.pickup_request_id,
    pickupRequestCode: row.pickup_request_code,
    collectionPartnerId: row.collection_partner_id,
    actualWeightKg: Number(row.actual_weight_kg),
    collectionDate: row.collection_date,
    verificationStatus: row.verification_status,
    notes: row.notes ?? null,
    collectedDeviceItems: extractStoredDeviceItems(row.collected_device_items),
    proofPhotoMeta: row.proof_photo_meta ?? null,
    pickup: {
      id: row.pickup_request_id,
      requestCode: row.pickup_request_code,
      status: row.pickup_status,
      itemsSummary: row.items_summary,
      deviceItems: extractStoredDeviceItems(row.device_items),
      estimatedWeightKg: Number(row.estimated_weight_kg),
      pickupAddress: row.pickup_address,
      preferredPickupDate: row.preferred_pickup_date,
      partnerAcceptedAt: row.partner_accepted_at ?? null,
      category: {
        id: row.category_id,
        code: row.category_code,
        name: row.category_name,
      },
      citizen: {
        id: row.citizen_id,
        fullName: row.citizen_name,
        phone: row.citizen_phone ?? null,
      },
    },
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const PARTNER_PICKUP_SELECT = `
  SELECT
    pr.id,
    pr.request_code,
    pr.citizen_id,
    citizen.full_name AS citizen_name,
    citizen.phone AS citizen_phone,
    pr.category_id,
    ec.code AS category_code,
    ec.name AS category_name,
    pr.assigned_partner_id,
    pr.partner_accepted_at,
    pr.pickup_started_at,
    pr.arrived_at_pickup_at,
    pr.collection_started_at,
    pr.delivery_started_at,
    pr.arrived_at_recycler_at,
    pr.delivered_at,
    pr.recycler_verified_at,
    pr.acceptance_expires_at,
    pr.assignment_distance_km,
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
    pr.created_at,
    pr.updated_at,
    cr.id AS collection_record_id,
    cr.actual_weight_kg,
    cr.collection_date,
    cr.verification_status AS collection_verification_status,
    cr.notes AS collection_notes,
    cr.collected_device_items,
    cr.proof_photo_meta AS collection_proof_photo_meta,
    dr.id AS delivery_record_id,
    dr.delivery_status,
    dr.delivered_weight_kg,
    dr.received_weight_kg,
    dr.weight_discrepancy_kg,
    dr.acknowledgement_ref,
    dr.delivery_notes,
    dr.receipt_notes,
    dr.rejection_reason AS delivery_rejection_reason,
    dr.proof_photo_meta AS delivery_proof_photo_meta,
    dr.started_at AS delivery_record_started_at,
    dr.delivered_at AS delivery_record_delivered_at,
    dr.verified_at AS delivery_record_verified_at
  FROM pickup_requests pr
  INNER JOIN ewaste_categories ec ON ec.id = pr.category_id
  INNER JOIN users citizen ON citizen.id = pr.citizen_id
  LEFT JOIN users recycler ON recycler.id = pr.assigned_recycler_id
  LEFT JOIN collection_records cr ON cr.pickup_request_id = pr.id
  LEFT JOIN delivery_records dr ON dr.pickup_request_id = pr.id
`;

const PARTNER_COLLECTION_SELECT = `
  SELECT
    cr.id,
    cr.pickup_request_id,
    cr.collection_partner_id,
    cr.actual_weight_kg,
    cr.collection_date,
    cr.verification_status,
    cr.notes,
    cr.collected_device_items,
    cr.proof_photo_meta,
    cr.created_at,
    cr.updated_at,
    pr.request_code AS pickup_request_code,
    pr.status AS pickup_status,
    pr.items_summary,
    pr.device_items,
    pr.estimated_weight_kg,
    pr.pickup_address,
    TO_CHAR(pr.preferred_pickup_date, 'YYYY-MM-DD') AS preferred_pickup_date,
    pr.partner_accepted_at,
    pr.category_id,
    ec.code AS category_code,
    ec.name AS category_name,
    pr.citizen_id,
    citizen.full_name AS citizen_name,
    citizen.phone AS citizen_phone
  FROM collection_records cr
  INNER JOIN pickup_requests pr ON pr.id = cr.pickup_request_id
  INNER JOIN ewaste_categories ec ON ec.id = pr.category_id
  INNER JOIN users citizen ON citizen.id = pr.citizen_id
`;

async function fetchAssignedPickupById(dbClient, pickupId, partnerId) {
  const exec = dbClient ? dbClient.query.bind(dbClient) : query;
  const result = await exec(
    `${PARTNER_PICKUP_SELECT}
     WHERE pr.id = $1 AND pr.assigned_partner_id = $2`,
    [pickupId, partnerId]
  );
  return result.rows[0] || null;
}

async function fetchPartnerCollectionById(dbClient, collectionId, partnerId) {
  const exec = dbClient ? dbClient.query.bind(dbClient) : query;
  const result = await exec(
    `${PARTNER_COLLECTION_SELECT}
     WHERE cr.id = $1 AND cr.collection_partner_id = $2`,
    [collectionId, partnerId]
  );
  return result.rows[0] || null;
}

function formatPartnerProfileRow(row) {
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    phone: row.phone ?? null,
    defaultAddress: row.default_address ?? null,
    isActive: row.is_active !== undefined ? Boolean(row.is_active) : true,
    availabilityStatus: row.availability_status || 'UNAVAILABLE',
    latitude: row.latitude !== null && row.latitude !== undefined ? Number(row.latitude) : null,
    longitude: row.longitude !== null && row.longitude !== undefined ? Number(row.longitude) : null,
    locationSharingEnabled: Boolean(row.location_sharing_enabled),
    locationAccuracyM:
      row.location_accuracy_m !== null && row.location_accuracy_m !== undefined
        ? Number(row.location_accuracy_m)
        : null,
    serviceArea: row.service_area ?? null,
    serviceRadiusKm:
      row.service_radius_km !== null && row.service_radius_km !== undefined
        ? Number(row.service_radius_km)
        : 25,
    maxActiveJobs:
      row.max_active_jobs !== null && row.max_active_jobs !== undefined
        ? Number(row.max_active_jobs)
        : 3,
    activeJobsCount: Number(row.active_jobs_count || 0),
    lastLocationUpdatedAt: row.last_location_updated_at ?? null,
  };
}

/**
 * Retrieves the authenticated partner's availability, location, service radius, and active workload.
 */
export async function getPartnerLogisticsProfile({ partnerId }) {
  await ensureLiveLogisticsSchema();
  const result = await query(
    `SELECT
       u.id,
       u.full_name,
       u.email,
       u.phone,
       u.default_address,
       u.is_active,
       u.availability_status,
       u.latitude,
       u.longitude,
       u.location_sharing_enabled,
       u.location_accuracy_m,
       u.service_area,
       u.service_radius_km,
       u.max_active_jobs,
       u.last_location_updated_at,
       (
         SELECT COUNT(*)::int
         FROM pickup_requests pr
         WHERE pr.assigned_partner_id = u.id
           AND pr.status = ANY($2::text[])
       ) AS active_jobs_count
     FROM users u
     WHERE u.id = $1`,
    [partnerId, ACTIVE_WORKLOAD_STATUSES]
  );

  if (result.rows.length === 0) {
    throw createHttpError(404, 'Partner profile not found.');
  }

  return formatPartnerProfileRow(result.rows[0]);
}

/**
 * Updates editable self-profile fields for a COLLECTION_PARTNER without changing
 * Admin-controlled eligibility (is_active), max_active_jobs, or availability_status.
 */
export async function updatePartnerProfile({
  partnerId,
  fullName,
  phone,
  defaultAddress,
  serviceArea,
  serviceRadiusKm,
  latitude,
  longitude,
}) {
  await ensureLogisticsDispatchSchema();
  await ensureLiveLogisticsSchema();

  const setClauses = [];
  const params = [];

  if (fullName !== undefined) {
    params.push(fullName);
    setClauses.push(`full_name = $${params.length}`);
  }
  if (phone !== undefined) {
    params.push(phone);
    setClauses.push(`phone = $${params.length}`);
  }
  if (defaultAddress !== undefined) {
    params.push(defaultAddress);
    setClauses.push(`default_address = $${params.length}`);
  }
  if (serviceArea !== undefined) {
    params.push(serviceArea);
    setClauses.push(`service_area = $${params.length}`);
  }
  if (serviceRadiusKm !== undefined) {
    params.push(serviceRadiusKm);
    setClauses.push(`service_radius_km = $${params.length}`);
  }
  if (latitude !== undefined && longitude !== undefined) {
    params.push(latitude);
    setClauses.push(`latitude = $${params.length}`);
    params.push(longitude);
    setClauses.push(`longitude = $${params.length}`);
    setClauses.push(
      latitude === null && longitude === null
        ? 'last_location_updated_at = NULL'
        : 'last_location_updated_at = NOW()'
    );
  }

  if (setClauses.length === 0) {
    throw createHttpError(400, 'Provide at least one partner profile field to update.');
  }

  setClauses.push('updated_at = NOW()');
  params.push(partnerId);
  const idIdx = params.length;
  params.push(ROLES.COLLECTION_PARTNER);
  const roleIdx = params.length;

  await query(
    `UPDATE users
     SET ${setClauses.join(', ')}
     WHERE id = $${idIdx} AND role = $${roleIdx}`,
    params
  );

  const updatedProfile = await getPartnerLogisticsProfile({ partnerId });

  if (updatedProfile.availabilityStatus === PARTNER_AVAILABILITY_STATUSES.AVAILABLE) {
    const retryResult = await retryEligibleUnassignedPickups({
      actorId: partnerId,
      actorRole: ROLES.COLLECTION_PARTNER,
    }).catch(() => null);
    if (retryResult?.assignedCount > 0) {
      return getPartnerLogisticsProfile({ partnerId });
    }
  }

  return updatedProfile;
}

/**
 * Updates the authenticated collection partner's availability (AVAILABLE / UNAVAILABLE).
 */
export async function updatePartnerAvailability({ partnerId, availabilityStatus }) {
  await ensureLogisticsDispatchSchema();
  await query(
    `UPDATE users
     SET availability_status = $1
     WHERE id = $2 AND role = $3`,
    [availabilityStatus, partnerId, ROLES.COLLECTION_PARTNER]
  );

  if (availabilityStatus === PARTNER_AVAILABILITY_STATUSES.AVAILABLE) {
    await retryEligibleUnassignedPickups({
      actorId: partnerId,
      actorRole: ROLES.COLLECTION_PARTNER,
    }).catch(() => null);
  }

  return getPartnerLogisticsProfile({ partnerId });
}

/**
 * Updates the authenticated collection partner's location coordinates, service area,
 * service radius, and optional workload cap.
 */
export async function updatePartnerLocation({
  partnerId,
  latitude,
  longitude,
  serviceArea,
  serviceRadiusKm,
  maxActiveJobs,
}) {
  await ensureLogisticsDispatchSchema();

  const setClauses = [];
  const params = [];

  if (latitude !== undefined && longitude !== undefined) {
    params.push(latitude);
    setClauses.push(`latitude = $${params.length}`);
    params.push(longitude);
    setClauses.push(`longitude = $${params.length}`);
    setClauses.push('last_location_updated_at = NOW()');
  }

  if (serviceArea !== undefined) {
    params.push(serviceArea);
    setClauses.push(`service_area = $${params.length}`);
  }

  if (serviceRadiusKm !== undefined) {
    params.push(serviceRadiusKm);
    setClauses.push(`service_radius_km = $${params.length}`);
  }

  if (maxActiveJobs !== undefined) {
    params.push(maxActiveJobs);
    setClauses.push(`max_active_jobs = $${params.length}`);
  }

  if (setClauses.length === 0) {
    throw createHttpError(400, 'Provide at least one location or service area field to update.');
  }

  params.push(partnerId);
  const idIdx = params.length;
  params.push(ROLES.COLLECTION_PARTNER);
  const roleIdx = params.length;

  await query(
    `UPDATE users
     SET ${setClauses.join(', ')}
     WHERE id = $${idIdx} AND role = $${roleIdx}`,
    params
  );

  const updatedProfile = await getPartnerLogisticsProfile({ partnerId });

  if (updatedProfile.availabilityStatus === PARTNER_AVAILABILITY_STATUSES.AVAILABLE) {
    const retryResult = await retryEligibleUnassignedPickups({
      actorId: partnerId,
      actorRole: ROLES.COLLECTION_PARTNER,
    }).catch(() => null);
    if (retryResult?.assignedCount > 0) {
      return getPartnerLogisticsProfile({ partnerId });
    }
  }

  return updatedProfile;
}

/**
 * Lists paginated pickup requests assigned strictly to the authenticated partner.
 */
export async function getAssignedPartnerPickups({
  partnerId,
  page = 1,
  limit = 10,
  status = null,
  preferredPickupDate = null,
  search = null,
}) {
  await ensureLogisticsDispatchSchema();
  await processExpiredAssignments().catch(() => {});

  const conditions = ['pr.assigned_partner_id = $1'];
  const params = [partnerId];

  if (status) {
    if (status === PICKUP_STATUSES.ASSIGNED) {
      params.push(PICKUP_STATUSES.ASSIGNED);
      conditions.push(`(pr.status = $${params.length} AND pr.partner_accepted_at IS NULL)`);
    } else if (status === PICKUP_STATUSES.ACCEPTED) {
      params.push(PICKUP_STATUSES.ACCEPTED, PICKUP_STATUSES.ASSIGNED);
      conditions.push(
        `(pr.status = $${params.length - 1} OR (pr.status = $${params.length} AND pr.partner_accepted_at IS NOT NULL))`
      );
    } else {
      params.push(status);
      conditions.push(`pr.status = $${params.length}`);
    }
  }

  if (preferredPickupDate) {
    params.push(preferredPickupDate);
    conditions.push(`pr.preferred_pickup_date = $${params.length}::date`);
  }

  if (search) {
    const escapedSearch = `%${escapeLikePattern(search.trim())}%`;
    params.push(escapedSearch);
    const paramIndex = params.length;
    conditions.push(
      `(pr.request_code ILIKE $${paramIndex} ESCAPE '\\' OR ec.code ILIKE $${paramIndex} ESCAPE '\\' OR ec.name ILIKE $${paramIndex} ESCAPE '\\' OR pr.items_summary ILIKE $${paramIndex} ESCAPE '\\')`
    );
  }

  const whereClause = `WHERE ${conditions.join(' AND ')}`;

  const [countResult, stageCountsResult] = await Promise.all([
    query(
      `SELECT COUNT(*)::int AS total_items
       FROM pickup_requests pr
       INNER JOIN ewaste_categories ec ON ec.id = pr.category_id
       ${whereClause}`,
      params
    ),
    query(
      `SELECT
         COUNT(*) FILTER (
           WHERE pr.status = $2 AND pr.partner_accepted_at IS NULL
         )::int AS new_assignments,
         COUNT(*) FILTER (
           WHERE pr.status = ANY($3::text[])
              OR (pr.status = $2 AND pr.partner_accepted_at IS NOT NULL)
         )::int AS active_pickup,
         COUNT(*) FILTER (
           WHERE pr.status = ANY($4::text[])
         )::int AS recycler_delivery,
         COUNT(*) FILTER (
           WHERE pr.status = ANY($5::text[])
         )::int AS delivery_history
       FROM pickup_requests pr
       WHERE pr.assigned_partner_id = $1`,
      [
        partnerId,
        PICKUP_STATUSES.ASSIGNED,
        PARTNER_STAGE_STATUSES[PARTNER_WORKFLOW_STAGES.ACTIVE_PICKUP],
        PARTNER_STAGE_STATUSES[PARTNER_WORKFLOW_STAGES.RECYCLER_DELIVERY],
        PARTNER_STAGE_STATUSES[PARTNER_WORKFLOW_STAGES.DELIVERY_HISTORY],
      ]
    ),
  ]);

  const totalItems = countResult.rows[0]?.total_items ?? 0;
  const totalPages = totalItems === 0 ? 0 : Math.ceil(totalItems / limit);
  const offset = (page - 1) * limit;

  const listParams = [...params, limit, offset];
  const limitParamIdx = params.length + 1;
  const offsetParamIdx = params.length + 2;

  const listResult = await query(
    `${PARTNER_PICKUP_SELECT}
     ${whereClause}
     ORDER BY pr.updated_at DESC, pr.preferred_pickup_date ASC, pr.id DESC
     LIMIT $${limitParamIdx} OFFSET $${offsetParamIdx}`,
    listParams
  );

  const stageRow = stageCountsResult.rows[0] || {};
  const stageCounts = {
    newAssignments: Number(stageRow.new_assignments || 0),
    activePickup: Number(stageRow.active_pickup || 0),
    recyclerDelivery: Number(stageRow.recycler_delivery || 0),
    history: Number(stageRow.delivery_history || 0),
  };

  return {
    items: listResult.rows.map(formatPartnerPickup),
    stageCounts,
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
 * Retrieves an individual pickup assigned to the authenticated partner.
 */
export async function getAssignedPartnerPickupById({ partnerId, pickupId }) {
  await ensureLogisticsDispatchSchema();
  const row = await fetchAssignedPickupById(null, pickupId, partnerId);
  if (!row) {
    throw createHttpError(404, 'Assigned pickup request not found.');
  }
  return formatPartnerPickup(row);
}

/**
 * Core transactional handler for partner acceptance of an ASSIGNED pickup.
 * Transitions status ASSIGNED -> ACCEPTED, updates/syncs dispatch_assignments
 * without creating duplicates, logs immutable PARTNER_ACCEPTED event, and notifies citizen.
 */
export async function acceptPartnerAssignmentInTransaction(client, { partnerId, pickupId }) {
  const existingResult = await client.query(
    `SELECT id, request_code, citizen_id, status, assigned_partner_id, partner_accepted_at, acceptance_expires_at
     FROM pickup_requests
     WHERE id = $1 AND assigned_partner_id = $2
     FOR UPDATE`,
    [pickupId, partnerId]
  );

  if (existingResult.rows.length === 0) {
    throw createHttpError(404, 'Assigned pickup request not found.');
  }

  const pickup = existingResult.rows[0];

  if (
    pickup.status === PICKUP_STATUSES.ACCEPTED ||
    (pickup.status === PICKUP_STATUSES.ASSIGNED && pickup.partner_accepted_at !== null)
  ) {
    throw createHttpError(409, 'This pickup assignment has already been accepted.', {
      code: 'ALREADY_ACCEPTED',
      currentStatus: PICKUP_STATUSES.ACCEPTED,
      pickupId,
    });
  }

  if (pickup.status !== PICKUP_STATUSES.ASSIGNED) {
    throw createHttpError(
      409,
      `Only pickup requests in ASSIGNED status can be accepted. Current status: ${pickup.status}.`,
      {
        code: 'INVALID_STATUS',
        currentStatus: pickup.status,
        pickupId,
      }
    );
  }

  if (
    pickup.acceptance_expires_at &&
    new Date(pickup.acceptance_expires_at).getTime() <= Date.now()
  ) {
    throw createHttpError(
      409,
      'The acceptance window for this pickup assignment has already expired.',
      {
        code: 'ACCEPTANCE_EXPIRED',
        currentStatus: pickup.status,
        pickupId,
      }
    );
  }

  const existingCollectionResult = await client.query(
    `SELECT id FROM collection_records WHERE pickup_request_id = $1 FOR UPDATE`,
    [pickupId]
  );
  if (existingCollectionResult.rows.length > 0) {
    throw createHttpError(
      409,
      'Cannot accept assignment because a collection record already exists for this pickup.',
      {
        code: 'COLLECTION_ALREADY_EXISTS',
        pickupId,
      }
    );
  }

  const partnerRes = await client.query(`SELECT full_name FROM users WHERE id = $1`, [partnerId]);
  const partnerName = partnerRes.rows[0]?.full_name || 'Collection partner';

  const updateRes = await client.query(
    `UPDATE pickup_requests
     SET status = $1,
         partner_accepted_at = NOW(),
         acceptance_expires_at = NULL
     WHERE id = $2
       AND assigned_partner_id = $3
       AND status = $4
       AND partner_accepted_at IS NULL
     RETURNING id, status, partner_accepted_at`,
    [PICKUP_STATUSES.ACCEPTED, pickupId, partnerId, PICKUP_STATUSES.ASSIGNED]
  );

  if (updateRes.rows.length !== 1) {
    throw createHttpError(409, 'This pickup assignment has already been accepted.', {
      code: 'ALREADY_ACCEPTED',
      currentStatus: PICKUP_STATUSES.ACCEPTED,
      pickupId,
    });
  }

  const offerUpdateRes = await client.query(
    `UPDATE dispatch_assignments
     SET offer_status = $1,
         responded_at = NOW()
     WHERE pickup_request_id = $2
       AND partner_id = $3
       AND offer_status = $4
     RETURNING id`,
    [DISPATCH_OFFER_STATUSES.ACCEPTED, pickupId, partnerId, DISPATCH_OFFER_STATUSES.PENDING]
  );

  if (offerUpdateRes.rows.length === 0) {
    // Only backfill an ACCEPTED offer if this pickup predated dispatch_assignments and has no active offer
    const existingOfferRes = await client.query(
      `SELECT id
       FROM dispatch_assignments
       WHERE pickup_request_id = $1
         AND offer_status IN ($2, $3)
       LIMIT 1`,
      [pickupId, DISPATCH_OFFER_STATUSES.PENDING, DISPATCH_OFFER_STATUSES.ACCEPTED]
    );
    if (existingOfferRes.rows.length === 0) {
      await client.query(
        `INSERT INTO dispatch_assignments (
           pickup_request_id,
           partner_id,
           assignment_source,
           offer_status,
           responded_at,
           notes
         )
         VALUES ($1, $2, $3, $4, NOW(), $5)`,
        [
          pickupId,
          partnerId,
          DISPATCH_ASSIGNMENT_SOURCES.ADMIN_MANUAL,
          DISPATCH_OFFER_STATUSES.ACCEPTED,
          'Partner accepted assignment.',
        ]
      );
    }
  }

  await recordLogisticsEvent(client, {
    pickupRequestId: pickupId,
    eventType: LOGISTICS_EVENT_TYPES.PARTNER_ACCEPTED,
    actorId: partnerId,
    actorRole: ROLES.COLLECTION_PARTNER,
    fromStatus: PICKUP_STATUSES.ASSIGNED,
    toStatus: PICKUP_STATUSES.ACCEPTED,
    summary: `${partnerName} accepted the pickup assignment.`,
    metadata: { partnerId, partnerName },
  });

  await createNotification(client, {
    userId: pickup.citizen_id,
    type: NOTIFICATION_TYPES.PARTNER_ACCEPTED,
    title: `Pickup Accepted: ${pickup.request_code}`,
    message: `${partnerName} accepted your pickup request ${pickup.request_code} and is preparing for collection.`,
    relatedPickupId: pickupId,
  });

  const hydratedRow = await fetchAssignedPickupById(client, pickupId, partnerId);
  return formatPartnerPickup(hydratedRow);
}

/**
 * Records collection partner acceptance of an ASSIGNED pickup inside a transaction.
 */
export async function acceptPartnerAssignment({ partnerId, pickupId }) {
  await ensureLogisticsDispatchSchema();
  return withTransaction((client) =>
    acceptPartnerAssignmentInTransaction(client, { partnerId, pickupId })
  );
}

/**
 * Rejects an ASSIGNED pickup with a mandatory reason, records the rejection so this
 * partner is never re-assigned to the same pickup, and immediately triggers automatic
 * dispatch to the next eligible partner (or marks REASSIGNMENT_REQUIRED for Admin).
 */
export async function rejectPartnerAssignment({ partnerId, pickupId, reason }) {
  return withTransaction(async (client) => {
    const existingResult = await client.query(
      `SELECT id, request_code, citizen_id, status, assigned_partner_id, partner_accepted_at
       FROM pickup_requests
       WHERE id = $1 AND assigned_partner_id = $2
       FOR UPDATE`,
      [pickupId, partnerId]
    );

    if (existingResult.rows.length === 0) {
      throw createHttpError(404, 'Assigned pickup request not found.');
    }

    const pickup = existingResult.rows[0];
    if (pickup.status !== PICKUP_STATUSES.ASSIGNED || pickup.partner_accepted_at !== null) {
      throw createHttpError(
        409,
        `Only unaccepted ASSIGNED pickups can be rejected. Current status: ${pickup.status}.`
      );
    }

    const partnerRes = await client.query(`SELECT full_name FROM users WHERE id = $1`, [partnerId]);
    const partnerName = partnerRes.rows[0]?.full_name || 'Collection partner';

    // Update pending offer (or insert a REJECTED offer if assignment predated dispatch_assignments)
    const offerUpdate = await client.query(
      `UPDATE dispatch_assignments
       SET offer_status = $1,
           responded_at = NOW(),
           rejection_reason = $2
       WHERE pickup_request_id = $3
         AND partner_id = $4
         AND offer_status = $5
       RETURNING id`,
      [
        DISPATCH_OFFER_STATUSES.REJECTED,
        reason,
        pickupId,
        partnerId,
        DISPATCH_OFFER_STATUSES.PENDING,
      ]
    );

    if (offerUpdate.rows.length === 0) {
      await client.query(
        `INSERT INTO dispatch_assignments (
           pickup_request_id,
           partner_id,
           assignment_source,
           offer_status,
           responded_at,
           rejection_reason
         )
         VALUES ($1, $2, $3, $4, NOW(), $5)`,
        [
          pickupId,
          partnerId,
          DISPATCH_ASSIGNMENT_SOURCES.ADMIN_MANUAL,
          DISPATCH_OFFER_STATUSES.REJECTED,
          reason,
        ]
      );
    }

    await client.query(
      `UPDATE pickup_requests
       SET status = $1,
           assigned_partner_id = NULL,
           partner_accepted_at = NULL,
           assignment_distance_km = NULL,
           acceptance_expires_at = NULL
       WHERE id = $2`,
      [PICKUP_STATUSES.REASSIGNMENT_REQUIRED, pickupId]
    );

    await recordLogisticsEvent(client, {
      pickupRequestId: pickupId,
      eventType: LOGISTICS_EVENT_TYPES.PARTNER_REJECTED,
      actorId: partnerId,
      actorRole: ROLES.COLLECTION_PARTNER,
      fromStatus: PICKUP_STATUSES.ASSIGNED,
      toStatus: PICKUP_STATUSES.REASSIGNMENT_REQUIRED,
      summary: `${partnerName} declined the assignment (${reason}). Searching for the next eligible partner.`,
      metadata: {
        partnerId,
        partnerName,
        rejectionReason: reason,
      },
    });

    await createNotification(client, {
      userId: pickup.citizen_id,
      type: NOTIFICATION_TYPES.PARTNER_REJECTED,
      title: `Reassigning Pickup: ${pickup.request_code}`,
      message: `Your pickup request ${pickup.request_code} is being reassigned to another available collection partner.`,
      relatedPickupId: pickupId,
    });

    const redispatch = await autoAssignPickupInTransaction(client, {
      pickupId,
      source: DISPATCH_ASSIGNMENT_SOURCES.AUTO_RETRY,
      extraExcludedPartnerIds: [partnerId],
      actorId: partnerId,
      actorRole: ROLES.COLLECTION_PARTNER,
      fallbackStatus: PICKUP_STATUSES.REASSIGNMENT_REQUIRED,
    });

    return {
      pickupId,
      requestCode: pickup.request_code,
      rejectedByPartnerId: partnerId,
      reassigned: redispatch.assigned,
      nextStatus: redispatch.status,
      nextPartner: redispatch.partner || null,
    };
  });
}

/**
 * Transitions an ACCEPTED pickup to PICKUP_IN_PROGRESS when partner starts travel to citizen.
 */
export async function startPartnerPickup({ partnerId, pickupId }) {
  return withTransaction(async (client) => {
    const res = await client.query(
      `SELECT id, request_code, citizen_id, status, assigned_partner_id, partner_accepted_at
       FROM pickup_requests
       WHERE id = $1 AND assigned_partner_id = $2
       FOR UPDATE`,
      [pickupId, partnerId]
    );

    if (res.rows.length === 0) {
      throw createHttpError(404, 'Assigned pickup request not found.');
    }

    const pickup = res.rows[0];
    const isEligible =
      pickup.status === PICKUP_STATUSES.ACCEPTED ||
      (pickup.status === PICKUP_STATUSES.ASSIGNED && pickup.partner_accepted_at !== null);

    if (!isEligible) {
      throw createHttpError(
        409,
        `Pickup must be in ACCEPTED status before starting collection travel. Current status: ${pickup.status}.`
      );
    }

    const partnerRes = await client.query(`SELECT full_name FROM users WHERE id = $1`, [partnerId]);
    const partnerName = partnerRes.rows[0]?.full_name || 'Collection partner';

    await client.query(
      `UPDATE pickup_requests
       SET status = $1,
           pickup_started_at = NOW()
       WHERE id = $2 AND assigned_partner_id = $3`,
      [PICKUP_STATUSES.PICKUP_IN_PROGRESS, pickupId, partnerId]
    );

    await recordLogisticsEvent(client, {
      pickupRequestId: pickupId,
      eventType: LOGISTICS_EVENT_TYPES.PICKUP_STARTED,
      actorId: partnerId,
      actorRole: ROLES.COLLECTION_PARTNER,
      fromStatus: pickup.status,
      toStatus: PICKUP_STATUSES.PICKUP_IN_PROGRESS,
      summary: `${partnerName} is on the way to collect your e-waste.`,
      metadata: { partnerId, partnerName },
    });

    await createNotification(client, {
      userId: pickup.citizen_id,
      type: NOTIFICATION_TYPES.PICKUP_STARTED,
      title: `Partner On The Way: ${pickup.request_code}`,
      message: `${partnerName} has started heading to your address for pickup ${pickup.request_code}.`,
      relatedPickupId: pickupId,
    });

    const hydratedRow = await fetchAssignedPickupById(client, pickupId, partnerId);
    return formatPartnerPickup(hydratedRow);
  });
}

/**
 * Records actual e-waste collection details, sets status -> COLLECTED, automatically
 * assigns the designated RECYCLER for transport, and notifies citizen & recycler.
 * Never self-verifies collection or creates EPR credits.
 */
export async function recordPartnerCollection({
  partnerId,
  pickupId,
  actualWeightKg,
  notes = null,
  collectedDeviceItems = null,
  proofPhotoMeta = null,
  proofPhotoData = null,
}) {
  return withTransaction(async (client) => {
    const pickupResult = await client.query(
      `SELECT id, request_code, citizen_id, status, assigned_partner_id, partner_accepted_at
       FROM pickup_requests
       WHERE id = $1 AND assigned_partner_id = $2
       FOR UPDATE`,
      [pickupId, partnerId]
    );

    if (pickupResult.rows.length === 0) {
      throw createHttpError(404, 'Assigned pickup request not found.');
    }

    const pickup = pickupResult.rows[0];

    const existingCollectionResult = await client.query(
      `SELECT id, verification_status
       FROM collection_records
       WHERE pickup_request_id = $1
       FOR UPDATE`,
      [pickupId]
    );

    if (existingCollectionResult.rows.length > 0) {
      const existingRecord = existingCollectionResult.rows[0];
      throw createHttpError(
        409,
        `A collection record already exists for this pickup request (verification status: ${existingRecord.verification_status}). Duplicate or post-submission edits are not allowed.`
      );
    }

    const canCollect =
      pickup.status === PICKUP_STATUSES.PICKUP_IN_PROGRESS ||
      pickup.status === PICKUP_STATUSES.ACCEPTED ||
      (pickup.status === PICKUP_STATUSES.ASSIGNED && pickup.partner_accepted_at !== null);

    if (!canCollect) {
      throw createHttpError(
        409,
        `Cannot record collection for a pickup in ${pickup.status} status. Accept the assignment (or start pickup) first.`
      );
    }

    const partnerRes = await client.query(`SELECT full_name FROM users WHERE id = $1`, [partnerId]);
    const partnerName = partnerRes.rows[0]?.full_name || 'Collection partner';

    const insertResult = await client.query(
      `INSERT INTO collection_records (
         pickup_request_id,
         collection_partner_id,
         actual_weight_kg,
         collection_date,
         verification_status,
         verified_by,
         notes,
         collected_device_items,
         proof_photo_meta,
         proof_photo_data
       )
       VALUES ($1, $2, $3, NOW(), $4, NULL, $5, $6::jsonb, $7::jsonb, $8)
       RETURNING id`,
      [
        pickupId,
        partnerId,
        actualWeightKg,
        COLLECTION_VERIFICATION_STATUSES.PENDING,
        notes,
        collectedDeviceItems ? JSON.stringify(collectedDeviceItems) : null,
        proofPhotoMeta ? JSON.stringify(proofPhotoMeta) : null,
        proofPhotoData,
      ]
    );

    await client.query(
      `UPDATE pickup_requests
       SET status = $1,
           pickup_started_at = COALESCE(pickup_started_at, NOW())
       WHERE id = $2
         AND assigned_partner_id = $3`,
      [PICKUP_STATUSES.COLLECTED, pickupId, partnerId]
    );

    await recordLogisticsEvent(client, {
      pickupRequestId: pickupId,
      eventType: LOGISTICS_EVENT_TYPES.EWASTE_COLLECTED,
      actorId: partnerId,
      actorRole: ROLES.COLLECTION_PARTNER,
      fromStatus: pickup.status,
      toStatus: PICKUP_STATUSES.COLLECTED,
      summary: `${partnerName} collected the e-waste (actual weight: ${actualWeightKg} kg).`,
      metadata: {
        partnerId,
        partnerName,
        actualWeightKg,
        hasProofPhoto: Boolean(proofPhotoMeta),
      },
    });

    // Automatically assign the designated recycling centre so the same partner can transport it
    const assignedRecycler = await assignDesignatedRecyclerInTransaction(client, {
      pickupId,
      actorId: partnerId,
      actorRole: ROLES.COLLECTION_PARTNER,
    });

    await createNotification(client, {
      userId: pickup.citizen_id,
      type: NOTIFICATION_TYPES.EWASTE_COLLECTED,
      title: `E-Waste Collected: ${pickup.request_code}`,
      message: `${partnerName} collected your e-waste (${actualWeightKg} kg).${assignedRecycler ? ` Destination recycler: ${assignedRecycler.facilityName}.` : ''}`,
      relatedPickupId: pickupId,
    });

    if (assignedRecycler?.id) {
      await createNotification(client, {
        userId: assignedRecycler.id,
        type: NOTIFICATION_TYPES.EWASTE_COLLECTED,
        title: `Incoming Collection Assigned: ${pickup.request_code}`,
        message: `${partnerName} collected ${actualWeightKg} kg for ${pickup.request_code} and will transport it to your facility.`,
        relatedPickupId: pickupId,
      });
    }

    const collectionId = insertResult.rows[0].id;
    const collectionRow = await fetchPartnerCollectionById(client, collectionId, partnerId);
    const updatedPickupRow = await fetchAssignedPickupById(client, pickupId, partnerId);

    return {
      collectionRecord: formatPartnerCollectionRecord(collectionRow),
      pickup: formatPartnerPickup(updatedPickupRow),
    };
  });
}

/**
 * Transitions a COLLECTED pickup to DELIVERY_IN_PROGRESS when the SAME collection partner
 * starts transporting the collected e-waste to the designated recycling centre.
 */
export async function startPartnerDelivery({ partnerId, pickupId }) {
  return withTransaction(async (client) => {
    const res = await client.query(
      `SELECT
         pr.id,
         pr.request_code,
         pr.citizen_id,
         pr.status,
         pr.assigned_partner_id,
         pr.assigned_recycler_id,
         cr.id AS collection_record_id,
         cr.actual_weight_kg
       FROM pickup_requests pr
       LEFT JOIN collection_records cr ON cr.pickup_request_id = pr.id
       WHERE pr.id = $1 AND pr.assigned_partner_id = $2
       FOR UPDATE OF pr`,
      [pickupId, partnerId]
    );

    if (res.rows.length === 0) {
      throw createHttpError(404, 'Assigned pickup request not found.');
    }

    const pickup = res.rows[0];
    if (!pickup.collection_record_id) {
      throw createHttpError(
        409,
        'Cannot start delivery before e-waste collection has been recorded.'
      );
    }

    if (pickup.status !== PICKUP_STATUSES.COLLECTED) {
      throw createHttpError(
        409,
        `Delivery can only be started from COLLECTED status. Current status: ${pickup.status}.`
      );
    }

    let recyclerId = pickup.assigned_recycler_id;
    let recyclerName = 'designated recycling centre';
    if (!recyclerId) {
      const assigned = await assignDesignatedRecyclerInTransaction(client, {
        pickupId,
        actorId: partnerId,
        actorRole: ROLES.COLLECTION_PARTNER,
      });
      if (!assigned) {
        throw createHttpError(
          409,
          'No active recycling centre is currently configured to receive this delivery. Contact an administrator.'
        );
      }
      recyclerId = assigned.id;
      recyclerName = assigned.facilityName;
    } else {
      const recRes = await client.query(
        `SELECT COALESCE(facility_name, full_name) AS name FROM users WHERE id = $1`,
        [recyclerId]
      );
      if (recRes.rows[0]?.name) {
        recyclerName = recRes.rows[0].name;
      }
    }

    const partnerRes = await client.query(`SELECT full_name FROM users WHERE id = $1`, [partnerId]);
    const partnerName = partnerRes.rows[0]?.full_name || 'Collection partner';

    await client.query(
      `INSERT INTO delivery_records (
         pickup_request_id,
         collection_record_id,
         collection_partner_id,
         recycler_id,
         delivery_status,
         started_at
       )
       VALUES ($1, $2, $3, $4, $5, NOW())
       ON CONFLICT (pickup_request_id)
       DO UPDATE SET
         recycler_id = EXCLUDED.recycler_id,
         delivery_status = $5,
         started_at = COALESCE(delivery_records.started_at, NOW()),
         rejection_reason = NULL,
         verified_by = NULL,
         verified_at = NULL`,
      [
        pickupId,
        pickup.collection_record_id,
        partnerId,
        recyclerId,
        DELIVERY_STATUSES.IN_TRANSIT,
      ]
    );

    await client.query(
      `UPDATE pickup_requests
       SET status = $1,
           delivery_started_at = COALESCE(delivery_started_at, NOW())
       WHERE id = $2 AND assigned_partner_id = $3`,
      [PICKUP_STATUSES.DELIVERY_IN_PROGRESS, pickupId, partnerId]
    );

    await recordLogisticsEvent(client, {
      pickupRequestId: pickupId,
      eventType: LOGISTICS_EVENT_TYPES.DELIVERY_STARTED,
      actorId: partnerId,
      actorRole: ROLES.COLLECTION_PARTNER,
      fromStatus: PICKUP_STATUSES.COLLECTED,
      toStatus: PICKUP_STATUSES.DELIVERY_IN_PROGRESS,
      summary: `${partnerName} is transporting the collected e-waste to ${recyclerName}.`,
      metadata: {
        partnerId,
        partnerName,
        recyclerId,
        facilityName: recyclerName,
      },
    });

    await Promise.all([
      createNotification(client, {
        userId: pickup.citizen_id,
        type: NOTIFICATION_TYPES.DELIVERY_STARTED,
        title: `In Transit to Recycler: ${pickup.request_code}`,
        message: `${partnerName} is delivering your collected e-waste to ${recyclerName}.`,
        relatedPickupId: pickupId,
      }),
      createNotification(client, {
        userId: recyclerId,
        type: NOTIFICATION_TYPES.DELIVERY_STARTED,
        title: `Delivery En Route: ${pickup.request_code}`,
        message: `${partnerName} has departed with ${Number(pickup.actual_weight_kg)} kg for ${pickup.request_code}.`,
        relatedPickupId: pickupId,
      }),
    ]);

    const hydratedRow = await fetchAssignedPickupById(client, pickupId, partnerId);
    return formatPartnerPickup(hydratedRow);
  });
}

/**
 * Confirms delivery of collected e-waste to the designated recycling centre with delivered
 * weight, handover acknowledgement reference, notes, and optional proof image.
 * Transitions pickup to AWAITING_RECYCLER_VERIFICATION and delivery_record to AWAITING_VERIFICATION.
 * Blocks delivery before collection and blocks duplicate delivery once awaiting/verified.
 */
export async function submitPartnerDelivery({
  partnerId,
  pickupId,
  deliveredWeightKg,
  acknowledgementRef,
  deliveryNotes = null,
  proofPhotoMeta = null,
  proofPhotoData = null,
}) {
  return withTransaction(async (client) => {
    const res = await client.query(
      `SELECT
         pr.id,
         pr.request_code,
         pr.citizen_id,
         pr.status,
         pr.assigned_partner_id,
         pr.assigned_recycler_id,
         cr.id AS collection_record_id,
         cr.actual_weight_kg
       FROM pickup_requests pr
       LEFT JOIN collection_records cr ON cr.pickup_request_id = pr.id
       WHERE pr.id = $1 AND pr.assigned_partner_id = $2
       FOR UPDATE OF pr`,
      [pickupId, partnerId]
    );

    if (res.rows.length === 0) {
      throw createHttpError(404, 'Assigned pickup request not found.');
    }

    const pickup = res.rows[0];
    if (!pickup.collection_record_id) {
      throw createHttpError(
        409,
        'Cannot submit delivery before e-waste collection has been recorded.'
      );
    }

    const allowedForDelivery = new Set([
      PICKUP_STATUSES.COLLECTED,
      PICKUP_STATUSES.DELIVERY_IN_PROGRESS,
    ]);

    if (!allowedForDelivery.has(pickup.status)) {
      throw createHttpError(
        409,
        `Cannot confirm delivery for a pickup in ${pickup.status} status. Delivery requires COLLECTED or DELIVERY_IN_PROGRESS status.`
      );
    }

    const existingDeliveryRes = await client.query(
      `SELECT id, delivery_status
       FROM delivery_records
       WHERE pickup_request_id = $1
       FOR UPDATE`,
      [pickupId]
    );

    if (existingDeliveryRes.rows.length > 0) {
      const existingStatus = existingDeliveryRes.rows[0].delivery_status;
      if (
        existingStatus === DELIVERY_STATUSES.AWAITING_VERIFICATION ||
        existingStatus === DELIVERY_STATUSES.VERIFIED
      ) {
        throw createHttpError(
          409,
          `Delivery has already been submitted (${existingStatus}) and cannot be duplicated.`
        );
      }
    }

    let recyclerId = pickup.assigned_recycler_id;
    let recyclerName = 'designated recycling centre';
    if (!recyclerId) {
      const assigned = await assignDesignatedRecyclerInTransaction(client, {
        pickupId,
        actorId: partnerId,
        actorRole: ROLES.COLLECTION_PARTNER,
      });
      if (!assigned) {
        throw createHttpError(
          409,
          'No active recycling centre is configured to receive this delivery. Contact an administrator.'
        );
      }
      recyclerId = assigned.id;
      recyclerName = assigned.facilityName;
    } else {
      const recRes = await client.query(
        `SELECT COALESCE(facility_name, full_name) AS name FROM users WHERE id = $1`,
        [recyclerId]
      );
      if (recRes.rows[0]?.name) {
        recyclerName = recRes.rows[0].name;
      }
    }

    const partnerRes = await client.query(`SELECT full_name FROM users WHERE id = $1`, [partnerId]);
    const partnerName = partnerRes.rows[0]?.full_name || 'Collection partner';

    const deliveryUpsert = await client.query(
      `INSERT INTO delivery_records (
         pickup_request_id,
         collection_record_id,
         collection_partner_id,
         recycler_id,
         delivered_weight_kg,
         delivery_status,
         acknowledgement_ref,
         delivery_notes,
         proof_photo_meta,
         proof_photo_data,
         started_at,
         delivered_at,
         verified_by,
         verified_at,
         rejection_reason
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, NOW(), NOW(), NULL, NULL, NULL)
       ON CONFLICT (pickup_request_id)
       DO UPDATE SET
         recycler_id = EXCLUDED.recycler_id,
         delivered_weight_kg = EXCLUDED.delivered_weight_kg,
         delivery_status = EXCLUDED.delivery_status,
         acknowledgement_ref = EXCLUDED.acknowledgement_ref,
         delivery_notes = EXCLUDED.delivery_notes,
         proof_photo_meta = COALESCE(EXCLUDED.proof_photo_meta, delivery_records.proof_photo_meta),
         proof_photo_data = COALESCE(EXCLUDED.proof_photo_data, delivery_records.proof_photo_data),
         delivered_at = NOW(),
         verified_by = NULL,
         verified_at = NULL,
         rejection_reason = NULL
       RETURNING id`,
      [
        pickupId,
        pickup.collection_record_id,
        partnerId,
        recyclerId,
        deliveredWeightKg,
        DELIVERY_STATUSES.AWAITING_VERIFICATION,
        acknowledgementRef,
        deliveryNotes,
        proofPhotoMeta ? JSON.stringify(proofPhotoMeta) : null,
        proofPhotoData,
      ]
    );

    const deliveryId = deliveryUpsert.rows[0].id;

    await client.query(
      `UPDATE pickup_requests
       SET status = $1,
           delivery_started_at = COALESCE(delivery_started_at, NOW()),
           delivered_at = NOW()
       WHERE id = $2 AND assigned_partner_id = $3`,
      [PICKUP_STATUSES.AWAITING_RECYCLER_VERIFICATION, pickupId, partnerId]
    );

    await recordLogisticsEvent(client, {
      pickupRequestId: pickupId,
      eventType: LOGISTICS_EVENT_TYPES.DELIVERY_SUBMITTED,
      actorId: partnerId,
      actorRole: ROLES.COLLECTION_PARTNER,
      fromStatus: pickup.status,
      toStatus: PICKUP_STATUSES.AWAITING_RECYCLER_VERIFICATION,
      summary: `${partnerName} delivered ${deliveredWeightKg} kg to ${recyclerName} (Ref: ${acknowledgementRef}). Awaiting recycler verification.`,
      metadata: {
        partnerId,
        partnerName,
        recyclerId,
        facilityName: recyclerName,
        deliveredWeightKg,
        acknowledgementRef,
        hasProofPhoto: Boolean(proofPhotoMeta),
      },
    });

    await Promise.all([
      createNotification(client, {
        userId: pickup.citizen_id,
        type: NOTIFICATION_TYPES.DELIVERY_SUBMITTED,
        title: `Delivered to Recycler: ${pickup.request_code}`,
        message: `Your e-waste (${deliveredWeightKg} kg) reached ${recyclerName} and is awaiting recycler verification.`,
        relatedPickupId: pickupId,
        relatedDeliveryId: deliveryId,
      }),
      createNotification(client, {
        userId: recyclerId,
        type: NOTIFICATION_TYPES.DELIVERY_SUBMITTED,
        title: `Delivery Awaiting Verification: ${pickup.request_code}`,
        message: `${partnerName} delivered ${deliveredWeightKg} kg (Ref: ${acknowledgementRef}). Verify received weight in your Delivery Queue.`,
        relatedPickupId: pickupId,
        relatedDeliveryId: deliveryId,
      }),
    ]);

    const hydratedRow = await fetchAssignedPickupById(client, pickupId, partnerId);
    return formatPartnerPickup(hydratedRow);
  });
}

/**
 * Lists paginated collection records created strictly by the authenticated partner.
 */
export async function getPartnerCollectionRecords({
  partnerId,
  page = 1,
  limit = 10,
  verificationStatus = null,
}) {
  const conditions = ['cr.collection_partner_id = $1'];
  const params = [partnerId];

  if (verificationStatus) {
    params.push(verificationStatus);
    conditions.push(`cr.verification_status = $${params.length}`);
  }

  const whereClause = `WHERE ${conditions.join(' AND ')}`;

  const countResult = await query(
    `SELECT COUNT(*)::int AS total_items
     FROM collection_records cr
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
    `${PARTNER_COLLECTION_SELECT}
     ${whereClause}
     ORDER BY cr.collection_date DESC, cr.created_at DESC, cr.id DESC
     LIMIT $${limitParamIdx} OFFSET $${offsetParamIdx}`,
    listParams
  );

  return {
    items: listResult.rows.map(formatPartnerCollectionRecord),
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
 * Retrieves an individual collection record owned by the authenticated partner.
 */
export async function getPartnerCollectionRecordById({ partnerId, collectionId }) {
  const row = await fetchPartnerCollectionById(null, collectionId, partnerId);
  if (!row) {
    throw createHttpError(404, 'Collection record not found.');
  }
  return formatPartnerCollectionRecord(row);
}

/**
 * Toggles explicit browser location sharing consent for the authenticated Collection Partner.
 */
export async function updatePartnerLocationSharing({ partnerId, enabled }) {
  await ensureLiveLogisticsSchema();
  const isEnabled = Boolean(enabled);

  return withTransaction(async (client) => {
    const updateRes = await client.query(
      `UPDATE users
       SET location_sharing_enabled = $1
       WHERE id = $2 AND role = $3
       RETURNING id, full_name`,
      [isEnabled, partnerId, ROLES.COLLECTION_PARTNER]
    );

    if (updateRes.rows.length === 0) {
      throw createHttpError(404, 'Partner profile not found.');
    }

    const partnerName = updateRes.rows[0].full_name || 'Collection partner';

    // Record location sharing state change on any active transit pickups assigned to this partner
    const activePickupsRes = await client.query(
      `SELECT id, status
       FROM pickup_requests
       WHERE assigned_partner_id = $1
         AND status IN ('ACCEPTED', 'PICKUP_IN_PROGRESS', 'COLLECTED', 'DELIVERY_IN_PROGRESS')`,
      [partnerId]
    );

    const eventType = isEnabled
      ? LOGISTICS_EVENT_TYPES.LOCATION_SHARING_ENABLED
      : LOGISTICS_EVENT_TYPES.LOCATION_SHARING_DISABLED;

    for (const activePickup of activePickupsRes.rows) {
      await recordLogisticsEvent(client, {
        pickupRequestId: activePickup.id,
        eventType,
        actorId: partnerId,
        actorRole: ROLES.COLLECTION_PARTNER,
        fromStatus: activePickup.status,
        toStatus: activePickup.status,
        summary: isEnabled
          ? `${partnerName} enabled browser GPS location sharing for live journey tracking.`
          : `${partnerName} paused browser GPS location sharing. Tracking continues via manual milestone updates.`,
        metadata: {
          partnerId,
          partnerName,
          locationSharingEnabled: isEnabled,
        },
      });
    }
  }).then(async () => {
    const profile = await getPartnerLogisticsProfile({ partnerId });
    return {
      profile,
      locationSharingEnabled: profile.locationSharingEnabled,
    };
  });
}

/**
 * Records a live browser GPS ping strictly for the authenticated Collection Partner.
 * Uses server-generated NOW() timestamps and bounds partner_location_logs to the latest 50 rows.
 */
export async function recordPartnerLiveLocationPing({
  partnerId,
  latitude,
  longitude,
  accuracyM = null,
  pickupId = null,
}) {
  await ensureLiveLogisticsSchema();

  const logRow = await withTransaction(async (client) => {
    const partnerCheck = await client.query(
      `UPDATE users
       SET latitude = $1,
           longitude = $2,
           location_accuracy_m = $3,
           location_sharing_enabled = TRUE,
           last_location_updated_at = NOW()
       WHERE id = $4 AND role = $5
       RETURNING id, full_name, last_location_updated_at`,
      [latitude, longitude, accuracyM, partnerId, ROLES.COLLECTION_PARTNER]
    );

    if (partnerCheck.rows.length === 0) {
      throw createHttpError(404, 'Partner profile not found.');
    }

    let resolvedPickupId = null;
    if (pickupId) {
      const pickupCheck = await client.query(
        `SELECT id
         FROM pickup_requests
         WHERE id = $1 AND assigned_partner_id = $2`,
        [pickupId, partnerId]
      );
      if (pickupCheck.rows.length > 0) {
        resolvedPickupId = pickupCheck.rows[0].id;
      }
    } else {
      const activePickupRes = await client.query(
        `SELECT id
         FROM pickup_requests
         WHERE assigned_partner_id = $1
           AND status IN ('ACCEPTED', 'PICKUP_IN_PROGRESS', 'COLLECTED', 'DELIVERY_IN_PROGRESS')
         ORDER BY updated_at DESC
         LIMIT 1`,
        [partnerId]
      );
      if (activePickupRes.rows.length > 0) {
        resolvedPickupId = activePickupRes.rows[0].id;
      }
    }

    const insertRes = await client.query(
      `INSERT INTO partner_location_logs (
         partner_id,
         pickup_request_id,
         latitude,
         longitude,
         accuracy_m,
         source,
         recorded_at
       )
       VALUES ($1, $2, $3, $4, $5, 'BROWSER_GPS', NOW())
       RETURNING id, partner_id, pickup_request_id, latitude, longitude, accuracy_m, source, recorded_at`,
      [partnerId, resolvedPickupId, latitude, longitude, accuracyM]
    );

    // Prune older location logs beyond the 50 most recent for this partner to prevent unnecessary retention
    await client.query(
      `DELETE FROM partner_location_logs
       WHERE partner_id = $1
         AND id NOT IN (
           SELECT id
           FROM partner_location_logs
           WHERE partner_id = $1
           ORDER BY recorded_at DESC
           LIMIT 50
         )`,
      [partnerId]
    );

    return insertRes.rows[0];
  });

  const profile = await getPartnerLogisticsProfile({ partnerId });
  return {
    profile,
    locationPing: {
      id: logRow.id,
      partnerId: logRow.partner_id,
      pickupRequestId: logRow.pickup_request_id ?? null,
      latitude: Number(logRow.latitude),
      longitude: Number(logRow.longitude),
      accuracyM: logRow.accuracy_m !== null ? Number(logRow.accuracy_m) : null,
      source: logRow.source,
      recordedAt: logRow.recorded_at,
    },
  };
}

/**
 * Manual Partner Confirmation: Marks that the assigned partner has arrived at the citizen's pickup address.
 * Never automatically marks e-waste as collected; collection still requires explicit weight & device verification.
 * Idempotent against duplicate milestone clicks.
 */
export async function markPartnerArrivedAtPickup({ partnerId, pickupId, notes = null }) {
  await ensureLiveLogisticsSchema();
  return withTransaction(async (client) => {
    const lockedRes = await client.query(
      `SELECT id, request_code, citizen_id, assigned_partner_id, status, partner_accepted_at, pickup_started_at, arrived_at_pickup_at
       FROM pickup_requests
       WHERE id = $1
       FOR UPDATE`,
      [pickupId]
    );

    if (lockedRes.rows.length === 0) {
      throw createHttpError(404, 'Pickup request not found.');
    }

    const pickup = lockedRes.rows[0];
    if (pickup.assigned_partner_id !== partnerId) {
      throw createHttpError(
        403,
        'You are not authorized to update milestones for a pickup not assigned to you.'
      );
    }

    const allowedStatuses = [PICKUP_STATUSES.ACCEPTED, PICKUP_STATUSES.PICKUP_IN_PROGRESS];
    const isLegacyAccepted =
      pickup.status === PICKUP_STATUSES.ASSIGNED && Boolean(pickup.partner_accepted_at);

    if (!allowedStatuses.includes(pickup.status) && !isLegacyAccepted) {
      throw createHttpError(
        409,
        `Cannot mark arrival at pickup from status '${pickup.status}'. Pickup must be ACCEPTED or PICKUP_IN_PROGRESS.`
      );
    }

    // Idempotent duplicate protection: if already marked arrived, do not create duplicate events or notifications
    if (pickup.arrived_at_pickup_at) {
      const existingHydrated = await fetchAssignedPickupById(client, pickupId, partnerId);
      return {
        pickup: formatPartnerPickup(existingHydrated),
        alreadyRecorded: true,
      };
    }

    const partnerRes = await client.query(`SELECT full_name FROM users WHERE id = $1`, [partnerId]);
    const partnerName = partnerRes.rows[0]?.full_name || 'Collection partner';

    await client.query(
      `UPDATE pickup_requests
       SET status = $1,
           pickup_started_at = COALESCE(pickup_started_at, NOW()),
           arrived_at_pickup_at = NOW()
       WHERE id = $2 AND assigned_partner_id = $3`,
      [PICKUP_STATUSES.PICKUP_IN_PROGRESS, pickupId, partnerId]
    );

    await recordLogisticsEvent(client, {
      pickupRequestId: pickupId,
      eventType: LOGISTICS_EVENT_TYPES.PARTNER_ARRIVED_AT_PICKUP,
      actorId: partnerId,
      actorRole: ROLES.COLLECTION_PARTNER,
      fromStatus: pickup.status,
      toStatus: PICKUP_STATUSES.PICKUP_IN_PROGRESS,
      summary: `${partnerName} confirmed arrival at the pickup location${notes ? ` (${notes})` : ''}.`,
      metadata: {
        partnerId,
        partnerName,
        confirmationType: 'MANUAL_PARTNER_CONFIRMATION',
        notes,
      },
    });

    await createNotificationIfNotExists(client, {
      userId: pickup.citizen_id,
      type: NOTIFICATION_TYPES.PARTNER_ARRIVED,
      title: `Partner Arrived: ${pickup.request_code}`,
      message: `${partnerName} has arrived at your pickup address for request ${pickup.request_code}.`,
      relatedPickupId: pickupId,
    });

    const hydratedRow = await fetchAssignedPickupById(client, pickupId, partnerId);
    return {
      pickup: formatPartnerPickup(hydratedRow),
      alreadyRecorded: false,
    };
  });
}

/**
 * Manual Partner Confirmation: Marks that on-site e-waste inspection and weighing have started.
 * Idempotent against duplicate milestone clicks.
 */
export async function startPartnerCollectionAtPickup({ partnerId, pickupId, notes = null }) {
  await ensureLiveLogisticsSchema();
  return withTransaction(async (client) => {
    const lockedRes = await client.query(
      `SELECT id, request_code, citizen_id, assigned_partner_id, status, partner_accepted_at, pickup_started_at, arrived_at_pickup_at, collection_started_at
       FROM pickup_requests
       WHERE id = $1
       FOR UPDATE`,
      [pickupId]
    );

    if (lockedRes.rows.length === 0) {
      throw createHttpError(404, 'Pickup request not found.');
    }

    const pickup = lockedRes.rows[0];
    if (pickup.assigned_partner_id !== partnerId) {
      throw createHttpError(
        403,
        'You are not authorized to update milestones for a pickup not assigned to you.'
      );
    }

    const allowedStatuses = [PICKUP_STATUSES.ACCEPTED, PICKUP_STATUSES.PICKUP_IN_PROGRESS];
    const isLegacyAccepted =
      pickup.status === PICKUP_STATUSES.ASSIGNED && Boolean(pickup.partner_accepted_at);

    if (!allowedStatuses.includes(pickup.status) && !isLegacyAccepted) {
      throw createHttpError(
        409,
        `Cannot start on-site collection from status '${pickup.status}'. Pickup must be ACCEPTED or PICKUP_IN_PROGRESS.`
      );
    }

    if (pickup.collection_started_at) {
      const existingHydrated = await fetchAssignedPickupById(client, pickupId, partnerId);
      return {
        pickup: formatPartnerPickup(existingHydrated),
        alreadyRecorded: true,
      };
    }

    const partnerRes = await client.query(`SELECT full_name FROM users WHERE id = $1`, [partnerId]);
    const partnerName = partnerRes.rows[0]?.full_name || 'Collection partner';

    await client.query(
      `UPDATE pickup_requests
       SET status = $1,
           pickup_started_at = COALESCE(pickup_started_at, NOW()),
           arrived_at_pickup_at = COALESCE(arrived_at_pickup_at, NOW()),
           collection_started_at = NOW()
       WHERE id = $2 AND assigned_partner_id = $3`,
      [PICKUP_STATUSES.PICKUP_IN_PROGRESS, pickupId, partnerId]
    );

    await recordLogisticsEvent(client, {
      pickupRequestId: pickupId,
      eventType: LOGISTICS_EVENT_TYPES.COLLECTION_STARTED,
      actorId: partnerId,
      actorRole: ROLES.COLLECTION_PARTNER,
      fromStatus: pickup.status,
      toStatus: PICKUP_STATUSES.PICKUP_IN_PROGRESS,
      summary: `${partnerName} started on-site e-waste inspection and weighing${notes ? ` (${notes})` : ''}.`,
      metadata: {
        partnerId,
        partnerName,
        confirmationType: 'MANUAL_PARTNER_CONFIRMATION',
        notes,
      },
    });

    await createNotificationIfNotExists(client, {
      userId: pickup.citizen_id,
      type: NOTIFICATION_TYPES.COLLECTION_STARTED,
      title: `Collection In Progress: ${pickup.request_code}`,
      message: `${partnerName} is inspecting and weighing your e-waste items for request ${pickup.request_code}.`,
      relatedPickupId: pickupId,
    });

    const hydratedRow = await fetchAssignedPickupById(client, pickupId, partnerId);
    return {
      pickup: formatPartnerPickup(hydratedRow),
      alreadyRecorded: false,
    };
  });
}

/**
 * Manual Partner Confirmation: Marks that the partner has arrived at the designated recycling centre.
 * Never automatically completes delivery or verifies handover; partner must still submit delivery weight
 * & acknowledgement reference, and the Recycler must independently verify receipt.
 */
export async function markPartnerArrivedAtRecycler({ partnerId, pickupId, notes = null }) {
  await ensureLiveLogisticsSchema();
  return withTransaction(async (client) => {
    const lockedRes = await client.query(
      `SELECT
         pr.id,
         pr.request_code,
         pr.citizen_id,
         pr.assigned_partner_id,
         pr.assigned_recycler_id,
         pr.status,
         pr.pickup_latitude,
         pr.pickup_longitude,
         pr.service_area,
         pr.delivery_started_at,
         pr.arrived_at_recycler_at,
         cr.id AS collection_record_id
       FROM pickup_requests pr
       LEFT JOIN collection_records cr ON cr.pickup_request_id = pr.id
       WHERE pr.id = $1
       FOR UPDATE OF pr`,
      [pickupId]
    );

    if (lockedRes.rows.length === 0) {
      throw createHttpError(404, 'Pickup request not found.');
    }

    const pickup = lockedRes.rows[0];
    if (pickup.assigned_partner_id !== partnerId) {
      throw createHttpError(
        403,
        'You are not authorized to update milestones for a pickup not assigned to you.'
      );
    }

    const allowedStatuses = [PICKUP_STATUSES.COLLECTED, PICKUP_STATUSES.DELIVERY_IN_PROGRESS];
    if (!allowedStatuses.includes(pickup.status)) {
      throw createHttpError(
        409,
        `Cannot mark arrival at recycling centre from status '${pickup.status}'. Pickup must be COLLECTED or DELIVERY_IN_PROGRESS.`
      );
    }

    if (pickup.arrived_at_recycler_at) {
      const existingHydrated = await fetchAssignedPickupById(client, pickupId, partnerId);
      return {
        pickup: formatPartnerPickup(existingHydrated),
        alreadyRecorded: true,
      };
    }

    let recyclerId = pickup.assigned_recycler_id;
    let recyclerName = 'Recycling facility';
    if (!recyclerId) {
      const designated = await assignDesignatedRecyclerInTransaction(client, {
        pickupId,
        pickupLatitude:
          pickup.pickup_latitude !== null ? Number(pickup.pickup_latitude) : null,
        pickupLongitude:
          pickup.pickup_longitude !== null ? Number(pickup.pickup_longitude) : null,
        serviceArea: pickup.service_area || null,
        actorId: partnerId,
        actorRole: ROLES.COLLECTION_PARTNER,
      });
      if (!designated) {
        throw createHttpError(
          409,
          'No active recycling centre is available. An administrator must activate a Recycler account first.'
        );
      }
      recyclerId = designated.id;
      recyclerName = designated.facilityName;
    } else {
      const recRes = await client.query(
        `SELECT COALESCE(facility_name, full_name) AS name FROM users WHERE id = $1`,
        [recyclerId]
      );
      if (recRes.rows[0]?.name) {
        recyclerName = recRes.rows[0].name;
      }
    }

    const partnerRes = await client.query(`SELECT full_name FROM users WHERE id = $1`, [partnerId]);
    const partnerName = partnerRes.rows[0]?.full_name || 'Collection partner';

    await client.query(
      `UPDATE pickup_requests
       SET status = $1,
           delivery_started_at = COALESCE(delivery_started_at, NOW()),
           arrived_at_recycler_at = NOW()
       WHERE id = $2 AND assigned_partner_id = $3`,
      [PICKUP_STATUSES.DELIVERY_IN_PROGRESS, pickupId, partnerId]
    );

    await recordLogisticsEvent(client, {
      pickupRequestId: pickupId,
      eventType: LOGISTICS_EVENT_TYPES.PARTNER_ARRIVED_AT_RECYCLER,
      actorId: partnerId,
      actorRole: ROLES.COLLECTION_PARTNER,
      fromStatus: pickup.status,
      toStatus: PICKUP_STATUSES.DELIVERY_IN_PROGRESS,
      summary: `${partnerName} arrived at ${recyclerName} with collected e-waste${notes ? ` (${notes})` : ''}.`,
      metadata: {
        partnerId,
        partnerName,
        recyclerId,
        facilityName: recyclerName,
        confirmationType: 'MANUAL_PARTNER_CONFIRMATION',
        notes,
      },
    });

    await Promise.all([
      createNotificationIfNotExists(client, {
        userId: pickup.citizen_id,
        type: NOTIFICATION_TYPES.ARRIVED_AT_RECYCLER,
        title: `Reached Recycling Centre: ${pickup.request_code}`,
        message: `${partnerName} has arrived at ${recyclerName} with your e-waste consignment ${pickup.request_code}.`,
        relatedPickupId: pickupId,
      }),
      createNotificationIfNotExists(client, {
        userId: recyclerId,
        type: NOTIFICATION_TYPES.ARRIVED_AT_RECYCLER,
        title: `Partner Arrived at Facility: ${pickup.request_code}`,
        message: `${partnerName} has arrived at your facility with consignment ${pickup.request_code} for handover.`,
        relatedPickupId: pickupId,
      }),
    ]);

    const hydratedRow = await fetchAssignedPickupById(client, pickupId, partnerId);
    return {
      pickup: formatPartnerPickup(hydratedRow),
      alreadyRecorded: false,
    };
  });
}

