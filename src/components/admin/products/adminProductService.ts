import { supabase, isSupabaseConfigured } from '../../../lib/supabase';
import {
  AdminProductItem,
  clearProductQueryCaches,
  findOrCreateCategory,
  getCachedProducts,
  setCachedProducts,
  rowToAdminProduct,
  normalizeProductCodeDigits,
  generateSerialProductCodeBatch,
  ADMIN_PRODUCT_LIST_COLUMNS,
  buildAnchoredSlugOrFilters,
  escapePostgrestFilterTerm,
  slugMatchesCategoryNeedle,
} from '../../../lib/productsService';
import { refreshCacheVersionAfterMutation, setRealtimeSyncPaused } from '../../../lib/versionedCache';
import { upsertAdminProductInQueryCache } from '../../../lib/queryClient';
import { extractSizesFromDescription } from '../../../lib/extractSizesFromDescription';
import { recordSyncLog } from '../../../lib/syncLogService';
import {
  extractConfirmedDeletedIdsFromRpc,
  syncChangedProductIds,
  type ProductEventSyncOutcome,
} from '../../../lib/productEventSyncClient';
import { MainCategorySection } from '../../../data/categoryCatalog';
import {
  findMatchingCategoryUuids,
  getCachedCategoriesSync,
  getUuidCategoryMap,
  loadCategoriesFromSupabase,
  resolveCategoryFromCache,
} from '../../../lib/catalogHierarchyService';
import {
  buildCanonicalProductFilter,
  type ProductStockFilter,
} from '../../../lib/productScopeFilter';

// Keep `.in('id', chunkIds)` URL query length safe under PostgREST/proxy limits (~8KB) even for 500+ selected IDs
const BULK_ID_QUERY_CHUNK_SIZE = 50;

export interface BulkOperationItemFailure {
  id: string;
  reason: string;
}

export interface BulkOperationReport {
  totalRequested: number;
  succeededIds: string[];
  failedItems: BulkOperationItemFailure[];
  notFoundIds: string[];
  partial: boolean;
}

function uniqueNonEmptyIds(ids: string[]): string[] {
  return Array.from(new Set((ids || []).map((id) => String(id || '').trim()).filter(Boolean)));
}

function buildBulkReport(
  requestedIds: string[],
  succeededIds: string[],
  failedItems: BulkOperationItemFailure[],
  notFoundIds: string[] = []
): BulkOperationReport {
  const cleanSucceeded = uniqueNonEmptyIds(succeededIds);
  const cleanNotFound = uniqueNonEmptyIds(notFoundIds);
  return {
    totalRequested: requestedIds.length,
    succeededIds: cleanSucceeded,
    failedItems,
    notFoundIds: cleanNotFound,
    partial: cleanSucceeded.length > 0 && (failedItems.length > 0 || cleanNotFound.length > 0),
  };
}

function isMissingUpdatedAtColumnError(err: any): boolean {
  const msg = String(err?.message || '');
  return /updated_at/i.test(msg) && (/column/i.test(msg) || /schema/i.test(msg));
}

/**
 * Bulk move products to a new category/subcategory with per-item success/failure reporting.
 */
export async function bulkMoveProductsCategory(
  productIds: string[],
  targetMainCategoryId: string,
  targetSubcategoryId: string,
  categoriesHierarchy: MainCategorySection[]
): Promise<{
  success: boolean;
  movedCount: number;
  report: BulkOperationReport;
  d1Sync?: ProductEventSyncOutcome;
  error?: string;
}> {
  const cleanIds = uniqueNonEmptyIds(productIds);
  try {
    if (cleanIds.length === 0) {
      return { success: true, movedCount: 0, report: buildBulkReport([], [], []) };
    }

    const mainCat = categoriesHierarchy.find(c => c.id === targetMainCategoryId);
    const subCat = mainCat?.subcategories.find(s => s.id === targetSubcategoryId || s.slug === targetSubcategoryId);

    const mainName = mainCat?.nameBn || targetMainCategoryId;
    const subName = subCat?.name || targetSubcategoryId || 'সাধারণ';

    let targetCategoryUuid: string | null = null;
    const succeededIds: string[] = [];
    const failedItems: BulkOperationItemFailure[] = [];
    const notFoundIds: string[] = [];

    if (isSupabaseConfigured()) {
      setRealtimeSyncPaused(true);
      try {
        targetCategoryUuid = await findOrCreateCategory(
          targetMainCategoryId,
          targetSubcategoryId,
          mainName,
          subName
        );

        if (!targetCategoryUuid) {
          const reason = 'টার্গেট ক্যাটাগরি UUID তৈরি করা যায়নি';
          const allFailed = cleanIds.map((id) => ({ id, reason }));
          return {
            success: false,
            movedCount: 0,
            report: buildBulkReport(cleanIds, [], allFailed),
            error: reason,
          };
        }

        const nowIso = new Date().toISOString();
        let includeUpdatedAt = true;
        for (let i = 0; i < cleanIds.length; i += BULK_ID_QUERY_CHUNK_SIZE) {
          const chunkIds = cleanIds.slice(i, i + BULK_ID_QUERY_CHUNK_SIZE);
          let res = await supabase
            .from('products')
            .update(
              includeUpdatedAt
                ? { category_id: targetCategoryUuid, updated_at: nowIso }
                : { category_id: targetCategoryUuid }
            )
            .in('id', chunkIds)
            .select('id');

          if (res.error && includeUpdatedAt && isMissingUpdatedAtColumnError(res.error)) {
            includeUpdatedAt = false;
            res = await supabase
              .from('products')
              .update({ category_id: targetCategoryUuid })
              .in('id', chunkIds)
              .select('id');
          }

          if (res.error) {
            const reason = res.error.message || 'ডাটাবেজে ক্যাটাগরি পরিবর্তন ব্যর্থ হয়েছে';
            for (const id of chunkIds) {
              failedItems.push({ id, reason });
            }
          } else {
            const returnedSet = new Set(
              Array.isArray(res.data) ? res.data.map((r: any) => String(r.id)) : []
            );
            for (const id of chunkIds) {
              if (returnedSet.has(id)) {
                succeededIds.push(id);
              } else {
                notFoundIds.push(id);
                failedItems.push({ id, reason: 'প্রোডাক্টটি পাওয়া যায়নি অথবা অনুমতির (RLS) কারণে আপডেট হয়নি।' });
              }
            }
          }
        }
      } finally {
        setRealtimeSyncPaused(false);
      }
    } else {
      succeededIds.push(...cleanIds);
    }

    const succeededSet = new Set(succeededIds);
    let d1Sync: ProductEventSyncOutcome | undefined;
    if (succeededIds.length > 0) {
      const currentProducts = getCachedProducts();
      const updated = currentProducts.map(p => {
        if (succeededSet.has(p.id)) {
          return {
            ...p,
            main_category_id: targetMainCategoryId,
            main_category_name: mainName,
            subcategory_id: targetSubcategoryId,
            subcategory_name: subName,
            category_name: mainName,
            sub_category: subName,
            categoryId: targetMainCategoryId,
            subcategoryId: targetSubcategoryId,
            subcategoryName: subName,
            category_id: targetCategoryUuid || p.category_id,
            updated_at: new Date().toISOString()
          };
        }
        return p;
      });

      setCachedProducts(updated);
      clearProductQueryCaches();
      await refreshCacheVersionAfterMutation('products');
      window.dispatchEvent(new Event('bexo_products_updated'));
      d1Sync = await syncChangedProductIds('upsert', succeededIds);
    }

    const report = buildBulkReport(cleanIds, succeededIds, failedItems, notFoundIds);
    const hasFailures = failedItems.length > 0;
    const syncFailed = Boolean(d1Sync && !d1Sync.ok && !d1Sync.disabled);

    void recordSyncLog({
      entity_type: 'products',
      action: 'bulk_move',
      status: hasFailures
        ? succeededIds.length > 0
          ? 'partial'
          : 'failed'
        : syncFailed
          ? 'partial'
          : 'success',
      target_name: `${cleanIds.length} টি প্রোডাক্ট → ${mainName} › ${subName}`,
      details: `সফল: ${succeededIds.length}টি | ব্যর্থ: ${failedItems.length}টি${notFoundIds.length > 0 ? ` (পাওয়া যায়নি/RLS: ${notFoundIds.length}টি)` : ''}${syncFailed ? ` | D1 sync pending (${d1Sync!.failedIds.length} failed)` : ''}`,
    });

    return {
      success: !hasFailures,
      movedCount: succeededIds.length,
      report,
      d1Sync,
      error: hasFailures
        ? `${succeededIds.length}টি সফল, ${failedItems.length}টি ব্যর্থ হয়েছে। প্রথম ত্রুটি: ${failedItems[0].reason}`
        : undefined,
    };
  } catch (err: any) {
    console.error('Exception moving products category:', err);
    const reason = err.message || 'ক্যাটাগরি পরিবর্তন করা সম্ভব হয়নি';
    void recordSyncLog({
      entity_type: 'products',
      action: 'bulk_move',
      status: 'failed',
      target_name: `${cleanIds.length} টি প্রোডাক্ট`,
      details: reason,
    });
    return {
      success: false,
      movedCount: 0,
      report: buildBulkReport(cleanIds, [], cleanIds.map((id) => ({ id, reason }))),
      error: reason,
    };
  }
}

/**
 * Bulk activate or deactivate products with per-item success/failure reporting.
 */
export async function bulkUpdateProductsStatus(
  productIds: string[],
  isActive: boolean
): Promise<{
  success: boolean;
  updatedCount: number;
  report: BulkOperationReport;
  d1Sync?: ProductEventSyncOutcome;
  error?: string;
}> {
  const cleanIds = uniqueNonEmptyIds(productIds);
  try {
    if (cleanIds.length === 0) {
      return { success: true, updatedCount: 0, report: buildBulkReport([], [], []) };
    }

    const succeededIds: string[] = [];
    const failedItems: BulkOperationItemFailure[] = [];
    const notFoundIds: string[] = [];

    if (isSupabaseConfigured()) {
      setRealtimeSyncPaused(true);
      try {
        const nowIso = new Date().toISOString();
        let includeUpdatedAt = true;
        for (let i = 0; i < cleanIds.length; i += BULK_ID_QUERY_CHUNK_SIZE) {
          const chunkIds = cleanIds.slice(i, i + BULK_ID_QUERY_CHUNK_SIZE);
          let res = await supabase
            .from('products')
            .update(
              includeUpdatedAt
                ? { is_active: isActive, updated_at: nowIso }
                : { is_active: isActive }
            )
            .in('id', chunkIds)
            .select('id');

          if (res.error && includeUpdatedAt && isMissingUpdatedAtColumnError(res.error)) {
            includeUpdatedAt = false;
            res = await supabase
              .from('products')
              .update({ is_active: isActive })
              .in('id', chunkIds)
              .select('id');
          }

          if (res.error) {
            const reason = res.error.message || 'স্ট্যাটাস আপডেট করা সম্ভব হয়নি';
            for (const id of chunkIds) {
              failedItems.push({ id, reason });
            }
          } else {
            const returnedSet = new Set(
              Array.isArray(res.data) ? res.data.map((r: any) => String(r.id)) : []
            );
            for (const id of chunkIds) {
              if (returnedSet.has(id)) {
                succeededIds.push(id);
              } else {
                notFoundIds.push(id);
                failedItems.push({ id, reason: 'প্রোডাক্টটি পাওয়া যায়নি অথবা অনুমতির (RLS) কারণে আপডেট হয়নি।' });
              }
            }
          }
        }
      } finally {
        setRealtimeSyncPaused(false);
      }
    } else {
      succeededIds.push(...cleanIds);
    }

    const succeededSet = new Set(succeededIds);
    let d1Sync: ProductEventSyncOutcome | undefined;
    if (succeededIds.length > 0) {
      const currentProducts = getCachedProducts();
      const updated = currentProducts.map(p => {
        if (succeededSet.has(p.id)) {
          return {
            ...p,
            is_active: isActive,
            updated_at: new Date().toISOString()
          };
        }
        return p;
      });

      setCachedProducts(updated);
      clearProductQueryCaches();
      await refreshCacheVersionAfterMutation('products');
      window.dispatchEvent(new Event('bexo_products_updated'));
      d1Sync = await syncChangedProductIds('upsert', succeededIds);
    }

    const report = buildBulkReport(cleanIds, succeededIds, failedItems, notFoundIds);
    const hasFailures = failedItems.length > 0;
    const syncFailed = Boolean(d1Sync && !d1Sync.ok && !d1Sync.disabled);

    void recordSyncLog({
      entity_type: 'products',
      action: 'bulk_update',
      status: hasFailures
        ? succeededIds.length > 0
          ? 'partial'
          : 'failed'
        : syncFailed
          ? 'partial'
          : 'success',
      target_name: `${cleanIds.length} টি প্রোডাক্ট`,
      details: `স্ট্যাটাস ${isActive ? 'সক্রিয়' : 'নিষ্ক্রিয়'} | সফল: ${succeededIds.length}টি | ব্যর্থ: ${failedItems.length}টি${syncFailed ? ` | D1 sync pending (${d1Sync!.failedIds.length} failed)` : ''}`,
    });

    return {
      success: !hasFailures,
      updatedCount: succeededIds.length,
      report,
      d1Sync,
      error: hasFailures
        ? `${succeededIds.length}টি সফল, ${failedItems.length}টি ব্যর্থ হয়েছে। প্রথম ত্রুটি: ${failedItems[0].reason}`
        : undefined,
    };
  } catch (err: any) {
    console.error('Exception updating product status:', err);
    const reason = err.message || 'স্ট্যাটাস আপডেট করা সম্ভব হয়নি';
    return {
      success: false,
      updatedCount: 0,
      report: buildBulkReport(cleanIds, [], cleanIds.map((id) => ({ id, reason }))),
      error: reason,
    };
  }
}

/**
 * Bulk delete products with per-item success/failure reporting via delete_products_with_tombstone.
 */
export async function bulkDeleteProducts(
  productIds: string[]
): Promise<{
  success: boolean;
  deletedCount: number;
  report: BulkOperationReport;
  d1Sync?: ProductEventSyncOutcome;
  error?: string;
}> {
  const cleanIds = uniqueNonEmptyIds(productIds);
  try {
    if (cleanIds.length === 0) {
      return { success: true, deletedCount: 0, report: buildBulkReport([], [], []) };
    }

    const succeededIds: string[] = [];
    const failedItems: BulkOperationItemFailure[] = [];
    const notFoundIds: string[] = [];

    if (isSupabaseConfigured()) {
      setRealtimeSyncPaused(true);
      try {
        for (let i = 0; i < cleanIds.length; i += BULK_ID_QUERY_CHUNK_SIZE) {
          const chunkIds = cleanIds.slice(i, i + BULK_ID_QUERY_CHUNK_SIZE);
          const { data: rpcRes, error } = await supabase.rpc('delete_products_with_tombstone', {
            p_product_ids: chunkIds,
            p_reason: 'admin_bulk_delete',
          });

          if (error) {
            const errMsg = error.message || 'প্রোডাক্টগুলো ডাটাবেজ থেকে মোছা সম্ভব হয়নি';
            for (const id of chunkIds) {
              failedItems.push({ id, reason: errMsg });
            }
          } else {
            const confirmed = extractConfirmedDeletedIdsFromRpc(rpcRes, chunkIds);
            const deletedSet = new Set(confirmed.deletedIds.map((id) => id.toLowerCase()));
            for (const id of chunkIds) {
              if (deletedSet.has(id.toLowerCase())) {
                succeededIds.push(id);
              } else {
                notFoundIds.push(id);
                failedItems.push({
                  id,
                  reason: confirmed.ok
                    ? 'প্রোডাক্টটি ডাটাবেজে পাওয়া যায়নি (ইতোমধ্যে ডিলিট হয়ে থাকতে পারে)।'
                    : confirmed.error || 'প্রোডাক্টটি ডাটাবেজ থেকে ডিলিট হয়নি।',
                });
              }
            }
          }
        }
      } finally {
        setRealtimeSyncPaused(false);
      }
    } else {
      succeededIds.push(...cleanIds);
    }

    const succeededSet = new Set(succeededIds);
    let d1Sync: ProductEventSyncOutcome | undefined;
    if (succeededIds.length > 0) {
      const currentProducts = getCachedProducts();
      const updated = currentProducts.filter(p => !succeededSet.has(p.id));
      setCachedProducts(updated);
      clearProductQueryCaches();
      await refreshCacheVersionAfterMutation('products');
      window.dispatchEvent(new Event('bexo_products_updated'));
      d1Sync = await syncChangedProductIds('delete', succeededIds);
    }

    const report = buildBulkReport(cleanIds, succeededIds, failedItems, notFoundIds);
    const hasFailures = failedItems.length > 0;
    const syncFailed = Boolean(d1Sync && !d1Sync.ok && !d1Sync.disabled);

    void recordSyncLog({
      entity_type: 'products',
      action: 'bulk_delete',
      status: hasFailures
        ? succeededIds.length > 0
          ? 'partial'
          : 'failed'
        : syncFailed
          ? 'partial'
          : 'success',
      target_name: `${cleanIds.length} টি প্রোডাক্ট`,
      details: `ডিলিট সফল: ${succeededIds.length}টি | ব্যর্থ: ${failedItems.length}টি${notFoundIds.length > 0 ? ` (পাওয়া যায়নি: ${notFoundIds.length}টি)` : ''}${syncFailed ? ` | D1 sync pending (${d1Sync!.failedIds.length} failed)` : ''}`,
    });

    return {
      success: !hasFailures,
      deletedCount: succeededIds.length,
      report,
      d1Sync,
      error: hasFailures
        ? `${succeededIds.length}টি ডিলিট হয়েছে, ${failedItems.length}টি ব্যর্থ হয়েছে। প্রথম ত্রুটি: ${failedItems[0].reason}`
        : undefined,
    };
  } catch (err: any) {
    console.error('Exception deleting products:', err);
    const reason = err.message || 'প্রোডাক্টগুলো মোছা সম্ভব হয়নি';
    return {
      success: false,
      deletedCount: 0,
      report: buildBulkReport(cleanIds, [], cleanIds.map((id) => ({ id, reason }))),
      error: reason,
    };
  }
}

/**
 * Check if a product code / SKU already exists (excluding current productId if editing)
 */
export async function checkDuplicateProductCode(
  code: string,
  excludeProductId?: string
): Promise<{ isDuplicate: boolean; existingProduct?: AdminProductItem; checkError?: string }> {
  const cleanCode = (code || '').trim().toUpperCase();
  if (!cleanCode) return { isDuplicate: false };

  // 1. Check local cache first
  const cached = getCachedProducts();
  const foundInCache = cached.find(
    p => (p.code || '').trim().toUpperCase() === cleanCode && p.id !== excludeProductId
  );
  if (foundInCache) {
    return { isDuplicate: true, existingProduct: foundInCache };
  }

  // 2. Check Supabase database (case-insensitive exact match)
  if (isSupabaseConfigured()) {
    try {
      const escapedCode = cleanCode.replace(/[\\%_]/g, '\\$&');
      let query = supabase
        .from('products')
        .select(ADMIN_PRODUCT_LIST_COLUMNS)
        .ilike('code', escapedCode)
        .limit(1);

      if (excludeProductId) {
        query = query.neq('id', excludeProductId);
      }

      const { data, error } = await query;
      if (error) {
        return { isDuplicate: false, checkError: error.message || 'কোড যাচাই করতে সমস্যা হয়েছে।' };
      }
      if (data && data.length > 0) {
        return { isDuplicate: true, existingProduct: rowToAdminProduct(data[0]) };
      }
    } catch (err: any) {
      return { isDuplicate: false, checkError: err?.message || 'নেটওয়ার্ক সমস্যার কারণে কোড যাচাই করা যায়নি।' };
    }
  }

  return { isDuplicate: false };
}

/**
 * Records admin/sub-admin product activity into protected table public.admin_activity_logs.
 * No longer stores audit activity inside browser localStorage.
 */
export async function logAdminProductActivity(activity: {
  type: 'add' | 'edit' | 'delete' | 'move';
  productName: string;
  productId: string;
  categoryName?: string;
  actorRole?: 'admin' | 'sub_admin';
}): Promise<{ persisted: boolean; error?: string }> {
  if (!isSupabaseConfigured()) {
    return { persisted: false, error: 'Supabase not configured' };
  }
  try {
    const { data: sessionData } = await supabase.auth.getSession();
    const user = sessionData?.session?.user;
    if (!user?.id) {
      return { persisted: false, error: 'No authenticated user session' };
    }

    const title =
      activity.type === 'add'
        ? `নতুন প্রোডাক্ট যুক্ত: ${activity.productName}`
        : activity.type === 'edit'
        ? `প্রোডাক্ট এডিট করা হয়েছে: ${activity.productName}`
        : activity.type === 'delete'
        ? `প্রোডাক্ট মুছে ফেলা হয়েছে: ${activity.productName}`
        : `প্রোডাক্ট ক্যাটাগরি স্থানান্তরিত: ${activity.productName}`;

    const message = activity.categoryName ? `ক্যাটাগরি: ${activity.categoryName}` : null;
    const { error } = await supabase.from('admin_activity_logs').insert({
      actor_id: user.id,
      actor_email: user.email || null,
      actor_role: activity.actorRole === 'sub_admin' ? 'sub_admin' : 'admin',
      action_type: activity.type,
      entity_type: 'product',
      entity_id: String(activity.productId || '').slice(0, 120),
      title: title.slice(0, 240),
      message: message ? message.slice(0, 240) : null,
      action_url: `/admin/products?product=${encodeURIComponent(activity.productId)}`,
      details: {
        productName: String(activity.productName || '').slice(0, 180),
        categoryName: activity.categoryName ? String(activity.categoryName).slice(0, 120) : null,
      },
    });

    if (error) {
      console.warn('[BexoBD admin_activity_logs] insert skipped:', error.message);
      return { persisted: false, error: error.message };
    }
    return { persisted: true };
  } catch (e: any) {
    console.warn('[BexoBD admin_activity_logs] error:', e?.message || e);
    return { persisted: false, error: e?.message || 'Activity log failed' };
  }
}

/**
 * Re-sequences duplicate or missing SKU codes (or the entire catalog) into strictly unique
 * sequential serial-by-serial SKU codes in Supabase.
 */
export async function normalizeCatalogProductSkusToSerial(
  products: AdminProductItem[],
  options: {
    mode?: 'duplicates_only' | 'all_fresh';
    startCode?: string;
  } = {}
): Promise<{ success: boolean; updatedCount: number; firstCode?: string; lastCode?: string; d1Sync?: ProductEventSyncOutcome; error?: string }> {
  try {
    if (!products || products.length === 0) {
      return { success: true, updatedCount: 0 };
    }

    const mode = options.mode || 'duplicates_only';
    // Chronological order so oldest uploaded items keep earliest serials
    const ordered = [...products].sort((a, b) => {
      const timeDiff = new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime();
      if (timeDiff !== 0) return timeDiff;
      const sortDiff = (b.sort_order ?? 0) - (a.sort_order ?? 0);
      if (sortDiff !== 0) return sortDiff;
      return String(a.id).localeCompare(String(b.id));
    });

    const updates: { id: string; code: string }[] = [];

    if (mode === 'all_fresh') {
      const startCode = (options.startCode || 'PRD-1001').trim();
      const serialCodes = generateSerialProductCodeBatch(ordered.length, {
        startCode,
        extraCodes: []
      });
      ordered.forEach((p, idx) => {
        const nextCode = serialCodes[idx];
        if ((p.code || '').trim() !== nextCode) {
          updates.push({ id: p.id, code: nextCode });
        }
      });
    } else {
      // Keep first occurrence of each valid unique code (e.g. 150311);
      // increment +1 sequentially (150312, 150313...) for duplicate batch siblings & uncoded items.
      const seenUpper = new Set<string>();
      const needsFix: { product: AdminProductItem; preferredSeed?: string }[] = [];
      const dupLastAssigned = new Map<string, string>();

      for (const p of ordered) {
        const normalized = normalizeProductCodeDigits(p.code);
        const upper = normalized.toUpperCase();
        if (!normalized) {
          needsFix.push({ product: p });
        } else if (seenUpper.has(upper)) {
          needsFix.push({ product: p, preferredSeed: dupLastAssigned.get(upper) || normalized });
        } else {
          seenUpper.add(upper);
          dupLastAssigned.set(upper, normalized);
        }
      }

      if (needsFix.length === 0) {
        return { success: true, updatedCount: 0 };
      }

      const claimedCodes = Array.from(seenUpper);
      for (const item of needsFix) {
        const rawOrig = normalizeProductCodeDigits(item.product.code);
        const origUpper = rawOrig.toUpperCase();
        const seed = origUpper ? dupLastAssigned.get(origUpper) || rawOrig : undefined;
        const candidate = generateSerialProductCodeBatch(1, {
          startCode: seed || options.startCode,
          extraCodes: claimedCodes
        })[0];

        claimedCodes.push(candidate);
        if (origUpper) dupLastAssigned.set(origUpper, candidate);
        updates.push({ id: item.product.id, code: candidate });
      }
    }

    if (updates.length === 0) {
      return { success: true, updatedCount: 0 };
    }

    const nowIso = new Date().toISOString();

    const updatedIds: string[] = [];
    if (isSupabaseConfigured()) {
      const CHUNK_SIZE = 15;
      for (let i = 0; i < updates.length; i += CHUNK_SIZE) {
        const chunk = updates.slice(i, i + CHUNK_SIZE);
        const results = await Promise.all(
          chunk.map(u =>
            supabase
              .from('products')
              .update({ code: u.code, updated_at: nowIso })
              .eq('id', u.id)
              .select('id')
          )
        );
        for (const r of results) {
          if (!r.error && Array.isArray(r.data)) {
            r.data.forEach((row: any) => {
              if (row?.id) updatedIds.push(String(row.id));
            });
          }
        }
        const firstErr = results.find(r => r.error)?.error;
        if (firstErr) {
          let partialSync: ProductEventSyncOutcome | undefined;
          if (updatedIds.length > 0) {
            partialSync = await syncChangedProductIds('upsert', updatedIds);
          }
          return {
            success: false,
            updatedCount: updatedIds.length,
            d1Sync: partialSync,
            error: firstErr.message || 'ডাটাবেজে সিরিয়াল SKU আপডেট করতে সমস্যা হয়েছে'
          };
        }
      }
    } else {
      updatedIds.push(...updates.map((u) => u.id));
    }

    const updateMap = new Map(updates.map(u => [u.id, u.code]));
    const updatedCache = getCachedProducts().map(p =>
      updateMap.has(p.id)
        ? { ...p, code: updateMap.get(p.id)!, updated_at: nowIso }
        : p
    );
    setCachedProducts(updatedCache);
    clearProductQueryCaches();
    await refreshCacheVersionAfterMutation('products');
    window.dispatchEvent(new Event('bexo_products_updated'));
    const d1Sync = updatedIds.length > 0 ? await syncChangedProductIds('upsert', updatedIds) : undefined;

    return {
      success: true,
      updatedCount: updatedIds.length,
      firstCode: updates[0]?.code,
      lastCode: updates[updates.length - 1]?.code,
      d1Sync,
    };
  } catch (err: any) {
    console.error('Exception normalizing product SKUs:', err);
    return {
      success: false,
      updatedCount: 0,
      error: err.message || 'সিরিয়াল SKU আপডেট করা যায়নি'
    };
  }
}

/**
 * Bulk move multiple existing products to the Top (First) or Bottom (Last) of catalog in Supabase
 */
export async function bulkUpdateProductsPlacement(
  productIds: string[],
  placement: 'top' | 'bottom'
): Promise<{ success: boolean; updatedCount: number; d1Sync?: ProductEventSyncOutcome; error?: string }> {
  try {
    if (!productIds || productIds.length === 0) {
      return { success: true, updatedCount: 0 };
    }

    if (!isSupabaseConfigured()) {
      return { success: false, updatedCount: 0, error: 'Supabase কনফিগার করা নেই।' };
    }

    let anchorSortOrder = placement === 'top' ? 10 : -10;
    if (placement === 'top') {
      const { data: maxRows, error: maxErr } = await supabase
        .from('products')
        .select('sort_order')
        .order('sort_order', { ascending: false })
        .limit(1);
      if (maxErr) throw maxErr;
      const currentMax = maxRows && maxRows.length > 0 && maxRows[0].sort_order != null ? Number(maxRows[0].sort_order) : 0;
      anchorSortOrder = Math.max(0, currentMax) + 10;
    } else {
      const { data: minRows, error: minErr } = await supabase
        .from('products')
        .select('sort_order')
        .order('sort_order', { ascending: true })
        .limit(1);
      if (minErr) throw minErr;
      const currentMin = minRows && minRows.length > 0 && minRows[0].sort_order != null ? Number(minRows[0].sort_order) : 0;
      anchorSortOrder = Math.min(0, currentMin) - 10;
    }

    const nowIso = new Date().toISOString();
    const orderMap = new Map<string, number>();
    const tasks = productIds.map((id, idx) => {
      const nextSort =
        placement === 'top'
          ? anchorSortOrder + (productIds.length - 1 - idx)
          : anchorSortOrder - idx;
      orderMap.set(id, nextSort);
      return { id, nextSort };
    });

    const succeededIds: string[] = [];
    setRealtimeSyncPaused(true);
    try {
      let includeUpdatedAt = true;
      const BATCH_SIZE = 15;
      for (let i = 0; i < tasks.length; i += BATCH_SIZE) {
        const batch = tasks.slice(i, i + BATCH_SIZE);
        const runBatch = async (withUpdatedAt: boolean) =>
          Promise.all(
            batch.map(({ id, nextSort }) =>
              supabase
                .from('products')
                .update(withUpdatedAt ? { sort_order: nextSort, updated_at: nowIso } : { sort_order: nextSort })
                .eq('id', id)
                .select('id')
            )
          );

        let results = await runBatch(includeUpdatedAt);
        const firstErr = results.find(r => r.error)?.error;
        if (firstErr) {
          if (includeUpdatedAt && isMissingUpdatedAtColumnError(firstErr)) {
            includeUpdatedAt = false;
            results = await runBatch(false);
            const retryErr = results.find(r => r.error)?.error;
            if (retryErr) throw retryErr;
          } else {
            throw firstErr;
          }
        }
        for (const r of results) {
          if (!r.error && Array.isArray(r.data)) {
            r.data.forEach((row: any) => {
              if (row?.id) succeededIds.push(String(row.id));
            });
          }
        }
      }
    } finally {
      setRealtimeSyncPaused(false);
    }

    const updatedSet = new Set(succeededIds);
    const updatedCache = getCachedProducts().map(p =>
      updatedSet.has(p.id) && orderMap.has(p.id)
        ? { ...p, sort_order: orderMap.get(p.id)!, updated_at: nowIso }
        : p
    );
    setCachedProducts(updatedCache);
    clearProductQueryCaches();
    await refreshCacheVersionAfterMutation('products');
    window.dispatchEvent(new Event('bexo_products_updated'));
    const d1Sync = succeededIds.length > 0 ? await syncChangedProductIds('upsert', succeededIds) : undefined;

    return { success: true, updatedCount: succeededIds.length, d1Sync };
  } catch (err: any) {
    console.error('Exception bulk updating product placement:', err);
    return {
      success: false,
      updatedCount: 0,
      error: err.message || 'প্রোডাক্টের অবস্থান পরিবর্তন করা সম্ভব হয়নি'
    };
  }
}

/**
 * Bulk extract and sync sizes from each selected product's real description in Supabase
 */
export async function bulkSyncProductsSizesFromDescription(
  productIds: string[]
): Promise<{
  success: boolean;
  updatedCount: number;
  matchedWithSizesCount: number;
  clearedEmptyCount: number;
  d1Sync?: ProductEventSyncOutcome;
  error?: string;
}> {
  try {
    if (!productIds || productIds.length === 0) {
      return { success: true, updatedCount: 0, matchedWithSizesCount: 0, clearedEmptyCount: 0 };
    }

    const nowIso = new Date().toISOString();
    const updatedSizesMap = new Map<string, string[]>();
    let matchedWithSizesCount = 0;
    let clearedEmptyCount = 0;

    if (!isSupabaseConfigured()) {
      const current = getCachedProducts();
      const targetSet = new Set(productIds);
      const nextList = current.map((p) => {
        if (!targetSet.has(p.id)) return p;
        const extracted = extractSizesFromDescription(p.description || '');
        updatedSizesMap.set(p.id, extracted);
        if (extracted.length > 0) matchedWithSizesCount++;
        else clearedEmptyCount++;
        return { ...p, sizes: extracted, updated_at: nowIso };
      });
      clearProductQueryCaches({ skipQueryInvalidation: true, skipEventDispatch: true });
      setCachedProducts(nextList);
      await refreshCacheVersionAfterMutation('products');
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('bexo_products_updated'));
      }
      return {
        success: true,
        updatedCount: updatedSizesMap.size,
        matchedWithSizesCount,
        clearedEmptyCount,
      };
    }

    setRealtimeSyncPaused(true);
    try {
      const fetchedRows: Array<{ id: string; name?: string; description?: string | null; sizes?: unknown }> = [];
      for (let i = 0; i < productIds.length; i += BULK_ID_QUERY_CHUNK_SIZE) {
        const chunkIds = productIds.slice(i, i + BULK_ID_QUERY_CHUNK_SIZE);
        const { data, error } = await supabase
          .from('products')
          .select('id, name, description, sizes')
          .in('id', chunkIds);
        if (error) throw error;
        if (Array.isArray(data)) {
          fetchedRows.push(...data);
        }
      }

      const updateTasks: Array<{ id: string; sizes: string[] }> = [];
      for (const row of fetchedRows) {
        const extracted = extractSizesFromDescription(row.description || '');
        updatedSizesMap.set(row.id, extracted);
        if (extracted.length > 0) matchedWithSizesCount++;
        else clearedEmptyCount++;
        updateTasks.push({ id: row.id, sizes: extracted });
      }

      // Run updates in small parallel batches of 15 to avoid overwhelming DB connections
      let includeUpdatedAt = true;
      for (let i = 0; i < updateTasks.length; i += 15) {
        const batch = updateTasks.slice(i, i + 15);
        const runBatch = async (withUpdatedAt: boolean) =>
          Promise.all(
            batch.map((item) => {
              const payload: Record<string, any> = { sizes: item.sizes };
              if (withUpdatedAt) {
                payload.updated_at = nowIso;
              }
              return supabase
                .from('products')
                .update(payload)
                .eq('id', item.id)
                .select('id')
                .maybeSingle();
            })
          );

        let results = await runBatch(includeUpdatedAt);
        const firstErr = results.find((r) => r.error)?.error;
        if (firstErr) {
          const msg = String(firstErr.message || '');
          if (includeUpdatedAt && /updated_at/i.test(msg) && (/column/i.test(msg) || /schema/i.test(msg))) {
            includeUpdatedAt = false;
            results = await runBatch(false);
            const retryErr = results.find((r) => r.error)?.error;
            if (retryErr) throw retryErr;
          } else {
            throw firstErr;
          }
        }

        const anyMissingUpdatedRow = results.some((r) => !r.error && !r.data);
        if (anyMissingUpdatedRow) {
          throw new Error('ডাটাবেজে সাইজ আপডেট সংরক্ষণ করা যায়নি (Permission / RLS বা প্রোডাক্ট আইডি পাওয়া যায়নি)।');
        }
      }
    } finally {
      setRealtimeSyncPaused(false);
    }

    const currentProducts = getCachedProducts();
    clearProductQueryCaches({ skipQueryInvalidation: false, skipEventDispatch: true });
    setCachedProducts(
      currentProducts.map((p) =>
        updatedSizesMap.has(p.id)
          ? { ...p, sizes: updatedSizesMap.get(p.id)!, updated_at: nowIso }
          : p
      )
    );
    updatedSizesMap.forEach((nextSizes, id) => {
      upsertAdminProductInQueryCache({ id, sizes: nextSizes, updated_at: nowIso }, 'update');
    });

    await refreshCacheVersionAfterMutation('products');
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('bexo_products_updated'));
    }

    const changedSizeIds = Array.from(updatedSizesMap.keys());
    const d1Sync = changedSizeIds.length > 0 ? await syncChangedProductIds('upsert', changedSizeIds) : undefined;
    const syncFailed = Boolean(d1Sync && !d1Sync.ok && !d1Sync.disabled);

    void recordSyncLog({
      entity_type: 'products',
      action: 'bulk_update',
      status: syncFailed ? 'partial' : 'success',
      target_name: `${updatedSizesMap.size} টি প্রোডাক্ট (অটো সাইজ)`,
      details: `বিবরণ থেকে সাইজ সিঙ্ক সম্পন্ন (সাইজ পাওয়া গেছে: ${matchedWithSizesCount}টি, ফাঁকা: ${clearedEmptyCount}টি)${syncFailed ? ` | D1 sync pending (${d1Sync!.failedIds.length} failed)` : ''}`,
    });

    return {
      success: true,
      updatedCount: updatedSizesMap.size,
      matchedWithSizesCount,
      clearedEmptyCount,
      d1Sync,
    };
  } catch (err: any) {
    console.error('Exception syncing sizes from description:', err);
    return {
      success: false,
      updatedCount: 0,
      matchedWithSizesCount: 0,
      clearedEmptyCount: 0,
      error: err.message || 'বিবরণ থেকে সাইজ আপডেট করা সম্ভব হয়নি',
    };
  }
}

/**
 * Fast fetch of ALL product IDs matching the whole catalog or a specific category/subcategory
 * (Pages deterministically in chunks of 1000 so 1-click Select All covers every page)
 */
export async function fetchAllCategoryProductIds(options: {
  mainCategoryId?: string | null;
  mainCategoryIds?: string[];
  subcategoryId?: string | null;
  subcategorySlug?: string | null;
  subcategoryIds?: string[];
  subcategorySlugs?: string[];
  statusFilter?: 'all' | 'active' | 'inactive';
  stockFilter?: ProductStockFilter;
  searchQuery?: string;
}): Promise<{ productIds: string[]; totalCount: number; error?: string }> {
  try {
    const {
      mainCategoryId,
      mainCategoryIds = [],
      subcategoryId,
      subcategorySlug,
      subcategoryIds = [],
      subcategorySlugs = [],
      statusFilter = 'all',
      stockFilter = 'all',
      searchQuery = '',
    } = options;
    const cleanSearch = searchQuery.trim();
    const isMultiScopeRequest = mainCategoryIds.length > 0 || subcategoryIds.length > 0 || subcategorySlugs.length > 0;

    // Single-scope mode (used by "Select all in scope"): strictly exclusive!
    // If subcategoryId/subcategorySlug is set, NEVER combine with parent mainCategoryId!
    if (!isMultiScopeRequest) {
      if (!isSupabaseConfigured()) {
        const cached = getCachedProducts();
        const canonicalOffline = buildCanonicalProductFilter({
          mainCategoryId,
          subcategoryId,
          subcategorySlug,
          search: cleanSearch,
          statusFilter,
          stockFilter,
          hierarchy: getCachedCategoriesSync(),
          uuidMap: getUuidCategoryMap(),
        });
        if (canonicalOffline.unresolvedSubcategory) {
          return {
            productIds: [],
            totalCount: 0,
            error: canonicalOffline.unresolvedReason || 'নির্বাচিত সাব-ক্যাটাগরি খুঁজে পাওয়া যায়নি।',
          };
        }
        const uniqueIds = Array.from(
          new Set(cached.filter((p) => canonicalOffline.matchesRow(p)).map((p) => p.id))
        );
        return { productIds: uniqueIds, totalCount: uniqueIds.length };
      }

      await loadCategoriesFromSupabase();

      let canonicalFilter = buildCanonicalProductFilter({
        mainCategoryId,
        subcategoryId,
        subcategorySlug,
        search: cleanSearch,
        statusFilter,
        stockFilter,
        uuidMap: getUuidCategoryMap(),
        hierarchy: getCachedCategoriesSync(),
        hierarchyLoaded: true,
      });

      if (
        canonicalFilter.scope.mode !== 'all' &&
        canonicalFilter.scope.mode !== 'uncategorized' &&
        canonicalFilter.categoryUuids.length === 0
      ) {
        await loadCategoriesFromSupabase(true);
        canonicalFilter = buildCanonicalProductFilter({
          mainCategoryId,
          subcategoryId,
          subcategorySlug,
          search: cleanSearch,
          statusFilter,
          stockFilter,
          uuidMap: getUuidCategoryMap(),
          hierarchy: getCachedCategoriesSync(),
          hierarchyLoaded: true,
        });
      }

      if (canonicalFilter.unresolvedSubcategory) {
        return {
          productIds: [],
          totalCount: 0,
          error: canonicalFilter.unresolvedReason || 'নির্বাচিত সাব-ক্যাটাগরি খুঁজে পাওয়া যায়নি।',
        };
      }

      const ids: string[] = [];
      const seen = new Set<string>();
      const CHUNK_SIZE = 1000;
      let lastId: string | null = null;
      const effectiveSearch = cleanSearch.length >= 1 ? escapePostgrestFilterTerm(cleanSearch) : '';
      const uuidMap = getUuidCategoryMap();

      while (true) {
        const needsClientVerify = Boolean(
          canonicalFilter.uncategorizedOnly || canonicalFilter.scope.mode !== 'all'
        );
        const selectCols = needsClientVerify
          ? 'id, category_id, slug, name, code, is_active, stock_status, stock_quantity, image_url'
          : 'id';
        let query = (supabase.from('products') as any).select(selectCols);

        if (statusFilter === 'active') {
          query = query.eq('is_active', true);
        } else if (statusFilter === 'inactive') {
          query = query.eq('is_active', false);
        }

        if (stockFilter === 'in_stock') {
          query = query.or('stock_status.is.null,stock_status.neq.out_of_stock').gt('stock_quantity', 0);
        } else if (stockFilter === 'out_of_stock') {
          query = query.or('stock_status.eq.out_of_stock,stock_quantity.lte.0');
        } else if (stockFilter === 'missing_image') {
          query = query.or('image_url.is.null,image_url.eq.');
        }

        if (canonicalFilter.uncategorizedOnly) {
          const knownUuids = Object.keys(uuidMap).filter((id) =>
            /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
          );
          if (knownUuids.length > 0 && knownUuids.length <= 200) {
            query = query.or(`category_id.is.null,category_id.not.in.(${knownUuids.join(',')})`);
          } else {
            query = query.is('category_id', null);
          }
        } else if (canonicalFilter.supabaseOrFilters.length > 0) {
          query = query.or(canonicalFilter.supabaseOrFilters.join(','));
        }

        if (effectiveSearch) {
          const searchOrParts = [`name.ilike.%${effectiveSearch}%`, `code.ilike.%${effectiveSearch}%`];
          if (canonicalFilter.searchMatchingSubUuids.length > 0) {
            searchOrParts.push(
              `category_id.in.(${canonicalFilter.searchMatchingSubUuids.slice(0, 100).join(',')})`
            );
          }
          query = query.or(searchOrParts.join(','));
        }

        if (lastId !== null) {
          query = query.gt('id', lastId);
        }

        query = query.order('id', { ascending: true }).limit(CHUNK_SIZE);

        const { data, error } = await query;
        if (error) throw error;
        if (!data || data.length === 0) break;

        for (const item of data) {
          if (!item?.id) continue;
          if (needsClientVerify && !canonicalFilter.matchesRow(item)) continue;
          const idStr = String(item.id);
          if (!seen.has(idStr)) {
            seen.add(idStr);
            ids.push(idStr);
          }
        }

        if (data.length < CHUNK_SIZE) break;
        const tailId = String(data[data.length - 1]?.id || '');
        if (!tailId || tailId === lastId) break;
        lastId = tailId;
      }

      return { productIds: ids, totalCount: ids.length };
    }

    // Multi-scope mode (explicit category/subcategory checkboxes)
    const combinedSubIds = uniqueNonEmptyIds([
      ...(subcategoryId ? [subcategoryId] : []),
      ...subcategoryIds,
    ]);
    const combinedSubSlugs = uniqueNonEmptyIds([
      ...(subcategorySlug ? [subcategorySlug] : []),
      ...subcategorySlugs,
    ]);
    const combinedMainIds = uniqueNonEmptyIds([
      ...(mainCategoryId && mainCategoryId !== 'all' ? [mainCategoryId] : []),
      ...mainCategoryIds.filter((id) => id && id !== 'all'),
    ]);

    const hasUncategorized = combinedMainIds.includes('uncategorized');
    const nonUncatMainIds = combinedMainIds.filter((id) => id !== 'uncategorized');

    if (!isSupabaseConfigured()) {
      const cached = getCachedProducts();
      const q = cleanSearch.toLowerCase();
      const ids = cached
        .filter((p) => {
          if (statusFilter === 'active' && !p.is_active) return false;
          if (statusFilter === 'inactive' && p.is_active) return false;
          if (stockFilter === 'in_stock' && (p.stock_status === 'out_of_stock' || (p.stock_quantity ?? 0) <= 0)) return false;
          if (stockFilter === 'out_of_stock' && p.stock_status !== 'out_of_stock' && (p.stock_quantity ?? 0) > 0) return false;
          if (stockFilter === 'missing_image' && (p.image_url || '').trim()) return false;

          const subMatches =
            combinedSubIds.some((sid) => p.subcategory_id === sid || p.subcategoryId === sid) ||
            combinedSubSlugs.some((slug) => p.subcategory_id === slug || p.subcategoryId === slug);
          const mainMatches = nonUncatMainIds.some(
            (mid) => p.main_category_id === mid || p.categoryId === mid
          );
          const uncatMatches = hasUncategorized && !p.main_category_id && !p.categoryId;
          if (!subMatches && !mainMatches && !uncatMatches) return false;

          if (q) {
            const matchesSearch =
              (p.name || '').toLowerCase().includes(q) ||
              (p.code || '').toLowerCase().includes(q) ||
              (p.subcategory_name || '').toLowerCase().includes(q);
            if (!matchesSearch) return false;
          }
          return true;
        })
        .map((p) => p.id);
      const uniqueIds = Array.from(new Set(ids));
      return { productIds: uniqueIds, totalCount: uniqueIds.length };
    }

    await loadCategoriesFromSupabase();

    const sanitizeSlugNeedle = (val: string) => val.trim().replace(/[,%()]/g, '');
    const uuidCatMap = getUuidCategoryMap();
    const runMultiScopeQuery = async (scope: {
      orParts: string[];
      allowedUuids?: Set<string>;
      allowedSlugNeedles?: string[];
      uncategorizedOnly?: boolean;
    }): Promise<{ ids: string[]; count: number }> => {
      const ids: string[] = [];
      const seen = new Set<string>();
      const CHUNK_SIZE = 1000;
      let lastId: string | null = null;
      const effectiveSearch = cleanSearch.length >= 1 ? escapePostgrestFilterTerm(cleanSearch) : '';
      const searchLower = cleanSearch.toLowerCase();
      const matchingSubUuidsForSearch: string[] = [];
      if (effectiveSearch) {
        for (const [uuid, entry] of Object.entries(uuidCatMap)) {
          if (entry?.subName && entry.subName.toLowerCase().includes(searchLower)) {
            matchingSubUuidsForSearch.push(uuid);
          }
        }
      }

      while (true) {
        const selectCols = 'id, category_id, slug';
        let query = (supabase.from('products') as any).select(selectCols);

        if (statusFilter === 'active') query = query.eq('is_active', true);
        else if (statusFilter === 'inactive') query = query.eq('is_active', false);

        if (stockFilter === 'in_stock') {
          query = query.or('stock_status.is.null,stock_status.neq.out_of_stock').gt('stock_quantity', 0);
        } else if (stockFilter === 'out_of_stock') {
          query = query.or('stock_status.eq.out_of_stock,stock_quantity.lte.0');
        } else if (stockFilter === 'missing_image') {
          query = query.or('image_url.is.null,image_url.eq.');
        }

        if (scope.orParts.length > 0) {
          query = query.or(scope.orParts.join(','));
        }

        if (effectiveSearch) {
          const searchOrParts = [`name.ilike.%${effectiveSearch}%`, `code.ilike.%${effectiveSearch}%`];
          if (matchingSubUuidsForSearch.length > 0) {
            searchOrParts.push(`category_id.in.(${matchingSubUuidsForSearch.slice(0, 100).join(',')})`);
          }
          query = query.or(searchOrParts.join(','));
        }

        if (lastId !== null) query = query.gt('id', lastId);
        query = query.order('id', { ascending: true }).limit(CHUNK_SIZE);

        const { data, error } = await query;
        if (error) throw error;
        if (!data || data.length === 0) break;

        for (const item of data) {
          if (!item?.id) continue;
          if (scope.uncategorizedOnly) {
            const resolved = item.category_id
              ? resolveCategoryFromCache(item.category_id, null, item.slug)
              : resolveCategoryFromCache(null, null, item.slug);
            if (resolved) continue;
          } else if (scope.allowedUuids || (scope.allowedSlugNeedles && scope.allowedSlugNeedles.length > 0)) {
            const uuidMatch =
              Boolean(item.category_id) && Boolean(scope.allowedUuids?.has(String(item.category_id)));
            const slugMatch = Boolean(
              scope.allowedSlugNeedles?.some((needle) => slugMatchesCategoryNeedle(item.slug, needle))
            );
            if (!uuidMatch && !slugMatch) continue;
          }
          const idStr = String(item.id);
          if (!seen.has(idStr)) {
            seen.add(idStr);
            ids.push(idStr);
          }
        }

        if (data.length < CHUNK_SIZE) break;
        const tailId = String(data[data.length - 1]?.id || '');
        if (!tailId || tailId === lastId) break;
        lastId = tailId;
      }

      return { ids, count: ids.length };
    };

    const scopes: Array<{
      orParts: string[];
      allowedUuids?: Set<string>;
      allowedSlugNeedles?: string[];
      uncategorizedOnly?: boolean;
    }> = [];
    const collectedUuids = new Set<string>();
    const collectedSlugNeedles = new Set<string>();

    const allSubKeys = uniqueNonEmptyIds([...combinedSubIds, ...combinedSubSlugs]);
    let refreshedHierarchy = false;
    for (const subKey of allSubKeys) {
      let uuids = findMatchingCategoryUuids(undefined, subKey);
      if (uuids.length === 0 && !refreshedHierarchy) {
        await loadCategoriesFromSupabase(true);
        refreshedHierarchy = true;
        uuids = findMatchingCategoryUuids(undefined, subKey);
      }
      uuids.forEach((u) => collectedUuids.add(u));
      const needle = sanitizeSlugNeedle(subKey);
      if (needle) collectedSlugNeedles.add(needle);
    }
    for (const mainId of nonUncatMainIds) {
      let uuids = findMatchingCategoryUuids(mainId);
      if (uuids.length === 0 && !refreshedHierarchy) {
        await loadCategoriesFromSupabase(true);
        refreshedHierarchy = true;
        uuids = findMatchingCategoryUuids(mainId);
      }
      uuids.forEach((u) => collectedUuids.add(u));
      const needle = sanitizeSlugNeedle(mainId);
      if (needle) collectedSlugNeedles.add(needle);
    }

    if (collectedUuids.size > 0 || collectedSlugNeedles.size > 0) {
      const orParts: string[] = [];
      const uuidList = Array.from(collectedUuids);
      if (uuidList.length > 0) {
        orParts.push(`category_id.in.(${uuidList.join(',')})`);
      }
      const slugNeedleList = Array.from(collectedSlugNeedles);
      for (const needle of slugNeedleList) {
        orParts.push(...buildAnchoredSlugOrFilters(needle));
      }
      scopes.push({
        orParts,
        allowedUuids: collectedUuids,
        allowedSlugNeedles: slugNeedleList,
      });
    }

    if (hasUncategorized) {
      scopes.push({ orParts: [], uncategorizedOnly: true });
    }

    const mergedIds: string[] = [];
    const mergedSeen = new Set<string>();

    for (const scope of scopes) {
      const res = await runMultiScopeQuery(scope);
      for (const id of res.ids) {
        if (!mergedSeen.has(id)) {
          mergedSeen.add(id);
          mergedIds.push(id);
        }
      }
    }

    return {
      productIds: mergedIds,
      totalCount: mergedIds.length,
    };
  } catch (err: any) {
    console.error('Exception fetching category product ids:', err);
    return {
      productIds: [],
      totalCount: 0,
      error: err.message || 'ক্যাটাগরির প্রোডাক্ট আইডি সংগ্রহ করতে সমস্যা হয়েছে',
    };
  }
}

export interface BulkFlagsPatch {
  is_new?: boolean;
  is_boosting?: boolean;
  is_top_selling?: boolean;
  is_verified?: boolean;
}

/**
 * Bulk update boolean product flags (is_new, is_boosting, is_top_selling, is_verified)
 * with per-item success/failure reporting.
 */
export async function bulkUpdateProductsFlags(
  productIds: string[],
  flags: BulkFlagsPatch
): Promise<{
  success: boolean;
  updatedCount: number;
  report: BulkOperationReport;
  d1Sync?: ProductEventSyncOutcome;
  error?: string;
}> {
  const cleanIds = uniqueNonEmptyIds(productIds);
  const patchPayload: Record<string, boolean> = {};
  if (flags.is_new !== undefined) patchPayload.is_new = flags.is_new;
  if (flags.is_boosting !== undefined) patchPayload.is_boosting = flags.is_boosting;
  if (flags.is_top_selling !== undefined) patchPayload.is_top_selling = flags.is_top_selling;
  if (flags.is_verified !== undefined) patchPayload.is_verified = flags.is_verified;

  if (cleanIds.length === 0 || Object.keys(patchPayload).length === 0) {
    return { success: true, updatedCount: 0, report: buildBulkReport([], [], []) };
  }

  try {
    const succeededIds: string[] = [];
    const failedItems: BulkOperationItemFailure[] = [];
    const notFoundIds: string[] = [];
    const nowIso = new Date().toISOString();

    if (isSupabaseConfigured()) {
      setRealtimeSyncPaused(true);
      try {
        let includeUpdatedAt = true;
        for (let i = 0; i < cleanIds.length; i += BULK_ID_QUERY_CHUNK_SIZE) {
          const chunkIds = cleanIds.slice(i, i + BULK_ID_QUERY_CHUNK_SIZE);
          let res = await supabase
            .from('products')
            .update(includeUpdatedAt ? { ...patchPayload, updated_at: nowIso } : patchPayload)
            .in('id', chunkIds)
            .select('id');

          if (res.error && includeUpdatedAt && isMissingUpdatedAtColumnError(res.error)) {
            includeUpdatedAt = false;
            res = await supabase
              .from('products')
              .update(patchPayload)
              .in('id', chunkIds)
              .select('id');
          }

          if (res.error) {
            const reason = res.error.message || 'ফ্ল্যাগ আপডেট ব্যর্থ হয়েছে';
            for (const id of chunkIds) failedItems.push({ id, reason });
          } else {
            const returnedSet = new Set(
              Array.isArray(res.data) ? res.data.map((r: any) => String(r.id)) : []
            );
            for (const id of chunkIds) {
              if (returnedSet.has(id)) {
                succeededIds.push(id);
              } else {
                notFoundIds.push(id);
                failedItems.push({ id, reason: 'প্রোডাক্ট পাওয়া যায়নি বা RLS অনুমতি নেই।' });
              }
            }
          }
        }
      } finally {
        setRealtimeSyncPaused(false);
      }
    } else {
      succeededIds.push(...cleanIds);
    }

    let d1Sync: ProductEventSyncOutcome | undefined;
    if (succeededIds.length > 0) {
      const succeededSet = new Set(succeededIds);
      const updated = getCachedProducts().map((p) =>
        succeededSet.has(p.id) ? { ...p, ...patchPayload, updated_at: nowIso } : p
      );
      setCachedProducts(updated);
      clearProductQueryCaches();
      await refreshCacheVersionAfterMutation('products');
      window.dispatchEvent(new Event('bexo_products_updated'));
      d1Sync = await syncChangedProductIds('upsert', succeededIds);
    }

    const report = buildBulkReport(cleanIds, succeededIds, failedItems, notFoundIds);
    const hasFailures = failedItems.length > 0;
    return {
      success: !hasFailures,
      updatedCount: succeededIds.length,
      report,
      d1Sync,
      error: hasFailures
        ? `${succeededIds.length}টি সফল, ${failedItems.length}টি ব্যর্থ। প্রথম ত্রুটি: ${failedItems[0].reason}`
        : undefined,
    };
  } catch (err: any) {
    const reason = err?.message || 'ফ্ল্যাগ আপডেট করা যায়নি';
    return {
      success: false,
      updatedCount: 0,
      report: buildBulkReport(cleanIds, [], cleanIds.map((id) => ({ id, reason }))),
      error: reason,
    };
  }
}

export type BulkPriceMode = 'set' | 'percent' | 'round';
export type BulkPriceTarget = 'reseller_price' | 'regular_price' | 'both';

export function applyRoundEnding(price: number, ending: number): number {
  const safe = Math.max(1, Math.round(Number.isFinite(price) ? price : 1));
  const cleanEnding = Number.isFinite(ending) ? Math.min(99, Math.max(0, Math.round(ending))) : 99;
  if (cleanEnding === 0) {
    const roundedHundred = Math.round(safe / 100) * 100;
    return roundedHundred <= 0 ? 100 : roundedHundred;
  }
  const base = Math.floor(safe / 100) * 100;
  const candidate = base + cleanEnding;
  return candidate >= 1 ? candidate : Math.max(1, cleanEnding);
}

export function validateBulkPricingOptions(options: {
  mode: BulkPriceMode;
  value: number;
  roundEnding?: number | null;
}): string | null {
  if (options.mode === 'set') {
    if (!Number.isFinite(options.value) || options.value <= 0 || options.value > 10_000_000) {
      return 'নির্দিষ্ট দাম অবশ্যই ০-এর বেশি এবং ১,০০,০০,০০০-এর মধ্যে হতে হবে।';
    }
    return null;
  }
  if (options.mode === 'percent') {
    if (!Number.isFinite(options.value) || options.value <= -100 || options.value > 10_000) {
      return 'শতাংশ মান অবশ্যই -99% থেকে +10,000%-এর মধ্যে হতে হবে (দাম ০ বা ঋণাত্মক করা যাবে না)।';
    }
    return null;
  }
  const ending = options.roundEnding ?? 99;
  if (!Number.isFinite(ending) || ending < 0 || ending > 99) {
    return 'রাউন্ড এন্ডিং ০ থেকে ৯৯-এর মধ্যে হতে হবে।';
  }
  return null;
}

export function computeBulkPrice(
  current: number,
  options: {
    mode: BulkPriceMode;
    value: number;
    roundEnding?: number | null;
  }
): number {
  const safeCurrent = Number.isFinite(current) && current > 0 ? current : 1;
  if (options.mode === 'set') {
    return Math.max(1, Math.round(options.value));
  }
  if (options.mode === 'percent') {
    return Math.max(1, Math.round(safeCurrent * (1 + options.value / 100)));
  }
  return applyRoundEnding(safeCurrent, options.roundEnding ?? 99);
}

/**
 * Bulk update reseller_price and/or regular_price by fixed set, percentage (±%), or round ending (e.g. 99/90/00).
 */
export async function bulkUpdateProductsPricing(
  productIds: string[],
  options: {
    target: BulkPriceTarget;
    mode: BulkPriceMode;
    value: number;
    roundEnding?: number | null;
  }
): Promise<{
  success: boolean;
  updatedCount: number;
  report: BulkOperationReport;
  d1Sync?: ProductEventSyncOutcome;
  error?: string;
}> {
  const cleanIds = uniqueNonEmptyIds(productIds);
  if (cleanIds.length === 0) {
    return { success: true, updatedCount: 0, report: buildBulkReport([], [], []) };
  }

  const validationError = validateBulkPricingOptions(options);
  if (validationError) {
    return {
      success: false,
      updatedCount: 0,
      report: buildBulkReport(cleanIds, [], cleanIds.map((id) => ({ id, reason: validationError }))),
      error: validationError,
    };
  }

  try {
    const succeededIds: string[] = [];
    const failedItems: BulkOperationItemFailure[] = [];
    const notFoundIds: string[] = [];
    const nowIso = new Date().toISOString();

    const computePrice = (current: number): number => computeBulkPrice(current, options);

    const updatedMap = new Map<string, { reseller_price?: number; regular_price?: number }>();

    if (isSupabaseConfigured()) {
      setRealtimeSyncPaused(true);
      try {
        const rows: Array<{ id: string; reseller_price: number; regular_price: number }> = [];
        for (let i = 0; i < cleanIds.length; i += BULK_ID_QUERY_CHUNK_SIZE) {
          const chunkIds = cleanIds.slice(i, i + BULK_ID_QUERY_CHUNK_SIZE);
          const { data, error } = await supabase
            .from('products')
            .select('id, reseller_price, regular_price')
            .in('id', chunkIds);
          if (error) {
            for (const id of chunkIds) {
              failedItems.push({ id, reason: error.message || 'দাম পড়া যায়নি' });
            }
          } else if (Array.isArray(data)) {
            const foundSet = new Set<string>();
            for (const r of data as any[]) {
              const idStr = String(r.id);
              foundSet.add(idStr);
              rows.push({
                id: idStr,
                reseller_price: Number(r.reseller_price || 0),
                regular_price: Number(r.regular_price || 0),
              });
            }
            for (const id of chunkIds) {
              if (!foundSet.has(id)) {
                notFoundIds.push(id);
                failedItems.push({ id, reason: 'প্রোডাক্ট পাওয়া যায়নি।' });
              }
            }
          }
        }

        let includeUpdatedAt = true;
        const BATCH_SIZE = 15;
        for (let i = 0; i < rows.length; i += BATCH_SIZE) {
          const batch = rows.slice(i, i + BATCH_SIZE);
          const results = await Promise.all(
            batch.map(async (row) => {
              const patch: Record<string, any> = {};
              if (options.target === 'reseller_price' || options.target === 'both') {
                patch.reseller_price = computePrice(row.reseller_price);
              }
              if (options.target === 'regular_price' || options.target === 'both') {
                patch.regular_price = computePrice(row.regular_price);
              }
              updatedMap.set(row.id, { ...patch });

              let res = await supabase
                .from('products')
                .update(includeUpdatedAt ? { ...patch, updated_at: nowIso } : patch)
                .eq('id', row.id)
                .select('id')
                .maybeSingle();

              if (res.error && includeUpdatedAt && isMissingUpdatedAtColumnError(res.error)) {
                includeUpdatedAt = false;
                res = await supabase
                  .from('products')
                  .update(patch)
                  .eq('id', row.id)
                  .select('id')
                  .maybeSingle();
              }
              return { id: row.id, res };
            })
          );

          for (const { id, res } of results) {
            if (res.error) {
              failedItems.push({ id, reason: res.error.message || 'দাম আপডেট ব্যর্থ' });
            } else if (res.data?.id) {
              succeededIds.push(id);
            } else {
              notFoundIds.push(id);
              failedItems.push({ id, reason: 'আপডেট হয়নি (RLS বা অনুপস্থিত আইডি)।' });
            }
          }
        }
      } finally {
        setRealtimeSyncPaused(false);
      }
    } else {
      succeededIds.push(...cleanIds);
    }

    let d1Sync: ProductEventSyncOutcome | undefined;
    if (succeededIds.length > 0) {
      const succeededSet = new Set(succeededIds);
      const updated = getCachedProducts().map((p) => {
        if (!succeededSet.has(p.id)) return p;
        const patch = updatedMap.get(p.id);
        return patch ? { ...p, ...patch, updated_at: nowIso } : p;
      });
      setCachedProducts(updated);
      clearProductQueryCaches();
      await refreshCacheVersionAfterMutation('products');
      window.dispatchEvent(new Event('bexo_products_updated'));
      d1Sync = await syncChangedProductIds('upsert', succeededIds);
    }

    const report = buildBulkReport(cleanIds, succeededIds, failedItems, notFoundIds);
    const hasFailures = failedItems.length > 0;
    return {
      success: !hasFailures,
      updatedCount: succeededIds.length,
      report,
      d1Sync,
      error: hasFailures
        ? `${succeededIds.length}টি সফল, ${failedItems.length}টি ব্যর্থ। প্রথম ত্রুটি: ${failedItems[0].reason}`
        : undefined,
    };
  } catch (err: any) {
    const reason = err?.message || 'দাম আপডেট করা যায়নি';
    return {
      success: false,
      updatedCount: 0,
      report: buildBulkReport(cleanIds, [], cleanIds.map((id) => ({ id, reason }))),
      error: reason,
    };
  }
}

/**
 * Bulk set or adjust stock_quantity (clamped >= 0) and sync stock_status automatically.
 */
export async function bulkUpdateProductsStock(
  productIds: string[],
  options: { mode: 'set' | 'adjust'; value: number }
): Promise<{
  success: boolean;
  updatedCount: number;
  report: BulkOperationReport;
  d1Sync?: ProductEventSyncOutcome;
  error?: string;
}> {
  const cleanIds = uniqueNonEmptyIds(productIds);
  if (cleanIds.length === 0) {
    return { success: true, updatedCount: 0, report: buildBulkReport([], [], []) };
  }

  try {
    const succeededIds: string[] = [];
    const failedItems: BulkOperationItemFailure[] = [];
    const notFoundIds: string[] = [];
    const nowIso = new Date().toISOString();
    const updatedMap = new Map<string, { stock_quantity: number; stock_status: 'in_stock' | 'low_stock' | 'out_of_stock' }>();

    const deriveStockStatus = (qty: number): 'in_stock' | 'low_stock' | 'out_of_stock' => {
      if (qty <= 0) return 'out_of_stock';
      if (qty <= 5) return 'low_stock';
      return 'in_stock';
    };

    if (isSupabaseConfigured()) {
      setRealtimeSyncPaused(true);
      try {
        if (options.mode === 'set') {
          const nextQty = Math.max(0, Math.round(options.value));
          const nextStatus = deriveStockStatus(nextQty);
          let includeUpdatedAt = true;
          for (let i = 0; i < cleanIds.length; i += BULK_ID_QUERY_CHUNK_SIZE) {
            const chunkIds = cleanIds.slice(i, i + BULK_ID_QUERY_CHUNK_SIZE);
            const patch = { stock_quantity: nextQty, stock_status: nextStatus };
            let res = await supabase
              .from('products')
              .update(includeUpdatedAt ? { ...patch, updated_at: nowIso } : patch)
              .in('id', chunkIds)
              .select('id');
            if (res.error && includeUpdatedAt && isMissingUpdatedAtColumnError(res.error)) {
              includeUpdatedAt = false;
              res = await supabase.from('products').update(patch).in('id', chunkIds).select('id');
            }
            if (res.error) {
              for (const id of chunkIds) failedItems.push({ id, reason: res.error.message || 'স্টক আপডেট ব্যর্থ' });
            } else {
              const returnedSet = new Set(Array.isArray(res.data) ? res.data.map((r: any) => String(r.id)) : []);
              for (const id of chunkIds) {
                if (returnedSet.has(id)) {
                  succeededIds.push(id);
                  updatedMap.set(id, { stock_quantity: nextQty, stock_status: nextStatus });
                } else {
                  notFoundIds.push(id);
                  failedItems.push({ id, reason: 'প্রোডাক্ট পাওয়া যায়নি বা RLS অনুমতি নেই।' });
                }
              }
            }
          }
        } else {
          const rows: Array<{ id: string; stock_quantity: number }> = [];
          for (let i = 0; i < cleanIds.length; i += BULK_ID_QUERY_CHUNK_SIZE) {
            const chunkIds = cleanIds.slice(i, i + BULK_ID_QUERY_CHUNK_SIZE);
            const { data, error } = await supabase
              .from('products')
              .select('id, stock_quantity')
              .in('id', chunkIds);
            if (error) {
              for (const id of chunkIds) failedItems.push({ id, reason: error.message || 'স্টক পড়া যায়নি' });
            } else if (Array.isArray(data)) {
              const foundSet = new Set<string>();
              for (const r of data as any[]) {
                const idStr = String(r.id);
                foundSet.add(idStr);
                rows.push({ id: idStr, stock_quantity: Number(r.stock_quantity || 0) });
              }
              for (const id of chunkIds) {
                if (!foundSet.has(id)) {
                  notFoundIds.push(id);
                  failedItems.push({ id, reason: 'প্রোডাক্ট পাওয়া যায়নি।' });
                }
              }
            }
          }

          let includeUpdatedAt = true;
          const BATCH_SIZE = 15;
          for (let i = 0; i < rows.length; i += BATCH_SIZE) {
            const batch = rows.slice(i, i + BATCH_SIZE);
            const results = await Promise.all(
              batch.map(async (row) => {
                const nextQty = Math.max(0, Math.round(row.stock_quantity + options.value));
                const nextStatus = deriveStockStatus(nextQty);
                updatedMap.set(row.id, { stock_quantity: nextQty, stock_status: nextStatus });
                const patch = { stock_quantity: nextQty, stock_status: nextStatus };
                let res = await supabase
                  .from('products')
                  .update(includeUpdatedAt ? { ...patch, updated_at: nowIso } : patch)
                  .eq('id', row.id)
                  .select('id')
                  .maybeSingle();
                if (res.error && includeUpdatedAt && isMissingUpdatedAtColumnError(res.error)) {
                  includeUpdatedAt = false;
                  res = await supabase.from('products').update(patch).eq('id', row.id).select('id').maybeSingle();
                }
                return { id: row.id, res };
              })
            );
            for (const { id, res } of results) {
              if (res.error) failedItems.push({ id, reason: res.error.message || 'স্টক আপডেট ব্যর্থ' });
              else if (res.data?.id) succeededIds.push(id);
              else {
                notFoundIds.push(id);
                failedItems.push({ id, reason: 'আপডেট হয়নি।' });
              }
            }
          }
        }
      } finally {
        setRealtimeSyncPaused(false);
      }
    } else {
      succeededIds.push(...cleanIds);
    }

    let d1Sync: ProductEventSyncOutcome | undefined;
    if (succeededIds.length > 0) {
      const succeededSet = new Set(succeededIds);
      const updated = getCachedProducts().map((p) => {
        if (!succeededSet.has(p.id)) return p;
        const patch = updatedMap.get(p.id);
        return patch ? { ...p, ...patch, updated_at: nowIso } : p;
      });
      setCachedProducts(updated);
      clearProductQueryCaches();
      await refreshCacheVersionAfterMutation('products');
      window.dispatchEvent(new Event('bexo_products_updated'));
      d1Sync = await syncChangedProductIds('upsert', succeededIds);
    }

    const report = buildBulkReport(cleanIds, succeededIds, failedItems, notFoundIds);
    const hasFailures = failedItems.length > 0;
    return {
      success: !hasFailures,
      updatedCount: succeededIds.length,
      report,
      d1Sync,
      error: hasFailures
        ? `${succeededIds.length}টি সফল, ${failedItems.length}টি ব্যর্থ। প্রথম ত্রুটি: ${failedItems[0].reason}`
        : undefined,
    };
  } catch (err: any) {
    const reason = err?.message || 'স্টক আপডেট করা যায়নি';
    return {
      success: false,
      updatedCount: 0,
      report: buildBulkReport(cleanIds, [], cleanIds.map((id) => ({ id, reason }))),
      error: reason,
    };
  }
}

/**
 * Persists an exact visual top-to-bottom product order by updating `sort_order`
 * in descending steps (higher sort_order appears first in placement mode).
 */
export async function bulkUpdateProductsSortOrder(
  orderedProductIds: string[],
  baseTopSortOrder?: number
): Promise<{
  success: boolean;
  partial?: boolean;
  updatedCount: number;
  succeededIds?: string[];
  failedIds?: string[];
  orderMap: Record<string, number>;
  d1Sync?: ProductEventSyncOutcome;
  error?: string;
}> {
  const cleanIds = uniqueNonEmptyIds(orderedProductIds);
  const orderMap: Record<string, number> = {};
  if (cleanIds.length === 0) {
    return { success: true, partial: false, updatedCount: 0, succeededIds: [], failedIds: [], orderMap };
  }

  const succeededIds: string[] = [];
  const failedIds: string[] = [];
  let firstErrorMsg: string | undefined;
  const nowIso = new Date().toISOString();

  try {
    const step = 10;
    const startTop =
      typeof baseTopSortOrder === 'number' && Number.isFinite(baseTopSortOrder)
        ? Math.max(cleanIds.length * step, Math.round(baseTopSortOrder))
        : cleanIds.length * step;

    cleanIds.forEach((id, idx) => {
      orderMap[id] = startTop - idx * step;
    });

    if (isSupabaseConfigured()) {
      setRealtimeSyncPaused(true);
      try {
        let includeUpdatedAt = true;
        const BATCH_SIZE = 15;
        for (let i = 0; i < cleanIds.length; i += BATCH_SIZE) {
          const batch = cleanIds.slice(i, i + BATCH_SIZE);
          const runBatch = (withUpdatedAt: boolean) =>
            Promise.all(
              batch.map(async (id) => {
                try {
                  const res = await supabase
                    .from('products')
                    .update(
                      withUpdatedAt
                        ? { sort_order: orderMap[id], updated_at: nowIso }
                        : { sort_order: orderMap[id] }
                    )
                    .eq('id', id)
                    .select('id');
                  return { id, res };
                } catch (err: any) {
                  return { id, res: { data: null, error: err } };
                }
              })
            );
          let results = await runBatch(includeUpdatedAt);
          if (
            includeUpdatedAt &&
            results.some((item) => item.res.error && isMissingUpdatedAtColumnError(item.res.error))
          ) {
            includeUpdatedAt = false;
            results = await runBatch(false);
          }
          for (const { id, res } of results) {
            if (res.error) {
              failedIds.push(id);
              if (!firstErrorMsg) {
                firstErrorMsg = res.error?.message || 'ম্যানুয়াল অর্ডার সেভ করতে সমস্যা হয়েছে।';
              }
            } else if (Array.isArray(res.data) && res.data.length > 0) {
              res.data.forEach((row: any) => {
                if (row?.id) succeededIds.push(String(row.id));
              });
            } else {
              failedIds.push(id);
              if (!firstErrorMsg) firstErrorMsg = 'কিছু প্রোডাক্টের অর্ডার আপডেট হয়নি।';
            }
          }
        }
      } finally {
        setRealtimeSyncPaused(false);
      }
    } else {
      succeededIds.push(...cleanIds);
    }

    const dedupSucceeded = uniqueNonEmptyIds(succeededIds);
    const dedupFailed = uniqueNonEmptyIds(failedIds);
    let d1Sync: ProductEventSyncOutcome | undefined;

    if (dedupSucceeded.length > 0) {
      const succeededSet = new Set(dedupSucceeded);
      const updated = getCachedProducts().map((p) =>
        succeededSet.has(p.id) && orderMap[p.id] !== undefined
          ? { ...p, sort_order: orderMap[p.id], updated_at: nowIso }
          : p
      );
      setCachedProducts(updated);
      clearProductQueryCaches();
      await refreshCacheVersionAfterMutation('products');
      window.dispatchEvent(new Event('bexo_products_updated'));
      d1Sync = await syncChangedProductIds('upsert', dedupSucceeded);
    }

    const partial = dedupSucceeded.length > 0 && dedupFailed.length > 0;
    const success = dedupFailed.length === 0 && dedupSucceeded.length > 0;

    return {
      success,
      partial,
      updatedCount: dedupSucceeded.length,
      succeededIds: dedupSucceeded,
      failedIds: dedupFailed,
      orderMap,
      d1Sync,
      error: success
        ? undefined
        : partial
          ? `${dedupSucceeded.length}টি আপডেট হয়েছে, কিন্তু ${dedupFailed.length}টি ব্যর্থ হয়েছে। ${firstErrorMsg || ''}`.trim()
          : firstErrorMsg || 'কোনো প্রোডাক্টের অর্ডার আপডেট হয়নি।',
    };
  } catch (err: any) {
    const dedupSucceeded = uniqueNonEmptyIds(succeededIds);
    const dedupFailed = uniqueNonEmptyIds(
      cleanIds.filter((id) => !dedupSucceeded.includes(id))
    );
    let d1Sync: ProductEventSyncOutcome | undefined;
    if (dedupSucceeded.length > 0) {
      const succeededSet = new Set(dedupSucceeded);
      const updated = getCachedProducts().map((p) =>
        succeededSet.has(p.id) && orderMap[p.id] !== undefined
          ? { ...p, sort_order: orderMap[p.id], updated_at: nowIso }
          : p
      );
      setCachedProducts(updated);
      clearProductQueryCaches();
      await refreshCacheVersionAfterMutation('products');
      window.dispatchEvent(new Event('bexo_products_updated'));
      d1Sync = await syncChangedProductIds('upsert', dedupSucceeded);
    }
    return {
      success: false,
      partial: dedupSucceeded.length > 0,
      updatedCount: dedupSucceeded.length,
      succeededIds: dedupSucceeded,
      failedIds: dedupFailed,
      orderMap,
      d1Sync,
      error: err?.message || 'ম্যানুয়াল অর্ডার সেভ করতে সমস্যা হয়েছে।',
    };
  }
}

export interface CatalogCacheStatusInfo {
  ok: boolean;
  lastSyncAt: string | null;
  source?: string;
  manualSyncEnabled?: boolean;
  autoSyncEnabled?: boolean;
  productsCount?: number;
}

/**
 * Strictly read-only fetch to GET /api/catalog/cache-status for displaying last storefront publish time.
 */
export async function fetchCatalogCacheStatus(): Promise<CatalogCacheStatusInfo | null> {
  try {
    const res = await fetch('/api/catalog/cache-status', {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = await res.json();
    return {
      ok: Boolean(data?.ok),
      lastSyncAt: data?.last_sync_at || data?.snapshot?.generated_at || null,
      source: typeof data?.source === 'string' ? data.source : undefined,
      manualSyncEnabled: Boolean(data?.manual_sync_enabled),
      autoSyncEnabled: Boolean(data?.auto_sync_enabled),
      productsCount: typeof data?.counts?.products === 'number' ? data.counts.products : undefined,
    };
  } catch {
    return null;
  }
}

