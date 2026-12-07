import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { LogOut, Menu, X } from 'lucide-react';
import Logo from '../common/Logo';
import ThemeToggle from '../common/ThemeToggle';
import NotificationMenu from '../ui/NotificationMenu';
import { useAuth } from '../../hooks/useAuth';
import { ROLE_LABELS } from '../../context/AuthContext';

/**
 * Shared responsive dashboard shell preserving EcoTrack's blue-green workspace layout
 * and Light/Dark Mode across Citizen, Collection Partner, Recycler, and Admin portals.
 */
export default function WorkspaceShell({
  portalName,
  navItems,
  activeTab,
  onSelectTab,
  headerActions = null,
  children,
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const activeNavLabel =
    navItems.find((item) => item.id === activeTab)?.label || activeTab;

  const handleNavClick = (tabId) => {
    onSelectTab(tabId);
    setMobileOpen(false);
  };

  const handleLogout = async () => {
    setLoggingOut(true);
    setMobileOpen(false);
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <div className="min-h-screen flex bg-[#F1F8F7] dark:bg-[#101B20] text-[#25343A] dark:text-[#EAF3F3] transition-colors duration-150">
      {/* Mobile Backdrop */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-30 bg-[#123F46]/50 dark:bg-black/65 backdrop-blur-xs lg:hidden"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Left Workspace Sidebar */}
      <aside
        aria-label={`${portalName} Navigation`}
        className={`fixed lg:static inset-y-0 left-0 z-40 w-64 bg-[#123F46] dark:bg-[#102F35] text-white border-r border-transparent dark:border-[#30464C] flex flex-col justify-between shrink-0 transition-transform duration-200 ease-out ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div>
          {/* Brand Header */}
          <div className="px-6 py-5 border-b border-white/10 dark:border-[#30464C] flex items-center justify-between">
            <Logo variant="light" to="/" />
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              aria-label="Close sidebar"
              className="lg:hidden p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Authenticated Role Context */}
          <div className="px-6 py-4 border-b border-white/10 dark:border-[#30464C]">
            <p className="text-xs text-[#F1F8F7]/65">
              {ROLE_LABELS[user?.role] || 'Account'} Workspace
            </p>
            <p className="text-sm font-semibold text-white mt-0.5 truncate">
              {user?.fullName || portalName}
            </p>
            {user?.email && (
              <p className="text-[11px] text-[#F1F8F7]/65 truncate mt-0.5">
                {user.email}
              </p>
            )}
          </div>

          {/* Primary Sidebar Navigation */}
          <nav className="p-4 space-y-1.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavClick(item.id)}
                  className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    isActive
                      ? 'bg-[#087F8C] text-white dark:bg-[#19A7A0] dark:text-[#0B171B] dark:font-semibold'
                      : 'text-[#F1F8F7]/80 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom Theme Toggle & Logout Action */}
        <div className="p-4 border-t border-white/10 dark:border-[#30464C] space-y-1.5">
          <ThemeToggle variant="sidebar" />
          <button
            type="button"
            onClick={handleLogout}
            disabled={loggingOut}
            className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium text-[#F1F8F7]/80 hover:bg-white/10 hover:text-white transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span>{loggingOut ? 'Signing Out...' : 'Logout'}</span>
          </button>
        </div>
      </aside>

      {/* Right Workspace Main Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Workspace Header */}
        <header className="bg-white dark:bg-[#16262C] border-b border-[#E2EAE9] dark:border-[#30464C] px-4 sm:px-6 py-3 flex items-center justify-between gap-3 transition-colors duration-150">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation sidebar"
              className="lg:hidden p-2 rounded-lg text-[#123F46] dark:text-[#EAF3F3] hover:bg-[#F1F8F7] dark:hover:bg-[#1B3037] cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs text-[#25343A]/65 dark:text-[#A9BEC0]">
                <span>{portalName}</span>
                <span aria-hidden="true">/</span>
                <span className="font-semibold text-[#123F46] dark:text-[#EAF3F3] truncate">
                  {activeNavLabel}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <NotificationMenu />
            <ThemeToggle />
            {headerActions}
          </div>
        </header>

        {/* Main Scrollable Content */}
        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto space-y-4">
          {children}
        </main>
      </div>
    </div>
  );
}
