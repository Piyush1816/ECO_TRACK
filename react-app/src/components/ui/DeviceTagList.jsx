/**
 * Displays structured multi-device items as separate readable tags
 * (e.g., Adapter · 1x, Tablet · 1x, Laptop · 2x), while gracefully rendering
 * legacy plain-text `itemsSummary` values as clean readable text.
 */
export default function DeviceTagList({
  deviceItems,
  itemsSummary,
  compact = false,
  className = '',
}) {
  const hasStructured = Array.isArray(deviceItems) && deviceItems.length > 0;

  if (hasStructured) {
    return (
      <div
        className={`flex flex-wrap items-center ${compact ? 'gap-1.5' : 'gap-2'} ${className}`}
      >
        {deviceItems.map((device, index) => (
          <span
            key={`${String(device.name).toLowerCase()}-${index}`}
            className={`inline-flex items-center gap-1 rounded-md border border-[#087F8C]/25 dark:border-[#54D6BE]/30 bg-[#F1F8F7] dark:bg-[#16262C] text-[#123F46] dark:text-[#EAF3F3] ${
              compact ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs'
            }`}
          >
            <span className="font-medium truncate max-w-[160px]" title={device.name}>
              {device.name}
            </span>
            <span aria-hidden="true" className="text-[#25343A]/40 dark:text-[#A9BEC0]/50">
              ·
            </span>
            <span className="font-mono tabular-nums font-semibold text-[#087F8C] dark:text-[#54D6BE] whitespace-nowrap">
              {device.quantity}x
            </span>
          </span>
        ))}
      </div>
    );
  }

  // Graceful fallback for legacy plain-text pickup records (never displays raw JSON)
  const fallbackText =
    typeof itemsSummary === 'string' && itemsSummary.trim().length > 0
      ? itemsSummary.trim()
      : '—';

  return (
    <span
      className={`block text-[#25343A]/80 dark:text-[#A9BEC0] ${
        compact ? 'text-xs max-w-xs truncate' : 'text-xs leading-relaxed'
      } ${className}`}
      title={compact ? fallbackText : undefined}
    >
      {fallbackText}
    </span>
  );
}
