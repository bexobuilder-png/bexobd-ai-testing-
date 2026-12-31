import { MainCategorySection } from '../data/categoryCatalog';
import { supabase, isSupabaseConfigured } from './supabase';
import {
  getBatchedVideoSettingsMap,
  upsertVideoSettingInBatchCache,
} from './videoSettingsBatchService';

export interface CategoryGroup {
  id: string;
  name: string;
  nameBn: string;
  description?: string;
  imageUrl?: string;
  categoryIds: string[];
  sortOrder: number;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface CategoryGroupStats {
  categoriesCount: number;
  subcategoriesCount: number;
  productsCount: number;
  previewImages: string[];
}

export const CATEGORY_GROUPS_SETTING_ID = 'category_groups_config';
const LOCAL_CACHE_KEY = 'bexo_category_groups_cache_v1';

let memoryGroupsCache: CategoryGroup[] | null = null;
let directFallbackBlockedUntil = 0;
const DIRECT_FALLBACK_COOLDOWN_MS = 5 * 60 * 1000;

function isSafeImageUrl(raw?: string): boolean {
  const val = String(raw || '').trim();
  if (!val) return false;
  if (val.startsWith('/')) return true;
  try {
    const parsed = new URL(val);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function normalizeCategoryGroup(raw: any, index: number): CategoryGroup | null {
  if (!raw || typeof raw !== 'object') return null;
  const nameBn = String(raw.nameBn || raw.name_bn || raw.name || '').trim();
  const name = String(raw.name || raw.nameBn || raw.name_bn || '').trim();
  if (!nameBn && !name) return null;

  const idRaw = String(raw.id || '').trim();
  const safeId =
    idRaw ||
    `grp-${name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || index + 1}-${index + 1}`;

  const rawCategoryIds = Array.isArray(raw.categoryIds)
    ? raw.categoryIds
    : Array.isArray(raw.category_ids)
    ? raw.category_ids
    : [];

  const uniqueCatIds: string[] = [];
  const seen = new Set<string>();
  for (const cid of rawCategoryIds) {
    const clean = String(cid || '').trim();
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      uniqueCatIds.push(clean);
    }
  }

  const cleanImage = String(raw.imageUrl || raw.image_url || '').trim();

  return {
    id: safeId.slice(0, 80),
    name: (name || nameBn).slice(0, 80),
    nameBn: (nameBn || name).slice(0, 80),
    description: String(raw.description || '').trim().slice(0, 200),
    imageUrl: isSafeImageUrl(cleanImage) ? cleanImage : '',
    categoryIds: uniqueCatIds,
    sortOrder: Number.isFinite(Number(raw.sortOrder ?? raw.sort_order))
      ? Math.floor(Number(raw.sortOrder ?? raw.sort_order))
      : index + 1,
    isActive: raw.isActive !== false && raw.is_active !== false,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : undefined,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : undefined,
  };
}

function parseGroupsJson(rawJson?: string | null): CategoryGroup[] {
  if (!rawJson || !String(rawJson).trim()) return [];
  try {
    const parsed = JSON.parse(rawJson);
    const list = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.groups)
      ? parsed.groups
      : [];
    return list
      .map((item: any, idx: number) => normalizeCategoryGroup(item, idx))
      .filter((g: CategoryGroup | null): g is CategoryGroup => g !== null)
      .sort((a, b) => a.sortOrder - b.sortOrder);
  } catch {
    return [];
  }
}

function persistLocalCache(groups: CategoryGroup[]): void {
  memoryGroupsCache = groups;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify(groups));
    } catch {
      // ignore storage quota errors
    }
  }
}

function emitGroupsUpdated(groups: CategoryGroup[]): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('bexo_category_groups_updated', { detail: { groups } }));
  }
}

export function getCachedCategoryGroups(): CategoryGroup[] {
  if (memoryGroupsCache) {
    return memoryGroupsCache;
  }
  if (typeof window !== 'undefined') {
    try {
      const stored = window.localStorage.getItem(LOCAL_CACHE_KEY);
      if (stored) {
        const parsed = parseGroupsJson(stored);
        memoryGroupsCache = parsed;
        return parsed;
      }
    } catch {
      // ignore parse errors
    }
  }
  return [];
}

export async function loadCategoryGroups(forceRefresh = false): Promise<CategoryGroup[]> {
  if (!forceRefresh && memoryGroupsCache !== null) {
    return memoryGroupsCache;
  }

  const localFallback = getCachedCategoryGroups();

  if (!isSupabaseConfigured()) {
    return localFallback;
  }

  try {
    const batchMap = await getBatchedVideoSettingsMap(forceRefresh);
    const row = batchMap[CATEGORY_GROUPS_SETTING_ID];
    if (row && typeof row.premium_group_url === 'string') {
      const parsed = parseGroupsJson(row.premium_group_url);
      persistLocalCache(parsed);
      return parsed;
    }

    if (!forceRefresh && Date.now() < directFallbackBlockedUntil) {
      return localFallback;
    }

    // If batch cache didn't contain the row yet (e.g. older cached video_settings map),
    // fetch this single row directly once so newly created groups appear reliably.
    const { data, error } = await supabase
      .from('video_settings')
      .select('id, youtube_url, premium_group_url, premium_price, updated_at')
      .eq('id', CATEGORY_GROUPS_SETTING_ID)
      .maybeSingle();

    if (error) {
      directFallbackBlockedUntil = Date.now() + DIRECT_FALLBACK_COOLDOWN_MS;
      return localFallback;
    }

    const parsed = parseGroupsJson(data?.premium_group_url);
    persistLocalCache(parsed);
    if (data?.id) {
      await upsertVideoSettingInBatchCache({
        id: data.id,
        youtube_url: data.youtube_url || '',
        premium_group_url: data.premium_group_url || '',
        premium_price: Number(data.premium_price) || 0,
        updated_at: data.updated_at || new Date().toISOString(),
      }).catch(() => {});
    }
    return parsed;
  } catch {
    return localFallback;
  }
}

export async function saveCategoryGroups(groupsInput: CategoryGroup[]): Promise<CategoryGroup[]> {
  const nowIso = new Date().toISOString();
  const normalized = groupsInput
    .map((g, idx) => normalizeCategoryGroup({ ...g, sortOrder: idx + 1, updatedAt: nowIso }, idx))
    .filter((g: CategoryGroup | null): g is CategoryGroup => g !== null)
    .map((g, idx) => ({
      ...g,
      sortOrder: idx + 1,
      createdAt: g.createdAt || nowIso,
      updatedAt: nowIso,
    }));

  const payloadJson = JSON.stringify({ groups: normalized, updatedAt: nowIso });
  let savedRemotely = false;
  let lastErrorMessage = '';

  // Primary path: authenticated server API (works for both main admin and sub-admin)
  if (typeof window !== 'undefined') {
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData?.session?.access_token;
      if (token) {
        const resp = await fetch('/api/admin/category-groups', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ groups: normalized }),
        });
        if (resp.ok) {
          savedRemotely = true;
        } else {
          const errBody = await resp.json().catch(() => ({} as any));
          lastErrorMessage = errBody?.error || `HTTP ${resp.status}`;
        }
      }
    } catch (err: any) {
      lastErrorMessage = err?.message || 'Network error';
    }
  }

  // Fallback path: direct Supabase upsert (e.g. if main admin is calling in static/direct mode)
  if (!savedRemotely && isSupabaseConfigured()) {
    const { error } = await supabase.from('video_settings').upsert({
      id: CATEGORY_GROUPS_SETTING_ID,
      youtube_url: '',
      premium_group_url: payloadJson,
      premium_price: 0,
      updated_at: nowIso,
    });
    if (error) {
      throw new Error(lastErrorMessage || error.message || 'গ্রুপ ক্যাটাগরি সংরক্ষণ করা যায়নি।');
    }
  }

  persistLocalCache(normalized);

  await upsertVideoSettingInBatchCache({
    id: CATEGORY_GROUPS_SETTING_ID,
    youtube_url: '',
    premium_group_url: payloadJson,
    premium_price: 0,
    updated_at: nowIso,
  }).catch(() => {});

  emitGroupsUpdated(normalized);
  return normalized;
}

export function getActiveCategoryGroups(groups: CategoryGroup[]): CategoryGroup[] {
  return [...groups]
    .filter((g) => g.isActive)
    .sort((a, b) => a.sortOrder - b.sortOrder);
}

export function resolveCategoriesInGroup(
  group: CategoryGroup,
  allCategories: MainCategorySection[]
): MainCategorySection[] {
  if (!group || !Array.isArray(group.categoryIds) || group.categoryIds.length === 0) {
    return [];
  }

  const matched: MainCategorySection[] = [];
  const addedIds = new Set<string>();

  for (const assignedKey of group.categoryIds) {
    const keyLower = assignedKey.trim().toLowerCase();
    const cat = allCategories.find(
      (c) =>
        c.id === assignedKey ||
        c.id.toLowerCase() === keyLower ||
        (c.name || '').trim().toLowerCase() === keyLower ||
        (c.nameBn || '').trim().toLowerCase() === keyLower
    );
    if (cat && !addedIds.has(cat.id)) {
      addedIds.add(cat.id);
      matched.push(cat);
    }
  }

  return matched;
}

export function getGroupStats(
  group: CategoryGroup,
  allCategories: MainCategorySection[]
): CategoryGroupStats {
  const matchedCategories = resolveCategoriesInGroup(group, allCategories);
  let subcategoriesCount = 0;
  let productsCount = 0;
  const previewImages: string[] = [];
  const seenImages = new Set<string>();

  for (const cat of matchedCategories) {
    const subs = Array.isArray(cat.subcategories) ? cat.subcategories : [];
    subcategoriesCount += subs.length;
    productsCount += Number(cat.totalCount || 0) || subs.reduce((s, sub) => s + Number(sub.count || 0), 0);

    for (const sub of subs) {
      if (sub.image && !seenImages.has(sub.image) && previewImages.length < 4) {
        seenImages.add(sub.image);
        previewImages.push(sub.image);
      }
    }
  }

  return {
    categoriesCount: matchedCategories.length,
    subcategoriesCount,
    productsCount,
    previewImages,
  };
}

export function buildGroupSlugId(name: string): string {
  const ascii = String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);
  const rand = Math.random().toString(36).slice(2, 6);
  return `grp-${ascii || 'group'}-${rand}`;
}
