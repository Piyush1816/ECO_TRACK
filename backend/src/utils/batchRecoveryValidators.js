import { BATCH_RECOVERY_STATUSES } from './constants.js';
import {
  isValidUuid,
  isNonNegativeNumber,
  isValidTextLength,
  parsePositiveInt,
  findForbiddenFields,
} from './validators.js';

export const ALLOWED_RECOVERY_STATUSES = Object.freeze(
  Object.values(BATCH_RECOVERY_STATUSES)
);

const BATCH_CODE_REGEX = /^[A-Z0-9][A-Z0-9_-]{3,39}$/;

export const FORBIDDEN_AUTHORIZE_RECOVERY_FIELDS = Object.freeze([
  'id',
  'originalBatchId',
  'original_batch_id',
  'recyclerId',
  'recycler_id',
  'authorizedBy',
  'authorized_by',
  'adminId',
  'admin_id',
  'status',
  'replacementBatchId',
  'replacement_batch_id',
  'authorizedAt',
  'authorized_at',
  'usedAt',
  'used_at',
]);

export const FORBIDDEN_CREATE_REPLACEMENT_FIELDS = Object.freeze([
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
  'replacesBatchId',
  'replaces_batch_id',
  'recoveryAuthorizationId',
  'recovery_authorization_id',
  'collectionRecordIds',
  'collection_record_ids',
  'totalInputWeightKg',
  'total_input_weight_kg',
  'eprCredits',
  'epr_credits',
  'eprLedgerId',
  'epr_ledger_id',
]);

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

export function validateAuthorizeRecoveryPayload(rawBody) {
  const body =
    rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody) ? rawBody : {};

  const restrictedFields = findForbiddenFields(body, FORBIDDEN_AUTHORIZE_RECOVERY_FIELDS);
  if (restrictedFields.length > 0) {
    return {
      ok: false,
      statusCode: 403,
      error:
        'Administrators cannot supply forged actor IDs, status overrides, or replacement batch IDs when authorizing recovery.',
      details: { restrictedFields },
    };
  }

  const rawReason =
    body.reason !== undefined ? body.reason : body.recoveryReason;

  if (typeof rawReason !== 'string' || !isValidTextLength(rawReason, 5, 1000)) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Validation failed.',
      details: {
        reason: 'A mandatory recovery reason between 5 and 1000 characters is required.',
      },
    };
  }

  return {
    ok: true,
    data: {
      reason: rawReason.trim(),
    },
  };
}

export function validateListRecoveryAuthorizationsQuery(rawQuery) {
  const queryParams = rawQuery && typeof rawQuery === 'object' ? rawQuery : {};
  const validationErrors = {};

  const page = parsePositiveInt(queryParams.page, 1, { min: 1, max: 10000 });
  if (page === null) {
    validationErrors.page = 'page must be a positive integer between 1 and 10000.';
  }

  const limit = parsePositiveInt(queryParams.limit, 20, { min: 1, max: 100 });
  if (limit === null) {
    validationErrors.limit = 'limit must be a positive integer between 1 and 100.';
  }

  let status = null;
  if (queryParams.status !== undefined && queryParams.status !== '') {
    const normalized = String(queryParams.status).trim().toUpperCase();
    if (!ALLOWED_RECOVERY_STATUSES.includes(normalized)) {
      validationErrors.status = `status must be one of: ${ALLOWED_RECOVERY_STATUSES.join(', ')}.`;
    } else {
      status = normalized;
    }
  }

  let originalBatchId = null;
  if (queryParams.originalBatchId !== undefined && queryParams.originalBatchId !== '') {
    if (!isValidUuid(queryParams.originalBatchId)) {
      validationErrors.originalBatchId = 'originalBatchId must be a valid UUID.';
    } else {
      originalBatchId = queryParams.originalBatchId.trim().toLowerCase();
    }
  }

  let recyclerId = null;
  if (queryParams.recyclerId !== undefined && queryParams.recyclerId !== '') {
    if (!isValidUuid(queryParams.recyclerId)) {
      validationErrors.recyclerId = 'recyclerId must be a valid UUID.';
    } else {
      recyclerId = queryParams.recyclerId.trim().toLowerCase();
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
      status,
      originalBatchId,
      recyclerId,
    },
  };
}

export function validateCreateReplacementBatchPayload(rawBody) {
  const body =
    rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody) ? rawBody : {};

  const restrictedFields = findForbiddenFields(
    body,
    FORBIDDEN_CREATE_REPLACEMENT_FIELDS
  );
  if (restrictedFields.length > 0) {
    return {
      ok: false,
      statusCode: 403,
      error:
        'Recyclers cannot supply forged recycler IDs, status overrides, verification metadata, collection record allocations, or EPR credits when creating a replacement batch.',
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

  let recoveredWeightKg = 0;
  if (
    body.recoveredWeightKg !== undefined &&
    body.recoveredWeightKg !== null &&
    body.recoveredWeightKg !== ''
  ) {
    const parsedRecovered = parseNonNegativeWeightKg(body.recoveredWeightKg, {
      maxKg: 100000,
    });
    if (parsedRecovered === null) {
      validationErrors.recoveredWeightKg =
        'recoveredWeightKg must be a non-negative number up to 100000 kg (max 3 decimal places).';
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
        'residueWeightKg must be a non-negative number up to 100000 kg (max 3 decimal places).';
    } else {
      residueWeightKg = parsedResidue;
    }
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
      recoveredWeightKg,
      residueWeightKg,
      processingMethod,
      notes,
    },
  };
}
