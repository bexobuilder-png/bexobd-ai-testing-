import React, { useId } from 'react';

export interface FavoriteHeartCheckboxProps {
  checked: boolean;
  onToggle: (e?: React.SyntheticEvent) => void;
  ariaLabel?: string;
  title?: string;
  size?: 'xs' | 'sm' | 'md';
  className?: string;
}

/**
 * Plastic Moth 91 — Heart Checkbox (Favorites)
 * Animated outline -> pink fill + celebrate burst.
 */
export default function FavoriteHeartCheckbox({
  checked,
  onToggle,
  ariaLabel,
  title,
  size = 'sm',
  className = '',
}: FavoriteHeartCheckboxProps) {
  const checkboxId = useId();
  const label =
    ariaLabel ||
    (checked ? 'ফেভারিট থেকে সরান' : 'ফেভারিট তালিকায় যুক্ত করুন');

  const sizeClass =
    size === 'xs'
      ? 'heart-container--xs'
      : size === 'sm'
      ? 'heart-container--sm'
      : '';

  return (
    <div
      className={`heart-container ${sizeClass} ${className}`.trim()}
      title={title || label}
      onClick={(e) => {
        e.stopPropagation();
      }}
    >
      <input
        id={checkboxId}
        type="checkbox"
        className="checkbox"
        checked={checked}
        onChange={(e) => {
          e.stopPropagation();
          onToggle(e);
        }}
        onClick={(e) => {
          e.stopPropagation();
        }}
        aria-label={label}
      />
      <div className="svg-container" aria-hidden="true">
        <svg viewBox="0 0 24 24" className="svg-outline" xmlns="http://www.w3.org/2000/svg">
          <path d="M17.5,1.917a6.4,6.4,0,0,0-5.5,3.3,6.4,6.4,0,0,0-5.5-3.3A6.8,6.8,0,0,0,0,8.967c0,4.547,4.786,9.513,8.8,12.88a4.974,4.974,0,0,0,6.4,0C19.214,18.48,24,13.514,24,8.967A6.8,6.8,0,0,0,17.5,1.917Zm-3.585,18.4a2.973,2.973,0,0,1-3.83,0C4.947,16.006,2,11.87,2,8.967a4.8,4.8,0,0,1,4.5-5.05A4.8,4.8,0,0,1,11,8.967a1,1,0,0,0,2,0,4.8,4.8,0,0,1,4.5-5.05A4.8,4.8,0,0,1,22,8.967C22,11.87,19.053,16.006,13.915,20.313Z" />
        </svg>
        <svg viewBox="0 0 24 24" className="svg-filled" xmlns="http://www.w3.org/2000/svg">
          <path d="M17.5,1.917a6.4,6.4,0,0,0-5.5,3.3,6.4,6.4,0,0,0-5.5-3.3A6.8,6.8,0,0,0,0,8.967c0,4.547,4.786,9.513,8.8,12.88a4.974,4.974,0,0,0,6.4,0C19.214,18.48,24,13.514,24,8.967A6.8,6.8,0,0,0,17.5,1.917Z" />
        </svg>
        <svg className="svg-celebrate" width="100" height="100" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
          <polygon points="10,10 20,20" />
          <polygon points="10,50 20,50" />
          <polygon points="20,80 30,70" />
          <polygon points="90,10 80,20" />
          <polygon points="90,50 80,50" />
          <polygon points="80,80 70,70" />
        </svg>
      </div>
    </div>
  );
}
