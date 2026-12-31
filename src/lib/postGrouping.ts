/**
 * Pure, zero-dependency post grouping & multi-photo extraction helpers.
 * Shared verbatim by BOTH the Cloudflare Worker (`GET /api/catalog/posts`)
 * and the React frontend (`ProductsPage`, `ProductFeed`, `PostsSection`).
 *
 * Guarantees:
 * - Never alters or downgrades original image URLs.
 * - Never guess-merges unrelated products by similar name alone.
 * - Deduplicates images deterministically in display order.
 * - Populates `member_products` for per-image order actions on split-row posts.
 */

export interface PostMemberProduct {
  id: string;
  name: string;
  code?: string;
  image_url: string;
  reseller_price?: number;
  regular_price?: number;
}

export type GroupedPostRecord<T extends Record<string, any> = Record<string, any>> = T & {
  post_key: string;
  images: string[];
  gallery: string[];
  member_products: PostMemberProduct[];
  post_group_key?: string | null;
};

/**
 * Parses a product's `gallery` column safely across array, JSON-string,
 * Postgres array literal (`{"a","b"}`), and CSV/newline-string formats.
 * Never mutates or rewrites original image URLs — only trims whitespace.
 */
export function parsePostGalleryValue(rawGallery: unknown): string[] {
  if (!rawGallery) return [];

  const pushClean = (out: string[], val: unknown) => {
    if (typeof val !== 'string') return;
    const trimmed = val.trim();
    if (!trimmed) return;
    if (!out.includes(trimmed)) {
      out.push(trimmed);
    }
  };

  const result: string[] = [];

  if (Array.isArray(rawGallery)) {
    for (const item of rawGallery) {
      if (typeof item === 'string') {
        pushClean(result, item);
      } else if (item && typeof item === 'object' && 'url' in item) {
        pushClean(result, (item as { url?: unknown }).url);
      }
    }
    return result;
  }

  if (typeof rawGallery === 'string') {
    const trimmed = rawGallery.trim();
    if (!trimmed) return [];

    // 1. JSON array string: ["https://...", "https://..."]
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            pushClean(result, typeof item === 'string' ? item : (item as { url?: unknown })?.url);
          }
          return result;
        }
      } catch {
        // Fall through to delimiter parsing
      }
    }

    // 2. Postgres array literal: {"https://...","https://..."}
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      const inner = trimmed.slice(1, -1).trim();
      if (!inner) return [];
      const tokens = inner.match(/"(?:[^"\\]|\\.)*"|[^,]+/g) || [];
      for (const token of tokens) {
        const unquoted = token
          .trim()
          .replace(/^"|"$/g, '')
          .replace(/\\"/g, '"')
          .replace(/\\\\/g, '\\');
        pushClean(result, unquoted);
      }
      return result;
    }

    // 3. Single URL (may contain commas in signed params like Cloudinary/Imgix) vs CSV/newline list
    if (/[\r\n]/.test(trimmed)) {
      for (const line of trimmed.split(/[\r\n]+/)) {
        const cleanedLine = line.trim();
        if (/^https?:\/\//i.test(cleanedLine) && !/,\s*https?:\/\//i.test(cleanedLine)) {
          pushClean(result, cleanedLine);
        } else {
          for (const part of cleanedLine.split(/,(?=\s*(?:https?:\/\/|\/|data:|blob:))/i)) {
            pushClean(result, part);
          }
        }
      }
      return result;
    }

    if (/,\s*(?:https?:\/\/|\/|data:|blob:)/i.test(trimmed)) {
      for (const part of trimmed.split(/,(?=\s*(?:https?:\/\/|\/|data:|blob:))/i)) {
        pushClean(result, part);
      }
      return result;
    }

    if (
      /^https?:\/\//i.test(trimmed) ||
      trimmed.startsWith('/') ||
      trimmed.startsWith('data:') ||
      trimmed.startsWith('blob:')
    ) {
      pushClean(result, trimmed);
      return result;
    }

    for (const part of trimmed.split(',')) {
      pushClean(result, part);
    }
  }

  return result;
}

/**
 * Extracts deduplicated original full-resolution image URLs for a product
 * with `image_url` first followed by parsed `gallery`. Never alters URLs.
 */
export function extractPostImages(product: {
  image_url?: string | null;
  gallery?: unknown;
  images?: unknown;
}): string[] {
  const list: string[] = [];
  const add = (url: unknown) => {
    if (typeof url !== 'string') return;
    const trimmed = url.trim();
    if (!trimmed) return;
    if (!list.includes(trimmed)) {
      list.push(trimmed);
    }
  };

  add(product.image_url);
  for (const img of parsePostGalleryValue(product.gallery)) {
    add(img);
  }
  if (Array.isArray(product.images)) {
    for (const img of product.images) {
      add(img);
    }
  }
  return list;
}

/**
 * Returns a deterministic grouping key ONLY when strong explicit evidence exists:
 *  1) Explicit `post_group_key` or `post_batch_key` column/field.
 *  2) Identical multi-photo `gallery` (2+ URLs) + exact normalized name + exact category.
 *
 * Returns `null` otherwise so unrelated products with similar names stay separate.
 */
export function extractExplicitPostGroupKey(product: Record<string, any>): string | null {
  if (!product || typeof product !== 'object') return null;

  const explicitKeyRaw = product.post_group_key ?? product.post_batch_key;
  if (typeof explicitKeyRaw === 'string') {
    const cleaned = explicitKeyRaw.trim();
    if (cleaned.length > 0) {
      return `explicit:${cleaned}`;
    }
  }

  const parsedGallery = parsePostGalleryValue(product.gallery);
  if (parsedGallery.length > 1) {
    const normName = String(product.name || '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, ' ');
    const catId = String(product.category_id || product.categoryId || product.main_category_id || '')
      .trim()
      .toLowerCase();
    if (normName && catId) {
      const sortedGallery = [...parsedGallery].sort().join('|');
      return `shared_gallery:${normName}::${catId}::${sortedGallery}`;
    }
  }

  return null;
}

/**
 * Groups product rows deterministically so 1 product / logical group = 1 post.
 * Preserves first-seen order (caller should sort rows before calling this).
 */
export function groupProductsIntoPosts<T extends Record<string, any>>(
  products: T[]
): GroupedPostRecord<T>[] {
  if (!Array.isArray(products) || products.length === 0) return [];

  const groups: Array<{
    postKey: string;
    representative: T;
    images: string[];
    imageSet: Set<string>;
    description: string;
    members: PostMemberProduct[];
    memberIdSet: Set<string>;
  }> = [];
  const groupIndexByKey = new Map<string, number>();

  for (const prod of products) {
    if (!prod || !prod.id) continue;
    const prodId = String(prod.id);
    const explicitKey = extractExplicitPostGroupKey(prod);
    const postKey = explicitKey || `single:${prodId}`;
    const prodImages = extractPostImages(prod);
    const prodDesc = typeof prod.description === 'string' ? prod.description.trim() : '';

    const member: PostMemberProduct = {
      id: prodId,
      name: String(prod.name || ''),
      ...(prod.code ? { code: String(prod.code).trim() } : {}),
      image_url: typeof prod.image_url === 'string' ? prod.image_url.trim() : prodImages[0] || '',
      ...(Number(prod.reseller_price) > 0 ? { reseller_price: Number(prod.reseller_price) } : {}),
      ...(Number(prod.regular_price) > 0 ? { regular_price: Number(prod.regular_price) } : {}),
    };

    const existingIdx = groupIndexByKey.get(postKey);
    if (existingIdx === undefined) {
      const imageSet = new Set<string>(prodImages);
      groupIndexByKey.set(postKey, groups.length);
      groups.push({
        postKey,
        representative: prod,
        images: [...prodImages],
        imageSet,
        description: prodDesc,
        members: [member],
        memberIdSet: new Set([prodId]),
      });
    } else {
      const group = groups[existingIdx];
      for (const img of prodImages) {
        if (!group.imageSet.has(img)) {
          group.imageSet.add(img);
          group.images.push(img);
        }
      }
      if (prodDesc.length > group.description.length) {
        group.description = prodDesc;
      }
      if (!group.memberIdSet.has(prodId)) {
        group.memberIdSet.add(prodId);
        group.members.push(member);
      }
    }
  }

  return groups.map((g) => {
    const rep = g.representative;
    const primaryImage =
      (typeof rep.image_url === 'string' && rep.image_url.trim()) || g.images[0] || '';
    const orderedImages =
      primaryImage && !g.images.includes(primaryImage)
        ? [primaryImage, ...g.images]
        : g.images;

    return {
      ...rep,
      image_url: primaryImage,
      description: g.description || (typeof rep.description === 'string' ? rep.description : ''),
      gallery: orderedImages,
      images: orderedImages,
      member_products: g.members,
      post_key: g.postKey,
    };
  });
}

/**
 * Paginates grouped posts cleanly so a group is never split across pages or duplicated.
 */
export function paginateGroupedPosts<T extends Record<string, any>>(
  groupedPosts: GroupedPostRecord<T>[],
  options: { limit?: number; offset?: number; cursor?: string | null } = {}
): {
  posts: GroupedPostRecord<T>[];
  totalCount: number;
  limit: number;
  offset: number;
  page: number;
  nextCursor: string | null;
  hasMore: boolean;
} {
  const limit = Math.max(1, Math.min(60, Math.floor(Number(options.limit) || 20)));
  let startOffset = Math.max(0, Math.floor(Number(options.offset) || 0));

  if (typeof options.cursor === 'string' && options.cursor.trim()) {
    const match = options.cursor.trim().match(/^post-offset:(\d+)$/);
    if (match) {
      startOffset = Math.max(0, parseInt(match[1], 10) || 0);
    }
  }

  const totalCount = groupedPosts.length;
  const safeOffset = Math.min(startOffset, totalCount);
  const posts = groupedPosts.slice(safeOffset, safeOffset + limit);
  const nextOffset = safeOffset + posts.length;
  const hasMore = nextOffset < totalCount;
  const nextCursor = hasMore ? `post-offset:${nextOffset}` : null;
  const page = Math.floor(safeOffset / limit) + 1;

  return {
    posts,
    totalCount,
    limit,
    offset: safeOffset,
    page,
    nextCursor,
    hasMore,
  };
}
