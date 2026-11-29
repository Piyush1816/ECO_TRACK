import {
  listAdminPickups,
  assignPickupToPartner,
  listAdminCollections,
  getAdminCollectionById,
  reviewCollectionRecord,
  listAdminRecyclingBatches,
  getAdminRecyclingBatchById,
  reviewRecyclingBatch,
  listAdminUsers,
  changeUserRole,
  changeUserStatus,
  getAdminDashboardStats,
} from '../services/adminService.js';
import {
  getAdminLogisticsOverview,
  listAdminPartnersStatus,
  getAdminPickupLogisticsHistory,
  retryAdminPickupDispatch,
  triggerProcessExpiredDispatches,
  syncManualAssignmentLogistics,
} from '../services/adminLogisticsService.js';
import { isValidUuid } from '../utils/validators.js';
import {
  validateAdminPickupsQuery,
  validateAssignPickupPayload,
  validateAdminCollectionsQuery,
  validateAdminReviewPayload,
  validateAdminBatchesQuery,
  validateAdminUsersQuery,
  validateChangeUserRolePayload,
  validateChangeUserStatusPayload,
} from '../utils/adminValidators.js';

export async function getPickups(req, res, next) {
  try {
    const validation = validateAdminPickupsQuery(req.query);
    if (!validation.ok) {
      return res.status(validation.statusCode).json({
        error: validation.error,
        details: validation.details,
      });
    }

    const result = await listAdminPickups(validation.data);
    return res.status(200).json({
      pickups: result.items,
      pagination: result.pagination,
    });
  } catch (error) {
    return next(error);
  }
}

export async function assignPickup(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(400).json({
        error: 'Invalid pickup request ID format. Expected a valid UUID.',
      });
    }

    const validation = validateAssignPickupPayload(req.body);
    if (!validation.ok) {
      return res.status(validation.statusCode).json({
        error: validation.error,
        details: validation.details,
      });
    }

    const result = await assignPickupToPartner({
      adminId: req.user.id,
      pickupId: id.trim().toLowerCase(),
      ...validation.data,
    });

    await syncManualAssignmentLogistics({
      adminId: req.user.id,
      pickupId: id.trim().toLowerCase(),
      partnerId: validation.data.partnerId,
      reason: validation.data.reason,
      reassigned: result.reassigned,
    }).catch(() => {});

    return res.status(200).json({
      message: result.reassigned
        ? 'Pickup request reassigned to collection partner successfully.'
        : 'Pickup request assigned to collection partner successfully.',
      pickup: result.pickup,
    });
  } catch (error) {
    return next(error);
  }
}

export async function getCollections(req, res, next) {
  try {
    const validation = validateAdminCollectionsQuery(req.query);
    if (!validation.ok) {
      return res.status(validation.statusCode).json({
        error: validation.error,
        details: validation.details,
      });
    }

    const result = await listAdminCollections(validation.data);
    return res.status(200).json({
      collections: result.items,
      pagination: result.pagination,
    });
  } catch (error) {
    return next(error);
  }
}

export async function getCollection(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(400).json({
        error: 'Invalid collection record ID format. Expected a valid UUID.',
      });
    }

    const collectionRecord = await getAdminCollectionById({
      collectionId: id.trim().toLowerCase(),
    });

    return res.status(200).json({ collectionRecord });
  } catch (error) {
    return next(error);
  }
}

export async function reviewCollection(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(400).json({
        error: 'Invalid collection record ID format. Expected a valid UUID.',
      });
    }

    const validation = validateAdminReviewPayload(req.body, {
      requireReasonOnVerify: true,
    });
    if (!validation.ok) {
      return res.status(validation.statusCode).json({
        error: validation.error,
        details: validation.details,
      });
    }

    const collectionRecord = await reviewCollectionRecord({
      adminId: req.user.id,
      collectionId: id.trim().toLowerCase(),
      ...validation.data,
    });

    return res.status(200).json({
      message: `Collection record marked as ${collectionRecord.verificationStatus}.`,
      collectionRecord,
    });
  } catch (error) {
    return next(error);
  }
}

export async function getRecyclingBatches(req, res, next) {
  try {
    const validation = validateAdminBatchesQuery(req.query);
    if (!validation.ok) {
      return res.status(validation.statusCode).json({
        error: validation.error,
        details: validation.details,
      });
    }

    const result = await listAdminRecyclingBatches(validation.data);
    return res.status(200).json({
      batches: result.items,
      pagination: result.pagination,
    });
  } catch (error) {
    return next(error);
  }
}

export async function getRecyclingBatch(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(400).json({
        error: 'Invalid recycling batch ID format. Expected a valid UUID.',
      });
    }

    const batch = await getAdminRecyclingBatchById({ batchId: id.trim().toLowerCase() });
    return res.status(200).json({ batch });
  } catch (error) {
    return next(error);
  }
}

export async function reviewBatch(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(400).json({
        error: 'Invalid recycling batch ID format. Expected a valid UUID.',
      });
    }

    const validation = validateAdminReviewPayload(req.body, {
      requireReasonOnVerify: false,
    });
    if (!validation.ok) {
      return res.status(validation.statusCode).json({
        error: validation.error,
        details: validation.details,
      });
    }

    const batch = await reviewRecyclingBatch({
      adminId: req.user.id,
      batchId: id.trim().toLowerCase(),
      ...validation.data,
    });

    return res.status(200).json({
      message: `Recycling batch marked as ${batch.status}.`,
      batch,
    });
  } catch (error) {
    return next(error);
  }
}

export async function getUsers(req, res, next) {
  try {
    const validation = validateAdminUsersQuery(req.query);
    if (!validation.ok) {
      return res.status(validation.statusCode).json({
        error: validation.error,
        details: validation.details,
      });
    }

    const result = await listAdminUsers(validation.data);
    return res.status(200).json({
      users: result.items,
      pagination: result.pagination,
    });
  } catch (error) {
    return next(error);
  }
}

export async function updateUserRole(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(400).json({
        error: 'Invalid user ID format. Expected a valid UUID.',
      });
    }

    const validation = validateChangeUserRolePayload(req.body);
    if (!validation.ok) {
      return res.status(validation.statusCode).json({
        error: validation.error,
        details: validation.details,
      });
    }

    const result = await changeUserRole({
      adminId: req.user.id,
      targetUserId: id.trim().toLowerCase(),
      newRole: validation.data.role,
      reason: validation.data.reason,
    });

    return res.status(200).json({
      message: `User role updated from ${result.auditLog.previousRole} to ${result.auditLog.newRole}.`,
      user: result.user,
      auditLog: result.auditLog,
    });
  } catch (error) {
    return next(error);
  }
}

export async function updateUserStatus(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(400).json({
        error: 'Invalid user ID format. Expected a valid UUID.',
      });
    }

    const validation = validateChangeUserStatusPayload(req.body);
    if (!validation.ok) {
      return res.status(validation.statusCode).json({
        error: validation.error,
        details: validation.details,
      });
    }

    const result = await changeUserStatus({
      adminId: req.user.id,
      targetUserId: id.trim().toLowerCase(),
      isActive: validation.data.isActive,
      reason: validation.data.reason,
    });

    return res.status(200).json({
      message: `User account ${result.user.isActive ? 'activated' : 'deactivated'} successfully.`,
      user: result.user,
      auditLog: result.auditLog,
    });
  } catch (error) {
    return next(error);
  }
}

export async function getDashboardStats(_req, res, next) {
  try {
    const stats = await getAdminDashboardStats();
    return res.status(200).json({ stats });
  } catch (error) {
    return next(error);
  }
}

export async function getLogisticsOverview(_req, res, next) {
  try {
    const overview = await getAdminLogisticsOverview();
    return res.status(200).json({ overview });
  } catch (error) {
    return next(error);
  }
}

export async function getLogisticsPartners(_req, res, next) {
  try {
    const partners = await listAdminPartnersStatus();
    return res.status(200).json({ partners });
  } catch (error) {
    return next(error);
  }
}

export async function getPickupHistory(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(400).json({
        error: 'Invalid pickup request ID format. Expected a valid UUID.',
      });
    }

    const history = await getAdminPickupLogisticsHistory({
      pickupId: id.trim().toLowerCase(),
    });
    return res.status(200).json(history);
  } catch (error) {
    return next(error);
  }
}

export async function retryPickupDispatch(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(400).json({
        error: 'Invalid pickup request ID format. Expected a valid UUID.',
      });
    }

    const result = await retryAdminPickupDispatch({
      adminId: req.user.id,
      pickupId: id.trim().toLowerCase(),
    });

    return res.status(200).json({
      message: result.assigned
        ? `Pickup automatically assigned to ${result.partner?.fullName || 'eligible partner'}.`
        : 'No eligible available partner found at this time. Pickup remains queued for manual assignment.',
      dispatch: result,
    });
  } catch (error) {
    return next(error);
  }
}

export async function processDispatchTimeouts(req, res, next) {
  try {
    const result = await triggerProcessExpiredDispatches({ adminId: req.user.id });
    return res.status(200).json({
      message:
        result.processedCount > 0
          ? `Processed ${result.processedCount} expired partner assignment(s).`
          : 'No expired partner assignments found.',
      ...result,
    });
  } catch (error) {
    return next(error);
  }
}
