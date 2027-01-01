import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  Package, Search, ChevronRight, ChevronDown, Plus, MoreVertical, 
  Edit3, Trash2, FolderPlus, FilePlus, ArrowUp, ArrowDown, HelpCircle, Layers, Image as ImageIcon
} from 'lucide-react';
import { MainCategorySection, SubCategoryItem, toBengaliNumber } from '../../../data/categoryCatalog';
import { getCategoryMediaUrl } from '../../../lib/imageOptimizer';
import { editMainCategory, editSubCategory } from '../../../lib/catalogHierarchyService';
import { GlassButton } from '@/components/liquid-glass';

interface CategorySidebarProps {
  categoriesHierarchy: MainCategorySection[];
  uncategorizedCount: number;
  totalProductsCount: number;
  selectedCategory: string; // 'all' | 'uncategorized' | mainCat.id
  selectedSubcategory?: string; // subCat.id or subCat.slug
  onSelectCategory: (catId: string, subId?: string) => void;
  onOpenCreateMainCat: () => void;
  onOpenCreateSubCat: (mainCatId: string) => void;
  onEditMainCat: (cat: MainCategorySection) => void;
  onEditSubCat: (sub: SubCategoryItem) => void;
  onDeleteMainCat: (cat: MainCategorySection) => void;
  onDeleteSubCat: (sub: SubCategoryItem) => void;
  onRefreshCategories: () => Promise<void>;
  autoExpandMainCat?: { id: string; nonce: number } | null;
  isMobileDrawer?: boolean;
  onCloseMobileDrawer?: () => void;
}

export default function CategorySidebar({
  categoriesHierarchy,
  uncategorizedCount,
  totalProductsCount,
  selectedCategory,
  selectedSubcategory,
  onSelectCategory,
  onOpenCreateMainCat,
  onOpenCreateSubCat,
  onEditMainCat,
  onEditSubCat,
  onDeleteMainCat,
  onDeleteSubCat,
  onRefreshCategories,
  autoExpandMainCat,
  isMobileDrawer = false,
  onCloseMobileDrawer
}: CategorySidebarProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedCategories, setExpandedCategories] = useState<Record<string, boolean>>({});
  const [activeMenuId, setActiveMenuId] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const treeScrollRef = useRef<HTMLDivElement | null>(null);

  // Auto expand parent category if selectedSubcategory belongs to it or if selectedCategory matches
  useEffect(() => {
    if (selectedCategory && selectedCategory !== 'all' && selectedCategory !== 'uncategorized') {
      setExpandedCategories(prev => ({ ...prev, [selectedCategory]: true }));
    }
  }, [selectedCategory, selectedSubcategory]);

  // Auto expand parent category after creating or moving a subcategory into it
  useEffect(() => {
    if (autoExpandMainCat?.id) {
      setExpandedCategories(prev => ({ ...prev, [autoExpandMainCat.id]: true }));
    }
  }, [autoExpandMainCat]);

  // Keep active category / subcategory visible inside the scrollable tree
  useEffect(() => {
    const container = treeScrollRef.current;
    if (!container) return;
    const rafId = requestAnimationFrame(() => {
      const activeEl = container.querySelector('[data-active-cat="true"]') as HTMLElement | null;
      if (activeEl) {
        activeEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    });
    return () => cancelAnimationFrame(rafId);
  }, [selectedCategory, selectedSubcategory]);

  // Close 3-dot dropdown menu on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setActiveMenuId(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const toggleExpand = (catId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setExpandedCategories(prev => ({ ...prev, [catId]: !prev[catId] }));
  };

  const filteredCategories = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return categoriesHierarchy;

    return categoriesHierarchy.map(cat => {
      const matchMain = cat.nameBn.toLowerCase().includes(q) || (cat.name || '').toLowerCase().includes(q);
      const matchedSubs = cat.subcategories.filter(s => s.name.toLowerCase().includes(q));
      if (matchMain || matchedSubs.length > 0) {
        return {
          ...cat,
          subcategories: matchMain ? cat.subcategories : matchedSubs
        };
      }
      return null;
    }).filter((c): c is MainCategorySection => c !== null);
  }, [categoriesHierarchy, searchQuery]);

  const handleSelect = (catId: string, subId?: string) => {
    onSelectCategory(catId, subId);
    if (isMobileDrawer && onCloseMobileDrawer) {
      onCloseMobileDrawer();
    }
  };

  // Reordering helpers (Move up / Move down)
  const handleMoveMainCat = async (cat: MainCategorySection, direction: 'up' | 'down') => {
    setActiveMenuId(null);
    const currentIndex = categoriesHierarchy.findIndex(c => c.id === cat.id);
    if (currentIndex < 0) return;
    const targetIndex = direction === 'up' ? currentIndex - 1 : currentIndex + 1;
    if (targetIndex < 0 || targetIndex >= categoriesHierarchy.length) return;

    const targetCat = categoriesHierarchy[targetIndex];
    const currentOrder = cat.sortOrder ?? (currentIndex + 1);
    const targetOrder = targetCat.sortOrder ?? (targetIndex + 1);

    await editMainCategory(cat.id, { sortOrder: targetOrder });
    await editMainCategory(targetCat.id, { sortOrder: currentOrder });
    await onRefreshCategories();
  };

  const handleMoveSubCat = async (sub: SubCategoryItem, direction: 'up' | 'down') => {
    setActiveMenuId(null);
    const mainCat = categoriesHierarchy.find(c => c.id === sub.categoryId);
    if (!mainCat) return;

    const subs = mainCat.subcategories;
    const currentIndex = subs.findIndex(s => s.id === sub.id || s.slug === sub.id);
    if (currentIndex < 0) return;
    const targetIndex = direction === 'up' ? currentIndex - 1 : currentIndex + 1;
    if (targetIndex < 0 || targetIndex >= subs.length) return;

    const targetSub = subs[targetIndex];
    const currentOrder = sub.sortOrder ?? (currentIndex + 1);
    const targetOrder = targetSub.sortOrder ?? (targetIndex + 1);

    await editSubCategory(sub.categoryId, sub.id, { sortOrder: targetOrder });
    await editSubCategory(sub.categoryId, targetSub.id, { sortOrder: currentOrder });
    await onRefreshCategories();
  };

  return (
    <div className="flex flex-col flex-1 min-h-0 h-full bg-white dark:bg-[#111113] w-full select-none text-xs">
      
      {/* SIDEBAR HEADER & NEW CAT BUTTON */}
      <div className="p-3.5 border-b border-zinc-200 dark:border-zinc-800 space-y-3 shrink-0 bg-zinc-50/70 dark:bg-zinc-900/50">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-[8px] bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-900/50 text-[#c2410c] dark:text-orange-400 flex items-center justify-center">
              <Layers className="w-4 h-4" strokeWidth={1.5} />
            </div>
            <div>
              <h2 className="font-bold text-zinc-900 dark:text-zinc-50 text-xs">ক্যাটাগরি ক্যাটালগ</h2>
              <p className="text-[10px] text-zinc-500 dark:text-zinc-400">ফিল্টার ও ম্যানেজমেন্ট</p>
            </div>
          </div>

          <GlassButton
            onClick={onOpenCreateMainCat}
            className="h-7 px-2.5 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[8px] text-[11px] font-semibold transition-colors flex items-center gap-1 cursor-pointer"
            title="নতুন মেইন ক্যাটাগরি তৈরি করুন"
           size="sm" material="tinted" tint={0.5}>
            <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span>নতুন</span>
          </GlassButton>
        </div>

        {/* Search Box */}
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2" strokeWidth={1.5} />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="ক্যাটাগরি খুঁজুন..."
            className="w-full h-8 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[8px] pl-8 pr-3 text-xs text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 focus:outline-none focus:border-[#c2410c]"
          />
        </div>
      </div>

      {/* CATEGORY TREE AREA (SCROLLABLE) */}
      <div
        ref={treeScrollRef}
        className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-2 pb-12 space-y-1 custom-scrollbar"
      >
        
        {/* ROW 0: ALL PRODUCTS */}
        <GlassButton
          onClick={() => handleSelect('all')}
          className={`w-full flex items-center justify-between px-2.5 py-2 rounded-[8px] transition-colors text-left cursor-pointer border ${
            selectedCategory === 'all'
              ? 'bg-orange-50 dark:bg-orange-950/30 border-orange-200 dark:border-orange-900/50 text-[#c2410c] dark:text-orange-400 font-semibold'
              : 'border-transparent text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-900 font-medium'
          }`}
         material="tinted" tint={0.5}>
          <div className="flex items-center gap-2 min-w-0">
            <div className={`w-6 h-6 rounded-md flex items-center justify-center shrink-0 ${
              selectedCategory === 'all'
                ? 'bg-orange-100 dark:bg-orange-900/40 text-[#c2410c] dark:text-orange-400'
                : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-500 dark:text-zinc-400'
            }`}>
              <Package className="w-3.5 h-3.5" strokeWidth={1.5} />
            </div>
            <span className="truncate">সব প্রোডাক্ট (All Products)</span>
          </div>
          <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono tabular-nums font-semibold ${
            selectedCategory === 'all'
              ? 'bg-[#c2410c] text-white'
              : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 border border-zinc-200 dark:border-zinc-800'
          }`}>
            {toBengaliNumber(totalProductsCount)}
          </span>
        </GlassButton>

        {/* MAIN CATEGORIES */}
        {filteredCategories.map((mainCat, mainIdx) => {
          const isMainSelected = selectedCategory === mainCat.id && !selectedSubcategory;
          const isExpanded = expandedCategories[mainCat.id] || searchQuery.trim().length > 0;
          const hasSubs = mainCat.subcategories && mainCat.subcategories.length > 0;

          return (
            <div key={mainCat.id} className="space-y-0.5">
              
              {/* MAIN CATEGORY ROW */}
              <div 
                data-active-cat={isMainSelected ? 'true' : undefined}
                className={`group relative flex items-center justify-between px-2 py-1.5 rounded-[8px] transition-colors border ${
                  isMainSelected
                    ? 'bg-orange-50 dark:bg-orange-950/30 border-orange-200 dark:border-orange-900/50 text-[#c2410c] dark:text-orange-400 font-semibold'
                    : 'border-transparent text-zinc-800 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-900 font-medium'
                }`}
              >
                {/* Expand Chevron + Category Icon + Name */}
                <div className="flex-1 flex items-center gap-1 min-w-0">
                  {hasSubs ? (
                    <GlassButton
                      type="button"
                      onClick={(e) => toggleExpand(mainCat.id, e)}
                      aria-label={isExpanded ? 'সাব-ক্যাটাগরি সংকুচিত করুন' : 'সাব-ক্যাটাগরি দেখুন'}
                      aria-expanded={isExpanded}
                      className="p-0.5 hover:bg-zinc-200/60 dark:hover:bg-zinc-800 rounded text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors shrink-0 cursor-pointer"
                     tint={0.5}>
                      {isExpanded ? (
                        <ChevronDown className="w-3.5 h-3.5" strokeWidth={1.5} />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5" strokeWidth={1.5} />
                      )}
                    </GlassButton>
                  ) : (
                    <span className="w-4 shrink-0" />
                  )}

                  <GlassButton
                    type="button"
                    onClick={() => handleSelect(mainCat.id)}
                    className="flex-1 flex items-center gap-1.5 min-w-0 text-left cursor-pointer"
                   tint={0.5}>
                    <div className={`w-6 h-6 rounded-md flex items-center justify-center shrink-0 border ${
                      isMainSelected
                        ? 'bg-orange-100 dark:bg-orange-900/40 border-orange-200 dark:border-orange-900/50 text-[#c2410c] dark:text-orange-400'
                        : 'bg-zinc-100 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-500 dark:text-zinc-400'
                    }`}>
                      <Layers className="w-3.5 h-3.5" strokeWidth={1.5} />
                    </div>

                    <span className="truncate">{mainCat.nameBn}</span>
                  </GlassButton>
                </div>

                {/* Right: Badge Count + 3-Dot Options Menu */}
                <div className="flex items-center gap-1 shrink-0">
                  <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono tabular-nums font-semibold ${
                    isMainSelected
                      ? 'bg-[#c2410c] text-white'
                      : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 border border-zinc-200 dark:border-zinc-800'
                  }`}>
                    {toBengaliNumber(mainCat.totalCount)}
                  </span>

                  {/* Options Menu Button */}
                  <div className="relative">
                    <GlassButton
                      onClick={(e) => {
                        e.stopPropagation();
                        setActiveMenuId(activeMenuId === mainCat.id ? null : mainCat.id);
                      }}
                      className="p-1 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200 rounded-md transition-colors cursor-pointer"
                      title="অপশনসমূহ"
                     tint={0.5}>
                      <MoreVertical className="w-3.5 h-3.5" strokeWidth={1.5} />
                    </GlassButton>

                    {/* Dropdown Menu */}
                    {activeMenuId === mainCat.id && (
                      <div 
                        ref={menuRef}
                        className="absolute right-0 top-6 z-30 w-44 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[10px] shadow-sm py-1 text-[11px] font-medium text-zinc-700 dark:text-zinc-300"
                      >
                        <GlassButton
                          onClick={() => { setActiveMenuId(null); onEditMainCat(mainCat); }}
                          className="w-full px-3 py-1.5 text-left hover:bg-zinc-50 dark:hover:bg-zinc-900 flex items-center gap-2 cursor-pointer"
                         tint={0.5}>
                          <Edit3 className="w-3.5 h-3.5 text-zinc-500" strokeWidth={1.5} />
                          <span>এডিট / রিনেম</span>
                        </GlassButton>

                        <GlassButton
                          onClick={() => { setActiveMenuId(null); onOpenCreateSubCat(mainCat.id); }}
                          className="w-full px-3 py-1.5 text-left hover:bg-zinc-50 dark:hover:bg-zinc-900 flex items-center gap-2 cursor-pointer text-[#c2410c] dark:text-orange-400 font-semibold"
                         tint={0.5}>
                          <FilePlus className="w-3.5 h-3.5" strokeWidth={1.5} />
                          <span>+ সাব-ক্যাটাগরি যুক্ত</span>
                        </GlassButton>

                        <div className="my-1 border-t border-zinc-100 dark:border-zinc-800" />

                        <GlassButton
                          disabled={mainIdx === 0}
                          onClick={() => handleMoveMainCat(mainCat, 'up')}
                          className="w-full px-3 py-1.5 text-left hover:bg-zinc-50 dark:hover:bg-zinc-900 flex items-center gap-2 cursor-pointer disabled:opacity-40"
                         tint={0.5}>
                          <ArrowUp className="w-3.5 h-3.5 text-zinc-500" strokeWidth={1.5} />
                          <span>উপরে সরান</span>
                        </GlassButton>

                        <GlassButton
                          disabled={mainIdx === categoriesHierarchy.length - 1}
                          onClick={() => handleMoveMainCat(mainCat, 'down')}
                          className="w-full px-3 py-1.5 text-left hover:bg-zinc-50 dark:hover:bg-zinc-900 flex items-center gap-2 cursor-pointer disabled:opacity-40"
                         tint={0.5}>
                          <ArrowDown className="w-3.5 h-3.5 text-zinc-500" strokeWidth={1.5} />
                          <span>নিচে সরান</span>
                        </GlassButton>

                        <div className="my-1 border-t border-zinc-100 dark:border-zinc-800" />

                        <GlassButton
                          onClick={() => { setActiveMenuId(null); onDeleteMainCat(mainCat); }}
                          className="w-full px-3 py-1.5 text-left hover:bg-rose-50 dark:hover:bg-rose-950/30 text-rose-600 dark:text-rose-400 font-semibold flex items-center gap-2 cursor-pointer"
                         tint={0.5}>
                          <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                          <span>ক্যাটাগরি ডিলিট</span>
                        </GlassButton>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* SUBCATEGORIES INDENTED UNDERNEATH */}
              {isExpanded && hasSubs && (
                <div className="pl-5 space-y-0.5 border-l border-zinc-200 dark:border-zinc-800 ml-3 py-0.5">
                  {mainCat.subcategories.map((sub, subIdx) => {
                    const isSubSelected = selectedCategory === mainCat.id && (selectedSubcategory === sub.id || selectedSubcategory === sub.slug);
                    const subMenuKey = `sub-${sub.id}`;

                    return (
                      <div
                        key={sub.id}
                        data-active-cat={isSubSelected ? 'true' : undefined}
                        className={`group relative flex items-center justify-between px-2 py-1.5 rounded-[8px] transition-colors border ${
                          isSubSelected
                            ? 'bg-orange-50 dark:bg-orange-950/30 border-orange-200 dark:border-orange-900/50 text-[#c2410c] dark:text-orange-400 font-semibold'
                            : 'border-transparent text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-900 font-normal'
                        }`}
                      >
                        <GlassButton
                          type="button"
                          onClick={() => handleSelect(mainCat.id, sub.id)}
                          className="flex-1 flex items-center gap-2 min-w-0 text-left cursor-pointer"
                         tint={0.5}>
                          <div className="w-6 h-6 rounded-md bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 overflow-hidden shrink-0 flex items-center justify-center">
                            {sub.image ? (
                              <img src={getCategoryMediaUrl(sub.image)} alt="" width={24} height={24} loading="lazy" decoding="async" className="w-full h-full object-cover" />
                            ) : (
                              <ImageIcon className="w-3 h-3 text-zinc-400" strokeWidth={1.5} />
                            )}
                          </div>
                          <span className="truncate">{sub.name}</span>
                        </GlassButton>

                        <div className="flex items-center gap-1 shrink-0">
                          <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono tabular-nums font-semibold ${
                            isSubSelected
                              ? 'bg-[#c2410c] text-white'
                              : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 border border-zinc-200 dark:border-zinc-800'
                          }`}>
                            {toBengaliNumber(sub.count)}
                          </span>

                          {/* Subcategory Menu */}
                          <div className="relative">
                            <GlassButton
                              onClick={(e) => {
                                e.stopPropagation();
                                setActiveMenuId(activeMenuId === subMenuKey ? null : subMenuKey);
                              }}
                              className="p-1 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200 rounded-md transition-colors cursor-pointer"
                             tint={0.5}>
                              <MoreVertical className="w-3 h-3" strokeWidth={1.5} />
                            </GlassButton>

                            {activeMenuId === subMenuKey && (
                              <div
                                ref={menuRef}
                                className="absolute right-0 top-6 z-30 w-40 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[10px] shadow-sm py-1 text-[11px] font-medium text-zinc-700 dark:text-zinc-300"
                              >
                                <GlassButton
                                  onClick={() => { setActiveMenuId(null); onEditSubCat(sub); }}
                                  className="w-full px-3 py-1.5 text-left hover:bg-zinc-50 dark:hover:bg-zinc-900 flex items-center gap-2 cursor-pointer"
                                 tint={0.5}>
                                  <Edit3 className="w-3.5 h-3.5 text-zinc-500" strokeWidth={1.5} />
                                  <span>এডিট সাব-ক্যাটাগরি</span>
                                </GlassButton>

                                <GlassButton
                                  disabled={subIdx === 0}
                                  onClick={() => handleMoveSubCat(sub, 'up')}
                                  className="w-full px-3 py-1.5 text-left hover:bg-zinc-50 dark:hover:bg-zinc-900 flex items-center gap-2 cursor-pointer disabled:opacity-40"
                                 tint={0.5}>
                                  <ArrowUp className="w-3.5 h-3.5 text-zinc-500" strokeWidth={1.5} />
                                  <span>উপরে সরান</span>
                                </GlassButton>

                                <GlassButton
                                  disabled={subIdx === mainCat.subcategories.length - 1}
                                  onClick={() => handleMoveSubCat(sub, 'down')}
                                  className="w-full px-3 py-1.5 text-left hover:bg-zinc-50 dark:hover:bg-zinc-900 flex items-center gap-2 cursor-pointer disabled:opacity-40"
                                 tint={0.5}>
                                  <ArrowDown className="w-3.5 h-3.5 text-zinc-500" strokeWidth={1.5} />
                                  <span>নিচে সরান</span>
                                </GlassButton>

                                <div className="my-1 border-t border-zinc-100 dark:border-zinc-800" />

                                <GlassButton
                                  onClick={() => { setActiveMenuId(null); onDeleteSubCat(sub); }}
                                  className="w-full px-3 py-1.5 text-left hover:bg-rose-50 dark:hover:bg-rose-950/30 text-rose-600 dark:text-rose-400 font-semibold flex items-center gap-2 cursor-pointer"
                                 tint={0.5}>
                                  <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                                  <span>ডিলিট</span>
                                </GlassButton>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}

        {/* BOTTOM ROW: UNCATEGORIZED PRODUCTS */}
        <GlassButton
          onClick={() => handleSelect('uncategorized')}
          className={`w-full flex items-center justify-between px-2.5 py-2 rounded-[8px] transition-colors text-left cursor-pointer border mt-3 ${
            selectedCategory === 'uncategorized'
              ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900/50 text-amber-800 dark:text-amber-300 font-semibold'
              : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 font-medium'
          }`}
         material="tinted" tint={0.5}>
          <div className="flex items-center gap-2 min-w-0">
            <div className={`w-6 h-6 rounded-md flex items-center justify-center shrink-0 ${
              selectedCategory === 'uncategorized'
                ? 'bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-400'
                : 'bg-zinc-200 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400'
            }`}>
              <HelpCircle className="w-3.5 h-3.5" strokeWidth={1.5} />
            </div>
            <span className="truncate">অশ্রেণীভুক্ত (Uncategorized)</span>
          </div>
          <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono tabular-nums font-semibold ${
            selectedCategory === 'uncategorized'
              ? 'bg-amber-600 text-white'
              : 'bg-zinc-200 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300'
          }`}>
            {toBengaliNumber(uncategorizedCount)}
          </span>
        </GlassButton>
      </div>

    </div>
  );
}
