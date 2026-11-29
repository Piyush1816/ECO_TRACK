export default function Card({ children, className = '', padding = 'p-6' }) {
  return (
    <div
      className={`bg-white dark:bg-[#1B3037] border border-[#E2EAE9] dark:border-[#30464C] rounded-xl transition-colors duration-150 ${padding} ${className}`}
    >
      {children}
    </div>
  );
}
