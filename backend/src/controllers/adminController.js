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
  updateAdminLogisticsAutomation,
  updateAdminDefaultLocations,
  resolveAdminLogisticsException,
  runAutonomousJourneyMonitorScan,
} from '../services/adminLogisticsService.js';
import {
  getBatchRecoveryEligibility,
  authorizeBatchReprocessing,
  listRecoveryAuthorizations,
  getRecoveryAuthorizationById,
} from '../services/batchRecoveryService.js';
import { isValidUuid } from '../utils/validators.js';
import {
  validateAuthorizeRecoveryPayload,
  validateListRecoveryAuthorizationsQuery,
} from '../utils/batchRecoveryValidators.js';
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

export async function getBatchRecoveryEligibilityHandler(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(400).json({
        error: 'Invalid recycling batch ID format. Expected a valid UUID.',
      });
    }

    const eligibility = await getBatchRecoveryEligibility({
      batchId: id.trim().toLowerCase(),
    });
    return res.status(200).json({ eligibility });
  } catch (error) {
    return next(error);
  }
}

export async function authorizeBatchReprocessingHandler(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(400).json({
        error: 'Invalid recycling batch ID format. Expected a valid UUID.',
      });
    }

    const validation = validateAuthorizeRecoveryPayload(req.body);
    if (!validation.ok) {
      return res.status(validation.statusCode).json({
        error: validation.error,
        details: validation.details,
      });
    }

    const authorization = await authorizeBatchReprocessing({
      adminId: req.user.id,
      batchId: id.trim().toLowerCase(),
      reason: validation.data.reason,
    });

    return res.status(201).json({
      message: `Reprocessing recovery authorized for rejected batch ${authorization.originalBatch.batchCode}. The original rejected batch remains permanently preserved.`,
      authorization,
    });
  } catch (error) {
    return next(error);
  }
}

export async function getAdminRecoveryAuthorizations(req, res, next) {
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
      ...validation.data,
    });
    return res.status(200).json({
      authorizations: result.items,
      pagination: result.pagination,
    });
  } catch (error) {
    return next(error);
  }
}

export async function getAdminRecoveryAuthorization(req, res, next) {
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

export async function patchLogisticsAutomation(req, res, next) {
  try {
    const body =
      req.body && typeof req.body === 'object' && !Array.isArray(req.body)
        ? req.body
        : {};

    const hasUpdatableField = [
      'automationPaused',
      'staleLocationThresholdMinutes',
      'defaultServiceRadiusKm',
      'maxActiveJobsPerPartner',
      'acceptanceTimeoutMinutes',
      'journeyStartDelayMinutes',
      'pickupTransitDelayMinutes',
      'deliveryTransitDelayMinutes',
      'defaultCitizenPickupLocation',
      'defaultPartnerServiceArea',
      'defaultRecyclerCity',
    ].some((key) => body[key] !== undefined);

    if (!hasUpdatableField) {
      return res.status(400).json({
        error: 'Validation failed.',
        details: {
          automationPaused:
            'Provide automationPaused (boolean), at least one dispatch/SLA threshold parameter, or default location settings to update.',
        },
      });
    }

    if (
      body.automationPaused !== undefined &&
      typeof body.automationPaused !== 'boolean'
    ) {
      return res.status(400).json({
        error: 'Validation failed.',
        details: {
          automationPaused: 'automationPaused must be a boolean (true or false).',
        },
      });
    }

    const settings = await updateAdminLogisticsAutomation({
      adminId: req.user.id,
      automationPaused:
        typeof body.automationPaused === 'boolean' ? body.automationPaused : null,
      staleLocationThresholdMinutes: body.staleLocationThresholdMinutes ?? null,
      defaultServiceRadiusKm: body.defaultServiceRadiusKm ?? null,
      maxActiveJobsPerPartner: body.maxActiveJobsPerPartner ?? null,
      acceptanceTimeoutMinutes: body.acceptanceTimeoutMinutes ?? null,
      journeyStartDelayMinutes: body.journeyStartDelayMinutes ?? null,
      pickupTransitDelayMinutes: body.pickupTransitDelayMinutes ?? null,
      deliveryTransitDelayMinutes: body.deliveryTransitDelayMinutes ?? null,
      defaultCitizenPickupLocation: body.defaultCitizenPickupLocation ?? null,
      defaultPartnerServiceArea: body.defaultPartnerServiceArea ?? null,
      defaultRecyclerCity: body.defaultRecyclerCity ?? null,
    });

    return res.status(200).json({
      message: settings.automationPaused
        ? 'Automatic dispatch & journey automation settings updated (Automation PAUSED — new requests wait for manual administrator assignment).'
        : 'Automatic dispatch & journey automation governance settings updated (Automation ACTIVE).',
      dispatchSettings: settings,
    });
  } catch (error) {
    return next(error);
  }
}

export async function patchDefaultLocations(req, res, next) {
  try {
    const body =
      req.body && typeof req.body === 'object' && !Array.isArray(req.body)
        ? req.body
        : {};

    const citizenRaw =
      body.defaultCitizenPickupLocation !== undefined
        ? body.defaultCitizenPickupLocation
        : body.citizenPickupLocation;
    const partnerRaw =
      body.defaultPartnerServiceArea !== undefined
        ? body.defaultPartnerServiceArea
        : body.partnerServiceArea;
    const recyclerRaw =
      body.defaultRecyclerCity !== undefined
        ? body.defaultRecyclerCity
        : body.recyclerCity;

    const errors = {};
    const updates = {};

    if (citizenRaw !== undefined) {
      if (typeof citizenRaw !== 'string' || citizenRaw.trim().length < 2 || citizenRaw.trim().length > 255) {
        errors.defaultCitizenPickupLocation =
          'Default citizen pickup suggestion must be between 2 and 255 characters.';
      } else {
        updates.defaultCitizenPickupLocation = citizenRaw.trim();
      }
    }

    if (partnerRaw !== undefined) {
      if (typeof partnerRaw !== 'string' || partnerRaw.trim().length < 2 || partnerRaw.trim().length > 255) {
        errors.defaultPartnerServiceArea =
          'Default partner service area suggestion must be between 2 and 255 characters.';
      } else {
        updates.defaultPartnerServiceArea = partnerRaw.trim();
      }
    }

    if (recyclerRaw !== undefined) {
      if (typeof recyclerRaw !== 'string' || recyclerRaw.trim().length < 2 || recyclerRaw.trim().length > 160) {
        errors.defaultRecyclerCity =
          'Default recycler city suggestion must be between 2 and 160 characters.';
      } else {
        updates.defaultRecyclerCity = recyclerRaw.trim();
      }
    }

    if (Object.keys(errors).length > 0) {
      return res.status(400).json({ error: 'Validation failed.', details: errors });
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({
        error: 'Validation failed.',
        details: {
          defaultLocations:
            'Provide at least one default location setting (defaultCitizenPickupLocation, defaultPartnerServiceArea, or defaultRecyclerCity).',
        },
      });
    }

    const defaultLocations = await updateAdminDefaultLocations({
      adminId: req.user.id,
      ...updates,
    });

    return res.status(200).json({
      message:
        'Default demonstration locations updated. Existing saved user profiles and historical pickup requests were not modified.',
      defaultLocations,
    });
  } catch (error) {
    return next(error);
  }
}

export async function resolvePickupLogisticsException(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(400).json({
        error: 'Invalid pickup request ID format. Expected a valid UUID.',
      });
    }

    const body =
      req.body && typeof req.body === 'object' && !Array.isArray(req.body)
        ? req.body
        : {};
    const resolutionNotes =
      typeof body.resolutionNotes === 'string'
        ? body.resolutionNotes
        : typeof body.notes === 'string'
          ? body.notes
          : '';

    const result = await resolveAdminLogisticsException({
      adminId: req.user.id,
      pickupId: id.trim().toLowerCase(),
      resolutionNotes,
    });

    return res.status(200).json({
      message: `Logistics exception resolved for ${result.requestCode}.`,
      resolution: result,
    });
  } catch (error) {
    return next(error);
  }
}

export async function scanActiveLogisticsJourneys(req, res, next) {
  try {
    const result = await runAutonomousJourneyMonitorScan({
      adminId: req.user.id,
    });

    return res.status(200).json({
      message: `Autonomous journey scan completed across ${result.scannedCount} active journey(s): ${result.delayedCount} delayed, ${result.interventionRequiredCount} requiring intervention, ${result.notificationsCreated} new notification(s) dispatched.`,
      scanResult: result,
    });
  } catch (error) {
    return next(error);
  }
}

