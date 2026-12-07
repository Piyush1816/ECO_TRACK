import {
  isDatabaseConfigured as defaultIsDatabaseConfigured,
  query as defaultQuery,
  ensureLogisticsDispatchSchema as defaultEnsureLogisticsDispatchSchema,
  ensureLiveLogisticsSchema as defaultEnsureLiveLogisticsSchema,
} from '../../config/db.js';
import { ROLES } from '../../utils/constants.js';
import { isValidUuid } from '../../utils/validators.js';
import { extractStoredDeviceItems } from '../../utils/deviceItems.js';

const VERIFICATION_SELECT_SQL = `
  SELECT
    cr.id AS collection_record_id,
    cr.pickup_request_id,
    cr.collection_partner_id,
    partner.full_name AS partner_name,
    partner.email AS partner_email,
    cr.actual_weight_kg,
    cr.collection_date,
    cr.verification_status AS collection_verification_status,
    cr.verified_by AS collection_verified_by,
    verifier.full_name AS collection_verified_by_name,
    cr.verified_at AS collection_verified_at,
    cr.review_reason AS collection_review_reason,
    cr.notes AS collection_notes,
    cr.collected_device_items,
    cr.proof_photo_meta AS collection_proof_photo_meta,
    (cr.proof_photo_data IS NOT NULL AND LENGTH(cr.proof_photo_data) > 32) AS has_collection_proof_photo_data,
    cr.created_at AS collection_created_at,
    pr.request_code,
    pr.citizen_id,
    citizen.full_name AS citizen_name,
    pr.category_id,
    ec.code AS category_code,
    ec.name AS category_name,
    pr.items_summary,
    pr.device_items AS requested_device_items,
    pr.estimated_weight_kg,
    pr.pickup_address,
    pr.service_area,
    pr.status AS pickup_status,
    pr.assigned_recycler_id,
    dr.id AS delivery_record_id,
    dr.recycler_id AS delivery_recycler_id,
    recycler.full_name AS recycler_name,
    recycler.facility_name AS recycler_facility_name,
    dr.delivery_status,
    dr.delivered_weight_kg,
    dr.received_weight_kg,
    dr.weight_discrepancy_kg,
    dr.acknowledgement_ref,
    dr.delivery_notes,
    dr.receipt_notes,
    dr.rejection_reason AS delivery_rejection_reason,
    dr.proof_photo_meta AS delivery_proof_photo_meta,
    (dr.proof_photo_data IS NOT NULL AND LENGTH(dr.proof_photo_data) > 32) AS has_delivery_proof_photo_data,
    dr.started_at AS delivery_started_at,
    dr.delivered_at,
    dr.verified_at AS delivery_verified_at
  FROM collection_records cr
  INNER JOIN pickup_requests pr ON pr.id = cr.pickup_request_id
  INNER JOIN ewaste_categories ec ON ec.id = pr.category_id
  INNER JOIN users citizen ON citizen.id = pr.citizen_id
  INNER JOIN users partner ON partner.id = cr.collection_partner_id
  LEFT JOIN users verifier ON verifier.id = cr.verified_by
  LEFT JOIN delivery_records dr ON dr.collection_record_id = cr.id
  LEFT JOIN users recycler ON recycler.id = COALESCE(dr.recycler_id, pr.assigned_recycler_id)
`;

function createVerificationOwnershipError(message) {
  const err = new Error(message);
  err.statusCode = 403;
  err.code = 'AI_OWNERSHIP_FORBIDDEN';
  return err;
}

function formatVerificationRow(row, duplicateRecords = []) {
  return {
    collectionRecordId: row.collection_record_id,
    pickupRequestId: row.pickup_request_id,
    requestCode: row.request_code,
    pickupStatus: row.pickup_status,
    category: {
      id: row.category_id,
      code: row.category_code,
      name: row.category_name,
    },
    citizen: {
      id: row.citizen_id,
      fullName: row.citizen_name,
    },
    partner: {
      id: row.collection_partner_id,
      fullName: row.partner_name,
      email: row.partner_email,
    },
    estimatedWeightKg:
      row.estimated_weight_kg !== null && row.estimated_weight_kg !== undefined
        ? Number(row.estimated_weight_kg)
        : null,
    actualCollectedWeightKg:
      row.actual_weight_kg !== null && row.actual_weight_kg !== undefined
        ? Number(row.actual_weight_kg)
        : null,
    collectionDate: row.collection_date,
    collectionVerificationStatus: row.collection_verification_status,
    collectionVerifiedByName: row.collection_verified_by_name ?? null,
    collectionVerifiedAt: row.collection_verified_at ?? null,
    collectionReviewReason: row.collection_review_reason ?? null,
    collectionNotes: row.collection_notes ?? null,
    requestedItemsSummary: row.items_summary,
    requestedDeviceItems: extractStoredDeviceItems(row.requested_device_items),
    collectedDeviceItems: extractStoredDeviceItems(row.collected_device_items),
    collectionProofPhoto: {
      hasPhotoBinary: Boolean(row.has_collection_proof_photo_data),
      meta: row.collection_proof_photo_meta ?? null,
    },
    deliveryRecord: row.delivery_record_id
      ? {
          id: row.delivery_record_id,
          recyclerId: row.delivery_recycler_id,
          recyclerName: row.recycler_facility_name || row.recycler_name || null,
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
          hasProofPhotoBinary: Boolean(row.has_delivery_proof_photo_data),
          proofPhotoMeta: row.delivery_proof_photo_meta ?? null,
          startedAt: row.delivery_started_at ?? null,
          deliveredAt: row.delivered_at ?? null,
          verifiedAt: row.delivery_verified_at ?? null,
        }
      : null,
    potentialDuplicateRecords: duplicateRecords,
  };
}

export function extractVerificationCodeFromPrompt(promptText) {
  if (typeof promptText !== 'string') return null;
  const match = promptText.match(/\b((?:REQ|PR)-\d{4}-[A-Z0-9-]{3,16})\b/i);
  return match ? match[1].toUpperCase() : null;
}

/**
 * Read-only context provider for the Phase 3 Verification Agent.
 * Enforces strict role & ownership boundaries:
 * - COLLECTION_PARTNER can only inspect collection records they submitted.
 * - RECYCLER can only inspect collection/delivery records assigned or delivered to them.
 * - ADMIN can inspect any collection or delivery record.
 */
export function createVerificationContextProvider({
  isDatabaseConfigured = defaultIsDatabaseConfigured,
  query = defaultQuery,
  ensureDispatchSchema = defaultEnsureLogisticsDispatchSchema,
  ensureLiveSchema = defaultEnsureLiveLogisticsSchema,
} = {}) {
  async function findPotentialDuplicateCollections(row) {
    if (!row) return [];
    try {
      const dupRes = await query(
        `SELECT
           cr.id,
           pr.request_code,
           cr.actual_weight_kg,
           cr.collection_date,
           cr.verification_status
         FROM collection_records cr
         INNER JOIN pickup_requests pr ON pr.id = cr.pickup_request_id
         WHERE cr.id <> $1
           AND cr.collection_partner_id = $2
           AND pr.citizen_id = $3
           AND cr.collection_date = $4
         ORDER BY cr.created_at DESC
         LIMIT 5`,
        [
          row.collection_record_id,
          row.collection_partner_id,
          row.citizen_id,
          row.collection_date,
        ]
      );
      return dupRes.rows.map((r) => ({
        collectionRecordId: r.id,
        requestCode: r.request_code,
        actualWeightKg: Number(r.actual_weight_kg),
        collectionDate: r.collection_date,
        verificationStatus: r.verification_status,
      }));
    } catch {
      return [];
    }
  }

  function assertRoleOwnership(user, row) {
    if (user.role === ROLES.ADMIN) return;
    if (user.role === ROLES.COLLECTION_PARTNER) {
      if (row.collection_partner_id !== user.id) {
        throw createVerificationOwnershipError(
          'Collection partners can only run verification analysis on their own collection records.'
        );
      }
      return;
    }
    if (user.role === ROLES.RECYCLER) {
      const assignedRecyclerId = row.delivery_recycler_id || row.assigned_recycler_id;
      if (assignedRecyclerId !== user.id) {
        throw createVerificationOwnershipError(
          'Recyclers can only run verification analysis on deliveries assigned to their facility.'
        );
      }
      return;
    }
    throw createVerificationOwnershipError(
      'Your role is not authorized to inspect collection verification records.'
    );
  }

  async function resolveVerificationContext({
    user,
    collectionRecordId = null,
    pickupId = null,
    requestCode = null,
    prompt = '',
  }) {
    if (!isDatabaseConfigured()) {
      return {
        databaseAvailable: false,
        targetRecord: null,
      };
    }

    try {
      await ensureDispatchSchema();
      await ensureLiveSchema();
    } catch {
      // Proceed in read-only mode
    }

    const effectiveCode =
      (typeof requestCode === 'string' && requestCode.trim().toUpperCase()) ||
      extractVerificationCodeFromPrompt(prompt);

    let row = null;

    try {
      if (collectionRecordId && isValidUuid(collectionRecordId)) {
        const res = await query(
          `${VERIFICATION_SELECT_SQL} WHERE cr.id = $1 LIMIT 1`,
          [collectionRecordId.trim()]
        );
        row = res.rows[0] || null;
      } else if (pickupId && isValidUuid(pickupId)) {
        const res = await query(
          `${VERIFICATION_SELECT_SQL} WHERE cr.pickup_request_id = $1 LIMIT 1`,
          [pickupId.trim()]
        );
        row = res.rows[0] || null;
      } else if (effectiveCode) {
        const res = await query(
          `${VERIFICATION_SELECT_SQL} WHERE UPPER(pr.request_code) = $1 LIMIT 1`,
          [effectiveCode]
        );
        row = res.rows[0] || null;
      } else {
        // Default to most recent pending/relevant record for the caller's role
        if (user.role === ROLES.COLLECTION_PARTNER) {
          const res = await query(
            `${VERIFICATION_SELECT_SQL}
             WHERE cr.collection_partner_id = $1
             ORDER BY (cr.verification_status = 'PENDING') DESC, cr.created_at DESC
             LIMIT 1`,
            [user.id]
          );
          row = res.rows[0] || null;
        } else if (user.role === ROLES.RECYCLER) {
          const res = await query(
            `${VERIFICATION_SELECT_SQL}
             WHERE COALESCE(dr.recycler_id, pr.assigned_recycler_id) = $1
             ORDER BY (dr.delivery_status = 'AWAITING_VERIFICATION') DESC, cr.created_at DESC
             LIMIT 1`,
            [user.id]
          );
          row = res.rows[0] || null;
        } else if (user.role === ROLES.ADMIN) {
          const res = await query(
            `${VERIFICATION_SELECT_SQL}
             ORDER BY (cr.verification_status = 'PENDING') DESC, cr.created_at DESC
             LIMIT 1`
          );
          row = res.rows[0] || null;
        }
      }
    } catch {
      return {
        databaseAvailable: false,
        targetRecord: null,
      };
    }

    if (!row) {
      return {
        databaseAvailable: true,
        targetRecord: null,
      };
    }

    assertRoleOwnership(user, row);
    const duplicates = await findPotentialDuplicateCollections(row);

    return {
      databaseAvailable: true,
      targetRecord: formatVerificationRow(row, duplicates),
    };
  }

  return {
    resolveVerificationContext,
  };
}

export const defaultVerificationContextProvider = createVerificationContextProvider();
