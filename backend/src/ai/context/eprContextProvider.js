import {
  isDatabaseConfigured as defaultIsDatabaseConfigured,
  query as defaultQuery,
  ensureBatchRecoverySchema as defaultEnsureBatchRecoverySchema,
} from '../../config/db.js';
import { ROLES, EPR_ENTRY_TYPES } from '../../utils/constants.js';
import { isValidUuid } from '../../utils/validators.js';
import { extractBatchCodeFromPrompt } from './recyclingContextProvider.js';

function createEprOwnershipError(message) {
  const err = new Error(message);
  err.statusCode = 403;
  err.code = 'AI_OWNERSHIP_FORBIDDEN';
  return err;
}

function normalizeOptionalNumber(value) {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

const EPR_BATCH_SELECT = `
  SELECT
    rb.id AS batch_id,
    rb.batch_code,
    rb.recycler_id,
    rb.status AS batch_status,
    rb.total_input_weight_kg,
    rb.recovered_weight_kg,
    rb.residue_weight_kg,
    rb.processing_method,
    rb.received_date,
    rb.processed_date,
    rb.verified_by,
    rb.verified_at,
    rb.review_reason,
    rb.notes,
    rb.replaces_batch_id,
    rb.recovery_authorization_id,
    rb.created_at,
    rb.updated_at,
    recycler_user.full_name AS recycler_name,
    recycler_user.facility_name AS recycler_facility_name,
    verifier_user.full_name AS verified_by_name,
    orig_rb.batch_code AS replaces_batch_code,
    orig_rb.status AS replaces_batch_status,
    bra.recovery_reason AS recovery_authorization_notes,
    bra.authorized_by AS recovery_authorized_by,
    bra.replacement_batch_id AS recovery_used_by_batch_id
  FROM recycling_batches rb
  INNER JOIN users recycler_user ON recycler_user.id = rb.recycler_id
  LEFT JOIN users verifier_user ON verifier_user.id = rb.verified_by
  LEFT JOIN recycling_batches orig_rb ON orig_rb.id = rb.replaces_batch_id
  LEFT JOIN recycling_batch_recovery_authorizations bra ON bra.id = rb.recovery_authorization_id
`;

export function createEprContextProvider({
  isDatabaseConfigured = defaultIsDatabaseConfigured,
  query = defaultQuery,
  ensureRecoverySchema = defaultEnsureBatchRecoverySchema,
} = {}) {
  async function resolveEprContext({
    user,
    batchId = null,
    batchCode = null,
    proposedConversionFactor = null,
    proposedConversionBasis = null,
    prompt = '',
  }) {
    if (!user || ![ROLES.RECYCLER, ROLES.ADMIN].includes(user.role)) {
      throw createEprOwnershipError(
        'Only Recyclers and Administrators can inspect EPR compliance context.'
      );
    }

    if (!isDatabaseConfigured()) {
      return {
        provider: 'epr-context-provider',
        databaseAvailable: false,
        found: false,
        batchContext: null,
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
        const res = await query(`${EPR_BATCH_SELECT} WHERE rb.id = $1 LIMIT 1`, [
          batchId.trim(),
        ]);
        row = res.rows[0] || null;
      } else if (effectiveBatchCode) {
        const res = await query(
          `${EPR_BATCH_SELECT} WHERE UPPER(rb.batch_code) = $1 LIMIT 1`,
          [effectiveBatchCode]
        );
        row = res.rows[0] || null;
      } else if (user.role === ROLES.RECYCLER) {
        const res = await query(
          `${EPR_BATCH_SELECT}
           WHERE rb.recycler_id = $1
           ORDER BY (rb.status = 'VERIFIED') DESC, (rb.status = 'COMPLETED') DESC, rb.updated_at DESC
           LIMIT 1`,
          [user.id]
        );
        row = res.rows[0] || null;
      } else {
        const res = await query(
          `${EPR_BATCH_SELECT}
           ORDER BY (rb.status = 'VERIFIED') DESC, (rb.status = 'COMPLETED') DESC, rb.updated_at DESC
           LIMIT 1`
        );
        row = res.rows[0] || null;
      }
    } catch {
      return {
        provider: 'epr-context-provider',
        databaseAvailable: false,
        found: false,
        batchContext: null,
      };
    }

    if (!row) {
      return {
        provider: 'epr-context-provider',
        databaseAvailable: true,
        found: false,
        batchContext: null,
      };
    }

    if (user.role === ROLES.RECYCLER && row.recycler_id !== user.id) {
      throw createEprOwnershipError(
        'Recyclers can only run EPR Compliance Agent analysis on their own recycling batches.'
      );
    }

    const effectiveItemsBatchId = row.replaces_batch_id || row.batch_id;
    let itemsRows = [];
    try {
      const itemsRes = await query(
        `SELECT
           rbi.collection_record_id,
           rbi.allocated_weight_kg,
           cr.pickup_request_id,
           cr.collection_partner_id AS partner_id,
           cr.actual_weight_kg AS collected_weight_kg,
           cr.verification_status AS collection_verification_status,
           cr.proof_photo_meta AS collection_proof_meta,
           (cr.proof_photo_data IS NOT NULL) AS has_collection_photo_binary,
           cr.verified_by AS collection_verified_by,
           cr.verified_at AS collection_verified_at,
           pr.request_code,
           pr.service_area,
           ec.code AS category_code,
           ec.name AS category_name,
           dr.id AS delivery_record_id,
           dr.delivery_status,
           dr.delivered_weight_kg,
           dr.received_weight_kg,
           dr.acknowledgement_ref,
           dr.proof_photo_meta AS delivery_proof_meta,
           (dr.proof_photo_data IS NOT NULL) AS has_delivery_photo_binary,
           dr.verified_by AS delivery_verified_by,
           dr.verified_at AS delivery_verified_at
         FROM recycling_batch_items rbi
         INNER JOIN collection_records cr ON cr.id = rbi.collection_record_id
         INNER JOIN pickup_requests pr ON pr.id = cr.pickup_request_id
         INNER JOIN ewaste_categories ec ON ec.id = pr.category_id
         LEFT JOIN delivery_records dr ON dr.collection_record_id = cr.id
         WHERE rbi.recycling_batch_id = $1
         ORDER BY rbi.created_at ASC, cr.id ASC`,
        [effectiveItemsBatchId]
      );
      itemsRows = itemsRes.rows;
    } catch {
      itemsRows = [];
    }

    const ledgerBatchIds = [row.batch_id];
    if (row.replaces_batch_id) {
      ledgerBatchIds.push(row.replaces_batch_id);
    }

    let ledgerRows = [];
    try {
      const ledgerRes = await query(
        `SELECT
           el.id,
           el.transaction_reference,
           el.entry_type,
           el.recycling_batch_id,
           el.collection_record_id,
           el.verified_recycled_weight_kg,
           el.credit_amount,
           el.credit_unit,
           el.conversion_basis,
           el.audit_notes,
           el.related_ledger_id,
           el.recorded_by,
           el.recorded_at,
           u.full_name AS recorded_by_name
         FROM epr_ledger el
         INNER JOIN users u ON u.id = el.recorded_by
         WHERE el.recycling_batch_id = ANY($1::uuid[])
         ORDER BY el.recorded_at ASC, el.id ASC`,
        [ledgerBatchIds]
      );
      ledgerRows = ledgerRes.rows;
    } catch {
      ledgerRows = [];
    }

    const mapLedgerRow = (entry) => ({
      id: entry.id,
      entryCode: entry.transaction_reference,
      transactionReference: entry.transaction_reference,
      entryType: entry.entry_type,
      recyclingBatchId: entry.recycling_batch_id,
      verifiedRecycledWeightKg: normalizeOptionalNumber(entry.verified_recycled_weight_kg),
      creditAmount: normalizeOptionalNumber(entry.credit_amount),
      signedCreditEffect:
        entry.entry_type === EPR_ENTRY_TYPES.REVERSAL
          ? -(normalizeOptionalNumber(entry.credit_amount) || 0)
          : normalizeOptionalNumber(entry.credit_amount) || 0,
      creditUnit: entry.credit_unit,
      conversionBasis: entry.conversion_basis,
      supportingNotes: entry.audit_notes ?? null,
      referenceEntryId: entry.related_ledger_id ?? null,
      recordedBy: entry.recorded_by,
      recordedByName: entry.recorded_by_name,
      recordedAt: entry.recorded_at,
    });

    const batchLedgerEntries = ledgerRows
      .filter((entry) => entry.recycling_batch_id === row.batch_id)
      .map(mapLedgerRow);

    const replacedBatchLedgerEntries = row.replaces_batch_id
      ? ledgerRows
          .filter((entry) => entry.recycling_batch_id === row.replaces_batch_id)
          .map(mapLedgerRow)
      : [];

    const inputWeightKg = normalizeOptionalNumber(row.total_input_weight_kg);
    const recoveredWeightKg = normalizeOptionalNumber(row.recovered_weight_kg);
    const residueWeightKg = normalizeOptionalNumber(row.residue_weight_kg);
    const recoveryPercentage =
      inputWeightKg && inputWeightKg > 0 && recoveredWeightKg !== null
        ? Math.round((recoveredWeightKg / inputWeightKg) * 10000) / 100
        : null;

    return {
      provider: 'epr-context-provider',
      databaseAvailable: true,
      found: true,
      batchContext: {
        batchId: row.batch_id,
        batchCode: row.batch_code,
        recyclerId: row.recycler_id,
        recyclerName: row.recycler_name,
        recyclerOrganization: row.recycler_facility_name || row.recycler_name,
        batchStatus: row.batch_status,
        inputWeightKg,
        recoveredWeightKg,
        residueWeightKg,
        recoveryPercentage,
        processingNotes: row.processing_method || row.notes || null,
        receivedDate: row.received_date,
        processedDate: row.processed_date,
        verifiedBy: row.verified_by,
        verifiedByName: row.verified_by_name || null,
        verifiedAt: row.verified_at,
        verificationNotes: row.review_reason || row.notes || null,
        replacesBatchId: row.replaces_batch_id || null,
        replacesBatchCode: row.replaces_batch_code || null,
        replacesBatchStatus: row.replaces_batch_status || null,
        recoveryAuthorizationId: row.recovery_authorization_id || null,
        recoveryAuthorizationNotes: row.recovery_authorization_notes || null,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        proposedConversionFactor: normalizeOptionalNumber(proposedConversionFactor),
        proposedConversionBasis: proposedConversionBasis
          ? String(proposedConversionBasis).trim()
          : null,
        items: itemsRows.map((item) => {
          const actualKg = normalizeOptionalNumber(item.collected_weight_kg);
          const isVerified = item.collection_verification_status === 'VERIFIED';
          return {
            collectionRecordId: item.collection_record_id,
            pickupRequestId: item.pickup_request_id,
            requestCode: item.request_code,
            ewasteCategory: item.category_name || item.category_code,
            categoryCode: item.category_code,
            serviceArea: item.service_area,
            collectedWeightKg: actualKg,
            verifiedWeightKg: isVerified ? actualKg : 0,
            collectionVerificationStatus: item.collection_verification_status,
            hasCollectionProof: Boolean(
              item.has_collection_photo_binary || item.collection_proof_meta
            ),
            collectionVerifiedBy: item.collection_verified_by,
            collectionVerifiedAt: item.collection_verified_at,
            deliveryRecordId: item.delivery_record_id,
            deliveryStatus: item.delivery_status,
            deliveredWeightKg: normalizeOptionalNumber(item.delivered_weight_kg),
            receivedWeightKg: normalizeOptionalNumber(item.received_weight_kg),
            acknowledgementRef: item.acknowledgement_ref || null,
            hasDeliveryProof: Boolean(
              item.has_delivery_photo_binary ||
                item.delivery_proof_meta ||
                (item.acknowledgement_ref && String(item.acknowledgement_ref).trim().length > 0)
            ),
            deliveryConfirmedBy: item.delivery_verified_by,
            deliveryConfirmedAt: item.delivery_verified_at,
          };
        }),
        ledgerEntries: batchLedgerEntries,
        replacedBatchLedgerEntries,
      },
    };
  }

  return {
    name: 'epr-context-provider',
    resolveEprContext,
    async provide({ user, requestContext = {} }) {
      return resolveEprContext({
        user,
        batchId: requestContext.batchId || requestContext.recyclingBatchId || null,
        batchCode: requestContext.batchCode || null,
        proposedConversionFactor: requestContext.proposedConversionFactor ?? null,
        proposedConversionBasis: requestContext.proposedConversionBasis ?? null,
        prompt: requestContext.prompt || '',
      });
    },
  };
}

export const defaultEprContextProvider = createEprContextProvider();
