import { useState } from 'react';
import {
  Boxes,
  Copy,
  DollarSign,
  Edit3,
  Package,
  Sparkles,
  Tag,
  X,
} from 'lucide-react';
import { AdminProductItem } from '../../../lib/productsService';
import { toBengaliNumber } from '../../../data/categoryCatalog';
import { getHdProductImageUrl, getThumbnailProductImageUrl, handleHdImageError } from '../../../lib/imageOptimizer';
import type { BulkFlagsPatch, BulkPriceMode, BulkPriceTarget } from './adminProductService';
import { GlassButton } from '@/components/liquid-glass';

export type BulkEditDialogType = 'flags' | 'pricing' | 'stock' | null;

export function BulkFlagsDialog({
  selectedCount,
  scopeSummary,
  isSubmitting,
  onClose,
  onConfirm,
}: {
  selectedCount: number;
  scopeSummary?: string;
  isSubmitting: boolean;
  onClose: () => void;
  onConfirm: (patch: BulkFlagsPatch) => Promise<void>;
}) {
  const [isNew, setIsNew] = useState<'keep' | 'on' | 'off'>('keep');
  const [isBoosting, setIsBoosting] = useState<'keep' | 'on' | 'off'>('keep');
  const [isTopSelling, setIsTopSelling] = useState<'keep' | 'on' | 'off'>('keep');
  const [isVerified, setIsVerified] = useState<'keep' | 'on' | 'off'>('keep');

  const rows: Array<{
    key: string;
    label: string;
    value: 'keep' | 'on' | 'off';
    onChange: (v: 'keep' | 'on' | 'off') => void;
  }> = [
    { key: 'is_new', label: 'নতুন পোস্ট (is_new)', value: isNew, onChange: setIsNew },
    { key: 'is_boosting', label: 'বুস্টিং (is_boosting)', value: isBoosting, onChange: setIsBoosting },
    { key: 'is_top_selling', label: 'টপ সেলিং (is_top_selling)', value: isTopSelling, onChange: setIsTopSelling },
    { key: 'is_verified', label: 'ভেরিফায়েড (is_verified)', value: isVerified, onChange: setIsVerified },
  ];

  const handleApply = async () => {
    const patch: BulkFlagsPatch = {};
    if (isNew !== 'keep') patch.is_new = isNew === 'on';
    if (isBoosting !== 'keep') patch.is_boosting = isBoosting === 'on';
    if (isTopSelling !== 'keep') patch.is_top_selling = isTopSelling === 'on';
    if (isVerified !== 'keep') patch.is_verified = isVerified === 'on';
    if (Object.keys(patch).length === 0) {
      onClose();
      return;
    }
    await onConfirm(patch);
  };

  return (
    <div className="fixed inset-0 z-[95] bg-zinc-950/55 flex items-center justify-center p-4">
      <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-2xl w-full max-w-md shadow-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#c2410c]" />
            <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
              বাল্ক ফ্ল্যাগ আপডেট ({toBengaliNumber(selectedCount)} টি)
            </h3>
          </div>
          <GlassButton
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
           tint={0.5}>
            <X className="w-4 h-4" />
          </GlassButton>
        </div>

        <div className="p-5 space-y-3 text-xs">
          {scopeSummary && (
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              স্কোপ: {scopeSummary}
            </p>
          )}
          {rows.map((row) => (
            <div
              key={row.key}
              className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
            >
              <span className="font-semibold text-zinc-800 dark:text-zinc-200">{row.label}</span>
              <div className="flex items-center gap-1 bg-white dark:bg-zinc-950 p-0.5 rounded-lg border border-zinc-200 dark:border-zinc-700">
                {(['keep', 'on', 'off'] as const).map((opt) => (
                  <GlassButton
                    key={opt}
                    type="button"
                    onClick={() => row.onChange(opt)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer transition-colors ${
                      row.value === opt
                        ? opt === 'on'
                          ? 'bg-emerald-600 text-white'
                          : opt === 'off'
                          ? 'bg-rose-600 text-white'
                          : 'bg-zinc-800 dark:bg-zinc-200 text-white dark:text-zinc-900'
                        : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                    }`}
                   material="tinted" tint={0.5}>
                    {opt === 'keep' ? 'অপরিবর্তিত' : opt === 'on' ? 'চালু' : 'বন্ধ'}
                  </GlassButton>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="px-5 py-3.5 border-t border-zinc-200 dark:border-zinc-800 flex items-center justify-end gap-2">
          <GlassButton
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            className="min-h-[40px] px-4 rounded-[10px] border border-zinc-200 dark:border-zinc-700 text-xs font-semibold text-zinc-700 dark:text-zinc-300 cursor-pointer"
           tint={0.5}>
            বাতিল
          </GlassButton>
          <GlassButton
            type="button"
            disabled={isSubmitting}
            onClick={handleApply}
            className="min-h-[40px] px-4 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
           material="tinted" tint={0.5}>
            {isSubmitting ? 'আপডেট হচ্ছে...' : 'প্রয়োগ করুন'}
          </GlassButton>
        </div>
      </div>
    </div>
  );
}

export function BulkPricingDialog({
  selectedCount,
  scopeSummary,
  isSubmitting,
  onClose,
  onConfirm,
}: {
  selectedCount: number;
  scopeSummary?: string;
  isSubmitting: boolean;
  onClose: () => void;
  onConfirm: (opts: {
    target: BulkPriceTarget;
    mode: BulkPriceMode;
    value: number;
    roundEnding?: number | null;
  }) => Promise<void>;
}) {
  const [target, setTarget] = useState<BulkPriceTarget>('reseller_price');
  const [mode, setMode] = useState<BulkPriceMode>('percent');
  const [valueInput, setValueInput] = useState('-10');
  const [roundEnding, setRoundEnding] = useState<string>('none');

  const parsedVal = Number(valueInput);
  const parsedRound = roundEnding === 'none' ? 99 : Number(roundEnding);
  const validationError =
    mode === 'set'
      ? !valueInput.trim() || !Number.isFinite(parsedVal) || parsedVal <= 0 || parsedVal > 10_000_000
        ? 'নির্দিষ্ট দাম অবশ্যই ০-এর বেশি এবং ১,০০,০০,০০০-এর মধ্যে হতে হবে।'
        : null
      : mode === 'percent'
        ? !valueInput.trim() || !Number.isFinite(parsedVal) || parsedVal <= -100 || parsedVal > 10_000
          ? 'শতাংশ মান অবশ্যই -99% থেকে +10,000%-এর মধ্যে হতে হবে।'
          : null
        : !Number.isFinite(parsedRound) || parsedRound < 0 || parsedRound > 99
          ? 'রাউন্ড এন্ডিং ০ থেকে ৯৯-এর মধ্যে হতে হবে।'
          : null;

  const handleModeChange = (nextMode: BulkPriceMode) => {
    setMode(nextMode);
    if (nextMode !== 'round') {
      setRoundEnding('none');
    } else if (roundEnding === 'none') {
      setRoundEnding('99');
    }
  };

  const handleApply = async () => {
    if (validationError) return;
    await onConfirm({
      target,
      mode,
      value: mode === 'round' ? 0 : parsedVal,
      roundEnding: mode === 'round' ? (roundEnding === 'none' ? 99 : Number(roundEnding)) : null,
    });
  };

  return (
    <div className="fixed inset-0 z-[95] bg-zinc-950/55 flex items-center justify-center p-4">
      <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-2xl w-full max-w-md shadow-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <DollarSign className="w-4 h-4 text-[#c2410c]" />
            <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
              বাল্ক দাম আপডেট ({toBengaliNumber(selectedCount)} টি)
            </h3>
          </div>
          <GlassButton
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
           tint={0.5}>
            <X className="w-4 h-4" />
          </GlassButton>
        </div>

        <div className="p-5 space-y-4 text-xs">
          {scopeSummary && (
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">স্কোপ: {scopeSummary}</p>
          )}

          <div className="space-y-1.5">
            <label className="font-semibold text-zinc-800 dark:text-zinc-200 block">কোন দাম পরিবর্তন করবেন?</label>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'reseller_price', label: 'রিসেলার দাম' },
                  { id: 'regular_price', label: 'রেগুলার MRP' },
                  { id: 'both', label: 'উভয় দাম' },
                ] as const
              ).map((opt) => (
                <GlassButton
                  key={opt.id}
                  type="button"
                  onClick={() => setTarget(opt.id)}
                  className={`min-h-[38px] rounded-[10px] border font-semibold cursor-pointer transition-colors ${
                    target === opt.id
                      ? 'bg-[#c2410c] text-white border-[#c2410c]'
                      : 'bg-zinc-50 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300'
                  }`}
                 material="tinted" tint={0.5}>
                  {opt.label}
                </GlassButton>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="font-semibold text-zinc-800 dark:text-zinc-200 block">পদ্ধতি</label>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'percent', label: 'শতাংশ (±%)' },
                  { id: 'set', label: 'নির্দিষ্ট দাম' },
                  { id: 'round', label: 'রাউন্ড এন্ডিং' },
                ] as const
              ).map((opt) => (
                <GlassButton
                  key={opt.id}
                  type="button"
                  onClick={() => handleModeChange(opt.id)}
                  className={`min-h-[38px] rounded-[10px] border font-semibold cursor-pointer transition-colors ${
                    mode === opt.id
                      ? 'bg-[#104b98] text-white border-[#104b98]'
                      : 'bg-zinc-50 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300'
                  }`}
                 material="tinted" tint={0.5}>
                  {opt.label}
                </GlassButton>
              ))}
            </div>
          </div>

          {mode !== 'round' ? (
            <div className="space-y-1.5">
              <label className="font-semibold text-zinc-800 dark:text-zinc-200 block">
                {mode === 'percent' ? 'শতাংশ মান (যেমন: -10 বা 15)' : 'নতুন দাম (৳)'}
              </label>
              <input
                type="number"
                value={valueInput}
                onChange={(e) => setValueInput(e.target.value)}
                min={mode === 'set' ? 1 : -99}
                className={`w-full h-10 px-3 rounded-[10px] border bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 font-mono text-sm focus:outline-none ${
                  validationError
                    ? 'border-rose-500 focus:border-rose-500'
                    : 'border-zinc-300 dark:border-zinc-700 focus:border-[#c2410c]'
                }`}
                placeholder={mode === 'percent' ? '-10' : '450'}
              />
              {validationError && (
                <p className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                  {validationError}
                </p>
              )}
              {mode === 'percent' && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {['-20', '-10', '-5', '+5', '+10', '+15'].map((preset) => (
                    <GlassButton
                      key={preset}
                      type="button"
                      onClick={() => setValueInput(preset)}
                      className="px-2.5 py-1 rounded-md border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 text-[11px] font-mono font-semibold text-zinc-700 dark:text-zinc-300 hover:border-[#c2410c] cursor-pointer"
                     material="tinted" tint={0.5}>
                      {preset}%
                    </GlassButton>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-1.5">
              <label className="font-semibold text-zinc-800 dark:text-zinc-200 block">
                রাউন্ড এন্ডিং
              </label>
              <select
                value={roundEnding === 'none' ? '99' : roundEnding}
                onChange={(e) => setRoundEnding(e.target.value)}
                className="w-full h-10 px-3 rounded-[10px] border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 text-xs focus:outline-none focus:border-[#c2410c]"
              >
                <option value="99">শেষে 99 (যেমন: 499)</option>
                <option value="90">শেষে 90 (যেমন: 490)</option>
                <option value="50">শেষে 50 (যেমন: 450)</option>
                <option value="0">পূর্ণ শতক 00 (যেমন: 500, সর্বনিম্ন 100)</option>
              </select>
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-zinc-200 dark:border-zinc-800 flex items-center justify-end gap-2">
          <GlassButton
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            className="min-h-[40px] px-4 rounded-[10px] border border-zinc-200 dark:border-zinc-700 text-xs font-semibold text-zinc-700 dark:text-zinc-300 cursor-pointer"
           tint={0.5}>
            বাতিল
          </GlassButton>
          <GlassButton
            type="button"
            disabled={isSubmitting || Boolean(validationError)}
            onClick={handleApply}
            className="min-h-[40px] px-4 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white text-xs font-semibold cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
           material="tinted" tint={0.5}>
            {isSubmitting ? 'আপডেট হচ্ছে...' : 'দাম আপডেট করুন'}
          </GlassButton>
        </div>
      </div>
    </div>
  );
}

export function BulkStockDialog({
  selectedCount,
  scopeSummary,
  isSubmitting,
  onClose,
  onConfirm,
}: {
  selectedCount: number;
  scopeSummary?: string;
  isSubmitting: boolean;
  onClose: () => void;
  onConfirm: (opts: { mode: 'set' | 'adjust'; value: number }) => Promise<void>;
}) {
  const [mode, setMode] = useState<'set' | 'adjust'>('set');
  const [valueInput, setValueInput] = useState('50');

  const parsedStockVal = Number(valueInput);
  const stockValidationError =
    !valueInput.trim() || !Number.isFinite(parsedStockVal)
      ? 'সঠিক স্টক সংখ্যা লিখুন।'
      : mode === 'set' && parsedStockVal < 0
        ? 'নির্দিষ্ট স্টক ০-এর কম হতে পারবে না।'
        : null;

  const handleApply = async () => {
    if (stockValidationError) return;
    await onConfirm({ mode, value: Math.trunc(parsedStockVal) });
  };

  return (
    <div className="fixed inset-0 z-[95] bg-zinc-950/55 flex items-center justify-center p-4">
      <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-2xl w-full max-w-md shadow-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Boxes className="w-4 h-4 text-[#c2410c]" />
            <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
              বাল্ক স্টক আপডেট ({toBengaliNumber(selectedCount)} টি)
            </h3>
          </div>
          <GlassButton
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
           tint={0.5}>
            <X className="w-4 h-4" />
          </GlassButton>
        </div>

        <div className="p-5 space-y-4 text-xs">
          {scopeSummary && (
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">স্কোপ: {scopeSummary}</p>
          )}
          <div className="grid grid-cols-2 gap-2">
            <GlassButton
              type="button"
              onClick={() => setMode('set')}
              className={`min-h-[38px] rounded-[10px] border font-semibold cursor-pointer ${
                mode === 'set'
                  ? 'bg-[#c2410c] text-white border-[#c2410c]'
                  : 'bg-zinc-50 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300'
              }`}
             material="tinted" tint={0.5}>
              নির্দিষ্ট স্টক সেট
            </GlassButton>
            <GlassButton
              type="button"
              onClick={() => setMode('adjust')}
              className={`min-h-[38px] rounded-[10px] border font-semibold cursor-pointer ${
                mode === 'adjust'
                  ? 'bg-[#104b98] text-white border-[#104b98]'
                  : 'bg-zinc-50 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300'
              }`}
             material="tinted" tint={0.5}>
              যোগ / বিয়োগ (±)
            </GlassButton>
          </div>
          <div className="space-y-1.5">
            <label className="font-semibold text-zinc-800 dark:text-zinc-200 block">
              {mode === 'set' ? 'নতুন স্টক পরিমাণ (0 দিলে স্টক শেষ)' : 'পরিবর্তন (যেমন: +20 বা -5)'}
            </label>
            <input
              type="number"
              value={valueInput}
              min={mode === 'set' ? 0 : undefined}
              onChange={(e) => setValueInput(e.target.value)}
              className={`w-full h-10 px-3 rounded-[10px] border bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 font-mono text-sm focus:outline-none ${
                stockValidationError
                  ? 'border-rose-500 focus:border-rose-500'
                  : 'border-zinc-300 dark:border-zinc-700 focus:border-[#c2410c]'
              }`}
            />
            {stockValidationError && (
              <p className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                {stockValidationError}
              </p>
            )}
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-zinc-200 dark:border-zinc-800 flex items-center justify-end gap-2">
          <GlassButton
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            className="min-h-[40px] px-4 rounded-[10px] border border-zinc-200 dark:border-zinc-700 text-xs font-semibold text-zinc-700 dark:text-zinc-300 cursor-pointer"
           tint={0.5}>
            বাতিল
          </GlassButton>
          <GlassButton
            type="button"
            disabled={isSubmitting || Boolean(stockValidationError)}
            onClick={handleApply}
            className="min-h-[40px] px-4 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white text-xs font-semibold cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
           material="tinted" tint={0.5}>
            {isSubmitting ? 'আপডেট হচ্ছে...' : 'স্টক আপডেট করুন'}
          </GlassButton>
        </div>
      </div>
    </div>
  );
}

export function ProductQuickPreviewDrawer({
  product,
  onClose,
  onEdit,
  onClone,
}: {
  product: AdminProductItem;
  onClose: () => void;
  onEdit: (product: AdminProductItem) => void;
  onClone: (product: AdminProductItem) => void;
}) {
  const imgSrc = getHdProductImageUrl(product.image_url) || getThumbnailProductImageUrl(product.image_url, 600);

  return (
    <div className="fixed inset-0 z-[90] bg-zinc-950/50 flex justify-end" onClick={onClose}>
      <div
        className="w-full max-w-md bg-white dark:bg-[#111113] border-l border-zinc-200 dark:border-zinc-800 h-full flex flex-col shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
          <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">কুইক প্রিভিউ</h3>
          <GlassButton
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
            aria-label="বন্ধ করুন"
           tint={0.5}>
            <X className="w-4 h-4" />
          </GlassButton>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          <div className="aspect-[4/3] rounded-xl overflow-hidden bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-center justify-center">
            {imgSrc ? (
              <img
                src={imgSrc}
                alt={product.name}
                referrerPolicy="no-referrer"
                onError={handleHdImageError}
                className="w-full h-full object-contain"
              />
            ) : (
              <Package className="w-10 h-10 text-zinc-400" strokeWidth={1.5} />
            )}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-2 py-0.5 rounded-md bg-orange-50 dark:bg-orange-950/35 border border-orange-200 dark:border-orange-900/50 text-[#c2410c] dark:text-orange-300 font-mono font-semibold text-[11px]">
                #{product.code || 'N/A'}
              </span>
              <span
                className={`px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                  product.is_active
                    ? 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900/50'
                    : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 border-zinc-200 dark:border-zinc-700'
                }`}
              >
                {product.is_active ? 'সক্রিয়' : 'নিষ্ক্রিয়'}
              </span>
            </div>
            <h4 className="text-base font-bold text-zinc-900 dark:text-zinc-50 leading-snug">
              {product.name}
            </h4>
            <p className="text-zinc-500 dark:text-zinc-400 inline-flex items-center gap-1">
              <Tag className="w-3.5 h-3.5" />
              {product.main_category_name || product.category_name || 'অশ্রেণীভুক্ত'}
              {product.subcategory_name ? ` › ${product.subcategory_name}` : ''}
            </p>
          </div>

          <div className="grid grid-cols-3 gap-2 tabular-nums">
            <div className="p-3 rounded-xl bg-orange-50/70 dark:bg-orange-950/25 border border-orange-200/70 dark:border-orange-900/50">
              <span className="text-[10px] text-zinc-500 block">রিসেলার দাম</span>
              <span className="text-sm font-bold text-[#c2410c] dark:text-orange-300">
                ৳{toBengaliNumber(product.reseller_price)}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
              <span className="text-[10px] text-zinc-500 block">রেগুলার MRP</span>
              <span className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                ৳{toBengaliNumber(product.regular_price)}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
              <span className="text-[10px] text-zinc-500 block">স্টক</span>
              <span className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                {toBengaliNumber(product.stock_quantity ?? 0)}
              </span>
            </div>
          </div>

          {product.sizes && product.sizes.length > 0 && (
            <div className="space-y-1">
              <span className="font-semibold text-zinc-700 dark:text-zinc-300">সাইজ</span>
              <div className="flex flex-wrap gap-1.5">
                {product.sizes.map((s, i) => (
                  <span key={i} className="px-2 py-0.5 rounded-md bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 font-mono text-[11px]">
                    {s}
                  </span>
                ))}
              </div>
            </div>
          )}

          {product.description && (
            <div className="space-y-1">
              <span className="font-semibold text-zinc-700 dark:text-zinc-300">বিবরণ</span>
              <p className="text-zinc-600 dark:text-zinc-300 whitespace-pre-line leading-relaxed bg-zinc-50 dark:bg-zinc-900 p-3 rounded-xl border border-zinc-200 dark:border-zinc-800">
                {product.description}
              </p>
            </div>
          )}
        </div>

        <div className="p-4 border-t border-zinc-200 dark:border-zinc-800 flex items-center gap-2">
          <GlassButton
            type="button"
            onClick={() => {
              onClose();
              onEdit(product);
            }}
            className="flex-1 min-h-[42px] px-4 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
           material="tinted" tint={0.5}>
            <Edit3 className="w-4 h-4" />
            <span>এডিট করুন</span>
          </GlassButton>
          <GlassButton
            type="button"
            onClick={() => {
              onClose();
              onClone(product);
            }}
            className="min-h-[42px] px-4 rounded-[10px] border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-800 dark:text-zinc-200 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
           material="tinted" tint={0.5}>
            <Copy className="w-4 h-4" />
            <span>ক্লোন</span>
          </GlassButton>
        </div>
      </div>
    </div>
  );
}
