import { Moon, Sun } from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass';
import { Switch } from '@/components/liquid-glass/controls/Switch';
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
      <div className={`inline-flex items-center gap-2 ${className}`.trim()}>
        {isDark ? (
          <Moon className="w-4 h-4 shrink-0 text-zinc-400" strokeWidth={1.5} aria-hidden="true" />
        ) : (
          <Sun className="w-4 h-4 shrink-0 text-[#c2410c]" strokeWidth={1.5} aria-hidden="true" />
        )}
        <Switch
          checked={isDark}
          onChange={toggleTheme}
          label={isDark ? 'ডার্ক মোড' : 'লাইট মোড'}
          labelSide="left"
          color="#c2410c"
          size="sm"
        />
      </div>
    );
  }

  return (
    <GlassButton
      type="button"
      onClick={toggleTheme}
      title={isDark ? 'লাইট মোডে পরিবর্তন করুন' : 'ডার্ক মোডে পরিবর্তন করুন'}
      aria-label={isDark ? 'লাইট মোডে পরিবর্তন করুন' : 'ডার্ক মোডে পরিবর্তন করুন'}
      size="md"
      material="tinted"
      icon={isDark ? <Sun /> : <Moon />}
      className={`w-10 !px-0 bg-white/60 dark:bg-zinc-900/60 text-zinc-700 dark:text-zinc-200 ${className}`.trim()}
     tint={0.5}/>
  );
}
