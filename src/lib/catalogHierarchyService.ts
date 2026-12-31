import { supabase, isSupabaseConfigured } from './supabase';
import { MainCategorySection, SubCategoryItem, CatalogProduct, toBengaliNumber, DEFAULT_MAIN_CATEGORIES } from '../data/categoryCatalog';
import { fetchCloudflareCatalogCategories } from './cloudflareCatalogClient';
import { getCategoryMediaUrl, unwrapMediaProxyUrl } from './imageOptimizer';
import {
  getVersionedCachedDataset,
  getLocalVersionedEntry,
  setLocalVersionedEntry,
  refreshCacheVersionAfterMutation,
  setRealtimeSyncPaused,
} from './versionedCache';
import { queryClient, QUERY_KEYS, ADMIN_STATIC_STALE_TIME_MS } from './queryClient';
import { recordSyncLog } from './syncLogService';
import { syncChangedProductIds } from './productEventSyncClient';
import { slugMatchesSegment, dedupeSubcategoriesForParent } from './productScopeFilter';

export interface CustomCategoryPayload {
  nameBn: string;
  nameEn?: string;
  icon?: string;
  sortOrder?: number;
}

export interface CustomSubCategoryPayload {
  mainCategoryId: string;
  name: string;
  slug?: string;
  image?: string;
  sortOrder?: number;
}

export interface CreatedCategoryResult {
  type: 'main' | 'sub';
  mainCategoryId: string;
  mainCategoryName: string;
  subId?: string;
  subName?: string;
  dbId?: string;
}

export interface ResolvedCategoryEntry {
  id: string;
  name: string;
  slug: string;
  mainId: string;
  mainName: string;
  subId: string;
  subName: string;
}

export interface CategoryProductCounts {
  mainCounts: Record<string, number>;
  subCounts: Record<string, number>;
  totalCount: number;
  updatedAt?: number;
}

const LOCAL_STORAGE_KEY = 'bexo_catalog_hierarchy_cache_v5';
const UUID_MAP_STORAGE_KEY = 'bexo_catalog_uuid_map_v1';
const CATEGORY_COUNTS_STORAGE_KEY = 'bexo_category_product_counts_v1';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const DEFAULT_MAIN_ID_SET = new Set(DEFAULT_MAIN_CATEGORIES.map((m) => m.id));
const DEFAULT_SUB_BY_ID = new Map<string, { mainId: string; name: string; image?: string }>();
DEFAULT_MAIN_CATEGORIES.forEach((m) => {
  (m.subcategories || []).forEach((s) => {
    DEFAULT_SUB_BY_ID.set(s.id, { mainId: m.id, name: s.name, image: s.image });
  });
});

/**
 * Generates clean ASCII kebab-case slug stem without leading/trailing/multiple dashes
 * so Bengali-only category/product names never produce "-1234" or triple-dash "---" slugs.
 */
export function toSafeAsciiSlugPart(input: string = '', fallbackPrefix = 'item'): string {
  const cleaned = String(input || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .trim()
    .replace(/[-\s]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || fallbackPrefix;
}

function isMissingSubcategoriesTableError(error: any): boolean {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    (msg.includes('subcategories') && (msg.includes('does not exist') || msg.includes('schema cache')))
  );
}

function isTestCategory(name: string = '', slug: string = ''): boolean {
  const n = (name || '').toLowerCase();
  const s = (slug || '').toLowerCase();
  return (
    n.includes('test cat') ||
    n.includes('test-cat') ||
    n.includes('testcat') ||
    s.includes('test-cat') ||
    s.includes('testcat') ||
    (n.includes('test') && n.includes('cat'))
  );
}

export function isInvalidSelfSub(mainId: string = '', mainName: string = '', sub: any): boolean {
  if (!sub) return true;
  const sId = (sub.id || '').trim();
  const sSlug = (sub.slug || '').trim();
  const sName = (sub.name || '').trim();
  const mId = (mainId || '').trim();
  const mName = (mainName || '').trim();

  if (sId && mId && (sId === mId || sSlug === mId)) return true;
  if (sName && mName && (sName === mName || sName.toLowerCase() === mName.toLowerCase())) return true;
  if (sName && mId && sName === mId) return true;
  return isTestCategory(sub.name, sub.id) || isTestCategory(sub.name, sub.slug);
}

function loadInitialCache(): MainCategorySection[] {
  try {
    const versioned = getLocalVersionedEntry<MainCategorySection[]>('categories');
    if (versioned && Array.isArray(versioned.data) && versioned.data.length > 0) {
      return versioned.data;
    }
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem('bexo_catalog_hierarchy_cache_v2');
      localStorage.removeItem('bexo_catalog_hierarchy_cache_v3');
      localStorage.removeItem('bexo_catalog_hierarchy_cache_v4');

      const saved = localStorage.getItem(LOCAL_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed
            .filter((cat: any) => !isTestCategory(cat.name, cat.id) && !isTestCategory(cat.nameBn, cat.id))
            .map((cat: any) => ({
              ...cat,
              subcategories: (cat.subcategories || []).filter((sub: any) => !isInvalidSelfSub(cat.id, cat.nameBn, sub))
            }));
        }
      }
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_MAIN_CATEGORIES;
}

function loadInitialUuidMap(): Record<string, ResolvedCategoryEntry> {
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(UUID_MAP_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    }
  } catch {
    // ignore
  }
  return {};
}

function hasNonEmptyCategoryCounts(counts: CategoryProductCounts | null | undefined): boolean {
  if (!counts || typeof counts !== 'object') return false;
  return (
    Number(counts.totalCount || 0) > 0 ||
    Object.keys(counts.subCounts || {}).length > 0 ||
    Object.keys(counts.mainCounts || {}).length > 0
  );
}

function loadInitialCountsCache(): CategoryProductCounts | null {
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(CATEGORY_COUNTS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (
          parsed &&
          typeof parsed === 'object' &&
          parsed.subCounts &&
          parsed.mainCounts &&
          hasNonEmptyCategoryCounts(parsed as CategoryProductCounts)
        ) {
          return parsed as CategoryProductCounts;
        }
      }
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

let categoriesCache: MainCategorySection[] = loadInitialCache();
let uuidCategoryMap: Record<string, ResolvedCategoryEntry> = loadInitialUuidMap();
let categoryCountsCache: CategoryProductCounts | null = loadInitialCountsCache();
let subAliasIdsByCanonical: Record<string, string[]> = {};
let isSyncedToSupabase = false;
let isLiveSyncedFromSupabase = false;
let lastCategoriesSyncAt = 0;
let pendingLoadPromise: Promise<MainCategorySection[]> | null = null;
let pendingLiveLoadPromise: Promise<MainCategorySection[]> | null = null;

export function getSubcategoryAliasIds(subIdOrSlug?: string | null): string[] {
  const clean = String(subIdOrSlug || '').trim();
  if (!clean) return [];
  const direct = subAliasIdsByCanonical[clean];
  if (direct && direct.length > 0) return direct;
  for (const aliases of Object.values(subAliasIdsByCanonical)) {
    if (aliases.includes(clean)) return aliases;
  }
  return [clean];
}

if (typeof window !== 'undefined') {
  window.addEventListener('bexo_versioned_cache_invalidated', (ev: Event) => {
    const key = (ev as CustomEvent)?.detail?.key;
    if (key === 'categories') {
      isSyncedToSupabase = false;
      isLiveSyncedFromSupabase = false;
      try {
        localStorage.removeItem(LOCAL_STORAGE_KEY);
      } catch {}
    }
    if (key === 'products' || key === 'categories') {
      categoryCountsCache = null;
      try {
        localStorage.removeItem(CATEGORY_COUNTS_STORAGE_KEY);
      } catch {}
    }
  });
}

export function getCategoryProductCountsCache(): CategoryProductCounts | null {
  return categoryCountsCache;
}

export function setCategoryProductCountsCache(counts: CategoryProductCounts): void {
  categoryCountsCache = {
    mainCounts: counts.mainCounts || {},
    subCounts: counts.subCounts || {},
    totalCount: Number(counts.totalCount || 0),
    updatedAt: counts.updatedAt || Date.now(),
  };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CATEGORY_COUNTS_STORAGE_KEY, JSON.stringify(categoryCountsCache));
    }
  } catch {
    // ignore storage quota issues
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('bexo_catalog_hierarchy_updated'));
  }
}

export function hasCategoryCountsSynced(): boolean {
  return hasNonEmptyCategoryCounts(categoryCountsCache);
}

export function hasCategoriesLoaded(): boolean {
  return isSyncedToSupabase || categoriesCache.length > 0;
}

export function getCachedCategoriesSync(): MainCategorySection[] {
  return categoriesCache;
}

export function getCachedSubcategoryCount(): number {
  if (!categoryCountsCache) return 0;
  const merged = getAllMergedCategories([], categoryCountsCache, { hideEmpty: true });
  const subCount = merged.reduce((sum, cat) => sum + cat.subcategories.length, 0);
  return subCount > 0 ? subCount : merged.length;
}

/**
 * Resolves category hierarchy metadata synchronously from the cached categories store
 * without needing a SQL `categories(*)` embedded join.
 */
export function resolveCategoryFromCache(
  categoryId?: string | null,
  categoryName?: string | null,
  productSlug?: string | null
): ResolvedCategoryEntry | null {
  if (categoryId && uuidCategoryMap[categoryId]) {
    return uuidCategoryMap[categoryId];
  }

  // Match by slug or name inside categoriesCache
  const needleId = (categoryId || '').trim();
  const needleName = (categoryName || '').trim().toLowerCase();

  for (const main of categoriesCache) {
    if (main.id === needleId || (needleName && (main.nameBn.toLowerCase() === needleName || main.name.toLowerCase() === needleName))) {
      return {
        id: main.id,
        name: main.nameBn || main.name,
        slug: main.id,
        mainId: main.id,
        mainName: main.nameBn || main.name,
        subId: '',
        subName: '',
      };
    }
    for (const sub of main.subcategories || []) {
      if (
        sub.id === needleId ||
        sub.slug === needleId ||
        (needleName && sub.name.toLowerCase() === needleName) ||
        (productSlug && sub.slug && slugMatchesSegment(productSlug, sub.slug))
      ) {
        return {
          id: sub.id,
          name: sub.name,
          slug: sub.slug || sub.id,
          mainId: main.id,
          mainName: main.nameBn || main.name,
          subId: sub.id,
          subName: sub.name,
        };
      }
    }
  }
  return null;
}

/**
 * Returns all matching category UUIDs from cached hierarchy for filtering a main category or subcategory.
 * When both `mainId` and `subSlugOrId` are provided, strictly requires parent membership.
 */
export function findMatchingCategoryUuids(mainId?: string, subSlugOrId?: string): string[] {
  const ids = new Set<string>();
  const targetSub = (subSlugOrId || '').trim();
  const targetMain = (mainId || '').trim();

  Object.values(uuidCategoryMap).forEach((entry) => {
    if (!entry?.id || !UUID_REGEX.test(entry.id)) return;
    if (targetSub) {
      // Strictly reject subcategories belonging to a different parent main category
      if (targetMain && targetMain !== 'all' && targetMain !== 'uncategorized' && entry.mainId && entry.mainId !== targetMain) {
        return;
      }
      if (
        entry.subId === targetSub ||
        entry.slug === targetSub ||
        entry.id === targetSub ||
        (entry.slug && entry.slug.endsWith(`--${targetSub}`))
      ) {
        ids.add(entry.id);
      }
    } else if (targetMain && targetMain !== 'all' && targetMain !== 'uncategorized') {
      if (entry.mainId === targetMain || entry.slug === targetMain || entry.id === targetMain) {
        ids.add(entry.id);
      }
    }
  });
  return Array.from(ids);
}

/**
 * Registers or updates a resolved category UUID entry in the local UUID map immediately.
 */
export function getUuidCategoryMap(): Record<string, ResolvedCategoryEntry> {
  return uuidCategoryMap;
}

export function registerCategoryUuidMapping(entry: ResolvedCategoryEntry): void {
  if (!entry?.id || !UUID_REGEX.test(entry.id)) return;
  persistUuidMap({
    ...uuidCategoryMap,
    [entry.id]: entry,
  });
}

function persistUuidMap(map: Record<string, ResolvedCategoryEntry>) {
  uuidCategoryMap = map;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(UUID_MAP_STORAGE_KEY, JSON.stringify(map));
    }
  } catch {
    // ignore
  }
}

function persistLocalCache(data: MainCategorySection[]) {
  categoriesCache = data;
  setLocalVersionedEntry('categories', data);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(data));
    }
  } catch (e) {
    console.warn('Notice: localStorage category save bypassed (quota or private mode):', e);
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('bexo_catalog_hierarchy_updated'));
  }
}

export interface LoadCategoriesOptions {
  preferLiveSupabase?: boolean;
}

function isAdminCatalogManagementPath(): boolean {
  if (typeof window === 'undefined') return false;
  return /^\/(admin|sub-admin)\/products\b/i.test(window.location.pathname || '');
}

async function fetchLiveCategoriesRowsFromSupabase(): Promise<{
  categories: any[];
  subcategories: any[];
}> {
  const pageSize = 500;
  const maxPages = 20;

  const categories: any[] = [];
  for (let page = 0; page < maxPages; page++) {
    const from = page * pageSize;
    const to = from + pageSize - 1;
    const { data, error } = await supabase
      .from('categories')
      .select('id, name, slug, sort_order, is_active, description')
      .order('sort_order', { ascending: true })
      .order('id', { ascending: true })
      .range(from, to);

    if (error) {
      throw new Error(error.message || 'ক্যাটাগরি ডাটাবেজ থেকে লোড করা যায়নি');
    }
    if (Array.isArray(data) && data.length > 0) {
      categories.push(...data);
    }
    if (!Array.isArray(data) || data.length < pageSize) {
      break;
    }
  }

  const subcategories: any[] = [];
  for (let page = 0; page < maxPages; page++) {
    const from = page * pageSize;
    const to = from + pageSize - 1;
    const { data, error } = await supabase
      .from('subcategories')
      .select('sub_id, main_id, name, sub_name, main_name, name_bn, slug, image, is_main, is_active, sort_order')
      .order('sort_order', { ascending: true })
      .order('sub_id', { ascending: true })
      .range(from, to);

    if (error) {
      if (isMissingSubcategoriesTableError(error)) {
        break;
      }
      throw new Error(error.message || 'সাব-ক্যাটাগরি ডাটাবেজ থেকে লোড করা যায়নি');
    }
    if (Array.isArray(data) && data.length > 0) {
      subcategories.push(...data);
    }
    if (!Array.isArray(data) || data.length < pageSize) {
      break;
    }
  }

  return { categories, subcategories };
}

export function buildCategoriesHierarchyFromRows(
  data: any[],
  subcategoriesRows: any[],
  options?: {
    d1CountsRows?: Array<{ category_id: string | null; product_count: number }>;
    d1TotalActiveProducts?: number;
    skipPersistSideEffects?: boolean;
  }
): MainCategorySection[] {
  const mainCats = new Map<string, MainCategorySection>();
  DEFAULT_MAIN_CATEGORIES.forEach(defaultMain => {
    mainCats.set(defaultMain.id, {
      ...defaultMain,
      subcategories: [...defaultMain.subcategories]
    });
  });

  const deactivatedSlugs = new Set<string>();
  const subsBySlug = new Map<string, any>();
  const subs: SubCategoryItem[] = [];
  const nextUuidMap: Record<string, ResolvedCategoryEntry> = {};

  // Collect explicitly deactivated slugs from both tables so deleted defaults stay hidden across all devices
  data.forEach((row: any) => {
    const slug = (row.slug || '').trim();
    if (slug && row.is_active === false) {
      deactivatedSlugs.add(slug);
    }
  });
  subcategoriesRows.forEach((subRow: any) => {
    const subKey = (subRow.sub_id || '').trim();
    if (subKey && subRow.is_active === false) {
      deactivatedSlugs.add(subKey);
    } else if (subKey && subRow.is_active === true) {
      // If re-activated in subcategories table, prefer active
      deactivatedSlugs.delete(subKey);
    }
  });

  // Remove deactivated default main categories & default subcategories
  deactivatedSlugs.forEach((slug) => {
    mainCats.delete(slug);
  });
  mainCats.forEach((main) => {
    main.subcategories = (main.subcategories || []).filter(
      (s) => !deactivatedSlugs.has(s.id) && !deactivatedSlugs.has(s.slug)
    );
  });

  // 1. Read main categories and subcategories cleanly from `subcategories` table (Storage URLs, no base64 bloat)
  subcategoriesRows.forEach((subRow: any) => {
    const subKey = (subRow.sub_id || '').trim();
    if (!subKey || subRow.is_active === false || deactivatedSlugs.has(subKey)) return;
    if (isTestCategory(subRow.name, subKey)) return;

    subsBySlug.set(subKey, subRow);

    if (subRow.is_main) {
      const existing = mainCats.get(subKey);
      const mainName = (subRow.name || '').trim() || existing?.nameBn || subKey;
      if (existing) {
        existing.nameBn = mainName;
        if (subRow.sort_order !== undefined && subRow.sort_order !== null) {
          existing.sortOrder = Number(subRow.sort_order);
        }
      } else {
        mainCats.set(subKey, {
          id: subKey,
          name: mainName,
          nameBn: mainName,
          totalCount: 0,
          totalCountBn: '০',
          subcategories: [],
          sortOrder: Number(subRow.sort_order ?? mainCats.size + 1)
        });
      }
    } else {
      const parentMainId = (subRow.main_id || '').trim();
      if (!parentMainId || deactivatedSlugs.has(parentMainId)) return;
      subs.push({
        id: subKey,
        name: (subRow.name || '').trim() || subKey,
        slug: subKey,
        count: 0,
        countBn: '০',
        image: getCategoryMediaUrl(subRow.image || '', 240),
        categoryId: parentMainId,
        categoryName: 'Category',
        sortOrder: subRow.sort_order
      });
    }
  });

  // 2. Map `categories.id` (product.category_id FK) to resolved main/sub metadata using `categories.slug`
  data.forEach((row: any) => {
    const slug = (row.slug || '').trim();
    if (!slug || row.is_active === false || deactivatedSlugs.has(slug) || isTestCategory(row.name, slug)) return;

    const matchedSubRow = subsBySlug.get(slug);
    const isCompositeSub =
      slug.includes('---') ||
      slug.includes('--') ||
      (matchedSubRow && !matchedSubRow.is_main);

    if (!isCompositeSub) {
      const existingMain = mainCats.get(slug);
      const rowCleanName = (row.name || '').trim();
      const mainNameBn = matchedSubRow?.name || existingMain?.nameBn || rowCleanName || slug;
      if (!existingMain) {
        mainCats.set(slug, {
          id: slug,
          name: rowCleanName || mainNameBn,
          nameBn: mainNameBn,
          totalCount: 0,
          totalCountBn: '০',
          subcategories: [],
          sortOrder: row.sort_order ?? matchedSubRow?.sort_order ?? mainCats.size + 1
        });
      } else {
        if (!matchedSubRow && rowCleanName && !UUID_REGEX.test(rowCleanName)) {
          existingMain.name = rowCleanName;
        }
        if (row.sort_order !== undefined && row.sort_order !== null && !matchedSubRow) {
          existingMain.sortOrder = Number(row.sort_order);
        }
      }
      if (row.id) {
        nextUuidMap[row.id] = {
          id: row.id,
          name: mainNameBn,
          slug,
          mainId: slug,
          mainName: mainNameBn,
          subId: '',
          subName: '',
        };
      }
    } else {
      // Handle both `mainId--subId` (created by findOrCreateCategory/addSubCategory) and `mainId---subId` slugs safely
      const tripleSepIdx = slug.indexOf('---');
      const doubleSepIdx = slug.indexOf('--');
      let rawParentPart = '';
      let rawSubPart = '';

      if (tripleSepIdx > 0 && (doubleSepIdx === -1 || tripleSepIdx <= doubleSepIdx)) {
        rawParentPart = slug.slice(0, tripleSepIdx);
        rawSubPart = slug;
      } else if (doubleSepIdx > 0) {
        rawParentPart = slug.slice(0, doubleSepIdx);
        rawSubPart = slug.slice(doubleSepIdx + 2);
      }

      const matchSubCandidate = (s: SubCategoryItem) =>
        s.slug === slug ||
        s.id === slug ||
        (rawSubPart !== '' && (s.id === rawSubPart || s.slug === rawSubPart)) ||
        (rawSubPart.length >= 6 && s.id.endsWith(`--${rawSubPart}`));

      const existingSub =
        subs.find(matchSubCandidate) ||
        Array.from(mainCats.values())
          .flatMap((m) => m.subcategories || [])
          .find(matchSubCandidate);

      const parentMainId = (
        matchedSubRow?.main_id ||
        existingSub?.categoryId ||
        rawParentPart
      ).trim();

      if (parentMainId && deactivatedSlugs.has(parentMainId)) return;

      const resolvedSubId = existingSub?.id || slug;
      const subName = matchedSubRow?.name || existingSub?.name || (row.name || '').trim() || slug;

      if (!existingSub && parentMainId) {
        subs.push({
          id: resolvedSubId,
          name: subName,
          slug: resolvedSubId,
          count: 0,
          countBn: '০',
          image: getCategoryMediaUrl(matchedSubRow?.image || '', 240),
          categoryId: parentMainId,
          categoryName: mainCats.get(parentMainId)?.nameBn || 'Category',
          sortOrder: matchedSubRow?.sort_order ?? row.sort_order ?? 1
        });
      }

      if (row.id) {
        nextUuidMap[row.id] = {
          id: row.id,
          name: subName,
          slug,
          mainId: parentMainId,
          mainName: mainCats.get(parentMainId)?.nameBn || 'Category',
          subId: resolvedSubId,
          subName,
        };
      }
    }
  });

  const movedSubParentById = new Map<string, string>();
  subs.forEach(sub => {
    if (sub.id && sub.categoryId) {
      movedSubParentById.set(sub.id, sub.categoryId);
    }
  });
  mainCats.forEach(main => {
    main.subcategories = (main.subcategories || []).filter(s => {
      const authoritativeParent = movedSubParentById.get(s.id) || movedSubParentById.get(s.slug);
      return !authoritativeParent || authoritativeParent === main.id;
    });
  });

  subs.forEach(sub => {
    if (deactivatedSlugs.has(sub.id) || deactivatedSlugs.has(sub.categoryId)) return;
    let main =
      mainCats.get(sub.categoryId) ||
      Array.from(mainCats.values()).find(m => m.id === sub.categoryId || m.nameBn === sub.categoryName);

    // Auto-create parent section if subcategories table had a valid parent not yet in mainCats
    if (!main && sub.categoryId && !deactivatedSlugs.has(sub.categoryId)) {
      const fallbackMainName =
        sub.categoryName && sub.categoryName !== 'Category' ? sub.categoryName : sub.categoryId;
      main = {
        id: sub.categoryId,
        name: fallbackMainName,
        nameBn: fallbackMainName,
        totalCount: 0,
        totalCountBn: '০',
        subcategories: [],
        sortOrder: mainCats.size + 1,
      };
      mainCats.set(sub.categoryId, main);
    }

    if (main) {
      sub.categoryName = main.nameBn;
      const subIdx = main.subcategories.findIndex(s => s.id === sub.id || s.slug === sub.slug);
      if (subIdx >= 0) {
        main.subcategories[subIdx] = {
          ...main.subcategories[subIdx],
          name: sub.name || main.subcategories[subIdx].name,
          image: sub.image || main.subcategories[subIdx].image,
          sortOrder: sub.sortOrder ?? main.subcategories[subIdx].sortOrder
        };
      } else {
        main.subcategories.push(sub);
      }
    }
  });

  // Compute raw counts per subId before deduplicating so populated duplicates always win canonical selection
  const rawSubCountsBySubId: Record<string, number> = { ...(categoryCountsCache?.subCounts || {}) };
  const d1CountsRows = options?.d1CountsRows;
  const d1TotalActiveProducts = options?.d1TotalActiveProducts;
  if (Array.isArray(d1CountsRows) && d1CountsRows.length > 0) {
    const nextUuidMapLowerForCounts: Record<string, ResolvedCategoryEntry> = {};
    for (const [k, v] of Object.entries(nextUuidMap)) {
      nextUuidMapLowerForCounts[k.trim().toLowerCase()] = v;
    }
    for (const cRow of d1CountsRows) {
      const cnt = Math.max(0, Number(cRow.product_count) || 0);
      if (cnt <= 0) continue;
      const rawCid = cRow.category_id ? String(cRow.category_id).trim() : '';
      const match = rawCid
        ? nextUuidMap[rawCid] || nextUuidMapLowerForCounts[rawCid.toLowerCase()]
        : undefined;
      if (match?.subId) {
        rawSubCountsBySubId[match.subId] = (rawSubCountsBySubId[match.subId] || 0) + cnt;
      }
    }
  }

  // Deduplicate sibling subcategories per parent by normalized name while preserving UUID aliases
  const canonicalIdByAlias: Record<string, string> = {};
  const mergedAliasesByCanonical: Record<string, string[]> = {};

  const built = Array.from(mainCats.values());
  built.sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
  built.forEach(main => {
    const validRawSubs = (main.subcategories || [])
      .filter(s => !isInvalidSelfSub(main.id, main.nameBn, s) && !deactivatedSlugs.has(s.id))
      .map(s => ({ ...s, image: getCategoryMediaUrl(s.image || '', 240) }));

    const deduped = dedupeSubcategoriesForParent(validRawSubs, rawSubCountsBySubId);
    Object.assign(canonicalIdByAlias, deduped.canonicalIdByAliasId);
    Object.assign(mergedAliasesByCanonical, deduped.aliasIdsByCanonicalId);

    main.subcategories = deduped.items.sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
  });

  if (!options?.skipPersistSideEffects) {
    subAliasIdsByCanonical = mergedAliasesByCanonical;
  }

  // Ensure mainName in nextUuidMap reflects resolved mainCat.nameBn (preserve duplicate subId aliases)
  Object.values(nextUuidMap).forEach(entry => {
    const m = mainCats.get(entry.mainId);
    if (m) entry.mainName = m.nameBn;
  });
  if (!options?.skipPersistSideEffects) {
    persistUuidMap(nextUuidMap);
  }

  // If D1 returned per-category active counts, populate counts caches immediately with zero RPC egress
  if (!options?.skipPersistSideEffects && Array.isArray(d1CountsRows) && d1CountsRows.length > 0) {
    const mainCounts: Record<string, number> = {};
    const subCounts: Record<string, number> = {};
    const nextUuidMapLower: Record<string, ResolvedCategoryEntry> = {};
    for (const [k, v] of Object.entries(nextUuidMap)) {
      nextUuidMapLower[k.trim().toLowerCase()] = v;
    }
    let totalCount = 0;
    for (const cRow of d1CountsRows) {
      const cnt = Math.max(0, Number(cRow.product_count) || 0);
      if (cnt <= 0) continue;
      totalCount += cnt;
      const rawCid = cRow.category_id ? String(cRow.category_id).trim() : '';
      const match = rawCid
        ? nextUuidMap[rawCid] || nextUuidMapLower[rawCid.toLowerCase()]
        : undefined;
      if (match) {
        if (match.subId) {
          const canonicalSubId = canonicalIdByAlias[match.subId] || match.subId;
          subCounts[canonicalSubId] = (subCounts[canonicalSubId] || 0) + cnt;
          if (canonicalSubId !== match.subId) {
            subCounts[match.subId] = (subCounts[match.subId] || 0) + cnt;
          }
        }
        if (match.mainId) mainCounts[match.mainId] = (mainCounts[match.mainId] || 0) + cnt;
      }
    }
    const effectiveTotal = Math.max(totalCount, Number(d1TotalActiveProducts || 0));
    if (effectiveTotal > 0) {
      setCategoryProductCountsCache({
        mainCounts,
        subCounts,
        totalCount: effectiveTotal,
        updatedAt: Date.now(),
      });
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(
            'bexo_products_total_count_v2',
            JSON.stringify({ version: 1, count: effectiveTotal, savedAt: Date.now() })
          );
        }
      } catch {}
    }
  }

  return built;
}

/**
 * Loads categories from Supabase directly when `preferLiveSupabase` is true (admin/sub-admin
 * management & post-mutation refreshes) so newly created/edited/deleted items appear immediately
 * without being overwritten by the stale edge-cached Cloudflare D1 snapshot.
 * Public storefront views keep using the edge-cached `/api/catalog/categories` snapshot.
 */
export async function loadCategoriesFromSupabase(
  forceRefresh = false,
  options?: LoadCategoriesOptions
): Promise<MainCategorySection[]> {
  if (!isSupabaseConfigured()) {
    return categoriesCache;
  }

  const preferLiveSupabase = options?.preferLiveSupabase ?? isAdminCatalogManagementPath();

  const needsUuidMapSync = Object.keys(uuidCategoryMap).length === 0;
  let allowUuidForceRefresh = false;
  if (needsUuidMapSync) {
    try {
      const lastAttempt = Number(localStorage.getItem('bexo_uuid_map_sync_ts_v1') || 0);
      allowUuidForceRefresh = !Number.isFinite(lastAttempt) || Date.now() - lastAttempt > 10 * 60 * 1000;
    } catch {
      allowUuidForceRefresh = false;
    }
  }

  if (preferLiveSupabase) {
    if (!forceRefresh && !allowUuidForceRefresh && isLiveSyncedFromSupabase) {
      const rqState = queryClient.getQueryState(QUERY_KEYS.categories);
      const rqData = queryClient.getQueryData<MainCategorySection[]>(QUERY_KEYS.categories);
      if (
        rqData &&
        rqData.length > 0 &&
        rqState?.dataUpdatedAt &&
        Date.now() - rqState.dataUpdatedAt < ADMIN_STATIC_STALE_TIME_MS
      ) {
        categoriesCache = rqData;
        isSyncedToSupabase = true;
        return rqData;
      }
    }

    if (pendingLiveLoadPromise && !forceRefresh) {
      return pendingLiveLoadPromise;
    }

    pendingLiveLoadPromise = (async () => {
      if (allowUuidForceRefresh) {
        try {
          localStorage.setItem('bexo_uuid_map_sync_ts_v1', String(Date.now()));
        } catch {}
      }
      try {
        const { categories: liveCats, subcategories: liveSubs } =
          await fetchLiveCategoriesRowsFromSupabase();
        if (liveCats.length === 0 && liveSubs.length === 0) {
          return categoriesCache;
        }
        const built = buildCategoriesHierarchyFromRows(liveCats, liveSubs);
        if (built.length > 0) {
          categoriesCache = built;
          queryClient.setQueryData(QUERY_KEYS.categories, built);
          setLocalVersionedEntry('categories', built);
          try {
            if (typeof localStorage !== 'undefined') {
              localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(built));
            }
          } catch {}
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new Event('bexo_catalog_hierarchy_updated'));
          }
        }
        isLiveSyncedFromSupabase = true;
        isSyncedToSupabase = true;
        lastCategoriesSyncAt = Date.now();
        return categoriesCache;
      } catch (err) {
        console.warn('Could not load live categories from Supabase:', err);
        return categoriesCache;
      } finally {
        pendingLiveLoadPromise = null;
      }
    })();

    return pendingLiveLoadPromise;
  }

  if (!forceRefresh && !allowUuidForceRefresh) {
    const rqState = queryClient.getQueryState(QUERY_KEYS.categories);
    const rqData = queryClient.getQueryData<MainCategorySection[]>(QUERY_KEYS.categories);
    if (
      rqData &&
      rqData.length > 0 &&
      rqState?.dataUpdatedAt &&
      Date.now() - rqState.dataUpdatedAt < ADMIN_STATIC_STALE_TIME_MS
    ) {
      categoriesCache = rqData;
      isSyncedToSupabase = true;
      return rqData;
    }
  }

  if (pendingLoadPromise && !forceRefresh) {
    return pendingLoadPromise;
  }

  pendingLoadPromise = (async () => {
    if (allowUuidForceRefresh) {
      try {
        localStorage.setItem('bexo_uuid_map_sync_ts_v1', String(Date.now()));
      } catch {}
    }
    try {
      const result = await getVersionedCachedDataset<MainCategorySection[]>(
        'categories',
        async () => {
          const cfCatData = await fetchCloudflareCatalogCategories(Boolean(forceRefresh));
          if (!cfCatData || (cfCatData.categories.length === 0 && (cfCatData.subcategories || []).length === 0)) {
            return categoriesCache;
          }

          return buildCategoriesHierarchyFromRows(
            cfCatData.categories,
            cfCatData.subcategories || [],
            {
              d1CountsRows: cfCatData.category_counts,
              d1TotalActiveProducts: cfCatData.total_active_products,
            }
          );
        },
        {
          forceRefresh: forceRefresh || allowUuidForceRefresh,
          maxTrustedAgeMs: 60 * 60 * 1000,
          fallbackMaxAgeMs: 60 * 60 * 1000,
          validate: (arr) => Array.isArray(arr) && arr.length > 0,
        }
      );

      if (result.length > 0) {
        categoriesCache = result;
        queryClient.setQueryData(QUERY_KEYS.categories, result);
        try {
          if (typeof localStorage !== 'undefined') {
            localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(result));
          }
        } catch {}
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new Event('bexo_catalog_hierarchy_updated'));
        }
      }
      isSyncedToSupabase = true;
      lastCategoriesSyncAt = Date.now();
      return categoriesCache;
    } catch (err) {
      console.warn('Could not sync categories from edge catalog:', err);
      return categoriesCache;
    } finally {
      pendingLoadPromise = null;
    }
  })();

  return pendingLoadPromise;
}

/**
 * Returns the cached merged list of Main Categories & Subcategories.
 * Pure synchronous selector — never fires Supabase network calls during render.
 */
export function getAllMergedCategories(
  allProducts: CatalogProduct[] = [],
  explicitCounts?: CategoryProductCounts | null,
  options: { hideEmpty?: boolean } = {}
): MainCategorySection[] {
  const useAllProducts = Array.isArray(allProducts) && allProducts.length > 0;
  const countsSource = useAllProducts ? null : (explicitCounts ?? categoryCountsCache);
  const canFilterEmpty = Boolean(options.hideEmpty) && (useAllProducts || hasNonEmptyCategoryCounts(countsSource));

  const result: MainCategorySection[] = [];
  categoriesCache.forEach(mainCat => {
    let mainTotal = 0;
    const validSubsRaw = (mainCat.subcategories || []).filter(
      sub => !isInvalidSelfSub(mainCat.id, mainCat.nameBn, sub)
    );
    const dedupedSubs = dedupeSubcategoriesForParent(validSubsRaw, countsSource?.subCounts);
    const updatedSubcategories = dedupedSubs.items.map(sub => {
      const subAliases = new Set(
        [sub.id, sub.slug, ...(dedupedSubs.aliasIdsByCanonicalId[sub.id] || [])]
          .filter(Boolean)
          .map((v) => String(v).trim())
      );

      if (useAllProducts) {
        const matchingProducts = allProducts.filter(p => {
          const pMainId = (p as any).main_category_id || p.categoryId;
          const pMainName = (p as any).main_category_name || (p as any).category_name || p.categoryName;
          const pSubId = (p as any).subcategory_id || p.subcategoryId;
          const pSubName = (p as any).subcategory_name || p.subcategoryName || (p as any).sub_category;
          const pCatRecord = (p as any).categories;
          const pCatId = (p as any).category_id;

          // Strict main category match — never match parent via loose substring `.includes()`
          const matchesMain =
            pMainId === mainCat.id ||
            pMainName === mainCat.nameBn ||
            pMainName === mainCat.name;

          const matchesSub =
            (pSubId && subAliases.has(String(pSubId).trim())) ||
            pSubName === sub.name ||
            (pCatId && subAliases.has(String(pCatId).trim())) ||
            (pCatRecord?.slug && subAliases.has(String(pCatRecord.slug).trim())) ||
            pCatRecord?.name === sub.name ||
            (pCatRecord?.id && subAliases.has(String(pCatRecord.id).trim()));

          if (matchesSub) {
            if (matchesMain || !pMainId || pMainId === 'general') return true;
          }
          return false;
        });

        const count = matchingProducts.length;
        mainTotal += count;
        const firstProductImage = matchingProducts[0]?.image_url || matchingProducts[0]?.gallery?.[0];
        const rawImage = sub.image && sub.image.trim()
          ? sub.image.trim()
          : (firstProductImage || getPresetSubcategoryImage(sub.id, sub.name, mainCat.id, mainCat.nameBn || mainCat.name));
        const resolvedImage = getCategoryMediaUrl(rawImage, 240);

        return {
          ...sub,
          image: resolvedImage,
          count,
          countBn: toBengaliNumber(count)
        };
      }

      let count = 0;
      if (countsSource?.subCounts) {
        const direct = countsSource.subCounts[sub.id] ?? countsSource.subCounts[sub.slug];
        if (direct !== undefined) {
          count = Number(direct) || 0;
        } else {
          for (const alias of subAliases) {
            count += Number(countsSource.subCounts[alias] || 0);
          }
        }
      }
      mainTotal += count;
      const rawImage = sub.image && sub.image.trim()
        ? sub.image.trim()
        : getPresetSubcategoryImage(sub.id, sub.name, mainCat.id, mainCat.nameBn || mainCat.name);
      const resolvedImage = getCategoryMediaUrl(rawImage, 240);

      return {
        ...sub,
        image: resolvedImage,
        count,
        countBn: toBengaliNumber(count)
      };
    });

    if (!useAllProducts && countsSource?.mainCounts?.[mainCat.id]) {
      mainTotal = Math.max(mainTotal, Number(countsSource.mainCounts[mainCat.id] || 0));
    }

    const visibleSubcategories = canFilterEmpty
      ? updatedSubcategories.filter(sub => sub.count > 0)
      : updatedSubcategories;

    // Auto-hide main categories with 0 active products / 0 visible subcategories on storefront views
    if (canFilterEmpty && (visibleSubcategories.length === 0 || mainTotal <= 0)) {
      return;
    }

    // Ensure subcategories are sorted by sortOrder (stable sorting)
    visibleSubcategories.sort((a, b) => {
      const orderA = Number(a.sortOrder ?? 999);
      const orderB = Number(b.sortOrder ?? 999);
      if (orderA !== orderB) return orderA - orderB;
      return (a.name || '').localeCompare(b.name || '');
    });

    result.push({
      ...mainCat,
      totalCount: mainTotal,
      totalCountBn: toBengaliNumber(mainTotal),
      subcategories: visibleSubcategories
    });
  });

  // Ensure main categories are sorted by sortOrder
  result.sort((a, b) => {
    const orderA = Number(a.sortOrder ?? 999);
    const orderB = Number(b.sortOrder ?? 999);
    if (orderA !== orderB) return orderA - orderB;
    return (a.nameBn || '').localeCompare(b.nameBn || '');
  });

  return result;
}

export async function addMainCategory(payload: CustomCategoryPayload): Promise<CreatedCategoryResult> {
  if (!isSupabaseConfigured()) {
    throw new Error('ডাটাবেজ সংযুক্ত নেই। অনুগ্রহ করে পরে আবার চেষ্টা করুন।');
  }

  const cleanName = payload.nameBn.trim();
  if (!cleanName) {
    throw new Error('ক্যাটাগরির নাম দেওয়া বাধ্যতামূলক।');
  }

  const slugStem = toSafeAsciiSlugPart(payload.nameEn || cleanName, 'cat');
  const slug = `${slugStem}-${Date.now()}`;
  if (isTestCategory(cleanName, slug)) {
    throw new Error('এই নামের ক্যাটাগরি অনুমোদিত নয়। অনুগ্রহ করে একটি সঠিক নাম দিন।');
  }
  const sortOrderVal = payload.sortOrder ?? categoriesCache.length + 1;

  const { data: insertedCat, error } = await supabase
    .from('categories')
    .insert([{
      name: cleanName,
      slug: slug,
      description: JSON.stringify({ is_main: true, nameBn: cleanName, nameEn: payload.nameEn?.trim() || '' }),
      is_active: true,
      sort_order: sortOrderVal
    }])
    .select('id')
    .single();

  if (error) {
    console.error('Supabase categories insert error:', error.message);
    void recordSyncLog({
      entity_type: 'categories',
      action: 'create',
      status: 'failed',
      target_name: cleanName,
      details: error.message || 'মেইন ক্যাটাগরি ডাটাবেজে সংরক্ষণ করা যায়নি',
    });
    throw new Error(error.message || 'মেইন ক্যাটাগরি ডাটাবেজে সংরক্ষণ করা যায়নি');
  }

  const { error: subErr } = await supabase.from('subcategories').upsert({
    sub_id: slug,
    main_id: slug,
    name: cleanName,
    sub_name: cleanName,
    main_name: cleanName,
    name_bn: cleanName,
    is_main: true,
    slug,
    image: '',
    is_active: true,
    sort_order: sortOrderVal
  }, { onConflict: 'sub_id' });

  if (subErr && !isMissingSubcategoriesTableError(subErr)) {
    if (insertedCat?.id) {
      try {
        await supabase.from('categories').delete().eq('id', insertedCat.id);
      } catch {
        // best-effort rollback
      }
    }
    const errMsg = `মেইন ক্যাটাগরি সংরক্ষণ ব্যর্থ হয়েছে: ${subErr.message}`;
    void recordSyncLog({
      entity_type: 'categories',
      action: 'create',
      status: 'failed',
      target_name: cleanName,
      details: errMsg,
    });
    throw new Error(errMsg);
  }

  if (insertedCat?.id) {
    registerCategoryUuidMapping({
      id: insertedCat.id,
      name: cleanName,
      slug,
      mainId: slug,
      mainName: cleanName,
      subId: '',
      subName: '',
    });
  }

  await refreshCacheVersionAfterMutation('categories');
  await loadCategoriesFromSupabase(true, { preferLiveSupabase: true });

  void recordSyncLog({
    entity_type: 'categories',
    action: 'create',
    status: 'success',
    target_name: cleanName,
    details: `নতুন মেইন ক্যাটাগরি (${slug}) ডাটাবেজে সংরক্ষিত হয়েছে`,
  });
  return {
    type: 'main',
    mainCategoryId: slug,
    mainCategoryName: cleanName,
    dbId: insertedCat?.id,
  };
}

export async function editMainCategory(
  id: string,
  payload: { nameBn?: string; nameEn?: string; sortOrder?: number; isActive?: boolean }
): Promise<void> {
  const currentCat = categoriesCache.find(c => c.id === id);
  const oldSortOrder = currentCat?.sortOrder;
  const newSortOrder = payload.sortOrder;

  const otherCatToSwap = (newSortOrder !== undefined && oldSortOrder !== undefined)
    ? categoriesCache.find(c => c.id !== id && c.sortOrder === newSortOrder)
    : null;

  if (!isSupabaseConfigured()) {
    throw new Error('ডাটাবেজ সংযুক্ত নেই। অনুগ্রহ করে পরে আবার চেষ্টা করুন।');
  }

  // 1. Handle sort order swap in Supabase if needed (upsert if default category not yet in DB)
  if (otherCatToSwap && oldSortOrder !== undefined) {
    const { data: swapExisting } = await supabase
      .from('categories')
      .select('id')
      .eq('slug', otherCatToSwap.id)
      .maybeSingle();

    if (swapExisting) {
      const { error: swapErr } = await supabase
        .from('categories')
        .update({ sort_order: oldSortOrder })
        .eq('slug', otherCatToSwap.id);
      if (swapErr) throw new Error(swapErr.message);
    } else {
      const { error: swapInsErr } = await supabase.from('categories').upsert({
        name: otherCatToSwap.nameBn || otherCatToSwap.name,
        slug: otherCatToSwap.id,
        description: JSON.stringify({ is_main: true, nameBn: otherCatToSwap.nameBn }),
        is_active: true,
        sort_order: oldSortOrder,
      }, { onConflict: 'slug' });
      if (swapInsErr) throw new Error(swapInsErr.message);
    }

    const { error: subSwapErr } = await supabase.from('subcategories').upsert({
      sub_id: otherCatToSwap.id,
      main_id: otherCatToSwap.id,
      name: otherCatToSwap.nameBn || otherCatToSwap.name,
      sub_name: otherCatToSwap.nameBn || otherCatToSwap.name,
      main_name: otherCatToSwap.nameBn || otherCatToSwap.name,
      name_bn: otherCatToSwap.nameBn || otherCatToSwap.name,
      is_main: true,
      slug: otherCatToSwap.id,
      image: '',
      is_active: true,
      sort_order: oldSortOrder,
    }, { onConflict: 'sub_id' });
    if (subSwapErr && !isMissingSubcategoriesTableError(subSwapErr)) {
      throw new Error(`ক্যাটাগরি ক্রম পরিবর্তন ব্যর্থ হয়েছে: ${subSwapErr.message}`);
    }
  }

    // 2. Update or upsert the targeted category in `categories`
    const { data: existingRow, error: fetchErr } = await supabase
      .from('categories')
      .select('id, name, slug, description, sort_order, is_active')
      .eq('slug', id)
      .maybeSingle();

    if (fetchErr) throw new Error(fetchErr.message);

    const resolvedNameBn = payload.nameBn?.trim() || currentCat?.nameBn || existingRow?.name || id;
    const resolvedSort = payload.sortOrder ?? currentCat?.sortOrder ?? existingRow?.sort_order ?? 1;
    const resolvedIsActive =
      payload.isActive !== undefined
        ? payload.isActive
        : existingRow?.is_active !== undefined
        ? Boolean(existingRow.is_active)
        : true;

    let desc: any = { is_main: true };
    try {
      desc = existingRow?.description ? JSON.parse(existingRow.description) : { is_main: true };
    } catch {
      desc = { is_main: true };
    }
    desc.is_main = true;
    desc.nameBn = resolvedNameBn;
    if (payload.nameEn) desc.nameEn = payload.nameEn.trim();
    if (payload.isActive !== undefined) {
      desc.hiddenByToggle = !payload.isActive;
    }

    if (existingRow) {
      const updateData: any = {
        name: payload.nameBn?.trim() || payload.nameEn?.trim() || existingRow.name,
        description: JSON.stringify(desc),
        is_active: resolvedIsActive,
        sort_order: resolvedSort,
      };
      const { error } = await supabase.from('categories').update(updateData).eq('slug', id);
      if (error) {
        void recordSyncLog({
          entity_type: 'categories',
          action: 'update',
          status: 'failed',
          target_name: resolvedNameBn,
          details: error.message || 'মেইন ক্যাটাগরি আপডেট করা যায়নি',
        });
        throw new Error(error.message || 'মেইন ক্যাটাগরি আপডেট করা যায়নি');
      }
    } else {
      const { error: upsertErr } = await supabase.from('categories').upsert({
        name: resolvedNameBn,
        slug: id,
        description: JSON.stringify(desc),
        is_active: resolvedIsActive,
        sort_order: resolvedSort,
      }, { onConflict: 'slug' });
      if (upsertErr) {
        void recordSyncLog({
          entity_type: 'categories',
          action: 'update',
          status: 'failed',
          target_name: resolvedNameBn,
          details: upsertErr.message || 'মেইন ক্যাটাগরি আপডেট করা যায়নি',
        });
        throw new Error(upsertErr.message || 'মেইন ক্যাটাগরি আপডেট করা যায়নি');
      }
    }

    const { error: subErr } = await supabase.from('subcategories').upsert({
      sub_id: id,
      main_id: id,
      name: resolvedNameBn,
      sub_name: resolvedNameBn,
      main_name: resolvedNameBn,
      name_bn: resolvedNameBn,
      is_main: true,
      slug: id,
      image: '',
      is_active: resolvedIsActive,
      sort_order: resolvedSort,
    }, { onConflict: 'sub_id' });
    if (subErr && !isMissingSubcategoriesTableError(subErr)) {
      const errMsg = `মেইন ক্যাটাগরি আপডেট ব্যর্থ হয়েছে: ${subErr.message}`;
      void recordSyncLog({
        entity_type: 'categories',
        action: 'update',
        status: 'failed',
        target_name: resolvedNameBn,
        details: errMsg,
      });
      throw new Error(errMsg);
    }

    await refreshCacheVersionAfterMutation('categories');
    await loadCategoriesFromSupabase(true, { preferLiveSupabase: true });
    void recordSyncLog({
      entity_type: 'categories',
      action: 'update',
      status: 'success',
      target_name: resolvedNameBn,
      details: `মেইন ক্যাটাগরি (${id}) আপডেট হয়েছে`,
    });
}

/**
 * Loads main categories that were explicitly hidden via the admin Hide/Show toggle
 * (stored as `description.hiddenByToggle === true` with `is_active = false`),
 * without resurrecting deleted default categories.
 */
export async function fetchHiddenMainCategories(): Promise<MainCategorySection[]> {
  if (!isSupabaseConfigured()) return [];
  try {
    const { data, error } = await supabase
      .from('categories')
      .select('slug, name, description, sort_order, is_active')
      .eq('is_active', false);
    if (error || !Array.isArray(data)) return [];
    const hidden: MainCategorySection[] = [];
    for (const row of data) {
      const slug = String(row?.slug || '').trim();
      if (!slug || slug.includes('--')) continue;
      let parsed: any = null;
      try {
        parsed = row?.description ? JSON.parse(row.description) : null;
      } catch {
        parsed = null;
      }
      if (!parsed || parsed.hiddenByToggle !== true) continue;
      const nameBn = String(parsed.nameBn || row.name || slug).trim();
      hidden.push({
        id: slug,
        name: String(parsed.nameEn || row.name || nameBn).trim(),
        nameBn,
        totalCount: 0,
        totalCountBn: '০',
        subcategories: [],
        sortOrder: Number(row.sort_order ?? 999),
        isActive: false,
      });
    }
    return hidden.sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999));
  } catch {
    return [];
  }
}

export async function deleteMainCategory(id: string): Promise<void> {
  if (!isSupabaseConfigured()) {
    throw new Error('ডাটাবেজ সংযুক্ত নেই। অনুগ্রহ করে পরে আবার চেষ্টা করুন।');
  }

  const targetCat = categoriesCache.find(c => c.id === id);
  const subIdsToRemove = (targetCat?.subcategories || []).map((s) => s.id).filter(Boolean);

  for (const subId of subIdsToRemove) {
    if (DEFAULT_SUB_BY_ID.has(subId)) {
      const defSub = DEFAULT_SUB_BY_ID.get(subId)!;
      const { error } = await supabase.from('categories').upsert({
        name: defSub.name,
        slug: subId,
        is_active: false,
        sort_order: 999,
      }, { onConflict: 'slug' });
      if (error) throw new Error(error.message);

      const { error: subErr } = await supabase.from('subcategories').upsert({
        sub_id: subId,
        main_id: defSub.mainId,
        name: defSub.name,
        is_main: false,
        slug: subId,
        is_active: false,
      }, { onConflict: 'sub_id' });
      if (subErr && !isMissingSubcategoriesTableError(subErr)) {
        throw new Error(`সাব-ক্যাটাগরি নিষ্ক্রিয় করতে সমস্যা হয়েছে: ${subErr.message}`);
      }
    } else {
      const { data: rpcRes, error: rpcErr } = await supabase.rpc('delete_category_with_tombstone', {
        p_entity_type: 'subcategory',
        p_identifier: subId,
        p_reason: 'admin_delete_main_cascade_sub',
      });
      if (rpcErr || (rpcRes && (rpcRes as any).success === false)) {
        throw new Error(rpcErr?.message || (rpcRes as any)?.error || 'সাব-ক্যাটাগরি ডিলিট করা যায়নি');
      }
    }
  }

  if (DEFAULT_MAIN_ID_SET.has(id)) {
    const defName = targetCat?.nameBn || targetCat?.name || id;
    const { error } = await supabase.from('categories').upsert({
      name: defName,
      slug: id,
      is_active: false,
      sort_order: 999,
    }, { onConflict: 'slug' });
    if (error) throw new Error(error.message);

    const { error: subErr } = await supabase.from('subcategories').upsert({
      sub_id: id,
      main_id: id,
      name: defName,
      is_main: true,
      slug: id,
      is_active: false,
    }, { onConflict: 'sub_id' });
    if (subErr && !isMissingSubcategoriesTableError(subErr)) {
      throw new Error(`মেইন ক্যাটাগরি নিষ্ক্রিয় করতে সমস্যা হয়েছে: ${subErr.message}`);
    }
  } else {
    const { data: rpcRes, error: rpcErr } = await supabase.rpc('delete_category_with_tombstone', {
      p_entity_type: 'category',
      p_identifier: id,
      p_reason: 'admin_delete_main_category',
    });
    if (rpcErr || (rpcRes && (rpcRes as any).success === false)) {
      throw new Error(rpcErr?.message || (rpcRes as any)?.error || 'মেইন ক্যাটাগরি ডিলিট করা যায়নি');
    }
  }

  await refreshCacheVersionAfterMutation('categories');
  await loadCategoriesFromSupabase(true, { preferLiveSupabase: true });
  void recordSyncLog({
    entity_type: 'categories',
    action: 'delete',
    status: 'success',
    target_name: targetCat?.nameBn || targetCat?.name || id,
    details: `মেইন ক্যাটাগরি (${id}) ডিলিট/নিষ্ক্রিয় হয়েছে`,
  });
}

export async function addSubCategory(payload: CustomSubCategoryPayload): Promise<CreatedCategoryResult> {
  if (!isSupabaseConfigured()) {
    throw new Error('ডাটাবেজ সংযুক্ত নেই। অনুগ্রহ করে পরে আবার চেষ্টা করুন।');
  }

  const mainCategoryId = (payload.mainCategoryId || '').trim();
  if (!mainCategoryId) {
    throw new Error('মেইন ক্যাটাগরি নির্বাচন করুন।');
  }

  const cleanName = payload.name.trim();
  if (!cleanName) {
    throw new Error('সাব-ক্যাটাগরির নাম দেওয়া বাধ্যতামূলক।');
  }

  let mainCat = categoriesCache.find(c => c.id === mainCategoryId);
  if (!mainCat) {
    await loadCategoriesFromSupabase(true, { preferLiveSupabase: true });
    mainCat = categoriesCache.find(c => c.id === mainCategoryId);
  }
  const mainName = mainCat ? mainCat.nameBn : 'Category';

  if (
    cleanName.toLowerCase() === mainName.trim().toLowerCase() ||
    cleanName.toLowerCase() === mainCategoryId.toLowerCase()
  ) {
    throw new Error('সাব-ক্যাটাগরির নাম মেইন ক্যাটাগরির নামের সাথে হুবহু এক হতে পারবে না। অনুগ্রহ করে আলাদা নাম দিন।');
  }

  const slugStem = toSafeAsciiSlugPart(payload.slug || cleanName, 'sub');
  const slug = `${slugStem}-${Date.now()}`;
  const id = `${mainCategoryId}--${slug}`;

  if (isTestCategory(cleanName, id)) {
    throw new Error('এই নামের সাব-ক্যাটাগরি অনুমোদিত নয়। অনুগ্রহ করে একটি সঠিক নাম দিন।');
  }

  const fallbackImage = unwrapMediaProxyUrl(payload.image?.trim() || '');
  const sortOrderVal = payload.sortOrder ?? ((mainCat?.subcategories?.length || 0) + 1);

  const { data: insertedCat, error } = await supabase
    .from('categories')
    .insert([{
      name: cleanName,
      slug: id,
      description: JSON.stringify({
        main_id: mainCategoryId,
        main_name: mainName,
        sub_id: id,
        sub_name: cleanName,
        image: fallbackImage
      }),
      is_active: true,
      sort_order: sortOrderVal
    }])
    .select('id')
    .single();

  if (error) {
    console.error('Supabase subcategories insert error:', error.message);
    void recordSyncLog({
      entity_type: 'subcategories',
      action: 'create',
      status: 'failed',
      target_name: cleanName,
      details: error.message || 'সাব-ক্যাটাগরি ডাটাবেজে সংরক্ষণ করা যায়নি',
    });
    throw new Error(error.message || 'সাব-ক্যাটাগরি ডাটাবেজে সংরক্ষণ করা যায়নি');
  }

  const { error: subErr } = await supabase.from('subcategories').upsert({
    sub_id: id,
    main_id: mainCategoryId,
    name: cleanName,
    sub_name: cleanName,
    main_name: mainName,
    name_bn: cleanName,
    is_main: false,
    slug: id,
    image: fallbackImage,
    is_active: true,
    sort_order: sortOrderVal
  }, { onConflict: 'sub_id' });

  if (subErr && !isMissingSubcategoriesTableError(subErr)) {
    if (insertedCat?.id) {
      try {
        await supabase.from('categories').delete().eq('id', insertedCat.id);
      } catch {
        // best-effort rollback
      }
    }
    const errMsg = `সাব-ক্যাটাগরি সংরক্ষণ ব্যর্থ হয়েছে: ${subErr.message}`;
    void recordSyncLog({
      entity_type: 'subcategories',
      action: 'create',
      status: 'failed',
      target_name: cleanName,
      details: errMsg,
    });
    throw new Error(errMsg);
  }

  if (insertedCat?.id) {
    registerCategoryUuidMapping({
      id: insertedCat.id,
      name: cleanName,
      slug: id,
      mainId: mainCategoryId,
      mainName,
      subId: id,
      subName: cleanName,
    });
  }

  await refreshCacheVersionAfterMutation('categories');
  await loadCategoriesFromSupabase(true, { preferLiveSupabase: true });

  void recordSyncLog({
    entity_type: 'subcategories',
    action: 'create',
    status: 'success',
    target_name: cleanName,
    details: `নতুন সাব-ক্যাটাগরি (${mainName} › ${cleanName}) ডাটাবেজে সংরক্ষিত হয়েছে`,
  });
  return {
    type: 'sub',
    mainCategoryId,
    mainCategoryName: mainName,
    subId: id,
    subName: cleanName,
    dbId: insertedCat?.id,
  };
}

export interface EditSubCategoryResult {
  mainCategoryId: string;
  subId: string;
  movedParent: boolean;
  movedProductsCount: number;
}

function extractSubSlugSuffix(mainCategoryId: string, subId: string): string {
  if (subId.startsWith(`${mainCategoryId}---`)) {
    return subId.slice(mainCategoryId.length + 3);
  }
  if (subId.startsWith(`${mainCategoryId}--`)) {
    return subId.slice(mainCategoryId.length + 2);
  }
  const doubleIdx = subId.indexOf('--');
  return doubleIdx > 0 ? subId.slice(doubleIdx + 2) : subId;
}

function buildMovedProductSlug(
  currentSlug: string | null | undefined,
  productName: string | null | undefined,
  oldMainId: string,
  oldSubId: string,
  newMainId: string,
  newSubId: string
): string {
  let stem = String(currentSlug || '').trim();
  const catIdx = stem.indexOf('__cat__');
  if (catIdx > 0) {
    stem = stem.slice(0, catIdx);
  }
  const prefixes = [
    `${oldMainId}--${oldSubId}--`,
    `${oldSubId}--`,
    `${oldMainId}--`,
  ].filter(Boolean);
  for (const prefix of prefixes) {
    if (stem.startsWith(prefix)) {
      stem = stem.slice(prefix.length);
      break;
    }
  }
  stem = stem.replace(/^-+|-+$/g, '');
  if (!stem || stem === oldMainId || stem === oldSubId) {
    stem = `${toSafeAsciiSlugPart(productName || 'prd', 'prd').slice(0, 50)}-${Math.floor(1000 + Math.random() * 9000)}`;
  }
  return `${stem.slice(0, 70)}__cat__${newMainId}--${newSubId}`;
}

export async function editSubCategory(
  mainCategoryId: string,
  subId: string,
  payload: {
    name?: string;
    sortOrder?: number;
    image?: string;
    targetMainCategoryId?: string;
  }
): Promise<EditSubCategoryResult> {
  const targetMainId = (payload.targetMainCategoryId || mainCategoryId).trim();
  const isMovingParent = Boolean(targetMainId && targetMainId !== mainCategoryId);

  const mainCat = categoriesCache.find(m => m.id === mainCategoryId);
  const targetMainCat = isMovingParent
    ? categoriesCache.find(m => m.id === targetMainId)
    : mainCat;
  const currentSub = mainCat?.subcategories.find(s => s.id === subId || s.slug === subId);
  const oldSortOrder = currentSub?.sortOrder;
  const newSortOrder = payload.sortOrder;

  const otherSubToSwap = (!isMovingParent && newSortOrder !== undefined && oldSortOrder !== undefined && mainCat)
    ? mainCat.subcategories.find(s => s.id !== subId && s.slug !== subId && s.sortOrder === newSortOrder)
    : null;

  if (!isSupabaseConfigured()) {
    throw new Error('ডাটাবেজ সংযুক্ত নেই। অনুগ্রহ করে পরে আবার চেষ্টা করুন।');
  }

  // 1. Handle swap in Supabase only when staying inside the same main category
  if (!isMovingParent && otherSubToSwap && oldSortOrder !== undefined) {
    const { data: swapExisting } = await supabase
      .from('categories')
      .select('id')
      .eq('slug', otherSubToSwap.id)
      .maybeSingle();

    if (swapExisting) {
      const { error: swapErr } = await supabase
        .from('categories')
        .update({ sort_order: oldSortOrder })
        .eq('slug', otherSubToSwap.id);
      if (swapErr) throw new Error(swapErr.message);
    } else {
      const { error: swapInsErr } = await supabase.from('categories').upsert({
        name: otherSubToSwap.name,
        slug: otherSubToSwap.id,
        description: JSON.stringify({
          main_id: mainCategoryId,
          main_name: mainCat?.nameBn || 'Category',
          sub_id: otherSubToSwap.id,
          sub_name: otherSubToSwap.name,
          image: unwrapMediaProxyUrl(otherSubToSwap.image || '')
        }),
        is_active: true,
        sort_order: oldSortOrder,
      }, { onConflict: 'slug' });
      if (swapInsErr) throw new Error(swapInsErr.message);
    }

    const { error: subSwapErr } = await supabase.from('subcategories').upsert({
      sub_id: otherSubToSwap.id,
      main_id: mainCategoryId,
      name: otherSubToSwap.name,
      sub_name: otherSubToSwap.name,
      main_name: mainCat?.nameBn || 'Category',
      is_main: false,
      slug: otherSubToSwap.id,
      image: unwrapMediaProxyUrl(otherSubToSwap.image || ''),
      is_active: true,
      sort_order: oldSortOrder,
    }, { onConflict: 'sub_id' });
    if (subSwapErr && !isMissingSubcategoriesTableError(subSwapErr)) {
      throw new Error(`সাব-ক্যাটাগরি ক্রম পরিবর্তন ব্যর্থ হয়েছে: ${subSwapErr.message}`);
    }
  }

    // 2. Fetch existing category row for targeted subcategory
    const { data: existingRow, error: fetchErr } = await supabase
      .from('categories')
      .select('id, name, slug, description, sort_order')
      .eq('slug', subId)
      .maybeSingle();

    if (fetchErr) throw new Error(fetchErr.message);

    const resolvedName = payload.name?.trim() || currentSub?.name || existingRow?.name || subId;
    const resolvedImage = unwrapMediaProxyUrl(
      payload.image !== undefined ? payload.image.trim() : (currentSub?.image || '')
    );
    const defaultMovedSort = (targetMainCat?.subcategories?.length || 0) + 1;
    const resolvedSort = isMovingParent
      ? (payload.sortOrder ?? defaultMovedSort)
      : (payload.sortOrder ?? currentSub?.sortOrder ?? existingRow?.sort_order ?? 1);
    const oldMainName = mainCat?.nameBn || mainCategoryId;
    const targetMainName = targetMainCat?.nameBn || targetMainId;

    if (
      resolvedName.toLowerCase() === targetMainName.trim().toLowerCase() ||
      resolvedName.toLowerCase() === targetMainId.toLowerCase()
    ) {
      throw new Error('সাব-ক্যাটাগরির নাম মেইন ক্যাটাগরির নামের সাথে হুবহু এক হতে পারবে না। অনুগ্রহ করে আলাদা নাম দিন।');
    }

    // Determine final subId (generate new parent-prefixed slug when moving to another main category)
    let finalSubId = subId;
    if (isMovingParent) {
      const cleanSuffix = extractSubSlugSuffix(mainCategoryId, subId).replace(/^[-]+/, '').trim();
      const baseCandidate = `${targetMainId}--${cleanSuffix || `${toSafeAsciiSlugPart(resolvedName, 'sub')}-${Date.now()}`}`;
      const { data: conflictRow } = await supabase
        .from('categories')
        .select('id, slug')
        .eq('slug', baseCandidate)
        .maybeSingle();
      if (conflictRow && conflictRow.id !== existingRow?.id) {
        finalSubId = `${targetMainId}--${toSafeAsciiSlugPart(resolvedName, 'sub')}-${Date.now().toString().slice(-6)}`;
      } else {
        finalSubId = baseCandidate;
      }
    }

    let desc: any = {};
    try {
      desc = existingRow?.description ? JSON.parse(existingRow.description) : {};
    } catch {
      desc = {};
    }
    desc.main_id = targetMainId;
    desc.main_name = targetMainName;
    desc.sub_id = finalSubId;
    desc.sub_name = resolvedName;
    if (resolvedImage) {
      desc.image = resolvedImage;
    } else {
      delete desc.image;
    }

    let resolvedCategoryUuid: string | null = existingRow?.id || null;
    const previousMatchingUuids = isMovingParent
      ? Array.from(new Set([
          ...(resolvedCategoryUuid ? [resolvedCategoryUuid] : []),
          ...findMatchingCategoryUuids(undefined, subId),
        ]))
      : [];

    if (existingRow) {
      const updateData: any = {
        name: resolvedName,
        slug: finalSubId,
        description: JSON.stringify(desc),
        is_active: true,
        sort_order: resolvedSort,
      };
      const { error } = await supabase.from('categories').update(updateData).eq('id', existingRow.id);
      if (error) {
        void recordSyncLog({
          entity_type: 'subcategories',
          action: 'update',
          status: 'failed',
          target_name: resolvedName,
          details: error.message || 'সাব-ক্যাটাগরি আপডেট করা যায়নি',
        });
        throw new Error(error.message || 'সাব-ক্যাটাগরি আপডেট করা যায়নি');
      }
    } else {
      const { data: upsertedCat, error: upsertErr } = await supabase.from('categories').upsert({
        name: resolvedName,
        slug: finalSubId,
        description: JSON.stringify(desc),
        is_active: true,
        sort_order: resolvedSort,
      }, { onConflict: 'slug' })
        .select('id')
        .single();
      if (upsertErr) {
        void recordSyncLog({
          entity_type: 'subcategories',
          action: 'update',
          status: 'failed',
          target_name: resolvedName,
          details: upsertErr.message || 'সাব-ক্যাটাগরি আপডেট করা যায়নি',
        });
        throw new Error(upsertErr.message || 'সাব-ক্যাটাগরি আপডেট করা যায়নি');
      }
      resolvedCategoryUuid = upsertedCat?.id || resolvedCategoryUuid;
    }

    // Handle old ID cleanup or default tombstone when moving parent
    if (isMovingParent && finalSubId !== subId) {
      if (DEFAULT_SUB_BY_ID.has(subId)) {
        const defSub = DEFAULT_SUB_BY_ID.get(subId)!;
        await supabase.from('categories').upsert({
          name: defSub.name,
          slug: subId,
          is_active: false,
          sort_order: 999,
        }, { onConflict: 'slug' });

        const { error: oldTombErr } = await supabase.from('subcategories').upsert({
          sub_id: subId,
          main_id: mainCategoryId,
          name: defSub.name,
          is_main: false,
          slug: subId,
          is_active: false,
        }, { onConflict: 'sub_id' });
        if (oldTombErr && !isMissingSubcategoriesTableError(oldTombErr)) {
          console.warn('Moved default subcategory tombstone warning:', oldTombErr.message);
        }
      } else {
        const { error: oldDelErr } = await supabase.rpc('delete_category_with_tombstone', {
          p_entity_type: 'subcategory',
          p_identifier: subId,
          p_reason: 'admin_subcategory_move_old_id',
        });
        if (oldDelErr) {
          console.warn('Old subcategory tombstone cleanup warning:', oldDelErr.message);
        }
      }
    }

    const { error: subErr } = await supabase.from('subcategories').upsert({
      sub_id: finalSubId,
      main_id: targetMainId,
      name: resolvedName,
      sub_name: resolvedName,
      main_name: targetMainName,
      name_bn: resolvedName,
      is_main: false,
      slug: finalSubId,
      image: resolvedImage,
      is_active: true,
      sort_order: resolvedSort,
    }, { onConflict: 'sub_id' });
    if (subErr && !isMissingSubcategoriesTableError(subErr)) {
      const errMsg = `সাব-ক্যাটাগরি আপডেট ব্যর্থ হয়েছে: ${subErr.message}`;
      void recordSyncLog({
        entity_type: 'subcategories',
        action: 'update',
        status: 'failed',
        target_name: resolvedName,
        details: errMsg,
      });
      throw new Error(errMsg);
    }

    // 3. When moving parent category, re-link all matching products (category_id + slug)
    let movedProductsCount = 0;
    if (isMovingParent) {
      const orParts: string[] = [];
      if (previousMatchingUuids.length > 0) {
        orParts.push(`category_id.in.(${previousMatchingUuids.join(',')})`);
      }
      const safeOldSub = subId.replace(/[,%()]/g, '');
      if (safeOldSub) {
        orParts.push(`slug.ilike.%${safeOldSub}%`);
      }

      const matchedProducts: Array<{ id: string; name: string | null; slug: string | null }> = [];
      const seenProductIds = new Set<string>();

      if (orParts.length > 0) {
        const pageLimit = 500;
        let lastId: string | null = null;
        while (true) {
          let prodQuery = supabase
            .from('products')
            .select('id, name, slug')
            .or(orParts.join(','))
            .order('id', { ascending: true })
            .limit(pageLimit);
          if (lastId !== null) {
            prodQuery = prodQuery.gt('id', lastId);
          }
          const { data: prodRows, error: prodFetchErr } = await prodQuery;

          if (prodFetchErr) {
            console.warn('Warning fetching products for moved subcategory:', prodFetchErr.message);
            break;
          }
          if (!Array.isArray(prodRows) || prodRows.length === 0) break;

          for (const row of prodRows) {
            if (row?.id && !seenProductIds.has(row.id)) {
              seenProductIds.add(row.id);
              matchedProducts.push(row);
            }
          }
          if (prodRows.length < pageLimit) break;
          const tailId = String(prodRows[prodRows.length - 1]?.id || '');
          if (!tailId || tailId === lastId) break;
          lastId = tailId;
        }
      }

      if (matchedProducts.length > 0) {
        const movedProductIds: string[] = [];
        setRealtimeSyncPaused(true);
        try {
          const nowIso = new Date().toISOString();
          const chunkSize = 15;
          for (let i = 0; i < matchedProducts.length; i += chunkSize) {
            const chunk = matchedProducts.slice(i, i + chunkSize);
            await Promise.all(
              chunk.map(async (prod) => {
                let nextSlug = buildMovedProductSlug(
                  prod.slug,
                  prod.name,
                  mainCategoryId,
                  subId,
                  targetMainId,
                  finalSubId
                );
                const updatePayload: Record<string, any> = {
                  slug: nextSlug,
                  updated_at: nowIso,
                };
                if (resolvedCategoryUuid) {
                  updatePayload.category_id = resolvedCategoryUuid;
                }
                let { error: prodUpdateErr } = await supabase
                  .from('products')
                  .update(updatePayload)
                  .eq('id', prod.id);

                if (prodUpdateErr && prodUpdateErr.code === '23505') {
                  nextSlug = buildMovedProductSlug(
                    `${toSafeAsciiSlugPart(prod.name || 'prd', 'prd').slice(0, 40)}-${Math.random().toString(36).slice(2, 7)}`,
                    prod.name,
                    mainCategoryId,
                    subId,
                    targetMainId,
                    finalSubId
                  );
                  const retryRes = await supabase
                    .from('products')
                    .update({ ...updatePayload, slug: nextSlug })
                    .eq('id', prod.id);
                  prodUpdateErr = retryRes.error;
                }

                if (!prodUpdateErr) {
                  movedProductsCount += 1;
                  movedProductIds.push(prod.id);
                } else {
                  console.warn(`Product update warning during subcategory move (${prod.id}):`, prodUpdateErr.message);
                }
              })
            );
          }
        } finally {
          setRealtimeSyncPaused(false);
        }
        if (movedProductIds.length > 0) {
          void syncChangedProductIds('upsert', movedProductIds);
        }
      }
    }

    if (resolvedCategoryUuid) {
      registerCategoryUuidMapping({
        id: resolvedCategoryUuid,
        name: resolvedName,
        slug: finalSubId,
        mainId: targetMainId,
        mainName: targetMainName,
        subId: finalSubId,
        subName: resolvedName,
      });
    }

    await refreshCacheVersionAfterMutation('categories');
    if (isMovingParent) {
      await refreshCacheVersionAfterMutation('products');
    }
    await loadCategoriesFromSupabase(true, { preferLiveSupabase: true });

    void recordSyncLog({
      entity_type: 'subcategories',
      action: 'update',
      status: 'success',
      target_name: resolvedName,
      details: isMovingParent
        ? `সাব-ক্যাটাগরি (${oldMainName} → ${targetMainName} › ${resolvedName}) ও ${movedProductsCount}টি প্রোডাক্ট স্থানান্তরিত হয়েছে`
        : `সাব-ক্যাটাগরি (${targetMainName} › ${resolvedName}) আপডেট হয়েছে`,
    });

    return {
      mainCategoryId: targetMainId,
      subId: finalSubId,
      movedParent: isMovingParent,
      movedProductsCount,
    };
}

export async function deleteSubCategory(mainCategoryId: string, subId: string): Promise<void> {
  if (!isSupabaseConfigured()) {
    throw new Error('ডাটাবেজ সংযুক্ত নেই। অনুগ্রহ করে পরে আবার চেষ্টা করুন।');
  }

  if (DEFAULT_SUB_BY_ID.has(subId)) {
    const defSub = DEFAULT_SUB_BY_ID.get(subId)!;
    const { error } = await supabase.from('categories').upsert({
      name: defSub.name,
      slug: subId,
      is_active: false,
      sort_order: 999,
    }, { onConflict: 'slug' });
    if (error) throw new Error(error.message);

    const { error: subErr } = await supabase.from('subcategories').upsert({
      sub_id: subId,
      main_id: mainCategoryId || defSub.mainId,
      name: defSub.name,
      is_main: false,
      slug: subId,
      is_active: false,
    }, { onConflict: 'sub_id' });
    if (subErr && !isMissingSubcategoriesTableError(subErr)) {
      throw new Error(`সাব-ক্যাটাগরি নিষ্ক্রিয় করতে সমস্যা হয়েছে: ${subErr.message}`);
    }
  } else {
    const { data: rpcRes, error: rpcErr } = await supabase.rpc('delete_category_with_tombstone', {
      p_entity_type: 'subcategory',
      p_identifier: subId,
      p_reason: 'admin_delete_subcategory',
    });
    if (rpcErr || (rpcRes && (rpcRes as any).success === false)) {
      throw new Error(rpcErr?.message || (rpcRes as any)?.error || 'সাব-ক্যাটাগরি ডিলিট করা যায়নি');
    }
  }

  await refreshCacheVersionAfterMutation('categories');
  await loadCategoriesFromSupabase(true, { preferLiveSupabase: true });
  void recordSyncLog({
    entity_type: 'subcategories',
    action: 'delete',
    status: 'success',
    target_name: subId,
    details: `সাব-ক্যাটাগরি (${mainCategoryId} › ${subId}) ডিলিট/নিষ্ক্রিয় হয়েছে`,
  });
}

/**
 * Provides clean, high-resolution default image thumbnails resolved deterministically
 * from canonical category/subcategory identity (never letting apparel fallback leak into Gadgets/Electronics).
 */
export function getPresetSubcategoryImage(
  subId: string = '',
  subName: string = '',
  mainId: string = '',
  mainName: string = ''
): string {
  const query = `${subId} ${subName} ${mainId} ${mainName}`.toLowerCase();

  // Electronics / Gadgets / Mobile / Smart Devices FIRST (prevents generic apparel collision)
  if (
    query.includes('gadget') ||
    query.includes('গ্যাজেট') ||
    query.includes('electronic') ||
    query.includes('ইলেকট্রনিক') ||
    query.includes('device') ||
    query.includes('ডিভাইস') ||
    query.includes('watch') ||
    query.includes('ঘড়ি') ||
    query.includes('earphone') ||
    query.includes('headphone') ||
    query.includes('earbud') ||
    query.includes('হেডফোন') ||
    query.includes('charger') ||
    query.includes('চার্জার') ||
    query.includes('speaker') ||
    query.includes('স্পিকার') ||
    query.includes('power bank') ||
    query.includes('পাওয়ার ব্যাংক') ||
    query.includes('mobile') ||
    query.includes('মোবাইল') ||
    query.includes('smart') ||
    query.includes('স্মার্ট')
  ) {
    if (query.includes('watch') || query.includes('ঘড়ি')) {
      return 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=400&q=80';
    }
    return 'https://images.unsplash.com/photo-1519389950473-47ba0277781c?w=400&q=80';
  }

  // Footwear / Shoes
  if (
    query.includes('shoe') ||
    query.includes('জুতো') ||
    query.includes('জুতা') ||
    query.includes('sneaker') ||
    query.includes('স্নিকার্স') ||
    query.includes('sandal') ||
    query.includes('স্যান্ডেল')
  ) {
    return 'https://images.unsplash.com/photo-1542291026-7eec264c27ff?w=400&q=80';
  }

  // Bags / Accessories
  if (query.includes('bag') || query.includes('ব্যাগ') || query.includes('wallet') || query.includes('মানিব্যাগ')) {
    return 'https://images.unsplash.com/photo-1553062407-98eeb64c6a62?w=400&q=80';
  }

  // Beauty / Cosmetics
  if (query.includes('beauty') || query.includes('বিউটি') || query.includes('cosmetic') || query.includes('কসমেটিক')) {
    return 'https://images.unsplash.com/photo-1522337360788-8b13dee7a37e?w=400&q=80';
  }

  // Winter / Hoodies / Jackets
  if (query.includes('hoodie') || query.includes('হুডি')) {
    return 'https://images.unsplash.com/photo-1556905055-8f358a7a47b2?w=400&q=80';
  }
  if (query.includes('jacket') || query.includes('জ্যাকেট') || query.includes('sweater') || query.includes('সুয়েটার')) {
    return 'https://images.unsplash.com/photo-1544441893-675973e31985?w=400&q=80';
  }
  if (query.includes('winter') || query.includes('উইন্টার')) {
    return 'https://images.unsplash.com/photo-1516826957135-700dedea698c?w=400&q=80';
  }

  // Shirts / Polo / Tops
  if (
    query.includes('polo') ||
    query.includes('পলো') ||
    query.includes('t-shirt') ||
    query.includes('tshirt') ||
    query.includes('টিশার্ট') ||
    /\bshirt\b/.test(query) ||
    query.includes('শার্ট')
  ) {
    return 'https://images.unsplash.com/photo-1618354691373-d851c5c3a990?w=400&q=80';
  }
  if (query.includes('panjabi') || query.includes('পাঞ্জাবি') || query.includes('pajama') || query.includes('পায়জামা')) {
    return 'https://images.unsplash.com/photo-1583391733956-3750e0ff4e8b?w=400&q=80';
  }

  // Women's Wear / Saree / Kurti / Salwar / Three-piece
  if (
    query.includes('saree') ||
    query.includes('শাড়ি') ||
    query.includes('শাড়ী') ||
    query.includes('kurti') ||
    query.includes('কুর্তি') ||
    query.includes('three piece') ||
    query.includes('thri-pis') ||
    query.includes('থ্রি') ||
    query.includes('টু-পিস') ||
    query.includes('পিস')
  ) {
    return 'https://images.unsplash.com/photo-1610030469983-98e550d6193c?w=400&q=80';
  }
  if (query.includes('ladies') || query.includes('মহিলা') || query.includes('মেয়ে') || query.includes('মেয়ে') || query.includes('লেডিস')) {
    return 'https://images.unsplash.com/photo-1539109136881-3be0616acf4b?w=400&q=80';
  }

  // Kids / Baby
  if (query.includes('kid') || query.includes('baby') || query.includes('বাচ্চা') || query.includes('বেবি') || query.includes('কিশোর')) {
    return 'https://images.unsplash.com/photo-1519238263530-99bdd11df2ea?w=400&q=80';
  }

  // Neutral e-commerce parcel fallback (never misleads Electronics/Other categories with apparel photos)
  return 'https://images.unsplash.com/photo-1586528116311-ad8dd3c8310d?w=400&q=80';
}
