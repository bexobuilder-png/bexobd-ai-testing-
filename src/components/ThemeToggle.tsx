import { Moon, Sun } from 'lucide-react';
import { useTheme } from '../contexts/ThemeContext';

interface ThemeToggleProps {
  variant?: 'button' | 'switch' | 'compact';
  showLabel?: boolean;
  className?: string;
}

export default function ThemeToggle({
  variant = 'button',
  showLabel = false,
  className = '',
}: ThemeToggleProps) {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';

  if (variant === 'switch' || showLabel) {
    return (
      <button
        type="button"
        onClick={toggleTheme}
        role="switch"
        aria-checked={isDark}
        aria-label={isDark ? 'লাইট মোডে পরিবর্তন করুন' : 'ডার্ক মোডে পরিবর্তন করুন'}
        className={`inline-flex items-center justify-between gap-3 min-h-[44px] px-3 py-2 rounded-[10px] border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 hover:border-zinc-300 dark:hover:border-zinc-700 text-zinc-800 dark:text-zinc-200 transition-colors cursor-pointer ${className}`.trim()}
      >
        <span className="flex items-center gap-2 text-xs font-medium">
          {isDark ? (
            <Moon className="w-4 h-4 text-zinc-400" strokeWidth={1.5} />
          ) : (
            <Sun className="w-4 h-4 text-[#c2410c]" strokeWidth={1.5} />
          )}
          <span>{isDark ? 'ডার্ক মোড' : 'লাইট মোড'}</span>
        </span>
        <span
          className={`w-9 h-5 rounded-full p-0.5 transition-colors flex items-center ${
            isDark ? 'bg-[#c2410c] justify-end' : 'bg-zinc-300 justify-start'
          }`}
          aria-hidden="true"
        >
          <span className="w-4 h-4 rounded-full bg-white shadow-xs" />
        </span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={toggleTheme}
      title={isDark ? 'লাইট মোডে পরিবর্তন করুন' : 'ডার্ক মোডে পরিবর্তন করুন'}
      aria-label={isDark ? 'লাইট মোডে পরিবর্তন করুন' : 'ডার্ক মোডে পরিবর্তন করুন'}
      className={`inline-flex items-center justify-center w-10 h-10 min-w-[40px] min-h-[40px] rounded-[10px] border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c] ${className}`.trim()}
    >
      {isDark ? (
        <Sun className="w-4 h-4" strokeWidth={1.5} />
      ) : (
        <Moon className="w-4 h-4" strokeWidth={1.5} />
      )}
    </button>
  );
}
