import crypto from 'crypto';
import { query, withTransaction, ensureBatchRecoverySchema } from '../config/db.js';
import {
  COLLECTION_VERIFICATION_STATUSES,
  RECYCLING_BATCH_STATUSES,
  EPR_ENTRY_TYPES,
  PICKUP_STATUSES,
} from '../utils/constants.js';

function createHttpError(statusCode, message, details = null) {
  const err = new Error(message);
  err.statusCode = statusCode;
  if (details) {
    err.details = details;
  }
  return err;
}

export function generateEprTransactionReference(prefix = 'EPR', referenceDate = new Date()) {
  const year = referenceDate.getUTCFullYear();
  const suffix = crypto.randomBytes(5).toString('hex').toUpperCase();
  return `${prefix}-${year}-${suffix}`;
}

export function formatEprLedgerEntry(row, linkedEntries = null) {
  const formatted = {
    id: row.id,
    transactionReference: row.transaction_reference,
    entryType: row.entry_type,
    recyclingBatchId: row.recycling_batch_id,
    collectionRecordId: row.collection_record_id ?? null,
    verifiedRecycledWeightKg: Number(row.verified_recycled_weight_kg),
    creditAmount: Number(row.credit_amount),
    creditUnit: row.credit_unit,
    conversionBasis: row.conversion_basis,
    relatedLedgerId: row.related_ledger_id ?? null,
    auditNotes: row.audit_notes ?? null,
    recordedAt: row.recorded_at,
    recordedBy: {
      id: row.recorded_by,
      fullName: row.recorded_by_name ?? null,
    },
    verifiedBy: {
      id: row.verified_by,
      fullName: row.verified_by_name ?? null,
    },
    batch: {
      id: row.recycling_batch_id,
      batchCode: row.batch_code,
      status: row.batch_status,
      totalInputWeightKg: Number(row.total_input_weight_kg),
      recoveredWeightKg: Number(row.recovered_weight_kg),
      residueWeightKg: Number(row.residue_weight_kg),
      recyclerId: row.recycler_id,
      recyclerName: row.recycler_name ?? null,
    },
  };

  if (linkedEntries !== null) {
    formatted.linkedAdjustments = linkedEntries;
  }

  return formatted;
}

const EPR_LEDGER_SELECT = `
  SELECT
    el.id,
    el.transaction_reference,
    el.recycling_batch_id,
    el.collection_record_id,
    el.entry_type,
    el.verified_recycled_weight_kg,
    el.credit_amount,
    el.credit_unit,
    el.conversion_basis,
    el.recorded_by,
    recorder.full_name AS recorded_by_name,
    el.verified_by,
    verifier.full_name AS verified_by_name,
    el.related_ledger_id,
    el.audit_notes,
    el.recorded_at,
    rb.batch_code,
    rb.status AS batch_status,
    rb.total_input_weight_kg,
    rb.recovered_weight_kg,
    rb.residue_weight_kg,
    rb.recycler_id,
    recycler.full_name AS recycler_name
  FROM epr_ledger el
  INNER JOIN recycling_batches rb ON rb.id = el.recycling_batch_id
  INNER JOIN users recorder ON recorder.id = el.recorded_by
  INNER JOIN users verifier ON verifier.id = el.verified_by
  INNER JOIN users recycler ON recycler.id = rb.recycler_id
`;

async function fetchHydratedLedgerEntryById(dbClient, entryId, { includeLinked = false } = {}) {
  const exec = dbClient ? dbClient.query.bind(dbClient) : query;
  const result = await exec(`${EPR_LEDGER_SELECT} WHERE el.id = $1`, [entryId]);
  if (result.rows.length === 0) {
    return null;
  }

  let linked = null;
  if (includeLinked) {
    const linkedResult = await exec(
      `SELECT id, transaction_reference, entry_type, verified_recycled_weight_kg, credit_amount, credit_unit, conversion_basis, audit_notes, recorded_at
       FROM epr_ledger
       WHERE related_ledger_id = $1
       ORDER BY recorded_at ASC, id ASC`,
      [entryId]
    );
    linked = linkedResult.rows.map((r) => ({
      id: r.id,
      transactionReference: r.transaction_reference,
      entryType: r.entry_type,
      verifiedRecycledWeightKg: Number(r.verified_recycled_weight_kg),
      creditAmount: Number(r.credit_amount),
      creditUnit: r.credit_unit,
      conversionBasis: r.conversion_basis,
      auditNotes: r.audit_notes ?? null,
      recordedAt: r.recorded_at,
    }));
  }

  return formatEprLedgerEntry(result.rows[0], linked);
}

/**
 * Issues an auditable EPR CREDIT_ISSUED ledger entry for a VERIFIED recycling batch.
 * Security & business guarantees:
 * - ADMIN-only (enforced at route middleware).
 * - Requires explicit creditAmount and conversionBasis (zero hardcoded conversion rates).
 * - Locks recycling_batches and checks all linked collection_records are VERIFIED.
 * - Prevents duplicate CREDIT_ISSUED per batch (application lock + migration 004 partial unique index).
 * - Atomically marks linked COLLECTED pickup_requests as RECYCLED.
 */
export async function createEprLedgerEntry({
  adminId,
  recyclingBatchId,
  collectionRecordId = null,
  transactionReference = null,
  verifiedRecycledWeightKg = null,
  creditAmount,
  creditUnit = 'EPR_CREDIT',
  conversionBasis,
  auditNotes = null,
}) {
  await ensureBatchRecoverySchema();

  return withTransaction(async (client) => {
    const batchResult = await client.query(
      `SELECT id, batch_code, status, total_input_weight_kg, recovered_weight_kg, residue_weight_kg, replaces_batch_id, recovery_authorization_id
       FROM recycling_batches
       WHERE id = $1
       FOR UPDATE`,
      [recyclingBatchId]
    );

    if (batchResult.rows.length === 0) {
      throw createHttpError(404, 'Recycling batch not found.');
    }

    const batch = batchResult.rows[0];

    if (batch.status !== RECYCLING_BATCH_STATUSES.VERIFIED) {
      throw createHttpError(
        409,
        `EPR credits can only be issued for recycling batches in VERIFIED status. Current batch status: ${batch.status}.`
      );
    }

    if (batch.replaces_batch_id) {
      const origBatchResult = await client.query(
        `SELECT id, status FROM recycling_batches WHERE id = $1 FOR UPDATE`,
        [batch.replaces_batch_id]
      );
      if (
        origBatchResult.rows.length === 0 ||
        origBatchResult.rows[0].status !== RECYCLING_BATCH_STATUSES.REJECTED
      ) {
        throw createHttpError(
          409,
          'Replacement batch cannot generate EPR credits because its original batch is not in REJECTED status.'
        );
      }

      const origEprCheck = await client.query(
        `SELECT id FROM epr_ledger WHERE recycling_batch_id = $1 FOR UPDATE`,
        [batch.replaces_batch_id]
      );
      if (origEprCheck.rows.length > 0) {
        throw createHttpError(
          409,
          'Replacement batch cannot generate EPR credits because the original batch already has EPR ledger entries.'
        );
      }
    }

    // Check linked collection records exist and are all VERIFIED
    const effectiveItemsBatchId = batch.replaces_batch_id || recyclingBatchId;
    const itemsResult = await client.query(
      `SELECT rbi.collection_record_id, cr.actual_weight_kg, cr.verification_status, cr.pickup_request_id
       FROM recycling_batch_items rbi
       INNER JOIN collection_records cr ON cr.id = rbi.collection_record_id
       WHERE rbi.recycling_batch_id = $1
       FOR UPDATE OF cr`,
      [effectiveItemsBatchId]
    );

    if (itemsResult.rows.length === 0) {
      throw createHttpError(
        409,
        'Recycling batch cannot generate EPR credits because it has no linked collection records.'
      );
    }

    const unverifiedRecords = itemsResult.rows.filter(
      (r) => r.verification_status !== COLLECTION_VERIFICATION_STATUSES.VERIFIED
    );
    if (unverifiedRecords.length > 0) {
      throw createHttpError(
        409,
        'Recycling batch cannot generate EPR credits because one or more linked collection records are not VERIFIED.',
        {
          unverifiedCollectionRecordIds: unverifiedRecords.map(
            (r) => r.collection_record_id
          ),
        }
      );
    }

    if (collectionRecordId) {
      const belongsToBatch = itemsResult.rows.some(
        (r) => r.collection_record_id === collectionRecordId
      );
      if (!belongsToBatch) {
        throw createHttpError(
          400,
          'Specified collectionRecordId does not belong to the referenced recycling batch.'
        );
      }
    }

    const totalVerifiedCollectedWeightKg =
      Math.round(
        itemsResult.rows.reduce((sum, r) => sum + Number(r.actual_weight_kg), 0) * 1000
      ) / 1000;

    const batchRecoveredWeightKg = Number(batch.recovered_weight_kg);
    const effectiveRecycledWeightKg =
      verifiedRecycledWeightKg !== null
        ? verifiedRecycledWeightKg
        : batchRecoveredWeightKg;

    if (!Number.isFinite(effectiveRecycledWeightKg) || effectiveRecycledWeightKg <= 0) {
      throw createHttpError(
        409,
        'Recycling batch has no positive recovered weight recorded. Provide a positive verifiedRecycledWeightKg or record recovered output on the batch first.'
      );
    }

    if (
      batchRecoveredWeightKg > 0 &&
      effectiveRecycledWeightKg > batchRecoveredWeightKg
    ) {
      throw createHttpError(
        400,
        `verifiedRecycledWeightKg (${effectiveRecycledWeightKg} kg) cannot exceed the batch's recovered weight (${batchRecoveredWeightKg} kg).`
      );
    }

    if (
      effectiveRecycledWeightKg > Number(batch.total_input_weight_kg) ||
      effectiveRecycledWeightKg > totalVerifiedCollectedWeightKg
    ) {
      throw createHttpError(
        400,
        `verifiedRecycledWeightKg (${effectiveRecycledWeightKg} kg) cannot exceed batch input weight (${Number(batch.total_input_weight_kg)} kg) or verified collected weight (${totalVerifiedCollectedWeightKg} kg).`
      );
    }

    // Prevent duplicate CREDIT_ISSUED entry for the same recycling batch
    const duplicateCheck = await client.query(
      `SELECT id, transaction_reference
       FROM epr_ledger
       WHERE recycling_batch_id = $1 AND entry_type = $2
       FOR UPDATE`,
      [recyclingBatchId, EPR_ENTRY_TYPES.CREDIT_ISSUED]
    );

    if (duplicateCheck.rows.length > 0) {
      const existing = duplicateCheck.rows[0];
      throw createHttpError(
        409,
        `EPR credits have already been issued for this recycling batch (reference: ${existing.transaction_reference}). Create a linked adjustment or reversal instead.`,
        { existingLedgerId: existing.id }
      );
    }

    let createdLedgerId = null;
    const maxAttempts = transactionReference ? 1 : 3;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const candidateRef =
        transactionReference || generateEprTransactionReference('EPR');
      const savepoint = `sp_epr_issue_${attempt}`;
      await client.query(`SAVEPOINT ${savepoint}`);

      try {
        const insertResult = await client.query(
          `INSERT INTO epr_ledger (
             transaction_reference,
             recycling_batch_id,
             collection_record_id,
             entry_type,
             verified_recycled_weight_kg,
             credit_amount,
             credit_unit,
             conversion_basis,
             recorded_by,
             verified_by,
             related_ledger_id,
             audit_notes,
             recorded_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NULL, $11, NOW())
           RETURNING id`,
          [
            candidateRef,
            recyclingBatchId,
            collectionRecordId,
            EPR_ENTRY_TYPES.CREDIT_ISSUED,
            effectiveRecycledWeightKg,
            creditAmount,
            creditUnit,
            conversionBasis,
            adminId,
            adminId,
            auditNotes,
          ]
        );
        await client.query(`RELEASE SAVEPOINT ${savepoint}`);
        createdLedgerId = insertResult.rows[0].id;
        break;
      } catch (error) {
        await client.query(`ROLLBACK TO SAVEPOINT ${savepoint}`);
        const isRefCollision =
          error.code === '23505' &&
          typeof error.constraint === 'string' &&
          error.constraint.includes('transaction_reference');

        if (isRefCollision && transactionReference) {
          throw createHttpError(
            409,
            `An EPR ledger entry with transactionReference '${transactionReference}' already exists.`
          );
        }

        if (!isRefCollision || attempt === maxAttempts) {
          throw error;
        }
      }
    }

    // Mark linked COLLECTED pickup requests as RECYCLED atomically inside the same transaction
    const pickupIds = [...new Set(itemsResult.rows.map((r) => r.pickup_request_id))];
    if (pickupIds.length > 0) {
      await client.query(
        `UPDATE pickup_requests
         SET status = $1
         WHERE id = ANY($2::uuid[])
           AND status = $3
           AND assigned_partner_id IS NOT NULL`,
        [PICKUP_STATUSES.RECYCLED, pickupIds, PICKUP_STATUSES.COLLECTED]
      );
    }

    return fetchHydratedLedgerEntryById(client, createdLedgerId, { includeLinked: false });
  });
}

/**
 * Lists EPR ledger entries (ADMIN only) with pagination and type/date filtering.
 */
export async function listEprLedgerEntries({
  page = 1,
  limit = 10,
  entryType = null,
  recyclingBatchId = null,
  date = null,
  dateFrom = null,
  dateTo = null,
}) {
  const conditions = [];
  const params = [];

  if (entryType) {
    params.push(entryType);
    conditions.push(`el.entry_type = $${params.length}`);
  }

  if (recyclingBatchId) {
    params.push(recyclingBatchId);
    conditions.push(`el.recycling_batch_id = $${params.length}`);
  }

  if (date) {
    params.push(date);
    conditions.push(`el.recorded_at::date = $${params.length}::date`);
  }

  if (dateFrom) {
    params.push(dateFrom);
    conditions.push(`el.recorded_at::date >= $${params.length}::date`);
  }

  if (dateTo) {
    params.push(dateTo);
    conditions.push(`el.recorded_at::date <= $${params.length}::date`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const countResult = await query(
    `SELECT COUNT(*)::int AS total_items
     FROM epr_ledger el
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
    `${EPR_LEDGER_SELECT}
     ${whereClause}
     ORDER BY el.recorded_at DESC, el.id DESC
     LIMIT $${limitParamIdx} OFFSET $${offsetParamIdx}`,
    listParams
  );

  return {
    items: listResult.rows.map((row) => formatEprLedgerEntry(row)),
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
 * Retrieves an individual EPR ledger entry with linked batch info and child adjustments/reversals.
 */
export async function getEprLedgerEntryById({ entryId }) {
  const entry = await fetchHydratedLedgerEntryById(null, entryId, {
    includeLinked: true,
  });
  if (!entry) {
    throw createHttpError(404, 'EPR ledger entry not found.');
  }
  return entry;
}

/**
 * Appends a linked ADJUSTMENT or REVERSAL ledger entry without modifying or deleting the original.
 * Runs inside a PostgreSQL transaction with row locking and prevents duplicate reversals.
 */
export async function createEprLedgerAdjustment({
  adminId,
  originalLedgerId,
  entryType,
  reason,
  creditAmount = null,
  verifiedRecycledWeightKg = null,
  conversionBasis = null,
  transactionReference = null,
}) {
  return withTransaction(async (client) => {
    const originalResult = await client.query(
      `SELECT
         id,
         transaction_reference,
         recycling_batch_id,
         collection_record_id,
         entry_type,
         verified_recycled_weight_kg,
         credit_amount,
         credit_unit
       FROM epr_ledger
       WHERE id = $1
       FOR UPDATE`,
      [originalLedgerId]
    );

    if (originalResult.rows.length === 0) {
      throw createHttpError(404, 'Original EPR ledger entry not found.');
    }

    const original = originalResult.rows[0];

    if (original.entry_type === EPR_ENTRY_TYPES.REVERSAL) {
      throw createHttpError(
        409,
        'Cannot create an adjustment or reversal against a REVERSAL ledger entry.'
      );
    }

    // Prevent adjusting or reversing an entry that has already been reversed
    const existingReversalResult = await client.query(
      `SELECT id, transaction_reference
       FROM epr_ledger
       WHERE related_ledger_id = $1 AND entry_type = $2
       FOR UPDATE`,
      [original.id, EPR_ENTRY_TYPES.REVERSAL]
    );

    if (existingReversalResult.rows.length > 0) {
      const existingRev = existingReversalResult.rows[0];
      throw createHttpError(
        409,
        `Original ledger entry ${original.transaction_reference} has already been reversed (reversal reference: ${existingRev.transaction_reference}). Duplicate reversals or further adjustments are not allowed.`,
        { reversalLedgerId: existingRev.id }
      );
    }

    const originalWeightKg = Number(original.verified_recycled_weight_kg);
    const originalCreditAmount = Number(original.credit_amount);

    const effectiveWeightKg =
      verifiedRecycledWeightKg !== null ? verifiedRecycledWeightKg : originalWeightKg;

    if (effectiveWeightKg > originalWeightKg) {
      throw createHttpError(
        400,
        `verifiedRecycledWeightKg (${effectiveWeightKg} kg) cannot exceed the original entry's verified recycled weight (${originalWeightKg} kg).`
      );
    }

    let effectiveCreditAmount = creditAmount;
    if (entryType === EPR_ENTRY_TYPES.REVERSAL) {
      if (effectiveCreditAmount === null) {
        effectiveCreditAmount = originalCreditAmount;
      } else if (Math.abs(effectiveCreditAmount - originalCreditAmount) > 0.00001) {
        throw createHttpError(
          400,
          `REVERSAL creditAmount must match the original entry's credit amount (${originalCreditAmount}). Use ADJUSTMENT for partial modifications.`
        );
      }
    }

    const effectiveConversionBasis =
      conversionBasis ||
      `Reversal of ${original.transaction_reference}: ${reason}`;

    const refPrefix = entryType === EPR_ENTRY_TYPES.REVERSAL ? 'EPR-REV' : 'EPR-ADJ';
    const maxAttempts = transactionReference ? 1 : 3;
    let createdAdjustmentId = null;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const candidateRef =
        transactionReference || generateEprTransactionReference(refPrefix);
      const savepoint = `sp_epr_adj_${attempt}`;
      await client.query(`SAVEPOINT ${savepoint}`);

      try {
        const insertResult = await client.query(
          `INSERT INTO epr_ledger (
             transaction_reference,
             recycling_batch_id,
             collection_record_id,
             entry_type,
             verified_recycled_weight_kg,
             credit_amount,
             credit_unit,
             conversion_basis,
             recorded_by,
             verified_by,
             related_ledger_id,
             audit_notes,
             recorded_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, NOW())
           RETURNING id`,
          [
            candidateRef,
            original.recycling_batch_id,
            original.collection_record_id,
            entryType,
            effectiveWeightKg,
            effectiveCreditAmount,
            original.credit_unit,
            effectiveConversionBasis,
            adminId,
            adminId,
            original.id,
            `[${entryType} for ${original.transaction_reference}]: ${reason}`,
          ]
        );
        await client.query(`RELEASE SAVEPOINT ${savepoint}`);
        createdAdjustmentId = insertResult.rows[0].id;
        break;
      } catch (error) {
        await client.query(`ROLLBACK TO SAVEPOINT ${savepoint}`);
        const isRefCollision =
          error.code === '23505' &&
          typeof error.constraint === 'string' &&
          error.constraint.includes('transaction_reference');

        if (isRefCollision && transactionReference) {
          throw createHttpError(
            409,
            `An EPR ledger entry with transactionReference '${transactionReference}' already exists.`
          );
        }

        if (!isRefCollision || attempt === maxAttempts) {
          throw error;
        }
      }
    }

    return fetchHydratedLedgerEntryById(client, createdAdjustmentId, {
      includeLinked: false,
    });
  });
}
