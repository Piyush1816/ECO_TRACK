import { Link } from 'react-router-dom';
import Logo from '../common/Logo';

export default function PublicFooter() {
  return (
    <footer className="bg-[#123F46] dark:bg-[#0D2126] text-white border-t border-[#087F8C]/30 dark:border-[#30464C] transition-colors duration-150">
      <div className="max-w-7xl mx-auto px-6 py-14">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-10 pb-12 border-b border-white/10 dark:border-[#30464C]">
          {/* About Column */}
          <div className="md:col-span-5 space-y-4">
            <Logo variant="light" to="/" />
            <p className="text-sm text-[#F1F8F7]/80 max-w-sm leading-relaxed">
              Give Your E-Waste a Second Life. EcoTrack connects citizens, authorized
              collection partners, certified recyclers, and administrators to maintain
              verifiable electronic waste collection and EPR records.
            </p>
            <p className="text-xs text-[#F1F8F7]/60">
              University Environmental Technology &amp; EPR Compliance Platform
            </p>
          </div>

          {/* Navigation Links */}
          <div className="md:col-span-4 space-y-3">
            <h3 className="text-sm font-semibold text-white">Platform Navigation</h3>
            <ul className="space-y-2.5 text-sm text-[#F1F8F7]/75">
              <li>
                <a href="#how-it-works" className="hover:text-[#35B6A4] transition-colors">
                  How It Works
                </a>
              </li>
              <li>
                <a href="#accepted-ewaste" className="hover:text-[#35B6A4] transition-colors">
                  Accepted E-Waste Categories
                </a>
              </li>
              <li>
                <a href="#about-impact" className="hover:text-[#35B6A4] transition-colors">
                  Environmental Impact
                </a>
              </li>
              <li>
                <Link to="/dashboard/citizen" className="hover:text-[#35B6A4] transition-colors">
                  Citizen Dashboard UI
                </Link>
              </li>
              <li>
                <Link to="/login" className="hover:text-[#35B6A4] transition-colors">
                  Account Login
                </Link>
              </li>
              <li>
                <Link to="/register" className="hover:text-[#35B6A4] transition-colors">
                  Create Account
                </Link>
              </li>
            </ul>
          </div>

          {/* Contact Information */}
          <div className="md:col-span-3 space-y-3">
            <h3 className="text-sm font-semibold text-white">Contact &amp; Support</h3>
            <div className="space-y-2 text-sm text-[#F1F8F7]/75">
              <p>Campus Sustainability &amp; EPR Office</p>
              <p>Email: coordinator@ecotrack-project.edu</p>
              <p>Helpline: +1 (800) 555-0194</p>
              <p className="text-xs text-[#F1F8F7]/60 pt-2">
                Collection Hours: Mon – Sat · 08:00 – 18:00
              </p>
            </div>
          </div>
        </div>

        <div className="pt-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#F1F8F7]/60">
          <p>&copy; {new Date().getFullYear()} EcoTrack Platform. All rights reserved.</p>
          <div className="flex items-center gap-4">
            <Link to="/login" className="hover:text-white transition-colors">
              Citizen Portal
            </Link>
            <span aria-hidden="true">·</span>
            <Link to="/register" className="hover:text-white transition-colors">
              Partner Registration
            </Link>
            <span aria-hidden="true">·</span>
            <Link to="/dashboard/citizen" className="hover:text-white transition-colors">
              Dashboard Preview
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
