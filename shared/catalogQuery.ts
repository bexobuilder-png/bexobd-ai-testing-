/**
 * Canonical catalog query, filter, search-ranking, stock-rule, category-dedupe,
 * badge-formatting, and order-status-bucket helpers shared across React frontend (`src/`)
 * and Cloudflare Worker (`worker/`).
 *
 * Pure TypeScript only — zero DOM, Node, React, or Supabase runtime imports.
 */

export type ProductScopeMode = 'all' | 'main' | 'sub' | 'uncategorized';

export interface ProductScope {
  mode: ProductScopeMode;
  mainCategoryId: string | null;
  subcategoryId: string | null;
}

export type ProductStatusFilter = 'all' | 'active' | 'inactive';
export type ProductStockFilter = 'all' | 'in_stock' | 'out_of_stock' | 'missing_image';
export type AdminStudioSortParam =
  | 'placement'
  | 'oldest'
  | 'newest'
  | 'code_serial'
  | 'name'
  | 'price_asc'
  | 'price_desc';
export type AdminStudioViewMode = 'table' | 'grid';

export const VALID_STATUS_FILTERS: readonly ProductStatusFilter[] = ['all', 'active', 'inactive'];
export const VALID_STOCK_FILTERS: readonly ProductStockFilter[] = [
  'all',
  'in_stock',
  'out_of_stock',
  'missing_image',
];
export const VALID_SORT_PARAMS: readonly AdminStudioSortParam[] = [
  'placement',
  'oldest',
  'newest',
  'code_serial',
  'name',
  'price_asc',
  'price_desc',
];

export interface HierarchySubLike {
  id: string;
  slug?: string | null;
  name?: string | null;
  categoryId?: string | null;
  sortOrder?: number | null;
  count?: number | null;
}

export interface HierarchyMainLike {
  id: string;
  name?: string | null;
  nameBn?: string | null;
  subcategories?: HierarchySubLike[];
}

export interface UuidCategoryEntryLike {
  id: string;
  mainId: string;
  subId: string;
  slug?: string;
  mainName?: string;
  subName?: string;
}

export interface ProductFilterCandidate {
  id?: string | null;
  category_id?: string | null;
  categoryId?: string | null;
  main_category_id?: string | null;
  main_category_name?: string | null;
  category_name?: string | null;
  subcategory_id?: string | null;
  subcategoryId?: string | null;
  subcategory_name?: string | null;
  slug?: string | null;
  name?: string | null;
  code?: string | null;
  description?: string | null;
  is_active?: boolean | null;
  stock_status?: string | null;
  stock_quantity?: number | string | null;
  stock_count?: number | string | null;
  image_url?: string | null;
  sort_order?: number | string | null;
  created_at?: string | null;
  colors?: string[] | null;
  sizes?: string[] | null;
  unit?: string | null;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'] as const;

export function toAsciiDigits(raw: unknown): string {
  const s = String(raw ?? '');
  if (!s) return '';
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    const code = ch.charCodeAt(0);
    if (code >= 0x09e6 && code <= 0x09ef) {
      out += String(code - 0x09e6);
    } else {
      out += ch;
    }
  }
  return out;
}

export function formatBengaliDigits(num: number | string | null | undefined): string {
  if (num === null || num === undefined || (typeof num === 'number' && Number.isNaN(num))) {
    return '০';
  }
  const str = String(num).trim();
  if (!str || str === 'NaN' || str === 'undefined' || str === 'null') return '০';
  let out = '';
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    const code = ch.charCodeAt(0);
    if (code >= 48 && code <= 57) {
      out += BN_DIGITS[code - 48];
    } else {
      out += ch;
    }
  }
  return out;
}

export function parseEpochMs(raw: unknown): number {
  if (raw === null || raw === undefined || raw === '') return 0;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  const s = String(raw).trim();
  if (!s) return 0;
  // Normalize common SQL timestamps like "2026-04-01 12:34:56+00" or "2026-04-01T12:34:56.123456+00:00"
  const normalized = s.includes(' ') && !s.includes('T') ? s.replace(' ', 'T') : s;
  const parsed = Date.parse(normalized);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function escapePostgrestTerm(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/[,()*]/g, '')
    .replace(/%/g, '\\%')
    .replace(/_/g, '\\_');
}

export function sanitizeSlugToken(raw: string | null | undefined): string {
  return String(raw || '')
    .trim()
    .replace(/[,%()]/g, '');
}

/**
 * Segment-boundary slug match so short slugs like `men` never match `women`
 * and `shirt` never matches `t-shirt`.
 */
export function slugMatchesSegment(
  rawSlug: string | null | undefined,
  rawNeedle: string | null | undefined
): boolean {
  const slug = String(rawSlug || '').trim().toLowerCase();
  const needle = String(rawNeedle || '').trim().toLowerCase();
  if (!slug || !needle) return false;
  if (slug === needle) return true;
  if (slug.startsWith(`${needle}--`)) return true;
  if (slug.endsWith(`--${needle}`)) return true;
  if (slug.includes(`--${needle}--`)) return true;
  if (slug.includes(`__cat__${needle}--`)) return true;
  if (slug.endsWith(`__cat__${needle}`)) return true;
  return false;
}

export function buildAnchoredSlugOrClauses(rawNeedle: string): string[] {
  const clean = String(rawNeedle || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]/g, '');
  if (!clean) return [];
  const escaped = escapePostgrestTerm(clean);
  return [
    `slug.eq.${clean}`,
    `slug.ilike.${escaped}--%`,
    `slug.ilike.%--${escaped}--%`,
    `slug.ilike.%--${escaped}`,
    `slug.ilike.%__cat__${escaped}--%`,
    `slug.ilike.%__cat__${escaped}`,
  ];
}

// ============================================================================
// A5. Canonical Stock Rules
// ============================================================================

export function isProductOutOfStock(
  product:
    | {
        stock_status?: string | null;
        stock_quantity?: number | string | null;
        stock_count?: number | string | null;
      }
    | null
    | undefined
): boolean {
  if (!product) return true;
  const status = String(product.stock_status || '').trim().toLowerCase();
  if (status === 'out_of_stock') return true;
  const rawQty =
    product.stock_quantity !== undefined && product.stock_quantity !== null && product.stock_quantity !== ''
      ? product.stock_quantity
      : product.stock_count !== undefined && product.stock_count !== null && product.stock_count !== ''
        ? product.stock_count
        : null;
  if (rawQty !== null) {
    const numQty = Number(rawQty);
    if (Number.isFinite(numQty) && numQty <= 0) {
      return true;
    }
  }
  return false;
}

export function getCanonicalStockQuantity(
  product:
    | {
        stock_status?: string | null;
        stock_quantity?: number | string | null;
        stock_count?: number | string | null;
      }
    | null
    | undefined
): number {
  if (!product) return 0;
  const status = String(product.stock_status || '').trim().toLowerCase();
  if (status === 'out_of_stock') return 0;
  const rawQty =
    product.stock_quantity !== undefined && product.stock_quantity !== null && product.stock_quantity !== ''
      ? product.stock_quantity
      : product.stock_count !== undefined && product.stock_count !== null && product.stock_count !== ''
        ? product.stock_count
        : null;
  if (rawQty === null) return 100;
  const numQty = Number(rawQty);
  return Number.isFinite(numQty) ? Math.max(0, Math.floor(numQty)) : 0;
}

export function reconcileStockFields(input: {
  stock_status?: string | null;
  stock_quantity?: number | string | null;
  stock_count?: number | string | null;
}): { stock_status: 'in_stock' | 'low_stock' | 'out_of_stock'; stock_quantity: number } {
  const rawStatus = String(input.stock_status || '').trim().toLowerCase();
  const hasExplicitQty =
    (input.stock_quantity !== undefined && input.stock_quantity !== null && input.stock_quantity !== '') ||
    (input.stock_count !== undefined && input.stock_count !== null && input.stock_count !== '');
  const parsedQty = hasExplicitQty
    ? Number(input.stock_quantity ?? input.stock_count)
    : rawStatus === 'out_of_stock'
      ? 0
      : 100;
  const safeQty = Number.isFinite(parsedQty) ? Math.max(0, Math.floor(parsedQty)) : 0;

  if (rawStatus === 'out_of_stock' || safeQty <= 0) {
    return {
      stock_status: 'out_of_stock',
      stock_quantity: 0,
    };
  }

  return {
    stock_status: rawStatus === 'low_stock' ? 'low_stock' : 'in_stock',
    stock_quantity: safeQty,
  };
}

// ============================================================================
// A3. Category / Subcategory Normalization & Deduplication
// ============================================================================

export function normalizeCategoryDisplayName(raw: unknown): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export interface DeduplicatedSubcategoriesResult<TSub extends { id?: string; slug?: string; name?: string; sortOrder?: number | null; sort_order?: number | null }> {
  items: TSub[];
  canonicalIdByAliasId: Record<string, string>;
  aliasIdsByCanonicalId: Record<string, string[]>;
}

/**
 * Collapses duplicate sibling subcategories that share the exact same parent + normalized name
 * (e.g., "Electronics devices" appearing 5 times where 4 are empty).
 * Prefers whichever record has active products (countsById > 0), then lowest sortOrder,
 * then canonical non-duplicate ID. Preserves alias mappings so all legacy UUIDs still resolve.
 */
export function dedupeSubcategoriesForParent<
  TSub extends {
    id?: string;
    sub_id?: string;
    slug?: string;
    name?: string;
    categoryId?: string;
    main_id?: string;
    sortOrder?: number | null;
    sort_order?: number | null;
    count?: number | null;
  },
>(
  subcategories: TSub[],
  countsById?: Record<string, number> | null
): DeduplicatedSubcategoriesResult<TSub> {
  const groups = new Map<string, TSub[]>();
  const canonicalIdByAliasId: Record<string, string> = {};
  const aliasIdsByCanonicalId: Record<string, string[]> = {};

  for (const sub of subcategories) {
    if (!sub) continue;
    const rawId = String(sub.id || sub.sub_id || sub.slug || '').trim();
    const normName = normalizeCategoryDisplayName(sub.name);
    const key = normName ? `name:${normName}` : `id:${rawId.toLowerCase()}`;
    const list = groups.get(key);
    if (list) {
      list.push(sub);
    } else {
      groups.set(key, [sub]);
    }
  }

  const getSubCount = (s: TSub): number => {
    const id = String(s.id || s.sub_id || '').trim();
    const slug = String(s.slug || '').trim();
    const fromMap = Math.max(
      Number(id && countsById ? countsById[id] || 0 : 0),
      Number(slug && countsById ? countsById[slug] || 0 : 0)
    );
    const direct = Number(s.count || 0);
    return Math.max(fromMap, Number.isFinite(direct) ? direct : 0);
  };

  const getSortOrder = (s: TSub): number => {
    const raw = s.sortOrder ?? s.sort_order ?? 9999;
    const num = Number(raw);
    return Number.isFinite(num) ? num : 9999;
  };

  const result: TSub[] = [];

  for (const group of groups.values()) {
    if (group.length === 1) {
      const only = group[0];
      const onlyId = String(only.id || only.sub_id || only.slug || '').trim();
      if (onlyId) {
        canonicalIdByAliasId[onlyId] = onlyId;
        aliasIdsByCanonicalId[onlyId] = [onlyId];
      }
      result.push(only);
      continue;
    }

    const sorted = [...group].sort((a, b) => {
      const countDiff = getSubCount(b) - getSubCount(a);
      if (countDiff !== 0) return countDiff;
      const sortDiff = getSortOrder(a) - getSortOrder(b);
      if (sortDiff !== 0) return sortDiff;
      const idA = String(a.id || a.sub_id || a.slug || '');
      const idB = String(b.id || b.sub_id || b.slug || '');
      // Prefer shorter canonical IDs over timestamped duplicate IDs
      if (idA.length !== idB.length) return idA.length - idB.length;
      return idA.localeCompare(idB);
    });

    const canonical = { ...sorted[0] };
    const canonicalId = String(canonical.id || canonical.sub_id || canonical.slug || '').trim();
    const totalCount = group.reduce((sum, item) => sum + getSubCount(item), 0);
    if ('count' in canonical || totalCount > 0) {
      canonical.count = totalCount;
    }
    const allAliases: string[] = [];
    for (const item of sorted) {
      const itemId = String(item.id || item.sub_id || '').trim();
      const itemSlug = String(item.slug || '').trim();
      if (itemId) {
        if (!allAliases.includes(itemId)) allAliases.push(itemId);
        if (canonicalId) canonicalIdByAliasId[itemId] = canonicalId;
      }
      if (itemSlug) {
        if (!allAliases.includes(itemSlug)) allAliases.push(itemSlug);
        if (canonicalId) canonicalIdByAliasId[itemSlug] = canonicalId;
      }
    }
    if (canonicalId) {
      aliasIdsByCanonicalId[canonicalId] = allAliases;
    }
    result.push(canonical);
  }

  return { items: result, canonicalIdByAliasId, aliasIdsByCanonicalId };
}

// ============================================================================
// A1. Canonical Scope & Filter Builder
// ============================================================================

export function normalizeProductScope(
  rawMainCategoryId?: string | null,
  rawSubcategoryId?: string | null
): ProductScope {
  const mainTrim = (rawMainCategoryId || '').trim();
  const subTrim = (rawSubcategoryId || '').trim();

  if (mainTrim === 'uncategorized') {
    return { mode: 'uncategorized', mainCategoryId: 'uncategorized', subcategoryId: null };
  }
  if (subTrim && subTrim !== 'all') {
    return {
      mode: 'sub',
      mainCategoryId: mainTrim && mainTrim !== 'all' ? mainTrim : null,
      subcategoryId: subTrim,
    };
  }
  if (mainTrim && mainTrim !== 'all') {
    return { mode: 'main', mainCategoryId: mainTrim, subcategoryId: null };
  }
  return { mode: 'all', mainCategoryId: null, subcategoryId: null };
}

export interface SubcategoryMembershipResult<
  TMain extends HierarchyMainLike = HierarchyMainLike,
  TSub extends HierarchySubLike = HierarchySubLike,
> {
  valid: boolean;
  reason?: 'main_not_found' | 'subcategory_not_found' | 'subcategory_mismatch';
  mainCategory: TMain | null;
  subcategory: TSub | null;
}

export function validateSubcategoryMembership<
  TMain extends HierarchyMainLike,
  TSub extends HierarchySubLike = NonNullable<TMain['subcategories']>[number],
>(
  hierarchy: TMain[],
  mainCategoryId: string | null | undefined,
  subcategoryId: string | null | undefined
): SubcategoryMembershipResult<TMain, TSub> {
  const cleanMain = (mainCategoryId || '').trim();
  const cleanSub = (subcategoryId || '').trim();

  if (!cleanSub) {
    const main =
      cleanMain && cleanMain !== 'all' && cleanMain !== 'uncategorized'
        ? hierarchy.find((c) => c.id === cleanMain) || null
        : null;
    if (cleanMain && cleanMain !== 'all' && cleanMain !== 'uncategorized' && hierarchy.length > 0 && !main) {
      return { valid: false, reason: 'main_not_found', mainCategory: null, subcategory: null };
    }
    return { valid: true, mainCategory: main, subcategory: null };
  }

  if (cleanMain && cleanMain !== 'all' && cleanMain !== 'uncategorized') {
    const main = hierarchy.find((c) => c.id === cleanMain) || null;
    if (!main) {
      return { valid: false, reason: 'main_not_found', mainCategory: null, subcategory: null };
    }
    const sub = (main.subcategories || []).find(
      (s) => s.id === cleanSub || (s.slug && s.slug === cleanSub)
    ) as TSub | undefined;
    if (!sub) {
      const existsElsewhere = hierarchy.some(
        (c) =>
          c.id !== cleanMain &&
          (c.subcategories || []).some((s) => s.id === cleanSub || (s.slug && s.slug === cleanSub))
      );
      return {
        valid: false,
        reason: existsElsewhere ? 'subcategory_mismatch' : 'subcategory_not_found',
        mainCategory: main,
        subcategory: null,
      };
    }
    return { valid: true, mainCategory: main, subcategory: sub };
  }

  for (const main of hierarchy) {
    const sub = (main.subcategories || []).find(
      (s) => s.id === cleanSub || (s.slug && s.slug === cleanSub)
    ) as TSub | undefined;
    if (sub) {
      return { valid: true, mainCategory: main, subcategory: sub };
    }
  }
  return { valid: false, reason: 'subcategory_not_found', mainCategory: null, subcategory: null };
}

export function resolveStrictScopeUuids(
  uuidMap: Record<string, UuidCategoryEntryLike>,
  scope: ProductScope,
  subcategorySlug?: string | null,
  extraSubAliases?: string[]
): string[] {
  const ids = new Set<string>();
  const cleanSub = (scope.subcategoryId || '').trim();
  const cleanSubSlug = (subcategorySlug || '').trim();
  const cleanMain = (scope.mainCategoryId || '').trim();

  if (scope.mode === 'all' || scope.mode === 'uncategorized') {
    return [];
  }

  const subTargets = Array.from(new Set([cleanSub, cleanSubSlug, ...(extraSubAliases || [])].filter(Boolean)));

  Object.values(uuidMap || {}).forEach((entry) => {
    if (!entry?.id || !UUID_REGEX.test(entry.id)) return;
    if (scope.mode === 'sub') {
      if (cleanMain && entry.mainId && entry.mainId !== cleanMain) {
        return;
      }
      const matched = subTargets.some(
        (target) =>
          entry.subId === target ||
          entry.slug === target ||
          entry.id === target ||
          (entry.slug && entry.slug.endsWith(`--${target}`))
      );
      if (matched) {
        ids.add(entry.id);
      }
    } else if (scope.mode === 'main' && cleanMain) {
      if (entry.mainId === cleanMain || entry.slug === cleanMain || entry.id === cleanMain) {
        ids.add(entry.id);
      }
    }
  });

  return Array.from(ids);
}

export interface CanonicalProductFilterInput {
  scope?: ProductScope;
  mainCategoryId?: string | null;
  subcategoryId?: string | null;
  subcategorySlug?: string | null;
  subcategoryAliases?: string[];
  search?: string | null;
  statusFilter?: ProductStatusFilter;
  stockFilter?: ProductStockFilter;
  uuidMap?: Record<string, UuidCategoryEntryLike>;
  hierarchy?: HierarchyMainLike[];
  hierarchyLoaded?: boolean;
}

export interface CanonicalProductFilter {
  scope: ProductScope;
  unresolvedSubcategory: boolean;
  unresolvedReason?: string;
  uncategorizedOnly: boolean;
  categoryUuids: string[];
  categoryUuidSet: Set<string>;
  slugNeedles: string[];
  exactSubTargets: string[];
  exactMainTarget: string | null;
  supabaseOrFilters: string[];
  search: string;
  searchMatchingSubUuids: string[];
  statusFilter: ProductStatusFilter;
  stockFilter: ProductStockFilter;
  matchesRow: (row: ProductFilterCandidate) => boolean;
}

export function buildCanonicalProductFilter(
  input: CanonicalProductFilterInput
): CanonicalProductFilter {
  const scope =
    input.scope || normalizeProductScope(input.mainCategoryId, input.subcategoryId);
  const statusFilter: ProductStatusFilter = VALID_STATUS_FILTERS.includes(
    input.statusFilter || 'all'
  )
    ? (input.statusFilter as ProductStatusFilter)
    : 'all';
  const stockFilter: ProductStockFilter = VALID_STOCK_FILTERS.includes(
    input.stockFilter || 'all'
  )
    ? (input.stockFilter as ProductStockFilter)
    : 'all';
  const search = String(input.search || '').trim();
  const uuidMap = input.uuidMap || {};
  const hierarchy = input.hierarchy || [];

  const searchLower = search.toLowerCase();
  const searchMatchingSubUuids: string[] = [];
  if (searchLower) {
    for (const [uuid, entry] of Object.entries(uuidMap)) {
      if (entry?.subName && entry.subName.toLowerCase().includes(searchLower)) {
        searchMatchingSubUuids.push(uuid);
      }
    }
  }

  let unresolvedSubcategory = false;
  let unresolvedReason: string | undefined;
  let categoryUuids: string[] = [];
  const slugNeedlesSet = new Set<string>();
  const exactSubTargetsSet = new Set<string>();
  let exactMainTarget: string | null = null;

  const hierarchyAvailable = Boolean(input.hierarchyLoaded) || hierarchy.length > 0;

  if (scope.mode === 'sub') {
    const subId = sanitizeSlugToken(scope.subcategoryId);
    const subSlug = sanitizeSlugToken(input.subcategorySlug);
    if (subId) exactSubTargetsSet.add(subId);
    if (subSlug) exactSubTargetsSet.add(subSlug);
    (input.subcategoryAliases || []).forEach((alias) => {
      const cleanAlias = sanitizeSlugToken(alias);
      if (cleanAlias) {
        exactSubTargetsSet.add(cleanAlias);
        slugNeedlesSet.add(cleanAlias);
      }
    });

    let resolvedSubSlug = subSlug;
    if (hierarchyAvailable) {
      const check = validateSubcategoryMembership(hierarchy, scope.mainCategoryId, scope.subcategoryId);
      if (!check.valid) {
        const directUuids = resolveStrictScopeUuids(uuidMap, scope, subSlug, input.subcategoryAliases);
        if (directUuids.length === 0) {
          unresolvedSubcategory = true;
          unresolvedReason =
            check.reason === 'subcategory_mismatch'
              ? 'নির্বাচিত সাব-ক্যাটাগরিটি এই মূল ক্যাটাগরির অন্তর্গত নয়।'
              : 'নির্বাচিত সাব-ক্যাটাগরিটি খুঁজে পাওয়া যায়নি।';
        }
      } else if (check.subcategory) {
        exactSubTargetsSet.add(check.subcategory.id);
        if (check.subcategory.slug) {
          resolvedSubSlug = sanitizeSlugToken(check.subcategory.slug);
          exactSubTargetsSet.add(check.subcategory.slug);
        }
      }
    }

    if (!unresolvedSubcategory) {
      categoryUuids = resolveStrictScopeUuids(uuidMap, scope, resolvedSubSlug, input.subcategoryAliases);
      if (resolvedSubSlug) slugNeedlesSet.add(resolvedSubSlug);
      if (subId) slugNeedlesSet.add(subId);
      if (input.hierarchyLoaded && categoryUuids.length === 0 && exactSubTargetsSet.size === 0) {
        unresolvedSubcategory = true;
        unresolvedReason = 'নির্বাচিত সাব-ক্যাটাগরিটি খুঁজে পাওয়া যায়নি।';
      }
    }
  } else if (scope.mode === 'main' && scope.mainCategoryId) {
    exactMainTarget = scope.mainCategoryId;
    categoryUuids = resolveStrictScopeUuids(uuidMap, scope);
    const mainNeedle = sanitizeSlugToken(scope.mainCategoryId);
    if (mainNeedle) slugNeedlesSet.add(mainNeedle);
  }

  const slugNeedles = Array.from(slugNeedlesSet);
  const exactSubTargets = Array.from(exactSubTargetsSet);
  const exactSubTargetsLower = new Set(exactSubTargets.map((s) => s.toLowerCase()));
  const categoryUuidSet = new Set(categoryUuids);
  const uncategorizedOnly = scope.mode === 'uncategorized';

  const supabaseOrFilters: string[] = [];
  if (!unresolvedSubcategory && !uncategorizedOnly && scope.mode !== 'all') {
    if (categoryUuids.length > 0) {
      supabaseOrFilters.push(`category_id.in.(${categoryUuids.join(',')})`);
    }
    for (const needle of slugNeedles) {
      supabaseOrFilters.push(...buildAnchoredSlugOrClauses(needle));
    }
  }

  const knownMainIds = new Set(hierarchy.map((c) => c.id));
  const knownSubIds = new Set<string>();
  hierarchy.forEach((c) => {
    (c.subcategories || []).forEach((s) => {
      if (s.id) knownSubIds.add(s.id);
      if (s.slug) knownSubIds.add(s.slug);
    });
  });

  const matchesRow = (row: ProductFilterCandidate): boolean => {
    if (!row) return false;
    if (unresolvedSubcategory) return false;

    if (statusFilter === 'active' && row.is_active === false) return false;
    if (statusFilter === 'inactive' && row.is_active !== false) return false;

    if (stockFilter === 'in_stock') {
      if (isProductOutOfStock(row)) return false;
    } else if (stockFilter === 'out_of_stock') {
      if (!isProductOutOfStock(row)) return false;
    } else if (stockFilter === 'missing_image') {
      if (String(row.image_url || '').trim().length > 0) return false;
    }

    if (uncategorizedOnly) {
      const rowCatUuid = row.category_id ? String(row.category_id) : '';
      const rowMain = String(row.main_category_id || row.categoryId || '').trim();
      const rowSub = String(row.subcategory_id || row.subcategoryId || '').trim();
      const hasKnownUuid = Boolean(rowCatUuid && uuidMap[rowCatUuid]);
      const hasKnownMain = Boolean(rowMain && rowMain !== 'uncategorized' && knownMainIds.has(rowMain));
      const hasKnownSub = Boolean(rowSub && rowSub !== 'uncategorized' && knownSubIds.has(rowSub));
      if (hasKnownUuid || hasKnownMain || hasKnownSub) return false;
    } else if (scope.mode === 'sub') {
      const rowCatUuid = row.category_id ? String(row.category_id) : '';
      const rowSub = String(row.subcategory_id || row.subcategoryId || '').trim().toLowerCase();
      const uuidMatch = Boolean(rowCatUuid && categoryUuidSet.has(rowCatUuid));
      const exactSubMatch = Boolean(rowSub && exactSubTargetsLower.has(rowSub));
      const slugMatch = slugNeedles.some((needle) => slugMatchesSegment(row.slug, needle));
      if (!uuidMatch && !exactSubMatch && !slugMatch) return false;
    } else if (scope.mode === 'main' && exactMainTarget) {
      const rowCatUuid = row.category_id ? String(row.category_id) : '';
      const rowMain = String(row.main_category_id || row.categoryId || '').trim().toLowerCase();
      const uuidMatch = Boolean(rowCatUuid && categoryUuidSet.has(rowCatUuid));
      const exactMainMatch = rowMain === exactMainTarget.toLowerCase();
      const slugMatch = slugNeedles.some((needle) => slugMatchesSegment(row.slug, needle));
      if (!uuidMatch && !exactMainMatch && !slugMatch) return false;
    }

    if (searchLower) {
      const rank = computeProductSearchRank(row, search, {
        extraMatchingSubUuids: searchMatchingSubUuids,
      });
      if (!rank.matched) {
        return false;
      }
    }

    return true;
  };

  return {
    scope,
    unresolvedSubcategory,
    unresolvedReason,
    uncategorizedOnly,
    categoryUuids,
    categoryUuidSet,
    slugNeedles,
    exactSubTargets,
    exactMainTarget,
    supabaseOrFilters,
    search,
    searchMatchingSubUuids,
    statusFilter,
    stockFilter,
    matchesRow,
  };
}

// ============================================================================
// A4. Canonical Tiered Search Ranking (Exact Code > Prefix > Contains > Name > Keywords)
// ============================================================================

export interface ProductSearchRankResult {
  matched: boolean;
  /** Higher score = better match. */
  score: number;
  /** 0 = exact code, 1 = code prefix, 2 = code contains, 3 = exact name, 4 = name prefix, 5 = name contains, 6 = keyword/category/slug */
  tier: number;
}

export function computeProductSearchRank(
  product: ProductFilterCandidate,
  rawQuery: string,
  options: { extraMatchingSubUuids?: string[] } = {}
): ProductSearchRankResult {
  const trimmed = String(rawQuery || '').trim();
  if (!trimmed) return { matched: true, score: 0, tier: 0 };

  const queryLower = trimmed.toLowerCase();
  const queryAsciiLower = toAsciiDigits(queryLower);
  const cleanCodeNeedle = queryAsciiLower.replace(/^#/, '').replace(/\s+/g, '').toUpperCase();
  const cleanProdCode = toAsciiDigits(product.code || '')
    .trim()
    .replace(/^#/, '')
    .replace(/\s+/g, '')
    .toUpperCase();

  // 1. Code match tiers (highest priority)
  if (cleanCodeNeedle && cleanProdCode) {
    if (cleanProdCode === cleanCodeNeedle) {
      return { matched: true, score: 1000, tier: 0 };
    }
    if (cleanProdCode.startsWith(cleanCodeNeedle)) {
      return { matched: true, score: 850, tier: 1 };
    }
    if (cleanProdCode.includes(cleanCodeNeedle)) {
      return { matched: true, score: 700, tier: 2 };
    }
  }

  const nameLower = String(product.name || '').trim().toLowerCase();
  const nameAsciiLower = toAsciiDigits(nameLower);
  const slugLower = String(product.slug || '').trim().toLowerCase();
  const subNameLower = String(product.subcategory_name || '').trim().toLowerCase();
  const mainNameLower = String(
    product.main_category_name || product.category_name || ''
  ).trim().toLowerCase();
  const descLower = String(product.description || '').trim().toLowerCase();
  const attrText = [
    ...(Array.isArray(product.colors) ? product.colors : []),
    ...(Array.isArray(product.sizes) ? product.sizes : []),
    product.unit,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  // 2. Full-query Name match tiers
  if (nameLower === queryLower || nameAsciiLower === queryAsciiLower) {
    return { matched: true, score: 550, tier: 3 };
  }
  if (nameLower.startsWith(queryLower) || nameAsciiLower.startsWith(queryAsciiLower)) {
    return { matched: true, score: 450, tier: 4 };
  }
  if (nameLower.includes(queryLower) || nameAsciiLower.includes(queryAsciiLower)) {
    return { matched: true, score: 350, tier: 5 };
  }

  // 3. Multi-token match across intended fields (code, name, slug, category, description, attributes)
  const tokens = queryAsciiLower.split(/\s+/).filter(Boolean).slice(0, 6);
  const rowCatUuid = product.category_id ? String(product.category_id) : '';
  const subUuidHit = Boolean(rowCatUuid && options.extraMatchingSubUuids?.includes(rowCatUuid));

  if (tokens.length > 0) {
    const allInName = tokens.every((tok) => nameAsciiLower.includes(tok));
    if (allInName) {
      return { matched: true, score: 300, tier: 5 };
    }

    const combinedKeywords = `${cleanProdCode.toLowerCase()} ${nameAsciiLower} ${subNameLower} ${mainNameLower} ${slugLower} ${attrText} ${descLower}`;
    const allInFields = tokens.every((tok) => {
      const tokNoHash = tok.replace(/^#/, '');
      return (
        combinedKeywords.includes(tok) ||
        (tokNoHash && cleanProdCode.toLowerCase().includes(tokNoHash))
      );
    });
    if (allInFields) {
      const inCategory =
        tokens.every((tok) => `${subNameLower} ${mainNameLower}`.includes(tok)) || subUuidHit;
      return { matched: true, score: inCategory ? 220 : 150, tier: 6 };
    }
  }

  if (subUuidHit) {
    return { matched: true, score: 140, tier: 6 };
  }

  return { matched: false, score: 0, tier: 99 };
}

export function compareProductSearchTieBreaker(
  a: ProductFilterCandidate,
  b: ProductFilterCandidate
): number {
  const sortDiff = (Number(b.sort_order) || 0) - (Number(a.sort_order) || 0);
  if (sortDiff !== 0) return sortDiff;
  const epochDiff = parseEpochMs(b.created_at) - parseEpochMs(a.created_at);
  if (epochDiff !== 0) return epochDiff;
  return String(a.id || '').localeCompare(String(b.id || ''));
}

export function rankProductsForSearchQuery<T extends ProductFilterCandidate>(
  products: T[],
  rawQuery: string,
  options: { extraMatchingSubUuids?: string[] } = {}
): T[] {
  const trimmed = String(rawQuery || '').trim();
  if (!trimmed) return products;

  const scored: Array<{ item: T; score: number; tier: number }> = [];
  for (const item of products) {
    const rank = computeProductSearchRank(item, trimmed, options);
    if (rank.matched) {
      scored.push({ item, score: rank.score, tier: rank.tier });
    }
  }

  scored.sort((a, b) => {
    if (a.tier !== b.tier) return a.tier - b.tier;
    if (b.score !== a.score) return b.score - a.score;
    return compareProductSearchTieBreaker(a.item, b.item);
  });

  return scored.map((entry) => entry.item);
}

// ============================================================================
// A8. Canonical Admin Order Status Bucket Classification
// ============================================================================

export type AdminOrderStatusBucket =
  | 'pending'
  | 'processing'
  | 'shipped'
  | 'delivered'
  | 'cancelled'
  | 'returned';

/**
 * Matches Supabase `get_admin_order_tab_counts()` SQL precedence 1:1 so card counts
 * and filtered order lists ALWAYS agree identically:
 * returned > cancelled > delivered > shipped > processing > pending
 */
export function classifyAdminOrderBucket(
  orderOrStatus:
    | string
    | null
    | undefined
    | { order_status?: string | null; delivery_status?: string | null },
  fallbackDeliveryStatus?: string | null
): AdminOrderStatusBucket {
  const orderStatusStr =
    typeof orderOrStatus === 'object' && orderOrStatus !== null
      ? String(orderOrStatus.order_status ?? orderOrStatus.delivery_status ?? '')
      : String(orderOrStatus ?? fallbackDeliveryStatus ?? '');
  const deliveryStatusStr =
    typeof orderOrStatus === 'object' && orderOrStatus !== null
      ? String(orderOrStatus.delivery_status ?? '')
      : String(fallbackDeliveryStatus ?? '');

  const primary = orderStatusStr.trim().toLowerCase();
  const secondary = deliveryStatusStr.trim().toLowerCase();
  const combined = `${primary} ${secondary}`.trim();

  if (primary.includes('return') || combined.includes('return')) return 'returned';
  if (primary.includes('cancel') || combined.includes('cancel')) return 'cancelled';
  if (
    primary.includes('deliver') ||
    primary.includes('complete') ||
    secondary.includes('deliver') ||
    secondary.includes('complete')
  ) {
    return 'delivered';
  }
  if (primary.includes('ship') || primary.includes('transit')) return 'shipped';
  if (primary.includes('process') || primary.includes('confirm')) return 'processing';
  return 'pending';
}

// ============================================================================
// C3. Canonical Badge Formatters (Unambiguous Admin vs Public Badges)
// ============================================================================

export function formatCanonicalProductCodeBadge(rawCode: unknown): string {
  const cleaned = String(rawCode ?? '')
    .trim()
    .replace(/^#+/, '');
  return cleaned ? `#${cleaned}` : '';
}

export function formatAdminSortBadge(sortOrder: unknown): string {
  const num = Number(sortOrder ?? 0);
  const safeNum = Number.isFinite(num) ? Math.round(num) : 0;
  return `ক্রম ${formatBengaliDigits(safeNum)}`;
}

// ============================================================================
// Admin URL Search Params Helpers
// ============================================================================

export interface AdminProductsUrlState {
  category: string;
  subcategory?: string;
  search: string;
  status: ProductStatusFilter;
  stock: ProductStockFilter;
  sort: AdminStudioSortParam;
  page: number;
  view: AdminStudioViewMode;
  product?: string;
}

export function parseAdminProductsUrlParams(
  params: URLSearchParams,
  fallbackView: AdminStudioViewMode = 'table'
): AdminProductsUrlState {
  const rawCat = (params.get('category') || '').trim();
  const category = rawCat || 'all';

  const rawSub = (params.get('subcategory') || params.get('sub') || '').trim();
  const subcategory =
    category === 'all' || category === 'uncategorized' || !rawSub || rawSub === 'all'
      ? undefined
      : rawSub;

  const search = params.get('search') ?? params.get('q') ?? '';

  const rawStatus = (params.get('status') || 'all').trim() as ProductStatusFilter;
  const status: ProductStatusFilter = VALID_STATUS_FILTERS.includes(rawStatus) ? rawStatus : 'all';

  const rawStock = (params.get('stock') || 'all').trim() as ProductStockFilter;
  const stock: ProductStockFilter = VALID_STOCK_FILTERS.includes(rawStock) ? rawStock : 'all';

  const rawSort = (params.get('sort') || 'placement').trim() as AdminStudioSortParam;
  const sort: AdminStudioSortParam = VALID_SORT_PARAMS.includes(rawSort) ? rawSort : 'placement';

  const rawPage = Number(params.get('page') || 1);
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;

  const rawView = (params.get('view') || '').trim().toLowerCase();
  const view: AdminStudioViewMode =
    rawView === 'grid' ? 'grid' : rawView === 'table' ? 'table' : fallbackView;

  const rawProduct = (params.get('product') || '').trim();
  const product = rawProduct || undefined;

  return {
    category,
    subcategory,
    search,
    status,
    stock,
    sort,
    page,
    view,
    product,
  };
}

export function serializeAdminProductsUrlParams(
  state: Partial<AdminProductsUrlState>,
  base?: URLSearchParams
): URLSearchParams {
  const next = new URLSearchParams(base ? base.toString() : undefined);
  next.delete('sub');
  next.delete('q');

  if (state.category !== undefined) {
    const cleanCat = (state.category || '').trim();
    if (!cleanCat || cleanCat === 'all') {
      next.set('category', 'all');
      next.delete('subcategory');
    } else if (cleanCat === 'uncategorized') {
      next.set('category', 'uncategorized');
      next.delete('subcategory');
    } else {
      next.set('category', cleanCat);
    }
  }

  if (state.subcategory !== undefined) {
    const effectiveCat = state.category ?? (next.get('category') || 'all');
    if (
      state.subcategory &&
      effectiveCat !== 'all' &&
      effectiveCat !== 'uncategorized' &&
      state.subcategory !== 'all'
    ) {
      next.set('subcategory', state.subcategory);
    } else {
      next.delete('subcategory');
    }
  }

  if (state.search !== undefined) {
    const trimmed = state.search.trim();
    if (trimmed) next.set('search', trimmed);
    else next.delete('search');
  }

  if (state.status !== undefined) {
    if (state.status === 'all') next.delete('status');
    else next.set('status', state.status);
  }

  if (state.stock !== undefined) {
    if (state.stock === 'all') next.delete('stock');
    else next.set('stock', state.stock);
  }

  if (state.sort !== undefined) {
    if (state.sort === 'placement') next.delete('sort');
    else next.set('sort', state.sort);
  }

  if (state.page !== undefined) {
    const safePage = Number.isFinite(state.page) && state.page >= 1 ? Math.floor(state.page) : 1;
    if (safePage <= 1) next.delete('page');
    else next.set('page', String(safePage));
  }

  if (state.view !== undefined) {
    if (state.view === 'grid') next.set('view', 'grid');
    else next.delete('view');
  }

  if (state.product !== undefined) {
    if (state.product) next.set('product', state.product);
    else next.delete('product');
  }

  return next;
}
