import React, { useEffect } from 'react';
import { X, Download, ZoomIn } from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass';

interface SupportImageLightboxProps {
  isOpen: boolean;
  imageUrl: string;
  imageName?: string;
  onClose: () => void;
}

export default function SupportImageLightbox({
  isOpen,
  imageUrl,
  imageName = 'সংযুক্তি',
  onClose,
}: SupportImageLightboxProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !imageUrl) return null;

  return (
    <div
      className="fixed inset-0 z-[120] bg-zinc-950/90 flex flex-col items-center justify-center p-3 sm:p-6"
      onClick={onClose}
    >
      {/* Top action bar */}
      <div
        className="w-full max-w-4xl flex items-center justify-between pb-3 text-white px-2"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 min-w-0 pr-2">
          <ZoomIn className="w-4 h-4 text-orange-400 shrink-0" strokeWidth={1.5} />
          <span className="text-xs sm:text-sm font-semibold truncate text-zinc-200">
            {imageName}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <a
            href={imageUrl}
            download={imageName}
            target="_blank"
            rel="noopener noreferrer"
            className="p-2 rounded-[10px] bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer text-xs flex items-center gap-1 font-medium"
            title="ডাউনলোড করুন"
          >
            <Download className="w-4 h-4" strokeWidth={1.5} />
            <span className="hidden sm:inline">ডাউনলোড</span>
          </a>

          <GlassButton
            onClick={onClose}
            className="p-2 rounded-[10px] bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
            title="বন্ধ করুন"
           material="tinted" tint={0.5}>
            <X className="w-5 h-5" strokeWidth={1.5} />
          </GlassButton>
        </div>
      </div>

      {/* Main image container */}
      <div
        className="relative max-w-4xl max-h-[82vh] overflow-hidden rounded-2xl bg-black/40 flex items-center justify-center border border-white/10 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <img
          src={imageUrl}
          alt={imageName}
          className="max-h-[80vh] max-w-full object-contain select-none"
        />
      </div>
    </div>
  );
}
