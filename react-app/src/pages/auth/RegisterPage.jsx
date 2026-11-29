import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Info, Loader2 } from 'lucide-react';
import AuthLayout from '../../components/layout/AuthLayout';
import InputField from '../../components/ui/InputField';
import Button from '../../components/ui/Button';
import { StatusNotice } from '../../components/ui/WorkspaceFeedback';
import { useFormValidation } from '../../hooks/useFormValidation';
import { useAuth } from '../../hooks/useAuth';
import { formatApiErrorMessage } from '../../lib/apiClient';
import {
  validateFullName,
  validateEmail,
  validatePassword,
  validateConfirmPassword,
} from '../../utils/validators';

function validateRegisterForm(values) {
  const errors = {};
  const nameErr = validateFullName(values.fullName);
  if (nameErr) errors.fullName = nameErr;

  const emailErr = validateEmail(values.email);
  if (emailErr) errors.email = emailErr;

  const passErr = validatePassword(values.password);
  if (passErr) errors.password = passErr;

  const confirmErr = validateConfirmPassword(values.password, values.confirmPassword);
  if (confirmErr) errors.confirmPassword = confirmErr;

  return errors;
}

export default function RegisterPage() {
  const navigate = useNavigate();
  const { user, isAuthenticated, isInitializing, register, getDashboardPathForRole } = useAuth();

  const [apiError, setApiError] = useState(null);
  const [serverFieldErrors, setServerFieldErrors] = useState({});
  const [registeredUser, setRegisteredUser] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const {
    values,
    errors,
    handleChange,
    handleBlur,
    validateAll,
  } = useFormValidation(
    {
      fullName: '',
      email: '',
      phone: '',
      defaultAddress: '',
      password: '',
      confirmPassword: '',
    },
    validateRegisterForm
  );

  useEffect(() => {
    if (!isInitializing && isAuthenticated && user?.role) {
      navigate(getDashboardPathForRole(user.role), { replace: true });
    }
  }, [isInitializing, isAuthenticated, user, navigate, getDashboardPathForRole]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setApiError(null);
    setServerFieldErrors({});
    setRegisteredUser(null);

    if (!validateAll()) {
      return;
    }

    setSubmitting(true);
    try {
      const response = await register({
        fullName: values.fullName,
        email: values.email,
        password: values.password,
        phone: values.phone,
        defaultAddress: values.defaultAddress,
        role: 'CITIZEN',
      });
      setRegisteredUser(response?.user || { email: values.email, role: 'CITIZEN' });
    } catch (error) {
      if (error?.details && typeof error.details === 'object' && !Array.isArray(error.details)) {
        setServerFieldErrors(error.details);
      }
      setApiError(
        formatApiErrorMessage(error, 'Registration failed. Please review your details.')
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title="Create your EcoTrack account"
      subtitle="Register as a Citizen to schedule e-waste pickups and track verified collection records."
    >
      {registeredUser ? (
        <div className="space-y-4">
          <StatusNotice
            variant="success"
            title="Citizen Account Created"
            message={`Your account (${registeredUser.email}) has been registered with the CITIZEN role in PostgreSQL. You can now sign in.`}
          />
          <Button to="/login" variant="primary" size="md" fullWidth>
            <span>Continue to Sign In</span>
            <ArrowRight className="w-4 h-4" />
          </Button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          {apiError && (
            <StatusNotice
              variant="error"
              title="Registration Failed"
              message={apiError}
              onDismiss={() => setApiError(null)}
            />
          )}

          <InputField
            id="register-fullname"
            label="Full Name"
            type="text"
            placeholder="e.g., Aarav Sharma"
            value={values.fullName}
            onChange={(val) => handleChange('fullName', val)}
            onBlur={() => handleBlur('fullName')}
            error={errors.fullName || serverFieldErrors.fullName}
            required
            autoComplete="name"
          />

          <InputField
            id="register-email"
            label="Email Address"
            type="email"
            placeholder="you@university.edu"
            value={values.email}
            onChange={(val) => handleChange('email', val)}
            onBlur={() => handleBlur('email')}
            error={errors.email || serverFieldErrors.email}
            required
            autoComplete="email"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <InputField
              id="register-phone"
              label="Phone (Optional)"
              type="tel"
              placeholder="+1 (555) 234-8910"
              value={values.phone}
              onChange={(val) => handleChange('phone', val)}
              error={serverFieldErrors.phone}
              autoComplete="tel"
            />
            <InputField
              id="register-address"
              label="Default Address (Optional)"
              type="text"
              placeholder="Street, building, sector"
              value={values.defaultAddress}
              onChange={(val) => handleChange('defaultAddress', val)}
              error={serverFieldErrors.defaultAddress}
              autoComplete="street-address"
            />
          </div>

          <div
            role="note"
            className="flex items-start gap-2.5 rounded-lg border border-[#35B6A4]/30 dark:border-[#30464C] bg-[#F1F8F7] dark:bg-[#1B3037] px-3.5 py-2.5 text-xs text-[#123F46] dark:text-[#A9BEC0]"
          >
            <Info className="w-4 h-4 shrink-0 mt-0.5 text-[#087F8C] dark:text-[#54D6BE]" aria-hidden="true" />
            <p className="leading-relaxed">
              Public registration is available for Citizens only. Other roles are assigned by an administrator.
            </p>
          </div>

          <InputField
            id="register-password"
            label="Password"
            type="password"
            placeholder="Minimum 8 characters"
            value={values.password}
            onChange={(val) => handleChange('password', val)}
            onBlur={() => handleBlur('password')}
            error={errors.password || serverFieldErrors.password}
            required
            autoComplete="new-password"
          />

          <InputField
            id="register-confirm-password"
            label="Confirm Password"
            type="password"
            placeholder="Re-enter your password"
            value={values.confirmPassword}
            onChange={(val) => handleChange('confirmPassword', val)}
            onBlur={() => handleBlur('confirmPassword')}
            error={errors.confirmPassword}
            required
            autoComplete="new-password"
          />

          <div className="pt-1">
            <Button
              type="submit"
              variant="primary"
              size="md"
              fullWidth
              disabled={submitting}
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{submitting ? 'Creating Account...' : 'Create Citizen Account'}</span>
            </Button>
          </div>
        </form>
      )}

      <div className="mt-6 text-center text-xs sm:text-sm text-[#25343A]/80 dark:text-[#A9BEC0]">
        Already have an account?{' '}
        <Link
          to="/login"
          className="font-semibold text-[#087F8C] dark:text-[#54D6BE] hover:text-[#123F46] dark:hover:text-[#EAF3F3] underline-offset-2 hover:underline"
        >
          Sign in
        </Link>
      </div>
    </AuthLayout>
  );
}
