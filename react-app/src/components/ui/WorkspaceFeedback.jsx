import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Info,
  Loader2,
  X,
  XCircle,
  ChevronLeft,
  ChevronRight,
  Truck,
  Recycle,
} from 'lucide-react';
import Button from './Button';

export function StatusNotice({ variant = 'info', title, message, onDismiss }) {
  if (!message && !title) return null;

  const styles = {
    error:
      'bg-red-50/90 dark:bg-red-950/30 border-red-200 dark:border-red-900/60 text-red-900 dark:text-red-200',
    success:
      'bg-[#F1F8F7] dark:bg-[#16262C] border-[#087F8C]/40 dark:border-[#54D6BE]/40 text-[#123F46] dark:text-[#EAF3F3]',
    info:
      'bg-white dark:bg-[#1B3037] border-[#E2EAE9] dark:border-[#30464C] text-[#25343A] dark:text-[#EAF3F3]',
  };

  const Icon =
    variant === 'error'
      ? AlertCircle
      : variant === 'success'
      ? CheckCircle2
      : Info;

  const iconColor =
    variant === 'error'
      ? 'text-red-600 dark:text-red-400'
      : 'text-[#087F8C] dark:text-[#54D6BE]';

  return (
    <div
      role={variant === 'error' ? 'alert' : 'status'}
      className={`rounded-xl border px-4 py-3 text-xs flex items-start justify-between gap-3 ${styles[variant] || styles.info}`}
    >
      <div className="flex items-start gap-2.5 min-w-0">
        <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${iconColor}`} />
        <div className="min-w-0 space-y-0.5">
          {title && <p className="font-semibold">{title}</p>}
          {message && <p className="leading-relaxed opacity-90">{message}</p>}
        </div>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss notification"
          className="p-1 rounded hover:bg-black/5 dark:hover:bg-white/10 shrink-0 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}

export function LoadingState({ label = 'Loading records...' }) {
  return (
    <div className="p-10 flex flex-col items-center justify-center gap-2.5 text-center text-xs text-[#25343A]/75 dark:text-[#A9BEC0]">
      <Loader2 className="w-6 h-6 animate-spin text-[#087F8C] dark:text-[#54D6BE]" />
      <p className="font-medium">{label}</p>
    </div>
  );
}

export function EmptyState({ title, description, action = null }) {
  return (
    <div className="p-10 text-center space-y-2.5">
      <p className="text-sm font-semibold text-[#123F46] dark:text-[#EAF3F3]">{title}</p>
      {description && (
        <p className="text-xs text-[#25343A]/70 dark:text-[#A9BEC0] max-w-md mx-auto">
          {description}
        </p>
      )}
      {action && <div className="pt-2 flex justify-center">{action}</div>}
    </div>
  );
}

export function PaginationControls({ pagination, onPageChange, disabled = false }) {
  if (!pagination || pagination.totalPages <= 1) return null;

  return (
    <div className="px-6 py-3.5 border-t border-[#E2EAE9] dark:border-[#30464C] flex flex-wrap items-center justify-between gap-3 text-xs text-[#25343A]/75 dark:text-[#A9BEC0]">
      <span>
        Page <strong className="font-mono text-[#123F46] dark:text-[#EAF3F3]">{pagination.page}</strong> of{' '}
        <strong className="font-mono text-[#123F46] dark:text-[#EAF3F3]">{pagination.totalPages}</strong>{' '}
        ({pagination.totalItems} total)
      </span>
      <div className="flex items-center gap-2">
        <Button
          variant="secondary"
          size="sm"
          disabled={disabled || !pagination.hasPreviousPage}
          onClick={() => onPageChange(pagination.page - 1)}
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          <span>Previous</span>
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={disabled || !pagination.hasNextPage}
          onClick={() => onPageChange(pagination.page + 1)}
        >
          <span>Next</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </Button>
      </div>
    </div>
  );
}

/**
 * Unboxed semantic status label with icon + text (matching EcoTrack design rules).
 */
export function StatusIndicator({ status }) {
  const normalized = String(status || '').toUpperCase();

  const map = {
    PENDING: {
      label: 'Pending',
      icon: Clock,
      color: 'text-amber-700 dark:text-amber-400',
    },
    UNASSIGNED: {
      label: 'Unassigned',
      icon: AlertCircle,
      color: 'text-amber-700 dark:text-amber-400',
    },
    REASSIGNMENT_REQUIRED: {
      label: 'Reassignment Needed',
      icon: AlertCircle,
      color: 'text-red-700 dark:text-red-400',
    },
    ASSIGNED: {
      label: 'Assigned',
      icon: Truck,
      color: 'text-[#087F8C] dark:text-[#54D6BE]',
    },
    ACCEPTED: {
      label: 'Accepted',
      icon: CheckCircle2,
      color: 'text-[#087F8C] dark:text-[#54D6BE]',
    },
    PICKUP_IN_PROGRESS: {
      label: 'Pickup In Progress',
      icon: Truck,
      color: 'text-[#087F8C] dark:text-[#54D6BE]',
    },
    COLLECTED: {
      label: 'Collected',
      icon: CheckCircle2,
      color: 'text-[#087F8C] dark:text-[#54D6BE]',
    },
    DELIVERY_IN_PROGRESS: {
      label: 'Delivering to Recycler',
      icon: Truck,
      color: 'text-[#087F8C] dark:text-[#54D6BE]',
    },
    AWAITING_RECYCLER_VERIFICATION: {
      label: 'Awaiting Recycler Verification',
      icon: Clock,
      color: 'text-amber-700 dark:text-amber-400',
    },
    DELIVERED: {
      label: 'Delivered & Verified',
      icon: CheckCircle2,
      color: 'text-emerald-700 dark:text-emerald-400',
    },
    RECYCLED: {
      label: 'Recycled',
      icon: Recycle,
      color: 'text-emerald-700 dark:text-emerald-400',
    },
    CANCELLED: {
      label: 'Cancelled',
      icon: XCircle,
      color: 'text-red-700 dark:text-red-400',
    },
    IN_TRANSIT: {
      label: 'In Transit',
      icon: Truck,
      color: 'text-[#087F8C] dark:text-[#54D6BE]',
    },
    AWAITING_VERIFICATION: {
      label: 'Awaiting Verification',
      icon: Clock,
      color: 'text-amber-700 dark:text-amber-400',
    },
    AVAILABLE: {
      label: 'Available',
      icon: CheckCircle2,
      color: 'text-emerald-700 dark:text-emerald-400',
    },
    UNAVAILABLE: {
      label: 'Unavailable',
      icon: XCircle,
      color: 'text-[#25343A]/60 dark:text-[#A9BEC0]',
    },
    TIMED_OUT: {
      label: 'Timed Out',
      icon: Clock,
      color: 'text-amber-700 dark:text-amber-400',
    },
    REASSIGNED: {
      label: 'Reassigned',
      icon: Truck,
      color: 'text-[#087F8C] dark:text-[#54D6BE]',
    },
    VERIFIED: {
      label: 'Verified',
      icon: CheckCircle2,
      color: 'text-emerald-700 dark:text-emerald-400',
    },
    REJECTED: {
      label: 'Rejected',
      icon: XCircle,
      color: 'text-red-700 dark:text-red-400',
    },
    RECEIVED: {
      label: 'Received',
      icon: Clock,
      color: 'text-amber-700 dark:text-amber-400',
    },
    IN_PROGRESS: {
      label: 'In Progress',
      icon: Recycle,
      color: 'text-[#087F8C] dark:text-[#54D6BE]',
    },
    COMPLETED: {
      label: 'Completed',
      icon: CheckCircle2,
      color: 'text-[#087F8C] dark:text-[#54D6BE]',
    },
    CREDIT_ISSUED: {
      label: 'Credit Issued',
      icon: CheckCircle2,
      color: 'text-emerald-700 dark:text-emerald-400',
    },
    ADJUSTMENT: {
      label: 'Adjustment',
      icon: Info,
      color: 'text-amber-700 dark:text-amber-400',
    },
    REVERSAL: {
      label: 'Reversal',
      icon: XCircle,
      color: 'text-red-700 dark:text-red-400',
    },
    ACTIVE: {
      label: 'Active',
      icon: CheckCircle2,
      color: 'text-emerald-700 dark:text-emerald-400',
    },
    INACTIVE: {
      label: 'Inactive',
      icon: XCircle,
      color: 'text-red-700 dark:text-red-400',
    },
    AUTHORIZED: {
      label: 'Authorized',
      icon: CheckCircle2,
      color: 'text-[#087F8C] dark:text-[#54D6BE]',
    },
    USED: {
      label: 'Used (Replacement Created)',
      icon: CheckCircle2,
      color: 'text-emerald-700 dark:text-emerald-400',
    },
    REVOKED: {
      label: 'Revoked',
      icon: XCircle,
      color: 'text-red-700 dark:text-red-400',
    },
    EXPIRED: {
      label: 'Expired',
      icon: Clock,
      color: 'text-amber-700 dark:text-amber-400',
    },
  };

  const entry = map[normalized] || {
    label: normalized || 'Unknown',
    icon: Info,
    color: 'text-[#25343A] dark:text-[#A9BEC0]',
  };
  const Icon = entry.icon;

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${entry.color}`}>
      <Icon className="w-3.5 h-3.5 shrink-0" />
      <span>{entry.label}</span>
    </span>
  );
}

export function ModalFrame({ open, title, subtitle, onClose, children, maxWidth = 'max-w-lg' }) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#123F46]/60 dark:bg-black/75 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className={`w-full ${maxWidth} max-h-[90vh] flex flex-col bg-white dark:bg-[#1B3037] border border-[#E2EAE9] dark:border-[#30464C] rounded-xl overflow-hidden shadow-xl`}
      >
        <div className="px-6 py-4 border-b border-[#E2EAE9] dark:border-[#30464C] flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-[#123F46] dark:text-[#EAF3F3]">
              {title}
            </h3>
            {subtitle && (
              <p className="mt-0.5 text-xs text-[#25343A]/70 dark:text-[#A9BEC0]">
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-lg text-[#25343A]/70 dark:text-[#A9BEC0] hover:bg-[#F1F8F7] dark:hover:bg-[#16262C] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-6 overflow-y-auto space-y-4">{children}</div>
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  confirmVariant = 'primary',
  confirmDisabled = false,
  cancelLabel = 'Cancel',
  loading = false,
  onConfirm,
  onCancel,
  children = null,
}) {
  return (
    <ModalFrame open={open} title={title} subtitle={description} onClose={onCancel} maxWidth="max-w-md">
      {children}
      <div className="pt-2 flex flex-wrap items-center justify-end gap-2.5">
        <Button variant="secondary" size="sm" onClick={onCancel} disabled={loading}>
          {cancelLabel}
        </Button>
        <Button
          variant={confirmVariant}
          size="sm"
          onClick={onConfirm}
          disabled={loading || confirmDisabled}
        >
          {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          <span>{confirmLabel}</span>
        </Button>
      </div>
    </ModalFrame>
  );
}
