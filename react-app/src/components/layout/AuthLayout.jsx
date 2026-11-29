import { Link } from 'react-router-dom';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import Logo from '../common/Logo';
import ThemeToggle from '../common/ThemeToggle';
import { useTheme } from '../../hooks/useTheme';

/**
 * Shared modern blue-green authentication layout used across:
 * - /login
 * - /register
 * - /forgot-password
 */
export default function AuthLayout({ title, subtitle, children }) {
  const { isDark } = useTheme();

  const backgroundStyle = isDark
    ? 'radial-gradient(circle at 15% 20%, rgba(84, 214, 190, 0.14) 0%, transparent 45%), radial-gradient(circle at 85% 80%, rgba(25, 167, 160, 0.22) 0%, transparent 50%), linear-gradient(135deg, #0D191E 0%, #102F35 55%, #101B20 100%)'
    : 'radial-gradient(circle at 15% 20%, rgba(53, 182, 164, 0.22) 0%, transparent 45%), radial-gradient(circle at 85% 80%, rgba(8, 127, 140, 0.35) 0%, transparent 50%), linear-gradient(135deg, #123F46 0%, #087F8C 60%, #123F46 100%)';

  return (
    <div
      className="min-h-screen w-full flex flex-col justify-between relative overflow-hidden transition-colors duration-200"
      style={{ background: backgroundStyle }}
    >
      {/* Top Navigation Bar inside Auth Surface */}
      <div className="relative z-10 max-w-7xl w-full mx-auto px-6 py-6 flex items-center justify-between gap-4">
        <Logo variant="light" to="/" />
        <div className="flex items-center gap-3 shrink-0">
          <ThemeToggle variant="auth" />
          <Link
            to="/"
            className="inline-flex items-center gap-2 text-xs sm:text-sm font-medium text-[#F1F8F7]/90 hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Home</span>
          </Link>
        </div>
      </div>

      {/* Centered Clean Authentication Card */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-4 sm:px-6 py-8">
        <div className="w-full max-w-md bg-white dark:bg-[#1B3037] border border-[#E2EAE9] dark:border-[#30464C] rounded-2xl shadow-xl p-7 sm:p-9 transition-colors duration-150">
          <div className="mb-6">
            <div className="flex items-center justify-between mb-3">
              <span className="text-lg font-bold tracking-tight text-[#123F46] dark:text-[#EAF3F3]">
                Eco<span className="text-[#087F8C] dark:text-[#54D6BE]">Track</span>
              </span>
              <span className="text-xs text-[#25343A]/65 dark:text-[#A9BEC0]">
                E-Waste &amp; EPR Platform
              </span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-[#123F46] dark:text-[#EAF3F3]">
              {title}
            </h1>
            {subtitle && (
              <p className="mt-1.5 text-sm text-[#25343A]/75 dark:text-[#A9BEC0] leading-relaxed">
                {subtitle}
              </p>
            )}
          </div>

          {children}

          {/* UI Preview Backend Notice */}
          <div className="mt-6 pt-5 border-t border-[#E2EAE9] dark:border-[#30464C] flex items-start gap-2.5 text-xs text-[#25343A]/70 dark:text-[#A9BEC0]">
            <ShieldCheck className="w-4 h-4 text-[#087F8C] dark:text-[#54D6BE] shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              <strong className="font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                UI Preview Mode:
              </strong>{' '}
              Express API &amp; PostgreSQL authentication will be connected once local database setup is complete. You can also{' '}
              <Link
                to="/dashboard/citizen"
                className="text-[#087F8C] dark:text-[#54D6BE] font-medium underline underline-offset-2 hover:text-[#123F46] dark:hover:text-[#EAF3F3]"
              >
                preview the Citizen Dashboard directly
              </Link>
              .
            </p>
          </div>
        </div>
      </main>

      {/* Quiet Footer */}
      <footer className="relative z-10 max-w-7xl w-full mx-auto px-6 py-5 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#F1F8F7]/70">
        <p>EcoTrack · Give Your E-Waste a Second Life.</p>
        <p>Citizen · Collection Partner · Recycler · Admin</p>
      </footer>
    </div>
  );
}
