import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Menu, X } from 'lucide-react';
import Logo from '../common/Logo';
import ThemeToggle from '../common/ThemeToggle';
import Button from '../ui/Button';
import { useAuth } from '../../hooks/useAuth';

export default function PublicNavbar() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const { user, isAuthenticated, logout, getDashboardPathForRole } = useAuth();

  const dashboardPath = user?.role ? getDashboardPathForRole(user.role) : '/login';

  const handleSectionScroll = (e, sectionId) => {
    e.preventDefault();
    setMobileMenuOpen(false);
    if (location.pathname !== '/') {
      navigate('/');
      setTimeout(() => {
        const el = document.getElementById(sectionId);
        if (el) el.scrollIntoView({ behavior: 'smooth' });
      }, 100);
    } else {
      const el = document.getElementById(sectionId);
      if (el) el.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const handleLogout = async () => {
    setMobileMenuOpen(false);
    await logout();
    navigate('/login');
  };

  return (
    <header className="sticky top-0 z-40 bg-white/95 dark:bg-[#16262C]/95 backdrop-blur-sm border-b border-[#E2EAE9] dark:border-[#30464C] transition-colors duration-150">
      <div className="max-w-7xl mx-auto flex items-center justify-between gap-8 px-6 py-4">
        {/* Zone 1: Single text element wordmark */}
        <Logo variant="dark" to="/" />

        {/* Zone 2: Concise single-line navigation links */}
        <nav
          aria-label="Primary Navigation"
          className="hidden md:flex items-center gap-7 text-sm font-medium text-[#25343A] dark:text-[#EAF3F3]"
        >
          <a
            href="#hero"
            onClick={(e) => handleSectionScroll(e, 'hero')}
            className="hover:text-[#087F8C] dark:hover:text-[#54D6BE] transition-colors whitespace-nowrap shrink-0 underline-offset-4 hover:underline"
          >
            Home
          </a>
          <a
            href="#how-it-works"
            onClick={(e) => handleSectionScroll(e, 'how-it-works')}
            className="hover:text-[#087F8C] dark:hover:text-[#54D6BE] transition-colors whitespace-nowrap shrink-0 underline-offset-4 hover:underline"
          >
            How It Works
          </a>
          <a
            href="#about-impact"
            onClick={(e) => handleSectionScroll(e, 'about-impact')}
            className="hover:text-[#087F8C] dark:hover:text-[#54D6BE] transition-colors whitespace-nowrap shrink-0 underline-offset-4 hover:underline"
          >
            About
          </a>
          {isAuthenticated ? (
            <>
              <Link
                to={dashboardPath}
                className="hover:text-[#087F8C] dark:hover:text-[#54D6BE] transition-colors whitespace-nowrap shrink-0 underline-offset-4 hover:underline"
              >
                My Dashboard
              </Link>
              <button
                type="button"
                onClick={handleLogout}
                className="hover:text-[#087F8C] dark:hover:text-[#54D6BE] transition-colors whitespace-nowrap shrink-0 underline-offset-4 hover:underline cursor-pointer"
              >
                Logout
              </button>
            </>
          ) : (
            <Link
              to="/login"
              className="hover:text-[#087F8C] dark:hover:text-[#54D6BE] transition-colors whitespace-nowrap shrink-0 underline-offset-4 hover:underline"
            >
              Login
            </Link>
          )}
        </nav>

        {/* Zone 3: Theme Toggle + Primary Action */}
        <div className="flex items-center gap-2.5 shrink-0">
          <ThemeToggle />
          <div className="hidden sm:block">
            {isAuthenticated ? (
              <Button to={dashboardPath} variant="primary" size="sm">
                Open Portal
              </Button>
            ) : (
              <Button to="/register" variant="primary" size="sm">
                Get Started
              </Button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            className="md:hidden p-2 rounded-lg text-[#123F46] dark:text-[#EAF3F3] hover:bg-[#F1F8F7] dark:hover:bg-[#1B3037] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#087F8C] dark:focus-visible:ring-[#54D6BE]"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Responsive Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="md:hidden bg-white dark:bg-[#16262C] border-b border-[#E2EAE9] dark:border-[#30464C] px-6 py-4 space-y-3">
          <div className="flex flex-col space-y-2.5 text-sm font-medium text-[#25343A] dark:text-[#EAF3F3]">
            <a
              href="#hero"
              onClick={(e) => handleSectionScroll(e, 'hero')}
              className="py-1.5 hover:text-[#087F8C] dark:hover:text-[#54D6BE]"
            >
              Home
            </a>
            <a
              href="#how-it-works"
              onClick={(e) => handleSectionScroll(e, 'how-it-works')}
              className="py-1.5 hover:text-[#087F8C] dark:hover:text-[#54D6BE]"
            >
              How It Works
            </a>
            <a
              href="#about-impact"
              onClick={(e) => handleSectionScroll(e, 'about-impact')}
              className="py-1.5 hover:text-[#087F8C] dark:hover:text-[#54D6BE]"
            >
              About
            </a>
            {isAuthenticated ? (
              <>
                <Link
                  to={dashboardPath}
                  onClick={() => setMobileMenuOpen(false)}
                  className="py-1.5 hover:text-[#087F8C] dark:hover:text-[#54D6BE]"
                >
                  My Dashboard
                </Link>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="py-1.5 text-left hover:text-[#087F8C] dark:hover:text-[#54D6BE] cursor-pointer"
                >
                  Logout
                </button>
              </>
            ) : (
              <Link
                to="/login"
                onClick={() => setMobileMenuOpen(false)}
                className="py-1.5 hover:text-[#087F8C] dark:hover:text-[#54D6BE]"
              >
                Login
              </Link>
            )}
          </div>
          <div className="pt-2 border-t border-[#E2EAE9] dark:border-[#30464C]">
            <Button
              to={isAuthenticated ? dashboardPath : '/register'}
              variant="primary"
              size="md"
              fullWidth
              onClick={() => setMobileMenuOpen(false)}
            >
              {isAuthenticated ? 'Open Portal' : 'Get Started'}
            </Button>
          </div>
        </div>
      )}
    </header>
  );
}
