import {
  isDatabaseConfigured as defaultIsDatabaseConfigured,
  query as defaultQuery,
  ensureBatchRecoverySchema as defaultEnsureBatchRecoverySchema,
} from '../../config/db.js';
import { ROLES } from '../../utils/constants.js';
import { isValidUuid } from '../../utils/validators.js';

const BATCH_CONTEXT_SELECT = `
  SELECT
    rb.id,
    rb.batch_code,
    rb.recycler_id,
    recycler.full_name AS recycler_name,
    recycler.facility_name AS recycler_facility_name,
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
    orig.status AS replaces_batch_status,
    rb.recovery_authorization_id,
    repl.id AS replacement_batch_id,
    repl.batch_code AS replacement_batch_code,
    repl.status AS replacement_batch_status,
    EXISTS (
      SELECT 1 FROM epr_ledger el
      WHERE el.recycling_batch_id = rb.id AND el.entry_type = 'CREDIT_ISSUED'
    ) AS has_epr_credit_issued,
    rb.created_at,
    rb.updated_at
  FROM recycling_batches rb
  INNER JOIN users recycler ON recycler.id = rb.recycler_id
  LEFT JOIN users verifier ON verifier.id = rb.verified_by
  LEFT JOIN recycling_batches orig ON orig.id = rb.replaces_batch_id
  LEFT JOIN recycling_batches repl ON repl.replaces_batch_id = rb.id
`;

function createRecyclingOwnershipError(message) {
  const err = new Error(message);
  err.statusCode = 403;
  err.code = 'AI_OWNERSHIP_FORBIDDEN';
  return err;
}

export function extractBatchCodeFromPrompt(promptText) {
  if (typeof promptText !== 'string') return null;
  const match = promptText.match(/\b(BATCH-\d{4}-[A-Z0-9-]{3,16})\b/i);
  return match ? match[1].toUpperCase() : null;
}

/**
 * Read-only context provider for the Phase 4 Recycling Agent.
 * Supports inspecting existing PostgreSQL recycling_batches (with linked collection_records)
 * OR evaluating an unsaved draftBatch payload while the Recycler is preparing a batch submission.
 */
export function createRecyclingContextProvider({
  isDatabaseConfigured = defaultIsDatabaseConfigured,
  query = defaultQuery,
  ensureRecoverySchema = defaultEnsureBatchRecoverySchema,
} = {}) {
  async function loadBatchItems(effectiveBatchId) {
    try {
      const res = await query(
        `SELECT
           rbi.id,
           rbi.collection_record_id,
           rbi.allocated_weight_kg,
           cr.actual_weight_kg,
           cr.verification_status,
           pr.request_code AS pickup_request_code,
           ec.code AS category_code,
           ec.name AS category_name,
           dr.delivery_status,
           dr.received_weight_kg
         FROM recycling_batch_items rbi
         INNER JOIN collection_records cr ON cr.id = rbi.collection_record_id
         INNER JOIN pickup_requests pr ON pr.id = cr.pickup_request_id
         INNER JOIN ewaste_categories ec ON ec.id = pr.category_id
         LEFT JOIN delivery_records dr ON dr.collection_record_id = cr.id
         WHERE rbi.recycling_batch_id = $1
         ORDER BY rbi.created_at ASC`,
        [effectiveBatchId]
      );
      return res.rows.map((r) => ({
        collectionRecordId: r.collection_record_id,
        allocatedWeightKg: Number(r.allocated_weight_kg),
        actualCollectedWeightKg: Number(r.actual_weight_kg),
        collectionVerificationStatus: r.verification_status,
        pickupRequestCode: r.pickup_request_code,
        categoryCode: r.category_code,
        categoryName: r.category_name,
        deliveryStatus: r.delivery_status ?? null,
        recyclerReceivedWeightKg:
          r.received_weight_kg !== null && r.received_weight_kg !== undefined
            ? Number(r.received_weight_kg)
            : null,
      }));
    } catch {
      return [];
    }
  }

  async function loadCandidateCollectionsForDraft(collectionRecordIds = []) {
    const validIds = Array.isArray(collectionRecordIds)
      ? collectionRecordIds.filter((id) => isValidUuid(id))
      : [];
    if (validIds.length === 0 || !isDatabaseConfigured()) return [];
    try {
      const res = await query(
        `SELECT
           cr.id AS collection_record_id,
           cr.actual_weight_kg,
           cr.verification_status,
           pr.request_code AS pickup_request_code,
           ec.code AS category_code,
           ec.name AS category_name,
           dr.delivery_status,
           dr.received_weight_kg
         FROM collection_records cr
         INNER JOIN pickup_requests pr ON pr.id = cr.pickup_request_id
         INNER JOIN ewaste_categories ec ON ec.id = pr.category_id
         LEFT JOIN delivery_records dr ON dr.collection_record_id = cr.id
         WHERE cr.id = ANY($1::uuid[])`,
        [validIds]
      );
      return res.rows.map((r) => ({
        collectionRecordId: r.collection_record_id,
        allocatedWeightKg: Number(r.actual_weight_kg),
        actualCollectedWeightKg: Number(r.actual_weight_kg),
        collectionVerificationStatus: r.verification_status,
        pickupRequestCode: r.pickup_request_code,
        categoryCode: r.category_code,
        categoryName: r.category_name,
        deliveryStatus: r.delivery_status ?? null,
        recyclerReceivedWeightKg:
          r.received_weight_kg !== null && r.received_weight_kg !== undefined
            ? Number(r.received_weight_kg)
            : null,
      }));
    } catch {
      return [];
    }
  }

  async function resolveRecyclingContext({
    user,
    batchId = null,
    batchCode = null,
    draftBatch = null,
    prompt = '',
  }) {
    if (draftBatch && typeof draftBatch === 'object') {
      const items = await loadCandidateCollectionsForDraft(draftBatch.collectionRecordIds);
      const computedInputKg =
        draftBatch.totalInputWeightKg !== undefined &&
        draftBatch.totalInputWeightKg !== null &&
        draftBatch.totalInputWeightKg !== ''
          ? Number(draftBatch.totalInputWeightKg)
          : items.reduce((sum, i) => sum + Number(i.allocatedWeightKg || 0), 0);

      return {
        mode: 'DRAFT_BATCH',
        databaseAvailable: isDatabaseConfigured(),
        targetBatch: {
          id: null,
          batchCode: draftBatch.batchCode || 'DRAFT-BATCH',
          isDraft: true,
          status: draftBatch.status || 'DRAFT',
          totalInputWeightKg: Number.isFinite(computedInputKg) ? computedInputKg : 0,
          recoveredWeightKg:
            draftBatch.recoveredWeightKg !== undefined &&
            draftBatch.recoveredWeightKg !== null &&
            draftBatch.recoveredWeightKg !== ''
              ? Number(draftBatch.recoveredWeightKg)
              : 0,
          residueWeightKg:
            draftBatch.residueWeightKg !== undefined &&
            draftBatch.residueWeightKg !== null &&
            draftBatch.residueWeightKg !== ''
              ? Number(draftBatch.residueWeightKg)
              : 0,
          processingMethod: draftBatch.processingMethod || null,
          notes: draftBatch.notes || null,
          items,
        },
      };
    }

    if (!isDatabaseConfigured()) {
      return {
        mode: 'STORED_BATCH',
        databaseAvailable: false,
        targetBatch: null,
      };
    }

    try {
      await ensureRecoverySchema();
    } catch {
      // Proceed read-only
    }

    const effectiveBatchCode =
      (typeof batchCode === 'string' && batchCode.trim().toUpperCase()) ||
      extractBatchCodeFromPrompt(prompt);

    let row = null;
    try {
      if (batchId && isValidUuid(batchId)) {
        const res = await query(`${BATCH_CONTEXT_SELECT} WHERE rb.id = $1 LIMIT 1`, [
          batchId.trim(),
        ]);
        row = res.rows[0] || null;
      } else if (effectiveBatchCode) {
        const res = await query(
          `${BATCH_CONTEXT_SELECT} WHERE UPPER(rb.batch_code) = $1 LIMIT 1`,
          [effectiveBatchCode]
        );
        row = res.rows[0] || null;
      } else if (user.role === ROLES.RECYCLER) {
        const res = await query(
          `${BATCH_CONTEXT_SELECT}
           WHERE rb.recycler_id = $1
           ORDER BY rb.updated_at DESC
           LIMIT 1`,
          [user.id]
        );
        row = res.rows[0] || null;
      } else if (user.role === ROLES.ADMIN) {
        const res = await query(
          `${BATCH_CONTEXT_SELECT}
           ORDER BY (rb.status = 'COMPLETED') DESC, rb.updated_at DESC
           LIMIT 1`
        );
        row = res.rows[0] || null;
      }
    } catch {
      return {
        mode: 'STORED_BATCH',
        databaseAvailable: false,
        targetBatch: null,
      };
    }

    if (!row) {
      return {
        mode: 'STORED_BATCH',
        databaseAvailable: true,
        targetBatch: null,
      };
    }

    if (user.role === ROLES.RECYCLER && row.recycler_id !== user.id) {
      throw createRecyclingOwnershipError(
        'Recyclers can only run Recycling Agent analysis on their own recycling batches.'
      );
    }

    const items = await loadBatchItems(row.replaces_batch_id || row.id);

    return {
      mode: 'STORED_BATCH',
      databaseAvailable: true,
      targetBatch: {
        id: row.id,
        batchCode: row.batch_code,
        isDraft: false,
        recycler: {
          id: row.recycler_id,
          fullName: row.recycler_name,
          facilityName: row.recycler_facility_name || row.recycler_name,
        },
        receivedDate: row.received_date,
        processedDate: row.processed_date ?? null,
        totalInputWeightKg: Number(row.total_input_weight_kg),
        recoveredWeightKg: Number(row.recovered_weight_kg),
        residueWeightKg: Number(row.residue_weight_kg),
        processingMethod: row.processing_method ?? null,
        status: row.status,
        verifiedByName: row.verified_by_name ?? null,
        verifiedAt: row.verified_at ?? null,
        reviewReason: row.review_reason ?? null,
        notes: row.notes ?? null,
        replacesBatchId: row.replaces_batch_id ?? null,
        replacesBatchCode: row.replaces_batch_code ?? null,
        replacesBatchStatus: row.replaces_batch_status ?? null,
        recoveryAuthorizationId: row.recovery_authorization_id ?? null,
        replacementBatchId: row.replacement_batch_id ?? null,
        replacementBatchCode: row.replacement_batch_code ?? null,
        hasEprCreditIssued: Boolean(row.has_epr_credit_issued),
        items,
      },
    };
  }

  return {
    resolveRecyclingContext,
  };
}

export const defaultRecyclingContextProvider = createRecyclingContextProvider();
