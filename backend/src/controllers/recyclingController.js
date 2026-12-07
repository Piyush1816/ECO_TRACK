import {
  createRecyclingBatch,
  listRecyclingBatches,
  getRecyclingBatchById,
  updateRecyclingBatch,
  listEligibleVerifiedCollections,
  listIncomingDeliveries,
  getIncomingDeliveryById,
  verifyIncomingDelivery,
  getRecyclerFacilityProfile,
  updateRecyclerFacilityProfile,
} from '../services/recyclingService.js';
import {
  listRecoveryAuthorizations,
  getRecoveryAuthorizationById,
  createReplacementBatchFromAuthorization,
} from '../services/batchRecoveryService.js';
import { DELIVERY_STATUSES } from '../utils/constants.js';
import {
  isValidUuid,
  isValidTextLength,
  isValidFullName,
  parseValidWeightKg,
  findForbiddenFields,
} from '../utils/validators.js';
import { validateCoordinatePair } from '../utils/geo.js';
import {
  validateCreateRecyclingBatchPayload,
  validateListRecyclingBatchesQuery,
  validateUpdateRecyclingBatchPayload,
} from '../utils/recyclingValidators.js';
import {
  validateListRecoveryAuthorizationsQuery,
  validateCreateReplacementBatchPayload,
} from '../utils/batchRecoveryValidators.js';

export async function createBatch(req, res, next) {
  try {
    const validation = validateCreateRecyclingBatchPayload(req.body);
    if (!validation.ok) {
      return res.status(validation.statusCode).json({
        error: validation.error,
        details: validation.details,
      });
    }

    const batch = await createRecyclingBatch({
      recyclerId: req.user.id,
      ...validation.data,
    });

    return res.status(201).json({
      message: 'Recycling batch created successfully.',
      batch,
    });
  } catch (error) {
    return next(error);
  }
}

export async function getBatches(req, res, next) {
  try {
    const validation = validateListRecyclingBatchesQuery(req.query);
    if (!validation.ok) {
      return res.status(validation.statusCode).json({
        error: validation.error,
        details: validation.details,
      });
    }

    const result = await listRecyclingBatches({
      requester: req.user,
      ...validation.data,
    });

    return res.status(200).json({
      batches: result.items,
      pagination: result.pagination,
    });
  } catch (error) {
    return next(error);
  }
}

export async function getBatch(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(400).json({
        error: 'Invalid recycling batch ID format. Expected a valid UUID.',
      });
    }

    const batch = await getRecyclingBatchById({
      requester: req.user,
      batchId: id.trim(),
    });

    return res.status(200).json({ batch });
  } catch (error) {
    return next(error);
  }
}

export async function updateBatch(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(400).json({
        error: 'Invalid recycling batch ID format. Expected a valid UUID.',
      });
    }

    const validation = validateUpdateRecyclingBatchPayload(req.body);
    if (!validation.ok) {
      return res.status(validation.statusCode).json({
        error: validation.error,
        details: validation.details,
      });
    }

    const batch = await updateRecyclingBatch({
      recyclerId: req.user.id,
      batchId: id.trim(),
      updates: validation.data,
    });

    return res.status(200).json({
      message: 'Recycling batch updated successfully.',
      batch,
    });
  } catch (error) {
    return next(error);
  }
}

export async function getEligibleCollections(req, res, next) {
  try {
    const result = await listEligibleVerifiedCollections({
      requester: req.user,
      page: req.query?.page,
      limit: req.query?.limit,
    });

    return res.status(200).json({
      collections: result.items,
      pagination: result.pagination,
    });
  } catch (error) {
    return next(error);
  }
}

export async function getDeliveries(req, res, next) {
  try {
    const rawStatus = req.query?.status ? String(req.query.status).trim().toUpperCase() : null;
    const allowed = Object.values(DELIVERY_STATUSES);
    if (rawStatus && !allowed.includes(rawStatus)) {
      return res.status(400).json({
        error: `status must be one of: ${allowed.join(', ')}.`,
      });
    }

    const result = await listIncomingDeliveries({
      requester: req.user,
      status: rawStatus,
      page: req.query?.page,
      limit: req.query?.limit,
    });

    return res.status(200).json({
      deliveries: result.items,
      pagination: result.pagination,
    });
  } catch (error) {
    return next(error);
  }
}

export async function getDeliveryById(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(400).json({
        error: 'Invalid delivery record ID format. Expected a valid UUID.',
      });
    }

    const delivery = await getIncomingDeliveryById({
      requester: req.user,
      deliveryId: id.trim(),
    });

    return res.status(200).json({ delivery });
  } catch (error) {
    return next(error);
  }
}

export async function verifyDelivery(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(400).json({
        error: 'Invalid delivery record ID format. Expected a valid UUID.',
      });
    }

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const decision =
      typeof body.decision === 'string' ? body.decision.trim().toUpperCase() : '';

    if (decision !== DELIVERY_STATUSES.VERIFIED && decision !== DELIVERY_STATUSES.REJECTED) {
      return res.status(400).json({
        error: 'Validation failed.',
        details: { decision: 'decision must be either VERIFIED or REJECTED.' },
      });
    }

    const errors = {};
    let receivedWeightKg = null;
    if (decision === DELIVERY_STATUSES.VERIFIED) {
      receivedWeightKg = parseValidWeightKg(body.receivedWeightKg);
      if (receivedWeightKg === null) {
        errors.receivedWeightKg =
          'Independently measured receivedWeightKg must be a positive number up to 10000 kg (max 3 decimal places).';
      }
    }

    let rejectionReason = null;
    if (decision === DELIVERY_STATUSES.REJECTED) {
      if (!isValidTextLength(body.rejectionReason, 5, 500)) {
        errors.rejectionReason =
          'A rejection reason between 5 and 500 characters is required when rejecting a delivery.';
      } else {
        rejectionReason = body.rejectionReason.trim();
      }
    }

    let receiptNotes = null;
    if (body.receiptNotes !== undefined && body.receiptNotes !== null) {
      if (typeof body.receiptNotes !== 'string' || body.receiptNotes.trim().length > 1000) {
        errors.receiptNotes = 'receiptNotes must be a string of at most 1000 characters.';
      } else {
        receiptNotes = body.receiptNotes.trim() || null;
      }
    }

    if (Object.keys(errors).length > 0) {
      return res.status(400).json({
        error: 'Validation failed.',
        details: errors,
      });
    }

    const delivery = await verifyIncomingDelivery({
      recyclerId: req.user.id,
      deliveryId: id.trim(),
      decision,
      receivedWeightKg,
      receiptNotes,
      rejectionReason,
    });

    return res.status(200).json({
      message:
        decision === DELIVERY_STATUSES.VERIFIED
          ? 'Delivery receipt verified successfully. Material is now eligible for recycling batches once collection verification is complete.'
          : 'Delivery rejected and flagged for partner and administrator follow-up.',
      delivery,
    });
  } catch (error) {
    return next(error);
  }
}

export async function getFacilityProfile(req, res, next) {
  try {
    const profile = await getRecyclerFacilityProfile({ recyclerId: req.user.id });
    return res.status(200).json({ profile });
  } catch (error) {
    return next(error);
  }
}

export const FORBIDDEN_RECYCLER_PROFILE_FIELDS = Object.freeze([
  'id',
  'userId',
  'user_id',
  'recyclerId',
  'recycler_id',
  'email',
  'role',
  'userRole',
  'user_role',
  'isActive',
  'is_active',
  'password',
  'passwordHash',
  'password_hash',
  'maxActiveJobs',
  'max_active_jobs',
  'availabilityStatus',
  'availability_status',
  'permissions',
]);

export function validateRecyclerFacilityProfilePayload(rawBody) {
  const body =
    rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody) ? rawBody : {};

  const restrictedFields = findForbiddenFields(body, FORBIDDEN_RECYCLER_PROFILE_FIELDS);
  if (restrictedFields.length > 0) {
    return {
      ok: false,
      statusCode: 403,
      error:
        'Protected account identity and authorization fields (email, role, active status, ID) cannot be modified from facility profile settings.',
      details: { restrictedFields },
    };
  }

  const errors = {};
  const updates = {};

  if (Object.prototype.hasOwnProperty.call(body, 'fullName')) {
    if (!isValidFullName(body.fullName)) {
      errors.fullName = 'Contact full name must be between 2 and 120 characters.';
    } else {
      updates.fullName = body.fullName.trim();
    }
  }

  if (Object.prototype.hasOwnProperty.call(body, 'phone')) {
    if (
      body.phone !== null &&
      (typeof body.phone !== 'string' || body.phone.trim().length > 32)
    ) {
      errors.phone = 'Contact phone must be a text string of at most 32 characters.';
    } else {
      updates.phone =
        body.phone === null || body.phone.trim() === '' ? null : body.phone.trim();
    }
  }

  if (Object.prototype.hasOwnProperty.call(body, 'facilityName')) {
    if (!isValidTextLength(body.facilityName, 2, 160)) {
      errors.facilityName = 'facilityName must be between 2 and 160 characters.';
    } else {
      updates.facilityName = body.facilityName.trim();
    }
  }

  if (Object.prototype.hasOwnProperty.call(body, 'facilityAddress')) {
    if (
      body.facilityAddress !== null &&
      (typeof body.facilityAddress !== 'string' || body.facilityAddress.trim().length > 500)
    ) {
      errors.facilityAddress = 'facilityAddress must be null or at most 500 characters.';
    } else {
      updates.facilityAddress =
        body.facilityAddress === null || body.facilityAddress.trim() === ''
          ? null
          : body.facilityAddress.trim();
    }
  }

  if (Object.prototype.hasOwnProperty.call(body, 'serviceArea')) {
    if (
      body.serviceArea !== null &&
      (typeof body.serviceArea !== 'string' || body.serviceArea.trim().length > 120)
    ) {
      errors.serviceArea = 'serviceArea must be null or at most 120 characters.';
    } else {
      updates.serviceArea =
        body.serviceArea === null || body.serviceArea.trim() === ''
          ? null
          : body.serviceArea.trim();
    }
  }

  if (
    Object.prototype.hasOwnProperty.call(body, 'latitude') ||
    Object.prototype.hasOwnProperty.call(body, 'longitude')
  ) {
    if (
      (body.latitude === null || body.latitude === '') &&
      (body.longitude === null || body.longitude === '')
    ) {
      updates.latitude = null;
      updates.longitude = null;
    } else {
      const coordCheck = validateCoordinatePair(body.latitude, body.longitude, {
        required: false,
        fieldPrefix: 'Facility',
      });
      if (coordCheck.errors.length > 0) {
        errors.location = coordCheck.errors.join(' ');
      } else {
        updates.latitude = coordCheck.latitude;
        updates.longitude = coordCheck.longitude;
      }
    }
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, statusCode: 400, error: 'Validation failed.', details: errors };
  }

  if (Object.keys(updates).length === 0) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Provide at least one editable facility or contact profile field to update.',
    };
  }

  return { ok: true, data: updates };
}

export async function patchFacilityProfile(req, res, next) {
  try {
    const validation = validateRecyclerFacilityProfilePayload(req.body);
    if (!validation.ok) {
      return res.status(validation.statusCode).json({
        error: validation.error,
        details: validation.details,
      });
    }

    const profile = await updateRecyclerFacilityProfile({
      recyclerId: req.user.id,
      ...validation.data,
    });

    return res.status(200).json({
      message: 'Recycling facility profile updated successfully.',
      profile,
    });
  } catch (error) {
    return next(error);
  }
}

export async function getRecyclerRecoveryAuthorizations(req, res, next) {
  try {
    const validation = validateListRecoveryAuthorizationsQuery(req.query);
    if (!validation.ok) {
      return res.status(validation.statusCode).json({
        error: validation.error,
        details: validation.details,
      });
    }

    const result = await listRecoveryAuthorizations({
      requester: req.user,
      page: validation.data.page,
      limit: validation.data.limit,
      status: validation.data.status,
      originalBatchId: validation.data.originalBatchId,
    });

    return res.status(200).json({
      authorizations: result.items,
      pagination: result.pagination,
    });
  } catch (error) {
    return next(error);
  }
}

export async function getRecyclerRecoveryAuthorization(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(400).json({
        error: 'Invalid recovery authorization ID format. Expected a valid UUID.',
      });
    }

    const authorization = await getRecoveryAuthorizationById({
      requester: req.user,
      authorizationId: id.trim().toLowerCase(),
    });

    return res.status(200).json({ authorization });
  } catch (error) {
    return next(error);
  }
}

export async function createReplacementBatch(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(400).json({
        error: 'Invalid recovery authorization ID format. Expected a valid UUID.',
      });
    }

    const validation = validateCreateReplacementBatchPayload(req.body);
    if (!validation.ok) {
      return res.status(validation.statusCode).json({
        error: validation.error,
        details: validation.details,
      });
    }

    const result = await createReplacementBatchFromAuthorization({
      recyclerId: req.user.id,
      authorizationId: id.trim().toLowerCase(),
      ...validation.data,
    });

    return res.status(201).json({
      message: `Replacement batch ${result.batch.batchCode} created in RECEIVED status. Complete processing and submit for independent Admin verification before EPR issuance.`,
      batch: result.batch,
      authorization: result.authorization,
    });
  } catch (error) {
    return next(error);
  }
}
