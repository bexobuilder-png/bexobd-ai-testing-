import React, { useState } from 'react';
import { X, ArrowRightLeft, FolderInput, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { MainCategorySection, toBengaliNumber } from '../../../data/categoryCatalog';
import { GlassButton } from '@/components/liquid-glass';

interface CategoryMoveModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (targetMainCatId: string, targetSubCatId: string) => Promise<void>;
  affectedProductsCount: number;
  categoriesHierarchy: MainCategorySection[];
  sourceCategoryName?: string;
  isDeleteAction?: boolean;
  isSubmitting?: boolean;
}

export default function CategoryMoveModal({
  isOpen,
  onClose,
  onConfirm,
  affectedProductsCount,
  categoriesHierarchy,
  sourceCategoryName,
  isDeleteAction = false,
  isSubmitting = false
}: CategoryMoveModalProps) {
  const [selectedMainId, setSelectedMainId] = useState<string>(categoriesHierarchy[0]?.id || '');
  const [selectedSubId, setSelectedSubId] = useState<string>(
    categoriesHierarchy[0]?.subcategories[0]?.id || 'general'
  );

  if (!isOpen) return null;

  const currentMain = categoriesHierarchy.find(c => c.id === selectedMainId) || categoriesHierarchy[0];
  const subcategories = currentMain?.subcategories || [];

  const handleMainChange = (mainId: string) => {
    setSelectedMainId(mainId);
    const matched = categoriesHierarchy.find(c => c.id === mainId);
    if (matched && matched.subcategories.length > 0) {
      setSelectedSubId(matched.subcategories[0].id);
    } else {
      setSelectedSubId('general');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMainId) return;
    await onConfirm(selectedMainId, selectedSubId);
  };

  return (
    <div className="fixed inset-0 bg-zinc-950/50 z-[80] flex items-center justify-center p-4">
      <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl w-full max-w-lg shadow-sm overflow-hidden my-auto">
        
        {/* HEADER */}
        <div className={`px-5 py-4 flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800 ${
          isDeleteAction
            ? 'bg-rose-50/70 dark:bg-rose-950/20 text-rose-950 dark:text-rose-200'
            : 'bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50'
        }`}>
          <div className="flex items-center gap-3">
            <div className={`w-9 h-9 rounded-[10px] border flex items-center justify-center shrink-0 ${
              isDeleteAction
                ? 'bg-rose-100 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900/50 text-rose-600 dark:text-rose-400'
                : 'bg-orange-50 dark:bg-orange-950/30 border-orange-200 dark:border-orange-900/50 text-[#c2410c] dark:text-orange-400'
            }`}>
              {isDeleteAction ? <AlertTriangle className="w-4 h-4" strokeWidth={1.5} /> : <ArrowRightLeft className="w-4 h-4" strokeWidth={1.5} />}
            </div>
            <div>
              <h3 className="font-bold text-sm">
                {isDeleteAction ? 'ক্যাটাগরি ডিলিট করার আগে প্রোডাক্ট স্থানান্তরিত করুন' : 'প্রোডাক্ট ক্যাটাগরি স্থানান্তরিত করুন'}
              </h3>
              {sourceCategoryName && (
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                  উৎস: <span className="font-semibold text-zinc-800 dark:text-zinc-200">{sourceCategoryName}</span>
                </p>
              )}
            </div>
          </div>

          <GlassButton
            onClick={onClose}
            className="p-1.5 hover:bg-zinc-200/60 dark:hover:bg-zinc-800 rounded-[8px] text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors cursor-pointer"
           tint={0.5}>
            <X className="w-4 h-4" strokeWidth={1.5} />
          </GlassButton>
        </div>

        {/* BODY */}
        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
          
          {/* Warning Banner */}
          <div className={`p-3.5 rounded-[10px] border flex items-start gap-3 ${
            isDeleteAction
              ? 'bg-amber-50/70 dark:bg-amber-950/20 border-amber-200 dark:border-amber-900/50 text-amber-900 dark:text-amber-200'
              : 'bg-blue-50/70 dark:bg-blue-950/20 border-blue-200 dark:border-blue-900/50 text-blue-900 dark:text-blue-200'
          }`}>
            <FolderInput className={`w-4 h-4 shrink-0 mt-0.5 ${isDeleteAction ? 'text-amber-600 dark:text-amber-400' : 'text-[#104b98] dark:text-blue-400'}`} strokeWidth={1.5} />
            <div className="space-y-1">
              <p className="font-bold text-xs tabular-nums">
                মোট {toBengaliNumber(affectedProductsCount)} টি প্রোডাক্ট প্রভাবিত হবে
              </p>
              <p className="text-[11px] text-zinc-600 dark:text-zinc-400 leading-relaxed">
                {isDeleteAction
                  ? `ক্যাটাগরি "${sourceCategoryName}" ডিলিট করতে হলে এর ভেতরের সকল প্রোডাক্টকে প্রথমে অন্য একটি গন্তব্য ক্যাটাগরিতে সরাতে হবে।`
                  : `চিহ্নিত প্রোডাক্টগুলোকে নতুন নির্বাচিত ক্যাটাগরি ও সাব-ক্যাটাগরিতে স্থানান্তরিত করা হবে।`}
              </p>
            </div>
          </div>

          {/* Destination Category Picker */}
          <div className="space-y-3">
            <div>
              <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                গন্তব্য মেইন ক্যাটাগরি *
              </label>
              <select
                value={selectedMainId}
                onChange={(e) => handleMainChange(e.target.value)}
                className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-xs font-semibold text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c] cursor-pointer"
              >
                {categoriesHierarchy.map(cat => (
                  <option key={cat.id} value={cat.id}>
                    {cat.nameBn} ({toBengaliNumber(cat.totalCount)} টি প্রোডাক্ট)
                  </option>
                ))}
              </select>
            </div>

            {subcategories.length > 0 && (
              <div>
                <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                  গন্তব্য সাব-ক্যাটাগরি
                </label>
                <select
                  value={selectedSubId}
                  onChange={(e) => setSelectedSubId(e.target.value)}
                  className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-xs font-semibold text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c] cursor-pointer"
                >
                  {subcategories.map(sub => (
                    <option key={sub.id} value={sub.id}>
                      {sub.name} ({toBengaliNumber(sub.count)} টি প্রোডাক্ট)
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* FOOTER */}
          <div className="pt-4 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-end gap-2">
            <GlassButton
              type="button"
              onClick={onClose}
              className="h-9 px-4 bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-800 font-semibold rounded-[10px] cursor-pointer transition-colors"
             material="tinted" tint={0.5}>
              বাতিল
            </GlassButton>

            <GlassButton
              type="submit"
              disabled={isSubmitting || !selectedMainId}
              className={`h-9 px-5 text-white font-semibold rounded-[10px] transition-colors cursor-pointer disabled:opacity-50 flex items-center gap-1.5 ${
                isDeleteAction
                  ? 'bg-rose-600 hover:bg-rose-700'
                  : 'bg-[#c2410c] hover:bg-[#9a3412]'
              }`}
             material="tinted" tint={0.5}>
              <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span>
                {isSubmitting
                  ? 'প্রসেসিং হচ্ছে...'
                  : isDeleteAction
                  ? 'ট্র্যান্সফার করে ডিলিট করুন'
                  : 'স্থানান্তরিত করুন'}
              </span>
            </GlassButton>
          </div>
        </form>

      </div>
    </div>
  );
}
