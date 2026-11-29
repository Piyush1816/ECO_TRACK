import {
  getPartnerLogisticsProfile,
  updatePartnerAvailability,
  updatePartnerLocation,
  getAssignedPartnerPickups,
  getAssignedPartnerPickupById,
  acceptPartnerAssignment,
  rejectPartnerAssignment,
  startPartnerPickup,
  recordPartnerCollection,
  startPartnerDelivery,
  submitPartnerDelivery,
  getPartnerCollectionRecords,
  getPartnerCollectionRecordById,
} from '../services/partnerService.js';
import { isValidUuid } from '../utils/validators.js';
import {
  validatePartnerAvailabilityPayload,
  validatePartnerLocationPayload,
  validatePartnerPickupsQuery,
  validateAcceptAssignmentPayload,
  validateRejectAssignmentPayload,
  validateRecordCollectionPayload,
  validateSubmitDeliveryPayload,
  validatePartnerCollectionsQuery,
} from '../utils/partnerValidators.js';

export async function getPartnerProfile(req, res, next) {
  try {
    const profile = await getPartnerLogisticsProfile({ partnerId: req.user.id });
    return res.status(200).json({ profile });
  } catch (error) {
    return next(error);
  }
}

export async function patchPartnerAvailability(req, res, next) {
  try {
    const validation = validatePartnerAvailabilityPayload(req.body);
    if (!validation.ok) {
      return res.status(validation.statusCode).json({
        error: validation.error,
        details: validation.details,
      });
    }

    const profile = await updatePartnerAvailability({
      partnerId: req.user.id,
      availabilityStatus: validation.data.availabilityStatus,
    });

    return res.status(200).json({
      message: `Availability updated to ${profile.availabilityStatus}.`,
      profile,
    });
  } catch (error) {
    return next(error);
  }
}

export async function patchPartnerLocation(req, res, next) {
  try {
    const validation = validatePartnerLocationPayload(req.body);
    if (!validation.ok) {
      return res.status(validation.statusCode).json({
        error: validation.error,
        details: validation.details,
      });
    }

    const profile = await updatePartnerLocation({
      partnerId: req.user.id,
      ...validation.data,
    });

    return res.status(200).json({
      message: 'Partner location and service preferences updated successfully.',
      profile,
    });
  } catch (error) {
    return next(error);
  }
}

export async function listAssignedPickups(req, res, next) {
  try {
    const validation = validatePartnerPickupsQuery(req.query);
    if (!validation.ok) {
      return res.status(validation.statusCode).json({
        error: validation.error,
        details: validation.details,
      });
    }

    const result = await getAssignedPartnerPickups({
      partnerId: req.user.id,
      ...validation.data,
    });

    return res.status(200).json({
      pickups: result.items,
      pagination: result.pagination,
    });
  } catch (error) {
    return next(error);
  }
}

export async function getAssignedPickup(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(400).json({
        error: 'Invalid pickup request ID format. Expected a valid UUID.',
      });
    }

    const pickup = await getAssignedPartnerPickupById({
      partnerId: req.user.id,
      pickupId: id.trim(),
    });

    return res.status(200).json({ pickup });
  } catch (error) {
    return next(error);
  }
}

export async function acceptAssignedPickup(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(400).json({
        error: 'Invalid pickup request ID format. Expected a valid UUID.',
      });
    }

    const validation = validateAcceptAssignmentPayload(req.body);
    if (!validation.ok) {
      return res.status(validation.statusCode).json({
        error: validation.error,
        details: validation.details,
      });
    }

    const pickup = await acceptPartnerAssignment({
      partnerId: req.user.id,
      pickupId: id.trim(),
    });

    return res.status(200).json({
      message: 'Pickup assignment accepted successfully.',
      pickup,
    });
  } catch (error) {
    return next(error);
  }
}

export async function rejectAssignedPickup(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(400).json({
        error: 'Invalid pickup request ID format. Expected a valid UUID.',
      });
    }

    const validation = validateRejectAssignmentPayload(req.body);
    if (!validation.ok) {
      return res.status(validation.statusCode).json({
        error: validation.error,
        details: validation.details,
      });
    }

    const result = await rejectPartnerAssignment({
      partnerId: req.user.id,
      pickupId: id.trim(),
      reason: validation.data.reason,
    });

    return res.status(200).json({
      message: result.reassigned
        ? 'Assignment rejected. Pickup has been reassigned to the next eligible partner.'
        : 'Assignment rejected. Pickup has been queued for administrator dispatch.',
      result,
    });
  } catch (error) {
    return next(error);
  }
}

export async function startPickupTravel(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(400).json({
        error: 'Invalid pickup request ID format. Expected a valid UUID.',
      });
    }

    const pickup = await startPartnerPickup({
      partnerId: req.user.id,
      pickupId: id.trim(),
    });

    return res.status(200).json({
      message: 'Pickup marked as in progress.',
      pickup,
    });
  } catch (error) {
    return next(error);
  }
}

export async function submitCollection(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(400).json({
        error: 'Invalid pickup request ID format. Expected a valid UUID.',
      });
    }

    const validation = validateRecordCollectionPayload(req.body);
    if (!validation.ok) {
      return res.status(validation.statusCode).json({
        error: validation.error,
        details: validation.details,
      });
    }

    const result = await recordPartnerCollection({
      partnerId: req.user.id,
      pickupId: id.trim(),
      ...validation.data,
    });

    return res.status(201).json({
      message:
        'Collection recorded successfully. Proceed to deliver the collected e-waste to the designated recycling centre.',
      collectionRecord: result.collectionRecord,
      pickup: result.pickup,
    });
  } catch (error) {
    return next(error);
  }
}

export async function startRecyclerDelivery(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(400).json({
        error: 'Invalid pickup request ID format. Expected a valid UUID.',
      });
    }

    const pickup = await startPartnerDelivery({
      partnerId: req.user.id,
      pickupId: id.trim(),
    });

    return res.status(200).json({
      message: 'Delivery to recycling centre marked as in progress.',
      pickup,
    });
  } catch (error) {
    return next(error);
  }
}

export async function confirmRecyclerDelivery(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(400).json({
        error: 'Invalid pickup request ID format. Expected a valid UUID.',
      });
    }

    const validation = validateSubmitDeliveryPayload(req.body);
    if (!validation.ok) {
      return res.status(validation.statusCode).json({
        error: validation.error,
        details: validation.details,
      });
    }

    const pickup = await submitPartnerDelivery({
      partnerId: req.user.id,
      pickupId: id.trim(),
      ...validation.data,
    });

    return res.status(201).json({
      message: 'Delivery confirmed and submitted for recycler receipt verification.',
      pickup,
    });
  } catch (error) {
    return next(error);
  }
}

export async function listPartnerCollections(req, res, next) {
  try {
    const validation = validatePartnerCollectionsQuery(req.query);
    if (!validation.ok) {
      return res.status(validation.statusCode).json({
        error: validation.error,
        details: validation.details,
      });
    }

    const result = await getPartnerCollectionRecords({
      partnerId: req.user.id,
      ...validation.data,
    });

    return res.status(200).json({
      collections: result.items,
      pagination: result.pagination,
    });
  } catch (error) {
    return next(error);
  }
}

export async function getPartnerCollection(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(400).json({
        error: 'Invalid collection record ID format. Expected a valid UUID.',
      });
    }

    const collectionRecord = await getPartnerCollectionRecordById({
      partnerId: req.user.id,
      collectionId: id.trim(),
    });

    return res.status(200).json({ collectionRecord });
  } catch (error) {
    return next(error);
  }
}

export function rejectCollectionModification(req, res) {
  const { id } = req.params;
  if (!isValidUuid(id)) {
    return res.status(400).json({
      error: 'Invalid collection record ID format. Expected a valid UUID.',
    });
  }

  return res.status(403).json({
    error:
      'Collection records cannot be modified or self-verified by collection partners after submission.',
  });
}
