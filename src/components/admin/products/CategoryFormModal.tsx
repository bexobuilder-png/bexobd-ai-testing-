import React, { useState, useEffect, useRef } from 'react';
import { X, FolderPlus, FilePlus, Image as ImageIcon, Upload, Check, AlertCircle, ArrowRightLeft } from 'lucide-react';
import { MainCategorySection, SubCategoryItem, toBengaliNumber } from '../../../data/categoryCatalog';
import { addMainCategory, addSubCategory, editMainCategory, editSubCategory, CreatedCategoryResult, EditSubCategoryResult } from '../../../lib/catalogHierarchyService';
import { compressImageToBlob, handleHdImageError } from '../../../lib/imageOptimizer';
import { uploadToSiteAssets } from '../../../lib/storageService';
import { GlassButton } from '@/components/liquid-glass';

export type CategoryFormSuccessResult = EditSubCategoryResult | CreatedCategoryResult;

interface CategoryFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (result?: CategoryFormSuccessResult) => Promise<void>;
  mode: 'create-main' | 'create-sub' | 'edit-main' | 'edit-sub';
  initialMainCat?: MainCategorySection | null;
  initialSubCat?: SubCategoryItem | null;
  targetMainCatId?: string;
  categoriesHierarchy: MainCategorySection[];
}

export default function CategoryFormModal({
  isOpen,
  onClose,
  onSuccess,
  mode,
  initialMainCat,
  initialSubCat,
  targetMainCatId,
  categoriesHierarchy
}: CategoryFormModalProps) {
  const [nameBn, setNameBn] = useState('');
  const [nameEn, setNameEn] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [selectedParentId, setSelectedParentId] = useState('');
  const [sortOrder, setSortOrder] = useState<number | ''>('');
  
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const categoriesHierarchyRef = useRef<MainCategorySection[]>(categoriesHierarchy);
  const initializedModalKeyRef = useRef<string | null>(null);

  useEffect(() => {
    categoriesHierarchyRef.current = categoriesHierarchy;
  }, [categoriesHierarchy]);

  useEffect(() => {
    if (!isOpen) {
      initializedModalKeyRef.current = null;
      return;
    }

    const modalKey = `${mode}::${initialMainCat?.id || ''}::${initialSubCat?.id || ''}::${targetMainCatId || ''}`;
    if (initializedModalKeyRef.current === modalKey) {
      return;
    }
    initializedModalKeyRef.current = modalKey;

    const hierarchy = categoriesHierarchyRef.current;
    setErrorMessage('');

    if (mode === 'edit-main' && initialMainCat) {
      setNameBn(initialMainCat.nameBn || '');
      setNameEn(initialMainCat.name || '');
      setSortOrder(initialMainCat.sortOrder ?? 1);
    } else if (mode === 'edit-sub' && initialSubCat) {
      setNameBn(initialSubCat.name || '');
      setImageUrl(initialSubCat.image || '');
      setSelectedParentId(initialSubCat.categoryId || '');
      setSortOrder(initialSubCat.sortOrder ?? 1);
    } else if (mode === 'create-sub') {
      setNameBn('');
      setImageUrl('');
      const parentId = targetMainCatId || hierarchy[0]?.id || '';
      setSelectedParentId(parentId);
      const parent = hierarchy.find(c => c.id === parentId);
      const nextOrder = (parent?.subcategories?.length || 0) + 1;
      setSortOrder(nextOrder);
    } else {
      // create-main
      setNameBn('');
      setNameEn('');
      setSortOrder(hierarchy.length + 1);
    }
  }, [isOpen, mode, initialMainCat, initialSubCat, targetMainCatId]);

  if (!isOpen) return null;

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setErrorMessage('');
    try {
      const blob = await compressImageToBlob(file, 400, 400, 0.85, 80 * 1024);
      const res = await uploadToSiteAssets(blob, 'categories');
      if (res.url) {
        setImageUrl(res.url);
      } else {
        setErrorMessage(res.error || 'স্টোরেজে ছবি আপলোড ব্যর্থ হয়েছে। সরাসরি URL দিন।');
      }
    } catch (err) {
      console.warn('Image upload error:', err);
      setErrorMessage('ছবি প্রসেস ও আপলোড করতে সমস্যা হয়েছে।');
    } finally {
      e.target.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nameBn.trim()) {
      setErrorMessage('ক্যাটাগরির নাম দেওয়া বাধ্যতামূলক');
      return;
    }

    setIsSubmitting(true);
    setErrorMessage('');

    try {
      let actionResult: CategoryFormSuccessResult | undefined;

      if (mode === 'create-main') {
        actionResult = await addMainCategory({
          nameBn: nameBn.trim(),
          nameEn: nameEn.trim() || undefined,
          sortOrder: sortOrder !== '' ? Number(sortOrder) : undefined
        });
      } else if (mode === 'edit-main' && initialMainCat) {
        await editMainCategory(initialMainCat.id, {
          nameBn: nameBn.trim(),
          nameEn: nameEn.trim() || undefined,
          sortOrder: sortOrder !== '' ? Number(sortOrder) : undefined
        });
      } else if (mode === 'create-sub') {
        if (!selectedParentId) {
          setErrorMessage('মেইন ক্যাটাগরি নির্বাচন করুন');
          setIsSubmitting(false);
          return;
        }
        actionResult = await addSubCategory({
          mainCategoryId: selectedParentId,
          name: nameBn.trim(),
          image: imageUrl.trim() || undefined,
          sortOrder: sortOrder !== '' ? Number(sortOrder) : undefined
        });
      } else if (mode === 'edit-sub' && initialSubCat) {
        if (!selectedParentId) {
          setErrorMessage('মেইন ক্যাটাগরি নির্বাচন করুন');
          setIsSubmitting(false);
          return;
        }
        actionResult = await editSubCategory(initialSubCat.categoryId, initialSubCat.id, {
          name: nameBn.trim(),
          image: imageUrl.trim(),
          sortOrder: sortOrder !== '' ? Number(sortOrder) : undefined,
          targetMainCategoryId: selectedParentId,
        });
      }

      await onSuccess(actionResult);
      onClose();
    } catch (err: any) {
      console.error('Category action error:', err);
      setErrorMessage(err?.message || 'ক্যাটাগরি সংরক্ষণ করতে সমস্যা দেখা দিয়েছে');
    } finally {
      setIsSubmitting(false);
    }
  };

  const isSub = mode === 'create-sub' || mode === 'edit-sub';
  const titleText = 
    mode === 'create-main' ? 'নতুন মেইন ক্যাটাগরি যুক্ত করুন' :
    mode === 'edit-main' ? 'মেইন ক্যাটাগরি এডিট করুন' :
    mode === 'create-sub' ? 'নতুন সাব-ক্যাটাগরি যুক্ত করুন' :
    'সাব-ক্যাটাগরি এডিট করুন';

  return (
    <div className="fixed inset-0 bg-zinc-950/50 z-[110] flex items-center justify-center p-4">
      <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl w-full max-w-md shadow-sm overflow-hidden my-auto">
        
        {/* HEADER */}
        <div className="px-5 py-4 bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-[10px] bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-900/50 text-[#c2410c] dark:text-orange-400 flex items-center justify-center shrink-0">
              {isSub ? <FilePlus className="w-4 h-4" strokeWidth={1.5} /> : <FolderPlus className="w-4 h-4" strokeWidth={1.5} />}
            </div>
            <div>
              <h3 className="font-bold text-sm text-zinc-900 dark:text-zinc-50">{titleText}</h3>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                {isSub ? 'সাব-ক্যাটাগরির নাম, প্যারেন্ট ও ছবি যোগ করুন' : 'মেইন ক্যাটাগরির নাম ও ডিসপ্লে পজিশন সেট করুন'}
              </p>
            </div>
          </div>

          <GlassButton
            onClick={onClose}
            className="p-1.5 hover:bg-zinc-200/60 dark:hover:bg-zinc-800 rounded-[8px] text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors cursor-pointer"
           tint={0.5}>
            <X className="w-4 h-4" strokeWidth={1.5} />
          </GlassButton>
        </div>

        {/* FORM BODY */}
        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
          {errorMessage && (
            <div className="p-3 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 text-rose-800 dark:text-rose-300 rounded-[10px] flex items-center gap-2 font-semibold">
              <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" strokeWidth={1.5} />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Parent Category Selector (for creating or editing subcategory) */}
          {isSub && (
            <div>
              <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                মেইন (প্যারেন্ট) ক্যাটাগরি *
              </label>
              <select
                value={selectedParentId}
                onChange={(e) => {
                  const nextParentId = e.target.value;
                  setSelectedParentId(nextParentId);
                  if (mode === 'edit-sub' && initialSubCat) {
                    if (nextParentId !== initialSubCat.categoryId) {
                      const nextParent = categoriesHierarchy.find(c => c.id === nextParentId);
                      setSortOrder((nextParent?.subcategories?.length || 0) + 1);
                    } else {
                      setSortOrder(initialSubCat.sortOrder ?? 1);
                    }
                  } else if (mode === 'create-sub') {
                    const nextParent = categoriesHierarchy.find(c => c.id === nextParentId);
                    setSortOrder((nextParent?.subcategories?.length || 0) + 1);
                  }
                }}
                className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-xs font-semibold text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c] cursor-pointer"
              >
                {categoriesHierarchy.map(cat => (
                  <option key={cat.id} value={cat.id}>{cat.nameBn}</option>
                ))}
              </select>

              {mode === 'edit-sub' && initialSubCat && selectedParentId && selectedParentId !== initialSubCat.categoryId && (
                <div className="mt-2 p-2.5 rounded-[10px] bg-orange-50/80 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-900/50 text-[#9a3412] dark:text-orange-300 flex items-start gap-2 text-[11px] leading-snug">
                  <ArrowRightLeft className="w-3.5 h-3.5 text-[#c2410c] dark:text-orange-400 shrink-0 mt-0.5" strokeWidth={1.5} />
                  <span>
                    এই সাব-ক্যাটাগরি এবং এর অধীনে থাকা সব প্রোডাক্ট ({toBengaliNumber(initialSubCat.count)} টি) নতুন নির্বাচিত{' '}
                    <strong>{categoriesHierarchy.find(c => c.id === selectedParentId)?.nameBn || ''}</strong> ক্যাটাগরিতে স্থানান্তরিত হবে।
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Category Name (Bengali) */}
          <div>
            <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
              ক্যাটাগরির নাম (বাংলা) *
            </label>
            <input
              type="text"
              required
              placeholder="যেমন: শার্ট, পলো, থ্রি-পিস..."
              value={nameBn}
              onChange={(e) => setNameBn(e.target.value)}
              className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
            />
          </div>

          {/* Category Name (English) for Main Category */}
          {!isSub && (
            <div>
              <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                ইংরেজি নাম (ঐচ্ছিক URL Slug-এর জন্য)
              </label>
              <input
                type="text"
                placeholder="e.g. Mens Wear"
                value={nameEn}
                onChange={(e) => setNameEn(e.target.value)}
                className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
              />
            </div>
          )}

          {/* Image Upload / URL for Subcategory */}
          {isSub && (
            <div>
              <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                ক্যাটাগরি ছবি / আইকন (Image URL বা আপলোড)
              </label>
              <div className="flex gap-2 mb-2">
                <input
                  type="text"
                  placeholder="https://..."
                  value={imageUrl}
                  onChange={(e) => setImageUrl(e.target.value)}
                  className="flex-1 h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                />
                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handleFileUpload}
                  accept="image/*"
                  className="hidden"
                />
                <GlassButton
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="h-9 px-3 bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 font-semibold rounded-[10px] border border-zinc-200 dark:border-zinc-800 flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors"
                 material="tinted" tint={0.5}>
                  <Upload className="w-3.5 h-3.5 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />
                  <span>আপলোড</span>
                </GlassButton>
              </div>

              {imageUrl && (
                <div className="w-16 h-16 rounded-[10px] border border-zinc-200 dark:border-zinc-800 overflow-hidden bg-zinc-50 dark:bg-zinc-900 p-1 flex items-center justify-center">
                  <img src={imageUrl} alt="" width={64} height={64} loading="lazy" decoding="async" onError={handleHdImageError} className="w-full h-full object-contain" />
                </div>
              )}
            </div>
          )}

          {/* Sort Order Input */}
          <div>
            <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
              ক্রমিক নম্বর (Sort Order)
            </label>
            <input
              type="number"
              min="1"
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value === '' ? '' : Number(e.target.value))}
              className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-xs font-mono tabular-nums text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
            />
            <p className="text-[10px] text-zinc-400 mt-1">কম নম্বর আগের তালিকায় দেখাবে</p>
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
              disabled={isSubmitting || !nameBn.trim()}
              className="h-9 px-5 bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold rounded-[10px] transition-colors cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
             material="tinted" tint={0.5}>
              <Check className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span>{isSubmitting ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}</span>
            </GlassButton>
          </div>
        </form>

      </div>
    </div>
  );
}
