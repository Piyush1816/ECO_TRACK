export default function SectionHeading({ kicker, title, description, align = 'left' }) {
  const alignmentClasses =
    align === 'center' ? 'text-center mx-auto max-w-2xl' : 'text-left max-w-2xl';

  return (
    <div className={alignmentClasses}>
      {kicker && (
        <p className="text-xs font-semibold text-[#087F8C] dark:text-[#54D6BE] mb-2">
          {kicker}
        </p>
      )}
      <h2
        className="text-2xl sm:text-3xl font-bold tracking-tight text-[#123F46] dark:text-[#EAF3F3]"
        style={{ textWrap: 'balance' }}
      >
        {title}
      </h2>
      {description && (
        <p className="mt-3 text-base text-[#25343A]/80 dark:text-[#A9BEC0] leading-relaxed">
          {description}
        </p>
      )}
    </div>
  );
}
