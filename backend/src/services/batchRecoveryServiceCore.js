import crypto from 'crypto';
import {
  ROLES,
  PICKUP_STATUSES,
  COLLECTION_VERIFICATION_STATUSES,
  DELIVERY_STATUSES,
  RECYCLING_BATCH_STATUSES,
  BATCH_RECOVERY_STATUSES,
} from '../utils/constants.js';

function createHttpError(statusCode, message, details = null) {
  const err = new Error(message);
  err.statusCode = statusCode;
  if (details) {
    err.details = details;
  }
  return err;
}

function sameUuid(a, b) {
  return (
    typeof a === 'string' &&
    typeof b === 'string' &&
    a.trim().toLowerCase() === b.trim().toLowerCase()
  );
}

export function generateReplacementBatchCode(referenceDate = new Date()) {
  const year = referenceDate.getUTCFullYear();
  const suffix = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `RPL-${year}-${suffix}`;
}

export function formatRecoveryAuthorization(row, items = null) {
  const formatted = {
    id: row.id,
    status: row.status,
    recoveryReason: row.recovery_reason,
    authorizedAt: row.authorized_at,
    usedAt: row.used_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    authorizedBy: {
      id: row.authorized_by,
      fullName: row.authorized_by_name ?? null,
      email: row.authorized_by_email ?? null,
    },
    recycler: {
      id: row.recycler_id,
      fullName: row.recycler_name ?? null,
      email: row.recycler_email ?? null,
    },
    originalBatch: {
      id: row.original_batch_id,
      batchCode: row.original_batch_code,
      status: row.original_batch_status,
      totalInputWeightKg: Number(row.original_total_input_weight_kg),
      recoveredWeightKg: Number(row.original_recovered_weight_kg),
      residueWeightKg: Number(row.original_residue_weight_kg),
      processingMethod: row.original_processing_method ?? null,
      notes: row.original_notes ?? null,
      reviewReason: row.original_review_reason ?? null,
      verifiedAt: row.original_verified_at ?? null,
      verifiedBy: row.original_verified_by
        ? {
            id: row.original_verified_by,
            fullName: row.original_verified_by_name ?? null,
            email: row.original_verified_by_email ?? null,
          }
        : null,
      receivedDate: row.original_received_date ?? null,
      processedDate: row.original_processed_date ?? null,
    },
    replacementBatch: row.replacement_batch_id
      ? {
          id: row.replacement_batch_id,
          batchCode: row.replacement_batch_code ?? null,
          status: row.replacement_batch_status ?? null,
          totalInputWeightKg:
            row.replacement_total_input_weight_kg !== undefined &&
            row.replacement_total_input_weight_kg !== null
              ? Number(row.replacement_total_input_weight_kg)
              : null,
          recoveredWeightKg:
            row.replacement_recovered_weight_kg !== undefined &&
            row.replacement_recovered_weight_kg !== null
              ? Number(row.replacement_recovered_weight_kg)
              : null,
          residueWeightKg:
            row.replacement_residue_weight_kg !== undefined &&
            row.replacement_residue_weight_kg !== null
              ? Number(row.replacement_residue_weight_kg)
              : null,
          hasEprCreditIssued:
            row.replacement_has_epr_credit_issued !== undefined
              ? Boolean(row.replacement_has_epr_credit_issued)
              : undefined,
          createdAt: row.replacement_created_at ?? null,
        }
      : null,
  };

  if (items !== null) {
    formatted.linkedItems = items;
  }

  return formatted;
}

function formatLinkedItem(row) {
  return {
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
      pickupStatus: row.pickup_status ?? null,
      category: {
        id: row.category_id,
        code: row.category_code,
        name: row.category_name,
      },
    },
  };
}

const RECOVERY_AUTHORIZATION_SELECT = `
  SELECT
    rbra.id,
    rbra.original_batch_id,
    rbra.recycler_id,
    rbra.authorized_by,
    rbra.recovery_reason,
    rbra.authorized_at,
    rbra.status,
    rbra.replacement_batch_id,
    rbra.used_at,
    rbra.created_at,
    rbra.updated_at,
    admin_u.full_name AS authorized_by_name,
    admin_u.email AS authorized_by_email,
    rec_u.full_name AS recycler_name,
    rec_u.email AS recycler_email,
    ob.batch_code AS original_batch_code,
    ob.status AS original_batch_status,
    ob.total_input_weight_kg AS original_total_input_weight_kg,
    ob.recovered_weight_kg AS original_recovered_weight_kg,
    ob.residue_weight_kg AS original_residue_weight_kg,
    ob.processing_method AS original_processing_method,
    ob.notes AS original_notes,
    ob.review_reason AS original_review_reason,
    ob.verified_by AS original_verified_by,
    ob_ver.full_name AS original_verified_by_name,
    ob_ver.email AS original_verified_by_email,
    ob.verified_at AS original_verified_at,
    ob.received_date AS original_received_date,
    ob.processed_date AS original_processed_date,
    rb.batch_code AS replacement_batch_code,
    rb.status AS replacement_batch_status,
    rb.total_input_weight_kg AS replacement_total_input_weight_kg,
    rb.recovered_weight_kg AS replacement_recovered_weight_kg,
    rb.residue_weight_kg AS replacement_residue_weight_kg,
    rb.created_at AS replacement_created_at,
    CASE
      WHEN rb.id IS NULL THEN FALSE
      ELSE EXISTS (
        SELECT 1
        FROM epr_ledger el
        WHERE el.recycling_batch_id = rb.id
          AND el.entry_type = 'CREDIT_ISSUED'
      )
    END AS replacement_has_epr_credit_issued
  FROM recycling_batch_recovery_authorizations rbra
  INNER JOIN users admin_u ON admin_u.id = rbra.authorized_by
  INNER JOIN users rec_u ON rec_u.id = rbra.recycler_id
  INNER JOIN recycling_batches ob ON ob.id = rbra.original_batch_id
  LEFT JOIN users ob_ver ON ob_ver.id = ob.verified_by
  LEFT JOIN recycling_batches rb ON rb.id = rbra.replacement_batch_id
`;

const REPLACEMENT_BATCH_SELECT = `
  SELECT
    rb.id,
    rb.batch_code,
    rb.recycler_id,
    recycler.full_name AS recycler_name,
    rb.received_date,
    rb.processed_date,
    rb.total_input_weight_kg,
    rb.recovered_weight_kg,
    rb.residue_weight_kg,
    rb.processing_method,
    rb.status,
    rb.verified_by,
    verifier.full_name AS verified_by_name,
    rb.verified_at,
    rb.review_reason,
    rb.notes,
    rb.replaces_batch_id,
    orig.batch_code AS replaces_batch_code,
    rb.recovery_authorization_id,
    rb.created_at,
    rb.updated_at,
    (
      SELECT COUNT(*)::int
      FROM recycling_batch_items rbi
      WHERE rbi.recycling_batch_id = COALESCE(rb.replaces_batch_id, rb.id)
    ) AS item_count,
    EXISTS (
      SELECT 1 FROM epr_ledger el
      WHERE el.recycling_batch_id = rb.id AND el.entry_type = 'CREDIT_ISSUED'
    ) AS has_epr_credit_issued
  FROM recycling_batches rb
  INNER JOIN users recycler ON recycler.id = rb.recycler_id
  LEFT JOIN users verifier ON verifier.id = rb.verified_by
  LEFT JOIN recycling_batches orig ON orig.id = rb.replaces_batch_id
`;

function formatCreatedReplacementBatch(row, items) {
  return {
    id: row.id,
    batchCode: row.batch_code,
    recycler: {
      id: row.recycler_id,
      fullName: row.recycler_name ?? null,
    },
    receivedDate: row.received_date,
    processedDate: row.processed_date ?? null,
    totalInputWeightKg: Number(row.total_input_weight_kg),
    recoveredWeightKg: Number(row.recovered_weight_kg),
    residueWeightKg: Number(row.residue_weight_kg),
    processingMethod: row.processing_method ?? null,
    status: row.status,
    verifiedBy: row.verified_by ?? null,
    verifiedByName: row.verified_by_name ?? null,
    verifiedAt: row.verified_at ?? null,
    reviewReason: row.review_reason ?? null,
    notes: row.notes ?? null,
    replacesBatchId: row.replaces_batch_id ?? null,
    replacesBatchCode: row.replaces_batch_code ?? null,
    recoveryAuthorizationId: row.recovery_authorization_id ?? null,
    itemCount: row.item_count !== undefined ? Number(row.item_count) : items.length,
    hasEprCreditIssued: Boolean(row.has_epr_credit_issued),
    items,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function createBatchRecoveryService({
  query,
  withTransaction,
  ensureSchema = async () => {},
}) {
  async function fetchLinkedItemsForBatch(dbClient, batchId, { lockRecords = false } = {}) {
    const exec = dbClient ? dbClient.query.bind(dbClient) : query;
    const lockClause = lockRecords ? 'FOR UPDATE OF cr' : '';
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
         pr.status AS pickup_status,
         ec.id AS category_id,
         ec.code AS category_code,
         ec.name AS category_name,
         dr.id AS delivery_record_id,
         dr.delivery_status,
         dr.recycler_id AS delivery_recycler_id
       FROM recycling_batch_items rbi
       INNER JOIN collection_records cr ON cr.id = rbi.collection_record_id
       INNER JOIN pickup_requests pr ON pr.id = cr.pickup_request_id
       INNER JOIN ewaste_categories ec ON ec.id = pr.category_id
       LEFT JOIN delivery_records dr ON dr.collection_record_id = cr.id
       WHERE rbi.recycling_batch_id = $1
       ORDER BY rbi.created_at ASC, rbi.id ASC
       ${lockClause}`,
      [batchId]
    );
    return result.rows;
  }

  async function evaluateBatchRecoveryEligibilityInternal({
    batchId,
    client = null,
    lockForUpdate = false,
  }) {
    const exec = client ? client.query.bind(client) : query;
    const lockBatchClause = lockForUpdate ? 'FOR UPDATE OF rb' : '';

    const batchResult = await exec(
      `SELECT
         rb.id,
         rb.batch_code,
         rb.recycler_id,
         rb.received_date,
         rb.processed_date,
         rb.total_input_weight_kg,
         rb.recovered_weight_kg,
         rb.residue_weight_kg,
         rb.processing_method,
         rb.status,
         rb.verified_by,
         rb.verified_at,
         rb.review_reason,
         rb.notes,
         rb.replaces_batch_id,
         rb.recovery_authorization_id,
         rec.full_name AS recycler_name,
         rec.email AS recycler_email,
         rec.role AS recycler_role,
         rec.is_active AS recycler_is_active,
         ver.full_name AS verified_by_name,
         ver.email AS verified_by_email
       FROM recycling_batches rb
       INNER JOIN users rec ON rec.id = rb.recycler_id
       LEFT JOIN users ver ON ver.id = rb.verified_by
       WHERE rb.id = $1
       ${lockBatchClause}`,
      [batchId]
    );

    if (batchResult.rows.length === 0) {
      throw createHttpError(404, 'Recycling batch not found.');
    }

    const batch = batchResult.rows[0];
    const reasons = [];

    // 1. Original batch must be REJECTED
    const isRejected = batch.status === RECYCLING_BATCH_STATUSES.REJECTED;
    if (!isRejected) {
      reasons.push({
        code: 'BATCH_NOT_REJECTED',
        message: `Only REJECTED recycling batches can be authorized for recovery. Current status is ${batch.status}.`,
      });
    }

    // 2. Prevent chaining recovery on a batch that is already a replacement batch
    const isOriginalBatch = !batch.replaces_batch_id;
    if (!isOriginalBatch) {
      reasons.push({
        code: 'ALREADY_REPLACEMENT_BATCH',
        message:
          'This batch is already a recovery replacement batch and cannot be recovered again without a separate reconciliation workflow.',
      });
    }

    // 3. Original batch must have zero EPR ledger entries
    const eprBatchResult = await exec(
      `SELECT id, transaction_reference, entry_type
       FROM epr_ledger
       WHERE recycling_batch_id = $1`,
      [batchId]
    );
    const hasNoEprIssuance = eprBatchResult.rows.length === 0;
    if (!hasNoEprIssuance) {
      reasons.push({
        code: 'EPR_ALREADY_ISSUED',
        message:
          'This batch already has EPR ledger entries recorded and cannot be recovered.',
      });
    }

    // 4. Original batch must not have an active or used recovery authorization or existing replacement batch
    const existingAuthResult = await exec(
      `SELECT id, status, replacement_batch_id, authorized_at, used_at, recovery_reason
       FROM recycling_batch_recovery_authorizations
       WHERE original_batch_id = $1
         AND status IN ('AUTHORIZED', 'USED')
       ORDER BY created_at DESC
       ${lockForUpdate ? 'FOR UPDATE' : ''}`,
      [batchId]
    );
    const existingAuthorization = existingAuthResult.rows[0] || null;

    const existingReplacementResult = await exec(
      `SELECT id, batch_code, status, created_at
       FROM recycling_batches
       WHERE replaces_batch_id = $1
       ${lockForUpdate ? 'FOR UPDATE' : ''}`,
      [batchId]
    );
    const existingReplacement = existingReplacementResult.rows[0] || null;

    const notAlreadyRecoveredOrAuthorized = !existingAuthorization && !existingReplacement;
    if (existingReplacement || existingAuthorization?.status === BATCH_RECOVERY_STATUSES.USED) {
      reasons.push({
        code: 'ALREADY_RECOVERED',
        message: existingReplacement
          ? `This rejected batch has already been recovered by replacement batch ${existingReplacement.batch_code} (${existingReplacement.status}).`
          : 'This rejected batch has already been recovered under a used recovery authorization.',
      });
    } else if (existingAuthorization?.status === BATCH_RECOVERY_STATUSES.AUTHORIZED) {
      reasons.push({
        code: 'ALREADY_AUTHORIZED',
        message:
          'An active reprocessing recovery authorization already exists for this batch.',
      });
    }

    // 5. Original batch must have valid linked VERIFIED collection records
    const linkedRows = await fetchLinkedItemsForBatch(client, batchId, {
      lockRecords: lockForUpdate,
    });
    const hasLinkedRecords = linkedRows.length > 0;
    if (!hasLinkedRecords) {
      reasons.push({
        code: 'NO_LINKED_RECORDS',
        message:
          'This batch has no linked collection records in the database and cannot be recovered.',
      });
    }

    const unverifiedCollectionRows = linkedRows.filter(
      (r) => r.verification_status !== COLLECTION_VERIFICATION_STATUSES.VERIFIED
    );
    const unverifiedDeliveryRows = linkedRows.filter(
      (r) => r.delivery_record_id && r.delivery_status !== DELIVERY_STATUSES.VERIFIED
    );
    const allLinkedRecordsVerified =
      hasLinkedRecords &&
      unverifiedCollectionRows.length === 0 &&
      unverifiedDeliveryRows.length === 0;
    if (unverifiedCollectionRows.length > 0) {
      reasons.push({
        code: 'UNVERIFIED_LINKED_RECORDS',
        message:
          'One or more linked collection records are not in VERIFIED status.',
      });
    }
    if (unverifiedDeliveryRows.length > 0) {
      reasons.push({
        code: 'UNVERIFIED_LINKED_DELIVERIES',
        message:
          'One or more linked delivery records are not in VERIFIED status.',
      });
    }

    // 6. Linked collection records must not be allocated to another batch or credited in EPR ledger
    const collectionRecordIds = linkedRows.map((r) => r.collection_record_id);
    let noConflictingAllocations = true;
    let noMaterialEprCredits = true;

    if (collectionRecordIds.length > 0) {
      const otherBatchAllocResult = await exec(
        `SELECT rbi.collection_record_id, rbi.recycling_batch_id, rb.batch_code, rb.status
         FROM recycling_batch_items rbi
         INNER JOIN recycling_batches rb ON rb.id = rbi.recycling_batch_id
         WHERE rbi.collection_record_id = ANY($1::uuid[])
           AND rbi.recycling_batch_id <> $2`,
        [collectionRecordIds, batchId]
      );
      if (otherBatchAllocResult.rows.length > 0) {
        noConflictingAllocations = false;
        reasons.push({
          code: 'COLLECTION_RECORDS_ALLOCATED_ELSEWHERE',
          message:
            'One or more linked collection records are already allocated to another recycling batch.',
        });
      }

      const materialEprResult = await exec(
        `SELECT id, transaction_reference, recycling_batch_id
         FROM epr_ledger
         WHERE collection_record_id = ANY($1::uuid[])`,
        [collectionRecordIds]
      );
      if (materialEprResult.rows.length > 0) {
        noMaterialEprCredits = false;
        reasons.push({
          code: 'MATERIAL_ALREADY_CREDITED',
          message:
            'Material from one or more linked collection records has already been credited in the EPR ledger.',
        });
      }
    }

    // 7. Material must not already be physically processed or marked RECYCLED
    const recycledPickupRows = linkedRows.filter(
      (r) => r.pickup_status === PICKUP_STATUSES.RECYCLED
    );
    const notAlreadyPhysicallyProcessed =
      batch.processed_date === null && recycledPickupRows.length === 0;
    if (!notAlreadyPhysicallyProcessed) {
      reasons.push({
        code: 'ALREADY_PHYSICALLY_PROCESSED',
        message:
          'This batch has already been marked physically processed (processed timestamp recorded or linked pickup marked RECYCLED). Standard reprocessing recovery is blocked; use a separate explicit reconciliation workflow instead of treating the material as unprocessed.',
      });
    }

    // 8. Assigned recycler account must be active and still hold the RECYCLER role
    const recyclerAccountActive =
      Boolean(batch.recycler_is_active) && batch.recycler_role === ROLES.RECYCLER;
    if (!recyclerAccountActive) {
      reasons.push({
        code: 'RECYCLER_INACTIVE',
        message:
          'The assigned recycler account is inactive or no longer holds the RECYCLER role.',
      });
    }

    const totalVerifiedCollectedWeightKg =
      Math.round(
        linkedRows.reduce((sum, r) => sum + Number(r.actual_weight_kg), 0) * 1000
      ) / 1000;

    return {
      eligible: reasons.length === 0,
      originalBatch: {
        id: batch.id,
        batchCode: batch.batch_code,
        status: batch.status,
        totalInputWeightKg: Number(batch.total_input_weight_kg),
        recoveredWeightKg: Number(batch.recovered_weight_kg),
        residueWeightKg: Number(batch.residue_weight_kg),
        processingMethod: batch.processing_method ?? null,
        notes: batch.notes ?? null,
        receivedDate: batch.received_date,
        processedDate: batch.processed_date ?? null,
        reviewReason: batch.review_reason ?? null,
        verifiedAt: batch.verified_at ?? null,
        verifiedBy: batch.verified_by
          ? {
              id: batch.verified_by,
              fullName: batch.verified_by_name ?? null,
              email: batch.verified_by_email ?? null,
            }
          : null,
        recycler: {
          id: batch.recycler_id,
          fullName: batch.recycler_name,
          email: batch.recycler_email,
          isActive: Boolean(batch.recycler_is_active),
        },
      },
      checks: {
        isRejected,
        isOriginalBatch,
        hasNoEprIssuance,
        notAlreadyRecoveredOrAuthorized,
        hasLinkedRecords,
        allLinkedRecordsVerified,
        noConflictingAllocations,
        noMaterialEprCredits,
        notAlreadyPhysicallyProcessed,
        recyclerAccountActive,
      },
      reasons,
      existingAuthorization: existingAuthorization
        ? {
            id: existingAuthorization.id,
            status: existingAuthorization.status,
            replacementBatchId: existingAuthorization.replacement_batch_id ?? null,
            authorizedAt: existingAuthorization.authorized_at,
            usedAt: existingAuthorization.used_at ?? null,
            recoveryReason: existingAuthorization.recovery_reason,
          }
        : null,
      replacementBatch: existingReplacement
        ? {
            id: existingReplacement.id,
            batchCode: existingReplacement.batch_code,
            status: existingReplacement.status,
            createdAt: existingReplacement.created_at,
          }
        : null,
      linkedItems: linkedRows.map(formatLinkedItem),
      totalVerifiedCollectedWeightKg,
    };
  }

  async function fetchHydratedAuthorizationById(dbClient, authorizationId, { includeItems = false } = {}) {
    const exec = dbClient ? dbClient.query.bind(dbClient) : query;
    const result = await exec(
      `${RECOVERY_AUTHORIZATION_SELECT} WHERE rbra.id = $1`,
      [authorizationId]
    );
    if (result.rows.length === 0) {
      return null;
    }
    const row = result.rows[0];
    let items = null;
    if (includeItems) {
      const linkedRows = await fetchLinkedItemsForBatch(dbClient, row.original_batch_id);
      items = linkedRows.map(formatLinkedItem);
    }
    return formatRecoveryAuthorization(row, items);
  }

  async function getBatchRecoveryEligibility({ batchId }) {
    await ensureSchema();
    return evaluateBatchRecoveryEligibilityInternal({
      batchId,
      client: null,
      lockForUpdate: false,
    });
  }

  async function authorizeBatchReprocessing({ adminId, batchId, reason }) {
    await ensureSchema();

    if (typeof adminId !== 'string' || adminId.trim() === '') {
      throw createHttpError(
        403,
        'An authenticated administrator account is required to authorize batch recovery.'
      );
    }

    const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
    if (trimmedReason.length < 5) {
      throw createHttpError(
        400,
        'A mandatory recovery reason of at least 5 characters is required.'
      );
    }

    return withTransaction(async (client) => {
      const eligibility = await evaluateBatchRecoveryEligibilityInternal({
        batchId,
        client,
        lockForUpdate: true,
      });

      if (sameUuid(eligibility.originalBatch.recycler.id, adminId)) {
        throw createHttpError(
          403,
          'An administrator cannot authorize recovery for their own recycling batch.'
        );
      }

      if (!eligibility.eligible) {
        const primaryMessage =
          eligibility.reasons[0]?.message ||
          'This recycling batch is not eligible for reprocessing recovery.';
        throw createHttpError(409, primaryMessage, {
          reasons: eligibility.reasons,
          checks: eligibility.checks,
        });
      }

      let insertedId = null;
      try {
        const insertResult = await client.query(
          `INSERT INTO recycling_batch_recovery_authorizations (
             original_batch_id,
             recycler_id,
             authorized_by,
             recovery_reason,
             authorized_at,
             status,
             replacement_batch_id,
             used_at
           )
           VALUES ($1, $2, $3, $4, NOW(), $5, NULL, NULL)
           RETURNING id`,
          [
            eligibility.originalBatch.id,
            eligibility.originalBatch.recycler.id,
            adminId,
            trimmedReason,
            BATCH_RECOVERY_STATUSES.AUTHORIZED,
          ]
        );
        insertedId = insertResult.rows[0].id;
      } catch (error) {
        if (error.code === '23505') {
          throw createHttpError(
            409,
            'This rejected batch already has an active or used recovery authorization.'
          );
        }
        throw error;
      }

      return fetchHydratedAuthorizationById(client, insertedId, { includeItems: true });
    });
  }

  async function listRecoveryAuthorizations({
    requester,
    page = 1,
    limit = 20,
    status = null,
    originalBatchId = null,
    recyclerId = null,
  }) {
    await ensureSchema();

    if (
      !requester ||
      (requester.role !== ROLES.ADMIN && requester.role !== ROLES.RECYCLER)
    ) {
      throw createHttpError(403, 'Insufficient permissions to view recovery authorizations.');
    }

    const conditions = [];
    const params = [];

    if (requester.role === ROLES.RECYCLER) {
      params.push(requester.id);
      conditions.push(`rbra.recycler_id = $${params.length}`);
    } else if (recyclerId) {
      params.push(recyclerId);
      conditions.push(`rbra.recycler_id = $${params.length}`);
    }

    if (status) {
      params.push(status);
      conditions.push(`rbra.status = $${params.length}`);
    }

    if (originalBatchId) {
      params.push(originalBatchId);
      conditions.push(`rbra.original_batch_id = $${params.length}`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const offset = (page - 1) * limit;

    const countResult = await query(
      `SELECT COUNT(*)::int AS total_items
       FROM recycling_batch_recovery_authorizations rbra
       ${whereClause}`,
      params
    );
    const totalItems = countResult.rows[0]?.total_items ?? 0;
    const totalPages = totalItems === 0 ? 0 : Math.ceil(totalItems / limit);

    const listParams = [...params, limit, offset];
    const limitIdx = params.length + 1;
    const offsetIdx = params.length + 2;

    const listResult = await query(
      `${RECOVERY_AUTHORIZATION_SELECT}
       ${whereClause}
       ORDER BY rbra.authorized_at DESC, rbra.id DESC
       LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
      listParams
    );

    return {
      items: listResult.rows.map((row) => formatRecoveryAuthorization(row)),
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

  async function getRecoveryAuthorizationById({ requester, authorizationId }) {
    await ensureSchema();

    if (
      !requester ||
      (requester.role !== ROLES.ADMIN && requester.role !== ROLES.RECYCLER)
    ) {
      throw createHttpError(403, 'Insufficient permissions to view recovery authorization.');
    }

    const auth = await fetchHydratedAuthorizationById(null, authorizationId, {
      includeItems: true,
    });
    if (!auth) {
      throw createHttpError(404, 'Recovery authorization not found.');
    }

    if (
      requester.role !== ROLES.ADMIN &&
      !sameUuid(auth.recycler.id, requester.id)
    ) {
      throw createHttpError(
        403,
        'You are not authorized to access another recycler\'s recovery authorization.'
      );
    }

    return auth;
  }

  async function createReplacementBatchFromAuthorization({
    recyclerId,
    authorizationId,
    batchCode = null,
    recoveredWeightKg = 0,
    residueWeightKg = 0,
    processingMethod = null,
    notes = null,
  }) {
    await ensureSchema();

    if (typeof recyclerId !== 'string' || recyclerId.trim() === '') {
      throw createHttpError(403, 'An authenticated recycler account is required.');
    }

    return withTransaction(async (client) => {
      // 1. Lock the recovery authorization row first to serialize concurrent requests
      const authResult = await client.query(
        `SELECT
           id,
           original_batch_id,
           recycler_id,
           authorized_by,
           recovery_reason,
           status,
           replacement_batch_id,
           used_at
         FROM recycling_batch_recovery_authorizations
         WHERE id = $1
         FOR UPDATE`,
        [authorizationId]
      );

      if (authResult.rows.length === 0) {
        throw createHttpError(404, 'Recovery authorization not found.');
      }

      const auth = authResult.rows[0];

      if (!sameUuid(auth.recycler_id, recyclerId)) {
        throw createHttpError(
          403,
          'You are not authorized to use another recycler\'s recovery authorization.'
        );
      }

      if (
        auth.status !== BATCH_RECOVERY_STATUSES.AUTHORIZED ||
        auth.replacement_batch_id !== null
      ) {
        throw createHttpError(
          409,
          `This recovery authorization cannot be used because its status is ${auth.status}.`
        );
      }

      // 2. Lock the original rejected batch and re-verify every invariant inside the transaction
      const origBatchResult = await client.query(
        `SELECT
           id,
           batch_code,
           recycler_id,
           total_input_weight_kg,
           recovered_weight_kg,
           residue_weight_kg,
           processing_method,
           status,
           processed_date,
           replaces_batch_id
         FROM recycling_batches
         WHERE id = $1
         FOR UPDATE`,
        [auth.original_batch_id]
      );

      if (origBatchResult.rows.length === 0) {
        throw createHttpError(404, 'Original rejected recycling batch not found.');
      }

      const originalBatch = origBatchResult.rows[0];

      if (!sameUuid(originalBatch.recycler_id, recyclerId)) {
        throw createHttpError(
          403,
          'Only the recycler assigned to the original rejected batch can create its replacement.'
        );
      }

      if (originalBatch.status !== RECYCLING_BATCH_STATUSES.REJECTED) {
        throw createHttpError(
          409,
          `Original batch ${originalBatch.batch_code} is no longer in REJECTED status.`
        );
      }

      if (originalBatch.processed_date !== null) {
        throw createHttpError(
          409,
          'Original batch was already marked physically processed and requires a separate reconciliation workflow.'
        );
      }

      // Ensure no EPR ledger entry exists for original batch
      const origEprCheck = await client.query(
        `SELECT id FROM epr_ledger WHERE recycling_batch_id = $1`,
        [originalBatch.id]
      );
      if (origEprCheck.rows.length > 0) {
        throw createHttpError(
          409,
          'Cannot create replacement batch because the original batch already has EPR ledger entries.'
        );
      }

      // Ensure no replacement batch already exists for this original batch or authorization
      const duplicateReplacementCheck = await client.query(
        `SELECT id, batch_code
         FROM recycling_batches
         WHERE replaces_batch_id = $1 OR recovery_authorization_id = $2
         FOR UPDATE`,
        [originalBatch.id, auth.id]
      );
      if (duplicateReplacementCheck.rows.length > 0) {
        throw createHttpError(
          409,
          `A replacement batch (${duplicateReplacementCheck.rows[0].batch_code}) has already been created for this recovery authorization.`
        );
      }

      // 3. Lock linked collection records via original batch without duplicating recycling_batch_items
      const linkedRows = await fetchLinkedItemsForBatch(client, originalBatch.id, {
        lockRecords: true,
      });

      if (linkedRows.length === 0) {
        throw createHttpError(
          409,
          'Original batch has no linked verified collection records.'
        );
      }

      const unverifiedRecords = linkedRows.filter(
        (r) => r.verification_status !== COLLECTION_VERIFICATION_STATUSES.VERIFIED
      );
      if (unverifiedRecords.length > 0) {
        throw createHttpError(
          409,
          'Cannot create replacement batch because one or more linked collection records are no longer VERIFIED.'
        );
      }

      const unverifiedDeliveries = linkedRows.filter(
        (r) => r.delivery_record_id && r.delivery_status !== DELIVERY_STATUSES.VERIFIED
      );
      if (unverifiedDeliveries.length > 0) {
        throw createHttpError(
          409,
          'Cannot create replacement batch because one or more linked deliveries are not VERIFIED.'
        );
      }

      const recycledPickups = linkedRows.filter(
        (r) => r.pickup_status === PICKUP_STATUSES.RECYCLED
      );
      if (recycledPickups.length > 0) {
        throw createHttpError(
          409,
          'Cannot create replacement batch because linked pickup material is already marked RECYCLED.'
        );
      }

      const collectionRecordIds = linkedRows.map((r) => r.collection_record_id);
      const otherBatchCheck = await client.query(
        `SELECT collection_record_id, recycling_batch_id
         FROM recycling_batch_items
         WHERE collection_record_id = ANY($1::uuid[])
           AND recycling_batch_id <> $2`,
        [collectionRecordIds, originalBatch.id]
      );
      if (otherBatchCheck.rows.length > 0) {
        throw createHttpError(
          409,
          'Cannot create replacement batch because one or more linked collection records are allocated to another batch.'
        );
      }

      const materialEprCheck = await client.query(
        `SELECT id FROM epr_ledger WHERE collection_record_id = ANY($1::uuid[])`,
        [collectionRecordIds]
      );
      if (materialEprCheck.rows.length > 0) {
        throw createHttpError(
          409,
          'Cannot create replacement batch because linked material already has EPR ledger entries.'
        );
      }

      // 4. Validate recovered & residue weights strictly against authoritative verified input weight
      const totalVerifiedCollectedWeightKg =
        Math.round(
          linkedRows.reduce((sum, r) => sum + Number(r.actual_weight_kg), 0) * 1000
        ) / 1000;
      const authoritativeInputWeightKg = Number(originalBatch.total_input_weight_kg);

      if (authoritativeInputWeightKg > totalVerifiedCollectedWeightKg) {
        throw createHttpError(
          400,
          `Original batch input weight (${authoritativeInputWeightKg} kg) exceeds verified collected weight (${totalVerifiedCollectedWeightKg} kg).`
        );
      }

      const safeRecoveredKg = Math.round(Number(recoveredWeightKg || 0) * 1000) / 1000;
      const safeResidueKg = Math.round(Number(residueWeightKg || 0) * 1000) / 1000;
      const totalOutputKg = Math.round((safeRecoveredKg + safeResidueKg) * 1000) / 1000;

      if (
        !Number.isFinite(safeRecoveredKg) ||
        !Number.isFinite(safeResidueKg) ||
        safeRecoveredKg < 0 ||
        safeResidueKg < 0
      ) {
        throw createHttpError(
          400,
          'recoveredWeightKg and residueWeightKg must be non-negative numbers.'
        );
      }

      if (
        totalOutputKg > authoritativeInputWeightKg ||
        totalOutputKg > totalVerifiedCollectedWeightKg
      ) {
        throw createHttpError(
          400,
          `Total processed weight (${totalOutputKg} kg = recovered + residue) cannot exceed verified input weight (${Math.min(
            authoritativeInputWeightKg,
            totalVerifiedCollectedWeightKg
          )} kg).`
        );
      }

      // 5. Insert replacement batch in RECEIVED status (NEVER auto-verified, NEVER auto-credited)
      let replacementBatchId = null;
      const maxAttempts = batchCode ? 1 : 3;
      const effectiveMethod =
        processingMethod !== null ? processingMethod : originalBatch.processing_method;

      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        const candidateCode = batchCode || generateReplacementBatchCode();
        const savepoint = `sp_create_replacement_${attempt}`;
        await client.query(`SAVEPOINT ${savepoint}`);

        try {
          const insertBatch = await client.query(
            `INSERT INTO recycling_batches (
               batch_code,
               recycler_id,
               received_date,
               processed_date,
               total_input_weight_kg,
               recovered_weight_kg,
               residue_weight_kg,
               processing_method,
               status,
               verified_by,
               verified_at,
               review_reason,
               notes,
               replaces_batch_id,
               recovery_authorization_id
             )
             VALUES ($1, $2, NOW(), NULL, $3, $4, $5, $6, $7, NULL, NULL, NULL, $8, $9, $10)
             RETURNING id`,
            [
              candidateCode,
              recyclerId,
              authoritativeInputWeightKg,
              safeRecoveredKg,
              safeResidueKg,
              effectiveMethod,
              RECYCLING_BATCH_STATUSES.RECEIVED,
              notes,
              originalBatch.id,
              auth.id,
            ]
          );
          await client.query(`RELEASE SAVEPOINT ${savepoint}`);
          replacementBatchId = insertBatch.rows[0].id;
          break;
        } catch (error) {
          await client.query(`ROLLBACK TO SAVEPOINT ${savepoint}`);

          if (error.code === '23505') {
            const constraint = typeof error.constraint === 'string' ? error.constraint : '';
            if (constraint.includes('batch_code')) {
              if (batchCode) {
                throw createHttpError(
                  409,
                  `A recycling batch with batchCode '${batchCode}' already exists.`
                );
              }
              if (attempt < maxAttempts) {
                continue;
              }
            }
            if (
              constraint.includes('replaces_batch') ||
              constraint.includes('recovery_auth')
            ) {
              throw createHttpError(
                409,
                'A replacement batch has already been created for this rejected batch or recovery authorization.'
              );
            }
          }
          throw error;
        }
      }

      // 6. Atomically mark recovery authorization as USED only after replacement batch insertion
      const markUsedResult = await client.query(
        `UPDATE recycling_batch_recovery_authorizations
         SET status = $1,
             replacement_batch_id = $2,
             used_at = NOW()
         WHERE id = $3
           AND status = $4
           AND replacement_batch_id IS NULL
         RETURNING id`,
        [
          BATCH_RECOVERY_STATUSES.USED,
          replacementBatchId,
          auth.id,
          BATCH_RECOVERY_STATUSES.AUTHORIZED,
        ]
      );

      if (markUsedResult.rows.length !== 1) {
        throw createHttpError(
          409,
          'This recovery authorization was already consumed by a concurrent request.'
        );
      }

      const hydratedBatchResult = await client.query(
        `${REPLACEMENT_BATCH_SELECT} WHERE rb.id = $1`,
        [replacementBatchId]
      );
      const formattedItems = linkedRows.map(formatLinkedItem);
      const batch = formatCreatedReplacementBatch(
        hydratedBatchResult.rows[0],
        formattedItems
      );
      const authorization = await fetchHydratedAuthorizationById(client, auth.id, {
        includeItems: true,
      });

      return { authorization, batch };
    });
  }

  return {
    getBatchRecoveryEligibility,
    authorizeBatchReprocessing,
    listRecoveryAuthorizations,
    getRecoveryAuthorizationById,
    createReplacementBatchFromAuthorization,
  };
}
