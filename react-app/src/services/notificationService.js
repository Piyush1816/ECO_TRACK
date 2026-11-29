import { apiGet, apiPatch } from '../lib/apiClient';

/**
 * Stage 9 Database-Backed In-App Notification APIs (/api/v1/notifications/*)
 */

export function listNotifications({ unreadOnly = false, limit = 30 } = {}, { signal } = {}) {
  return apiGet('/notifications', {
    query: { unreadOnly: unreadOnly ? 'true' : undefined, limit },
    signal,
  });
}

export function markNotificationRead(notificationId) {
  return apiPatch(`/notifications/${encodeURIComponent(notificationId)}/read`, {});
}

export function markAllNotificationsRead() {
  return apiPatch('/notifications/read-all', {});
}
