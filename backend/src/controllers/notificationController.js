import {
  listUserNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '../services/notificationService.js';

export async function getNotifications(req, res, next) {
  try {
    const unreadOnly = String(req.query.unreadOnly || '').toLowerCase() === 'true';
    const data = await listUserNotifications({
      userId: req.user.id,
      unreadOnly,
      limit: req.query.limit,
    });
    return res.status(200).json(data);
  } catch (error) {
    return next(error);
  }
}

export async function readNotification(req, res, next) {
  try {
    const notification = await markNotificationRead({
      notificationId: req.params.id,
      userId: req.user.id,
    });
    return res.status(200).json({ notification });
  } catch (error) {
    return next(error);
  }
}

export async function readAllNotifications(req, res, next) {
  try {
    const result = await markAllNotificationsRead({ userId: req.user.id });
    return res.status(200).json(result);
  } catch (error) {
    return next(error);
  }
}
