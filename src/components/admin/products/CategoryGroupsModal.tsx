import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  X,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  Search,
  Check,
  FolderKanban,
  Eye,
  EyeOff,
  Save,
  AlertCircle,
  Image as ImageIcon,
  Layers,
  Upload,
  Loader2,
} from 'lucide-react';
import { MainCategorySection, toBengaliNumber } from '../../../data/categoryCatalog';
import {
  CategoryGroup,
  buildGroupSlugId,
  getGroupStats,
  saveCategoryGroups,
} from '../../../lib/categoryGroupService';
import { compressImageToBlob, getCategoryMediaUrl } from '../../../lib/imageOptimizer';
import { uploadToSiteAssets } from '../../../lib/storageService';
import { GlassButton } from '@/components/liquid-glass';

interface CategoryGroupsModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialGroups: CategoryGroup[];
  categoriesHierarchy: MainCategorySection[];
  onSaved: (savedGroups: CategoryGroup[]) => void;
}

export default function CategoryGroupsModal({
  isOpen,
  onClose,
  initialGroups,
  categoriesHierarchy,
  onSaved,
}: CategoryGroupsModalProps) {
  const [draftGroups, setDraftGroups] = useState<CategoryGroup[]>([]);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [catSearch, setCatSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [previewImgFailed, setPreviewImgFailed] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const cloned = initialGroups.map((g) => ({
      ...g,
      categoryIds: Array.isArray(g.categoryIds) ? [...g.categoryIds] : [],
    }));
    setDraftGroups(cloned);
    setSelectedGroupId(cloned[0]?.id || null);
    setCatSearch('');
    setErrorMsg(null);
    setHasUnsavedChanges(false);
    setPreviewImgFailed(false);
  }, [isOpen, initialGroups]);

  const selectedGroup = useMemo(
    () => draftGroups.find((g) => g.id === selectedGroupId) || null,
    [draftGroups, selectedGroupId]
  );

  useEffect(() => {
    setPreviewImgFailed(false);
  }, [selectedGroupId, selectedGroup?.imageUrl]);

  const selectedGroupStats = useMemo(
    () =>
      selectedGroup
        ? getGroupStats(selectedGroup, categoriesHierarchy)
        : { categoriesCount: 0, subcategoriesCount: 0, productsCount: 0, previewImages: [] },
    [selectedGroup, categoriesHierarchy]
  );

  // Map each category ID to the names of other groups it belongs to
  const categoryOtherGroupsMap = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const g of draftGroups) {
      if (g.id === selectedGroupId) continue;
      for (const cid of g.categoryIds) {
        const list = map.get(cid) || [];
        list.push(g.nameBn || g.name);
        map.set(cid, list);
      }
    }
    return map;
  }, [draftGroups, selectedGroupId]);

  const filteredCategories = useMemo(() => {
    const q = catSearch.trim().toLowerCase();
    if (!q) return categoriesHierarchy;
    return categoriesHierarchy.filter(
      (cat) =>
        (cat.nameBn || '').toLowerCase().includes(q) ||
        (cat.name || '').toLowerCase().includes(q) ||
        (cat.id || '').toLowerCase().includes(q) ||
        cat.subcategories.some((s) => (s.name || '').toLowerCase().includes(q))
    );
  }, [categoriesHierarchy, catSearch]);

  if (!isOpen) return null;

  const updateSelectedGroup = (patch: Partial<CategoryGroup>) => {
    if (!selectedGroupId) return;
    setDraftGroups((prev) =>
      prev.map((g) => (g.id === selectedGroupId ? { ...g, ...patch } : g))
    );
    setHasUnsavedChanges(true);
    setErrorMsg(null);
  };

  const handleAddNewGroup = () => {
    const nextIdx = draftGroups.length + 1;
    const newGroup: CategoryGroup = {
      id: buildGroupSlugId(`group-${nextIdx}`),
      name: '',
      nameBn: '',
      description: '',
      imageUrl: '',
      categoryIds: [],
      sortOrder: nextIdx,
      isActive: true,
      createdAt: new Date().toISOString(),
    };
    setDraftGroups((prev) => [...prev, newGroup]);
    setSelectedGroupId(newGroup.id);
    setHasUnsavedChanges(true);
    setErrorMsg(null);
  };

  const handleDeleteGroup = (groupId: string) => {
    setDraftGroups((prev) => {
      const next = prev.filter((g) => g.id !== groupId);
      if (selectedGroupId === groupId) {
        setSelectedGroupId(next[0]?.id || null);
      }
      return next;
    });
    setHasUnsavedChanges(true);
    setErrorMsg(null);
  };

  const handleMoveGroup = (index: number, direction: 'up' | 'down') => {
    const targetIdx = direction === 'up' ? index - 1 : index + 1;
    if (targetIdx < 0 || targetIdx >= draftGroups.length) return;
    setDraftGroups((prev) => {
      const next = [...prev];
      const temp = next[index];
      next[index] = next[targetIdx];
      next[targetIdx] = temp;
      return next.map((g, i) => ({ ...g, sortOrder: i + 1 }));
    });
    setHasUnsavedChanges(true);
  };

  const handleToggleCategory = (catId: string) => {
    if (!selectedGroup) return;
    const exists = selectedGroup.categoryIds.includes(catId);
    const nextIds = exists
      ? selectedGroup.categoryIds.filter((id) => id !== catId)
      : [...selectedGroup.categoryIds, catId];
    updateSelectedGroup({ categoryIds: nextIds });
  };

  const handleSelectAllFiltered = () => {
    if (!selectedGroup) return;
    const merged = Array.from(
      new Set([...selectedGroup.categoryIds, ...filteredCategories.map((c) => c.id)])
    );
    updateSelectedGroup({ categoryIds: merged });
  };

  const handleClearSelectedCategories = () => {
    if (!selectedGroup) return;
    updateSelectedGroup({ categoryIds: [] });
  };

  const handleCoverImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !selectedGroup) return;

    setErrorMsg(null);
    setUploadingImage(true);
    try {
      const compressed = await compressImageToBlob(file, 900, 900, 0.85, 180 * 1024);
      const res = await uploadToSiteAssets(compressed, 'categories');
      if (res.url) {
        updateSelectedGroup({ imageUrl: res.url });
        setPreviewImgFailed(false);
      } else {
        setErrorMsg(res.error || 'ছবি আপলোড করা যায়নি। সরাসরি ছবির URL দিন।');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'ছবি প্রসেস বা আপলোড করতে সমস্যা হয়েছে।');
    } finally {
      setUploadingImage(false);
      e.target.value = '';
    }
  };

  const handleSaveAll = async () => {
    setErrorMsg(null);

    // Validate names
    for (let i = 0; i < draftGroups.length; i++) {
      const g = draftGroups[i];
      if (!g.nameBn.trim() && !g.name.trim()) {
        setSelectedGroupId(g.id);
        setErrorMsg(`${toBengaliNumber(i + 1)} নম্বর গ্রুপের নাম লিখুন।`);
        return;
      }
    }

    setSaving(true);
    try {
      const saved = await saveCategoryGroups(draftGroups);
      setHasUnsavedChanges(false);
      onSaved(saved);
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'গ্রুপ ক্যাটাগরি সংরক্ষণ করতে সমস্যা হয়েছে।');
    } finally {
      setSaving(false);
    }
  };

  const activeGroupsCount = draftGroups.filter((g) => g.isActive).length;

  return (
    <div className="fixed inset-0 z-[85] bg-zinc-950/60 flex items-center justify-center p-2 sm:p-4">
      <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-2xl w-full max-w-5xl max-h-[92vh] flex flex-col shadow-xl overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-3 bg-zinc-50/70 dark:bg-zinc-900/50 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-[10px] bg-orange-50 dark:bg-orange-950/40 border border-orange-200 dark:border-orange-900/60 text-[#c2410c] dark:text-orange-400 flex items-center justify-center shrink-0">
              <FolderKanban className="w-5 h-5" strokeWidth={1.5} />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-zinc-900 dark:text-zinc-100 truncate">
                গ্রুপ ক্যাটাগরি ম্যানেজার (Group Categories)
              </h2>
              <p className="text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400 truncate">
                যেমন: গ্যাজেট আইটেম, ফ্যাশন আইটেম — একাধিক ক্যাটাগরি একসাথে গ্রুপ করে বড় ড্যাশবোর্ডে দেখান
              </p>
            </div>
          </div>

          <GlassButton
            type="button"
            onClick={onClose}
            className="p-2 rounded-[10px] text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
            aria-label="বন্ধ করুন"
           tint={0.5}>
            <X className="w-5 h-5" strokeWidth={1.5} />
          </GlassButton>
        </div>

        {/* Error banner */}
        {errorMsg && (
          <div className="mx-4 sm:mx-6 mt-3 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 flex items-start gap-2 text-xs text-rose-700 dark:text-rose-300 shrink-0">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.5} />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Body: Two-Pane Layout */}
        <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-12 overflow-hidden">
          {/* Left: Groups List */}
          <div className="md:col-span-4 border-b md:border-b-0 md:border-r border-zinc-200 dark:border-zinc-800 flex flex-col min-h-[180px] max-h-[260px] md:max-h-none md:min-h-0 overflow-hidden bg-zinc-50/40 dark:bg-zinc-900/20">
            <div className="p-3 border-b border-zinc-200/80 dark:border-zinc-800 flex items-center justify-between gap-2 shrink-0">
              <span className="text-xs font-bold text-zinc-700 dark:text-zinc-300">
                তৈরি করা গ্রুপ ({toBengaliNumber(draftGroups.length)})
              </span>
              <GlassButton
                type="button"
                onClick={handleAddNewGroup}
                className="h-8 px-3 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[8px] text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition-colors"
               size="sm" material="tinted" tint={0.5}>
                <Plus className="w-3.5 h-3.5" strokeWidth={1.75} />
                <span>নতুন গ্রুপ</span>
              </GlassButton>
            </div>

            <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
              {draftGroups.length === 0 ? (
                <div className="p-5 text-center border border-dashed border-zinc-300 dark:border-zinc-700 rounded-xl bg-white dark:bg-zinc-900/40 space-y-2">
                  <FolderKanban className="w-7 h-7 text-zinc-400 mx-auto" strokeWidth={1.5} />
                  <p className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                    কোনো গ্রুপ তৈরি করা হয়নি
                  </p>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
                    গ্রুপ না থাকলে প্রোডাক্ট ড্যাশবোর্ড আগের মতোই ডিফল্ট অবস্থায় দেখাবে।
                  </p>
                </div>
              ) : (
                draftGroups.map((group, idx) => {
                  const isSelected = group.id === selectedGroupId;
                  const stats = getGroupStats(group, categoriesHierarchy);
                  return (
                    <div
                      key={group.id}
                      onClick={() => setSelectedGroupId(group.id)}
                      className={`p-2.5 rounded-xl border transition-colors cursor-pointer space-y-2 ${
                        isSelected
                          ? 'bg-orange-50 dark:bg-orange-950/30 border-[#c2410c]'
                          : 'bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-zinc-900 dark:text-zinc-100 truncate">
                            {group.nameBn || group.name || `নতুন গ্রুপ ${toBengaliNumber(idx + 1)}`}
                          </div>
                          {group.name && group.name !== group.nameBn && (
                            <div className="text-[10.5px] text-zinc-500 dark:text-zinc-400 truncate">
                              {group.name}
                            </div>
                          )}
                        </div>
                        <span
                          className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold shrink-0 ${
                            group.isActive
                              ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                              : 'bg-zinc-200 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400'
                          }`}
                        >
                          {group.isActive ? 'সক্রিয়' : 'লুকানো'}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-zinc-100 dark:border-zinc-800">
                        <span className="text-[10.5px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                          {toBengaliNumber(stats.categoriesCount)} ক্যাটাগরি ·{' '}
                          {toBengaliNumber(stats.subcategoriesCount)} সাব
                        </span>
                        <div
                          className="flex items-center gap-0.5"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <GlassButton
                            type="button"
                            disabled={idx === 0}
                            onClick={() => handleMoveGroup(idx, 'up')}
                            className="p-1 rounded hover:bg-zinc-200/70 dark:hover:bg-zinc-800 text-zinc-500 disabled:opacity-30 cursor-pointer"
                            title="উপরে সরান"
                           tint={0.5}>
                            <ArrowUp className="w-3.5 h-3.5" strokeWidth={1.5} />
                          </GlassButton>
                          <GlassButton
                            type="button"
                            disabled={idx === draftGroups.length - 1}
                            onClick={() => handleMoveGroup(idx, 'down')}
                            className="p-1 rounded hover:bg-zinc-200/70 dark:hover:bg-zinc-800 text-zinc-500 disabled:opacity-30 cursor-pointer"
                            title="নিচে সরান"
                           tint={0.5}>
                            <ArrowDown className="w-3.5 h-3.5" strokeWidth={1.5} />
                          </GlassButton>
                          <GlassButton
                            type="button"
                            onClick={() => {
                              setDraftGroups((prev) =>
                                prev.map((g) =>
                                  g.id === group.id ? { ...g, isActive: !g.isActive } : g
                                )
                              );
                              setHasUnsavedChanges(true);
                            }}
                            className="p-1 rounded hover:bg-zinc-200/70 dark:hover:bg-zinc-800 text-zinc-500 cursor-pointer"
                            title={group.isActive ? 'লুকান' : 'সক্রিয় করুন'}
                           tint={0.5}>
                            {group.isActive ? (
                              <Eye className="w-3.5 h-3.5" strokeWidth={1.5} />
                            ) : (
                              <EyeOff className="w-3.5 h-3.5" strokeWidth={1.5} />
                            )}
                          </GlassButton>
                          <GlassButton
                            type="button"
                            onClick={() => handleDeleteGroup(group.id)}
                            className="p-1 rounded hover:bg-rose-100 dark:hover:bg-rose-950/60 text-rose-500 cursor-pointer"
                            title="ডিলিট করুন"
                           tint={0.5}>
                            <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                          </GlassButton>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Right: Group Editor */}
          <div className="md:col-span-8 flex flex-col min-h-0 overflow-y-auto p-4 sm:p-5 space-y-4">
            {!selectedGroup ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center py-12 space-y-3">
                <div className="w-14 h-14 rounded-2xl bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-900/50 flex items-center justify-center text-[#c2410c] dark:text-orange-400">
                  <FolderKanban className="w-7 h-7" strokeWidth={1.5} />
                </div>
                <div className="space-y-1 max-w-sm">
                  <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                    প্রথম গ্রুপ ক্যাটাগরি তৈরি করুন
                  </h3>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                    “নতুন গ্রুপ” বাটনে ক্লিক করে গ্যাজেট আইটেম বা ফ্যাশন আইটেমের মতো আলাদা গ্রুপ তৈরি করুন এবং পছন্দমতো ক্যাটাগরিগুলো যুক্ত করুন।
                  </p>
                </div>
                <GlassButton
                  type="button"
                  onClick={handleAddNewGroup}
                  className="h-9 px-4 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                 material="tinted" tint={0.5}>
                  <Plus className="w-4 h-4" strokeWidth={1.75} />
                  <span>নতুন গ্রুপ তৈরি করুন</span>
                </GlassButton>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                      গ্রুপের বাংলা নাম <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      value={selectedGroup.nameBn}
                      onChange={(e) =>
                        updateSelectedGroup({ nameBn: e.target.value })
                      }
                      placeholder="যেমন: গ্যাজেট আইটেম"
                      className="w-full h-10 px-3 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                      ইংরেজি নাম (ঐচ্ছিক)
                    </label>
                    <input
                      type="text"
                      value={selectedGroup.name}
                      onChange={(e) =>
                        updateSelectedGroup({ name: e.target.value })
                      }
                      placeholder="যেমন: Gadget Items"
                      className="w-full h-10 px-3 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                    />
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="space-y-1">
                    <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                      সংক্ষিপ্ত বিবরণ (ঐচ্ছিক)
                    </label>
                    <input
                      type="text"
                      value={selectedGroup.description || ''}
                      onChange={(e) =>
                        updateSelectedGroup({ description: e.target.value })
                      }
                      placeholder="যেমন: ঘড়ি, ইয়ারবাড ও স্মার্ট এক্সেসরিজ"
                      className="w-full h-10 px-3 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                    />
                  </div>

                  {/* Cover Image Upload + URL + Live Card Preview */}
                  <div className="p-3 rounded-xl bg-zinc-50/70 dark:bg-zinc-900/40 border border-zinc-200 dark:border-zinc-800 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                        <ImageIcon className="w-3.5 h-3.5 text-[#c2410c]" strokeWidth={1.5} />
                        <span>গ্রুপের কভার ছবি (আপলোড বা লিংক)</span>
                      </label>
                      {selectedGroup.imageUrl && (
                        <GlassButton
                          type="button"
                          onClick={() => updateSelectedGroup({ imageUrl: '' })}
                          className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                         tint={0.5}>
                          ছবি সরান
                        </GlassButton>
                      )}
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="url"
                        value={selectedGroup.imageUrl || ''}
                        onChange={(e) => {
                          setPreviewImgFailed(false);
                          updateSelectedGroup({ imageUrl: e.target.value });
                        }}
                        placeholder="https://... অথবা পাশের আপলোড বাটনে ক্লিক করুন"
                        className="flex-1 h-10 px-3 rounded-[10px] bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                      />
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*"
                        onChange={(e) => void handleCoverImageUpload(e)}
                        className="hidden"
                      />
                      <GlassButton
                        type="button"
                        disabled={uploadingImage}
                        onClick={() => fileInputRef.current?.click()}
                        className="h-10 px-4 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100 rounded-[10px] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-60"
                       material="tinted" tint={0.5}>
                        {uploadingImage ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin text-[#c2410c]" strokeWidth={1.75} />
                            <span>আপলোড হচ্ছে...</span>
                          </>
                        ) : (
                          <>
                            <Upload className="w-4 h-4 text-[#c2410c]" strokeWidth={1.75} />
                            <span>ছবি আপলোড</span>
                          </>
                        )}
                      </GlassButton>
                    </div>

                    {previewImgFailed && selectedGroup.imageUrl && (
                      <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
                        এই ছবির লিংকটি লোড হচ্ছে না — সরাসরি ছবি আপলোড করুন অথবা সঠিক HTTPS লিংক দিন।
                      </p>
                    )}

                    {/* Live Preview of how the group card fills on the Product Dashboard */}
                    <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-3 flex items-center gap-3.5">
                      <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-xl overflow-hidden border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 shrink-0 flex items-center justify-center">
                        {selectedGroup.imageUrl && !previewImgFailed ? (
                          <img
                            src={getCategoryMediaUrl(selectedGroup.imageUrl)}
                            alt={selectedGroup.nameBn || selectedGroup.name}
                            onError={() => setPreviewImgFailed(true)}
                            className="w-full h-full object-cover"
                          />
                        ) : selectedGroupStats.previewImages.length > 0 ? (
                          <div
                            className={`w-full h-full p-1 grid gap-1 ${
                              selectedGroupStats.previewImages.length === 1
                                ? 'grid-cols-1 grid-rows-1'
                                : 'grid-cols-2 grid-rows-2'
                            }`}
                          >
                            {selectedGroupStats.previewImages.slice(0, 4).map((img, i) => (
                              <img
                                key={`${img}-${i}`}
                                src={getCategoryMediaUrl(img)}
                                alt=""
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover rounded-[4px]"
                              />
                            ))}
                          </div>
                        ) : (
                          <Layers className="w-7 h-7 text-[#c2410c]/70" strokeWidth={1.5} />
                        )}
                      </div>

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
                          লাইভ প্রিভিউ (ড্যাশবোর্ডে যেমন দেখাবে)
                        </div>
                        <div className="text-sm sm:text-base font-bold text-zinc-900 dark:text-white truncate">
                          {selectedGroup.nameBn || selectedGroup.name || 'গ্রুপের নাম'}
                        </div>
                        <div className="text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                          {toBengaliNumber(selectedGroupStats.categoriesCount)} ক্যাটাগরি ·{' '}
                          {toBengaliNumber(selectedGroupStats.subcategoriesCount)} সাব ·{' '}
                          {toBengaliNumber(selectedGroupStats.productsCount)} প্রোডাক্ট
                        </div>
                        {!selectedGroup.imageUrl && (
                          <div className="text-[10.5px] text-zinc-400">
                            কাস্টম ছবি না দিলে নির্বাচিত ক্যাটাগরিগুলোর ছবি থেকে অটো কোলাজ হবে।
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Category Assignment Section */}
                <div className="border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden flex flex-col">
                  <div className="px-3.5 py-2.5 bg-zinc-50 dark:bg-zinc-900/70 border-b border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Layers className="w-4 h-4 text-[#c2410c]" strokeWidth={1.5} />
                      <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100">
                        এই গ্রুপে যে ক্যাটাগরিগুলো থাকবে ({toBengaliNumber(selectedGroup.categoryIds.length)} নির্বাচিত)
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-[11px]">
                      <GlassButton
                        type="button"
                        onClick={handleSelectAllFiltered}
                        className="font-semibold text-[#c2410c] dark:text-orange-400 hover:underline cursor-pointer"
                       tint={0.5}>
                        সব নির্বাচন
                      </GlassButton>
                      <span className="text-zinc-300 dark:text-zinc-700">|</span>
                      <GlassButton
                        type="button"
                        onClick={handleClearSelectedCategories}
                        className="font-semibold text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 hover:underline cursor-pointer"
                       tint={0.5}>
                        মুছুন
                      </GlassButton>
                    </div>
                  </div>

                  <div className="p-2.5 border-b border-zinc-100 dark:border-zinc-800/80">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" strokeWidth={1.5} />
                      <input
                        type="text"
                        value={catSearch}
                        onChange={(e) => setCatSearch(e.target.value)}
                        placeholder="ক্যাটাগরি বা সাব-ক্যাটাগরি দিয়ে খুঁজুন..."
                        className="w-full h-9 pl-8 pr-3 rounded-[8px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                      />
                    </div>
                  </div>

                  <div className="p-2.5 max-h-[280px] overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {filteredCategories.length === 0 ? (
                      <div className="col-span-full py-6 text-center text-xs text-zinc-400">
                        কোনো ক্যাটাগরি পাওয়া যায়নি।
                      </div>
                    ) : (
                      filteredCategories.map((cat) => {
                        const checked = selectedGroup.categoryIds.includes(cat.id);
                        const otherGroups = categoryOtherGroupsMap.get(cat.id) || [];
                        const thumb = cat.subcategories.find((s) => s.image)?.image || '';

                        return (
                          <GlassButton
                            key={cat.id}
                            type="button"
                            onClick={() => handleToggleCategory(cat.id)}
                            className={`w-full text-left p-2.5 rounded-xl border transition-colors flex items-center gap-2.5 cursor-pointer ${
                              checked
                                ? 'bg-orange-50 dark:bg-orange-950/30 border-[#c2410c] text-zinc-900 dark:text-zinc-100'
                                : 'bg-white dark:bg-zinc-900/50 border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700 text-zinc-800 dark:text-zinc-200'
                            }`}
                           material="tinted" tint={0.5}>
                            <span
                              className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                                checked
                                  ? 'bg-[#c2410c] border-[#c2410c] text-white'
                                  : 'bg-white dark:bg-zinc-900 border-zinc-300 dark:border-zinc-700'
                              }`}
                            >
                              {checked && <Check className="w-3.5 h-3.5" strokeWidth={2.5} />}
                            </span>

                            <div className="w-8 h-8 rounded-lg bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 overflow-hidden shrink-0 flex items-center justify-center">
                              {thumb ? (
                                <img
                                  src={getCategoryMediaUrl(thumb)}
                                  alt=""
                                  className="w-full h-full object-cover"
                                  loading="lazy"
                                  referrerPolicy="no-referrer"
                                />
                              ) : (
                                <Layers className="w-3.5 h-3.5 text-zinc-400" strokeWidth={1.5} />
                              )}
                            </div>

                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-semibold truncate">
                                {cat.nameBn || cat.name}
                              </div>
                              <div className="text-[10.5px] text-zinc-500 dark:text-zinc-400 tabular-nums truncate">
                                {toBengaliNumber(cat.subcategories.length)} সাব ·{' '}
                                {toBengaliNumber(cat.totalCount || 0)} প্রোডাক্ট
                              </div>
                              {otherGroups.length > 0 && (
                                <div className="text-[10px] text-amber-700 dark:text-amber-400 truncate mt-0.5">
                                  অন্য গ্রুপ: {otherGroups.join(', ')}
                                </div>
                              )}
                            </div>
                          </GlassButton>
                        );
                      })
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
            {activeGroupsCount === 0
              ? 'কোনো সক্রিয় গ্রুপ নেই — প্রোডাক্ট ড্যাশবোর্ড আগের মতোই ডিফল্ট দেখাবে।'
              : `মোট ${toBengaliNumber(activeGroupsCount)}টি সক্রিয় গ্রুপ প্রোডাক্ট ড্যাশবোর্ডে বড় কার্ড আকারে দেখাবে।`}
          </p>
          <div className="flex items-center gap-2 ml-auto">
            <GlassButton
              type="button"
              onClick={onClose}
              disabled={saving}
              className="h-9 px-4 rounded-[10px] bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-semibold text-zinc-700 dark:text-zinc-300 cursor-pointer disabled:opacity-50"
             material="tinted" tint={0.5}>
              বাতিল
            </GlassButton>
            <GlassButton
              type="button"
              onClick={() => void handleSaveAll()}
              disabled={saving}
              className="h-9 px-5 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
             material="tinted" tint={0.5}>
              <Save className="w-4 h-4" strokeWidth={1.5} />
              <span>
                {saving
                  ? 'সংরক্ষণ হচ্ছে...'
                  : hasUnsavedChanges
                  ? 'পরিবর্তন সেভ করুন'
                  : 'সেভ করুন'}
              </span>
            </GlassButton>
          </div>
        </div>
      </div>
    </div>
  );
}
