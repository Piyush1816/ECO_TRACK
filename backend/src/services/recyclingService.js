import crypto from 'crypto';
import {
  query,
  withTransaction,
  ensureLogisticsDispatchSchema,
  ensureBatchRecoverySchema,
} from '../config/db.js';
import {
  ROLES,
  PICKUP_STATUSES,
  COLLECTION_VERIFICATION_STATUSES,
  DELIVERY_STATUSES,
  LOGISTICS_EVENT_TYPES,
  NOTIFICATION_TYPES,
  RECYCLING_BATCH_STATUSES,
} from '../utils/constants.js';
import { extractStoredDeviceItems } from '../utils/deviceItems.js';
import { recordLogisticsEvent } from './dispatchService.js';
import { createNotification, notifyActiveAdmins } from './notificationService.js';

const ALLOWED_RECYCLER_TRANSITIONS = Object.freeze({
  [RECYCLING_BATCH_STATUSES.RECEIVED]: [
    RECYCLING_BATCH_STATUSES.RECEIVED,
    RECYCLING_BATCH_STATUSES.IN_PROGRESS,
    RECYCLING_BATCH_STATUSES.COMPLETED,
  ],
  [RECYCLING_BATCH_STATUSES.IN_PROGRESS]: [
    RECYCLING_BATCH_STATUSES.IN_PROGRESS,
    RECYCLING_BATCH_STATUSES.COMPLETED,
  ],
  [RECYCLING_BATCH_STATUSES.COMPLETED]: [RECYCLING_BATCH_STATUSES.COMPLETED],
});

function createHttpError(statusCode, message, details = null) {
  const err = new Error(message);
  err.statusCode = statusCode;
  if (details) {
    err.details = details;
  }
  return err;
}

export function generateBatchCode(referenceDate = new Date()) {
  const year = referenceDate.getUTCFullYear();
  const suffix = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `BATCH-${year}-${suffix}`;
}

export function formatRecyclingBatch(row, items = null) {
  const formatted = {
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
    replacementBatch: row.replacement_batch_id
      ? {
          id: row.replacement_batch_id,
          batchCode: row.replacement_batch_code ?? null,
          status: row.replacement_batch_status ?? null,
        }
      : null,
    itemCount: row.item_count !== undefined ? Number(row.item_count) : undefined,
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

function formatBatchItem(row) {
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
      category: {
        id: row.category_id,
        code: row.category_code,
        name: row.category_name,
      },
    },
  };
}

const BATCH_SELECT = `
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
    repl.id AS replacement_batch_id,
    repl.batch_code AS replacement_batch_code,
    repl.status AS replacement_batch_status,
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
  LEFT JOIN recycling_batches repl ON repl.replaces_batch_id = rb.id
`;

async function fetchBatchItems(dbClient, batchId) {
  const exec = dbClient ? dbClient.query.bind(dbClient) : query;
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
  return result.rows.map(formatBatchItem);
}

async function fetchHydratedBatchById(dbClient, batchId, requester) {
  const exec = dbClient ? dbClient.query.bind(dbClient) : query;
  const isAdmin = requester.role === ROLES.ADMIN;

  const result = isAdmin
    ? await exec(`${BATCH_SELECT} WHERE rb.id = $1`, [batchId])
    : await exec(`${BATCH_SELECT} WHERE rb.id = $1 AND rb.recycler_id = $2`, [
        batchId,
        requester.id,
      ]);

  if (result.rows.length === 0) {
    return null;
  }

  const row = result.rows[0];
  const items = await fetchBatchItems(dbClient, row.replaces_batch_id || batchId);
  return formatRecyclingBatch(row, items);
}

/**
 * Creates a recycling batch and its recycling_batch_items atomically inside a transaction.
 * Locks all candidate collection_records with FOR UPDATE in deterministic ID order to
 * prevent concurrent batch allocation or deadlocks.
 * Stage 9 integrity rule: if a delivery_record exists for a collection record, the delivery
 * must be VERIFIED by this recycler before it can enter a recycling batch.
 */
export async function createRecyclingBatch({
  recyclerId,
  batchCode = null,
  collectionRecordIds,
  totalInputWeightKg = null,
  recoveredWeightKg = 0,
  residueWeightKg = 0,
  processingMethod = null,
  notes = null,
}) {
  return withTransaction(async (client) => {
    const sortedIds = [...collectionRecordIds].sort();

    // Lock candidate collection records deterministically to avoid race conditions/deadlocks
    const recordsResult = await client.query(
      `SELECT
         cr.id,
         cr.actual_weight_kg,
         cr.verification_status,
         dr.id AS delivery_record_id,
         dr.delivery_status,
         dr.recycler_id AS delivery_recycler_id
       FROM collection_records cr
       LEFT JOIN delivery_records dr ON dr.collection_record_id = cr.id
       WHERE cr.id = ANY($1::uuid[])
       ORDER BY cr.id ASC
       FOR UPDATE OF cr`,
      [sortedIds]
    );

    if (recordsResult.rows.length !== sortedIds.length) {
      const foundSet = new Set(recordsResult.rows.map((r) => r.id));
      const missingIds = sortedIds.filter((id) => !foundSet.has(id));
      throw createHttpError(400, 'One or more collection records do not exist.', {
        missingCollectionRecordIds: missingIds,
      });
    }

    // Only VERIFIED collection records may enter recycling batches
    const ineligibleRecords = recordsResult.rows
      .filter((r) => r.verification_status !== COLLECTION_VERIFICATION_STATUSES.VERIFIED)
      .map((r) => ({ id: r.id, verificationStatus: r.verification_status }));

    if (ineligibleRecords.length > 0) {
      throw createHttpError(
        409,
        'Only collection records with verification_status = VERIFIED can be added to a recycling batch.',
        { ineligibleCollectionRecords: ineligibleRecords }
      );
    }

    // Stage 9: If a delivery record exists, require VERIFIED delivery assigned to this recycler
    const unverifiedDeliveries = recordsResult.rows
      .filter(
        (r) =>
          r.delivery_record_id &&
          (r.delivery_status !== DELIVERY_STATUSES.VERIFIED ||
            String(r.delivery_recycler_id) !== String(recyclerId))
      )
      .map((r) => ({
        id: r.id,
        deliveryRecordId: r.delivery_record_id,
        deliveryStatus: r.delivery_status,
      }));

    if (unverifiedDeliveries.length > 0) {
      throw createHttpError(
        409,
        'Only deliveries verified as received by your facility can be added to a recycling batch.',
        { unverifiedDeliveries }
      );
    }

    // Prevent reusing any collection record already allocated to another batch
    const alreadyBatchedResult = await client.query(
      `SELECT collection_record_id, recycling_batch_id
       FROM recycling_batch_items
       WHERE collection_record_id = ANY($1::uuid[])
       FOR UPDATE`,
      [sortedIds]
    );

    if (alreadyBatchedResult.rows.length > 0) {
      throw createHttpError(
        409,
        'One or more collection records are already assigned to another recycling batch.',
        {
          alreadyBatchedCollectionRecordIds: alreadyBatchedResult.rows.map(
            (r) => r.collection_record_id
          ),
        }
      );
    }

    const totalEligibleCollectedWeightKg =
      Math.round(
        recordsResult.rows.reduce((sum, row) => sum + Number(row.actual_weight_kg), 0) *
          1000
      ) / 1000;

    const effectiveInputWeightKg =
      totalInputWeightKg !== null ? totalInputWeightKg : totalEligibleCollectedWeightKg;

    if (effectiveInputWeightKg > totalEligibleCollectedWeightKg) {
      throw createHttpError(
        400,
        `totalInputWeightKg (${effectiveInputWeightKg} kg) cannot exceed total eligible verified collected weight (${totalEligibleCollectedWeightKg} kg).`
      );
    }

    const totalProcessedOutputKg =
      Math.round((recoveredWeightKg + residueWeightKg) * 1000) / 1000;

    if (totalProcessedOutputKg > effectiveInputWeightKg) {
      throw createHttpError(
        400,
        `Total processed weight (${totalProcessedOutputKg} kg = recovered + residue) cannot exceed batch input weight (${effectiveInputWeightKg} kg).`
      );
    }

    if (totalProcessedOutputKg > totalEligibleCollectedWeightKg) {
      throw createHttpError(
        400,
        `Total processed weight (${totalProcessedOutputKg} kg) cannot exceed total eligible verified collected weight (${totalEligibleCollectedWeightKg} kg).`
      );
    }

    // Insert recycling_batches row (with SAVEPOINT retry when auto-generating batch_code)
    let createdBatchId = null;
    const maxAttempts = batchCode ? 1 : 3;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const candidateCode = batchCode || generateBatchCode();
      const savepoint = `sp_create_batch_${attempt}`;
      await client.query(`SAVEPOINT ${savepoint}`);

      try {
        const batchInsert = await client.query(
          `INSERT INTO recycling_batches (
             batch_code,
             recycler_id,
             received_date,
             total_input_weight_kg,
             recovered_weight_kg,
             residue_weight_kg,
             processing_method,
             status,
             verified_by,
             verified_at,
             notes
           )
           VALUES ($1, $2, NOW(), $3, $4, $5, $6, $7, NULL, NULL, $8)
           RETURNING id`,
          [
            candidateCode,
            recyclerId,
            effectiveInputWeightKg,
            recoveredWeightKg,
            residueWeightKg,
            processingMethod,
            RECYCLING_BATCH_STATUSES.RECEIVED,
            notes,
          ]
        );
        await client.query(`RELEASE SAVEPOINT ${savepoint}`);
        createdBatchId = batchInsert.rows[0].id;
        break;
      } catch (error) {
        await client.query(`ROLLBACK TO SAVEPOINT ${savepoint}`);
        const isCodeCollision =
          error.code === '23505' &&
          typeof error.constraint === 'string' &&
          error.constraint.includes('batch_code');

        if (isCodeCollision && batchCode) {
          throw createHttpError(
            409,
            `A recycling batch with batchCode '${batchCode}' already exists.`
          );
        }

        if (!isCodeCollision || attempt === maxAttempts) {
          throw error;
        }
      }
    }

    // Insert linked recycling_batch_items rows atomically
    for (const record of recordsResult.rows) {
      await client.query(
        `INSERT INTO recycling_batch_items (
           recycling_batch_id,
           collection_record_id,
           allocated_weight_kg
         )
         VALUES ($1, $2, $3)`,
        [createdBatchId, record.id, Number(record.actual_weight_kg)]
      );
    }

    return fetchHydratedBatchById(client, createdBatchId, {
      id: recyclerId,
      role: ROLES.RECYCLER,
    });
  });
}

/**
 * Lists recycling batches with pagination and status/date filtering.
 * RECYCLER sees only own batches; ADMIN sees all batches.
 */
export async function listRecyclingBatches({
  requester,
  page = 1,
  limit = 10,
  status = null,
  date = null,
  dateFrom = null,
  dateTo = null,
}) {
  await ensureBatchRecoverySchema();
  const conditions = [];
  const params = [];

  if (requester.role !== ROLES.ADMIN) {
    params.push(requester.id);
    conditions.push(`rb.recycler_id = $${params.length}`);
  }

  if (status) {
    params.push(status);
    conditions.push(`rb.status = $${params.length}`);
  }

  if (date) {
    params.push(date);
    conditions.push(`rb.received_date::date = $${params.length}::date`);
  }

  if (dateFrom) {
    params.push(dateFrom);
    conditions.push(`rb.received_date::date >= $${params.length}::date`);
  }

  if (dateTo) {
    params.push(dateTo);
    conditions.push(`rb.received_date::date <= $${params.length}::date`);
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
  const limitParamIdx = params.length + 1;
  const offsetParamIdx = params.length + 2;

  const listResult = await query(
    `${BATCH_SELECT}
     ${whereClause}
     ORDER BY rb.created_at DESC, rb.id DESC
     LIMIT $${limitParamIdx} OFFSET $${offsetParamIdx}`,
    listParams
  );

  return {
    items: listResult.rows.map((row) => formatRecyclingBatch(row)),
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
 * Retrieves an individual recycling batch and its associated collection records.
 * Enforces recycler ownership unless requester is ADMIN; returns 404 otherwise.
 */
export async function getRecyclingBatchById({ requester, batchId }) {
  await ensureBatchRecoverySchema();
  const batch = await fetchHydratedBatchById(null, batchId, requester);
  if (!batch) {
    throw createHttpError(404, 'Recycling batch not found.');
  }
  return batch;
}

/**
 * Updates eligible processing details on a recycler-owned batch inside a locked transaction.
 * Blocks edits once VERIFIED, REJECTED, or once EPR ledger entries exist.
 */
export async function updateRecyclingBatch({ recyclerId, batchId, updates }) {
  if (
    updates &&
    (updates.status === RECYCLING_BATCH_STATUSES.VERIFIED ||
      updates.status === RECYCLING_BATCH_STATUSES.REJECTED)
  ) {
    throw createHttpError(
      403,
      'Recyclers cannot verify or reject recycling batches. Batch review is restricted to administrators.'
    );
  }

  await ensureBatchRecoverySchema();

  return withTransaction(async (client) => {
    const existingResult = await client.query(
      `SELECT id, recycler_id, status, total_input_weight_kg, recovered_weight_kg, residue_weight_kg, processed_date, replaces_batch_id, recovery_authorization_id
       FROM recycling_batches
       WHERE id = $1 AND recycler_id = $2
       FOR UPDATE`,
      [batchId, recyclerId]
    );

    if (existingResult.rows.length === 0) {
      throw createHttpError(404, 'Recycling batch not found.');
    }

    const existing = existingResult.rows[0];

    if (
      existing.status === RECYCLING_BATCH_STATUSES.VERIFIED ||
      existing.status === RECYCLING_BATCH_STATUSES.REJECTED
    ) {
      throw createHttpError(
        409,
        `Cannot modify a recycling batch that is already in ${existing.status} status.`
      );
    }

    const batchIdsToCheckLedger = existing.replaces_batch_id
      ? [batchId, existing.replaces_batch_id]
      : [batchId];
    const ledgerCheck = await client.query(
      `SELECT id FROM epr_ledger WHERE recycling_batch_id = ANY($1::uuid[]) FOR UPDATE`,
      [batchIdsToCheckLedger]
    );

    if (ledgerCheck.rows.length > 0) {
      throw createHttpError(
        409,
        'Cannot modify a recycling batch after EPR ledger entries have been issued.'
      );
    }

    const nextStatus = updates.status !== undefined ? updates.status : existing.status;
    const allowedNext = ALLOWED_RECYCLER_TRANSITIONS[existing.status] || [];
    if (!allowedNext.includes(nextStatus)) {
      throw createHttpError(
        409,
        `Invalid status transition from ${existing.status} to ${nextStatus}.`
      );
    }

    // Verify linked collection records remain VERIFIED and compute authoritative collected total
    const effectiveItemsBatchId = existing.replaces_batch_id || batchId;
    const linkedRecordsResult = await client.query(
      `SELECT cr.id, cr.actual_weight_kg, cr.verification_status
       FROM recycling_batch_items rbi
       INNER JOIN collection_records cr ON cr.id = rbi.collection_record_id
       WHERE rbi.recycling_batch_id = $1
       FOR UPDATE OF cr`,
      [effectiveItemsBatchId]
    );

    if (linkedRecordsResult.rows.length === 0) {
      throw createHttpError(
        409,
        'Recycling batch has no linked verified collection records.'
      );
    }

    const nonVerified = linkedRecordsResult.rows.filter(
      (r) => r.verification_status !== COLLECTION_VERIFICATION_STATUSES.VERIFIED
    );
    if (nonVerified.length > 0) {
      throw createHttpError(
        409,
        'One or more linked collection records are no longer VERIFIED.'
      );
    }

    const totalEligibleCollectedWeightKg =
      Math.round(
        linkedRecordsResult.rows.reduce((sum, r) => sum + Number(r.actual_weight_kg), 0) *
          1000
      ) / 1000;

    const nextRecoveredWeightKg =
      updates.recoveredWeightKg !== undefined
        ? updates.recoveredWeightKg
        : Number(existing.recovered_weight_kg);
    const nextResidueWeightKg =
      updates.residueWeightKg !== undefined
        ? updates.residueWeightKg
        : Number(existing.residue_weight_kg);

    if (nextStatus === RECYCLING_BATCH_STATUSES.COMPLETED && nextRecoveredWeightKg <= 0) {
      throw createHttpError(
        400,
        'recoveredWeightKg must be greater than 0 before marking a batch as COMPLETED.'
      );
    }

    const totalProcessedOutputKg =
      Math.round((nextRecoveredWeightKg + nextResidueWeightKg) * 1000) / 1000;

    if (
      totalProcessedOutputKg > Number(existing.total_input_weight_kg) ||
      totalProcessedOutputKg > totalEligibleCollectedWeightKg
    ) {
      throw createHttpError(
        400,
        `Total processed weight (${totalProcessedOutputKg} kg = recovered + residue) cannot exceed batch input weight (${Number(existing.total_input_weight_kg)} kg) or eligible verified collected weight (${totalEligibleCollectedWeightKg} kg).`
      );
    }

    const setClauses = [];
    const params = [];

    if (updates.recoveredWeightKg !== undefined) {
      params.push(updates.recoveredWeightKg);
      setClauses.push(`recovered_weight_kg = $${params.length}`);
    }

    if (updates.residueWeightKg !== undefined) {
      params.push(updates.residueWeightKg);
      setClauses.push(`residue_weight_kg = $${params.length}`);
    }

    if (updates.processingMethod !== undefined) {
      params.push(updates.processingMethod);
      setClauses.push(`processing_method = $${params.length}`);
    }

    if (updates.notes !== undefined) {
      params.push(updates.notes);
      setClauses.push(`notes = $${params.length}`);
    }

    if (updates.status !== undefined) {
      params.push(updates.status);
      setClauses.push(`status = $${params.length}`);
      if (updates.status === RECYCLING_BATCH_STATUSES.COMPLETED) {
        setClauses.push('processed_date = COALESCE(processed_date, NOW())');
      }
    }

    params.push(batchId);
    const idIdx = params.length;
    params.push(recyclerId);
    const recyclerIdx = params.length;

    await client.query(
      `UPDATE recycling_batches
       SET ${setClauses.join(', ')}
       WHERE id = $${idIdx} AND recycler_id = $${recyclerIdx}`,
      params
    );

    return fetchHydratedBatchById(client, batchId, {
      id: recyclerId,
      role: ROLES.RECYCLER,
    });
  });
}

/**
 * Lists VERIFIED collection records that are not yet allocated to any recycling batch
 * so RECYCLER users can select eligible verified records when creating a batch.
 * Stage 9 rule: if a delivery_record exists, only VERIFIED deliveries assigned to the
 * requesting recycler (or any verified delivery for ADMIN) are eligible. Legacy records
 * without delivery_records remain eligible when collection verification_status = VERIFIED.
 */
export async function listEligibleVerifiedCollections({
  requester = null,
  page = 1,
  limit = 50,
} = {}) {
  const safePage = Math.max(1, Number.parseInt(page, 10) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 50));
  const offset = (safePage - 1) * safeLimit;

  const isRecycler = requester?.role === ROLES.RECYCLER;
  const params = [COLLECTION_VERIFICATION_STATUSES.VERIFIED, DELIVERY_STATUSES.VERIFIED];
  let deliveryCondition = `(dr.id IS NULL OR dr.delivery_status = $2)`;
  if (isRecycler) {
    params.push(requester.id);
    deliveryCondition = `(dr.id IS NULL OR (dr.delivery_status = $2 AND dr.recycler_id = $3))`;
  }

  const countResult = await query(
    `SELECT COUNT(*)::int AS total_items
     FROM collection_records cr
     LEFT JOIN delivery_records dr ON dr.collection_record_id = cr.id
     WHERE cr.verification_status = $1
       AND ${deliveryCondition}
       AND NOT EXISTS (
         SELECT 1
         FROM recycling_batch_items rbi
         WHERE rbi.collection_record_id = cr.id
       )`,
    params
  );

  const totalItems = countResult.rows[0]?.total_items ?? 0;
  const totalPages = totalItems === 0 ? 0 : Math.ceil(totalItems / safeLimit);

  const listParams = [...params, safeLimit, offset];
  const limitIdx = params.length + 1;
  const offsetIdx = params.length + 2;

  const listResult = await query(
    `SELECT
       cr.id,
       cr.pickup_request_id,
       cr.actual_weight_kg,
       cr.collection_date,
       cr.verification_status,
       cr.notes,
       pr.request_code AS pickup_request_code,
       pr.items_summary,
       pr.device_items,
       ec.id AS category_id,
       ec.code AS category_code,
       ec.name AS category_name,
       partner.full_name AS partner_name,
       dr.id AS delivery_record_id,
       dr.delivery_status,
       dr.delivered_weight_kg,
       dr.received_weight_kg,
       dr.weight_discrepancy_kg
     FROM collection_records cr
     INNER JOIN pickup_requests pr ON pr.id = cr.pickup_request_id
     INNER JOIN ewaste_categories ec ON ec.id = pr.category_id
     INNER JOIN users partner ON partner.id = cr.collection_partner_id
     LEFT JOIN delivery_records dr ON dr.collection_record_id = cr.id
     WHERE cr.verification_status = $1
       AND ${deliveryCondition}
       AND NOT EXISTS (
         SELECT 1
         FROM recycling_batch_items rbi
         WHERE rbi.collection_record_id = cr.id
       )
     ORDER BY cr.collection_date DESC, cr.id DESC
     LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
    listParams
  );

  return {
    items: listResult.rows.map((row) => ({
      id: row.id,
      pickupRequestId: row.pickup_request_id,
      pickupRequestCode: row.pickup_request_code,
      itemsSummary: row.items_summary,
      deviceItems: extractStoredDeviceItems(row.device_items),
      actualWeightKg: Number(row.actual_weight_kg),
      collectionDate: row.collection_date,
      verificationStatus: row.verification_status,
      partnerName: row.partner_name ?? null,
      notes: row.notes ?? null,
      deliveryRecord: row.delivery_record_id
        ? {
            id: row.delivery_record_id,
            deliveryStatus: row.delivery_status,
            deliveredWeightKg:
              row.delivered_weight_kg !== null ? Number(row.delivered_weight_kg) : null,
            receivedWeightKg:
              row.received_weight_kg !== null ? Number(row.received_weight_kg) : null,
            weightDiscrepancyKg:
              row.weight_discrepancy_kg !== null ? Number(row.weight_discrepancy_kg) : null,
          }
        : null,
      category: {
        id: row.category_id,
        code: row.category_code,
        name: row.category_name,
      },
    })),
    pagination: {
      page: safePage,
      limit: safeLimit,
      totalItems,
      totalPages,
      hasNextPage: safePage < totalPages,
      hasPreviousPage: safePage > 1,
    },
  };
}

// -----------------------------------------------------------------------------
// STAGE 9: RECYCLER DELIVERY RECEIPT VERIFICATION & FACILITY PROFILE
// -----------------------------------------------------------------------------

const DELIVERY_SELECT = `
  SELECT
    dr.id,
    dr.pickup_request_id,
    dr.collection_record_id,
    dr.collection_partner_id,
    dr.recycler_id,
    dr.delivered_weight_kg,
    dr.received_weight_kg,
    dr.weight_discrepancy_kg,
    dr.delivery_status,
    dr.acknowledgement_ref,
    dr.delivery_notes,
    dr.proof_photo_meta,
    dr.proof_photo_data,
    dr.receipt_notes,
    dr.rejection_reason,
    dr.started_at,
    dr.delivered_at,
    dr.verified_by,
    dr.verified_at,
    dr.created_at,
    dr.updated_at,
    pr.request_code AS pickup_request_code,
    pr.status AS pickup_status,
    pr.items_summary,
    pr.device_items,
    pr.estimated_weight_kg,
    pr.pickup_address,
    ec.id AS category_id,
    ec.code AS category_code,
    ec.name AS category_name,
    cr.actual_weight_kg,
    cr.collection_date,
    cr.verification_status AS collection_verification_status,
    cr.collected_device_items,
    partner.full_name AS partner_name,
    partner.phone AS partner_phone,
    recycler.full_name AS recycler_name,
    recycler.facility_name AS recycler_facility_name
  FROM delivery_records dr
  INNER JOIN pickup_requests pr ON pr.id = dr.pickup_request_id
  INNER JOIN ewaste_categories ec ON ec.id = pr.category_id
  INNER JOIN collection_records cr ON cr.id = dr.collection_record_id
  INNER JOIN users partner ON partner.id = dr.collection_partner_id
  INNER JOIN users recycler ON recycler.id = dr.recycler_id
`;

function formatDeliveryRecord(row) {
  return {
    id: row.id,
    pickupRequestId: row.pickup_request_id,
    pickupRequestCode: row.pickup_request_code,
    pickupStatus: row.pickup_status,
    collectionRecordId: row.collection_record_id,
    collectionVerificationStatus: row.collection_verification_status,
    deliveryStatus: row.delivery_status,
    collectedWeightKg: Number(row.actual_weight_kg),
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
    rejectionReason: row.rejection_reason ?? null,
    proofPhotoMeta: row.proof_photo_meta ?? null,
    proofPhotoData: row.proof_photo_data ?? null,
    startedAt: row.started_at,
    deliveredAt: row.delivered_at ?? null,
    verifiedAt: row.verified_at ?? null,
    itemsSummary: row.items_summary,
    deviceItems: extractStoredDeviceItems(row.device_items),
    collectedDeviceItems: extractStoredDeviceItems(row.collected_device_items),
    category: {
      id: row.category_id,
      code: row.category_code,
      name: row.category_name,
    },
    partner: {
      id: row.collection_partner_id,
      fullName: row.partner_name,
      phone: row.partner_phone ?? null,
    },
    recycler: {
      id: row.recycler_id,
      fullName: row.recycler_name,
      facilityName: row.recycler_facility_name || row.recycler_name,
    },
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Lists incoming deliveries assigned to the authenticated RECYCLER (or all for ADMIN).
 */
export async function listIncomingDeliveries({
  requester,
  status = null,
  page = 1,
  limit = 20,
}) {
  await ensureLogisticsDispatchSchema();

  const safePage = Math.max(1, Number.parseInt(page, 10) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 20));
  const offset = (safePage - 1) * safeLimit;

  const conditions = [];
  const params = [];

  if (requester.role !== ROLES.ADMIN) {
    params.push(requester.id);
    conditions.push(`dr.recycler_id = $${params.length}`);
  }

  if (status) {
    params.push(status);
    conditions.push(`dr.delivery_status = $${params.length}`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const countResult = await query(
    `SELECT COUNT(*)::int AS total_items
     FROM delivery_records dr
     ${whereClause}`,
    params
  );

  const totalItems = countResult.rows[0]?.total_items ?? 0;
  const totalPages = totalItems === 0 ? 0 : Math.ceil(totalItems / safeLimit);

  const listParams = [...params, safeLimit, offset];
  const limitIdx = params.length + 1;
  const offsetIdx = params.length + 2;

  const listResult = await query(
    `${DELIVERY_SELECT}
     ${whereClause}
     ORDER BY
       CASE WHEN dr.delivery_status = 'AWAITING_VERIFICATION' THEN 0
            WHEN dr.delivery_status = 'IN_TRANSIT' THEN 1
            ELSE 2 END ASC,
       dr.updated_at DESC
     LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
    listParams
  );

  return {
    items: listResult.rows.map(formatDeliveryRecord),
    pagination: {
      page: safePage,
      limit: safeLimit,
      totalItems,
      totalPages,
      hasNextPage: safePage < totalPages,
      hasPreviousPage: safePage > 1,
    },
  };
}

/**
 * Retrieves a single incoming delivery record, strictly scoped to recycler ownership.
 */
export async function getIncomingDeliveryById({ requester, deliveryId }) {
  await ensureLogisticsDispatchSchema();

  const isAdmin = requester.role === ROLES.ADMIN;
  const result = isAdmin
    ? await query(`${DELIVERY_SELECT} WHERE dr.id = $1`, [deliveryId])
    : await query(`${DELIVERY_SELECT} WHERE dr.id = $1 AND dr.recycler_id = $2`, [
        deliveryId,
        requester.id,
      ]);

  if (result.rows.length === 0) {
    throw createHttpError(404, 'Delivery record not found.');
  }

  return formatDeliveryRecord(result.rows[0]);
}

/**
 * Allows the assigned RECYCLER to independently verify or reject a delivered consignment.
 * - Captures receivedWeightKg independently and calculates weightDiscrepancyKg.
 * - Updates delivery_records and pickup_requests atomically.
 * - Logs immutable logistics event and notifies partner, citizen, and admins (when rejected/discrepant).
 * - NEVER issues EPR credits or auto-creates recycling batches.
 */
export async function verifyIncomingDelivery({
  recyclerId,
  deliveryId,
  decision,
  receivedWeightKg = null,
  receiptNotes = null,
  rejectionReason = null,
}) {
  await ensureLogisticsDispatchSchema();

  return withTransaction(async (client) => {
    const res = await client.query(
      `SELECT
         dr.id,
         dr.pickup_request_id,
         dr.collection_record_id,
         dr.collection_partner_id,
         dr.recycler_id,
         dr.delivered_weight_kg,
         dr.delivery_status,
         pr.request_code,
         pr.citizen_id,
         pr.status AS pickup_status,
         cr.actual_weight_kg
       FROM delivery_records dr
       INNER JOIN pickup_requests pr ON pr.id = dr.pickup_request_id
       INNER JOIN collection_records cr ON cr.id = dr.collection_record_id
       WHERE dr.id = $1 AND dr.recycler_id = $2
       FOR UPDATE OF dr, pr`,
      [deliveryId, recyclerId]
    );

    if (res.rows.length === 0) {
      throw createHttpError(404, 'Delivery record not found.');
    }

    const delivery = res.rows[0];

    if (delivery.delivery_status !== DELIVERY_STATUSES.AWAITING_VERIFICATION) {
      throw createHttpError(
        409,
        `Only deliveries in AWAITING_VERIFICATION status can be verified or rejected. Current status: ${delivery.delivery_status}.`
      );
    }

    const recyclerRes = await client.query(
      `SELECT COALESCE(facility_name, full_name) AS name FROM users WHERE id = $1`,
      [recyclerId]
    );
    const recyclerName = recyclerRes.rows[0]?.name || 'Recycling centre';

    if (decision === DELIVERY_STATUSES.VERIFIED) {
      const deliveredKg = Number(delivery.delivered_weight_kg);
      const discrepancyKg = Number((receivedWeightKg - deliveredKg).toFixed(3));

      await client.query(
        `UPDATE delivery_records
         SET delivery_status = $1,
             received_weight_kg = $2,
             weight_discrepancy_kg = $3,
             receipt_notes = $4,
             rejection_reason = NULL,
             verified_by = $5,
             verified_at = NOW()
         WHERE id = $6`,
        [
          DELIVERY_STATUSES.VERIFIED,
          receivedWeightKg,
          discrepancyKg,
          receiptNotes,
          recyclerId,
          deliveryId,
        ]
      );

      await client.query(
        `UPDATE pickup_requests
         SET status = $1,
             recycler_verified_at = NOW()
         WHERE id = $2`,
        [PICKUP_STATUSES.DELIVERED, delivery.pickup_request_id]
      );

      const discrepancyText =
        discrepancyKg !== 0
          ? ` (discrepancy: ${discrepancyKg > 0 ? '+' : ''}${discrepancyKg} kg vs delivered ${deliveredKg} kg)`
          : ' (exact weight match)';

      await recordLogisticsEvent(client, {
        pickupRequestId: delivery.pickup_request_id,
        eventType: LOGISTICS_EVENT_TYPES.RECYCLER_DELIVERY_VERIFIED,
        actorId: recyclerId,
        actorRole: ROLES.RECYCLER,
        fromStatus: delivery.pickup_status,
        toStatus: PICKUP_STATUSES.DELIVERED,
        summary: `${recyclerName} verified receipt of ${receivedWeightKg} kg${discrepancyText}.`,
        metadata: {
          recyclerId,
          facilityName: recyclerName,
          deliveredWeightKg: deliveredKg,
          receivedWeightKg,
          weightDiscrepancyKg: discrepancyKg,
        },
      });

      await Promise.all([
        createNotification(client, {
          userId: delivery.collection_partner_id,
          type: NOTIFICATION_TYPES.DELIVERY_VERIFIED,
          title: `Delivery Verified: ${delivery.request_code}`,
          message: `${recyclerName} verified receipt of ${receivedWeightKg} kg for ${delivery.request_code}${discrepancyText}.`,
          relatedPickupId: delivery.pickup_request_id,
          relatedDeliveryId: deliveryId,
        }),
        createNotification(client, {
          userId: delivery.citizen_id,
          type: NOTIFICATION_TYPES.DELIVERY_VERIFIED,
          title: `Received by Recycler: ${delivery.request_code}`,
          message: `${recyclerName} confirmed receipt of your e-waste (${receivedWeightKg} kg) for recycling.`,
          relatedPickupId: delivery.pickup_request_id,
          relatedDeliveryId: deliveryId,
        }),
      ]);

      if (Math.abs(discrepancyKg) > 0) {
        await notifyActiveAdmins(client, {
          type: NOTIFICATION_TYPES.ADMIN_ALERT,
          title: `Weight Discrepancy Logged: ${delivery.request_code}`,
          message: `${recyclerName} recorded ${receivedWeightKg} kg received vs ${deliveredKg} kg delivered (${discrepancyKg > 0 ? '+' : ''}${discrepancyKg} kg) for ${delivery.request_code}.`,
          relatedPickupId: delivery.pickup_request_id,
          relatedDeliveryId: deliveryId,
        });
      }
    } else {
      // REJECTED delivery
      await client.query(
        `UPDATE delivery_records
         SET delivery_status = $1,
             rejection_reason = $2,
             receipt_notes = $3,
             verified_by = $4,
             verified_at = NOW()
         WHERE id = $5`,
        [
          DELIVERY_STATUSES.REJECTED,
          rejectionReason,
          receiptNotes,
          recyclerId,
          deliveryId,
        ]
      );

      // Revert pickup to DELIVERY_IN_PROGRESS so it is NOT falsely marked DELIVERED or eligible for batching
      await client.query(
        `UPDATE pickup_requests
         SET status = $1
         WHERE id = $2`,
        [PICKUP_STATUSES.DELIVERY_IN_PROGRESS, delivery.pickup_request_id]
      );

      await recordLogisticsEvent(client, {
        pickupRequestId: delivery.pickup_request_id,
        eventType: LOGISTICS_EVENT_TYPES.RECYCLER_DELIVERY_REJECTED,
        actorId: recyclerId,
        actorRole: ROLES.RECYCLER,
        fromStatus: delivery.pickup_status,
        toStatus: PICKUP_STATUSES.DELIVERY_IN_PROGRESS,
        summary: `${recyclerName} rejected delivery handover: ${rejectionReason}`,
        metadata: {
          recyclerId,
          facilityName: recyclerName,
          rejectionReason,
        },
      });

      await Promise.all([
        createNotification(client, {
          userId: delivery.collection_partner_id,
          type: NOTIFICATION_TYPES.DELIVERY_REJECTED,
          title: `Delivery Rejected: ${delivery.request_code}`,
          message: `${recyclerName} rejected delivery for ${delivery.request_code}: ${rejectionReason}`,
          relatedPickupId: delivery.pickup_request_id,
          relatedDeliveryId: deliveryId,
        }),
        createNotification(client, {
          userId: delivery.citizen_id,
          type: NOTIFICATION_TYPES.DELIVERY_REJECTED,
          title: `Delivery Under Review: ${delivery.request_code}`,
          message: `${recyclerName} flagged an issue during delivery inspection for ${delivery.request_code}. Operations team has been alerted.`,
          relatedPickupId: delivery.pickup_request_id,
          relatedDeliveryId: deliveryId,
        }),
        notifyActiveAdmins(client, {
          type: NOTIFICATION_TYPES.DELIVERY_REJECTED,
          title: `Recycler Rejected Delivery: ${delivery.request_code}`,
          message: `${recyclerName} rejected delivery for ${delivery.request_code}: ${rejectionReason}`,
          relatedPickupId: delivery.pickup_request_id,
          relatedDeliveryId: deliveryId,
        }),
      ]);
    }

    const hydratedRes = await client.query(`${DELIVERY_SELECT} WHERE dr.id = $1`, [deliveryId]);
    return formatDeliveryRecord(hydratedRes.rows[0]);
  });
}

/**
 * Retrieves the authenticated RECYCLER's facility location profile.
 */
export async function getRecyclerFacilityProfile({ recyclerId }) {
  await ensureLogisticsDispatchSchema();
  const res = await query(
    `SELECT
       id, full_name, email, phone, facility_name, facility_address,
       service_area, latitude, longitude, last_location_updated_at
     FROM users
     WHERE id = $1 AND role = $2`,
    [recyclerId, ROLES.RECYCLER]
  );

  if (res.rows.length === 0) {
    throw createHttpError(404, 'Recycler facility profile not found.');
  }

  const row = res.rows[0];
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    phone: row.phone ?? null,
    facilityName: row.facility_name ?? row.full_name,
    facilityAddress: row.facility_address ?? null,
    serviceArea: row.service_area ?? null,
    latitude: row.latitude !== null ? Number(row.latitude) : null,
    longitude: row.longitude !== null ? Number(row.longitude) : null,
    lastLocationUpdatedAt: row.last_location_updated_at ?? null,
  };
}

/**
 * Updates the authenticated RECYCLER's contact info, facility name, address,
 * service area/city, and optional GPS coordinates.
 */
export async function updateRecyclerFacilityProfile({
  recyclerId,
  fullName,
  phone,
  facilityName,
  facilityAddress,
  serviceArea,
  latitude,
  longitude,
}) {
  await ensureLogisticsDispatchSchema();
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
  if (facilityName !== undefined) {
    params.push(facilityName);
    setClauses.push(`facility_name = $${params.length}`);
  }
  if (facilityAddress !== undefined) {
    params.push(facilityAddress);
    setClauses.push(`facility_address = $${params.length}`);
  }
  if (serviceArea !== undefined) {
    params.push(serviceArea);
    setClauses.push(`service_area = $${params.length}`);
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
    throw createHttpError(400, 'Provide at least one facility or contact profile field to update.');
  }

  setClauses.push('updated_at = NOW()');
  params.push(recyclerId);
  const idIdx = params.length;
  params.push(ROLES.RECYCLER);
  const roleIdx = params.length;

  await query(
    `UPDATE users
     SET ${setClauses.join(', ')}
     WHERE id = $${idIdx} AND role = $${roleIdx}`,
    params
  );

  return getRecyclerFacilityProfile({ recyclerId });
}
