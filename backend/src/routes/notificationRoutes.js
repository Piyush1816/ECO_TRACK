import { Router } from 'express';
import {
  getNotifications,
  readAllNotifications,
  readNotification,
} from '../controllers/notificationController.js';
import { authenticateToken } from '../middleware/authMiddleware.js';

const router = Router();

router.use(authenticateToken);

// GET /api/v1/notifications
router.get('/', getNotifications);

// PATCH /api/v1/notifications/read-all
router.patch('/read-all', readAllNotifications);

// PATCH /api/v1/notifications/:id/read
router.patch('/:id/read', readNotification);

export default router;
