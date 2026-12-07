import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createAdminService } from '../src/services/adminServiceCore.js';
import {
  validateCreateRecyclingBatchPayload,
  validateUpdateRecyclingBatchPayload,
} from '../src/utils/recyclingValidators.js';
import { updateRecyclingBatch } from '../src/services/recyclingService.js';
import { validateAdminReviewPayload } from '../src/utils/adminValidators.js';
import {
  getInitialBatchReviewState,
  validateBatchReviewSubmission,
} from '../../react-app/src/utils/batchReviewGuard.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BACKEND_SRC = path.resolve(__dirname, '../src');

const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const RECYCLER_ID = '22222222-2222-4222-8222-222222222222';
const BATCH_ID = '33333333-3333-4333-8333-333333333333';

function createBatchReviewHarness(initialBatchOverrides = {}) {
  const users = new Map([
    [
      ADMIN_ID,
      { id: ADMIN_ID, full_name: 'Audit Admin', email: 'audit.admin@ecotrack.local' },
    ],
    [
      RECYCLER_ID,
      { id: RECYCLER_ID, full_name: 'Facility Recycler', email: 'recycler@ecotrack.local' },
    ],
  ]);

  const batch = {
    id: BATCH_ID,
    batch_code: 'DIST1',
    recycler_id: RECYCLER_ID,
    total_input_weight_kg: 0.5,
    recovered_weight_kg: 0.2,
    residue_weight_kg: 0.3,
    processing_method: 'Manual dismantling',
    notes: 'Balanced test batch',
    status: 'COMPLETED',
    received_date: '2026-04-01',
    processed_date: '2026-04-02',
    verified_by: null,
    verified_at: null,
    review_reason: null,
    created_at: '2026-04-01T10:00:00.000Z',
    updated_at: '2026-04-02T10:00:00.000Z',
    ...initialBatchOverrides,
  };

  async function exec(sql, params = []) {
    const norm = sql.replace(/\s+/g, ' ').trim();

    if (
      norm.startsWith(
        'SELECT id, batch_code, recycler_id, total_input_weight_kg, recovered_weight_kg, residue_weight_kg, status, verified_by, verified_at FROM recycling_batches'
      )
    ) {
      return { rows: params[0] === batch.id ? [{ ...batch }] : [] };
    }

    if (
      norm.startsWith(
        'UPDATE recycling_batches SET status = $1, verified_by = $2, verified_at = NOW(), review_reason = $3 WHERE id = $4'
      )
    ) {
      assert.equal(params[3], batch.id);
      batch.status = params[0];
      batch.verified_by = params[1];
      batch.verified_at = '2026-04-03T12:30:00.000Z';
      batch.review_reason = params[2];
      batch.updated_at = batch.verified_at;
      return { rows: [] };
    }

    if (norm.includes('FROM recycling_batches rb') && norm.includes('WHERE rb.id = $1')) {
      const recycler = users.get(batch.recycler_id);
      const verifier = batch.verified_by ? users.get(batch.verified_by) : null;
      return {
        rows: [
          {
            ...batch,
            recycler_name: recycler?.full_name ?? null,
            recycler_email: recycler?.email ?? null,
            verified_by_name: verifier?.full_name ?? null,
            verified_by_email: verifier?.email ?? null,
            item_count: 1,
            verified_item_count: 1,
            has_epr_credit_issued: false,
          },
        ],
      };
    }

    if (
      norm.includes('FROM recycling_batch_items rbi') &&
      norm.includes('WHERE rbi.recycling_batch_id = $1')
    ) {
      return { rows: [] };
    }

    throw new Error(`Unexpected SQL in batchReviewAudit harness: ${norm}`);
  }

  const service = createAdminService({
    query: exec,
    withTransaction: async (fn) => fn({ query: exec }),
  });

  return { service, batch };
}

test('Static audit: only adminServiceCore updates recycling_batches review_reason and admin route enforces ADMIN auth', () => {
  const servicesDir = path.join(BACKEND_SRC, 'services');
  const serviceFiles = fs
    .readdirSync(servicesDir)
    .filter((f) => f.endsWith('.js'));

  const filesWritingReviewReason = [];
  for (const file of serviceFiles) {
    const content = fs.readFileSync(path.join(servicesDir, file), 'utf8');
    if (/UPDATE\s+recycling_batches[\s\S]*?review_reason/i.test(content)) {
      filesWritingReviewReason.push(file);
    }
  }

  assert.deepEqual(filesWritingReviewReason, ['adminServiceCore.js']);

  const adminRoutesSource = fs.readFileSync(
    path.join(BACKEND_SRC, 'routes/adminRoutes.js'),
    'utf8'
  );
  assert.match(
    adminRoutesSource,
    /const requireAdmin = \[authenticateToken,\s*authorizeRoles\(ROLES\.ADMIN\)\];/
  );
  assert.match(
    adminRoutesSource,
    /router\.patch\('\/recycling\/batches\/:id\/review',\s*\.\.\.requireAdmin,\s*reviewBatch\);/
  );
});

test('Recycler batch create & update validators and service strictly block REJECTED, VERIFIED, and review audit fields', async () => {
  const createWithStatus = validateCreateRecyclingBatchPayload({
    collectionRecordIds: ['44444444-4444-4444-8444-444444444444'],
    status: 'REJECTED',
  });
  assert.equal(createWithStatus.ok, false);
  assert.equal(createWithStatus.statusCode, 403);

  const createWithReviewReason = validateCreateRecyclingBatchPayload({
    collectionRecordIds: ['44444444-4444-4444-8444-444444444444'],
    reviewReason: 'Unauthorized injection',
  });
  assert.equal(createWithReviewReason.ok, false);
  assert.equal(createWithReviewReason.statusCode, 403);

  const updateWithRejected = validateUpdateRecyclingBatchPayload({
    status: 'REJECTED',
  });
  assert.equal(updateWithRejected.ok, false);
  assert.equal(updateWithRejected.statusCode, 403);

  const updateWithReviewReason = validateUpdateRecyclingBatchPayload({
    recoveredWeightKg: 0.2,
    reviewReason: 'Unauthorized injection',
  });
  assert.equal(updateWithReviewReason.ok, false);
  assert.equal(updateWithReviewReason.statusCode, 403);

  await assert.rejects(
    () =>
      updateRecyclingBatch({
        recyclerId: RECYCLER_ID,
        batchId: BATCH_ID,
        updates: { status: 'REJECTED' },
      }),
    (err) => err.statusCode === 403
  );
});

test('reviewRecyclingBatch blocks unauthenticated, non-explicit, reason-less, or self-review rejections', async () => {
  const { service, batch } = createBatchReviewHarness();

  await assert.rejects(
    () =>
      service.reviewRecyclingBatch({
        adminId: '',
        batchId: BATCH_ID,
        decision: 'REJECTED',
        reason: 'Missing admin actor',
      }),
    (err) => err.statusCode === 403
  );

  await assert.rejects(
    () =>
      service.reviewRecyclingBatch({
        adminId: ADMIN_ID,
        batchId: BATCH_ID,
        decision: '',
        reason: 'No explicit decision selected',
      }),
    (err) => err.statusCode === 400
  );

  await assert.rejects(
    () =>
      service.reviewRecyclingBatch({
        adminId: ADMIN_ID,
        batchId: BATCH_ID,
        decision: 'REJECTED',
        reason: '',
      }),
    (err) => err.statusCode === 400
  );

  await assert.rejects(
    () =>
      service.reviewRecyclingBatch({
        adminId: ADMIN_ID,
        batchId: BATCH_ID,
        decision: 'REJECTED',
        reason: 'bad',
      }),
    (err) => err.statusCode === 400
  );

  await assert.rejects(
    () =>
      service.reviewRecyclingBatch({
        adminId: RECYCLER_ID,
        batchId: BATCH_ID,
        decision: 'REJECTED',
        reason: 'Recycler trying to self-reject',
      }),
    (err) => err.statusCode === 403
  );

  // Batch must remain untouched after every blocked attempt
  assert.equal(batch.status, 'COMPLETED');
  assert.equal(batch.verified_by, null);
  assert.equal(batch.review_reason, null);

  // Validator also requires mandatory reason >= 5 chars on REJECTED
  const invalidPayload = validateAdminReviewPayload({
    decision: 'REJECTED',
    reason: '1234',
  });
  assert.equal(invalidPayload.ok, false);
  assert.equal(invalidPayload.statusCode, 400);
});

test('Explicit authorized Admin rejection records admin audit trail and permanently preserves rejected batch', async () => {
  const { service, batch } = createBatchReviewHarness();

  const reviewed = await service.reviewRecyclingBatch({
    adminId: ADMIN_ID,
    batchId: BATCH_ID,
    decision: 'REJECTED',
    reason: '  Discrepancy in batch manifests  ',
  });

  assert.equal(reviewed.status, 'REJECTED');
  assert.equal(reviewed.verifiedBy.id, ADMIN_ID);
  assert.equal(reviewed.verifiedBy.fullName, 'Audit Admin');
  assert.equal(reviewed.verifiedBy.email, 'audit.admin@ecotrack.local');
  assert.ok(reviewed.verifiedAt);
  assert.equal(reviewed.reviewReason, 'Discrepancy in batch manifests');
  assert.equal(batch.status, 'REJECTED');

  // Re-reviewing or overwriting an already REJECTED batch must fail with 409
  await assert.rejects(
    () =>
      service.reviewRecyclingBatch({
        adminId: ADMIN_ID,
        batchId: BATCH_ID,
        decision: 'VERIFIED',
        reason: 'Attempt to overwrite rejected batch',
      }),
    (err) => err.statusCode === 409
  );
  assert.equal(batch.status, 'REJECTED');
  assert.equal(batch.review_reason, 'Discrepancy in batch manifests');
});

test('Frontend batchReviewGuard never defaults to REJECTED and enforces explicit rejection confirmation', () => {
  const initial = getInitialBatchReviewState();
  assert.equal(initial.decision, '');
  assert.equal(initial.reason, '');
  assert.equal(initial.confirmRejection, false);

  const inProgressBatch = { id: BATCH_ID, batchCode: 'DIST1', status: 'IN_PROGRESS' };
  const completedBatch = { id: BATCH_ID, batchCode: 'DIST1', status: 'COMPLETED' };
  const rejectedBatch = { id: BATCH_ID, batchCode: 'DIST1', status: 'REJECTED' };

  // Empty decision must be blocked
  const emptyRes = validateBatchReviewSubmission({
    batch: inProgressBatch,
    decision: '',
    reason: 'jdrxtrct',
    confirmRejection: false,
  });
  assert.equal(emptyRes.ok, false);

  // VERIFIED on non-COMPLETED batch must be blocked
  const verifyEarly = validateBatchReviewSubmission({
    batch: inProgressBatch,
    decision: 'VERIFIED',
    reason: 'Looks good',
    confirmRejection: false,
  });
  assert.equal(verifyEarly.ok, false);

  // REJECTED without explicit confirmation checkbox must be blocked even with >= 5-char reason
  const rejectUnconfirmed = validateBatchReviewSubmission({
    batch: inProgressBatch,
    decision: 'REJECTED',
    reason: 'jdrxtrct',
    confirmRejection: false,
  });
  assert.equal(rejectUnconfirmed.ok, false);

  // REJECTED with short reason must be blocked even if checkbox is checked
  const rejectShortReason = validateBatchReviewSubmission({
    batch: completedBatch,
    decision: 'REJECTED',
    reason: 'abc',
    confirmRejection: true,
  });
  assert.equal(rejectShortReason.ok, false);

  // Already REJECTED batch cannot be resubmitted
  const alreadyRejected = validateBatchReviewSubmission({
    batch: rejectedBatch,
    decision: 'VERIFIED',
    reason: 'Retry review',
    confirmRejection: true,
  });
  assert.equal(alreadyRejected.ok, false);

  // Explicit REJECTED with >= 5-char reason AND explicit confirmation succeeds
  const explicitReject = validateBatchReviewSubmission({
    batch: inProgressBatch,
    decision: 'REJECTED',
    reason: '  Invalid consignment documentation  ',
    confirmRejection: true,
  });
  assert.equal(explicitReject.ok, true);
  assert.equal(explicitReject.decision, 'REJECTED');
  assert.equal(explicitReject.reason, 'Invalid consignment documentation');

  // Explicit VERIFIED on COMPLETED batch succeeds
  const explicitVerify = validateBatchReviewSubmission({
    batch: completedBatch,
    decision: 'VERIFIED',
    reason: 'Mass balance verified',
    confirmRejection: false,
  });
  assert.equal(explicitVerify.ok, true);
  assert.equal(explicitVerify.decision, 'VERIFIED');
});
