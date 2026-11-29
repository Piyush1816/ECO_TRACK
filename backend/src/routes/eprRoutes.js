import { Router } from 'express';
import {
  issueEprCredits,
  listEprLedger,
  getEprLedgerEntry,
  adjustEprLedgerEntry,
  rejectLedgerMutation,
} from '../controllers/eprController.js';
import { authenticateToken, authorizeRoles } from '../middleware/authMiddleware.js';
import { ROLES } from '../utils/constants.js';

const router = Router();

// Stage 6: EPR Ledger APIs (/api/v1/epr/ledger/*)
// Strictly restricted to authenticated ADMIN users.
const requireAdmin = [authenticateToken, authorizeRoles(ROLES.ADMIN)];

router.post('/ledger', ...requireAdmin, issueEprCredits);
router.get('/ledger', ...requireAdmin, listEprLedger);
router.get('/ledger/:id', ...requireAdmin, getEprLedgerEntry);
router.post('/ledger/:id/adjustment', ...requireAdmin, adjustEprLedgerEntry);

// Append-only ledger immutability guards (backed by PostgreSQL trigger in migration 004)
router.patch('/ledger/:id', ...requireAdmin, rejectLedgerMutation);
router.put('/ledger/:id', ...requireAdmin, rejectLedgerMutation);
router.delete('/ledger/:id', ...requireAdmin, rejectLedgerMutation);

export default router;
