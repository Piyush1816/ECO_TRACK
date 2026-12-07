import { Link } from 'react-router-dom';

export default function Button({
  children,
  variant = 'primary',
  size = 'md',
  to,
  type = 'button',
  onClick,
  disabled = false,
  className = '',
  fullWidth = false,
}) {
  const baseClasses =
    'inline-flex items-center justify-center gap-2 font-medium rounded-lg transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#087F8C] dark:focus-visible:ring-[#54D6BE] focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#101B20] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer';

  const variantClasses = {
    primary:
      'bg-[#087F8C] text-white hover:bg-[#123F46] dark:bg-[#19A7A0] dark:text-[#0B171B] dark:font-semibold dark:hover:bg-[#54D6BE]',
    deep:
      'bg-[#123F46] text-white hover:bg-[#087F8C] dark:bg-[#19A7A0] dark:text-[#0B171B] dark:font-semibold dark:hover:bg-[#54D6BE]',
    mint:
      'bg-[#35B6A4] text-[#123F46] font-semibold hover:bg-[#2da392] dark:bg-[#54D6BE] dark:text-[#101B20] dark:hover:bg-[#41c4ac]',
    secondary:
      'bg-white text-[#123F46] border border-[#E2EAE9] hover:border-[#087F8C] hover:bg-[#F1F8F7] dark:bg-[#1B3037] dark:text-[#EAF3F3] dark:border-[#30464C] dark:hover:border-[#54D6BE] dark:hover:bg-[#16262C]',
    ghost:
      'bg-transparent text-[#25343A] hover:bg-[#E2EAE9]/60 hover:text-[#123F46] dark:text-[#A9BEC0] dark:hover:bg-[#1B3037] dark:hover:text-[#EAF3F3]',
    danger:
      'bg-red-700 text-white hover:bg-red-800 dark:bg-red-600 dark:text-white dark:hover:bg-red-500',
  };

  const sizeClasses = {
    sm: 'px-3.5 py-1.5 text-xs min-h-[36px]',
    md: 'px-4 py-2.5 text-sm min-h-[42px]',
    lg: 'px-6 py-3 text-sm sm:text-base min-h-[46px]',
  };

  const widthClass = fullWidth ? 'w-full' : '';
  const combinedClasses = `${baseClasses} ${variantClasses[variant] || variantClasses.primary} ${sizeClasses[size] || sizeClasses.md} ${widthClass} ${className}`;

  if (to) {
    return (
      <Link to={to} className={combinedClasses} onClick={onClick}>
        {children}
      </Link>
    );
  }

  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={combinedClasses}
    >
      {children}
    </button>
  );
}
