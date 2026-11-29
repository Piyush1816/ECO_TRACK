import { useState } from 'react';
import { Eye, EyeOff, AlertCircle } from 'lucide-react';

export default function InputField({
  id,
  label,
  type = 'text',
  value,
  onChange,
  onBlur,
  placeholder,
  error,
  helperText,
  required = false,
  autoComplete,
}) {
  const [showPassword, setShowPassword] = useState(false);
  const isPasswordField = type === 'password';
  const resolvedType = isPasswordField ? (showPassword ? 'text' : 'password') : type;

  return (
    <div className="w-full">
      {label && (
        <label
          htmlFor={id}
          className="block text-sm font-medium text-[#123F46] dark:text-[#EAF3F3] mb-1.5"
        >
          {label}
          {required && (
            <span className="text-[#087F8C] dark:text-[#54D6BE] ml-0.5">*</span>
          )}
        </label>
      )}
      <div className="relative">
        <input
          id={id}
          name={id}
          type={resolvedType}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
          placeholder={placeholder}
          autoComplete={autoComplete}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : undefined}
          className={`w-full px-3.5 py-2.5 text-sm bg-white dark:bg-[#16262C] text-[#25343A] dark:text-[#EAF3F3] rounded-lg border transition-colors duration-150 placeholder:text-[#25343A]/45 dark:placeholder:text-[#A9BEC0]/55 focus:outline-none focus:ring-2 ${
            error
              ? 'border-red-600 dark:border-red-400 focus:ring-red-600/20 dark:focus:ring-red-400/25 focus:border-red-600 dark:focus:border-red-400'
              : 'border-[#E2EAE9] dark:border-[#30464C] focus:border-[#087F8C] dark:focus:border-[#54D6BE] focus:ring-[#087F8C]/20 dark:focus:ring-[#54D6BE]/25'
          } ${isPasswordField ? 'pr-11' : ''}`}
        />
        {isPasswordField && (
          <button
            type="button"
            onClick={() => setShowPassword((prev) => !prev)}
            aria-label={showPassword ? 'Hide password' : 'Show password'}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-[#25343A]/60 dark:text-[#A9BEC0] hover:text-[#123F46] dark:hover:text-[#EAF3F3] rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#087F8C] dark:focus-visible:ring-[#54D6BE] cursor-pointer"
          >
            {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
        )}
      </div>
      {error && (
        <p
          id={`${id}-error`}
          className="mt-1.5 flex items-center gap-1.5 text-xs text-red-700 dark:text-red-400 font-medium"
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{error}</span>
        </p>
      )}
      {!error && helperText && (
        <p className="mt-1.5 text-xs text-[#25343A]/65 dark:text-[#A9BEC0]">
          {helperText}
        </p>
      )}
    </div>
  );
}
