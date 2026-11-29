import { Sun, Moon } from 'lucide-react';
import { useTheme } from '../../hooks/useTheme';

/**
 * Reusable accessible Light/Dark Mode toggle button.
 * Variants:
 * - 'default': Navbar & dashboard top header
 * - 'auth': Translucent control over the blue-green authentication backdrop
 * - 'sidebar': Full-width navigation row inside dashboard sidebars
 */
export default function ThemeToggle({ variant = 'default', className = '' }) {
  const { isDark, toggleTheme } = useTheme();

  const label = isDark
    ? 'Dark mode active. Switch to Light Mode'
    : 'Light mode active. Switch to Dark Mode';

  const shortText = isDark ? 'Dark Mode' : 'Light Mode';

  if (variant === 'sidebar') {
    return (
      <button
        type="button"
        onClick={toggleTheme}
        aria-label={label}
        aria-pressed={isDark}
        title={label}
        className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium text-[#F1F8F7]/85 hover:bg-white/10 hover:text-white transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#54D6BE] ${className}`}
      >
        <span className="inline-flex items-center gap-3">
          {isDark ? (
            <Moon className="w-4 h-4 text-[#54D6BE] shrink-0" />
          ) : (
            <Sun className="w-4 h-4 text-[#35B6A4] shrink-0" />
          )}
          <span>{shortText}</span>
        </span>
        <span className="text-xs text-[#F1F8F7]/65">
          {isDark ? 'On' : 'Off'}
        </span>
      </button>
    );
  }

  if (variant === 'auth') {
    return (
      <button
        type="button"
        onClick={toggleTheme}
        aria-label={label}
        aria-pressed={isDark}
        title={label}
        className={`inline-flex items-center gap-2 px-3 py-2 rounded-lg text-xs sm:text-sm font-medium text-[#F1F8F7] bg-white/10 hover:bg-white/20 border border-white/20 transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#54D6BE] ${className}`}
      >
        {isDark ? (
          <Moon className="w-4 h-4 text-[#54D6BE] shrink-0" />
        ) : (
          <Sun className="w-4 h-4 text-[#35B6A4] shrink-0" />
        )}
        <span className="hidden sm:inline">{shortText}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={label}
      aria-pressed={isDark}
      title={label}
      className={`inline-flex items-center justify-center gap-2 px-3 py-2 min-h-[38px] rounded-lg text-xs font-medium bg-[#F1F8F7] dark:bg-[#1B3037] text-[#123F46] dark:text-[#EAF3F3] border border-[#E2EAE9] dark:border-[#30464C] hover:border-[#087F8C] dark:hover:border-[#54D6BE] transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#087F8C] dark:focus-visible:ring-[#54D6BE] ${className}`}
    >
      {isDark ? (
        <Moon className="w-4 h-4 text-[#54D6BE] shrink-0" />
      ) : (
        <Sun className="w-4 h-4 text-[#087F8C] shrink-0" />
      )}
      <span className="hidden sm:inline">{shortText}</span>
    </button>
  );
}
