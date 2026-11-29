import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseValidWeightKg,
  isValidIsoDate,
  isValidPickupDate,
  escapeLikePattern,
} from '../src/utils/validators.js';
import {
  validateCreatePickupPayload,
  validateListPickupsQuery,
  validateUpdatePickupPayload,
  validateCancelPickupPayload,
} from '../src/utils/pickupValidators.js';

const FIXED_REFERENCE_DATE = new Date(2026, 10, 28); // 2026-11-28 local time

test('validateCreatePickupPayload accepts a valid citizen pickup request', () => {
  const result = validateCreatePickupPayload(
    {
      categoryCode: 'laptops',
      itemsSummary: '2x ThinkPad Laptops, 1x Docking Station',
      estimatedWeightKg: 4.75,
      preferredPickupDate: '2026-12-05',
      pickupAddress: 'Block C, Innovation Campus, Sector 12',
      notes: 'Ring security desk at Gate 2',
    },
    { referenceDate: FIXED_REFERENCE_DATE }
  );

  assert.equal(result.ok, true);
  assert.equal(result.data.categoryCode, 'LAPTOPS');
  assert.equal(result.data.estimatedWeightKg, 4.75);
  assert.equal(result.data.preferredPickupDate, '2026-12-05');
});

test('validateCreatePickupPayload rejects missing required fields', () => {
  const result = validateCreatePickupPayload({}, { referenceDate: FIXED_REFERENCE_DATE });
  assert.equal(result.ok, false);
  assert.equal(result.statusCode, 400);
  assert.ok(result.details.category);
  assert.ok(result.details.itemsSummary);
  assert.ok(result.details.estimatedWeightKg);
  assert.ok(result.details.preferredPickupDate);
  assert.ok(result.details.pickupAddress);
});

test('validateCreatePickupPayload rejects zero, negative, and non-numeric weights', () => {
  for (const invalidWeight of [0, -2.5, 'abc', '', null, false, 0.0001, 10001]) {
    assert.equal(parseValidWeightKg(invalidWeight), null);
  }

  const zeroResult = validateCreatePickupPayload(
    {
      categoryCode: 'BATTERIES',
      itemsSummary: '4x Li-Ion Laptop Batteries',
      estimatedWeightKg: 0,
      preferredPickupDate: '2026-12-05',
      pickupAddress: '14 Green Park, Sector 12',
    },
    { referenceDate: FIXED_REFERENCE_DATE }
  );
  assert.equal(zeroResult.ok, false);
  assert.equal(zeroResult.statusCode, 400);
  assert.ok(zeroResult.details.estimatedWeightKg);
});

test('validateCreatePickupPayload rejects invalid or past pickup dates', () => {
  assert.equal(isValidIsoDate('2026-02-30'), false);
  assert.equal(isValidIsoDate('2026-13-01'), false);
  assert.equal(isValidIsoDate('28-11-2026'), false);
  assert.equal(
    isValidPickupDate('2026-11-27', { referenceDate: FIXED_REFERENCE_DATE }),
    false
  );
  assert.equal(
    isValidPickupDate('2026-11-28', { referenceDate: FIXED_REFERENCE_DATE }),
    true
  );

  const pastDateResult = validateCreatePickupPayload(
    {
      categoryCode: 'TABLETS',
      itemsSummary: '2x iPads with chargers',
      estimatedWeightKg: 1.5,
      preferredPickupDate: '2026-11-20',
      pickupAddress: '14 Green Park, Sector 12',
    },
    { referenceDate: FIXED_REFERENCE_DATE }
  );
  assert.equal(pastDateResult.ok, false);
  assert.equal(pastDateResult.statusCode, 400);
  assert.ok(pastDateResult.details.preferredPickupDate);
});

test('validateCreatePickupPayload blocks restricted citizen fields with 403', () => {
  const result = validateCreatePickupPayload(
    {
      categoryCode: 'LAPTOPS',
      itemsSummary: '1x MacBook Pro',
      estimatedWeightKg: 2.1,
      preferredPickupDate: '2026-12-05',
      pickupAddress: '14 Green Park, Sector 12',
      assignedPartnerId: '550e8400-e29b-41d4-a716-446655440000',
      status: 'COLLECTED',
    },
    { referenceDate: FIXED_REFERENCE_DATE }
  );

  assert.equal(result.ok, false);
  assert.equal(result.statusCode, 403);
  assert.deepEqual(result.details.restrictedFields, ['assignedPartnerId', 'status']);
});

test('validateListPickupsQuery validates pagination, status, and search safely', () => {
  const valid = validateListPickupsQuery({
    page: '2',
    limit: '25',
    status: 'pending',
    categoryCode: 'laptops',
    search: 'ThinkPad_50%',
  });
  assert.equal(valid.ok, true);
  assert.equal(valid.data.page, 2);
  assert.equal(valid.data.limit, 25);
  assert.equal(valid.data.status, 'PENDING');
  assert.equal(valid.data.categoryCode, 'LAPTOPS');
  assert.equal(escapeLikePattern(valid.data.search), 'ThinkPad\\_50\\%');

  const invalid = validateListPickupsQuery({
    page: '0',
    limit: '500',
    status: 'UNKNOWN_STATUS',
  });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.statusCode, 400);
  assert.ok(invalid.details.page);
  assert.ok(invalid.details.limit);
  assert.ok(invalid.details.status);
});

test('validateUpdatePickupPayload allows editable fields and blocks restricted fields', () => {
  const validUpdate = validateUpdatePickupPayload(
    {
      estimatedWeightKg: 6.2,
      preferredPickupDate: '2026-12-10',
      notes: 'Available after 2 PM',
    },
    { referenceDate: FIXED_REFERENCE_DATE }
  );
  assert.equal(validUpdate.ok, true);
  assert.equal(validUpdate.data.estimatedWeightKg, 6.2);

  const emptyUpdate = validateUpdatePickupPayload({}, { referenceDate: FIXED_REFERENCE_DATE });
  assert.equal(emptyUpdate.ok, false);
  assert.equal(emptyUpdate.statusCode, 400);

  const forbiddenUpdate = validateUpdatePickupPayload(
    {
      citizenId: '550e8400-e29b-41d4-a716-446655440000',
      verifiedWeightKg: 99,
      eprCredits: 500,
    },
    { referenceDate: FIXED_REFERENCE_DATE }
  );
  assert.equal(forbiddenUpdate.ok, false);
  assert.equal(forbiddenUpdate.statusCode, 403);
  assert.deepEqual(forbiddenUpdate.details.restrictedFields, [
    'citizenId',
    'verifiedWeightKg',
    'eprCredits',
  ]);
});

test('validateCancelPickupPayload supports optional reason and rejects invalid types', () => {
  assert.equal(validateCancelPickupPayload({}).ok, true);
  assert.equal(validateCancelPickupPayload({ reason: 'Rescheduling for next month' }).ok, true);

  const badReason = validateCancelPickupPayload({ reason: 12345 });
  assert.equal(badReason.ok, false);
  assert.equal(badReason.statusCode, 400);
});
