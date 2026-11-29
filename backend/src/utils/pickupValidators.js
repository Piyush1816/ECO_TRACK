import { PICKUP_STATUSES } from './constants.js';
import {
  isValidUuid,
  parseValidWeightKg,
  isValidPickupDate,
  isValidTextLength,
  parsePositiveInt,
  findForbiddenFields,
} from './validators.js';
import { validateAndNormalizeDeviceItems } from './deviceItems.js';
import { validateCoordinatePair } from './geo.js';

export const ALLOWED_PICKUP_STATUSES = Object.freeze(Object.values(PICKUP_STATUSES));

// Fields citizens are never permitted to set or overwrite directly
export const FORBIDDEN_CITIZEN_PICKUP_FIELDS = Object.freeze([
  'id',
  'requestCode',
  'request_code',
  'citizenId',
  'citizen_id',
  'assignedPartnerId',
  'assigned_partner_id',
  'assignedRecyclerId',
  'assigned_recycler_id',
  'assignmentDistanceKm',
  'assignment_distance_km',
  'acceptanceExpiresAt',
  'acceptance_expires_at',
  'collectionPartnerId',
  'collection_partner_id',
  'status',
  'verifiedWeightKg',
  'verified_weight_kg',
  'actualWeightKg',
  'actual_weight_kg',
  'eprCredits',
  'epr_credits',
  'eprReference',
  'epr_reference',
  'eprLedgerId',
  'epr_ledger_id',
]);

export const EDITABLE_PICKUP_FIELDS = Object.freeze([
  'categoryId',
  'categoryCode',
  'deviceItems',
  'itemsSummary',
  'estimatedWeightKg',
  'preferredPickupDate',
  'pickupAddress',
  'pickupLatitude',
  'pickupLongitude',
  'serviceArea',
  'notes',
]);

function validateCategoryInput(body, validationErrors, { required }) {
  const hasCategoryId =
    body.categoryId !== undefined && body.categoryId !== null && body.categoryId !== '';
  const hasCategoryCode =
    body.categoryCode !== undefined &&
    body.categoryCode !== null &&
    body.categoryCode !== '';

  if (required && !hasCategoryId && !hasCategoryCode) {
    validationErrors.category =
      'An e-waste category is required (provide categoryId or categoryCode).';
    return;
  }

  if (hasCategoryId && !isValidUuid(body.categoryId)) {
    validationErrors.categoryId = 'categoryId must be a valid UUID.';
  }

  if (
    hasCategoryCode &&
    (typeof body.categoryCode !== 'string' || !isValidTextLength(body.categoryCode, 2, 50))
  ) {
    validationErrors.categoryCode =
      'categoryCode must be a string between 2 and 50 characters.';
  }
}

export function validateCreatePickupPayload(rawBody, { referenceDate = new Date() } = {}) {
  const body = rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody) ? rawBody : {};

  const restrictedFields = findForbiddenFields(body, FORBIDDEN_CITIZEN_PICKUP_FIELDS);
  if (restrictedFields.length > 0) {
    return {
      ok: false,
      statusCode: 403,
      error:
        'Request contains restricted fields that cannot be set by citizens (such as citizenId, status, assignedPartnerId, verified weight, or EPR fields).',
      details: { restrictedFields },
    };
  }

  const validationErrors = {};
  validateCategoryInput(body, validationErrors, { required: true });

  const hasDeviceItemsField = Object.prototype.hasOwnProperty.call(body, 'deviceItems');
  let normalizedDeviceItems = null;
  let resolvedItemsSummary = null;

  if (hasDeviceItemsField && body.deviceItems !== undefined && body.deviceItems !== null) {
    const deviceCheck = validateAndNormalizeDeviceItems(body.deviceItems);
    if (!deviceCheck.ok) {
      validationErrors.deviceItems = deviceCheck.error;
      validationErrors.itemsSummary = deviceCheck.error;
    } else {
      normalizedDeviceItems = deviceCheck.deviceItems;
      resolvedItemsSummary = deviceCheck.itemsSummary;
    }
  } else if (isValidTextLength(body.itemsSummary, 4, 1000)) {
    resolvedItemsSummary = body.itemsSummary.trim();
  } else {
    const msg = hasDeviceItemsField
      ? 'Add at least one electronic device with its quantity.'
      : 'Device details and quantity (itemsSummary or deviceItems) must be provided.';
    validationErrors.deviceItems = msg;
    validationErrors.itemsSummary = msg;
  }

  const parsedWeightKg = parseValidWeightKg(body.estimatedWeightKg);
  if (parsedWeightKg === null) {
    validationErrors.estimatedWeightKg =
      'Estimated weight (estimatedWeightKg) must be a positive number up to 10000 kg (max 3 decimal places).';
  }

  if (!isValidPickupDate(body.preferredPickupDate, { referenceDate })) {
    validationErrors.preferredPickupDate =
      'Preferred pickup date (preferredPickupDate) must be a valid YYYY-MM-DD date from today up to 365 days ahead.';
  }

  if (!isValidTextLength(body.pickupAddress, 5, 500)) {
    validationErrors.pickupAddress =
      'Collection address (pickupAddress) must be between 5 and 500 characters.';
  }

  if (body.notes !== undefined && body.notes !== null) {
    if (typeof body.notes !== 'string' || body.notes.trim().length > 1000) {
      validationErrors.notes = 'Additional notes must be a string of at most 1000 characters.';
    }
  }

  const coordCheck = validateCoordinatePair(body.pickupLatitude, body.pickupLongitude, {
    required: false,
    fieldPrefix: 'Pickup',
  });
  if (coordCheck.errors.length > 0) {
    validationErrors.pickupLocation = coordCheck.errors.join(' ');
  }

  let normalizedServiceArea = null;
  if (body.serviceArea !== undefined && body.serviceArea !== null && body.serviceArea !== '') {
    if (typeof body.serviceArea !== 'string' || body.serviceArea.trim().length > 120) {
      validationErrors.serviceArea = 'Service area must be a string of at most 120 characters.';
    } else {
      normalizedServiceArea = body.serviceArea.trim();
    }
  }

  if (Object.keys(validationErrors).length > 0) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Validation failed.',
      details: validationErrors,
    };
  }

  return {
    ok: true,
    data: {
      categoryId: body.categoryId ? body.categoryId.trim() : null,
      categoryCode: body.categoryCode ? body.categoryCode.trim().toUpperCase() : null,
      deviceItems: normalizedDeviceItems,
      itemsSummary: resolvedItemsSummary,
      estimatedWeightKg: parsedWeightKg,
      preferredPickupDate: body.preferredPickupDate.trim(),
      pickupAddress: body.pickupAddress.trim(),
      pickupLatitude: coordCheck.latitude,
      pickupLongitude: coordCheck.longitude,
      serviceArea: normalizedServiceArea,
      notes:
        body.notes !== undefined && body.notes !== null && body.notes.trim() !== ''
          ? body.notes.trim()
          : null,
    },
  };
}

export function validateListPickupsQuery(rawQuery) {
  const queryParams = rawQuery && typeof rawQuery === 'object' ? rawQuery : {};
  const validationErrors = {};

  const page = parsePositiveInt(queryParams.page, 1, { min: 1, max: 10000 });
  if (page === null) {
    validationErrors.page = 'page must be a positive integer between 1 and 10000.';
  }

  const limit = parsePositiveInt(queryParams.limit, 10, { min: 1, max: 100 });
  if (limit === null) {
    validationErrors.limit = 'limit must be a positive integer between 1 and 100.';
  }

  let normalizedStatus = null;
  if (queryParams.status !== undefined && queryParams.status !== '') {
    normalizedStatus = String(queryParams.status).trim().toUpperCase();
    if (!ALLOWED_PICKUP_STATUSES.includes(normalizedStatus)) {
      validationErrors.status = `status must be one of: ${ALLOWED_PICKUP_STATUSES.join(', ')}.`;
    }
  }

  let categoryId = null;
  if (queryParams.categoryId !== undefined && queryParams.categoryId !== '') {
    if (!isValidUuid(String(queryParams.categoryId))) {
      validationErrors.categoryId = 'categoryId must be a valid UUID.';
    } else {
      categoryId = String(queryParams.categoryId).trim();
    }
  }

  let categoryCode = null;
  if (queryParams.categoryCode !== undefined && queryParams.categoryCode !== '') {
    const codeStr = String(queryParams.categoryCode).trim();
    if (codeStr.length < 2 || codeStr.length > 50) {
      validationErrors.categoryCode = 'categoryCode must be between 2 and 50 characters.';
    } else {
      categoryCode = codeStr.toUpperCase();
    }
  }

  let search = null;
  if (queryParams.search !== undefined && queryParams.search !== '') {
    const searchStr = String(queryParams.search).trim();
    if (searchStr.length > 100) {
      validationErrors.search = 'search query must be at most 100 characters.';
    } else if (searchStr.length > 0) {
      search = searchStr;
    }
  }

  if (Object.keys(validationErrors).length > 0) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Invalid query parameters.',
      details: validationErrors,
    };
  }

  return {
    ok: true,
    data: {
      page,
      limit,
      status: normalizedStatus,
      categoryId,
      categoryCode,
      search,
    },
  };
}

export function validateUpdatePickupPayload(rawBody, { referenceDate = new Date() } = {}) {
  const body = rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody) ? rawBody : {};

  const restrictedFields = findForbiddenFields(body, FORBIDDEN_CITIZEN_PICKUP_FIELDS);
  if (restrictedFields.length > 0) {
    return {
      ok: false,
      statusCode: 403,
      error:
        'Citizens cannot modify request ownership, status, assigned collection partner, verified weights, or EPR details.',
      details: { restrictedFields },
    };
  }

  const providedEditableFields = EDITABLE_PICKUP_FIELDS.filter((field) =>
    Object.prototype.hasOwnProperty.call(body, field)
  );

  if (providedEditableFields.length === 0) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Provide at least one editable field to update.',
      details: { editableFields: EDITABLE_PICKUP_FIELDS },
    };
  }

  const validationErrors = {};
  const updates = {};

  if (
    Object.prototype.hasOwnProperty.call(body, 'categoryId') ||
    Object.prototype.hasOwnProperty.call(body, 'categoryCode')
  ) {
    validateCategoryInput(body, validationErrors, { required: true });
    if (body.categoryId !== undefined && body.categoryId !== null && body.categoryId !== '') {
      updates.categoryId = body.categoryId.trim();
    }
    if (
      body.categoryCode !== undefined &&
      body.categoryCode !== null &&
      body.categoryCode !== ''
    ) {
      updates.categoryCode = body.categoryCode.trim().toUpperCase();
    }
  }

  const hasDeviceItemsUpdate = Object.prototype.hasOwnProperty.call(body, 'deviceItems');
  const hasItemsSummaryUpdate = Object.prototype.hasOwnProperty.call(body, 'itemsSummary');

  if (hasDeviceItemsUpdate && body.deviceItems !== undefined && body.deviceItems !== null) {
    const deviceCheck = validateAndNormalizeDeviceItems(body.deviceItems);
    if (!deviceCheck.ok) {
      validationErrors.deviceItems = deviceCheck.error;
      validationErrors.itemsSummary = deviceCheck.error;
    } else {
      updates.deviceItems = deviceCheck.deviceItems;
      updates.itemsSummary = deviceCheck.itemsSummary;
    }
  } else if (hasDeviceItemsUpdate) {
    validationErrors.deviceItems = 'Add at least one electronic device with its quantity.';
    validationErrors.itemsSummary = 'Add at least one electronic device with its quantity.';
  } else if (hasItemsSummaryUpdate) {
    if (!isValidTextLength(body.itemsSummary, 4, 1000)) {
      validationErrors.itemsSummary =
        'Device details and quantity (itemsSummary) must be between 4 and 1000 characters.';
    } else {
      updates.itemsSummary = body.itemsSummary.trim();
      updates.deviceItems = null;
    }
  }

  if (Object.prototype.hasOwnProperty.call(body, 'estimatedWeightKg')) {
    const parsedWeightKg = parseValidWeightKg(body.estimatedWeightKg);
    if (parsedWeightKg === null) {
      validationErrors.estimatedWeightKg =
        'Estimated weight (estimatedWeightKg) must be a positive number up to 10000 kg (max 3 decimal places).';
    } else {
      updates.estimatedWeightKg = parsedWeightKg;
    }
  }

  if (Object.prototype.hasOwnProperty.call(body, 'preferredPickupDate')) {
    if (!isValidPickupDate(body.preferredPickupDate, { referenceDate })) {
      validationErrors.preferredPickupDate =
        'Preferred pickup date (preferredPickupDate) must be a valid YYYY-MM-DD date from today up to 365 days ahead.';
    } else {
      updates.preferredPickupDate = body.preferredPickupDate.trim();
    }
  }

  if (Object.prototype.hasOwnProperty.call(body, 'pickupAddress')) {
    if (!isValidTextLength(body.pickupAddress, 5, 500)) {
      validationErrors.pickupAddress =
        'Collection address (pickupAddress) must be between 5 and 500 characters.';
    } else {
      updates.pickupAddress = body.pickupAddress.trim();
    }
  }

  if (Object.prototype.hasOwnProperty.call(body, 'notes')) {
    if (
      body.notes !== null &&
      (typeof body.notes !== 'string' || body.notes.trim().length > 1000)
    ) {
      validationErrors.notes =
        'Additional notes must be null or a string of at most 1000 characters.';
    } else {
      updates.notes =
        body.notes === null || body.notes.trim() === '' ? null : body.notes.trim();
    }
  }

  if (
    Object.prototype.hasOwnProperty.call(body, 'pickupLatitude') ||
    Object.prototype.hasOwnProperty.call(body, 'pickupLongitude')
  ) {
    const coordCheck = validateCoordinatePair(body.pickupLatitude, body.pickupLongitude, {
      required: false,
      fieldPrefix: 'Pickup',
    });
    if (coordCheck.errors.length > 0) {
      validationErrors.pickupLocation = coordCheck.errors.join(' ');
    } else {
      updates.pickupLatitude = coordCheck.latitude;
      updates.pickupLongitude = coordCheck.longitude;
    }
  }

  if (Object.prototype.hasOwnProperty.call(body, 'serviceArea')) {
    if (
      body.serviceArea !== null &&
      (typeof body.serviceArea !== 'string' || body.serviceArea.trim().length > 120)
    ) {
      validationErrors.serviceArea = 'Service area must be null or a string of at most 120 characters.';
    } else {
      updates.serviceArea =
        body.serviceArea === null || body.serviceArea.trim() === ''
          ? null
          : body.serviceArea.trim();
    }
  }

  if (Object.keys(validationErrors).length > 0) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Validation failed.',
      details: validationErrors,
    };
  }

  return {
    ok: true,
    data: updates,
  };
}

export function validateCancelPickupPayload(rawBody) {
  const body = rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody) ? rawBody : {};

  if (body.reason !== undefined && body.reason !== null) {
    if (typeof body.reason !== 'string' || body.reason.trim().length > 500) {
      return {
        ok: false,
        statusCode: 400,
        error: 'Validation failed.',
        details: {
          reason: 'Cancellation reason must be a string of at most 500 characters.',
        },
      };
    }
    return {
      ok: true,
      data: { reason: body.reason.trim() || null },
    };
  }

  return {
    ok: true,
    data: { reason: null },
  };
}
