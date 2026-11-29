import { EPR_ENTRY_TYPES } from './constants.js';
import {
  isValidUuid,
  isPositiveNumber,
  parseValidWeightKg,
  isValidIsoDate,
  isValidTextLength,
  parsePositiveInt,
  findForbiddenFields,
} from './validators.js';

export const ALLOWED_EPR_ENTRY_TYPES = Object.freeze(Object.values(EPR_ENTRY_TYPES));

export const ALLOWED_ADJUSTMENT_TYPES = Object.freeze([
  EPR_ENTRY_TYPES.ADJUSTMENT,
  EPR_ENTRY_TYPES.REVERSAL,
]);

export const FORBIDDEN_EPR_CREATE_FIELDS = Object.freeze([
  'id',
  'recordedBy',
  'recorded_by',
  'verifiedBy',
  'verified_by',
  'adminId',
  'admin_id',
  'recordedAt',
  'recorded_at',
  'relatedLedgerId',
  'related_ledger_id',
  'entryType',
  'entry_type',
]);

export const FORBIDDEN_EPR_ADJUSTMENT_FIELDS = Object.freeze([
  'id',
  'recordedBy',
  'recorded_by',
  'verifiedBy',
  'verified_by',
  'adminId',
  'admin_id',
  'recordedAt',
  'recorded_at',
  'relatedLedgerId',
  'related_ledger_id',
  'recyclingBatchId',
  'recycling_batch_id',
]);

const TX_REF_REGEX = /^[A-Z0-9][A-Z0-9_-]{5,63}$/;

export function parseValidCreditAmount(value, { maxCredits = 99999999 } = {}) {
  if (!isPositiveNumber(value)) {
    return null;
  }
  const rounded = Math.round(Number(value) * 10000) / 10000;
  if (!Number.isFinite(rounded) || rounded <= 0 || rounded > maxCredits) {
    return null;
  }
  return rounded;
}

export function validateCreateEprLedgerPayload(rawBody) {
  const body =
    rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody) ? rawBody : {};

  const restrictedFields = findForbiddenFields(body, FORBIDDEN_EPR_CREATE_FIELDS);
  if (restrictedFields.length > 0) {
    return {
      ok: false,
      statusCode: 403,
      error:
        'Request contains restricted audit fields (such as recordedBy, verifiedBy, adminId, recordedAt, relatedLedgerId, or entryType). Actor identity is derived strictly from the authenticated administrator.',
      details: { restrictedFields },
    };
  }

  const validationErrors = {};

  if (!isValidUuid(body.recyclingBatchId)) {
    validationErrors.recyclingBatchId = 'recyclingBatchId must be a valid UUID.';
  }

  let collectionRecordId = null;
  if (
    body.collectionRecordId !== undefined &&
    body.collectionRecordId !== null &&
    body.collectionRecordId !== ''
  ) {
    if (!isValidUuid(body.collectionRecordId)) {
      validationErrors.collectionRecordId = 'collectionRecordId must be a valid UUID.';
    } else {
      collectionRecordId = body.collectionRecordId.trim().toLowerCase();
    }
  }

  let transactionReference = null;
  if (
    body.transactionReference !== undefined &&
    body.transactionReference !== null &&
    body.transactionReference !== ''
  ) {
    if (typeof body.transactionReference !== 'string') {
      validationErrors.transactionReference = 'transactionReference must be a text string.';
    } else {
      const normalized = body.transactionReference.trim().toUpperCase();
      if (!TX_REF_REGEX.test(normalized)) {
        validationErrors.transactionReference =
          'transactionReference must be 6-64 characters using uppercase letters, digits, hyphens, or underscores.';
      } else {
        transactionReference = normalized;
      }
    }
  }

  let verifiedRecycledWeightKg = null;
  if (
    body.verifiedRecycledWeightKg !== undefined &&
    body.verifiedRecycledWeightKg !== null &&
    body.verifiedRecycledWeightKg !== ''
  ) {
    const parsedWeight = parseValidWeightKg(body.verifiedRecycledWeightKg, {
      maxKg: 100000,
    });
    if (parsedWeight === null) {
      validationErrors.verifiedRecycledWeightKg =
        'verifiedRecycledWeightKg must be a positive number up to 100000 kg (max 3 decimal places).';
    } else {
      verifiedRecycledWeightKg = parsedWeight;
    }
  }

  const creditAmount = parseValidCreditAmount(body.creditAmount);
  if (creditAmount === null) {
    validationErrors.creditAmount =
      'creditAmount must be a positive number explicitly supplied by the administrator (up to 4 decimal places).';
  }

  let creditUnit = 'EPR_CREDIT';
  if (body.creditUnit !== undefined && body.creditUnit !== null && body.creditUnit !== '') {
    if (!isValidTextLength(body.creditUnit, 2, 32)) {
      validationErrors.creditUnit = 'creditUnit must be between 2 and 32 characters.';
    } else {
      creditUnit = body.creditUnit.trim();
    }
  }

  if (!isValidTextLength(body.conversionBasis, 5, 1000)) {
    validationErrors.conversionBasis =
      'conversionBasis is required (5-1000 characters) and must explicitly document the regulatory or administrative credit calculation basis.';
  }

  let auditNotes = null;
  if (body.auditNotes !== undefined && body.auditNotes !== null) {
    if (typeof body.auditNotes !== 'string' || body.auditNotes.trim().length > 1000) {
      validationErrors.auditNotes = 'auditNotes must be a string of at most 1000 characters.';
    } else {
      auditNotes = body.auditNotes.trim() === '' ? null : body.auditNotes.trim();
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
      recyclingBatchId: body.recyclingBatchId.trim().toLowerCase(),
      collectionRecordId,
      transactionReference,
      verifiedRecycledWeightKg,
      creditAmount,
      creditUnit,
      conversionBasis: body.conversionBasis.trim(),
      auditNotes,
    },
  };
}

export function validateListEprLedgerQuery(rawQuery) {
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

  let entryType = null;
  if (queryParams.entryType !== undefined && queryParams.entryType !== '') {
    const normalized = String(queryParams.entryType).trim().toUpperCase();
    if (!ALLOWED_EPR_ENTRY_TYPES.includes(normalized)) {
      validationErrors.entryType = `entryType must be one of: ${ALLOWED_EPR_ENTRY_TYPES.join(', ')}.`;
    } else {
      entryType = normalized;
    }
  }

  let recyclingBatchId = null;
  if (queryParams.recyclingBatchId !== undefined && queryParams.recyclingBatchId !== '') {
    if (!isValidUuid(String(queryParams.recyclingBatchId))) {
      validationErrors.recyclingBatchId = 'recyclingBatchId must be a valid UUID.';
    } else {
      recyclingBatchId = String(queryParams.recyclingBatchId).trim().toLowerCase();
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
      entryType,
      recyclingBatchId,
      date,
      dateFrom,
      dateTo,
    },
  };
}

export function validateEprAdjustmentPayload(rawBody) {
  const body =
    rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody) ? rawBody : {};

  const restrictedFields = findForbiddenFields(body, FORBIDDEN_EPR_ADJUSTMENT_FIELDS);
  if (restrictedFields.length > 0) {
    return {
      ok: false,
      statusCode: 403,
      error:
        'Request contains restricted audit fields (such as recordedBy, verifiedBy, adminId, relatedLedgerId, or recyclingBatchId).',
      details: { restrictedFields },
    };
  }

  const validationErrors = {};

  let entryType = null;
  if (typeof body.entryType !== 'string') {
    validationErrors.entryType = `entryType is required and must be one of: ${ALLOWED_ADJUSTMENT_TYPES.join(', ')}.`;
  } else {
    const normalized = body.entryType.trim().toUpperCase();
    if (!ALLOWED_ADJUSTMENT_TYPES.includes(normalized)) {
      validationErrors.entryType = `entryType must be one of: ${ALLOWED_ADJUSTMENT_TYPES.join(', ')}.`;
    } else {
      entryType = normalized;
    }
  }

  if (!isValidTextLength(body.reason, 5, 1000)) {
    validationErrors.reason =
      'A clear audit reason (5-1000 characters) is required for adjustments and reversals.';
  }

  let creditAmount = null;
  if (entryType === EPR_ENTRY_TYPES.ADJUSTMENT) {
    const parsedCredits = parseValidCreditAmount(body.creditAmount);
    if (parsedCredits === null) {
      validationErrors.creditAmount =
        'creditAmount must be a positive number for ADJUSTMENT entries (up to 4 decimal places).';
    } else {
      creditAmount = parsedCredits;
    }
  } else if (
    body.creditAmount !== undefined &&
    body.creditAmount !== null &&
    body.creditAmount !== ''
  ) {
    const parsedCredits = parseValidCreditAmount(body.creditAmount);
    if (parsedCredits === null) {
      validationErrors.creditAmount =
        'creditAmount must be a positive number when supplied on REVERSAL entries.';
    } else {
      creditAmount = parsedCredits;
    }
  }

  let verifiedRecycledWeightKg = null;
  if (
    body.verifiedRecycledWeightKg !== undefined &&
    body.verifiedRecycledWeightKg !== null &&
    body.verifiedRecycledWeightKg !== ''
  ) {
    const parsedWeight = parseValidWeightKg(body.verifiedRecycledWeightKg, {
      maxKg: 100000,
    });
    if (parsedWeight === null) {
      validationErrors.verifiedRecycledWeightKg =
        'verifiedRecycledWeightKg must be a positive number up to 100000 kg.';
    } else {
      verifiedRecycledWeightKg = parsedWeight;
    }
  }

  let conversionBasis = null;
  if (entryType === EPR_ENTRY_TYPES.ADJUSTMENT) {
    if (!isValidTextLength(body.conversionBasis, 5, 1000)) {
      validationErrors.conversionBasis =
        'conversionBasis (5-1000 characters) is required for ADJUSTMENT entries.';
    } else {
      conversionBasis = body.conversionBasis.trim();
    }
  } else if (
    body.conversionBasis !== undefined &&
    body.conversionBasis !== null &&
    body.conversionBasis !== ''
  ) {
    if (!isValidTextLength(body.conversionBasis, 5, 1000)) {
      validationErrors.conversionBasis =
        'conversionBasis must be between 5 and 1000 characters when provided.';
    } else {
      conversionBasis = body.conversionBasis.trim();
    }
  }

  let transactionReference = null;
  if (
    body.transactionReference !== undefined &&
    body.transactionReference !== null &&
    body.transactionReference !== ''
  ) {
    if (typeof body.transactionReference !== 'string') {
      validationErrors.transactionReference = 'transactionReference must be a text string.';
    } else {
      const normalized = body.transactionReference.trim().toUpperCase();
      if (!TX_REF_REGEX.test(normalized)) {
        validationErrors.transactionReference =
          'transactionReference must be 6-64 characters using uppercase letters, digits, hyphens, or underscores.';
      } else {
        transactionReference = normalized;
      }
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
      entryType,
      reason: body.reason.trim(),
      creditAmount,
      verifiedRecycledWeightKg,
      conversionBasis,
      transactionReference,
    },
  };
}
