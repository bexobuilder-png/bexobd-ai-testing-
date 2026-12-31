import React, { useId, useRef } from 'react';
import { Search, SlidersHorizontal, X } from 'lucide-react';

export interface NeonSearchBarProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  id?: string;
  ariaLabel?: string;
  onSubmit?: () => void;
  onFilterClick?: () => void;
  filterActive?: boolean;
  filterTitle?: string;
  className?: string;
  containerClassName?: string;
  inputRef?: React.RefObject<HTMLInputElement | null>;
}

export default function NeonSearchBar({
  value,
  onChange,
  placeholder = 'ক্যাটাগরি বা পণ্য খুঁজুন...',
  id,
  ariaLabel = 'ক্যাটাগরি বা পণ্য খুঁজুন',
  onSubmit,
  onFilterClick,
  filterActive = false,
  filterTitle = 'ফিল্টার ও সাজানো',
  className = '',
  containerClassName = '',
  inputRef: externalInputRef,
}: NeonSearchBarProps) {
  const generatedId = useId();
  const inputId = id || generatedId;
  const internalRef = useRef<HTMLInputElement | null>(null);
  const resolvedRef = externalInputRef || internalRef;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (onSubmit) {
      onSubmit();
    } else {
      resolvedRef.current?.blur();
    }
  };

  const handleFilterButtonClick = () => {
    if (onFilterClick) {
      onFilterClick();
      return;
    }
    if (value.trim()) {
      onChange('');
      resolvedRef.current?.focus();
    } else {
      resolvedRef.current?.focus();
    }
  };

  return (
    <div className={`search-bar-container w-full ${className}`.trim()}>
      <form onSubmit={handleSubmit} className="w-full">
        <div className={`search-container w-full ${containerClassName}`.trim()}>
          <label htmlFor={inputId} className="sr-only">
            {ariaLabel}
          </label>

          <span className="search-icon" aria-hidden="true">
            <Search className="w-4 h-4" strokeWidth={1.5} />
          </span>

          <input
            ref={resolvedRef}
            id={inputId}
            type="search"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
            className="search-input min-w-0"
            autoComplete="off"
          />

          {value && (
            <button
              type="button"
              onClick={() => {
                onChange('');
                resolvedRef.current?.focus();
              }}
              aria-label="অনুসন্ধান মুছে ফেলুন"
              title="মুছে ফেলুন"
              className="shrink-0 w-8 h-8 rounded-lg text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center justify-center transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" strokeWidth={1.5} />
            </button>
          )}

          <button
            type="button"
            onClick={handleFilterButtonClick}
            aria-label={onFilterClick ? filterTitle : value ? 'অনুসন্ধান রিসেট করুন' : 'অনুসন্ধান ফোকাস করুন'}
            aria-pressed={onFilterClick ? filterActive : undefined}
            title={onFilterClick ? filterTitle : value ? 'অনুসন্ধান রিসেট করুন' : 'অনুসন্ধান করুন'}
            className={`filter-icon shrink-0 cursor-pointer ${
              filterActive ? '!border-[#c2410c] !text-[#c2410c] !bg-orange-50 dark:!bg-orange-950/30' : ''
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>
      </form>
    </div>
  );
}
