import { CheckCircle2, Circle, Clock, AlertTriangle } from 'lucide-react';

const JOURNEY_STEPS = [
  { key: 'REQUEST_SUBMITTED', label: 'Request Submitted' },
  { key: 'PARTNER_ASSIGNED', label: 'Partner Assigned' },
  { key: 'PARTNER_ACCEPTED', label: 'Partner Accepted' },
  { key: 'PICKUP_STARTED', label: 'Pickup In Progress' },
  { key: 'EWASTE_COLLECTED', label: 'E-Waste Collected' },
  { key: 'DELIVERY_STARTED', label: 'Delivery to Recycling Centre In Progress' },
  { key: 'DELIVERY_SUBMITTED', label: 'Delivered to Recycling Centre' },
  { key: 'RECYCLER_DELIVERY_VERIFIED', label: 'Verified by Recycler' },
  { key: 'RECYCLING_COMPLETED', label: 'Recycling Completed' },
];

const STATUS_TO_STEP_INDEX = {
  PENDING: 0,
  UNASSIGNED: 0,
  REASSIGNMENT_REQUIRED: 0,
  ASSIGNED: 1,
  ACCEPTED: 2,
  PICKUP_IN_PROGRESS: 3,
  COLLECTED: 4,
  DELIVERY_IN_PROGRESS: 5,
  AWAITING_RECYCLER_VERIFICATION: 6,
  DELIVERED: 7,
  RECYCLED: 8,
};

function formatTimestamp(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Chronological 9-step logistics timeline backed by persisted pickup_logistics_events
 * and pickup timestamps. Transparently reflects database status (not simulated GPS).
 */
export default function LogisticsTimeline({ pickup, events = [] }) {
  if (!pickup) return null;

  const isCancelled = pickup.status === 'CANCELLED';
  const currentStepIndex = STATUS_TO_STEP_INDEX[pickup.status] ?? 0;

  // Map latest timestamp per step eventType
  const eventByStep = {};
  for (const evt of events) {
    const type = evt.eventType;
    if (type === 'ADMIN_MANUAL_ASSIGNED') {
      eventByStep.PARTNER_ASSIGNED = evt;
    } else {
      eventByStep[type] = evt;
    }
  }

  // Fallback timestamps from pickup row when legacy Stage 1-8 pickups have no event log
  const fallbackTimestamps = {
    REQUEST_SUBMITTED: pickup.createdAt,
    PARTNER_ACCEPTED: pickup.partnerAcceptedAt,
    PICKUP_STARTED: pickup.pickupStartedAt,
    EWASTE_COLLECTED: pickup.collectionRecord?.collectionDate,
    DELIVERY_STARTED: pickup.deliveryStartedAt || pickup.deliveryRecord?.startedAt,
    DELIVERY_SUBMITTED: pickup.deliveredAt || pickup.deliveryRecord?.deliveredAt,
    RECYCLER_DELIVERY_VERIFIED: pickup.recyclerVerifiedAt || pickup.deliveryRecord?.verifiedAt,
  };

  const exceptionEvents = events.filter((e) =>
    [
      'PARTNER_REJECTED',
      'ASSIGNMENT_TIMED_OUT',
      'UNASSIGNED_NO_PARTNER',
      'RECYCLER_DELIVERY_REJECTED',
      'REQUEST_CANCELLED',
    ].includes(e.eventType)
  );

  return (
    <div className="space-y-4">
      <div className="space-y-2.5">
        {JOURNEY_STEPS.map((step, index) => {
          const evt = eventByStep[step.key];
          const ts = formatTimestamp(evt?.createdAt || fallbackTimestamps[step.key]);
          const isCompleted =
            !isCancelled && (index < currentStepIndex || Boolean(evt) || index === currentStepIndex);
          const isCurrent = !isCancelled && index === currentStepIndex;

          return (
            <div key={step.key} className="flex items-start gap-3">
              <div className="flex flex-col items-center pt-0.5">
                {isCompleted ? (
                  <CheckCircle2
                    className={`w-4 h-4 shrink-0 ${
                      isCurrent
                        ? 'text-[#087F8C] dark:text-[#54D6BE]'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  />
                ) : (
                  <Circle className="w-4 h-4 shrink-0 text-[#25343A]/25 dark:text-[#A9BEC0]/30" />
                )}
                {index < JOURNEY_STEPS.length - 1 && (
                  <div
                    className={`w-px h-5 mt-1 ${
                      isCompleted && index < currentStepIndex
                        ? 'bg-emerald-500/50 dark:bg-emerald-400/40'
                        : 'bg-[#E2EAE9] dark:bg-[#30464C]'
                    }`}
                  />
                )}
              </div>
              <div className="min-w-0 flex-1 pb-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p
                    className={`text-xs font-medium ${
                      isCurrent
                        ? 'text-[#087F8C] dark:text-[#54D6BE] font-semibold'
                        : isCompleted
                        ? 'text-[#123F46] dark:text-[#EAF3F3]'
                        : 'text-[#25343A]/55 dark:text-[#A9BEC0]/60'
                    }`}
                  >
                    {step.label}
                  </p>
                  {ts && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-mono text-[#25343A]/65 dark:text-[#A9BEC0]">
                      <Clock className="w-3 h-3" />
                      {ts}
                    </span>
                  )}
                </div>
                {evt?.summary && (
                  <p className="mt-0.5 text-[11px] text-[#25343A]/75 dark:text-[#A9BEC0] leading-relaxed">
                    {evt.summary}
                  </p>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {exceptionEvents.length > 0 && (
        <div className="rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/20 p-3 space-y-1.5">
          <p className="text-xs font-semibold text-amber-900 dark:text-amber-300 flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>Dispatch & Exception Notes</span>
          </p>
          {exceptionEvents.map((evt) => (
            <div key={evt.id} className="text-[11px] text-amber-900/90 dark:text-amber-200/90">
              <span className="font-mono opacity-75 mr-1.5">
                {formatTimestamp(evt.createdAt)}:
              </span>
              <span>{evt.summary}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
