import {
  ROLES,
  PICKUP_STATUSES,
  COLLECTION_VERIFICATION_STATUSES,
  RECYCLING_BATCH_STATUSES,
  ROLE_CHANGE_SOURCES,
} from '../utils/constants.js';
import { escapeLikePattern } from '../utils/validators.js';
import { extractStoredDeviceItems } from '../utils/deviceItems.js';

const ASSIGNABLE_PICKUP_STATUSES = new Set([
  PICKUP_STATUSES.PENDING,
  PICKUP_STATUSES.UNASSIGNED,
  PICKUP_STATUSES.REASSIGNMENT_REQUIRED,
  PICKUP_STATUSES.ASSIGNED,
  PICKUP_STATUSES.ACCEPTED,
]);

function createHttpError(statusCode, message, details = null) {
  const err = new Error(message);
  err.statusCode = statusCode;
  if (details) {
    err.details = details;
  }
  return err;
}

function sameUuid(a, b) {
  return typeof a === 'string' && typeof b === 'string' && a.trim().toLowerCase() === b.trim().toLowerCase();
}

export function formatAdminUser(row) {
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    role: row.role,
    phone: row.phone ?? null,
    defaultAddress: row.default_address ?? null,
    isActive: Boolean(row.is_active),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function formatAdminPickup(row, assignmentHistory = null) {
  const formatted = {
    id: row.id,
    requestCode: row.request_code,
    status: row.status,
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
    assignmentDistanceKm:
      row.assignment_distance_km !== null && row.assignment_distance_km !== undefined
        ? Number(row.assignment_distance_km)
        : null,
    preferredPickupDate: row.preferred_pickup_date,
    partnerAcceptedAt: row.partner_accepted_at ?? null,
    notes: row.notes ?? null,
    category: {
      id: row.category_id,
      code: row.category_code,
      name: row.category_name,
    },
    citizen: {
      id: row.citizen_id,
      fullName: row.citizen_name,
      email: row.citizen_email,
      phone: row.citizen_phone ?? null,
    },
    assignedPartner: row.assigned_partner_id
      ? {
          id: row.assigned_partner_id,
          fullName: row.assigned_partner_name ?? null,
          email: row.assigned_partner_email ?? null,
        }
      : null,
    collectionRecord: row.collection_record_id
      ? {
          id: row.collection_record_id,
          actualWeightKg: Number(row.actual_weight_kg),
          verificationStatus: row.collection_verification_status,
        }
      : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };

  if (assignmentHistory !== null) {
    formatted.assignmentHistory = assignmentHistory;
  }

  return formatted;
}

export function formatAdminCollection(row) {
  return {
    id: row.id,
    pickupRequestId: row.pickup_request_id,
    actualWeightKg: Number(row.actual_weight_kg),
    collectionDate: row.collection_date,
    verificationStatus: row.verification_status,
    verifiedBy: row.verified_by
      ? {
          id: row.verified_by,
          fullName: row.verified_by_name ?? null,
        }
      : null,
    verifiedAt: row.verified_at ?? null,
    reviewReason: row.review_reason ?? null,
    notes: row.notes ?? null,
    partner: {
      id: row.collection_partner_id,
      fullName: row.partner_name,
      email: row.partner_email,
    },
    pickup: {
      id: row.pickup_request_id,
      requestCode: row.pickup_request_code,
      status: row.pickup_status,
      itemsSummary: row.items_summary,
      deviceItems: extractStoredDeviceItems(row.device_items),
      estimatedWeightKg: Number(row.estimated_weight_kg),
      pickupAddress: row.pickup_address,
      preferredPickupDate: row.preferred_pickup_date,
      category: {
        id: row.category_id,
        code: row.category_code,
        name: row.category_name,
      },
      citizen: {
        id: row.citizen_id,
        fullName: row.citizen_name,
        email: row.citizen_email,
      },
    },
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function formatAdminBatch(row, items = null) {
  const formatted = {
    id: row.id,
    batchCode: row.batch_code,
    status: row.status,
    receivedDate: row.received_date,
    processedDate: row.processed_date ?? null,
    totalInputWeightKg: Number(row.total_input_weight_kg),
    recoveredWeightKg: Number(row.recovered_weight_kg),
    residueWeightKg: Number(row.residue_weight_kg),
    processingMethod: row.processing_method ?? null,
    notes: row.notes ?? null,
    recycler: {
      id: row.recycler_id,
      fullName: row.recycler_name,
      email: row.recycler_email,
    },
    verifiedBy: row.verified_by
      ? {
          id: row.verified_by,
          fullName: row.verified_by_name ?? null,
          email: row.verified_by_email ?? null,
        }
      : null,
    verifiedAt: row.verified_at ?? null,
    reviewReason: row.review_reason ?? null,
    replacesBatchId: row.replaces_batch_id ?? null,
    replacesBatchCode: row.replaces_batch_code ?? null,
    recoveryAuthorizationId: row.recovery_authorization_id ?? null,
    replacementBatch: row.replacement_batch_id
      ? {
          id: row.replacement_batch_id,
          batchCode: row.replacement_batch_code ?? null,
          status: row.replacement_batch_status ?? null,
        }
      : null,
    recoveryAuthorization: row.active_recovery_authorization_id
      ? {
          id: row.active_recovery_authorization_id,
          status: row.active_recovery_authorization_status ?? null,
          authorizedAt: row.active_recovery_authorized_at ?? null,
          recoveryReason: row.active_recovery_reason ?? null,
        }
      : null,
    itemCount: row.item_count !== undefined ? Number(row.item_count) : undefined,
    verifiedItemCount:
      row.verified_item_count !== undefined ? Number(row.verified_item_count) : undefined,
    hasEprCreditIssued:
      row.has_epr_credit_issued !== undefined
        ? Boolean(row.has_epr_credit_issued)
        : undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };

  if (items !== null) {
    formatted.items = items;
  }

  return formatted;
}

export function formatDashboardStats({ usersRow, pickupsRow, collectionsRow, batchesRow, eprRow }) {
  const totalCreditsIssued = Number(eprRow?.total_credits_issued ?? 0);
  const totalAdjustments = Number(eprRow?.total_adjustments ?? 0);
  const totalReversals = Number(eprRow?.total_reversals ?? 0);
  const netCreditBalance =
    Math.round((totalCreditsIssued + totalAdjustments - totalReversals) * 10000) / 10000;

  return {
    users: {
      total: Number(usersRow?.total ?? 0),
      citizens: Number(usersRow?.citizens ?? 0),
      collectionPartners: Number(usersRow?.collection_partners ?? 0),
      recyclers: Number(usersRow?.recyclers ?? 0),
      admins: Number(usersRow?.admins ?? 0),
      active: Number(usersRow?.active ?? 0),
      inactive: Number(usersRow?.inactive ?? 0),
    },
    pickupRequests: {
      total: Number(pickupsRow?.total ?? 0),
      pending: Number(pickupsRow?.pending ?? 0),
      assigned: Number(pickupsRow?.assigned ?? 0),
      collected: Number(pickupsRow?.collected ?? 0),
      recycled: Number(pickupsRow?.recycled ?? 0),
      cancelled: Number(pickupsRow?.cancelled ?? 0),
    },
    collectionRecords: {
      total: Number(collectionsRow?.total ?? 0),
      pendingVerification: Number(collectionsRow?.pending_verification ?? 0),
      verified: Number(collectionsRow?.verified ?? 0),
      rejected: Number(collectionsRow?.rejected ?? 0),
    },
    recycling: {
      totalBatches: Number(batchesRow?.total_batches ?? 0),
      received: Number(batchesRow?.received ?? 0),
      inProgress: Number(batchesRow?.in_progress ?? 0),
      completed: Number(batchesRow?.completed ?? 0),
      verified: Number(batchesRow?.verified ?? 0),
      rejected: Number(batchesRow?.rejected ?? 0),
    },
    epr: {
      totalCreditsIssued,
      totalAdjustments,
      totalReversals,
      netCreditBalance,
      creditIssuedCount: Number(eprRow?.credit_issued_count ?? 0),
      adjustmentCount: Number(eprRow?.adjustment_count ?? 0),
      reversalCount: Number(eprRow?.reversal_count ?? 0),
    },
  };
}

const ADMIN_PICKUP_SELECT = `
  SELECT
    pr.id,
    pr.request_code,
    pr.status,
    pr.items_summary,
    pr.device_items,
    pr.estimated_weight_kg,
    pr.pickup_address,
    pr.pickup_latitude,
    pr.pickup_longitude,
    pr.service_area,
    pr.assignment_distance_km,
    TO_CHAR(pr.preferred_pickup_date, 'YYYY-MM-DD') AS preferred_pickup_date,
    pr.partner_accepted_at,
    pr.notes,
    pr.created_at,
    pr.updated_at,
    pr.category_id,
    ec.code AS category_code,
    ec.name AS category_name,
    pr.citizen_id,
    citizen.full_name AS citizen_name,
    citizen.email AS citizen_email,
    citizen.phone AS citizen_phone,
    pr.assigned_partner_id,
    partner.full_name AS assigned_partner_name,
    partner.email AS assigned_partner_email,
    cr.id AS collection_record_id,
    cr.actual_weight_kg,
    cr.verification_status AS collection_verification_status
  FROM pickup_requests pr
  INNER JOIN ewaste_categories ec ON ec.id = pr.category_id
  INNER JOIN users citizen ON citizen.id = pr.citizen_id
  LEFT JOIN users partner ON partner.id = pr.assigned_partner_id
  LEFT JOIN collection_records cr ON cr.pickup_request_id = pr.id
`;

const ADMIN_COLLECTION_SELECT = `
  SELECT
    cr.id,
    cr.pickup_request_id,
    cr.collection_partner_id,
    cr.actual_weight_kg,
    cr.collection_date,
    cr.verification_status,
    cr.verified_by,
    verifier.full_name AS verified_by_name,
    cr.verified_at,
    cr.review_reason,
    cr.notes,
    cr.created_at,
    cr.updated_at,
    partner.full_name AS partner_name,
    partner.email AS partner_email,
    pr.request_code AS pickup_request_code,
    pr.status AS pickup_status,
    pr.items_summary,
    pr.device_items,
    pr.estimated_weight_kg,
    pr.pickup_address,
    TO_CHAR(pr.preferred_pickup_date, 'YYYY-MM-DD') AS preferred_pickup_date,
    pr.category_id,
    ec.code AS category_code,
    ec.name AS category_name,
    pr.citizen_id,
    citizen.full_name AS citizen_name,
    citizen.email AS citizen_email
  FROM collection_records cr
  INNER JOIN users partner ON partner.id = cr.collection_partner_id
  INNER JOIN pickup_requests pr ON pr.id = cr.pickup_request_id
  INNER JOIN ewaste_categories ec ON ec.id = pr.category_id
  INNER JOIN users citizen ON citizen.id = pr.citizen_id
  LEFT JOIN users verifier ON verifier.id = cr.verified_by
`;

const ADMIN_BATCH_SELECT = `
  SELECT
    rb.id,
    rb.batch_code,
    rb.status,
    rb.received_date,
    rb.processed_date,
    rb.total_input_weight_kg,
    rb.recovered_weight_kg,
    rb.residue_weight_kg,
    rb.processing_method,
    rb.notes,
    rb.recycler_id,
    recycler.full_name AS recycler_name,
    recycler.email AS recycler_email,
    rb.verified_by,
    verifier.full_name AS verified_by_name,
    verifier.email AS verified_by_email,
    rb.verified_at,
    rb.review_reason,
    rb.replaces_batch_id,
    orig.batch_code AS replaces_batch_code,
    rb.recovery_authorization_id,
    repl.id AS replacement_batch_id,
    repl.batch_code AS replacement_batch_code,
    repl.status AS replacement_batch_status,
    active_auth.id AS active_recovery_authorization_id,
    active_auth.status AS active_recovery_authorization_status,
    active_auth.authorized_at AS active_recovery_authorized_at,
    active_auth.recovery_reason AS active_recovery_reason,
    rb.created_at,
    rb.updated_at,
    (
      SELECT COUNT(*)::int
      FROM recycling_batch_items rbi
      WHERE rbi.recycling_batch_id = COALESCE(rb.replaces_batch_id, rb.id)
    ) AS item_count,
    (
      SELECT COUNT(*)::int
      FROM recycling_batch_items rbi
      INNER JOIN collection_records cr ON cr.id = rbi.collection_record_id
      WHERE rbi.recycling_batch_id = COALESCE(rb.replaces_batch_id, rb.id)
        AND cr.verification_status = 'VERIFIED'
    ) AS verified_item_count,
    EXISTS (
      SELECT 1 FROM epr_ledger el
      WHERE el.recycling_batch_id = rb.id AND el.entry_type = 'CREDIT_ISSUED'
    ) AS has_epr_credit_issued
  FROM recycling_batches rb
  INNER JOIN users recycler ON recycler.id = rb.recycler_id
  LEFT JOIN users verifier ON verifier.id = rb.verified_by
  LEFT JOIN recycling_batches orig ON orig.id = rb.replaces_batch_id
  LEFT JOIN recycling_batches repl ON repl.replaces_batch_id = rb.id
  LEFT JOIN recycling_batch_recovery_authorizations active_auth
    ON active_auth.original_batch_id = rb.id
    AND active_auth.status IN ('AUTHORIZED', 'USED')
`;

/**
 * Factory creating Stage 7 Admin service functions backed by the supplied
 * parameterized query() and withTransaction() database helpers.
 */
export function createAdminService({
  query,
  withTransaction,
  ensureBatchRecoverySchema = async () => {},
}) {
  async function fetchAssignmentHistory(client, pickupId) {
    const exec = client ? client.query.bind(client) : query;
    const result = await exec(
      `SELECT
         pal.id,
         pal.pickup_request_id,
         pal.previous_partner_id,
         prev_p.full_name AS previous_partner_name,
         pal.new_partner_id,
         new_p.full_name AS new_partner_name,
         pal.assigned_by,
         admin_u.full_name AS assigned_by_name,
         pal.reason,
         pal.created_at
       FROM pickup_assignment_logs pal
       LEFT JOIN users prev_p ON prev_p.id = pal.previous_partner_id
       INNER JOIN users new_p ON new_p.id = pal.new_partner_id
       INNER JOIN users admin_u ON admin_u.id = pal.assigned_by
       WHERE pal.pickup_request_id = $1
       ORDER BY pal.created_at DESC, pal.id DESC`,
      [pickupId]
    );

    return result.rows.map((r) => ({
      id: r.id,
      previousPartnerId: r.previous_partner_id ?? null,
      previousPartnerName: r.previous_partner_name ?? null,
      newPartnerId: r.new_partner_id,
      newPartnerName: r.new_partner_name ?? null,
      assignedBy: {
        id: r.assigned_by,
        fullName: r.assigned_by_name ?? null,
      },
      reason: r.reason,
      createdAt: r.created_at,
    }));
  }

  async function fetchAdminBatchItems(client, batchId) {
    const exec = client ? client.query.bind(client) : query;
    const result = await exec(
      `SELECT
         rbi.id,
         rbi.collection_record_id,
         rbi.allocated_weight_kg,
         rbi.created_at,
         cr.actual_weight_kg,
         cr.collection_date,
         cr.verification_status,
         cr.pickup_request_id,
         pr.request_code AS pickup_request_code,
         ec.id AS category_id,
         ec.code AS category_code,
         ec.name AS category_name
       FROM recycling_batch_items rbi
       INNER JOIN collection_records cr ON cr.id = rbi.collection_record_id
       INNER JOIN pickup_requests pr ON pr.id = cr.pickup_request_id
       INNER JOIN ewaste_categories ec ON ec.id = pr.category_id
       WHERE rbi.recycling_batch_id = $1
       ORDER BY rbi.created_at ASC, rbi.id ASC`,
      [batchId]
    );

    return result.rows.map((row) => ({
      id: row.id,
      collectionRecordId: row.collection_record_id,
      allocatedWeightKg: Number(row.allocated_weight_kg),
      createdAt: row.created_at,
      collectionRecord: {
        id: row.collection_record_id,
        actualWeightKg: Number(row.actual_weight_kg),
        collectionDate: row.collection_date,
        verificationStatus: row.verification_status,
        pickupRequestId: row.pickup_request_id,
        pickupRequestCode: row.pickup_request_code,
        category: {
          id: row.category_id,
          code: row.category_code,
          name: row.category_name,
        },
      },
    }));
  }

  // ---------------------------------------------------------------------------
  // 1. ADMIN PICKUP MANAGEMENT & PARTNER ASSIGNMENT
  // ---------------------------------------------------------------------------

  async function listAdminPickups({
    page = 1,
    limit = 10,
    status = null,
    assignedPartnerId = null,
    categoryId = null,
    categoryCode = null,
    search = null,
  }) {
    const conditions = [];
    const params = [];

    if (status) {
      params.push(status);
      conditions.push(`pr.status = $${params.length}`);
    }
    if (assignedPartnerId) {
      params.push(assignedPartnerId);
      conditions.push(`pr.assigned_partner_id = $${params.length}`);
    }
    if (categoryId) {
      params.push(categoryId);
      conditions.push(`pr.category_id = $${params.length}`);
    }
    if (categoryCode) {
      params.push(categoryCode);
      conditions.push(`UPPER(ec.code) = $${params.length}`);
    }
    if (search) {
      const pattern = `%${escapeLikePattern(search)}%`;
      params.push(pattern);
      const idx = params.length;
      conditions.push(
        `(pr.request_code ILIKE $${idx} ESCAPE '\\' OR citizen.full_name ILIKE $${idx} ESCAPE '\\' OR citizen.email ILIKE $${idx} ESCAPE '\\' OR pr.items_summary ILIKE $${idx} ESCAPE '\\')`
      );
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const countResult = await query(
      `SELECT COUNT(*)::int AS total_items
       FROM pickup_requests pr
       INNER JOIN ewaste_categories ec ON ec.id = pr.category_id
       INNER JOIN users citizen ON citizen.id = pr.citizen_id
       ${whereClause}`,
      params
    );

    const totalItems = countResult.rows[0]?.total_items ?? 0;
    const totalPages = totalItems === 0 ? 0 : Math.ceil(totalItems / limit);
    const offset = (page - 1) * limit;

    const listParams = [...params, limit, offset];
    const limitIdx = params.length + 1;
    const offsetIdx = params.length + 2;

    const listResult = await query(
      `${ADMIN_PICKUP_SELECT}
       ${whereClause}
       ORDER BY pr.created_at DESC, pr.id DESC
       LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
      listParams
    );

    return {
      items: listResult.rows.map((row) => formatAdminPickup(row)),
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

  async function assignPickupToPartner({ adminId, pickupId, partnerId, reason }) {
    return withTransaction(async (client) => {
      const pickupResult = await client.query(
        `SELECT id, request_code, status, assigned_partner_id, partner_accepted_at
         FROM pickup_requests
         WHERE id = $1
         FOR UPDATE`,
        [pickupId]
      );

      if (pickupResult.rows.length === 0) {
        throw createHttpError(404, 'Pickup request not found.');
      }

      const pickup = pickupResult.rows[0];

      if (!ASSIGNABLE_PICKUP_STATUSES.has(pickup.status)) {
        throw createHttpError(
          409,
          `Pickup request in ${pickup.status} status cannot be assigned or reassigned. Only PENDING or ASSIGNED pickups before collection are eligible.`
        );
      }

      const collectionCheck = await client.query(
        `SELECT id, verification_status
         FROM collection_records
         WHERE pickup_request_id = $1
         FOR UPDATE`,
        [pickupId]
      );

      if (collectionCheck.rows.length > 0) {
        throw createHttpError(
          409,
          'Cannot assign or reassign a pickup request that already has a collection record.'
        );
      }

      const partnerResult = await client.query(
        `SELECT id, full_name, email, role, is_active
         FROM users
         WHERE id = $1
         FOR UPDATE`,
        [partnerId]
      );

      if (partnerResult.rows.length === 0) {
        throw createHttpError(400, 'Selected collection partner account does not exist.');
      }

      const partner = partnerResult.rows[0];
      if (partner.role !== ROLES.COLLECTION_PARTNER) {
        throw createHttpError(
          400,
          `Selected user has role ${partner.role} and cannot be assigned as a COLLECTION_PARTNER.`
        );
      }

      if (!partner.is_active) {
        throw createHttpError(
          400,
          'Selected collection partner account is inactive and cannot receive assignments.'
        );
      }

      if (
        pickup.status === PICKUP_STATUSES.ASSIGNED &&
        pickup.assigned_partner_id === partner.id
      ) {
        throw createHttpError(
          409,
          'Pickup request is already assigned to this collection partner.'
        );
      }

      const previousPartnerId = pickup.assigned_partner_id ?? null;

      await client.query(
        `UPDATE pickup_requests
         SET assigned_partner_id = $1,
             status = $2,
             partner_accepted_at = NULL
         WHERE id = $3`,
        [partner.id, PICKUP_STATUSES.ASSIGNED, pickupId]
      );

      await client.query(
        `INSERT INTO pickup_assignment_logs (
           pickup_request_id,
           previous_partner_id,
           new_partner_id,
           assigned_by,
           reason
         )
         VALUES ($1, $2, $3, $4, $5)`,
        [pickupId, previousPartnerId, partner.id, adminId, reason]
      );

      const updatedResult = await client.query(
        `${ADMIN_PICKUP_SELECT} WHERE pr.id = $1`,
        [pickupId]
      );
      const history = await fetchAssignmentHistory(client, pickupId);

      return {
        pickup: formatAdminPickup(updatedResult.rows[0], history),
        reassigned: previousPartnerId !== null,
      };
    });
  }

  // ---------------------------------------------------------------------------
  // 2. ADMIN COLLECTION RECORD VERIFICATION
  // ---------------------------------------------------------------------------

  async function listAdminCollections({
    page = 1,
    limit = 10,
    verificationStatus = null,
    partnerId = null,
    date = null,
    dateFrom = null,
    dateTo = null,
  }) {
    const conditions = [];
    const params = [];

    if (verificationStatus) {
      params.push(verificationStatus);
      conditions.push(`cr.verification_status = $${params.length}`);
    }
    if (partnerId) {
      params.push(partnerId);
      conditions.push(`cr.collection_partner_id = $${params.length}`);
    }
    if (date) {
      params.push(date);
      conditions.push(`cr.collection_date::date = $${params.length}::date`);
    }
    if (dateFrom) {
      params.push(dateFrom);
      conditions.push(`cr.collection_date::date >= $${params.length}::date`);
    }
    if (dateTo) {
      params.push(dateTo);
      conditions.push(`cr.collection_date::date <= $${params.length}::date`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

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
    const limitIdx = params.length + 1;
    const offsetIdx = params.length + 2;

    const listResult = await query(
      `${ADMIN_COLLECTION_SELECT}
       ${whereClause}
       ORDER BY cr.collection_date DESC, cr.created_at DESC, cr.id DESC
       LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
      listParams
    );

    return {
      items: listResult.rows.map(formatAdminCollection),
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

  async function getAdminCollectionById({ collectionId }) {
    const result = await query(`${ADMIN_COLLECTION_SELECT} WHERE cr.id = $1`, [
      collectionId,
    ]);
    if (result.rows.length === 0) {
      throw createHttpError(404, 'Collection record not found.');
    }
    return formatAdminCollection(result.rows[0]);
  }

  async function reviewCollectionRecord({ adminId, collectionId, decision, reason }) {
    return withTransaction(async (client) => {
      const recordResult = await client.query(
        `SELECT
           id,
           pickup_request_id,
           collection_partner_id,
           actual_weight_kg,
           verification_status,
           verified_by
         FROM collection_records
         WHERE id = $1
         FOR UPDATE`,
        [collectionId]
      );

      if (recordResult.rows.length === 0) {
        throw createHttpError(404, 'Collection record not found.');
      }

      const record = recordResult.rows[0];

      if (sameUuid(record.collection_partner_id, adminId)) {
        throw createHttpError(
          403,
          'A collection partner cannot review or approve their own collection record.'
        );
      }

      if (record.verification_status !== COLLECTION_VERIFICATION_STATUSES.PENDING) {
        throw createHttpError(
          409,
          `Collection record has already been reviewed with status ${record.verification_status} and cannot be silently overwritten.`
        );
      }

      // Lock linked pickup row to keep pickup status consistent with review decision
      const pickupResult = await client.query(
        `SELECT id, status, assigned_partner_id
         FROM pickup_requests
         WHERE id = $1
         FOR UPDATE`,
        [record.pickup_request_id]
      );

      if (pickupResult.rows.length === 0) {
        throw createHttpError(404, 'Linked pickup request not found.');
      }

      const pickup = pickupResult.rows[0];

      await client.query(
        `UPDATE collection_records
         SET verification_status = $1,
             verified_by = $2,
             verified_at = NOW(),
             review_reason = $3
         WHERE id = $4
           AND verification_status = $5`,
        [
          decision,
          adminId,
          reason,
          collectionId,
          COLLECTION_VERIFICATION_STATUSES.PENDING,
        ]
      );

      // When rejected, do not leave the pickup falsely marked as COLLECTED
      if (
        decision === COLLECTION_VERIFICATION_STATUSES.REJECTED &&
        pickup.status === PICKUP_STATUSES.COLLECTED &&
        pickup.assigned_partner_id !== null
      ) {
        await client.query(
          `UPDATE pickup_requests
           SET status = $1
           WHERE id = $2`,
          [PICKUP_STATUSES.ASSIGNED, pickup.id]
        );
      }

      const hydratedResult = await client.query(
        `${ADMIN_COLLECTION_SELECT} WHERE cr.id = $1`,
        [collectionId]
      );

      return formatAdminCollection(hydratedResult.rows[0]);
    });
  }

  // ---------------------------------------------------------------------------
  // 3. ADMIN RECYCLING BATCH VERIFICATION
  // ---------------------------------------------------------------------------

  async function listAdminRecyclingBatches({
    page = 1,
    limit = 10,
    status = null,
    recyclerId = null,
  }) {
    await ensureBatchRecoverySchema();
    const conditions = [];
    const params = [];

    if (status) {
      params.push(status);
      conditions.push(`rb.status = $${params.length}`);
    }
    if (recyclerId) {
      params.push(recyclerId);
      conditions.push(`rb.recycler_id = $${params.length}`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const countResult = await query(
      `SELECT COUNT(*)::int AS total_items
       FROM recycling_batches rb
       ${whereClause}`,
      params
    );

    const totalItems = countResult.rows[0]?.total_items ?? 0;
    const totalPages = totalItems === 0 ? 0 : Math.ceil(totalItems / limit);
    const offset = (page - 1) * limit;

    const listParams = [...params, limit, offset];
    const limitIdx = params.length + 1;
    const offsetIdx = params.length + 2;

    const listResult = await query(
      `${ADMIN_BATCH_SELECT}
       ${whereClause}
       ORDER BY rb.created_at DESC, rb.id DESC
       LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
      listParams
    );

    return {
      items: listResult.rows.map((row) => formatAdminBatch(row)),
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

  async function getAdminRecyclingBatchById({ batchId }) {
    await ensureBatchRecoverySchema();
    const result = await query(`${ADMIN_BATCH_SELECT} WHERE rb.id = $1`, [batchId]);
    if (result.rows.length === 0) {
      throw createHttpError(404, 'Recycling batch not found.');
    }
    const row = result.rows[0];
    const items = await fetchAdminBatchItems(null, row.replaces_batch_id || batchId);
    return formatAdminBatch(row, items);
  }

  async function reviewRecyclingBatch({ adminId, batchId, decision, reason }) {
    await ensureBatchRecoverySchema();
    if (typeof adminId !== 'string' || adminId.trim() === '') {
      throw createHttpError(
        403,
        'An authenticated administrator account is required to review a recycling batch.'
      );
    }

    if (
      decision !== RECYCLING_BATCH_STATUSES.VERIFIED &&
      decision !== RECYCLING_BATCH_STATUSES.REJECTED
    ) {
      throw createHttpError(
        400,
        'decision must explicitly be either VERIFIED or REJECTED.'
      );
    }

    const normalizedReason =
      typeof reason === 'string' && reason.trim() !== '' ? reason.trim() : null;

    if (
      decision === RECYCLING_BATCH_STATUSES.REJECTED &&
      (!normalizedReason || normalizedReason.length < 5)
    ) {
      throw createHttpError(
        400,
        'A mandatory review reason of at least 5 characters is required to reject a recycling batch.'
      );
    }

    if (normalizedReason !== null && normalizedReason.length < 5) {
      throw createHttpError(
        400,
        'Review reason must be at least 5 characters when provided.'
      );
    }

    return withTransaction(async (client) => {
      const batchResult = await client.query(
        `SELECT
           id,
           batch_code,
           recycler_id,
           total_input_weight_kg,
           recovered_weight_kg,
           residue_weight_kg,
           status,
           verified_by,
           verified_at
         FROM recycling_batches
         WHERE id = $1
         FOR UPDATE`,
        [batchId]
      );

      if (batchResult.rows.length === 0) {
        throw createHttpError(404, 'Recycling batch not found.');
      }

      const batch = batchResult.rows[0];

      if (sameUuid(batch.recycler_id, adminId)) {
        throw createHttpError(
          403,
          'A recycler cannot verify or review their own recycling batch.'
        );
      }

      if (
        batch.status === RECYCLING_BATCH_STATUSES.VERIFIED ||
        batch.status === RECYCLING_BATCH_STATUSES.REJECTED
      ) {
        throw createHttpError(
          409,
          `Recycling batch has already been reviewed with status ${batch.status} and cannot be overwritten.`
        );
      }

      if (decision === RECYCLING_BATCH_STATUSES.VERIFIED) {
        if (batch.status !== RECYCLING_BATCH_STATUSES.COMPLETED) {
          throw createHttpError(
            409,
            `Only recycling batches in COMPLETED status can be verified. Current status: ${batch.status}.`
          );
        }

        let linkedRecordsResult = await client.query(
          `SELECT
             rbi.collection_record_id,
             rbi.allocated_weight_kg,
             cr.actual_weight_kg,
             cr.verification_status
           FROM recycling_batch_items rbi
           INNER JOIN collection_records cr ON cr.id = rbi.collection_record_id
           WHERE rbi.recycling_batch_id = $1
           FOR UPDATE OF cr`,
          [batchId]
        );

        // If this is an Admin-authorized replacement batch, inherit and lock the
        // original rejected batch's collection records without duplicating allocations.
        if (linkedRecordsResult.rows.length === 0) {
          const replacementLinkRes = await client.query(
            `SELECT replaces_batch_id, recovery_authorization_id
             FROM recycling_batches
             WHERE id = $1`,
            [batchId]
          );
          const replacesBatchId = replacementLinkRes.rows[0]?.replaces_batch_id || null;
          if (replacesBatchId) {
            const origCheck = await client.query(
              `SELECT id, status FROM recycling_batches WHERE id = $1 FOR UPDATE`,
              [replacesBatchId]
            );
            if (
              origCheck.rows.length === 0 ||
              origCheck.rows[0].status !== RECYCLING_BATCH_STATUSES.REJECTED
            ) {
              throw createHttpError(
                409,
                'Replacement batch cannot be verified because its original batch is not in REJECTED status.'
              );
            }
            const origEprCheck = await client.query(
              `SELECT id FROM epr_ledger WHERE recycling_batch_id = $1`,
              [replacesBatchId]
            );
            if (origEprCheck.rows.length > 0) {
              throw createHttpError(
                409,
                'Replacement batch cannot be verified because its original batch already has EPR ledger entries.'
              );
            }
            linkedRecordsResult = await client.query(
              `SELECT
                 rbi.collection_record_id,
                 rbi.allocated_weight_kg,
                 cr.actual_weight_kg,
                 cr.verification_status
               FROM recycling_batch_items rbi
               INNER JOIN collection_records cr ON cr.id = rbi.collection_record_id
               WHERE rbi.recycling_batch_id = $1
               FOR UPDATE OF cr`,
              [replacesBatchId]
            );
          }
        }

        if (linkedRecordsResult.rows.length === 0) {
          throw createHttpError(
            409,
            'Recycling batch cannot be verified because it has no linked collection records.'
          );
        }

        const unverifiedItems = linkedRecordsResult.rows.filter(
          (row) => row.verification_status !== COLLECTION_VERIFICATION_STATUSES.VERIFIED
        );
        if (unverifiedItems.length > 0) {
          throw createHttpError(
            409,
            'Recycling batch cannot be verified because one or more linked collection records are not VERIFIED.',
            {
              unverifiedCollectionRecordIds: unverifiedItems.map(
                (r) => r.collection_record_id
              ),
            }
          );
        }

        const totalVerifiedCollectedWeightKg =
          Math.round(
            linkedRecordsResult.rows.reduce(
              (sum, row) => sum + Number(row.actual_weight_kg),
              0
            ) * 1000
          ) / 1000;

        const inputWeightKg = Number(batch.total_input_weight_kg);
        const recoveredWeightKg = Number(batch.recovered_weight_kg);
        const residueWeightKg = Number(batch.residue_weight_kg);
        const totalOutputKg = Math.round((recoveredWeightKg + residueWeightKg) * 1000) / 1000;

        if (recoveredWeightKg <= 0) {
          throw createHttpError(
            400,
            'Recycling batch must have a positive recoveredWeightKg before verification.'
          );
        }

        if (inputWeightKg > totalVerifiedCollectedWeightKg) {
          throw createHttpError(
            400,
            `Batch input weight (${inputWeightKg} kg) exceeds verified collected weight (${totalVerifiedCollectedWeightKg} kg).`
          );
        }

        if (totalOutputKg > inputWeightKg || totalOutputKg > totalVerifiedCollectedWeightKg) {
          throw createHttpError(
            400,
            `Recovered + residue weight (${totalOutputKg} kg) exceeds verified input weight (${Math.min(inputWeightKg, totalVerifiedCollectedWeightKg)} kg).`
          );
        }
      }

      await client.query(
        `UPDATE recycling_batches
         SET status = $1,
             verified_by = $2,
             verified_at = NOW(),
             review_reason = $3
         WHERE id = $4`,
        [decision, adminId, normalizedReason, batchId]
      );

      const hydratedResult = await client.query(
        `${ADMIN_BATCH_SELECT} WHERE rb.id = $1`,
        [batchId]
      );
      const hydratedRow = hydratedResult.rows[0];
      const items = await fetchAdminBatchItems(
        client,
        hydratedRow?.replaces_batch_id || batchId
      );

      return formatAdminBatch(hydratedRow, items);
    });
  }

  // ---------------------------------------------------------------------------
  // 4. ADMIN USER ROLE & ACCOUNT STATUS MANAGEMENT
  // ---------------------------------------------------------------------------

  async function listAdminUsers({
    page = 1,
    limit = 10,
    role = null,
    isActive = null,
    search = null,
  }) {
    const conditions = [];
    const params = [];

    if (role) {
      params.push(role);
      conditions.push(`role = $${params.length}`);
    }
    if (isActive !== null) {
      params.push(isActive);
      conditions.push(`is_active = $${params.length}`);
    }
    if (search) {
      const pattern = `%${escapeLikePattern(search)}%`;
      params.push(pattern);
      const idx = params.length;
      conditions.push(
        `(full_name ILIKE $${idx} ESCAPE '\\' OR email ILIKE $${idx} ESCAPE '\\')`
      );
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const countResult = await query(
      `SELECT COUNT(*)::int AS total_items
       FROM users
       ${whereClause}`,
      params
    );

    const totalItems = countResult.rows[0]?.total_items ?? 0;
    const totalPages = totalItems === 0 ? 0 : Math.ceil(totalItems / limit);
    const offset = (page - 1) * limit;

    const listParams = [...params, limit, offset];
    const limitIdx = params.length + 1;
    const offsetIdx = params.length + 2;

    const listResult = await query(
      `SELECT id, full_name, email, role, phone, default_address, is_active, created_at, updated_at
       FROM users
       ${whereClause}
       ORDER BY created_at DESC, id DESC
       LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
      listParams
    );

    return {
      items: listResult.rows.map(formatAdminUser),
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

  async function changeUserRole({ adminId, targetUserId, newRole, reason }) {
    if (sameUuid(targetUserId, adminId)) {
      throw createHttpError(
        403,
        'Administrators cannot change or demote their own role.'
      );
    }

    return withTransaction(async (client) => {
      const userResult = await client.query(
        `SELECT id, full_name, email, role, phone, default_address, is_active, created_at, updated_at
         FROM users
         WHERE id = $1
         FOR UPDATE`,
        [targetUserId]
      );

      if (userResult.rows.length === 0) {
        throw createHttpError(404, 'User account not found.');
      }

      const targetUser = userResult.rows[0];

      if (targetUser.role === newRole) {
        throw createHttpError(409, `User already has the ${newRole} role.`);
      }

      // Guard against demoting the last active administrator
      if (
        targetUser.role === ROLES.ADMIN &&
        newRole !== ROLES.ADMIN &&
        targetUser.is_active
      ) {
        const activeAdminsResult = await client.query(
          `SELECT id
           FROM users
           WHERE role = $1 AND is_active = TRUE
           FOR UPDATE`,
          [ROLES.ADMIN]
        );

        if (activeAdminsResult.rows.length <= 1) {
          throw createHttpError(
            409,
            'Cannot demote the last active platform administrator.'
          );
        }
      }

      const updateResult = await client.query(
        `UPDATE users
         SET role = $1
         WHERE id = $2
         RETURNING id, full_name, email, role, phone, default_address, is_active, created_at, updated_at`,
        [newRole, targetUserId]
      );

      const auditResult = await client.query(
        `INSERT INTO role_audit_logs (
           target_user_id,
           previous_role,
           new_role,
           changed_by,
           change_source,
           reason
         )
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, previous_role, new_role, changed_by, change_source, reason, created_at`,
        [
          targetUserId,
          targetUser.role,
          newRole,
          adminId,
          ROLE_CHANGE_SOURCES.ADMIN_API,
          reason,
        ]
      );

      const audit = auditResult.rows[0];

      return {
        user: formatAdminUser(updateResult.rows[0]),
        auditLog: {
          id: audit.id,
          previousRole: audit.previous_role,
          newRole: audit.new_role,
          changedBy: audit.changed_by,
          changeSource: audit.change_source,
          reason: audit.reason,
          createdAt: audit.created_at,
        },
      };
    });
  }

  async function changeUserStatus({ adminId, targetUserId, isActive, reason }) {
    if (sameUuid(targetUserId, adminId)) {
      throw createHttpError(
        403,
        'Administrators cannot activate or deactivate their own account.'
      );
    }

    return withTransaction(async (client) => {
      const userResult = await client.query(
        `SELECT id, full_name, email, role, phone, default_address, is_active, created_at, updated_at
         FROM users
         WHERE id = $1
         FOR UPDATE`,
        [targetUserId]
      );

      if (userResult.rows.length === 0) {
        throw createHttpError(404, 'User account not found.');
      }

      const targetUser = userResult.rows[0];

      if (Boolean(targetUser.is_active) === isActive) {
        throw createHttpError(
          409,
          `User account is already ${isActive ? 'active' : 'inactive'}.`
        );
      }

      // Guard against deactivating the last active administrator
      if (targetUser.role === ROLES.ADMIN && !isActive && targetUser.is_active) {
        const activeAdminsResult = await client.query(
          `SELECT id
           FROM users
           WHERE role = $1 AND is_active = TRUE
           FOR UPDATE`,
          [ROLES.ADMIN]
        );

        if (activeAdminsResult.rows.length <= 1) {
          throw createHttpError(
            409,
            'Cannot deactivate the last active platform administrator.'
          );
        }
      }

      const updateResult = await client.query(
        `UPDATE users
         SET is_active = $1
         WHERE id = $2
         RETURNING id, full_name, email, role, phone, default_address, is_active, created_at, updated_at`,
        [isActive, targetUserId]
      );

      const auditResult = await client.query(
        `INSERT INTO user_status_audit_logs (
           target_user_id,
           previous_is_active,
           new_is_active,
           changed_by,
           reason
         )
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, previous_is_active, new_is_active, changed_by, reason, created_at`,
        [targetUserId, Boolean(targetUser.is_active), isActive, adminId, reason]
      );

      const audit = auditResult.rows[0];

      return {
        user: formatAdminUser(updateResult.rows[0]),
        auditLog: {
          id: audit.id,
          previousIsActive: Boolean(audit.previous_is_active),
          newIsActive: Boolean(audit.new_is_active),
          changedBy: audit.changed_by,
          reason: audit.reason,
          createdAt: audit.created_at,
        },
      };
    });
  }

  // ---------------------------------------------------------------------------
  // 5. ADMIN DASHBOARD STATISTICS (Database-derived aggregates, zero hardcoding)
  // ---------------------------------------------------------------------------

  async function getAdminDashboardStats() {
    const [usersRes, pickupsRes, collectionsRes, batchesRes, eprRes] = await Promise.all([
      query(
        `SELECT
           COUNT(*)::int AS total,
           COUNT(*) FILTER (WHERE role = 'CITIZEN')::int AS citizens,
           COUNT(*) FILTER (WHERE role = 'COLLECTION_PARTNER')::int AS collection_partners,
           COUNT(*) FILTER (WHERE role = 'RECYCLER')::int AS recyclers,
           COUNT(*) FILTER (WHERE role = 'ADMIN')::int AS admins,
           COUNT(*) FILTER (WHERE is_active = TRUE)::int AS active,
           COUNT(*) FILTER (WHERE is_active = FALSE)::int AS inactive
         FROM users`
      ),
      query(
        `SELECT
           COUNT(*)::int AS total,
           COUNT(*) FILTER (WHERE status = 'PENDING')::int AS pending,
           COUNT(*) FILTER (WHERE status = 'ASSIGNED')::int AS assigned,
           COUNT(*) FILTER (WHERE status = 'COLLECTED')::int AS collected,
           COUNT(*) FILTER (WHERE status = 'RECYCLED')::int AS recycled,
           COUNT(*) FILTER (WHERE status = 'CANCELLED')::int AS cancelled
         FROM pickup_requests`
      ),
      query(
        `SELECT
           COUNT(*)::int AS total,
           COUNT(*) FILTER (WHERE verification_status = 'PENDING')::int AS pending_verification,
           COUNT(*) FILTER (WHERE verification_status = 'VERIFIED')::int AS verified,
           COUNT(*) FILTER (WHERE verification_status = 'REJECTED')::int AS rejected
         FROM collection_records`
      ),
      query(
        `SELECT
           COUNT(*)::int AS total_batches,
           COUNT(*) FILTER (WHERE status = 'RECEIVED')::int AS received,
           COUNT(*) FILTER (WHERE status = 'IN_PROGRESS')::int AS in_progress,
           COUNT(*) FILTER (WHERE status = 'COMPLETED')::int AS completed,
           COUNT(*) FILTER (WHERE status = 'VERIFIED')::int AS verified,
           COUNT(*) FILTER (WHERE status = 'REJECTED')::int AS rejected
         FROM recycling_batches`
      ),
      query(
        `SELECT
           COALESCE(SUM(credit_amount) FILTER (WHERE entry_type = 'CREDIT_ISSUED'), 0) AS total_credits_issued,
           COALESCE(SUM(credit_amount) FILTER (WHERE entry_type = 'ADJUSTMENT'), 0) AS total_adjustments,
           COALESCE(SUM(credit_amount) FILTER (WHERE entry_type = 'REVERSAL'), 0) AS total_reversals,
           COUNT(*) FILTER (WHERE entry_type = 'CREDIT_ISSUED')::int AS credit_issued_count,
           COUNT(*) FILTER (WHERE entry_type = 'ADJUSTMENT')::int AS adjustment_count,
           COUNT(*) FILTER (WHERE entry_type = 'REVERSAL')::int AS reversal_count
         FROM epr_ledger`
      ),
    ]);

    return formatDashboardStats({
      usersRow: usersRes.rows[0],
      pickupsRow: pickupsRes.rows[0],
      collectionsRow: collectionsRes.rows[0],
      batchesRow: batchesRes.rows[0],
      eprRow: eprRes.rows[0],
    });
  }

  return {
    listAdminPickups,
    assignPickupToPartner,
    listAdminCollections,
    getAdminCollectionById,
    reviewCollectionRecord,
    listAdminRecyclingBatches,
    getAdminRecyclingBatchById,
    reviewRecyclingBatch,
    listAdminUsers,
    changeUserRole,
    changeUserStatus,
    getAdminDashboardStats,
  };
}
