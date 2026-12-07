import { RECYCLING_BATCH_STATUSES } from './constants.js';
import {
  isValidUuid,
  parseValidWeightKg,
  isNonNegativeNumber,
  isValidIsoDate,
  isValidTextLength,
  parsePositiveInt,
  findForbiddenFields,
} from './validators.js';

export const ALLOWED_BATCH_STATUSES = Object.freeze(
  Object.values(RECYCLING_BATCH_STATUSES)
);

// Statuses a recycler is allowed to transition to via PATCH /api/v1/recycling/batches/:id.
// VERIFIED and REJECTED are strictly admin verification actions (Stage 7).
export const RECYCLER_EDITABLE_BATCH_STATUSES = Object.freeze([
  RECYCLING_BATCH_STATUSES.RECEIVED,
  RECYCLING_BATCH_STATUSES.IN_PROGRESS,
  RECYCLING_BATCH_STATUSES.COMPLETED,
]);

export const FORBIDDEN_RECYCLER_CREATE_FIELDS = Object.freeze([
  'id',
  'recyclerId',
  'recycler_id',
  'status',
  'verifiedBy',
  'verified_by',
  'verifiedAt',
  'verified_at',
  'reviewReason',
  'review_reason',
  'eprCredits',
  'epr_credits',
  'eprLedgerId',
  'epr_ledger_id',
]);

export const FORBIDDEN_RECYCLER_UPDATE_FIELDS = Object.freeze([
  'id',
  'batchCode',
  'batch_code',
  'recyclerId',
  'recycler_id',
  'collectionRecordIds',
  'collection_record_ids',
  'totalInputWeightKg',
  'total_input_weight_kg',
  'verifiedBy',
  'verified_by',
  'verifiedAt',
  'verified_at',
  'reviewReason',
  'review_reason',
  'eprCredits',
  'epr_credits',
  'eprLedgerId',
  'epr_ledger_id',
]);

const BATCH_CODE_REGEX = /^[A-Z0-9][A-Z0-9_-]{3,39}$/;

function parseNonNegativeWeightKg(value, { maxKg = 100000 } = {}) {
  if (!isNonNegativeNumber(value)) {
    return null;
  }
  const rounded = Math.round(Number(value) * 1000) / 1000;
  if (!Number.isFinite(rounded) || rounded < 0 || rounded > maxKg) {
    return null;
  }
  return rounded;
}

export function validateCreateRecyclingBatchPayload(rawBody) {
  const body =
    rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody) ? rawBody : {};

  const restrictedFields = findForbiddenFields(body, FORBIDDEN_RECYCLER_CREATE_FIELDS);
  if (restrictedFields.length > 0) {
    return {
      ok: false,
      statusCode: 403,
      error:
        'Recyclers cannot supply forged recycler IDs, batch verification fields, initial status overrides, or EPR credits.',
      details: { restrictedFields },
    };
  }

  const validationErrors = {};

  let batchCode = null;
  if (body.batchCode !== undefined && body.batchCode !== null && body.batchCode !== '') {
    if (typeof body.batchCode !== 'string') {
      validationErrors.batchCode = 'batchCode must be a text string.';
    } else {
      const normalized = body.batchCode.trim().toUpperCase();
      if (!BATCH_CODE_REGEX.test(normalized)) {
        validationErrors.batchCode =
          'batchCode must be 4-40 characters using uppercase letters, digits, hyphens, or underscores.';
      } else {
        batchCode = normalized;
      }
    }
  }

  let collectionRecordIds = [];
  if (!Array.isArray(body.collectionRecordIds) || body.collectionRecordIds.length === 0) {
    validationErrors.collectionRecordIds =
      'collectionRecordIds must be a non-empty array of verified collection record UUIDs.';
  } else if (body.collectionRecordIds.length > 100) {
    validationErrors.collectionRecordIds =
      'A single recycling batch cannot include more than 100 collection records.';
  } else {
    const cleaned = [];
    const seen = new Set();
    let hasInvalid = false;
    let hasDuplicate = false;

    for (const item of body.collectionRecordIds) {
      if (!isValidUuid(item)) {
        hasInvalid = true;
        break;
      }
      const normalizedId = item.trim().toLowerCase();
      if (seen.has(normalizedId)) {
        hasDuplicate = true;
        break;
      }
      seen.add(normalizedId);
      cleaned.push(normalizedId);
    }

    if (hasInvalid) {
      validationErrors.collectionRecordIds =
        'Every item in collectionRecordIds must be a valid UUID.';
    } else if (hasDuplicate) {
      validationErrors.collectionRecordIds =
        'collectionRecordIds must not contain duplicate IDs.';
    } else {
      collectionRecordIds = cleaned;
    }
  }

  let totalInputWeightKg = null;
  if (
    body.totalInputWeightKg !== undefined &&
    body.totalInputWeightKg !== null &&
    body.totalInputWeightKg !== ''
  ) {
    const parsedInput = parseValidWeightKg(body.totalInputWeightKg, { maxKg: 100000 });
    if (parsedInput === null) {
      validationErrors.totalInputWeightKg =
        'totalInputWeightKg must be a positive number up to 100000 kg (max 3 decimal places).';
    } else {
      totalInputWeightKg = parsedInput;
    }
  }

  let recoveredWeightKg = 0;
  if (
    body.recoveredWeightKg !== undefined &&
    body.recoveredWeightKg !== null &&
    body.recoveredWeightKg !== ''
  ) {
    const parsedRecovered = parseValidWeightKg(body.recoveredWeightKg, { maxKg: 100000 });
    if (parsedRecovered === null) {
      validationErrors.recoveredWeightKg =
        'recoveredWeightKg must be a positive number when provided (max 3 decimal places).';
    } else {
      recoveredWeightKg = parsedRecovered;
    }
  }

  let residueWeightKg = 0;
  if (
    body.residueWeightKg !== undefined &&
    body.residueWeightKg !== null &&
    body.residueWeightKg !== ''
  ) {
    const parsedResidue = parseNonNegativeWeightKg(body.residueWeightKg, {
      maxKg: 100000,
    });
    if (parsedResidue === null) {
      validationErrors.residueWeightKg =
        'residueWeightKg must be a non-negative number (max 3 decimal places).';
    } else {
      residueWeightKg = parsedResidue;
    }
  }

  if (
    totalInputWeightKg !== null &&
    Math.round((recoveredWeightKg + residueWeightKg) * 1000) / 1000 > totalInputWeightKg
  ) {
    validationErrors.weightBalance =
      'recoveredWeightKg + residueWeightKg cannot exceed totalInputWeightKg.';
  }

  let processingMethod = null;
  if (body.processingMethod !== undefined && body.processingMethod !== null) {
    if (
      typeof body.processingMethod !== 'string' ||
      (body.processingMethod.trim().length > 0 &&
        !isValidTextLength(body.processingMethod, 3, 500))
    ) {
      validationErrors.processingMethod =
        'processingMethod must be a string between 3 and 500 characters.';
    } else {
      processingMethod =
        body.processingMethod.trim() === '' ? null : body.processingMethod.trim();
    }
  }

  let notes = null;
  if (body.notes !== undefined && body.notes !== null) {
    if (typeof body.notes !== 'string' || body.notes.trim().length > 1000) {
      validationErrors.notes = 'notes must be a string of at most 1000 characters.';
    } else {
      notes = body.notes.trim() === '' ? null : body.notes.trim();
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
      batchCode,
      collectionRecordIds,
      totalInputWeightKg,
      recoveredWeightKg,
      residueWeightKg,
      processingMethod,
      notes,
    },
  };
}

export function validateListRecyclingBatchesQuery(rawQuery) {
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

  let status = null;
  if (queryParams.status !== undefined && queryParams.status !== '') {
    const normalized = String(queryParams.status).trim().toUpperCase();
    if (!ALLOWED_BATCH_STATUSES.includes(normalized)) {
      validationErrors.status = `status must be one of: ${ALLOWED_BATCH_STATUSES.join(', ')}.`;
    } else {
      status = normalized;
    }
  }

  let date = null;
  if (queryParams.date !== undefined && queryParams.date !== '') {
    const str = String(queryParams.date).trim();
    if (!isValidIsoDate(str)) {
      validationErrors.date = 'date must be a valid YYYY-MM-DD calendar date.';
    } else {
      date = str;
    }
  }

  let dateFrom = null;
  if (queryParams.dateFrom !== undefined && queryParams.dateFrom !== '') {
    const str = String(queryParams.dateFrom).trim();
    if (!isValidIsoDate(str)) {
      validationErrors.dateFrom = 'dateFrom must be a valid YYYY-MM-DD calendar date.';
    } else {
      dateFrom = str;
    }
  }

  let dateTo = null;
  if (queryParams.dateTo !== undefined && queryParams.dateTo !== '') {
    const str = String(queryParams.dateTo).trim();
    if (!isValidIsoDate(str)) {
      validationErrors.dateTo = 'dateTo must be a valid YYYY-MM-DD calendar date.';
    } else {
      dateTo = str;
    }
  }

  if (dateFrom && dateTo && dateFrom > dateTo) {
    validationErrors.dateRange = 'dateFrom cannot be later than dateTo.';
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
      status,
      date,
      dateFrom,
      dateTo,
    },
  };
}

export function validateUpdateRecyclingBatchPayload(rawBody) {
  const body =
    rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody) ? rawBody : {};

  const restrictedFields = findForbiddenFields(body, FORBIDDEN_RECYCLER_UPDATE_FIELDS);
  if (restrictedFields.length > 0) {
    return {
      ok: false,
      statusCode: 403,
      error:
        'Recyclers cannot change batch ownership, collection records, verification metadata, or EPR credits.',
      details: { restrictedFields },
    };
  }

  const editableFields = [
    'recoveredWeightKg',
    'residueWeightKg',
    'processingMethod',
    'notes',
    'status',
  ];

  const providedFields = editableFields.filter((field) =>
    Object.prototype.hasOwnProperty.call(body, field)
  );

  if (providedFields.length === 0) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Provide at least one editable processing field to update.',
      details: { editableFields },
    };
  }

  const validationErrors = {};
  const updates = {};

  if (Object.prototype.hasOwnProperty.call(body, 'status')) {
    if (typeof body.status !== 'string') {
      validationErrors.status = 'status must be a text string.';
    } else {
      const normalizedStatus = body.status.trim().toUpperCase();
      if (
        normalizedStatus === RECYCLING_BATCH_STATUSES.VERIFIED ||
        normalizedStatus === RECYCLING_BATCH_STATUSES.REJECTED
      ) {
        return {
          ok: false,
          statusCode: 403,
          error:
            'Recyclers cannot self-verify or reject recycling batches. Batch verification is an administrator operation.',
        };
      }
      if (!RECYCLER_EDITABLE_BATCH_STATUSES.includes(normalizedStatus)) {
        validationErrors.status = `status must be one of: ${RECYCLER_EDITABLE_BATCH_STATUSES.join(', ')}.`;
      } else {
        updates.status = normalizedStatus;
      }
    }
  }

  if (Object.prototype.hasOwnProperty.call(body, 'recoveredWeightKg')) {
    const parsedRecovered = parseValidWeightKg(body.recoveredWeightKg, { maxKg: 100000 });
    if (parsedRecovered === null) {
      validationErrors.recoveredWeightKg =
        'recoveredWeightKg must be a positive number up to 100000 kg (max 3 decimal places).';
    } else {
      updates.recoveredWeightKg = parsedRecovered;
    }
  }

  if (Object.prototype.hasOwnProperty.call(body, 'residueWeightKg')) {
    const parsedResidue = parseNonNegativeWeightKg(body.residueWeightKg, {
      maxKg: 100000,
    });
    if (parsedResidue === null) {
      validationErrors.residueWeightKg =
        'residueWeightKg must be a non-negative number up to 100000 kg (max 3 decimal places).';
    } else {
      updates.residueWeightKg = parsedResidue;
    }
  }

  if (Object.prototype.hasOwnProperty.call(body, 'processingMethod')) {
    if (
      body.processingMethod !== null &&
      (typeof body.processingMethod !== 'string' ||
        (body.processingMethod.trim().length > 0 &&
          !isValidTextLength(body.processingMethod, 3, 500)))
    ) {
      validationErrors.processingMethod =
        'processingMethod must be null or a string between 3 and 500 characters.';
    } else {
      updates.processingMethod =
        body.processingMethod === null || body.processingMethod.trim() === ''
          ? null
          : body.processingMethod.trim();
    }
  }

  if (Object.prototype.hasOwnProperty.call(body, 'notes')) {
    if (
      body.notes !== null &&
      (typeof body.notes !== 'string' || body.notes.trim().length > 1000)
    ) {
      validationErrors.notes =
        'notes must be null or a string of at most 1000 characters.';
    } else {
      updates.notes =
        body.notes === null || body.notes.trim() === '' ? null : body.notes.trim();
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
