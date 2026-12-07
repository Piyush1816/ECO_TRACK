import { Router } from 'express';
import {
  getPartnerProfile,
  patchPartnerProfile,
  patchPartnerAvailability,
  patchPartnerLocation,
  patchPartnerLocationSharing,
  postPartnerLocationPing,
  listAssignedPickups,
  getAssignedPickup,
  acceptAssignedPickup,
  rejectAssignedPickup,
  startPickupTravel,
  markArrivedAtPickup,
  startCollectionAtPickup,
  submitCollection,
  startRecyclerDelivery,
  markArrivedAtRecycler,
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
router.patch('/profile', ...requireCollectionPartner, patchPartnerProfile);
router.patch('/availability', ...requireCollectionPartner, patchPartnerAvailability);
router.patch('/location', ...requireCollectionPartner, patchPartnerLocation);
router.patch('/location-sharing', ...requireCollectionPartner, patchPartnerLocationSharing);
router.post('/location/ping', ...requireCollectionPartner, postPartnerLocationPing);

// End-to-end assigned pickup & recycler delivery workflow (same partner handles both)
router.get('/pickups', ...requireCollectionPartner, listAssignedPickups);
router.get('/pickups/:id', ...requireCollectionPartner, getAssignedPickup);
router.patch('/pickups/:id/accept', ...requireCollectionPartner, acceptAssignedPickup);
router.patch('/pickups/:id/reject', ...requireCollectionPartner, rejectAssignedPickup);
router.patch('/pickups/:id/start-pickup', ...requireCollectionPartner, startPickupTravel);
router.patch('/pickups/:id/arrive-pickup', ...requireCollectionPartner, markArrivedAtPickup);
router.patch('/pickups/:id/start-collection', ...requireCollectionPartner, startCollectionAtPickup);
router.post('/pickups/:id/collect', ...requireCollectionPartner, submitCollection);
router.patch('/pickups/:id/start-delivery', ...requireCollectionPartner, startRecyclerDelivery);
router.patch('/pickups/:id/arrive-recycler', ...requireCollectionPartner, markArrivedAtRecycler);
router.post('/pickups/:id/deliver', ...requireCollectionPartner, confirmRecyclerDelivery);

// Partner collection records (read-only after submission; partner cannot edit or self-verify)
router.get('/collections', ...requireCollectionPartner, listPartnerCollections);
router.get('/collections/:id', ...requireCollectionPartner, getPartnerCollection);
router.patch('/collections/:id', ...requireCollectionPartner, rejectCollectionModification);
router.put('/collections/:id', ...requireCollectionPartner, rejectCollectionModification);

export default router;
