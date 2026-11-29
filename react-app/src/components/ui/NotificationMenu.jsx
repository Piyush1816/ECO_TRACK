import { useState, useEffect, useCallback, useRef } from 'react';
import { Bell, CheckCheck, RefreshCw } from 'lucide-react';
import {
  listNotifications,
  markNotificationRead,
  markAllNotificationsRead,
} from '../../services/notificationService';

function formatRelativeTime(iso) {
  if (!iso) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(iso).toLocaleDateString();
}

/**
 * Database-backed in-app notification popover mounted in WorkspaceShell.
 * Polls /api/v1/notifications every 30 seconds while authenticated.
 */
export default function NotificationMenu() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const containerRef = useRef(null);

  const load = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    try {
      const data = await listNotifications({ limit: 20 });
      setItems(data.notifications || []);
      setUnreadCount(Number(data.unreadCount || 0));
    } catch {
      // Fail quietly in header bell so workspace remains responsive
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    load({ silent: true });
    const interval = setInterval(() => {
      load({ silent: true });
    }, 30000);
    return () => clearInterval(interval);
  }, [load]);

  useEffect(() => {
    if (!open) return undefined;
    const handleOutside = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  const handleToggle = () => {
    const next = !open;
    setOpen(next);
    if (next) {
      load();
    }
  };

  const handleMarkRead = async (id) => {
    try {
      await markNotificationRead(id);
      setItems((prev) =>
        prev.map((item) => (item.id === id ? { ...item, isRead: true } : item))
      );
      setUnreadCount((prev) => Math.max(0, prev - 1));
    } catch {
      // ignore
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await markAllNotificationsRead();
      setItems((prev) => prev.map((item) => ({ ...item, isRead: true })));
      setUnreadCount(0);
    } catch {
      // ignore
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={handleToggle}
        aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ''}`}
        className="relative p-2 rounded-lg border border-[#E2EAE9] dark:border-[#30464C] bg-white dark:bg-[#1B3037] text-[#123F46] dark:text-[#EAF3F3] hover:bg-[#F1F8F7] dark:hover:bg-[#223B43] transition-colors cursor-pointer"
      >
        <Bell className="w-4 h-4" />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#087F8C] dark:bg-[#19A7A0] text-white dark:text-[#0B171B] text-[10px] font-bold flex items-center justify-center">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-xl border border-[#E2EAE9] dark:border-[#30464C] bg-white dark:bg-[#1B3037] shadow-xl z-50 overflow-hidden">
          <div className="px-4 py-3 border-b border-[#E2EAE9] dark:border-[#30464C] flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                In-App Notifications
              </h3>
              <p className="text-[11px] text-[#25343A]/65 dark:text-[#A9BEC0]">
                {unreadCount} unread
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => load()}
                aria-label="Refresh notifications"
                className="p-1.5 rounded-lg text-[#25343A]/70 dark:text-[#A9BEC0] hover:bg-[#F1F8F7] dark:hover:bg-[#16262C] cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              </button>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={handleMarkAllRead}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium text-[#087F8C] dark:text-[#54D6BE] hover:bg-[#F1F8F7] dark:hover:bg-[#16262C] cursor-pointer"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  <span>Mark all read</span>
                </button>
              )}
            </div>
          </div>

          <div className="max-h-96 overflow-y-auto divide-y divide-[#E2EAE9] dark:divide-[#30464C]">
            {items.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#25343A]/70 dark:text-[#A9BEC0]">
                No notifications yet. Logistics updates appear here as pickups progress.
              </div>
            ) : (
              items.map((item) => (
                <div
                  key={item.id}
                  className={`px-4 py-3 text-xs transition-colors ${
                    item.isRead
                      ? 'bg-transparent'
                      : 'bg-[#F1F8F7]/80 dark:bg-[#16262C]/80'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                      {item.title}
                    </p>
                    <span className="text-[10px] text-[#25343A]/60 dark:text-[#A9BEC0] shrink-0">
                      {formatRelativeTime(item.createdAt)}
                    </span>
                  </div>
                  <p className="mt-1 text-[#25343A]/85 dark:text-[#A9BEC0] leading-relaxed">
                    {item.message}
                  </p>
                  {!item.isRead && (
                    <button
                      type="button"
                      onClick={() => handleMarkRead(item.id)}
                      className="mt-1.5 text-[11px] font-medium text-[#087F8C] dark:text-[#54D6BE] hover:underline cursor-pointer"
                    >
                      Mark as read
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
