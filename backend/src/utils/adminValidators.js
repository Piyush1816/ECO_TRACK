import {
  ALLOWED_ROLES,
  PICKUP_STATUSES,
  COLLECTION_VERIFICATION_STATUSES,
  RECYCLING_BATCH_STATUSES,
} from './constants.js';
import {
  isValidUuid,
  isValidIsoDate,
  isValidTextLength,
  parsePositiveInt,
  findForbiddenFields,
} from './validators.js';

export const ALLOWED_PICKUP_STATUSES = Object.freeze(Object.values(PICKUP_STATUSES));
export const ALLOWED_COLLECTION_STATUSES = Object.freeze(
  Object.values(COLLECTION_VERIFICATION_STATUSES)
);
export const ALLOWED_BATCH_STATUSES = Object.freeze(
  Object.values(RECYCLING_BATCH_STATUSES)
);
export const REVIEW_DECISIONS = Object.freeze(['VERIFIED', 'REJECTED']);

export const FORBIDDEN_ADMIN_ACTOR_FIELDS = Object.freeze([
  'assignedBy',
  'assigned_by',
  'verifiedBy',
  'verified_by',
  'changedBy',
  'changed_by',
  'adminId',
  'admin_id',
  'verifiedAt',
  'verified_at',
  'changeSource',
  'change_source',
]);

function parseBooleanQuery(value) {
  if (value === undefined || value === null || value === '') {
    return { valid: true, value: null };
  }
  const normalized = String(value).trim().toLowerCase();
  if (normalized === 'true') {
    return { valid: true, value: true };
  }
  if (normalized === 'false') {
    return { valid: true, value: false };
  }
  return { valid: false, value: null };
}

export function validateAdminPickupsQuery(rawQuery) {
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
    if (!ALLOWED_PICKUP_STATUSES.includes(normalized)) {
      validationErrors.status = `status must be one of: ${ALLOWED_PICKUP_STATUSES.join(', ')}.`;
    } else {
      status = normalized;
    }
  }

  let assignedPartnerId = null;
  if (
    queryParams.assignedPartnerId !== undefined &&
    queryParams.assignedPartnerId !== ''
  ) {
    if (!isValidUuid(String(queryParams.assignedPartnerId))) {
      validationErrors.assignedPartnerId = 'assignedPartnerId must be a valid UUID.';
    } else {
      assignedPartnerId = String(queryParams.assignedPartnerId).trim().toLowerCase();
    }
  }

  let categoryId = null;
  if (queryParams.categoryId !== undefined && queryParams.categoryId !== '') {
    if (!isValidUuid(String(queryParams.categoryId))) {
      validationErrors.categoryId = 'categoryId must be a valid UUID.';
    } else {
      categoryId = String(queryParams.categoryId).trim().toLowerCase();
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
    const str = String(queryParams.search).trim();
    if (str.length > 100) {
      validationErrors.search = 'search query must be at most 100 characters.';
    } else if (str.length > 0) {
      search = str;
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
      assignedPartnerId,
      categoryId,
      categoryCode,
      search,
    },
  };
}

export function validateAssignPickupPayload(rawBody) {
  const body =
    rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody) ? rawBody : {};

  const restrictedFields = findForbiddenFields(body, FORBIDDEN_ADMIN_ACTOR_FIELDS);
  if (restrictedFields.length > 0) {
    return {
      ok: false,
      statusCode: 403,
      error:
        'Administrator identity and audit metadata are derived server-side and cannot be supplied in the request body.',
      details: { restrictedFields },
    };
  }

  const validationErrors = {};

  if (!isValidUuid(body.partnerId)) {
    validationErrors.partnerId = 'partnerId must be a valid user UUID.';
  }

  if (!isValidTextLength(body.reason, 5, 1000)) {
    validationErrors.reason =
      'An assignment reason between 5 and 1000 characters is required.';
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
      partnerId: body.partnerId.trim().toLowerCase(),
      reason: body.reason.trim(),
    },
  };
}

export function validateAdminCollectionsQuery(rawQuery) {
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

  let verificationStatus = null;
  if (
    queryParams.verificationStatus !== undefined &&
    queryParams.verificationStatus !== ''
  ) {
    const normalized = String(queryParams.verificationStatus).trim().toUpperCase();
    if (!ALLOWED_COLLECTION_STATUSES.includes(normalized)) {
      validationErrors.verificationStatus = `verificationStatus must be one of: ${ALLOWED_COLLECTION_STATUSES.join(', ')}.`;
    } else {
      verificationStatus = normalized;
    }
  }

  let partnerId = null;
  if (queryParams.partnerId !== undefined && queryParams.partnerId !== '') {
    if (!isValidUuid(String(queryParams.partnerId))) {
      validationErrors.partnerId = 'partnerId must be a valid UUID.';
    } else {
      partnerId = String(queryParams.partnerId).trim().toLowerCase();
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
      verificationStatus,
      partnerId,
      date,
      dateFrom,
      dateTo,
    },
  };
}

export function validateAdminReviewPayload(rawBody, { requireReasonOnVerify = true } = {}) {
  const body =
    rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody) ? rawBody : {};

  const restrictedFields = findForbiddenFields(body, FORBIDDEN_ADMIN_ACTOR_FIELDS);
  if (restrictedFields.length > 0) {
    return {
      ok: false,
      statusCode: 403,
      error:
        'Administrator identity and verification metadata are derived server-side and cannot be supplied in the request body.',
      details: { restrictedFields },
    };
  }

  const validationErrors = {};

  let decision = null;
  if (typeof body.decision !== 'string') {
    validationErrors.decision = `decision is required and must be one of: ${REVIEW_DECISIONS.join(', ')}.`;
  } else {
    const normalized = body.decision.trim().toUpperCase();
    if (!REVIEW_DECISIONS.includes(normalized)) {
      validationErrors.decision = `decision must be one of: ${REVIEW_DECISIONS.join(', ')}.`;
    } else {
      decision = normalized;
    }
  }

  const mustHaveReason =
    decision === 'REJECTED' || (decision === 'VERIFIED' && requireReasonOnVerify);

  let reason = null;
  if (mustHaveReason) {
    if (!isValidTextLength(body.reason, 5, 1000)) {
      validationErrors.reason =
        'A meaningful review reason between 5 and 1000 characters is required.';
    } else {
      reason = body.reason.trim();
    }
  } else if (body.reason !== undefined && body.reason !== null && body.reason !== '') {
    if (!isValidTextLength(body.reason, 5, 1000)) {
      validationErrors.reason =
        'Review reason must be between 5 and 1000 characters when provided.';
    } else {
      reason = body.reason.trim();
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
      decision,
      reason,
    },
  };
}

export function validateAdminBatchesQuery(rawQuery) {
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

  let recyclerId = null;
  if (queryParams.recyclerId !== undefined && queryParams.recyclerId !== '') {
    if (!isValidUuid(String(queryParams.recyclerId))) {
      validationErrors.recyclerId = 'recyclerId must be a valid UUID.';
    } else {
      recyclerId = String(queryParams.recyclerId).trim().toLowerCase();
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
      recyclerId,
    },
  };
}

export function validateAdminUsersQuery(rawQuery) {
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

  let role = null;
  if (queryParams.role !== undefined && queryParams.role !== '') {
    const normalized = String(queryParams.role).trim().toUpperCase();
    if (!ALLOWED_ROLES.includes(normalized)) {
      validationErrors.role = `role must be one of: ${ALLOWED_ROLES.join(', ')}.`;
    } else {
      role = normalized;
    }
  }

  const activeParsed = parseBooleanQuery(queryParams.isActive);
  if (!activeParsed.valid) {
    validationErrors.isActive = 'isActive must be true or false.';
  }

  let search = null;
  if (queryParams.search !== undefined && queryParams.search !== '') {
    const str = String(queryParams.search).trim();
    if (str.length > 100) {
      validationErrors.search = 'search query must be at most 100 characters.';
    } else if (str.length > 0) {
      search = str;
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
      role,
      isActive: activeParsed.value,
      search,
    },
  };
}

export function validateChangeUserRolePayload(rawBody) {
  const body =
    rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody) ? rawBody : {};

  const restrictedFields = findForbiddenFields(body, FORBIDDEN_ADMIN_ACTOR_FIELDS);
  if (restrictedFields.length > 0) {
    return {
      ok: false,
      statusCode: 403,
      error:
        'Administrator identity and audit metadata are derived server-side and cannot be supplied in the request body.',
      details: { restrictedFields },
    };
  }

  const validationErrors = {};

  let role = null;
  if (typeof body.role !== 'string') {
    validationErrors.role = `role is required and must be one of: ${ALLOWED_ROLES.join(', ')}.`;
  } else {
    const normalized = body.role.trim().toUpperCase();
    if (!ALLOWED_ROLES.includes(normalized)) {
      validationErrors.role = `role must be one of: ${ALLOWED_ROLES.join(', ')}.`;
    } else {
      role = normalized;
    }
  }

  if (!isValidTextLength(body.reason, 5, 1000)) {
    validationErrors.reason =
      'A role change reason between 5 and 1000 characters is required.';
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
      role,
      reason: body.reason.trim(),
    },
  };
}

export function validateChangeUserStatusPayload(rawBody) {
  const body =
    rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody) ? rawBody : {};

  const restrictedFields = findForbiddenFields(body, FORBIDDEN_ADMIN_ACTOR_FIELDS);
  if (restrictedFields.length > 0) {
    return {
      ok: false,
      statusCode: 403,
      error:
        'Administrator identity and audit metadata are derived server-side and cannot be supplied in the request body.',
      details: { restrictedFields },
    };
  }

  const validationErrors = {};

  if (typeof body.isActive !== 'boolean') {
    validationErrors.isActive = 'isActive must be a boolean (true or false).';
  }

  if (!isValidTextLength(body.reason, 5, 1000)) {
    validationErrors.reason =
      'A status change reason between 5 and 1000 characters is required.';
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
      isActive: body.isActive,
      reason: body.reason.trim(),
    },
  };
}
