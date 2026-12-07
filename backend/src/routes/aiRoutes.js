import { Router } from 'express';
import {
  authenticateToken,
  authorizeRoles,
} from '../middleware/authMiddleware.js';
import { aiAskRateLimiter } from '../middleware/rateLimitMiddleware.js';
import { ROLES } from '../utils/constants.js';
import {
  getAiStatus,
  listAiAgents,
  askAiOrchestrator,
  validatePickupRequest,
  recommendPickupDispatch,
  verifyCollectionRecordWithAi,
  analyzeRecyclingBatchWithAi,
  analyzeEprComplianceWithAi,
  generatePlatformIntelligenceWithAi,
  getPlatformIntelligenceAnalytics,
  analyzeLogisticsJourney,
  citizenIntakeChat,
  confirmCitizenIntake,
  listAiHistory,
} from '../controllers/aiController.js';

const router = Router();

const requireAuthenticatedRole = [
  authenticateToken,
  authorizeRoles(
    ROLES.CITIZEN,
    ROLES.COLLECTION_PARTNER,
    ROLES.RECYCLER,
    ROLES.ADMIN
  ),
];

// GET /api/v1/ai/status — Returns AI orchestrator & database persistence status
router.get('/status', ...requireAuthenticatedRole, getAiStatus);

// GET /api/v1/ai/agents — Returns registered operational and planned EcoTrack AI agents
router.get('/agents', ...requireAuthenticatedRole, listAiAgents);

// POST /api/v1/ai/ask — Routes a natural-language question through the AI Orchestrator
router.post('/ask', ...requireAuthenticatedRole, aiAskRateLimiter, askAiOrchestrator);

// POST /api/v1/ai/validate-pickup — Runs the Phase 2 Validation Agent (CITIZEN own requests/drafts, ADMIN all)
router.post(
  '/validate-pickup',
  authenticateToken,
  authorizeRoles(ROLES.CITIZEN, ROLES.ADMIN),
  aiAskRateLimiter,
  validatePickupRequest
);

// POST /api/v1/ai/recommend-dispatch — Runs the Phase 2 Intelligent Dispatch Agent (ADMIN only)
router.post(
  '/recommend-dispatch',
  authenticateToken,
  authorizeRoles(ROLES.ADMIN),
  aiAskRateLimiter,
  recommendPickupDispatch
);

// POST /api/v1/ai/verify-collection — Runs the Phase 3 Verification Agent (COLLECTION_PARTNER own, RECYCLER own facility, ADMIN all)
router.post(
  '/verify-collection',
  authenticateToken,
  authorizeRoles(ROLES.COLLECTION_PARTNER, ROLES.RECYCLER, ROLES.ADMIN),
  aiAskRateLimiter,
  verifyCollectionRecordWithAi
);

// POST /api/v1/ai/analyze-recycling — Runs the Phase 4 Recycling Agent (RECYCLER own batches/drafts, ADMIN all)
router.post(
  '/analyze-recycling',
  authenticateToken,
  authorizeRoles(ROLES.RECYCLER, ROLES.ADMIN),
  aiAskRateLimiter,
  analyzeRecyclingBatchWithAi
);

// POST /api/v1/ai/analyze-epr — Runs the Phase 5 EPR Compliance Agent (RECYCLER own batches, ADMIN all)
router.post(
  '/analyze-epr',
  authenticateToken,
  authorizeRoles(ROLES.RECYCLER, ROLES.ADMIN),
  aiAskRateLimiter,
  analyzeEprComplianceWithAi
);

// POST /api/v1/ai/generate-intelligence — Runs the Phase 6 Intelligence Agent with LLM synthesis (ADMIN only)
router.post(
  '/generate-intelligence',
  authenticateToken,
  authorizeRoles(ROLES.ADMIN),
  aiAskRateLimiter,
  generatePlatformIntelligenceWithAi
);

// GET /api/v1/ai/intelligence/analytics — Returns deterministic PostgreSQL operational analytics & predictive intelligence (ADMIN only)
router.get(
  '/intelligence/analytics',
  authenticateToken,
  authorizeRoles(ROLES.ADMIN),
  getPlatformIntelligenceAnalytics
);

// POST /api/v1/ai/analyze-logistics — Runs the Live Logistics Agent (role-scoped journey or fleet analysis)
router.post(
  '/analyze-logistics',
  ...requireAuthenticatedRole,
  aiAskRateLimiter,
  analyzeLogisticsJourney
);

// POST /api/v1/ai/intake/chat — Conversational Citizen Pickup Intake turn (CITIZEN only)
router.post(
  '/intake/chat',
  authenticateToken,
  authorizeRoles(ROLES.CITIZEN),
  aiAskRateLimiter,
  citizenIntakeChat
);

// POST /api/v1/ai/intake/confirm — Explicit confirmation to create pickup & run Stage 9 auto-dispatch (CITIZEN only)
router.post(
  '/intake/confirm',
  authenticateToken,
  authorizeRoles(ROLES.CITIZEN),
  aiAskRateLimiter,
  confirmCitizenIntake
);

// GET /api/v1/ai/history — Returns the authenticated user's own AI conversation history
router.get('/history', ...requireAuthenticatedRole, listAiHistory);

export default router;
