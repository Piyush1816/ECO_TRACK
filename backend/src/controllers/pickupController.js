import {
  createPickupRequest,
  getCitizenPickupRequests,
  getCitizenPickupRequestById,
  getCitizenPickupTimeline,
  updateCitizenPickupRequest,
  cancelCitizenPickupRequest,
} from '../services/pickupService.js';
import { isValidUuid } from '../utils/validators.js';
import {
  validateCreatePickupPayload,
  validateListPickupsQuery,
  validateUpdatePickupPayload,
  validateCancelPickupPayload,
} from '../utils/pickupValidators.js';

/**
 * POST /api/v1/pickups
 * Creates a new pickup request for the authenticated CITIZEN user and runs automatic dispatch.
 */
export async function createPickup(req, res, next) {
  try {
    const validation = validateCreatePickupPayload(req.body);
    if (!validation.ok) {
      return res.status(validation.statusCode).json({
        error: validation.error,
        details: validation.details,
      });
    }

    const result = await createPickupRequest({
      citizenId: req.user.id,
      ...validation.data,
    });

    const pickup = result?.pickup || result;
    const dispatch = result?.dispatch || null;

    return res.status(201).json({
      message: dispatch?.assigned
        ? `Pickup request created and automatically assigned to ${dispatch.partner?.fullName || 'a collection partner'}.`
        : 'Pickup request created and queued for collection partner dispatch.',
      pickup,
      dispatch,
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * GET /api/v1/pickups/my
 * Lists paginated pickup requests belonging to the authenticated CITIZEN user.
 */
export async function getMyPickups(req, res, next) {
  try {
    const validation = validateListPickupsQuery(req.query);
    if (!validation.ok) {
      return res.status(validation.statusCode).json({
        error: validation.error,
        details: validation.details,
      });
    }

    const result = await getCitizenPickupRequests({
      citizenId: req.user.id,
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

/**
 * GET /api/v1/pickups/:id
 * Returns complete details of a single pickup request owned by the authenticated citizen.
 */
export async function getPickupById(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(400).json({
        error: 'Invalid pickup request ID format. Expected a valid UUID.',
      });
    }

    const pickup = await getCitizenPickupRequestById({
      citizenId: req.user.id,
      pickupId: id.trim(),
    });

    return res.status(200).json({ pickup });
  } catch (error) {
    return next(error);
  }
}

/**
 * GET /api/v1/pickups/:id/timeline
 * Returns chronological logistics tracking timeline for a citizen's own pickup request.
 */
export async function getPickupTimeline(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(400).json({
        error: 'Invalid pickup request ID format. Expected a valid UUID.',
      });
    }

    const data = await getCitizenPickupTimeline({
      citizenId: req.user.id,
      pickupId: id.trim(),
    });

    return res.status(200).json(data);
  } catch (error) {
    return next(error);
  }
}

/**
 * PATCH /api/v1/pickups/:id
 * Updates editable fields on an eligible (PENDING) pickup request owned by the citizen.
 */
export async function updatePickup(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(400).json({
        error: 'Invalid pickup request ID format. Expected a valid UUID.',
      });
    }

    const validation = validateUpdatePickupPayload(req.body);
    if (!validation.ok) {
      return res.status(validation.statusCode).json({
        error: validation.error,
        details: validation.details,
      });
    }

    const pickup = await updateCitizenPickupRequest({
      citizenId: req.user.id,
      pickupId: id.trim(),
      updates: validation.data,
    });

    return res.status(200).json({
      message: 'Pickup request updated successfully.',
      pickup,
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * PATCH /api/v1/pickups/:id/cancel
 * Cancels an eligible pickup request owned by the authenticated citizen without deleting it.
 */
export async function cancelPickup(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(400).json({
        error: 'Invalid pickup request ID format. Expected a valid UUID.',
      });
    }

    const validation = validateCancelPickupPayload(req.body);
    if (!validation.ok) {
      return res.status(validation.statusCode).json({
        error: validation.error,
        details: validation.details,
      });
    }

    const pickup = await cancelCitizenPickupRequest({
      citizenId: req.user.id,
      pickupId: id.trim(),
      reason: validation.data.reason,
    });

    return res.status(200).json({
      message: 'Pickup request cancelled successfully.',
      pickup,
    });
  } catch (error) {
    return next(error);
  }
}
