import { Link } from 'react-router-dom';

export default function Logo({ variant = 'dark', to = '/' }) {
  const textColor =
    variant === 'light' ? 'text-white' : 'text-[#123F46] dark:text-[#EAF3F3]';
  const accentColor =
    variant === 'light'
      ? 'text-[#35B6A4] dark:text-[#54D6BE]'
      : 'text-[#087F8C] dark:text-[#54D6BE]';

  return (
    <Link
      to={to}
      className={`text-xl font-bold tracking-tight whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#087F8C] dark:focus-visible:ring-[#54D6BE] rounded ${textColor}`}
    >
      Eco<span className={accentColor}>Track</span>
    </Link>
  );
}
