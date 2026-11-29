import { query } from '../config/db.js';
import { ROLES } from '../utils/constants.js';
import { isValidUuid } from '../utils/validators.js';

function createHttpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

/**
 * Persists a single in-app notification using either a transaction client or default pool.
 * Safely no-ops if the notifications table has not been provisioned in a minimal mock DB.
 */
export async function createNotification(
  executor,
  {
    userId,
    type,
    title,
    message,
    relatedPickupId = null,
    relatedDeliveryId = null,
  }
) {
  if (!userId || !type || !title || !message) {
    return null;
  }

  const run = executor?.query ? executor.query.bind(executor) : query;
  const result = await run(
    `INSERT INTO notifications (
       user_id,
       type,
       title,
       message,
       related_pickup_id,
       related_delivery_id
     )
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id, user_id, type, title, message, related_pickup_id, related_delivery_id, is_read, read_at, created_at`,
    [
      userId,
      String(type).slice(0, 48),
      String(title).trim().slice(0, 160),
      String(message).trim().slice(0, 1000),
      relatedPickupId,
      relatedDeliveryId,
    ]
  );

  return result.rows[0] || null;
}

/**
 * Notifies all active administrators (e.g. when no partner is available or
 * a delivery is rejected / requires manual intervention).
 */
export async function notifyActiveAdmins(
  executor,
  { type, title, message, relatedPickupId = null, relatedDeliveryId = null }
) {
  const run = executor?.query ? executor.query.bind(executor) : query;
  const adminsResult = await run(
    `SELECT id
     FROM users
     WHERE role = $1
       AND is_active = TRUE`,
    [ROLES.ADMIN]
  );

  const created = [];
  for (const admin of adminsResult.rows || []) {
    const item = await createNotification(executor, {
      userId: admin.id,
      type,
      title,
      message,
      relatedPickupId,
      relatedDeliveryId,
    });
    if (item) created.push(item);
  }
  return created;
}

function formatNotificationRow(row) {
  return {
    id: row.id,
    userId: row.user_id,
    type: row.type,
    title: row.title,
    message: row.message,
    relatedPickupId: row.related_pickup_id || null,
    relatedDeliveryId: row.related_delivery_id || null,
    isRead: Boolean(row.is_read),
    readAt: row.read_at || null,
    createdAt: row.created_at,
  };
}

/**
 * Lists database-backed in-app notifications strictly for the authenticated user.
 */
export async function listUserNotifications({ userId, unreadOnly = false, limit = 30 }) {
  const safeLimit = Math.min(100, Math.max(1, Number.parseInt(String(limit || 30), 10) || 30));
  const params = [userId];
  let whereClause = 'WHERE user_id = $1';

  if (unreadOnly) {
    whereClause += ' AND is_read = FALSE';
  }

  params.push(safeLimit);

  const [listResult, unreadResult] = await Promise.all([
    query(
      `SELECT id, user_id, type, title, message, related_pickup_id, related_delivery_id, is_read, read_at, created_at
       FROM notifications
       ${whereClause}
       ORDER BY created_at DESC
       LIMIT $2`,
      params
    ),
    query(
      `SELECT COUNT(*)::int AS unread_count
       FROM notifications
       WHERE user_id = $1 AND is_read = FALSE`,
      [userId]
    ),
  ]);

  return {
    notifications: listResult.rows.map(formatNotificationRow),
    unreadCount: unreadResult.rows[0]?.unread_count || 0,
  };
}

/**
 * Marks a single notification as read, enforcing ownership by req.user.id.
 */
export async function markNotificationRead({ notificationId, userId }) {
  if (!isValidUuid(notificationId)) {
    throw createHttpError(400, 'Invalid notification ID format.');
  }

  const result = await query(
    `UPDATE notifications
     SET is_read = TRUE,
         read_at = COALESCE(read_at, NOW())
     WHERE id = $1
       AND user_id = $2
     RETURNING id, user_id, type, title, message, related_pickup_id, related_delivery_id, is_read, read_at, created_at`,
    [notificationId, userId]
  );

  if (result.rows.length === 0) {
    throw createHttpError(404, 'Notification not found.');
  }

  return formatNotificationRow(result.rows[0]);
}

/**
 * Marks all unread notifications for the authenticated user as read.
 */
export async function markAllNotificationsRead({ userId }) {
  const result = await query(
    `UPDATE notifications
     SET is_read = TRUE,
         read_at = NOW()
     WHERE user_id = $1
       AND is_read = FALSE`,
    [userId]
  );

  return { updatedCount: result.rowCount || 0 };
}
