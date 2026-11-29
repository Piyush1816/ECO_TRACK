import { useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  PlusCircle,
  ClipboardList,
  User,
  LogOut,
  X,
} from 'lucide-react';
import Logo from '../common/Logo';
import ThemeToggle from '../common/ThemeToggle';

const NAV_ITEMS = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'request-pickup', label: 'Request Pickup', icon: PlusCircle },
  { id: 'my-requests', label: 'My Requests', icon: ClipboardList },
  { id: 'profile', label: 'Profile', icon: User },
];

export default function CitizenSidebar({
  activeTab,
  onSelectTab,
  mobileOpen,
  onCloseMobile,
}) {
  const navigate = useNavigate();

  const handleNavClick = (tabId) => {
    onSelectTab(tabId);
    if (onCloseMobile) onCloseMobile();
  };

  const handleLogout = () => {
    if (onCloseMobile) onCloseMobile();
    navigate('/login');
  };

  return (
    <>
      {/* Mobile Backdrop */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-30 bg-[#123F46]/50 dark:bg-black/65 backdrop-blur-xs lg:hidden"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        aria-label="Citizen Workspace Navigation"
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
              onClick={onCloseMobile}
              aria-label="Close sidebar"
              className="lg:hidden p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Role Context Label */}
          <div className="px-6 py-4 border-b border-white/10 dark:border-[#30464C]">
            <p className="text-xs text-[#F1F8F7]/65">Workspace Role</p>
            <p className="text-sm font-semibold text-white mt-0.5">
              Citizen Portal · Preview
            </p>
          </div>

          {/* Primary Sidebar Links */}
          <nav className="p-4 space-y-1.5">
            {NAV_ITEMS.map((item) => {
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
            className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium text-[#F1F8F7]/80 hover:bg-white/10 hover:text-white transition-colors cursor-pointer whitespace-nowrap"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span>Logout</span>
          </button>
        </div>
      </aside>
    </>
  );
}
