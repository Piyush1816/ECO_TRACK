import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validatePartnerPickupsQuery,
  validateAcceptAssignmentPayload,
  validateRecordCollectionPayload,
  validatePartnerCollectionsQuery,
} from '../src/utils/partnerValidators.js';

test('validatePartnerPickupsQuery accepts valid pagination, status, date, and search filters', () => {
  const result = validatePartnerPickupsQuery({
    page: '1',
    limit: '20',
    status: 'assigned',
    preferredPickupDate: '2026-12-05',
    search: 'REQ-2026',
  });

  assert.equal(result.ok, true);
  assert.equal(result.data.page, 1);
  assert.equal(result.data.limit, 20);
  assert.equal(result.data.status, 'ASSIGNED');
  assert.equal(result.data.preferredPickupDate, '2026-12-05');
  assert.equal(result.data.search, 'REQ-2026');
});

test('validatePartnerPickupsQuery rejects invalid status, date, and pagination parameters', () => {
  const result = validatePartnerPickupsQuery({
    page: '0',
    limit: '250',
    status: 'SELF_APPROVED',
    preferredPickupDate: '2026-02-30',
  });

  assert.equal(result.ok, false);
  assert.equal(result.statusCode, 400);
  assert.ok(result.details.page);
  assert.ok(result.details.limit);
  assert.ok(result.details.status);
  assert.ok(result.details.preferredPickupDate);
});

test('validateAcceptAssignmentPayload allows empty payload and blocks forged partner/status fields', () => {
  assert.equal(validateAcceptAssignmentPayload({}).ok, true);
  assert.equal(validateAcceptAssignmentPayload(undefined).ok, true);

  const forged = validateAcceptAssignmentPayload({
    assignedPartnerId: '550e8400-e29b-41d4-a716-446655440000',
    status: 'COLLECTED',
    partnerAcceptedAt: '2026-11-28T00:00:00Z',
  });

  assert.equal(forged.ok, false);
  assert.equal(forged.statusCode, 403);
  assert.deepEqual(forged.details.restrictedFields, [
    'assignedPartnerId',
    'status',
    'partnerAcceptedAt',
  ]);
});

test('validateRecordCollectionPayload accepts positive weight and optional notes', () => {
  const result = validateRecordCollectionPayload({
    actualWeightKg: 5.425,
    notes: 'Weighed on calibrated scale #14 at doorstep.',
  });

  assert.equal(result.ok, true);
  assert.equal(result.data.actualWeightKg, 5.425);
  assert.equal(result.data.notes, 'Weighed on calibrated scale #14 at doorstep.');
});

test('validateRecordCollectionPayload rejects zero, negative, missing, or excessive weights', () => {
  for (const badWeight of [0, -1.5, null, '', 'invalid', 10001, 0.0001]) {
    const result = validateRecordCollectionPayload({ actualWeightKg: badWeight });
    assert.equal(result.ok, false);
    assert.equal(result.statusCode, 400);
    assert.ok(result.details.actualWeightKg);
  }
});

test('validateRecordCollectionPayload blocks forged partner IDs with 403', () => {
  const result = validateRecordCollectionPayload({
    actualWeightKg: 4.2,
    collectionPartnerId: '550e8400-e29b-41d4-a716-446655440000',
    partnerId: '550e8400-e29b-41d4-a716-446655440001',
  });

  assert.equal(result.ok, false);
  assert.equal(result.statusCode, 403);
  assert.deepEqual(result.details.restrictedFields, [
    'partnerId',
    'collectionPartnerId',
  ]);
});

test('validateRecordCollectionPayload blocks partner self-verification and EPR fields with 403', () => {
  const result = validateRecordCollectionPayload({
    actualWeightKg: 4.2,
    verificationStatus: 'VERIFIED',
    verifiedBy: '550e8400-e29b-41d4-a716-446655440000',
    collectionDate: '2025-01-01T00:00:00Z',
    eprCredits: 120,
  });

  assert.equal(result.ok, false);
  assert.equal(result.statusCode, 403);
  assert.deepEqual(result.details.restrictedFields, [
    'collectionDate',
    'verificationStatus',
    'verifiedBy',
    'eprCredits',
  ]);
});

test('validatePartnerCollectionsQuery validates pagination and verificationStatus filters', () => {
  const valid = validatePartnerCollectionsQuery({
    page: '2',
    limit: '15',
    verificationStatus: 'pending',
  });
  assert.equal(valid.ok, true);
  assert.equal(valid.data.page, 2);
  assert.equal(valid.data.limit, 15);
  assert.equal(valid.data.verificationStatus, 'PENDING');

  const invalid = validatePartnerCollectionsQuery({
    page: '-1',
    verificationStatus: 'AUTO_APPROVED',
  });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.statusCode, 400);
  assert.ok(invalid.details.page);
  assert.ok(invalid.details.verificationStatus);
});
