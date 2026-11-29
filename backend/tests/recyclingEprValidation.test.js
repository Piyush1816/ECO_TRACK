import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateCreateRecyclingBatchPayload,
  validateListRecyclingBatchesQuery,
  validateUpdateRecyclingBatchPayload,
} from '../src/utils/recyclingValidators.js';
import {
  validateCreateEprLedgerPayload,
  validateListEprLedgerQuery,
  validateEprAdjustmentPayload,
} from '../src/utils/eprValidators.js';

const SAMPLE_UUID_1 = '550e8400-e29b-41d4-a716-446655440001';
const SAMPLE_UUID_2 = '550e8400-e29b-41d4-a716-446655440002';

test('validateCreateRecyclingBatchPayload accepts valid verified collection IDs and processing metadata', () => {
  const result = validateCreateRecyclingBatchPayload({
    batchCode: 'BATCH-2026-ALPHA',
    collectionRecordIds: [SAMPLE_UUID_1, SAMPLE_UUID_2],
    recoveredWeightKg: 10.5,
    residueWeightKg: 1.2,
    processingMethod: 'Mechanical dismantling and PCB hydrometallurgical recovery',
    notes: 'Intake scale verified at Recycler Facility Unit B.',
  });

  assert.equal(result.ok, true);
  assert.equal(result.data.batchCode, 'BATCH-2026-ALPHA');
  assert.deepEqual(result.data.collectionRecordIds, [SAMPLE_UUID_1, SAMPLE_UUID_2]);
  assert.equal(result.data.recoveredWeightKg, 10.5);
  assert.equal(result.data.residueWeightKg, 1.2);
});

test('validateCreateRecyclingBatchPayload rejects duplicate or missing collectionRecordIds and invalid weights', () => {
  const duplicate = validateCreateRecyclingBatchPayload({
    collectionRecordIds: [SAMPLE_UUID_1, SAMPLE_UUID_1],
  });
  assert.equal(duplicate.ok, false);
  assert.equal(duplicate.statusCode, 400);
  assert.ok(duplicate.details.collectionRecordIds);

  const badWeight = validateCreateRecyclingBatchPayload({
    collectionRecordIds: [SAMPLE_UUID_1],
    totalInputWeightKg: 10,
    recoveredWeightKg: 8,
    residueWeightKg: 3,
  });
  assert.equal(badWeight.ok, false);
  assert.equal(badWeight.statusCode, 400);
  assert.ok(badWeight.details.weightBalance);
});

test('validateCreateRecyclingBatchPayload blocks forged recyclerId or verification fields with 403', () => {
  const forged = validateCreateRecyclingBatchPayload({
    collectionRecordIds: [SAMPLE_UUID_1],
    recyclerId: SAMPLE_UUID_2,
    status: 'VERIFIED',
    verifiedBy: SAMPLE_UUID_2,
  });

  assert.equal(forged.ok, false);
  assert.equal(forged.statusCode, 403);
  assert.deepEqual(forged.details.restrictedFields, ['recyclerId', 'status', 'verifiedBy']);
});

test('validateUpdateRecyclingBatchPayload allows processing progress updates and blocks self-verification', () => {
  const valid = validateUpdateRecyclingBatchPayload({
    recoveredWeightKg: 11.2,
    residueWeightKg: 0.8,
    status: 'COMPLETED',
    processingMethod: 'Automated shredding and copper separation',
  });
  assert.equal(valid.ok, true);
  assert.equal(valid.data.status, 'COMPLETED');

  const selfVerify = validateUpdateRecyclingBatchPayload({
    status: 'VERIFIED',
  });
  assert.equal(selfVerify.ok, false);
  assert.equal(selfVerify.statusCode, 403);

  const changeOwner = validateUpdateRecyclingBatchPayload({
    recyclerId: SAMPLE_UUID_2,
    collectionRecordIds: [SAMPLE_UUID_1],
  });
  assert.equal(changeOwner.ok, false);
  assert.equal(changeOwner.statusCode, 403);
});

test('validateListRecyclingBatchesQuery validates pagination, status, and date ranges', () => {
  const valid = validateListRecyclingBatchesQuery({
    page: '1',
    limit: '20',
    status: 'completed',
    dateFrom: '2026-11-01',
    dateTo: '2026-11-30',
  });
  assert.equal(valid.ok, true);
  assert.equal(valid.data.status, 'COMPLETED');

  const invalidRange = validateListRecyclingBatchesQuery({
    dateFrom: '2026-12-10',
    dateTo: '2026-11-01',
  });
  assert.equal(invalidRange.ok, false);
  assert.equal(invalidRange.statusCode, 400);
  assert.ok(invalidRange.details.dateRange);
});

test('validateCreateEprLedgerPayload requires explicit creditAmount and conversionBasis and blocks forged admin IDs', () => {
  const valid = validateCreateEprLedgerPayload({
    recyclingBatchId: SAMPLE_UUID_1,
    verifiedRecycledWeightKg: 11.2,
    creditAmount: 9.52,
    creditUnit: 'EPR_CREDIT',
    conversionBasis:
      'CPCB Schedule II 2026 Cat-I laptop recovery factor 0.85 credits/kg applied to 11.200 kg verified output',
    auditNotes: 'Reviewed recycler certificate #RC-2026-441.',
  });
  assert.equal(valid.ok, true);
  assert.equal(valid.data.creditAmount, 9.52);

  const missingBasis = validateCreateEprLedgerPayload({
    recyclingBatchId: SAMPLE_UUID_1,
    creditAmount: 10,
  });
  assert.equal(missingBasis.ok, false);
  assert.equal(missingBasis.statusCode, 400);
  assert.ok(missingBasis.details.conversionBasis);

  const forgedAdmin = validateCreateEprLedgerPayload({
    recyclingBatchId: SAMPLE_UUID_1,
    creditAmount: 10,
    conversionBasis: 'Explicit regulatory formula basis 2026',
    recordedBy: SAMPLE_UUID_2,
    verifiedBy: SAMPLE_UUID_2,
  });
  assert.equal(forgedAdmin.ok, false);
  assert.equal(forgedAdmin.statusCode, 403);
  assert.deepEqual(forgedAdmin.details.restrictedFields, ['recordedBy', 'verifiedBy']);
});

test('validateEprAdjustmentPayload validates ADJUSTMENT and REVERSAL rules cleanly', () => {
  const validAdjustment = validateEprAdjustmentPayload({
    entryType: 'ADJUSTMENT',
    creditAmount: 1.25,
    conversionBasis: 'Updated laboratory purity assay factor revision +0.10 credits/kg',
    reason: 'Corrected secondary copper recovery assay report #LAB-88.',
  });
  assert.equal(validAdjustment.ok, true);
  assert.equal(validAdjustment.data.entryType, 'ADJUSTMENT');

  const validReversal = validateEprAdjustmentPayload({
    entryType: 'REVERSAL',
    reason: 'Duplicate certificate submission flagged during quarterly EPR audit.',
  });
  assert.equal(validReversal.ok, true);
  assert.equal(validReversal.data.entryType, 'REVERSAL');
  assert.equal(validReversal.data.creditAmount, null);

  const invalidType = validateEprAdjustmentPayload({
    entryType: 'CREDIT_ISSUED',
    reason: 'Should not allow CREDIT_ISSUED on adjustment route',
  });
  assert.equal(invalidType.ok, false);
  assert.equal(invalidType.statusCode, 400);
});

test('validateListEprLedgerQuery validates entryType and date filters', () => {
  const valid = validateListEprLedgerQuery({
    page: '1',
    limit: '10',
    entryType: 'reversal',
    date: '2026-11-28',
  });
  assert.equal(valid.ok, true);
  assert.equal(valid.data.entryType, 'REVERSAL');

  const invalid = validateListEprLedgerQuery({
    entryType: 'MANUAL_DELETE',
    date: '2026-02-30',
  });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.statusCode, 400);
});
