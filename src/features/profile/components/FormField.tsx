import React, { forwardRef } from 'react';
import { AlertCircle } from 'lucide-react';

interface FormFieldProps
  extends React.InputHTMLAttributes<
    HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
  > {
  label: string;
  error?: string;
  helperText?: string;
  icon?: React.ReactNode;
  as?: 'input' | 'textarea' | 'select';
  children?: React.ReactNode;
  rows?: number;
}

export const FormField = forwardRef<any, FormFieldProps>(
  (
    {
      label,
      error,
      helperText,
      icon,
      required,
      as = 'input',
      className = '',
      children,
      id,
      rows = 3,
      ...rest
    },
    ref
  ) => {
    const inputId = id || `field_${label.replace(/\s+/g, '_').toLowerCase()}`;

    const baseControlClasses = `
      w-full px-3.5 bg-zinc-50 dark:bg-zinc-900
      border rounded-[10px] transition-colors ${
        error
          ? 'border-rose-500 focus:border-rose-500 focus:ring-1 focus:ring-rose-500/20'
          : 'border-zinc-200 dark:border-zinc-800 focus:border-[#c2410c] dark:focus:border-[#c2410c] focus:bg-white dark:focus:bg-zinc-950'
      } 
      text-xs sm:text-sm font-medium text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500
      focus:outline-none disabled:bg-zinc-100 dark:disabled:bg-zinc-800 disabled:cursor-not-allowed
      ${icon ? 'pl-10' : ''}
    `;

    return (
      <div className="space-y-1.5 w-full">
        {/* Label */}
        <label
          htmlFor={inputId}
          className="flex items-center justify-between text-xs sm:text-sm font-semibold text-zinc-800 dark:text-zinc-200"
        >
          <span>
            {label}
            {required && <span className="text-rose-500 ml-1 font-bold">*</span>}
          </span>
        </label>

        {/* Control */}
        <div className="relative">
          {icon && (
            <div
              className={`absolute left-3.5 text-zinc-400 dark:text-zinc-500 pointer-events-none ${
                as === 'textarea' ? 'top-3.5' : 'top-1/2 -translate-y-1/2'
              }`}
            >
              {icon}
            </div>
          )}

          {as === 'textarea' ? (
            <textarea
              id={inputId}
              ref={ref}
              rows={rows}
              className={`${baseControlClasses} py-3 resize-none ${className}`}
              aria-invalid={Boolean(error)}
              {...(rest as React.TextareaHTMLAttributes<HTMLTextAreaElement>)}
            />
          ) : as === 'select' ? (
            <select
              id={inputId}
              ref={ref}
              className={`${baseControlClasses} h-11 py-2 appearance-none cursor-pointer ${className}`}
              aria-invalid={Boolean(error)}
              {...(rest as React.SelectHTMLAttributes<HTMLSelectElement>)}
            >
              {children}
            </select>
          ) : (
            <input
              id={inputId}
              ref={ref}
              className={`${baseControlClasses} h-11 ${className}`}
              aria-invalid={Boolean(error)}
              {...(rest as React.InputHTMLAttributes<HTMLInputElement>)}
            />
          )}
        </div>

        {/* Helper or Error message */}
        {error ? (
          <p className="flex items-center gap-1 text-[11px] sm:text-xs text-rose-600 dark:text-rose-400 font-medium pt-0.5">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
            <span>{error}</span>
          </p>
        ) : helperText ? (
          <p className="text-[11px] text-zinc-500 dark:text-zinc-400 pt-0.5">
            {helperText}
          </p>
        ) : null}
      </div>
    );
  }
);

FormField.displayName = 'FormField';
