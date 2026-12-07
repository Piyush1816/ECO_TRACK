import { Router } from 'express';
import { register, login, getMe, updateMe, logout } from '../controllers/authController.js';
import { authenticateToken } from '../middleware/authMiddleware.js';
import { loginRateLimiter } from '../middleware/rateLimitMiddleware.js';

const router = Router();

// Public authentication routes
router.post('/register', register);
router.post('/login', loginRateLimiter, login);

// Protected authentication routes (require valid Bearer JWT + active PostgreSQL user)
router.get('/me', authenticateToken, getMe);
router.patch('/me', authenticateToken, updateMe);
router.post('/logout', authenticateToken, logout);

export default router;
