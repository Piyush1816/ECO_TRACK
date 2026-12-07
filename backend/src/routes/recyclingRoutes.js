import { Router } from 'express';
import {
  createBatch,
  getBatches,
  getBatch,
  updateBatch,
  getEligibleCollections,
  getDeliveries,
  getDeliveryById,
  verifyDelivery,
  getFacilityProfile,
  patchFacilityProfile,
  getRecyclerRecoveryAuthorizations,
  getRecyclerRecoveryAuthorization,
  createReplacementBatch,
} from '../controllers/recyclingController.js';
import { authenticateToken, authorizeRoles } from '../middleware/authMiddleware.js';
import { ROLES } from '../utils/constants.js';

const router = Router();

// Stage 9: Recycler facility location profile
router.get(
  '/profile/facility',
  authenticateToken,
  authorizeRoles(ROLES.RECYCLER),
  getFacilityProfile
);

router.patch(
  '/profile/facility',
  authenticateToken,
  authorizeRoles(ROLES.RECYCLER),
  patchFacilityProfile
);

// Stage 9: Incoming Delivery Verification Queue (/api/v1/recycling/deliveries/*)
router.get(
  '/deliveries',
  authenticateToken,
  authorizeRoles(ROLES.RECYCLER, ROLES.ADMIN),
  getDeliveries
);

router.get(
  '/deliveries/:id',
  authenticateToken,
  authorizeRoles(ROLES.RECYCLER, ROLES.ADMIN),
  getDeliveryById
);

router.patch(
  '/deliveries/:id/verify',
  authenticateToken,
  authorizeRoles(ROLES.RECYCLER),
  verifyDelivery
);

// Stage 6/8/9: Eligible VERIFIED unallocated collection records for batch creation
router.get(
  '/eligible-collections',
  authenticateToken,
  authorizeRoles(ROLES.RECYCLER, ROLES.ADMIN),
  getEligibleCollections
);

// Stage 6: Recycling Batch APIs (/api/v1/recycling/batches/*)
router.post(
  '/batches',
  authenticateToken,
  authorizeRoles(ROLES.RECYCLER),
  createBatch
);

router.get(
  '/batches',
  authenticateToken,
  authorizeRoles(ROLES.RECYCLER, ROLES.ADMIN),
  getBatches
);

router.get(
  '/batches/:id',
  authenticateToken,
  authorizeRoles(ROLES.RECYCLER, ROLES.ADMIN),
  getBatch
);

router.patch(
  '/batches/:id',
  authenticateToken,
  authorizeRoles(ROLES.RECYCLER),
  updateBatch
);

// Admin-Authorized Batch Recovery APIs (/api/v1/recycling/recovery-authorizations/*)
router.get(
  '/recovery-authorizations',
  authenticateToken,
  authorizeRoles(ROLES.RECYCLER),
  getRecyclerRecoveryAuthorizations
);

router.get(
  '/recovery-authorizations/:id',
  authenticateToken,
  authorizeRoles(ROLES.RECYCLER),
  getRecyclerRecoveryAuthorization
);

router.post(
  '/recovery-authorizations/:id/create-replacement',
  authenticateToken,
  authorizeRoles(ROLES.RECYCLER),
  createReplacementBatch
);

export default router;
