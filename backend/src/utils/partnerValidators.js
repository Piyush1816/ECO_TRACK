import {
  PICKUP_STATUSES,
  COLLECTION_VERIFICATION_STATUSES,
  PARTNER_AVAILABILITY_STATUSES,
} from './constants.js';
import {
  parseValidWeightKg,
  isValidIsoDate,
  isValidTextLength,
  parsePositiveInt,
  findForbiddenFields,
} from './validators.js';
import { validateAndNormalizeDeviceItems } from './deviceItems.js';
import { validateCoordinatePair, validateProofPhoto } from './geo.js';

export const ALLOWED_PICKUP_STATUSES = Object.freeze(Object.values(PICKUP_STATUSES));
export const ALLOWED_VERIFICATION_STATUSES = Object.freeze(
  Object.values(COLLECTION_VERIFICATION_STATUSES)
);
export const ALLOWED_AVAILABILITY_STATUSES = Object.freeze(
  Object.values(PARTNER_AVAILABILITY_STATUSES)
);

// Fields collection partners are never permitted to forge, override, or self-approve
export const FORBIDDEN_PARTNER_ACCEPT_FIELDS = Object.freeze([
  'id',
  'citizenId',
  'citizen_id',
  'partnerId',
  'partner_id',
  'assignedPartnerId',
  'assigned_partner_id',
  'collectionPartnerId',
  'collection_partner_id',
  'status',
  'partnerAcceptedAt',
  'partner_accepted_at',
  'actualWeightKg',
  'actual_weight_kg',
  'verifiedWeightKg',
  'verified_weight_kg',
  'verificationStatus',
  'verification_status',
  'verifiedBy',
  'verified_by',
  'eprCredits',
  'epr_credits',
]);

export const FORBIDDEN_PARTNER_COLLECT_FIELDS = Object.freeze([
  'id',
  'pickupRequestId',
  'pickup_request_id',
  'citizenId',
  'citizen_id',
  'partnerId',
  'partner_id',
  'assignedPartnerId',
  'assigned_partner_id',
  'collectionPartnerId',
  'collection_partner_id',
  'status',
  'collectionDate',
  'collection_date',
  'verificationStatus',
  'verification_status',
  'verifiedBy',
  'verified_by',
  'verified',
  'isVerified',
  'is_verified',
  'verifiedWeightKg',
  'verified_weight_kg',
  'eprCredits',
  'epr_credits',
  'eprReference',
  'epr_reference',
  'eprLedgerId',
  'epr_ledger_id',
  'recyclingBatchId',
  'recycling_batch_id',
]);

export const FORBIDDEN_PARTNER_DELIVER_FIELDS = Object.freeze([
  'id',
  'pickupRequestId',
  'pickup_request_id',
  'collectionRecordId',
  'collection_record_id',
  'partnerId',
  'partner_id',
  'collectionPartnerId',
  'collection_partner_id',
  'recyclerId',
  'recycler_id',
  'receivedWeightKg',
  'received_weight_kg',
  'deliveryStatus',
  'delivery_status',
  'verifiedBy',
  'verified_by',
  'verifiedAt',
  'verified_at',
  'eprCredits',
  'epr_credits',
]);

export function validatePartnerPickupsQuery(rawQuery) {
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

  let preferredPickupDate = null;
  if (
    queryParams.preferredPickupDate !== undefined &&
    queryParams.preferredPickupDate !== ''
  ) {
    const dateStr = String(queryParams.preferredPickupDate).trim();
    if (!isValidIsoDate(dateStr)) {
      validationErrors.preferredPickupDate =
        'preferredPickupDate must be a valid YYYY-MM-DD calendar date.';
    } else {
      preferredPickupDate = dateStr;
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
      status,
      preferredPickupDate,
      search,
    },
  };
}

export function validateAcceptAssignmentPayload(rawBody) {
  const body =
    rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody) ? rawBody : {};

  const restrictedFields = findForbiddenFields(body, FORBIDDEN_PARTNER_ACCEPT_FIELDS);
  if (restrictedFields.length > 0) {
    return {
      ok: false,
      statusCode: 403,
      error:
        'Collection partners cannot override partner identity, status, acceptance timestamp, weights, or verification fields.',
      details: { restrictedFields },
    };
  }

  return { ok: true, data: {} };
}

export function validateRejectAssignmentPayload(rawBody) {
  const body =
    rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody) ? rawBody : {};

  const restrictedFields = findForbiddenFields(body, FORBIDDEN_PARTNER_ACCEPT_FIELDS);
  if (restrictedFields.length > 0) {
    return {
      ok: false,
      statusCode: 403,
      error: 'Collection partners cannot override protected pickup fields when rejecting an assignment.',
      details: { restrictedFields },
    };
  }

  if (!isValidTextLength(body.reason, 5, 500)) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Validation failed.',
      details: {
        reason: 'A rejection reason between 5 and 500 characters is required.',
      },
    };
  }

  return {
    ok: true,
    data: {
      reason: body.reason.trim(),
    },
  };
}

export function validatePartnerAvailabilityPayload(rawBody) {
  const body =
    rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody) ? rawBody : {};

  const status =
    typeof body.availabilityStatus === 'string'
      ? body.availabilityStatus.trim().toUpperCase()
      : '';

  if (!ALLOWED_AVAILABILITY_STATUSES.includes(status)) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Validation failed.',
      details: {
        availabilityStatus: `availabilityStatus must be one of: ${ALLOWED_AVAILABILITY_STATUSES.join(', ')}.`,
      },
    };
  }

  return {
    ok: true,
    data: { availabilityStatus: status },
  };
}

export function validatePartnerLocationPayload(rawBody) {
  const body =
    rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody) ? rawBody : {};

  const validationErrors = {};
  const data = {};

  const hasCoords =
    Object.prototype.hasOwnProperty.call(body, 'latitude') ||
    Object.prototype.hasOwnProperty.call(body, 'longitude');

  if (hasCoords) {
    const coordCheck = validateCoordinatePair(body.latitude, body.longitude, {
      required: false,
      fieldPrefix: 'Partner',
    });
    if (coordCheck.errors.length > 0) {
      validationErrors.location = coordCheck.errors.join(' ');
    } else {
      data.latitude = coordCheck.latitude;
      data.longitude = coordCheck.longitude;
    }
  }

  if (Object.prototype.hasOwnProperty.call(body, 'serviceArea')) {
    if (
      body.serviceArea !== null &&
      (typeof body.serviceArea !== 'string' || body.serviceArea.trim().length > 120)
    ) {
      validationErrors.serviceArea = 'serviceArea must be null or a string of at most 120 characters.';
    } else {
      data.serviceArea =
        body.serviceArea === null || body.serviceArea.trim() === ''
          ? null
          : body.serviceArea.trim();
    }
  }

  if (Object.prototype.hasOwnProperty.call(body, 'serviceRadiusKm')) {
    const radius = Number(body.serviceRadiusKm);
    if (!Number.isFinite(radius) || radius <= 0 || radius > 500) {
      validationErrors.serviceRadiusKm = 'serviceRadiusKm must be a number between 1 and 500 km.';
    } else {
      data.serviceRadiusKm = Number(radius.toFixed(2));
    }
  }

  if (Object.prototype.hasOwnProperty.call(body, 'maxActiveJobs')) {
    const maxJobs = parsePositiveInt(body.maxActiveJobs, null, { min: 1, max: 50 });
    if (maxJobs === null) {
      validationErrors.maxActiveJobs = 'maxActiveJobs must be an integer between 1 and 50.';
    } else {
      data.maxActiveJobs = maxJobs;
    }
  }

  if (Object.keys(data).length === 0 && Object.keys(validationErrors).length === 0) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Provide at least one location or service profile field to update.',
    };
  }

  if (Object.keys(validationErrors).length > 0) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Validation failed.',
      details: validationErrors,
    };
  }

  return { ok: true, data };
}

export function validateRecordCollectionPayload(rawBody) {
  const body =
    rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody) ? rawBody : {};

  const restrictedFields = findForbiddenFields(body, FORBIDDEN_PARTNER_COLLECT_FIELDS);
  if (restrictedFields.length > 0) {
    return {
      ok: false,
      statusCode: 403,
      error:
        'Collection partners cannot supply forged partner IDs, self-verify collection records, set verification/pickup status, override collection timestamps, or create EPR credits.',
      details: { restrictedFields },
    };
  }

  const validationErrors = {};

  const parsedWeightKg = parseValidWeightKg(body.actualWeightKg);
  if (parsedWeightKg === null) {
    validationErrors.actualWeightKg =
      'Actual collected weight (actualWeightKg) must be a positive number up to 10000 kg (max 3 decimal places).';
  }

  let normalizedNotes = null;
  if (body.notes !== undefined && body.notes !== null) {
    if (typeof body.notes !== 'string' || body.notes.trim().length > 1000) {
      validationErrors.notes =
        'Collection notes must be a string of at most 1000 characters.';
    } else {
      normalizedNotes = body.notes.trim() === '' ? null : body.notes.trim();
    }
  }

  let collectedDeviceItems = null;
  if (body.collectedDeviceItems !== undefined && body.collectedDeviceItems !== null) {
    const deviceCheck = validateAndNormalizeDeviceItems(body.collectedDeviceItems);
    if (!deviceCheck.ok) {
      validationErrors.collectedDeviceItems = deviceCheck.error;
    } else {
      collectedDeviceItems = deviceCheck.deviceItems;
    }
  }

  const proofCheck = validateProofPhoto(body.proofPhoto);
  if (proofCheck.errors.length > 0) {
    validationErrors.proofPhoto = proofCheck.errors.join(' ');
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
      actualWeightKg: parsedWeightKg,
      notes: normalizedNotes,
      collectedDeviceItems,
      proofPhotoMeta: proofCheck.meta,
      proofPhotoData: proofCheck.data,
    },
  };
}

export function validateSubmitDeliveryPayload(rawBody) {
  const body =
    rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody) ? rawBody : {};

  const restrictedFields = findForbiddenFields(body, FORBIDDEN_PARTNER_DELIVER_FIELDS);
  if (restrictedFields.length > 0) {
    return {
      ok: false,
      statusCode: 403,
      error:
        'Collection partners cannot forge recycler verification, received weights, delivery status, or EPR credits.',
      details: { restrictedFields },
    };
  }

  const validationErrors = {};

  const deliveredWeightKg = parseValidWeightKg(body.deliveredWeightKg);
  if (deliveredWeightKg === null) {
    validationErrors.deliveredWeightKg =
      'Delivered weight (deliveredWeightKg) must be a positive number up to 10000 kg (max 3 decimal places).';
  }

  if (!isValidTextLength(body.acknowledgementRef, 3, 120)) {
    validationErrors.acknowledgementRef =
      'A delivery acknowledgement or handover reference between 3 and 120 characters is required.';
  }

  let deliveryNotes = null;
  if (body.deliveryNotes !== undefined && body.deliveryNotes !== null) {
    if (typeof body.deliveryNotes !== 'string' || body.deliveryNotes.trim().length > 1000) {
      validationErrors.deliveryNotes =
        'Delivery notes must be a string of at most 1000 characters.';
    } else {
      deliveryNotes = body.deliveryNotes.trim() === '' ? null : body.deliveryNotes.trim();
    }
  }

  const proofCheck = validateProofPhoto(body.proofPhoto);
  if (proofCheck.errors.length > 0) {
    validationErrors.proofPhoto = proofCheck.errors.join(' ');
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
      deliveredWeightKg,
      acknowledgementRef: body.acknowledgementRef.trim(),
      deliveryNotes,
      proofPhotoMeta: proofCheck.meta,
      proofPhotoData: proofCheck.data,
    },
  };
}

export function validatePartnerCollectionsQuery(rawQuery) {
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
    if (!ALLOWED_VERIFICATION_STATUSES.includes(normalized)) {
      validationErrors.verificationStatus = `verificationStatus must be one of: ${ALLOWED_VERIFICATION_STATUSES.join(', ')}.`;
    } else {
      verificationStatus = normalized;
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
      verificationStatus,
    },
  };
}
