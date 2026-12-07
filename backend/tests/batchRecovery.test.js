import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

import {
  ROLES,
  PICKUP_STATUSES,
  COLLECTION_VERIFICATION_STATUSES,
  DELIVERY_STATUSES,
  RECYCLING_BATCH_STATUSES,
  BATCH_RECOVERY_STATUSES,
} from '../src/utils/constants.js';
import {
  validateAuthorizeRecoveryPayload,
  validateListRecoveryAuthorizationsQuery,
  validateCreateReplacementBatchPayload,
} from '../src/utils/batchRecoveryValidators.js';
import { createBatchRecoveryService } from '../src/services/batchRecoveryServiceCore.js';
import { createAdminService } from '../src/services/adminServiceCore.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BACKEND_ROOT = path.resolve(__dirname, '..');

const IDS = {
  ADMIN: '11111111-1111-4111-8111-111111111111',
  RECYCLER_PRITAM: '22222222-2222-4222-8222-222222222222',
  RECYCLER_OTHER: '33333333-3333-4333-8333-333333333333',
  CITIZEN: '44444444-4444-4444-8444-444444444444',
  CATEGORY: '55555555-5555-4555-8555-555555555555',
  PICKUP_1: '66666666-6666-4666-8666-666666666666',
  COLLECTION_1: '77777777-7777-4777-8777-777777777777',
  DELIVERY_1: '88888888-8888-4888-8888-888888888888',
  BATCH_DIST1: '99999999-9999-4999-8999-999999999999',
  BATCH_OTHER: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  BATCH_ITEM_1: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
};

/**
 * In-memory transactional harness modeling PostgreSQL tables, FOR UPDATE row locks,
 * SAVEPOINTs, and unique constraints from migrations 001..009 for deterministic unit tests.
 */
function createRecoveryTestDb(overrides = {}) {
  const nowIso = '2026-11-28T10:00:00.000Z';

  const state = {
    users: [
      {
        id: IDS.ADMIN,
        full_name: 'Admin User',
        email: 'admin@ecotrack.test',
        role: ROLES.ADMIN,
        is_active: true,
      },
      {
        id: IDS.RECYCLER_PRITAM,
        full_name: 'Pritam',
        email: 'pritam@ecotrack.test',
        role: ROLES.RECYCLER,
        is_active: true,
      },
      {
        id: IDS.RECYCLER_OTHER,
        full_name: 'Other Recycler',
        email: 'other@ecotrack.test',
        role: ROLES.RECYCLER,
        is_active: true,
      },
      {
        id: IDS.CITIZEN,
        full_name: 'Citizen User',
        email: 'citizen@ecotrack.test',
        role: ROLES.CITIZEN,
        is_active: true,
      },
    ],
    categories: [
      {
        id: IDS.CATEGORY,
        code: 'SMALL_IT',
        name: 'Small IT & Accessories',
      },
    ],
    pickups: [
      {
        id: IDS.PICKUP_1,
        request_code: 'PKP-2026-DIST1',
        category_id: IDS.CATEGORY,
        status: PICKUP_STATUSES.DELIVERED_TO_RECYCLER,
      },
    ],
    collectionRecords: [
      {
        id: IDS.COLLECTION_1,
        pickup_request_id: IDS.PICKUP_1,
        actual_weight_kg: 0.5,
        collection_date: nowIso,
        verification_status: COLLECTION_VERIFICATION_STATUSES.VERIFIED,
      },
    ],
    deliveryRecords: [
      {
        id: IDS.DELIVERY_1,
        collection_record_id: IDS.COLLECTION_1,
        recycler_id: IDS.RECYCLER_PRITAM,
        delivery_status: DELIVERY_STATUSES.VERIFIED,
      },
    ],
    batches: [
      {
        id: IDS.BATCH_DIST1,
        batch_code: 'DIST1',
        recycler_id: IDS.RECYCLER_PRITAM,
        received_date: nowIso,
        processed_date: null,
        total_input_weight_kg: 0.5,
        recovered_weight_kg: 0.2,
        residue_weight_kg: 0.3,
        processing_method: 'Manual Sorting & Dismantling',
        status: RECYCLING_BATCH_STATUSES.REJECTED,
        verified_by: IDS.ADMIN,
        verified_at: '2026-11-28T11:30:00.000Z',
        review_reason: 'jdrxtrct',
        notes: 'Initial batch',
        replaces_batch_id: null,
        recovery_authorization_id: null,
        created_at: nowIso,
        updated_at: '2026-11-28T11:30:00.000Z',
      },
    ],
    batchItems: [
      {
        id: IDS.BATCH_ITEM_1,
        recycling_batch_id: IDS.BATCH_DIST1,
        collection_record_id: IDS.COLLECTION_1,
        allocated_weight_kg: 0.5,
        created_at: nowIso,
      },
    ],
    eprLedger: [],
    recoveryAuthorizations: [],
    ...overrides,
  };

  // Optional delay hook to test concurrent race conditions deterministically
  let simulateDelayMs = 0;
  let serializeTransactions = true;
  let txTail = Promise.resolve();

  function cloneState(s) {
    return JSON.parse(JSON.stringify(s));
  }

  function findUser(s, id) {
    return s.users.find((u) => u.id === id) || null;
  }

  function hydrateAuthorizationRow(s, rbra) {
    const admin = findUser(s, rbra.authorized_by);
    const recycler = findUser(s, rbra.recycler_id);
    const ob = s.batches.find((b) => b.id === rbra.original_batch_id);
    const obVer = ob?.verified_by ? findUser(s, ob.verified_by) : null;
    const rb = rbra.replacement_batch_id
      ? s.batches.find((b) => b.id === rbra.replacement_batch_id)
      : null;
    const replacementHasEpr = rb
      ? s.eprLedger.some(
          (e) => e.recycling_batch_id === rb.id && e.entry_type === 'CREDIT_ISSUED'
        )
      : false;

    return {
      ...rbra,
      authorized_by_name: admin?.full_name ?? null,
      authorized_by_email: admin?.email ?? null,
      recycler_name: recycler?.full_name ?? null,
      recycler_email: recycler?.email ?? null,
      original_batch_code: ob?.batch_code ?? null,
      original_batch_status: ob?.status ?? null,
      original_total_input_weight_kg: ob?.total_input_weight_kg ?? 0,
      original_recovered_weight_kg: ob?.recovered_weight_kg ?? 0,
      original_residue_weight_kg: ob?.residue_weight_kg ?? 0,
      original_processing_method: ob?.processing_method ?? null,
      original_notes: ob?.notes ?? null,
      original_review_reason: ob?.review_reason ?? null,
      original_verified_by: ob?.verified_by ?? null,
      original_verified_by_name: obVer?.full_name ?? null,
      original_verified_by_email: obVer?.email ?? null,
      original_verified_at: ob?.verified_at ?? null,
      original_received_date: ob?.received_date ?? null,
      original_processed_date: ob?.processed_date ?? null,
      replacement_batch_code: rb?.batch_code ?? null,
      replacement_batch_status: rb?.status ?? null,
      replacement_total_input_weight_kg: rb ? rb.total_input_weight_kg : null,
      replacement_recovered_weight_kg: rb ? rb.recovered_weight_kg : null,
      replacement_residue_weight_kg: rb ? rb.residue_weight_kg : null,
      replacement_created_at: rb ? rb.created_at : null,
      replacement_has_epr_credit_issued: replacementHasEpr,
    };
  }

  function hydrateReplacementBatchRow(s, rb) {
    const recycler = findUser(s, rb.recycler_id);
    const verifier = rb.verified_by ? findUser(s, rb.verified_by) : null;
    const orig = rb.replaces_batch_id
      ? s.batches.find((b) => b.id === rb.replaces_batch_id)
      : null;
    const itemSourceBatchId = rb.replaces_batch_id || rb.id;
    const itemCount = s.batchItems.filter(
      (item) => item.recycling_batch_id === itemSourceBatchId
    ).length;
    const hasEpr = s.eprLedger.some(
      (e) => e.recycling_batch_id === rb.id && e.entry_type === 'CREDIT_ISSUED'
    );
    return {
      ...rb,
      recycler_name: recycler?.full_name ?? null,
      verified_by_name: verifier?.full_name ?? null,
      replaces_batch_code: orig?.batch_code ?? null,
      item_count: itemCount,
      has_epr_credit_issued: hasEpr,
    };
  }

  async function executeSql(targetState, sql, params = [], savepoints = null) {
    const norm = sql.replace(/\s+/g, ' ').trim();

    if (simulateDelayMs > 0) {
      await new Promise((r) => setTimeout(r, simulateDelayMs));
    }

    if (norm.startsWith('SAVEPOINT ')) {
      const name = norm.slice('SAVEPOINT '.length).trim();
      if (savepoints) savepoints.set(name, cloneState(targetState));
      return { rows: [], rowCount: 0 };
    }
    if (norm.startsWith('RELEASE SAVEPOINT ')) {
      const name = norm.slice('RELEASE SAVEPOINT '.length).trim();
      if (savepoints) savepoints.delete(name);
      return { rows: [], rowCount: 0 };
    }
    if (norm.startsWith('ROLLBACK TO SAVEPOINT ')) {
      const name = norm.slice('ROLLBACK TO SAVEPOINT '.length).trim();
      if (savepoints && savepoints.has(name)) {
        const snapshot = savepoints.get(name);
        Object.keys(targetState).forEach((k) => {
          targetState[k] = snapshot[k];
        });
      }
      return { rows: [], rowCount: 0 };
    }

    // 1. Evaluate batch lookup with recycler/verifier join
    if (
      norm.includes('FROM recycling_batches rb') &&
      norm.includes('INNER JOIN users rec ON rec.id = rb.recycler_id') &&
      norm.includes('WHERE rb.id = $1')
    ) {
      const batch = targetState.batches.find((b) => b.id === params[0]);
      if (!batch) return { rows: [], rowCount: 0 };
      const rec = findUser(targetState, batch.recycler_id);
      const ver = batch.verified_by ? findUser(targetState, batch.verified_by) : null;
      return {
        rows: [
          {
            ...batch,
            recycler_name: rec.full_name,
            recycler_email: rec.email,
            recycler_role: rec.role,
            recycler_is_active: rec.is_active,
            verified_by_name: ver?.full_name ?? null,
            verified_by_email: ver?.email ?? null,
          },
        ],
        rowCount: 1,
      };
    }

    // 2. Replacement batch hydrated select
    if (
      norm.includes('FROM recycling_batches rb') &&
      norm.includes('INNER JOIN users recycler ON recycler.id = rb.recycler_id') &&
      norm.includes('WHERE rb.id = $1')
    ) {
      const batch = targetState.batches.find((b) => b.id === params[0]);
      if (!batch) return { rows: [], rowCount: 0 };
      return { rows: [hydrateReplacementBatchRow(targetState, batch)], rowCount: 1 };
    }

    // 3. Linked items for batch
    if (
      norm.includes('FROM recycling_batch_items rbi') &&
      norm.includes('WHERE rbi.recycling_batch_id = $1')
    ) {
      const items = targetState.batchItems
        .filter((rbi) => rbi.recycling_batch_id === params[0])
        .map((rbi) => {
          const cr = targetState.collectionRecords.find(
            (c) => c.id === rbi.collection_record_id
          );
          const pr = targetState.pickups.find((p) => p.id === cr.pickup_request_id);
          const ec = targetState.categories.find((c) => c.id === pr.category_id);
          const dr = targetState.deliveryRecords.find(
            (d) => d.collection_record_id === cr.id
          );
          return {
            id: rbi.id,
            collection_record_id: rbi.collection_record_id,
            allocated_weight_kg: rbi.allocated_weight_kg,
            created_at: rbi.created_at,
            actual_weight_kg: cr.actual_weight_kg,
            collection_date: cr.collection_date,
            verification_status: cr.verification_status,
            pickup_request_id: cr.pickup_request_id,
            pickup_request_code: pr.request_code,
            pickup_status: pr.status,
            category_id: ec.id,
            category_code: ec.code,
            category_name: ec.name,
            delivery_record_id: dr?.id ?? null,
            delivery_status: dr?.delivery_status ?? null,
            delivery_recycler_id: dr?.recycler_id ?? null,
          };
        });
      return { rows: items, rowCount: items.length };
    }

    // 4. Other batch allocation conflict check
    if (
      norm.includes('FROM recycling_batch_items') &&
      norm.includes('collection_record_id = ANY($1::uuid[])') &&
      norm.includes('recycling_batch_id <> $2')
    ) {
      const idSet = new Set(params[0]);
      const excludeBatchId = params[1];
      const conflicts = targetState.batchItems
        .filter(
          (rbi) =>
            idSet.has(rbi.collection_record_id) &&
            rbi.recycling_batch_id !== excludeBatchId
        )
        .map((rbi) => {
          const b = targetState.batches.find((x) => x.id === rbi.recycling_batch_id);
          return {
            collection_record_id: rbi.collection_record_id,
            recycling_batch_id: rbi.recycling_batch_id,
            batch_code: b?.batch_code ?? 'OTHER',
            status: b?.status ?? 'RECEIVED',
          };
        });
      return { rows: conflicts, rowCount: conflicts.length };
    }

    // 5. EPR ledger checks (by recycling_batch_id or collection_record_id)
    if (
      norm.includes('FROM epr_ledger') &&
      norm.includes('WHERE recycling_batch_id = $1')
    ) {
      const rows = targetState.eprLedger.filter((e) => e.recycling_batch_id === params[0]);
      return { rows, rowCount: rows.length };
    }
    if (
      norm.includes('FROM epr_ledger') &&
      norm.includes('WHERE collection_record_id = ANY($1::uuid[])')
    ) {
      const idSet = new Set(params[0]);
      const rows = targetState.eprLedger.filter((e) =>
        idSet.has(e.collection_record_id)
      );
      return { rows, rowCount: rows.length };
    }

    // 6. Existing recovery authorizations for original batch
    if (
      norm.includes('FROM recycling_batch_recovery_authorizations') &&
      norm.includes("WHERE original_batch_id = $1 AND status IN ('AUTHORIZED', 'USED')")
    ) {
      const rows = targetState.recoveryAuthorizations.filter(
        (a) =>
          a.original_batch_id === params[0] &&
          (a.status === 'AUTHORIZED' || a.status === 'USED')
      );
      return { rows, rowCount: rows.length };
    }

    // 7. Existing replacement batch by replaces_batch_id (or recovery_authorization_id)
    if (
      norm.includes('FROM recycling_batches') &&
      norm.includes('WHERE replaces_batch_id = $1 OR recovery_authorization_id = $2')
    ) {
      const rows = targetState.batches.filter(
        (b) =>
          b.replaces_batch_id === params[0] || b.recovery_authorization_id === params[1]
      );
      return { rows, rowCount: rows.length };
    }
    if (
      norm.includes('FROM recycling_batches') &&
      norm.includes('WHERE replaces_batch_id = $1')
    ) {
      const rows = targetState.batches.filter((b) => b.replaces_batch_id === params[0]);
      return { rows, rowCount: rows.length };
    }

    // 8. Lock authorization by id
    if (
      norm.includes('FROM recycling_batch_recovery_authorizations') &&
      !norm.includes('INNER JOIN') &&
      norm.includes('WHERE id = $1')
    ) {
      const row = targetState.recoveryAuthorizations.find((a) => a.id === params[0]);
      return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
    }

    // 9. Lock original batch by id (non-joined)
    if (
      norm.includes('FROM recycling_batches') &&
      !norm.includes('JOIN') &&
      norm.includes('WHERE id = $1')
    ) {
      const row = targetState.batches.find((b) => b.id === params[0]);
      return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
    }

    // 10. INSERT INTO recycling_batch_recovery_authorizations
    if (norm.startsWith('INSERT INTO recycling_batch_recovery_authorizations')) {
      const [originalBatchId, recyclerId, authorizedBy, recoveryReason, status] = params;
      const conflict = targetState.recoveryAuthorizations.find(
        (a) =>
          a.original_batch_id === originalBatchId &&
          (a.status === 'AUTHORIZED' || a.status === 'USED')
      );
      if (conflict) {
        const err = new Error('duplicate key value violates unique constraint');
        err.code = '23505';
        err.constraint = 'uq_recovery_active_or_used_per_original_batch';
        throw err;
      }
      const id = crypto.randomUUID();
      const ts = new Date().toISOString();
      targetState.recoveryAuthorizations.push({
        id,
        original_batch_id: originalBatchId,
        recycler_id: recyclerId,
        authorized_by: authorizedBy,
        recovery_reason: recoveryReason,
        authorized_at: ts,
        status,
        replacement_batch_id: null,
        used_at: null,
        created_at: ts,
        updated_at: ts,
      });
      return { rows: [{ id }], rowCount: 1 };
    }

    // 11. INSERT INTO recycling_batches (replacement batch)
    if (norm.startsWith('INSERT INTO recycling_batches')) {
      const [
        batchCode,
        recyclerId,
        totalInputWeightKg,
        recoveredWeightKg,
        residueWeightKg,
        processingMethod,
        status,
        notes,
        replacesBatchId,
        recoveryAuthorizationId,
      ] = params;

      if (targetState.batches.some((b) => b.batch_code === batchCode)) {
        const err = new Error('duplicate batch_code');
        err.code = '23505';
        err.constraint = 'recycling_batches_batch_code_key';
        throw err;
      }
      if (
        replacesBatchId &&
        targetState.batches.some((b) => b.replaces_batch_id === replacesBatchId)
      ) {
        const err = new Error('duplicate replaces_batch_id');
        err.code = '23505';
        err.constraint = 'uq_recycling_batches_replaces_batch_id';
        throw err;
      }
      if (
        recoveryAuthorizationId &&
        targetState.batches.some(
          (b) => b.recovery_authorization_id === recoveryAuthorizationId
        )
      ) {
        const err = new Error('duplicate recovery_authorization_id');
        err.code = '23505';
        err.constraint = 'uq_recycling_batches_recovery_auth_id';
        throw err;
      }

      const id = crypto.randomUUID();
      const ts = new Date().toISOString();
      targetState.batches.push({
        id,
        batch_code: batchCode,
        recycler_id: recyclerId,
        received_date: ts,
        processed_date: null,
        total_input_weight_kg: totalInputWeightKg,
        recovered_weight_kg: recoveredWeightKg,
        residue_weight_kg: residueWeightKg,
        processing_method: processingMethod,
        status,
        verified_by: null,
        verified_at: null,
        review_reason: null,
        notes,
        replaces_batch_id: replacesBatchId,
        recovery_authorization_id: recoveryAuthorizationId,
        created_at: ts,
        updated_at: ts,
      });
      return { rows: [{ id }], rowCount: 1 };
    }

    // 12. UPDATE recycling_batch_recovery_authorizations SET status = $1 ...
    if (norm.startsWith('UPDATE recycling_batch_recovery_authorizations')) {
      const [nextStatus, replacementBatchId, authId, expectedStatus] = params;
      const auth = targetState.recoveryAuthorizations.find(
        (a) =>
          a.id === authId &&
          a.status === expectedStatus &&
          a.replacement_batch_id === null
      );
      if (!auth) return { rows: [], rowCount: 0 };
      const ts = new Date().toISOString();
      auth.status = nextStatus;
      auth.replacement_batch_id = replacementBatchId;
      auth.used_at = ts;
      auth.updated_at = ts;
      return { rows: [{ id: auth.id }], rowCount: 1 };
    }

    // 13. Hydrated authorization by id
    if (
      norm.includes('FROM recycling_batch_recovery_authorizations rbra') &&
      norm.includes('WHERE rbra.id = $1')
    ) {
      const auth = targetState.recoveryAuthorizations.find((a) => a.id === params[0]);
      if (!auth) return { rows: [], rowCount: 0 };
      return { rows: [hydrateAuthorizationRow(targetState, auth)], rowCount: 1 };
    }

    // 14. List recovery authorizations (count + paginated select)
    if (norm.includes('FROM recycling_batch_recovery_authorizations rbra')) {
      let filtered = [...targetState.recoveryAuthorizations];

      const recMatch = norm.match(/rbra\.recycler_id = \$(\d+)/);
      if (recMatch) {
        const val = params[Number(recMatch[1]) - 1];
        filtered = filtered.filter((a) => a.recycler_id === val);
      }
      const statusMatch = norm.match(/rbra\.status = \$(\d+)/);
      if (statusMatch) {
        const val = params[Number(statusMatch[1]) - 1];
        filtered = filtered.filter((a) => a.status === val);
      }
      const batchMatch = norm.match(/rbra\.original_batch_id = \$(\d+)/);
      if (batchMatch) {
        const val = params[Number(batchMatch[1]) - 1];
        filtered = filtered.filter((a) => a.original_batch_id === val);
      }

      if (norm.startsWith('SELECT COUNT(*)::int AS total_items')) {
        return { rows: [{ total_items: filtered.length }], rowCount: 1 };
      }

      const limitMatch = norm.match(/LIMIT \$(\d+) OFFSET \$(\d+)/);
      const limit = limitMatch ? Number(params[Number(limitMatch[1]) - 1]) : 20;
      const offset = limitMatch ? Number(params[Number(limitMatch[2]) - 1]) : 0;
      const sliced = filtered.slice(offset, offset + limit);
      return {
        rows: sliced.map((a) => hydrateAuthorizationRow(targetState, a)),
        rowCount: sliced.length,
      };
    }

    // 15. Admin reviewRecyclingBatch support (Stage 7 + recovery awareness)
    if (
      norm.includes('SELECT id, batch_code, recycler_id, total_input_weight_kg') &&
      norm.includes('FROM recycling_batches WHERE id = $1 FOR UPDATE')
    ) {
      const batch = targetState.batches.find((b) => b.id === params[0]);
      return { rows: batch ? [batch] : [], rowCount: batch ? 1 : 0 };
    }
    if (
      norm.includes('SELECT replaces_batch_id, recovery_authorization_id') &&
      norm.includes('FROM recycling_batches WHERE id = $1')
    ) {
      const batch = targetState.batches.find((b) => b.id === params[0]);
      return { rows: batch ? [batch] : [], rowCount: batch ? 1 : 0 };
    }
    if (
      norm.includes('SELECT id, status FROM recycling_batches WHERE id = $1 FOR UPDATE')
    ) {
      const batch = targetState.batches.find((b) => b.id === params[0]);
      return {
        rows: batch ? [{ id: batch.id, status: batch.status }] : [],
        rowCount: batch ? 1 : 0,
      };
    }
    if (
      norm.includes('SELECT rbi.collection_record_id, cr.actual_weight_kg, cr.verification_status') &&
      norm.includes('WHERE rbi.recycling_batch_id = $1')
    ) {
      const rows = targetState.batchItems
        .filter((i) => i.recycling_batch_id === params[0])
        .map((i) => {
          const cr = targetState.collectionRecords.find(
            (c) => c.id === i.collection_record_id
          );
          return {
            collection_record_id: i.collection_record_id,
            actual_weight_kg: cr.actual_weight_kg,
            verification_status: cr.verification_status,
          };
        });
      return { rows, rowCount: rows.length };
    }
    if (norm.startsWith('UPDATE recycling_batches SET status = $1')) {
      const [status, verifiedBy, reviewReason, batchId] = params;
      const batch = targetState.batches.find((b) => b.id === batchId);
      if (!batch) return { rows: [], rowCount: 0 };
      batch.status = status;
      batch.verified_by = verifiedBy;
      batch.verified_at = new Date().toISOString();
      batch.review_reason = reviewReason;
      return { rows: [{ id: batch.id }], rowCount: 1 };
    }
    if (
      norm.includes('FROM recycling_batches rb') &&
      norm.includes('LEFT JOIN recycling_batches rep ON rep.replaces_batch_id = rb.id') &&
      norm.includes('WHERE rb.id = $1')
    ) {
      const batch = targetState.batches.find((b) => b.id === params[0]);
      if (!batch) return { rows: [], rowCount: 0 };
      const rec = findUser(targetState, batch.recycler_id);
      const ver = batch.verified_by ? findUser(targetState, batch.verified_by) : null;
      const orig = batch.replaces_batch_id
        ? targetState.batches.find((b) => b.id === batch.replaces_batch_id)
        : null;
      const rep = targetState.batches.find((b) => b.replaces_batch_id === batch.id);
      const itemSourceBatchId = batch.replaces_batch_id || batch.id;
      return {
        rows: [
          {
            ...batch,
            recycler_name: rec.full_name,
            recycler_email: rec.email,
            verified_by_name: ver?.full_name ?? null,
            verified_by_email: ver?.email ?? null,
            replaces_batch_code: orig?.batch_code ?? null,
            replacement_batch_id: rep?.id ?? null,
            replacement_batch_code: rep?.batch_code ?? null,
            replacement_batch_status: rep?.status ?? null,
            item_count: targetState.batchItems.filter(
              (i) => i.recycling_batch_id === itemSourceBatchId
            ).length,
            has_epr_credit_issued: targetState.eprLedger.some(
              (e) => e.recycling_batch_id === batch.id && e.entry_type === 'CREDIT_ISSUED'
            ),
          },
        ],
        rowCount: 1,
      };
    }

    throw new Error(`Unhandled test SQL: ${norm}`);
  }

  async function query(sql, params = []) {
    return executeSql(state, sql, params, null);
  }

  async function withTransaction(fn) {
    const run = async () => {
      const txState = cloneState(state);
      const savepoints = new Map();
      const client = {
        query: (sql, params = []) => executeSql(txState, sql, params, savepoints),
      };
      const result = await fn(client);
      // Commit atomically to live in-memory state
      Object.keys(state).forEach((k) => {
        state[k] = txState[k];
      });
      return result;
    };

    if (!serializeTransactions) {
      return run();
    }

    // Serialize transaction execution just like PostgreSQL row locks (`FOR UPDATE`)
    const next = txTail.then(run, run);
    txTail = next.catch(() => {});
    return next;
  }

  return {
    state,
    query,
    withTransaction,
    setSimulateDelayMs(ms) {
      simulateDelayMs = ms;
    },
    setSerializeTransactions(val) {
      serializeTransactions = val;
    },
  };
}

// ============================================================================
// TEST 1: Eligible REJECTED batch (DIST1 profile) can be authorized by Admin
// ============================================================================
test('1. Eligible REJECTED batch (DIST1 profile) passes eligibility and can be authorized by Admin', async () => {
  const db = createRecoveryTestDb();
  const service = createBatchRecoveryService({
    query: db.query,
    withTransaction: db.withTransaction,
  });

  const eligibility = await service.getBatchRecoveryEligibility({
    batchId: IDS.BATCH_DIST1,
  });

  assert.equal(eligibility.eligible, true);
  assert.equal(eligibility.reasons.length, 0);
  assert.equal(eligibility.originalBatch.batchCode, 'DIST1');
  assert.equal(eligibility.originalBatch.status, RECYCLING_BATCH_STATUSES.REJECTED);
  assert.equal(eligibility.originalBatch.totalInputWeightKg, 0.5);
  assert.equal(eligibility.originalBatch.recoveredWeightKg, 0.2);
  assert.equal(eligibility.originalBatch.residueWeightKg, 0.3);
  assert.equal(eligibility.originalBatch.reviewReason, 'jdrxtrct');
  assert.equal(eligibility.checks.notAlreadyPhysicallyProcessed, true);
  assert.equal(eligibility.checks.hasNoEprIssuance, true);

  const auth = await service.authorizeBatchReprocessing({
    adminId: IDS.ADMIN,
    batchId: IDS.BATCH_DIST1,
    reason: 'Batch DIST1 was unintentionally rejected during review selection; verified eligible for controlled reprocessing.',
  });

  assert.equal(auth.status, BATCH_RECOVERY_STATUSES.AUTHORIZED);
  assert.equal(auth.originalBatch.id, IDS.BATCH_DIST1);
  assert.equal(auth.originalBatch.batchCode, 'DIST1');
  assert.equal(auth.originalBatch.status, RECYCLING_BATCH_STATUSES.REJECTED);
  assert.equal(auth.authorizedBy.id, IDS.ADMIN);
  assert.equal(auth.recycler.id, IDS.RECYCLER_PRITAM);
  assert.equal(auth.replacementBatch, null);
  assert.equal(auth.usedAt, null);
  assert.equal(auth.linkedItems.length, 1);
});

// ============================================================================
// TEST 2: Non-rejected batch cannot be authorized
// ============================================================================
test('2. Non-rejected batches (RECEIVED, IN_PROGRESS, COMPLETED, VERIFIED) cannot be authorized', async () => {
  for (const status of [
    RECYCLING_BATCH_STATUSES.RECEIVED,
    RECYCLING_BATCH_STATUSES.IN_PROGRESS,
    RECYCLING_BATCH_STATUSES.COMPLETED,
    RECYCLING_BATCH_STATUSES.VERIFIED,
  ]) {
    const db = createRecoveryTestDb();
    db.state.batches[0].status = status;
    const service = createBatchRecoveryService({
      query: db.query,
      withTransaction: db.withTransaction,
    });

    const eligibility = await service.getBatchRecoveryEligibility({
      batchId: IDS.BATCH_DIST1,
    });
    assert.equal(eligibility.eligible, false);
    assert.equal(eligibility.checks.isRejected, false);

    await assert.rejects(
      () =>
        service.authorizeBatchReprocessing({
          adminId: IDS.ADMIN,
          batchId: IDS.BATCH_DIST1,
          reason: 'Attempting recovery on non-rejected batch',
        }),
      (err) => err.statusCode === 409 && err.message.includes('Only REJECTED')
    );
  }
});

// ============================================================================
// TEST 3: Batch with existing EPR issuance cannot be recovered
// ============================================================================
test('3. Batch with existing EPR issuance (batch-level or material-level) cannot be recovered', async () => {
  // 3a. Batch-level EPR entry
  const dbBatchEpr = createRecoveryTestDb();
  dbBatchEpr.state.eprLedger.push({
    id: crypto.randomUUID(),
    transaction_reference: 'EPR-2026-0001',
    entry_type: 'CREDIT_ISSUED',
    recycling_batch_id: IDS.BATCH_DIST1,
    collection_record_id: null,
  });
  const serviceA = createBatchRecoveryService({
    query: dbBatchEpr.query,
    withTransaction: dbBatchEpr.withTransaction,
  });

  await assert.rejects(
    () =>
      serviceA.authorizeBatchReprocessing({
        adminId: IDS.ADMIN,
        batchId: IDS.BATCH_DIST1,
        reason: 'Valid reason but EPR already exists',
      }),
    (err) => err.statusCode === 409 && err.message.includes('EPR ledger')
  );

  // 3b. Collection-record-level EPR entry
  const dbMaterialEpr = createRecoveryTestDb();
  dbMaterialEpr.state.eprLedger.push({
    id: crypto.randomUUID(),
    transaction_reference: 'EPR-2026-0002',
    entry_type: 'CREDIT_ISSUED',
    recycling_batch_id: IDS.BATCH_OTHER,
    collection_record_id: IDS.COLLECTION_1,
  });
  const serviceB = createBatchRecoveryService({
    query: dbMaterialEpr.query,
    withTransaction: dbMaterialEpr.withTransaction,
  });

  const eligB = await serviceB.getBatchRecoveryEligibility({
    batchId: IDS.BATCH_DIST1,
  });
  assert.equal(eligB.eligible, false);
  assert.equal(eligB.checks.noMaterialEprCredits, false);

  await assert.rejects(
    () =>
      serviceB.authorizeBatchReprocessing({
        adminId: IDS.ADMIN,
        batchId: IDS.BATCH_DIST1,
        reason: 'Valid reason but material already credited',
      }),
    (err) => err.statusCode === 409 && err.message.includes('already been credited')
  );
});

// ============================================================================
// TEST 4: Batch whose records are allocated elsewhere or already physically processed
// ============================================================================
test('4. Batch with records allocated to another batch or already physically processed cannot be recovered', async () => {
  // 4a. Linked collection record allocated to another batch
  const dbAlloc = createRecoveryTestDb();
  dbAlloc.state.batches.push({
    ...dbAlloc.state.batches[0],
    id: IDS.BATCH_OTHER,
    batch_code: 'OTHER-BATCH',
    status: RECYCLING_BATCH_STATUSES.IN_PROGRESS,
  });
  dbAlloc.state.batchItems.push({
    id: crypto.randomUUID(),
    recycling_batch_id: IDS.BATCH_OTHER,
    collection_record_id: IDS.COLLECTION_1,
    allocated_weight_kg: 0.5,
    created_at: new Date().toISOString(),
  });
  const serviceAlloc = createBatchRecoveryService({
    query: dbAlloc.query,
    withTransaction: dbAlloc.withTransaction,
  });
  await assert.rejects(
    () =>
      serviceAlloc.authorizeBatchReprocessing({
        adminId: IDS.ADMIN,
        batchId: IDS.BATCH_DIST1,
        reason: 'Records allocated elsewhere',
      }),
    (err) => err.statusCode === 409 && err.message.includes('allocated to another')
  );

  // 4b. Already physically processed (processed_date is set)
  const dbProcessed = createRecoveryTestDb();
  dbProcessed.state.batches[0].processed_date = '2026-11-28T11:00:00.000Z';
  const serviceProcessed = createBatchRecoveryService({
    query: dbProcessed.query,
    withTransaction: dbProcessed.withTransaction,
  });
  const eligProcessed = await serviceProcessed.getBatchRecoveryEligibility({
    batchId: IDS.BATCH_DIST1,
  });
  assert.equal(eligProcessed.eligible, false);
  assert.equal(eligProcessed.checks.notAlreadyPhysicallyProcessed, false);
  await assert.rejects(
    () =>
      serviceProcessed.authorizeBatchReprocessing({
        adminId: IDS.ADMIN,
        batchId: IDS.BATCH_DIST1,
        reason: 'Trying to recover physically completed batch',
      }),
    (err) => err.statusCode === 409 && err.message.includes('reconciliation workflow')
  );

  // 4c. Linked pickup already marked RECYCLED
  const dbRecycledPickup = createRecoveryTestDb();
  dbRecycledPickup.state.pickups[0].status = PICKUP_STATUSES.RECYCLED;
  const serviceRecycled = createBatchRecoveryService({
    query: dbRecycledPickup.query,
    withTransaction: dbRecycledPickup.withTransaction,
  });
  await assert.rejects(
    () =>
      serviceRecycled.authorizeBatchReprocessing({
        adminId: IDS.ADMIN,
        batchId: IDS.BATCH_DIST1,
        reason: 'Trying to recover batch whose pickup is already RECYCLED',
      }),
    (err) => err.statusCode === 409 && err.message.includes('reconciliation workflow')
  );
});

// ============================================================================
// TEST 5: Missing / invalid recovery reason & forged payload fields rejected
// ============================================================================
test('5. Missing or short recovery reason and forged client fields are rejected', async () => {
  const missingReason = validateAuthorizeRecoveryPayload({});
  assert.equal(missingReason.ok, false);
  assert.equal(missingReason.statusCode, 400);
  assert.ok(missingReason.details && typeof missingReason.details.reason === 'string');

  const shortReason = validateAuthorizeRecoveryPayload({ reason: 'abc' });
  assert.equal(shortReason.ok, false);
  assert.equal(shortReason.statusCode, 400);

  const forgedAdmin = validateAuthorizeRecoveryPayload({
    reason: 'Valid administrative recovery reason',
    authorizedBy: IDS.ADMIN,
    status: 'USED',
  });
  assert.equal(forgedAdmin.ok, false);
  assert.equal(forgedAdmin.statusCode, 403);

  const forgedReplacement = validateCreateReplacementBatchPayload({
    batchCode: 'DIST1-R1',
    status: 'VERIFIED',
    collectionRecordIds: [IDS.COLLECTION_1],
    eprCredits: 10,
  });
  assert.equal(forgedReplacement.ok, false);
  assert.equal(forgedReplacement.statusCode, 403);

  const invalidListQuery = validateListRecoveryAuthorizationsQuery({
    status: 'INVALID_STATUS',
  });
  assert.equal(invalidListQuery.ok, false);
  assert.equal(invalidListQuery.statusCode, 400);
  assert.ok(invalidListQuery.details && typeof invalidListQuery.details.status === 'string');
});

// ============================================================================
// TEST 6: Non-admin cannot authorize recovery (RBAC + service guards)
// ============================================================================
test('6. Non-admin cannot authorize recovery and admin routes enforce ADMIN RBAC', async () => {
  const adminRoutesSrc = await fs.readFile(
    path.join(BACKEND_ROOT, 'src/routes/adminRoutes.js'),
    'utf8'
  );
  assert.match(
    adminRoutesSrc,
    /router\.get\(\s*'\/recycling\/batches\/:id\/recovery-eligibility',\s*\.\.\.requireAdmin/
  );
  assert.match(
    adminRoutesSrc,
    /router\.post\(\s*'\/recycling\/batches\/:id\/authorize-reprocessing',\s*\.\.\.requireAdmin/
  );
  assert.match(
    adminRoutesSrc,
    /router\.get\(\s*'\/recycling\/recovery-authorizations',\s*\.\.\.requireAdmin/
  );

  const db = createRecoveryTestDb();
  const service = createBatchRecoveryService({
    query: db.query,
    withTransaction: db.withTransaction,
  });

  // Missing authenticated adminId
  await assert.rejects(
    () =>
      service.authorizeBatchReprocessing({
        adminId: '',
        batchId: IDS.BATCH_DIST1,
        reason: 'Unauthorized attempt without admin id',
      }),
    (err) => err.statusCode === 403
  );

  // Self-authorization (admin == recycler) rejected
  await assert.rejects(
    () =>
      service.authorizeBatchReprocessing({
        adminId: IDS.RECYCLER_PRITAM,
        batchId: IDS.BATCH_DIST1,
        reason: 'Recycler attempting self-authorization',
      }),
    (err) => err.statusCode === 403 && err.message.includes('own recycling batch')
  );

  // Citizen cannot list or inspect recovery authorizations
  await assert.rejects(
    () =>
      service.listRecoveryAuthorizations({
        requester: { id: IDS.CITIZEN, role: ROLES.CITIZEN },
      }),
    (err) => err.statusCode === 403
  );
});

// ============================================================================
// TEST 7: Recycler cannot access or use another recycler's recovery authorization
// ============================================================================
test('7. Recycler cannot view or use another recycler recovery authorization (IDOR protection)', async () => {
  const db = createRecoveryTestDb();
  const service = createBatchRecoveryService({
    query: db.query,
    withTransaction: db.withTransaction,
  });

  const auth = await service.authorizeBatchReprocessing({
    adminId: IDS.ADMIN,
    batchId: IDS.BATCH_DIST1,
    reason: 'Authorized strictly for assigned recycler Pritam',
  });

  // Other recycler sees 0 authorizations in their scoped list
  const otherList = await service.listRecoveryAuthorizations({
    requester: { id: IDS.RECYCLER_OTHER, role: ROLES.RECYCLER },
  });
  assert.equal(otherList.items.length, 0);

  // Assigned recycler sees their authorization
  const ownList = await service.listRecoveryAuthorizations({
    requester: { id: IDS.RECYCLER_PRITAM, role: ROLES.RECYCLER },
  });
  assert.equal(ownList.items.length, 1);
  assert.equal(ownList.items[0].id, auth.id);

  // Other recycler attempting direct GET by ID receives 403
  await assert.rejects(
    () =>
      service.getRecoveryAuthorizationById({
        requester: { id: IDS.RECYCLER_OTHER, role: ROLES.RECYCLER },
        authorizationId: auth.id,
      }),
    (err) => err.statusCode === 403
  );

  // Other recycler attempting to create replacement batch receives 403
  await assert.rejects(
    () =>
      service.createReplacementBatchFromAuthorization({
        recyclerId: IDS.RECYCLER_OTHER,
        authorizationId: auth.id,
        batchCode: 'HIJACK-R1',
      }),
    (err) => err.statusCode === 403
  );
});

// ============================================================================
// TEST 8: Duplicate authorization for the same rejected batch is prevented
// ============================================================================
test('8. Duplicate recovery authorization for the same rejected batch is prevented', async () => {
  const db = createRecoveryTestDb();
  const service = createBatchRecoveryService({
    query: db.query,
    withTransaction: db.withTransaction,
  });

  await service.authorizeBatchReprocessing({
    adminId: IDS.ADMIN,
    batchId: IDS.BATCH_DIST1,
    reason: 'First legitimate authorization',
  });

  await assert.rejects(
    () =>
      service.authorizeBatchReprocessing({
        adminId: IDS.ADMIN,
        batchId: IDS.BATCH_DIST1,
        reason: 'Duplicate second authorization attempt',
      }),
    (err) => err.statusCode === 409 && err.message.includes('already exists')
  );
});

// ============================================================================
// TEST 9: Duplicate replacement batch creation for the same authorization is prevented
// ============================================================================
test('9. Duplicate replacement batch creation for the same authorization is prevented', async () => {
  const db = createRecoveryTestDb();
  const service = createBatchRecoveryService({
    query: db.query,
    withTransaction: db.withTransaction,
  });

  const auth = await service.authorizeBatchReprocessing({
    adminId: IDS.ADMIN,
    batchId: IDS.BATCH_DIST1,
    reason: 'Single-use reprocessing authorization for DIST1',
  });

  const created = await service.createReplacementBatchFromAuthorization({
    recyclerId: IDS.RECYCLER_PRITAM,
    authorizationId: auth.id,
    batchCode: 'DIST1-R1',
    recoveredWeightKg: 0.2,
    residueWeightKg: 0.3,
  });
  assert.equal(created.authorization.status, BATCH_RECOVERY_STATUSES.USED);

  // Second attempt using same authorization must fail with 409
  await assert.rejects(
    () =>
      service.createReplacementBatchFromAuthorization({
        recyclerId: IDS.RECYCLER_PRITAM,
        authorizationId: auth.id,
        batchCode: 'DIST1-R2',
      }),
    (err) => err.statusCode === 409 && err.message.includes('USED')
  );

  // Admin also cannot re-authorize an already-recovered rejected batch
  await assert.rejects(
    () =>
      service.authorizeBatchReprocessing({
        adminId: IDS.ADMIN,
        batchId: IDS.BATCH_DIST1,
        reason: 'Trying to re-authorize already recovered batch',
      }),
    (err) => err.statusCode === 409 && err.message.includes('already been recovered')
  );
});

// ============================================================================
// TEST 10 & 11: Original rejected batch remains unchanged; replacement linked accurately
// ============================================================================
test('10 & 11. Original rejected batch remains 100% unchanged and replacement batch is linked accurately in RECEIVED status', async () => {
  const db = createRecoveryTestDb();
  const originalSnapshot = JSON.parse(JSON.stringify(db.state.batches[0]));
  const originalItemsSnapshot = JSON.parse(JSON.stringify(db.state.batchItems));

  const service = createBatchRecoveryService({
    query: db.query,
    withTransaction: db.withTransaction,
  });

  const auth = await service.authorizeBatchReprocessing({
    adminId: IDS.ADMIN,
    batchId: IDS.BATCH_DIST1,
    reason: 'Recovering DIST1 after accidental review rejection',
  });

  const { authorization, batch } = await service.createReplacementBatchFromAuthorization({
    recyclerId: IDS.RECYCLER_PRITAM,
    authorizationId: auth.id,
    batchCode: 'DIST1-R1',
    recoveredWeightKg: 0.2,
    residueWeightKg: 0.3,
    processingMethod: 'Manual Sorting & Dismantling',
    notes: 'Reprocessing replacement batch for DIST1',
  });

  // 10. Original rejected batch & its recycling_batch_items are 100% untouched
  const currentOriginal = db.state.batches.find((b) => b.id === IDS.BATCH_DIST1);
  assert.deepEqual(currentOriginal, originalSnapshot);
  assert.deepEqual(db.state.batchItems, originalItemsSnapshot);
  assert.equal(currentOriginal.status, RECYCLING_BATCH_STATUSES.REJECTED);
  assert.equal(currentOriginal.review_reason, 'jdrxtrct');
  assert.equal(currentOriginal.verified_by, IDS.ADMIN);

  // 11. Replacement batch fields & authorization link
  assert.equal(batch.batchCode, 'DIST1-R1');
  assert.equal(batch.status, RECYCLING_BATCH_STATUSES.RECEIVED);
  assert.equal(batch.replacesBatchId, IDS.BATCH_DIST1);
  assert.equal(batch.replacesBatchCode, 'DIST1');
  assert.equal(batch.recoveryAuthorizationId, auth.id);
  assert.equal(batch.totalInputWeightKg, 0.5);
  assert.equal(batch.recoveredWeightKg, 0.2);
  assert.equal(batch.residueWeightKg, 0.3);
  assert.equal(batch.verifiedBy, null);
  assert.equal(batch.verifiedAt, null);
  assert.equal(batch.hasEprCreditIssued, false);
  assert.equal(batch.itemCount, 1);
  assert.equal(batch.items.length, 1);
  assert.equal(batch.items[0].collectionRecordId, IDS.COLLECTION_1);

  assert.equal(authorization.status, BATCH_RECOVERY_STATUSES.USED);
  assert.equal(authorization.replacementBatch.id, batch.id);
  assert.equal(authorization.replacementBatch.batchCode, 'DIST1-R1');
  assert.ok(authorization.usedAt);
});

// ============================================================================
// TEST 12: Replacement batch requires normal Admin verification after completion
// ============================================================================
test('12. Replacement batch requires normal lifecycle completion and independent Admin verification', async () => {
  const db = createRecoveryTestDb();
  const recoveryService = createBatchRecoveryService({
    query: db.query,
    withTransaction: db.withTransaction,
  });
  const adminService = createAdminService({
    query: db.query,
    withTransaction: db.withTransaction,
  });

  const auth = await recoveryService.authorizeBatchReprocessing({
    adminId: IDS.ADMIN,
    batchId: IDS.BATCH_DIST1,
    reason: 'Authorizing replacement batch for DIST1',
  });

  const { batch: replacement } =
    await recoveryService.createReplacementBatchFromAuthorization({
      recyclerId: IDS.RECYCLER_PRITAM,
      authorizationId: auth.id,
      batchCode: 'DIST1-R1',
      recoveredWeightKg: 0.2,
      residueWeightKg: 0.3,
    });

  // Cannot verify while still in RECEIVED status
  await assert.rejects(
    () =>
      adminService.reviewRecyclingBatch({
        adminId: IDS.ADMIN,
        batchId: replacement.id,
        decision: 'VERIFIED',
      }),
    (err) => err.statusCode === 409 && err.message.includes('COMPLETED')
  );

  // Transition replacement batch to COMPLETED (normal recycler completion step)
  const storedReplacement = db.state.batches.find((b) => b.id === replacement.id);
  storedReplacement.status = RECYCLING_BATCH_STATUSES.COMPLETED;
  storedReplacement.processed_date = new Date().toISOString();

  // Now Admin verification succeeds using inherited verified collection records from DIST1
  const verified = await adminService.reviewRecyclingBatch({
    adminId: IDS.ADMIN,
    batchId: replacement.id,
    decision: 'VERIFIED',
    reason: 'Verified replacement batch weights match original verified delivery',
  });

  assert.equal(verified.status, RECYCLING_BATCH_STATUSES.VERIFIED);
  assert.equal(verified.replacesBatchId, IDS.BATCH_DIST1);
  assert.equal(verified.replacesBatchCode, 'DIST1');
  assert.equal(verified.hasEprCreditIssued, false);
  // Original rejected batch still untouched!
  assert.equal(db.state.batches[0].status, RECYCLING_BATCH_STATUSES.REJECTED);
  assert.equal(db.state.batches[0].review_reason, 'jdrxtrct');
});

// ============================================================================
// TEST 13: EPR issuance remains restricted to verified replacement batches
// ============================================================================
test('13. EPR issuance remains restricted strictly to VERIFIED replacement batches with zero original EPR entries', async () => {
  const eprServiceSrc = await fs.readFile(
    path.join(BACKEND_ROOT, 'src/services/eprService.js'),
    'utf8'
  );
  const recoveryServiceSrc = await fs.readFile(
    path.join(BACKEND_ROOT, 'src/services/batchRecoveryServiceCore.js'),
    'utf8'
  );

  // Recovery service must NEVER insert into epr_ledger
  assert.doesNotMatch(recoveryServiceSrc, /INSERT\s+INTO\s+epr_ledger/i);

  // EPR service must enforce VERIFIED status and verify original rejected batch has zero EPR credits
  assert.match(eprServiceSrc, /RECYCLING_BATCH_STATUSES\.VERIFIED/);
  assert.match(eprServiceSrc, /replaces_batch_id/);
  assert.match(eprServiceSrc, /RECYCLING_BATCH_STATUSES\.REJECTED/);
  assert.match(eprServiceSrc, /origEprCheck/);
  assert.match(eprServiceSrc, /batch\.replaces_batch_id \|\| recyclingBatchId/);
});

// ============================================================================
// TEST 14: Concurrent requests cannot bypass recovery restrictions & Migration 009 integrity
// ============================================================================
test('14. Concurrent authorization & replacement requests cannot bypass recovery restrictions and Migration 009 enforces DB constraints', async () => {
  // 14a. Concurrent authorize calls (with async delay) -> exactly 1 succeeds, 1 gets 409
  const db1 = createRecoveryTestDb();
  db1.setSimulateDelayMs(10);
  const service1 = createBatchRecoveryService({
    query: db1.query,
    withTransaction: db1.withTransaction,
  });

  const authResults = await Promise.allSettled([
    service1.authorizeBatchReprocessing({
      adminId: IDS.ADMIN,
      batchId: IDS.BATCH_DIST1,
      reason: 'Concurrent admin authorization request A',
    }),
    service1.authorizeBatchReprocessing({
      adminId: IDS.ADMIN,
      batchId: IDS.BATCH_DIST1,
      reason: 'Concurrent admin authorization request B',
    }),
  ]);

  const authFulfilled = authResults.filter((r) => r.status === 'fulfilled');
  const authRejected = authResults.filter((r) => r.status === 'rejected');
  assert.equal(authFulfilled.length, 1);
  assert.equal(authRejected.length, 1);
  assert.equal(authRejected[0].reason.statusCode, 409);
  assert.equal(db1.state.recoveryAuthorizations.length, 1);

  // 14b. Concurrent replacement creation calls on the same authorization -> exactly 1 succeeds, 1 gets 409
  const authId = authFulfilled[0].value.id;
  const replaceResults = await Promise.allSettled([
    service1.createReplacementBatchFromAuthorization({
      recyclerId: IDS.RECYCLER_PRITAM,
      authorizationId: authId,
      batchCode: 'DIST1-RACE-A',
      recoveredWeightKg: 0.2,
      residueWeightKg: 0.3,
    }),
    service1.createReplacementBatchFromAuthorization({
      recyclerId: IDS.RECYCLER_PRITAM,
      authorizationId: authId,
      batchCode: 'DIST1-RACE-B',
      recoveredWeightKg: 0.2,
      residueWeightKg: 0.3,
    }),
  ]);

  const repFulfilled = replaceResults.filter((r) => r.status === 'fulfilled');
  const repRejected = replaceResults.filter((r) => r.status === 'rejected');
  assert.equal(repFulfilled.length, 1);
  assert.equal(repRejected.length, 1);
  assert.equal(repRejected[0].reason.statusCode, 409);
  assert.equal(
    db1.state.batches.filter((b) => b.replaces_batch_id === IDS.BATCH_DIST1).length,
    1
  );

  // 14c. Verify Migration 009 SQL enforces non-destructive schema & unique constraints without weakening epr_ledger or recycling_batch_items
  const migrationSql = await fs.readFile(
    path.join(BACKEND_ROOT, 'sql/009_recycling_batch_recovery.sql'),
    'utf8'
  );
  assert.match(migrationSql, /CREATE TABLE IF NOT EXISTS recycling_batch_recovery_authorizations/);
  assert.match(migrationSql, /uq_recovery_active_or_used_per_original_batch/);
  assert.match(migrationSql, /uq_recycling_batches_replaces_batch_id/);
  assert.match(migrationSql, /uq_recycling_batches_recovery_auth_id/);
  assert.match(migrationSql, /chk_recovery_used_state/);
  assert.match(migrationSql, /chk_recycling_batch_recovery_pair/);
  assert.doesNotMatch(migrationSql, /DROP\s+TABLE/i);
  assert.doesNotMatch(migrationSql, /DROP\s+TRIGGER\s+.*epr_ledger/i);
  assert.doesNotMatch(migrationSql, /DROP\s+CONSTRAINT\s+.*collection_record_id/i);
  assert.doesNotMatch(migrationSql, /DELETE\s+FROM/i);
  assert.doesNotMatch(migrationSql, /UPDATE\s+recycling_batches/i);
});
