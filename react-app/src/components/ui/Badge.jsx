export default function Badge({
  children,
  variant = 'neutral',
  className = '',
}) {
  const variants = {
    neutral:
      'bg-[#F1F8F7] text-[#123F46] border-[#E2EAE9] dark:bg-[#16262C] dark:text-[#EAF3F3] dark:border-[#30464C]',
    success:
      'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70',
    warning:
      'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70',
    danger:
      'bg-red-50 text-red-800 border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-800/70',
    info:
      'bg-[#087F8C]/10 text-[#087F8C] border-[#087F8C]/30 dark:bg-[#54D6BE]/15 dark:text-[#54D6BE] dark:border-[#54D6BE]/35',
  };

  const resolvedVariant = variants[variant] || variants.neutral;

  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border ${resolvedVariant} ${className}`}
    >
      {children}
    </span>
  );
}
