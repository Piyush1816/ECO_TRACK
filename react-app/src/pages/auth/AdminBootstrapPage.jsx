import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CheckCircle2, KeyRound, Loader2, Lock, RefreshCw, ShieldCheck } from 'lucide-react';
import AuthLayout from '../../components/layout/AuthLayout';
import InputField from '../../components/ui/InputField';
import Button from '../../components/ui/Button';
import { StatusNotice } from '../../components/ui/WorkspaceFeedback';
import { useFormValidation } from '../../hooks/useFormValidation';
import {
  fetchAdminBootstrapStatus,
  submitAdminBootstrap,
} from '../../services/authService';
import { formatApiErrorMessage } from '../../lib/apiClient';
import {
  validateConfirmPassword,
  validateEmail,
  validateFullName,
} from '../../utils/validators';

function validateBootstrapForm(values) {
  const errors = {};

  if (!values.bootstrapSecret || values.bootstrapSecret.trim().length < 16) {
    errors.bootstrapSecret = 'Enter the one-time bootstrap secret (minimum 16 characters).';
  }

  const nameErr = validateFullName(values.fullName);
  if (nameErr) errors.fullName = nameErr;

  const emailErr = validateEmail(values.email);
  if (emailErr) errors.email = emailErr;

  if (!values.password) {
    errors.password = 'Administrator password is required.';
  } else if (values.password.length < 12) {
    errors.password = 'Administrator password must be at least 12 characters long.';
  } else if (values.password.length > 128) {
    errors.password = 'Administrator password must be 128 characters or fewer.';
  }

  const confirmErr = validateConfirmPassword(values.password, values.confirmPassword);
  if (confirmErr) errors.confirmPassword = confirmErr;

  return errors;
}

export default function AdminBootstrapPage() {
  const [statusLoading, setStatusLoading] = useState(true);
  const [statusError, setStatusError] = useState(null);
  const [bootstrapStatus, setBootstrapStatus] = useState(null);

  const [submitError, setSubmitError] = useState(null);
  const [serverFieldErrors, setServerFieldErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [createdAdmin, setCreatedAdmin] = useState(null);

  const {
    values,
    errors,
    handleChange,
    handleBlur,
    validateAll,
    resetForm,
  } = useFormValidation(
    {
      bootstrapSecret: '',
      fullName: '',
      email: '',
      password: '',
      confirmPassword: '',
    },
    validateBootstrapForm
  );

  const loadStatus = useCallback(async ({ signal } = {}) => {
    setStatusLoading(true);
    setStatusError(null);
    try {
      const data = await fetchAdminBootstrapStatus({ signal });
      setBootstrapStatus(data);
    } catch (error) {
      if (error?.name === 'AbortError') return;
      setStatusError(
        formatApiErrorMessage(error, 'Unable to check initial administrator setup status.')
      );
    } finally {
      setStatusLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadStatus({ signal: controller.signal });
    return () => controller.abort();
  }, [loadStatus]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitError(null);
    setServerFieldErrors({});

    if (!validateAll()) {
      return;
    }

    setSubmitting(true);
    try {
      const response = await submitAdminBootstrap({
        bootstrapSecret: values.bootstrapSecret,
        fullName: values.fullName,
        email: values.email,
        password: values.password,
      });

      resetForm();
      setCreatedAdmin(response?.user || null);
      setBootstrapStatus({
        adminExists: true,
        bootstrapSecretConfigured: true,
        bootstrapEnabled: false,
        lockedReason:
          'An administrator account already exists. One-time admin bootstrap is permanently disabled.',
      });
    } catch (error) {
      if (error?.details && typeof error.details === 'object' && !Array.isArray(error.details)) {
        setServerFieldErrors(error.details);
      }
      setSubmitError(
        formatApiErrorMessage(error, 'Unable to initialize the administrator account.')
      );
      if (error?.status === 403 || error?.status === 409) {
        loadStatus();
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title="Initial Administrator Setup"
      subtitle="Secret-gated, one-time provisioning for the first EcoTrack platform administrator."
    >
      {statusLoading ? (
        <div className="py-10 flex flex-col items-center justify-center gap-3 text-sm text-[#25343A]/80 dark:text-[#A9BEC0]">
          <Loader2 className="w-6 h-6 animate-spin text-[#087F8C] dark:text-[#54D6BE]" />
          <span>Verifying administrator bootstrap status...</span>
        </div>
      ) : statusError ? (
        <div className="space-y-4">
          <StatusNotice
            variant="error"
            title="Unable to Check Bootstrap Status"
            message={statusError}
          />
          <Button type="button" variant="secondary" size="md" fullWidth onClick={() => loadStatus()}>
            <RefreshCw className="w-4 h-4" />
            <span>Retry Status Check</span>
          </Button>
        </div>
      ) : createdAdmin ? (
        <div className="space-y-4">
          <StatusNotice
            variant="success"
            title="Initial Administrator Created & Bootstrap Locked"
            message="The administrator account is stored in PostgreSQL with a bcrypt password hash and INITIAL_BOOTSTRAP audit record. One-time bootstrap is now permanently disabled."
          />

          <div className="rounded-xl border border-[#35B6A4]/35 dark:border-[#30464C] bg-[#F1F8F7] dark:bg-[#1B3037] p-4 space-y-2 text-xs sm:text-sm">
            <div className="flex items-center gap-2 font-semibold text-[#123F46] dark:text-[#EAF3F3]">
              <CheckCircle2 className="w-4 h-4 text-[#087F8C] dark:text-[#54D6BE]" />
              <span>Verified Administrator Record</span>
            </div>
            <dl className="grid grid-cols-1 gap-1.5 text-[#25343A] dark:text-[#A9BEC0] pt-1">
              <div className="flex justify-between gap-2">
                <dt className="font-medium text-[#123F46] dark:text-[#EAF3F3]">Full Name</dt>
                <dd>{createdAdmin.fullName}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="font-medium text-[#123F46] dark:text-[#EAF3F3]">Email</dt>
                <dd>{createdAdmin.email}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="font-medium text-[#123F46] dark:text-[#EAF3F3]">Role</dt>
                <dd className="font-semibold text-[#087F8C] dark:text-[#54D6BE]">{createdAdmin.role}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="font-medium text-[#123F46] dark:text-[#EAF3F3]">Account ID</dt>
                <dd className="font-mono text-xs truncate">{createdAdmin.id}</dd>
              </div>
            </dl>
          </div>

          <StatusNotice
            variant="info"
            title="Final Security Step"
            message="Remove ADMIN_BOOTSTRAP_SECRET from Google AI Studio -> Settings -> Secrets now that initialization is complete."
          />

          <Button to="/login" variant="primary" size="md" fullWidth>
            <span>Sign In to Admin Dashboard</span>
            <ArrowRight className="w-4 h-4" />
          </Button>
        </div>
      ) : bootstrapStatus?.adminExists ? (
        <div className="space-y-4">
          <div className="rounded-xl border border-[#E2EAE9] dark:border-[#30464C] bg-[#F1F8F7] dark:bg-[#1B3037] p-4 flex items-start gap-3">
            <Lock className="w-5 h-5 shrink-0 mt-0.5 text-[#087F8C] dark:text-[#54D6BE]" />
            <div className="space-y-1 text-xs sm:text-sm">
              <p className="font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                Bootstrap Permanently Disabled
              </p>
              <p className="text-[#25343A]/85 dark:text-[#A9BEC0] leading-relaxed">
                An EcoTrack administrator account already exists in PostgreSQL. Additional roles
                (Collection Partner, Recycler, or Admin) can only be assigned by a signed-in
                administrator via the Admin Dashboard.
              </p>
            </div>
          </div>

          <Button to="/login" variant="primary" size="md" fullWidth>
            <span>Continue to Sign In</span>
            <ArrowRight className="w-4 h-4" />
          </Button>
        </div>
      ) : !bootstrapStatus?.bootstrapSecretConfigured ? (
        <div className="space-y-4">
          <div className="rounded-xl border border-[#35B6A4]/35 dark:border-[#30464C] bg-[#F1F8F7] dark:bg-[#1B3037] p-4 flex items-start gap-3">
            <KeyRound className="w-5 h-5 shrink-0 mt-0.5 text-[#087F8C] dark:text-[#54D6BE]" />
            <div className="space-y-2 text-xs sm:text-sm text-[#25343A]/90 dark:text-[#A9BEC0]">
              <p className="font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                Initialization Secret Required
              </p>
              <p className="leading-relaxed">
                One-time admin bootstrap is currently disabled because{' '}
                <code className="font-mono text-xs px-1 py-0.5 rounded bg-white/80 dark:bg-[#16262C] text-[#123F46] dark:text-[#EAF3F3]">
                  ADMIN_BOOTSTRAP_SECRET
                </code>{' '}
                is not configured on the server.
              </p>
              <ol className="list-decimal list-inside space-y-1 pt-1">
                <li>Open Google AI Studio → Settings → Secrets.</li>
                <li>
                  Add <code className="font-mono text-xs">ADMIN_BOOTSTRAP_SECRET</code> with a
                  strong random value (at least 16 characters).
                </li>
                <li>Refresh this Preview and return here to create the single initial Admin.</li>
                <li>Remove <code className="font-mono text-xs">ADMIN_BOOTSTRAP_SECRET</code> after completion.</li>
              </ol>
            </div>
          </div>

          <Button type="button" variant="secondary" size="md" fullWidth onClick={() => loadStatus()}>
            <RefreshCw className="w-4 h-4" />
            <span>Re-check Bootstrap Status</span>
          </Button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div className="rounded-lg border border-[#35B6A4]/35 dark:border-[#30464C] bg-[#F1F8F7] dark:bg-[#1B3037] px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-[#123F46] dark:text-[#A9BEC0]">
            <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-[#087F8C] dark:text-[#54D6BE]" />
            <p className="leading-relaxed">
              This one-time setup creates the single initial Administrator account and permanently
              locks itself immediately afterward.
            </p>
          </div>

          {submitError && (
            <StatusNotice
              variant="error"
              title="Bootstrap Failed"
              message={submitError}
              onDismiss={() => setSubmitError(null)}
            />
          )}

          <InputField
            id="bootstrap-secret"
            label="One-Time Bootstrap Secret"
            type="password"
            placeholder="Matches ADMIN_BOOTSTRAP_SECRET in AI Studio Secrets"
            value={values.bootstrapSecret}
            onChange={(val) => handleChange('bootstrapSecret', val)}
            onBlur={() => handleBlur('bootstrapSecret')}
            error={errors.bootstrapSecret}
            required
            autoComplete="off"
          />

          <InputField
            id="bootstrap-fullname"
            label="Administrator Full Name"
            type="text"
            placeholder="e.g., Platform Administrator"
            value={values.fullName}
            onChange={(val) => handleChange('fullName', val)}
            onBlur={() => handleBlur('fullName')}
            error={errors.fullName || serverFieldErrors.fullName}
            required
            autoComplete="name"
          />

          <InputField
            id="bootstrap-email"
            label="Administrator Email Address"
            type="email"
            placeholder="admin@yourdomain.edu"
            value={values.email}
            onChange={(val) => handleChange('email', val)}
            onBlur={() => handleBlur('email')}
            error={errors.email || serverFieldErrors.email}
            required
            autoComplete="email"
          />

          <InputField
            id="bootstrap-password"
            label="Administrator Password"
            type="password"
            placeholder="Minimum 12 characters"
            value={values.password}
            onChange={(val) => handleChange('password', val)}
            onBlur={() => handleBlur('password')}
            error={errors.password || serverFieldErrors.password}
            required
            autoComplete="new-password"
          />

          <InputField
            id="bootstrap-confirm-password"
            label="Confirm Administrator Password"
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
              <span>{submitting ? 'Provisioning Administrator...' : 'Create Initial Admin Account'}</span>
            </Button>
          </div>
        </form>
      )}

      <div className="mt-6 text-center text-xs sm:text-sm text-[#25343A]/80 dark:text-[#A9BEC0]">
        Return to{' '}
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
