import { Navigate, useLocation } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';

/**
 * Protects role-specific dashboard routes using the PostgreSQL-verified user
 * profile hydrated from GET /api/v1/auth/me (never trusting localStorage roles).
 */
export default function ProtectedRoute({ allowedRoles = null, children }) {
  const { user, isAuthenticated, isInitializing, getDashboardPathForRole } = useAuth();
  const location = useLocation();

  if (isInitializing) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#F1F8F7] dark:bg-[#101B20] text-[#123F46] dark:text-[#EAF3F3] gap-3 p-6">
        <Loader2 className="w-7 h-7 animate-spin text-[#087F8C] dark:text-[#54D6BE]" />
        <p className="text-sm font-medium">Verifying your EcoTrack session...</p>
      </div>
    );
  }

  if (!isAuthenticated || !user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (Array.isArray(allowedRoles) && allowedRoles.length > 0) {
    if (!allowedRoles.includes(user.role)) {
      const targetPath = getDashboardPathForRole(user.role);
      return <Navigate to={targetPath} replace />;
    }
  }

  return children;
}
