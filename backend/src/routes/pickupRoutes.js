import { Router } from 'express';
import {
  createPickup,
  getMyPickups,
  getPickupById,
  getPickupTimeline,
  updatePickup,
  cancelPickup,
} from '../controllers/pickupController.js';
import { authenticateToken, authorizeRoles } from '../middleware/authMiddleware.js';
import { ROLES } from '../utils/constants.js';

const router = Router();

// Stage 4 & 9: Citizen Pickup Request & Tracking APIs
// All routes require valid JWT authentication + PostgreSQL-verified CITIZEN role.
// Note: '/my' must remain registered before '/:id' so Express does not treat 'my' as an ID.
router.post('/', authenticateToken, authorizeRoles(ROLES.CITIZEN), createPickup);
router.get('/my', authenticateToken, authorizeRoles(ROLES.CITIZEN), getMyPickups);
router.get('/:id/timeline', authenticateToken, authorizeRoles(ROLES.CITIZEN), getPickupTimeline);
router.get('/:id', authenticateToken, authorizeRoles(ROLES.CITIZEN), getPickupById);
router.patch('/:id', authenticateToken, authorizeRoles(ROLES.CITIZEN), updatePickup);
router.patch('/:id/cancel', authenticateToken, authorizeRoles(ROLES.CITIZEN), cancelPickup);

export default router;
