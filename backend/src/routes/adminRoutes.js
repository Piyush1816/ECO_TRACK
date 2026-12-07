import { Router } from 'express';
import {
  getPickups,
  assignPickup,
  getPickupHistory,
  retryPickupDispatch,
  processDispatchTimeouts,
  getLogisticsOverview,
  getLogisticsPartners,
  patchLogisticsAutomation,
  patchDefaultLocations,
  resolvePickupLogisticsException,
  scanActiveLogisticsJourneys,
  getCollections,
  getCollection,
  reviewCollection,
  getRecyclingBatches,
  getRecyclingBatch,
  reviewBatch,
  getBatchRecoveryEligibilityHandler,
  authorizeBatchReprocessingHandler,
  getAdminRecoveryAuthorizations,
  getAdminRecoveryAuthorization,
  getUsers,
  updateUserRole,
  updateUserStatus,
  getDashboardStats,
} from '../controllers/adminController.js';
import { authenticateToken, authorizeRoles } from '../middleware/authMiddleware.js';
import { ROLES } from '../utils/constants.js';

const router = Router();

// Stage 7 & 9: Admin Verification, Dispatch Monitoring, Assignment, Role Management & Stats APIs
// Every endpoint requires a valid Bearer JWT and PostgreSQL-verified ADMIN role.
const requireAdmin = [authenticateToken, authorizeRoles(ROLES.ADMIN)];

// Stage 9 & Live Logistics: overview, partner availability/workload, automation control & journey scan
router.get('/logistics/overview', ...requireAdmin, getLogisticsOverview);
router.get('/logistics/partners', ...requireAdmin, getLogisticsPartners);
router.patch('/logistics/automation', ...requireAdmin, patchLogisticsAutomation);
router.patch('/settings/default-locations', ...requireAdmin, patchDefaultLocations);
router.post('/logistics/scan-journeys', ...requireAdmin, scanActiveLogisticsJourneys);
router.post('/dispatch/process-timeouts', ...requireAdmin, processDispatchTimeouts);

// Pickup management, partner assignment, history, exception resolution & retry auto-dispatch
router.get('/pickups', ...requireAdmin, getPickups);
router.get('/pickups/:id/history', ...requireAdmin, getPickupHistory);
router.patch('/pickups/:id/assign', ...requireAdmin, assignPickup);
router.post('/pickups/:id/retry-dispatch', ...requireAdmin, retryPickupDispatch);
router.post('/pickups/:id/resolve-exception', ...requireAdmin, resolvePickupLogisticsException);

// Collection record review & verification
router.get('/collections', ...requireAdmin, getCollections);
router.get('/collections/:id', ...requireAdmin, getCollection);
router.patch('/collections/:id/review', ...requireAdmin, reviewCollection);

// Recycling batch review, verification & Admin-authorized batch recovery
router.get('/recycling/batches', ...requireAdmin, getRecyclingBatches);
router.get('/recycling/batches/:id', ...requireAdmin, getRecyclingBatch);
router.patch('/recycling/batches/:id/review', ...requireAdmin, reviewBatch);
router.get(
  '/recycling/batches/:id/recovery-eligibility',
  ...requireAdmin,
  getBatchRecoveryEligibilityHandler
);
router.post(
  '/recycling/batches/:id/authorize-reprocessing',
  ...requireAdmin,
  authorizeBatchReprocessingHandler
);
router.get(
  '/recycling/recovery-authorizations',
  ...requireAdmin,
  getAdminRecoveryAuthorizations
);
router.get(
  '/recycling/recovery-authorizations/:id',
  ...requireAdmin,
  getAdminRecoveryAuthorization
);

// User role & account status management
router.get('/users', ...requireAdmin, getUsers);
router.patch('/users/:id/role', ...requireAdmin, updateUserRole);
router.patch('/users/:id/status', ...requireAdmin, updateUserStatus);

// Aggregated PostgreSQL dashboard statistics
router.get('/dashboard/stats', ...requireAdmin, getDashboardStats);

export default router;
