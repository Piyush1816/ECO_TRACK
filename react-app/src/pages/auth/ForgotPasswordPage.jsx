import { Link } from 'react-router-dom';
import { ArrowLeft, Info } from 'lucide-react';
import AuthLayout from '../../components/layout/AuthLayout';
import Button from '../../components/ui/Button';

/**
 * Backend Stages 1-7 do not include a password-reset / email-token endpoint.
 * Per security and honesty rules, do NOT simulate a fake password reset.
 */
export default function ForgotPasswordPage() {
  return (
    <AuthLayout
      title="Password recovery"
      subtitle="Account recovery support for EcoTrack users."
    >
      <div className="space-y-5">
        <div
          role="status"
          className="p-4 rounded-xl bg-[#F1F8F7] dark:bg-[#16262C] border border-[#087F8C]/30 dark:border-[#30464C] text-xs text-[#25343A] dark:text-[#EAF3F3] space-y-2"
        >
          <div className="flex items-start gap-2.5">
            <Info className="w-4 h-4 text-[#087F8C] dark:text-[#54D6BE] shrink-0 mt-0.5" />
            <div className="space-y-1.5">
              <p className="font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                Self-Service Password Reset Not Yet Enabled
              </p>
              <p className="text-[#25343A]/80 dark:text-[#A9BEC0] leading-relaxed">
                The current EcoTrack backend API does not yet expose an email-based
                password recovery endpoint. To avoid misleading confirmations, no reset
                email is simulated here.
              </p>
              <p className="text-[#25343A]/80 dark:text-[#A9BEC0] leading-relaxed">
                If you cannot access your account, please contact your EcoTrack platform
                administrator for account assistance.
              </p>
            </div>
          </div>
        </div>

        <Button to="/login" variant="primary" size="md" fullWidth>
          <ArrowLeft className="w-4 h-4" />
          <span>Return to Sign In</span>
        </Button>
      </div>

      <div className="mt-6 text-center text-xs sm:text-sm text-[#25343A]/80 dark:text-[#A9BEC0]">
        Need a new Citizen account?{' '}
        <Link
          to="/register"
          className="font-semibold text-[#087F8C] dark:text-[#54D6BE] hover:text-[#123F46] dark:hover:text-[#EAF3F3] underline-offset-2 hover:underline"
        >
          Create account
        </Link>
      </div>
    </AuthLayout>
  );
}
