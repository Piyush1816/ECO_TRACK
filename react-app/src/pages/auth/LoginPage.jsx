import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import AuthLayout from '../../components/layout/AuthLayout';
import InputField from '../../components/ui/InputField';
import Button from '../../components/ui/Button';
import { StatusNotice } from '../../components/ui/WorkspaceFeedback';
import { useFormValidation } from '../../hooks/useFormValidation';
import { useAuth } from '../../hooks/useAuth';
import { fetchAdminBootstrapStatus } from '../../services/authService';
import { formatApiErrorMessage } from '../../lib/apiClient';
import { validateEmail } from '../../utils/validators';

function validateLoginForm(values) {
  const errors = {};
  const emailError = validateEmail(values.email);
  if (emailError) errors.email = emailError;

  if (!values.password) {
    errors.password = 'Password is required.';
  }

  return errors;
}

export default function LoginPage() {
  const navigate = useNavigate();
  const {
    user,
    isAuthenticated,
    isInitializing,
    sessionNotice,
    clearSessionNotice,
    login,
    getDashboardPathForRole,
  } = useAuth();

  const [apiError, setApiError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [bootstrapAvailable, setBootstrapAvailable] = useState(false);

  const {
    values,
    errors,
    handleChange,
    handleBlur,
    validateAll,
  } = useFormValidation(
    {
      email: '',
      password: '',
    },
    validateLoginForm
  );

  // Redirect authenticated users straight to their database-authoritative role dashboard
  useEffect(() => {
    if (!isInitializing && isAuthenticated && user?.role) {
      navigate(getDashboardPathForRole(user.role), { replace: true });
    }
  }, [isInitializing, isAuthenticated, user, navigate, getDashboardPathForRole]);

  // Surface one-time setup link ONLY when 0 admins exist AND ADMIN_BOOTSTRAP_SECRET is actively set
  useEffect(() => {
    const controller = new AbortController();
    fetchAdminBootstrapStatus({ signal: controller.signal })
      .then((status) => {
        if (status?.bootstrapEnabled && !status?.adminExists) {
          setBootstrapAvailable(true);
        }
      })
      .catch(() => {
        // Ignore non-critical bootstrap status check errors on login screen
      });
    return () => controller.abort();
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setApiError(null);
    clearSessionNotice();

    if (!validateAll()) {
      return;
    }

    setSubmitting(true);
    try {
      const authenticatedUser = await login({
        email: values.email,
        password: values.password,
      });
      const targetPath = getDashboardPathForRole(authenticatedUser?.role);
      navigate(targetPath, { replace: true });
    } catch (error) {
      setApiError(
        formatApiErrorMessage(error, 'Sign in failed. Please check your credentials.')
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title="Sign in to your account"
      subtitle="Access your e-waste pickup requests, collection history, and EPR records."
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        {sessionNotice && (
          <StatusNotice
            variant="info"
            title="Session Ended"
            message={sessionNotice}
            onDismiss={clearSessionNotice}
          />
        )}

        {apiError && (
          <StatusNotice
            variant="error"
            title="Unable to Sign In"
            message={apiError}
            onDismiss={() => setApiError(null)}
          />
        )}

        <InputField
          id="login-email"
          label="Email Address"
          type="email"
          placeholder="you@university.edu"
          value={values.email}
          onChange={(val) => handleChange('email', val)}
          onBlur={() => handleBlur('email')}
          error={errors.email}
          required
          autoComplete="email"
        />

        <div>
          <InputField
            id="login-password"
            label="Password"
            type="password"
            placeholder="Enter your password"
            value={values.password}
            onChange={(val) => handleChange('password', val)}
            onBlur={() => handleBlur('password')}
            error={errors.password}
            required
            autoComplete="current-password"
          />
          <div className="mt-2 flex items-center justify-end">
            <Link
              to="/forgot-password"
              className="text-xs font-medium text-[#087F8C] dark:text-[#54D6BE] hover:text-[#123F46] dark:hover:text-[#EAF3F3] underline-offset-2 hover:underline"
            >
              Forgot your password?
            </Link>
          </div>
        </div>

        <div className="pt-1">
          <Button
            type="submit"
            variant="primary"
            size="md"
            fullWidth
            disabled={submitting || isInitializing}
          >
            {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{submitting ? 'Signing In...' : 'Sign In'}</span>
          </Button>
        </div>
      </form>

      <div className="mt-6 text-center text-xs sm:text-sm text-[#25343A]/80 dark:text-[#A9BEC0] space-y-2">
        <p>
          Don&apos;t have an EcoTrack account?{' '}
          <Link
            to="/register"
            className="font-semibold text-[#087F8C] dark:text-[#54D6BE] hover:text-[#123F46] dark:hover:text-[#EAF3F3] underline-offset-2 hover:underline"
          >
            Create an account
          </Link>
        </p>
        {bootstrapAvailable && (
          <p className="pt-1 border-t border-[#E2EAE9] dark:border-[#30464C]">
            Platform owner?{' '}
            <Link
              to="/setup-admin"
              className="font-semibold text-[#087F8C] dark:text-[#54D6BE] hover:text-[#123F46] dark:hover:text-[#EAF3F3] underline-offset-2 hover:underline"
            >
              Complete one-time Admin setup
            </Link>
          </p>
        )}
      </div>
    </AuthLayout>
  );
}
