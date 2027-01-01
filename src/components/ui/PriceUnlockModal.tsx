import { useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Lock, LogIn, UserPlus, X } from 'lucide-react';
import { buildProductPath } from '../../lib/productSlug';
import { getThumbnailProductImageUrl, handleHdImageError } from '../../lib/imageOptimizer';
import {
  buildAuthPathWithUnlockRedirect,
  savePendingUnlockRedirect,
} from '../../lib/unlockRedirect';
import LockedPriceTag from './LockedPriceTag';
import { GlassButton } from '@/components/liquid-glass';

export interface UnlockTargetProduct {
  id: string;
  name: string;
  image_url?: string;
}

interface PriceUnlockModalProps {
  product: UnlockTargetProduct | null;
  onClose: () => void;
  showViewDetailsLink?: boolean;
}

export default function PriceUnlockModal({
  product,
  onClose,
  showViewDetailsLink = true,
}: PriceUnlockModalProps) {
  const navigate = useNavigate();

  useEffect(() => {
    if (!product) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [product, onClose]);

  if (!product) return null;

  const dashboardProductPath = buildProductPath({ id: product.id, name: product.name }, true);
  const publicProductPath = buildProductPath({ id: product.id, name: product.name }, false);
  const thumbUrl = product.image_url ? getThumbnailProductImageUrl(product.image_url, 240) : '';

  const loginUrl = buildAuthPathWithUnlockRedirect('/login', dashboardProductPath, true);
  const registerUrl = buildAuthPathWithUnlockRedirect('/register', dashboardProductPath, true);

  const handleAuthNavigate = (targetUrl: string) => {
    savePendingUnlockRedirect(dashboardProductPath);
    onClose();
    navigate(targetUrl);
  };

  return (
    <div
      className="fixed inset-0 z-[100] bg-zinc-950/65 flex items-center justify-center p-3.5 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="price-unlock-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-xl overflow-hidden text-left"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Header */}
        <div className="relative px-4 sm:px-5 pt-4 pb-3 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-[10px] bg-orange-50 dark:bg-orange-950/40 text-[#c2410c] dark:text-orange-400 flex items-center justify-center shrink-0 border border-orange-200 dark:border-orange-900/50">
              <Lock className="w-4 h-4" strokeWidth={1.5} />
            </div>
            <div className="min-w-0">
              <h2
                id="price-unlock-modal-title"
                className="text-sm sm:text-base font-bold text-zinc-900 dark:text-zinc-100 leading-tight"
              >
                রিসেলার পাইকারি দাম আনলক করুন
              </h2>
              <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 truncate">
                লগইন করলেই সরাসরি এই পণ্যের আসল দাম দেখা যাবে
              </p>
            </div>
          </div>
          <GlassButton
            type="button"
            onClick={onClose}
            aria-label="বন্ধ করুন"
            className="w-8 h-8 rounded-[8px] border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-700 text-zinc-600 dark:text-zinc-300 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
           size="sm" material="tinted" tint={0.5}>
            <X className="w-4 h-4" strokeWidth={1.5} />
          </GlassButton>
        </div>

        <div className="p-4 sm:p-5 space-y-4">
          {/* Selected Product Preview Row (Real product data only) */}
          <div className="flex items-center gap-3 p-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
            {thumbUrl && (
              <div className="w-14 h-14 rounded-lg overflow-hidden bg-zinc-200 dark:bg-zinc-800 shrink-0 relative">
                <img
                  src={thumbUrl}
                  alt={product.name}
                  referrerPolicy="no-referrer"
                  onError={handleHdImageError}
                  className="w-full h-full object-cover blur-[1.5px] scale-105 select-none pointer-events-none"
                />
                <span className="absolute inset-0 flex items-center justify-center bg-zinc-950/25">
                  <Lock className="w-3.5 h-3.5 text-white" strokeWidth={1.5} />
                </span>
              </div>
            )}
            <div className="min-w-0 flex-1 space-y-1">
              <p className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-zinc-100 line-clamp-2 leading-snug">
                {product.name}
              </p>
              <div className="flex items-center gap-2 flex-wrap">
                <LockedPriceTag size="detail-row" />
                <span className="text-[10.5px] font-semibold text-[#c2410c] dark:text-orange-400">
                  রিসেলার অ্যাকাউন্টে আনলক
                </span>
              </div>
            </div>
          </div>

          {/* Clear Unlock Benefits */}
          <div className="space-y-1.5 text-xs text-zinc-700 dark:text-zinc-300">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" strokeWidth={1.5} />
              <span>প্রতিটি পণ্যের আসল পাইকারি ও সাজেস্টেড বিক্রয়মূল্য দেখতে পারবেন</span>
            </div>
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" strokeWidth={1.5} />
              <span>ওয়াটারমার্কমুক্ত HD ছবি ডাউনলোড ও ১-ক্লিকে বিবরণ কপি সুবিধা</span>
            </div>
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" strokeWidth={1.5} />
              <span>লগইন সম্পন্ন হওয়া মাত্রই সরাসরি এই প্রোডাক্টে ফিরে আসবেন</span>
            </div>
          </div>

          {/* Primary Actions */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
            <GlassButton
              type="button"
              onClick={() => handleAuthNavigate(loginUrl)}
              className="w-full py-2.5 px-4 rounded-[10px] border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-zinc-900 dark:text-zinc-100 font-semibold text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer transition-colors"
             material="tinted" tint={0.5}>
              <LogIn className="w-4 h-4 shrink-0" strokeWidth={1.5} />
              <span>লগইন করে দাম দেখুন</span>
            </GlassButton>
            <GlassButton
              type="button"
              onClick={() => handleAuthNavigate(registerUrl)}
              className="w-full py-2.5 px-4 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer transition-colors"
             material="tinted" tint={0.5}>
              <UserPlus className="w-4 h-4 shrink-0" strokeWidth={1.5} />
              <span>ফ্রি রেজিস্ট্রেশন করুন</span>
            </GlassButton>
          </div>

          {showViewDetailsLink && (
            <div className="pt-1 border-t border-zinc-200 dark:border-zinc-800 text-center">
              <Link
                to={publicProductPath}
                onClick={onClose}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#c2410c] dark:text-orange-400 hover:underline py-1"
              >
                <span>আগে পণ্যের বিবরণ ও ছবি দেখুন</span>
                <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.5} />
              </Link>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
