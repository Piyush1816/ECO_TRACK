import { Router } from 'express';
import {
  getPickups,
  assignPickup,
  getPickupHistory,
  retryPickupDispatch,
  processDispatchTimeouts,
  getLogisticsOverview,
  getLogisticsPartners,
  getCollections,
  getCollection,
  reviewCollection,
  getRecyclingBatches,
  getRecyclingBatch,
  reviewBatch,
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

// Stage 9: Logistics overview, partner availability/workload & timeout processor
router.get('/logistics/overview', ...requireAdmin, getLogisticsOverview);
router.get('/logistics/partners', ...requireAdmin, getLogisticsPartners);
router.post('/dispatch/process-timeouts', ...requireAdmin, processDispatchTimeouts);

// Pickup management, partner assignment, history & retry auto-dispatch
router.get('/pickups', ...requireAdmin, getPickups);
router.get('/pickups/:id/history', ...requireAdmin, getPickupHistory);
router.patch('/pickups/:id/assign', ...requireAdmin, assignPickup);
router.post('/pickups/:id/retry-dispatch', ...requireAdmin, retryPickupDispatch);

// Collection record review & verification
router.get('/collections', ...requireAdmin, getCollections);
router.get('/collections/:id', ...requireAdmin, getCollection);
router.patch('/collections/:id/review', ...requireAdmin, reviewCollection);

// Recycling batch review & verification
router.get('/recycling/batches', ...requireAdmin, getRecyclingBatches);
router.get('/recycling/batches/:id', ...requireAdmin, getRecyclingBatch);
router.patch('/recycling/batches/:id/review', ...requireAdmin, reviewBatch);

// User role & account status management
router.get('/users', ...requireAdmin, getUsers);
router.patch('/users/:id/role', ...requireAdmin, updateUserRole);
router.patch('/users/:id/status', ...requireAdmin, updateUserStatus);

// Aggregated PostgreSQL dashboard statistics
router.get('/dashboard/stats', ...requireAdmin, getDashboardStats);

export default router;
