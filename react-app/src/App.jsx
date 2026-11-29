import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { ThemeProvider } from './context/ThemeContext';
import { AuthProvider } from './context/AuthContext';
import { useAuth } from './hooks/useAuth';
import ErrorBoundary from './components/common/ErrorBoundary';
import ProtectedRoute from './components/auth/ProtectedRoute';
import LandingPage from './pages/public/LandingPage';
import LoginPage from './pages/auth/LoginPage';
import RegisterPage from './pages/auth/RegisterPage';
import ForgotPasswordPage from './pages/auth/ForgotPasswordPage';
import AdminBootstrapPage from './pages/auth/AdminBootstrapPage';
import CitizenDashboard from './pages/citizen/CitizenDashboard';
import PartnerDashboard from './pages/partner/PartnerDashboard';
import RecyclerDashboard from './pages/recycler/RecyclerDashboard';
import AdminDashboard from './pages/admin/AdminDashboard';

function RoleDashboardRedirect() {
  const { user, isAuthenticated, isInitializing, getDashboardPathForRole } = useAuth();

  if (isInitializing) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#F1F8F7] dark:bg-[#101B20] text-[#123F46] dark:text-[#EAF3F3] gap-3 p-6">
        <Loader2 className="w-7 h-7 animate-spin text-[#087F8C] dark:text-[#54D6BE]" />
        <p className="text-sm font-medium">Loading your workspace...</p>
      </div>
    );
  }

  if (!isAuthenticated || !user?.role) {
    return <Navigate to="/login" replace />;
  }

  return <Navigate to={getDashboardPathForRole(user.role)} replace />;
}

export default function App() {
  return (
    <ThemeProvider>
      <ErrorBoundary>
        <AuthProvider>
          <BrowserRouter>
            <Routes>
              {/* Public Landing Page */}
              <Route path="/" element={<LandingPage />} />

              {/* Authentication Pages */}
              <Route path="/login" element={<LoginPage />} />
              <Route path="/register" element={<RegisterPage />} />
              <Route path="/forgot-password" element={<ForgotPasswordPage />} />
              <Route path="/setup-admin" element={<AdminBootstrapPage />} />

              {/* Role-Aware Portal Entry */}
              <Route path="/dashboard" element={<RoleDashboardRedirect />} />

              {/* Role-Protected Dashboards (Authoritative Role Verified via /api/v1/auth/me) */}
              <Route
                path="/dashboard/citizen"
                element={
                  <ProtectedRoute allowedRoles={['CITIZEN']}>
                    <CitizenDashboard />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/dashboard/partner"
                element={
                  <ProtectedRoute allowedRoles={['COLLECTION_PARTNER']}>
                    <PartnerDashboard />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/dashboard/recycler"
                element={
                  <ProtectedRoute allowedRoles={['RECYCLER']}>
                    <RecyclerDashboard />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/dashboard/admin"
                element={
                  <ProtectedRoute allowedRoles={['ADMIN']}>
                    <AdminDashboard />
                  </ProtectedRoute>
                }
              />

              {/* Fallback Redirect */}
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </BrowserRouter>
        </AuthProvider>
      </ErrorBoundary>
    </ThemeProvider>
  );
}
