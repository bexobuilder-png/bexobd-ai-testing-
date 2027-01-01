import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BarChart3,
  CheckSquare,
  Edit3,
  Eye,
  EyeOff,
  FilePlus,
  FolderKanban,
  MoreHorizontal,
  Trash2,
} from 'lucide-react';
import { MainCategorySection, SubCategoryItem, toBengaliNumber } from '../../../data/categoryCatalog';
import { GlassButton } from '@/components/liquid-glass';

export interface CategoryStatsSnapshot {
  total: number;
  active: number;
  inactive: number;
  outOfStock: number;
  missingImage: number;
}

export interface CategoryActionBarProps {
  selectedCategory: string;
  activeMainCategory?: MainCategorySection;
  activeSubCategory?: SubCategoryItem;
  canMoveUp: boolean;
  canMoveDown: boolean;
  canManageCategoryGroups: boolean;
  categoryGroupsCount: number;
  stats: CategoryStatsSnapshot;
  isTogglingVisibility?: boolean;
  isReordering?: boolean;
  onEditMainCat: (cat: MainCategorySection) => void;
  onEditSubCat: (sub: SubCategoryItem) => void;
  onCreateSubCat: (mainCatId: string) => void;
  onToggleVisibility: (cat: MainCategorySection) => void;
  onMoveMainCat: (cat: MainCategorySection, direction: 'up' | 'down') => void;
  onDeleteMainCat: (cat: MainCategorySection) => void;
  onDeleteSubCat: (sub: SubCategoryItem) => void;
  onOpenGroups: () => void;
  onQuickSelect: (mode: 'current_sub_products' | 'all_subs_in_category' | 'only_this_sub') => void;
}

export default function CategoryActionBar({
  selectedCategory,
  activeMainCategory,
  activeSubCategory,
  canMoveUp,
  canMoveDown,
  canManageCategoryGroups,
  categoryGroupsCount,
  stats,
  isTogglingVisibility = false,
  isReordering = false,
  onEditMainCat,
  onEditSubCat,
  onCreateSubCat,
  onToggleVisibility,
  onMoveMainCat,
  onDeleteMainCat,
  onDeleteSubCat,
  onOpenGroups,
  onQuickSelect,
}: CategoryActionBarProps) {
  const [moreOpen, setMoreOpen] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const barRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) {
        setMoreOpen(false);
        setStatsOpen(false);
        setQuickOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  if (selectedCategory === 'uncategorized') {
    return (
      <div className="bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-900/50 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-amber-900 dark:text-amber-200">
            অশ্রেণীভুক্ত প্রোডাক্ট
          </h3>
          <p className="text-xs text-amber-800/80 dark:text-amber-300/80 tabular-nums">
            মোট {toBengaliNumber(stats.total)}টি প্রোডাক্টে কোনো ক্যাটাগরি সেট করা নেই — সিলেক্ট করে দ্রুত ক্যাটাগরিতে সরান।
          </p>
        </div>
        {canManageCategoryGroups && (
          <GlassButton
            type="button"
            onClick={onOpenGroups}
            className="min-h-[40px] px-3 rounded-[10px] bg-white dark:bg-zinc-900 border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
           material="tinted" tint={0.5}>
            <FolderKanban className="w-4 h-4" strokeWidth={1.6} />
            <span>গ্রুপ ({toBengaliNumber(categoryGroupsCount)})</span>
          </GlassButton>
        )}
      </div>
    );
  }

  if (!activeMainCategory) return null;

  const isVisible = activeMainCategory.isActive !== false;
  const heading = activeSubCategory
    ? `${activeMainCategory.nameBn || activeMainCategory.name} › ${activeSubCategory.name}`
    : activeMainCategory.nameBn || activeMainCategory.name;

  return (
    <div
      ref={barRef}
      className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-3 sm:px-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3"
    >
      {/* Left: Selected Category Info & Stats Trigger */}
      <div className="flex flex-wrap items-center gap-2 min-w-0">
        <h3 className="text-sm sm:text-base font-bold text-zinc-900 dark:text-zinc-50 truncate">
          {heading}
        </h3>
        <span className="px-2 py-0.5 rounded-md bg-orange-50 dark:bg-orange-950/35 border border-orange-200 dark:border-orange-900/50 text-[#c2410c] dark:text-orange-300 text-xs font-mono tabular-nums font-semibold">
          {toBengaliNumber(activeSubCategory ? activeSubCategory.count : activeMainCategory.totalCount)} টি
        </span>
        {!isVisible && (
          <span className="px-2 py-0.5 rounded-md bg-zinc-200 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 text-[11px] font-semibold">
            লুকানো
          </span>
        )}

        {/* Inline compact stats popover button */}
        <div className="relative">
          <GlassButton
            type="button"
            onClick={() => {
              setStatsOpen((v) => !v);
              setMoreOpen(false);
              setQuickOpen(false);
            }}
            className="min-h-[34px] px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-600 dark:text-zinc-300 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
           material="tinted" tint={0.5}>
            <BarChart3 className="w-3.5 h-3.5 text-[#c2410c]" strokeWidth={1.6} />
            <span>স্ট্যাটস</span>
          </GlassButton>

          {statsOpen && (
            <div className="absolute left-0 top-10 z-30 w-64 rounded-xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-700 shadow-lg p-3 space-y-2 text-xs">
              <p className="font-bold text-zinc-900 dark:text-zinc-100 border-b border-zinc-100 dark:border-zinc-800 pb-1.5">
                ক্যাটাগরি স্ট্যাটস (লোডেড স্কোপ)
              </p>
              <div className="grid grid-cols-2 gap-1.5 tabular-nums">
                <div className="p-2 rounded-lg bg-zinc-50 dark:bg-zinc-900">
                  <span className="text-[10px] text-zinc-500 block">মোট</span>
                  <span className="font-bold text-zinc-900 dark:text-zinc-100">{toBengaliNumber(stats.total)}</span>
                </div>
                <div className="p-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/30">
                  <span className="text-[10px] text-emerald-700 dark:text-emerald-400 block">সক্রিয়</span>
                  <span className="font-bold text-emerald-800 dark:text-emerald-300">{toBengaliNumber(stats.active)}</span>
                </div>
                <div className="p-2 rounded-lg bg-zinc-100 dark:bg-zinc-800/80">
                  <span className="text-[10px] text-zinc-500 block">নিষ্ক্রিয়</span>
                  <span className="font-bold text-zinc-800 dark:text-zinc-200">{toBengaliNumber(stats.inactive)}</span>
                </div>
                <div className="p-2 rounded-lg bg-rose-50 dark:bg-rose-950/30">
                  <span className="text-[10px] text-rose-700 dark:text-rose-400 block">স্টক শেষ</span>
                  <span className="font-bold text-rose-800 dark:text-rose-300">{toBengaliNumber(stats.outOfStock)}</span>
                </div>
                <div className="col-span-2 p-2 rounded-lg bg-amber-50 dark:bg-amber-950/30 flex items-center justify-between">
                  <span className="text-[11px] text-amber-800 dark:text-amber-300">ছবি নেই</span>
                  <span className="font-bold text-amber-900 dark:text-amber-200">{toBengaliNumber(stats.missingImage)}</span>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Right: Actions */}
      <div className="flex flex-wrap items-center gap-1.5">
        {/* Quick Select Dropdown */}
        <div className="relative">
          <GlassButton
            type="button"
            onClick={() => {
              setQuickOpen((v) => !v);
              setMoreOpen(false);
              setStatsOpen(false);
            }}
            className="min-h-[40px] px-3 rounded-[10px] border border-blue-200 dark:border-blue-900/60 bg-blue-50 dark:bg-blue-950/30 hover:bg-blue-100 dark:hover:bg-blue-950/50 text-[#104b98] dark:text-blue-300 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
           material="tinted" tint={0.5}>
            <CheckSquare className="w-3.5 h-3.5" strokeWidth={1.7} />
            <span>কুইক সিলেক্ট</span>
          </GlassButton>

          {quickOpen && (
            <div className="absolute left-0 sm:right-0 sm:left-auto top-11 z-30 w-64 rounded-xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-700 shadow-lg py-1.5 text-xs font-medium">
              <GlassButton
                type="button"
                disabled={!activeSubCategory}
                onClick={() => {
                  setQuickOpen(false);
                  onQuickSelect('current_sub_products');
                }}
                className="w-full px-3 py-2 text-left hover:bg-zinc-50 dark:hover:bg-zinc-900 text-zinc-800 dark:text-zinc-200 disabled:opacity-40 cursor-pointer"
               tint={0.5}>
                এই সাব-ক্যাটাগরির সব প্রোডাক্ট
              </GlassButton>
              <GlassButton
                type="button"
                disabled={activeMainCategory.subcategories.length === 0}
                onClick={() => {
                  setQuickOpen(false);
                  onQuickSelect('all_subs_in_category');
                }}
                className="w-full px-3 py-2 text-left hover:bg-zinc-50 dark:hover:bg-zinc-900 text-zinc-800 dark:text-zinc-200 disabled:opacity-40 cursor-pointer"
               tint={0.5}>
                এই ক্যাটাগরির সব সাব-ক্যাটাগরি
              </GlassButton>
              <GlassButton
                type="button"
                disabled={!activeSubCategory}
                onClick={() => {
                  setQuickOpen(false);
                  onQuickSelect('only_this_sub');
                }}
                className="w-full px-3 py-2 text-left hover:bg-zinc-50 dark:hover:bg-zinc-900 text-zinc-800 dark:text-zinc-200 disabled:opacity-40 cursor-pointer"
               tint={0.5}>
                শুধু এই সাব-ক্যাটাগরি
              </GlassButton>
            </div>
          )}
        </div>

        <GlassButton
          type="button"
          onClick={() => onEditMainCat(activeMainCategory)}
          className="min-h-[40px] px-3 rounded-[10px] border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-800 dark:text-zinc-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
         material="tinted" tint={0.5}>
          <Edit3 className="w-3.5 h-3.5" strokeWidth={1.6} />
          <span>এডিট</span>
        </GlassButton>

        <GlassButton
          type="button"
          onClick={() => onCreateSubCat(activeMainCategory.id)}
          className="min-h-[40px] px-3 rounded-[10px] border border-orange-200 dark:border-orange-900/60 bg-orange-50 dark:bg-orange-950/35 hover:bg-orange-100 dark:hover:bg-orange-950/55 text-[#c2410c] dark:text-orange-300 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
         material="tinted" tint={0.5}>
          <FilePlus className="w-3.5 h-3.5" strokeWidth={1.6} />
          <span>সাব-ক্যাটাগরি +</span>
        </GlassButton>

        <GlassButton
          type="button"
          disabled={isTogglingVisibility}
          onClick={() => onToggleVisibility(activeMainCategory)}
          className="min-h-[40px] px-3 rounded-[10px] border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-800 dark:text-zinc-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          title={isVisible ? 'স্টোরফ্রন্ট থেকে লুকান' : 'স্টোরফ্রন্টে দৃশ্যমান করুন'}
         material="tinted" tint={0.5}>
          {isVisible ? (
            <>
              <EyeOff className="w-3.5 h-3.5" strokeWidth={1.6} />
              <span>লুকান</span>
            </>
          ) : (
            <>
              <Eye className="w-3.5 h-3.5 text-emerald-600" strokeWidth={1.6} />
              <span>দৃশ্যমান করুন</span>
            </>
          )}
        </GlassButton>

        <div className="inline-flex items-center rounded-[10px] border border-zinc-200 dark:border-zinc-700 overflow-hidden bg-zinc-50 dark:bg-zinc-900">
          <GlassButton
            type="button"
            disabled={!canMoveUp || isReordering}
            onClick={() => onMoveMainCat(activeMainCategory, 'up')}
            aria-label="ক্যাটাগরি উপরে সরান"
            title="ক্যাটাগরি উপরে/বামে সরান"
            className="min-h-[40px] w-9 inline-flex items-center justify-center hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 cursor-pointer disabled:opacity-35"
           tint={0.5}>
            <ArrowUp className="w-3.5 h-3.5" strokeWidth={1.7} />
          </GlassButton>
          <span className="w-px h-5 bg-zinc-200 dark:bg-zinc-700" />
          <GlassButton
            type="button"
            disabled={!canMoveDown || isReordering}
            onClick={() => onMoveMainCat(activeMainCategory, 'down')}
            aria-label="ক্যাটাগরি নিচে সরান"
            title="ক্যাটাগরি নিচে/ডানে সরান"
            className="min-h-[40px] w-9 inline-flex items-center justify-center hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 cursor-pointer disabled:opacity-35"
           tint={0.5}>
            <ArrowDown className="w-3.5 h-3.5" strokeWidth={1.7} />
          </GlassButton>
        </div>

        {canManageCategoryGroups && (
          <GlassButton
            type="button"
            onClick={onOpenGroups}
            className="min-h-[40px] px-3 rounded-[10px] border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-800 dark:text-zinc-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
           material="tinted" tint={0.5}>
            <FolderKanban className="w-3.5 h-3.5 text-[#c2410c]" strokeWidth={1.6} />
            <span>গ্রুপ</span>
          </GlassButton>
        )}

        <GlassButton
          type="button"
          onClick={() => onDeleteMainCat(activeMainCategory)}
          className="min-h-[40px] px-3 rounded-[10px] border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 hover:bg-rose-100 dark:hover:bg-rose-950/55 text-rose-700 dark:text-rose-300 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
         material="tinted" tint={0.5}>
          <Trash2 className="w-3.5 h-3.5" strokeWidth={1.6} />
          <span>ডিলিট</span>
        </GlassButton>

        {/* More (⋯) Menu */}
        <div className="relative">
          <GlassButton
            type="button"
            onClick={() => {
              setMoreOpen((v) => !v);
              setStatsOpen(false);
              setQuickOpen(false);
            }}
            aria-label="আরও অপশন"
            className="min-h-[40px] w-10 rounded-[10px] border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 inline-flex items-center justify-center cursor-pointer"
           material="tinted" tint={0.5}>
            <MoreHorizontal className="w-4 h-4" strokeWidth={1.7} />
          </GlassButton>

          {moreOpen && (
            <div className="absolute right-0 top-11 z-30 w-56 rounded-xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-700 shadow-lg py-1.5 text-xs font-medium">
              {activeSubCategory && (
                <>
                  <GlassButton
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      onEditSubCat(activeSubCategory);
                    }}
                    className="w-full px-3 py-2 text-left hover:bg-zinc-50 dark:hover:bg-zinc-900 text-zinc-800 dark:text-zinc-200 flex items-center gap-2 cursor-pointer"
                   tint={0.5}>
                    <Edit3 className="w-3.5 h-3.5 text-zinc-500" />
                    <span>সাব-ক্যাটাগরি এডিট / সরান</span>
                  </GlassButton>
                  <GlassButton
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      onDeleteSubCat(activeSubCategory);
                    }}
                    className="w-full px-3 py-2 text-left hover:bg-rose-50 dark:hover:bg-rose-950/30 text-rose-600 dark:text-rose-400 flex items-center gap-2 cursor-pointer"
                   tint={0.5}>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>সাব-ক্যাটাগরি ডিলিট</span>
                  </GlassButton>
                  <div className="my-1 border-t border-zinc-100 dark:border-zinc-800" />
                </>
              )}
              <GlassButton
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  setStatsOpen(true);
                }}
                className="w-full px-3 py-2 text-left hover:bg-zinc-50 dark:hover:bg-zinc-900 text-zinc-800 dark:text-zinc-200 flex items-center gap-2 cursor-pointer"
               tint={0.5}>
                <BarChart3 className="w-3.5 h-3.5 text-[#c2410c]" />
                <span>ক্যাটাগরি স্ট্যাটস দেখুন</span>
              </GlassButton>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
