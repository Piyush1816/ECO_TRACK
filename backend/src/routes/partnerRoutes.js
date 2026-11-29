import { Router } from 'express';
import {
  getPartnerProfile,
  patchPartnerAvailability,
  patchPartnerLocation,
  listAssignedPickups,
  getAssignedPickup,
  acceptAssignedPickup,
  rejectAssignedPickup,
  startPickupTravel,
  submitCollection,
  startRecyclerDelivery,
  confirmRecyclerDelivery,
  listPartnerCollections,
  getPartnerCollection,
  rejectCollectionModification,
} from '../controllers/partnerController.js';
import { authenticateToken, authorizeRoles } from '../middleware/authMiddleware.js';
import { ROLES } from '../utils/constants.js';

const router = Router();

// Stage 5 & 9: Collection Partner APIs
// Every endpoint requires a valid Bearer JWT and PostgreSQL-verified COLLECTION_PARTNER role.
const requireCollectionPartner = [
  authenticateToken,
  authorizeRoles(ROLES.COLLECTION_PARTNER),
];

// Partner availability, location & service preferences
router.get('/profile', ...requireCollectionPartner, getPartnerProfile);
router.patch('/availability', ...requireCollectionPartner, patchPartnerAvailability);
router.patch('/location', ...requireCollectionPartner, patchPartnerLocation);

// End-to-end assigned pickup & recycler delivery workflow (same partner handles both)
router.get('/pickups', ...requireCollectionPartner, listAssignedPickups);
router.get('/pickups/:id', ...requireCollectionPartner, getAssignedPickup);
router.patch('/pickups/:id/accept', ...requireCollectionPartner, acceptAssignedPickup);
router.patch('/pickups/:id/reject', ...requireCollectionPartner, rejectAssignedPickup);
router.patch('/pickups/:id/start-pickup', ...requireCollectionPartner, startPickupTravel);
router.post('/pickups/:id/collect', ...requireCollectionPartner, submitCollection);
router.patch('/pickups/:id/start-delivery', ...requireCollectionPartner, startRecyclerDelivery);
router.post('/pickups/:id/deliver', ...requireCollectionPartner, confirmRecyclerDelivery);

// Partner collection records (read-only after submission; partner cannot edit or self-verify)
router.get('/collections', ...requireCollectionPartner, listPartnerCollections);
router.get('/collections/:id', ...requireCollectionPartner, getPartnerCollection);
router.patch('/collections/:id', ...requireCollectionPartner, rejectCollectionModification);
router.put('/collections/:id', ...requireCollectionPartner, rejectCollectionModification);

export default router;
