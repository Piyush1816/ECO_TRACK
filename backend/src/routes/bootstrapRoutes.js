import { Router } from 'express';
import {
  getBootstrapAdminStatus,
  bootstrapAdmin,
} from '../controllers/bootstrapController.js';
import { bootstrapRateLimiter } from '../middleware/rateLimitMiddleware.js';

const router = Router();

// Secret-gated one-time initial administrator setup routes (permanently disabled once an ADMIN exists)
router.get('/status', getBootstrapAdminStatus);
router.post('/', bootstrapRateLimiter, bootstrapAdmin);

export default router;
