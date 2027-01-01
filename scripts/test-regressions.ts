import assert from 'node:assert/strict';

import {
  applyRoundEnding,
  computeBulkPrice,
  validateBulkPricingOptions,
} from '../src/components/admin/products/adminProductService';
import {
  areProductsSameBatch,
  buildAnchoredSlugOrFilters,
  buildCanonicalProductSlug,
  buildSerialSplitProductPayloads,
  escapePostgrestFilterTerm,
  slugMatchesCategoryNeedle,
} from '../src/lib/productsService';
import { syncChangedProductIds } from '../src/lib/productEventSyncClient';
import { getProductPostImages, parseGalleryValue } from '../src/lib/postMedia';
import {
  buildCanonicalProductFilter,
  normalizeProductScope,
  parseAdminProductsUrlParams,
  serializeAdminProductsUrlParams,
  validateSubcategoryMembership,
} from '../src/lib/productScopeFilter';
import {
  groupProductsIntoPosts,
  paginateGroupedPosts,
} from '../src/lib/postGrouping';
import {
  getHdProductImageUrl,
  getPostImageUrl,
} from '../src/lib/imageOptimizer';
import {
  filterAndGroupCatalogPosts,
  filterAndPaginateSnapshotProducts,
  type CatalogPublicSnapshot,
} from '../worker/catalogAndMedia';

async function run() {
  // 1. Bulk pricing rounding, validation, and no roundEnding leakage
  assert.equal(applyRoundEnding(0, 0), 100);
  assert.equal(applyRoundEnding(1, 0), 100);
  assert.equal(applyRoundEnding(49, 0), 100);
  assert.equal(applyRoundEnding(50, 0), 100);
  assert.equal(applyRoundEnding(99, 0), 100);
  assert.equal(applyRoundEnding(150, 0), 200);
  assert.equal(applyRoundEnding(500, 0), 500);
  assert.equal(applyRoundEnding(420, 99), 499);
  assert.equal(applyRoundEnding(420, 90), 490);
  assert.equal(applyRoundEnding(420, 50), 450);

  assert.equal(validateBulkPricingOptions({ mode: 'set', value: 0 }), 'নির্দিষ্ট দাম অবশ্যই ০-এর বেশি এবং ১,০০,০০,০০০-এর মধ্যে হতে হবে।');
  assert.equal(validateBulkPricingOptions({ mode: 'set', value: -50 }), 'নির্দিষ্ট দাম অবশ্যই ০-এর বেশি এবং ১,০০,০০,০০০-এর মধ্যে হতে হবে।');
  assert.equal(validateBulkPricingOptions({ mode: 'set', value: Number.NaN }), 'নির্দিষ্ট দাম অবশ্যই ০-এর বেশি এবং ১,০০,০০,০০০-এর মধ্যে হতে হবে।');
  assert.equal(validateBulkPricingOptions({ mode: 'set', value: 250 }), null);

  assert.ok(validateBulkPricingOptions({ mode: 'percent', value: -100 }));
  assert.ok(validateBulkPricingOptions({ mode: 'percent', value: -150 }));
  assert.equal(validateBulkPricingOptions({ mode: 'percent', value: -50 }), null);
  assert.equal(validateBulkPricingOptions({ mode: 'percent', value: 150 }), null);

  // Leaked roundEnding must be ignored outside 'round' mode
  assert.equal(computeBulkPrice(450, { mode: 'set', value: 423, roundEnding: 99 }), 423);
  assert.equal(computeBulkPrice(400, { mode: 'percent', value: 10, roundEnding: 99 }), 440);
  assert.equal(computeBulkPrice(400, { mode: 'percent', value: -50, roundEnding: 0 }), 200);
  assert.equal(computeBulkPrice(400, { mode: 'percent', value: 150, roundEnding: 50 }), 1000);
  assert.equal(computeBulkPrice(423, { mode: 'round', value: 0, roundEnding: 99 }), 499);

  // 2. Canonical slug stability & segment-anchored category matching
  const slugA = buildCanonicalProductSlug({
    name: 'Cotton Punjabi',
    code: '150311',
    mainCategoryId: 'men',
    subcategoryId: 'punjabi',
  });
  const slugB = buildCanonicalProductSlug({
    name: 'Cotton Punjabi',
    code: '150311',
    mainCategoryId: 'men',
    subcategoryId: 'punjabi',
  });
  assert.equal(slugA, slugB);
  assert.equal(slugA, 'men--punjabi--cotton-punjabi-150311');
  assert.equal(
    buildCanonicalProductSlug({ explicitSlug: 'custom-legacy-slug', name: 'Ignored' }),
    'custom-legacy-slug'
  );

  // Short slug 'men' must NEVER match 'women'
  assert.equal(slugMatchesCategoryNeedle('men--punjabi--item-1', 'men'), true);
  assert.equal(slugMatchesCategoryNeedle('item-1__cat__men--punjabi', 'men'), true);
  assert.equal(slugMatchesCategoryNeedle('women--dress--item-2', 'men'), false);
  assert.equal(slugMatchesCategoryNeedle('item-2__cat__women--dress', 'men'), false);
  assert.equal(slugMatchesCategoryNeedle('women', 'men'), false);
  assert.equal(slugMatchesCategoryNeedle('men', 'men'), true);

  const anchored = buildAnchoredSlugOrFilters('men');
  assert.ok(anchored.some((f) => f === 'slug.eq.men'));
  assert.ok(anchored.every((f) => !f.includes('%men%')));
  assert.equal(escapePostgrestFilterTerm('a,b(c)%_d*'), 'abc\\%\\_d');

  // 3. Event-sync client must fail closed on 502 / blocked / empty failed_ids / refresh_failed
  const blockedOutcome = await syncChangedProductIds('upsert', ['p-1', 'p-2'], {
    accessToken: 'test-token',
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          success: false,
          sync_status: 'blocked',
          failed_ids: [],
          rows_read: 2,
          rows_written: 0,
          kv_writes: 0,
          error: 'D1 write limit reached',
        }),
        { status: 502, headers: { 'Content-Type': 'application/json' } }
      ),
  });
  assert.equal(blockedOutcome.ok, false);
  assert.deepEqual(blockedOutcome.failedIds, ['p-1', 'p-2']);

  const refreshFailOutcome = await syncChangedProductIds('upsert', ['p-3'], {
    accessToken: 'test-token',
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          success: false,
          sync_status: 'error',
          failed_ids: [],
          synced_ids: ['p-3'],
          rows_read: 5,
          rows_written: 2,
          kv_writes: 0,
          kv_propagation: 'refresh_failed',
          error: 'KV snapshot refresh failed',
        }),
        { status: 502, headers: { 'Content-Type': 'application/json' } }
      ),
  });
  assert.equal(refreshFailOutcome.ok, false);
  assert.equal(refreshFailOutcome.kvPropagation, 'refresh_failed');
  assert.deepEqual(refreshFailOutcome.failedIds, ['p-3']);

  const okPublishedOutcome = await syncChangedProductIds('upsert', ['p-4'], {
    accessToken: 'test-token',
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          success: true,
          sync_status: 'ok',
          failed_ids: [],
          synced_ids: ['p-4'],
          rows_read: 4,
          rows_written: 2,
          kv_writes: 2,
          kv_propagation: 'published',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      ),
  });
  assert.equal(okPublishedOutcome.ok, true);
  assert.equal(okPublishedOutcome.kvPropagation, 'published');
  assert.equal(okPublishedOutcome.kvWrites, 2);

  // 4. Multi-photo gallery parsing & original URL preservation
  const u1 = 'https://cdn.example.com/a.webp?w=1000,q=80';
  const u2 = 'https://cdn.example.com/b.jpg';
  const u3 = 'https://cdn.example.com/c.png';
  assert.deepEqual(parseGalleryValue([u1, '', u2, u1]), [u1, u2]);
  assert.deepEqual(parseGalleryValue(JSON.stringify([u1, u2, u3])), [u1, u2, u3]);
  assert.deepEqual(parseGalleryValue(`{"${u1}","${u2}"}`), [u1, u2]);
  assert.deepEqual(parseGalleryValue(`${u1}, ${u2}, ${u3}`), [u1, u2, u3]);
  assert.deepEqual(parseGalleryValue(`${u1}\n${u2}\n${u3}`), [u1, u2, u3]);
  assert.deepEqual(
    getProductPostImages({ image_url: u1, gallery: [u2, u1, u3, ''] }),
    [u1, u2, u3]
  );

  // 5. Bug #18: Canonical scope normalization, membership validation & exclusive subcategory filter
  const hierarchy = [
    {
      id: 'men',
      name: 'Men',
      nameBn: 'পুরুষ',
      subcategories: [
        { id: 'men-punjabi', slug: 'punjabi', name: 'Punjabi', categoryId: 'men' },
        { id: 'men-shirt', slug: 'shirt', name: 'Shirt', categoryId: 'men' },
      ],
    },
    {
      id: 'women',
      name: 'Women',
      nameBn: 'মহিলা',
      subcategories: [
        { id: 'women-dress', slug: 'dress', name: 'Dress', categoryId: 'women' },
      ],
    },
  ];
  const uuidMenPunjabi = '11111111-1111-4111-8111-111111111111';
  const uuidMenShirt = '22222222-2222-4222-8222-222222222222';
  const uuidWomenDress = '33333333-3333-4333-8333-333333333333';
  const uuidMap = {
    [uuidMenPunjabi]: { id: uuidMenPunjabi, mainId: 'men', subId: 'men-punjabi', slug: 'men--punjabi', subName: 'Punjabi' },
    [uuidMenShirt]: { id: uuidMenShirt, mainId: 'men', subId: 'men-shirt', slug: 'men--shirt', subName: 'Shirt' },
    [uuidWomenDress]: { id: uuidWomenDress, mainId: 'women', subId: 'women-dress', slug: 'women--dress', subName: 'Dress' },
  };

  assert.deepEqual(normalizeProductScope('all', 'men-punjabi'), {
    mode: 'sub',
    mainCategoryId: null,
    subcategoryId: 'men-punjabi',
  });
  assert.deepEqual(normalizeProductScope('uncategorized', 'men-punjabi'), {
    mode: 'uncategorized',
    mainCategoryId: 'uncategorized',
    subcategoryId: null,
  });
  assert.deepEqual(normalizeProductScope('men', null), {
    mode: 'main',
    mainCategoryId: 'men',
    subcategoryId: null,
  });

  // Membership checks
  assert.equal(validateSubcategoryMembership(hierarchy, 'men', 'men-punjabi').valid, true);
  const mismatch = validateSubcategoryMembership(hierarchy, 'men', 'women-dress');
  assert.equal(mismatch.valid, false);
  assert.equal(mismatch.reason, 'subcategory_mismatch');
  const missingSub = validateSubcategoryMembership(hierarchy, 'men', 'does-not-exist');
  assert.equal(missingSub.valid, false);
  assert.equal(missingSub.reason, 'subcategory_not_found');

  const sampleRows = [
    { id: 'p-punjabi-1', name: 'Silk Punjabi', code: 'M-101', category_id: uuidMenPunjabi, main_category_id: 'men', subcategory_id: 'men-punjabi', slug: 'men--punjabi--silk', is_active: true, stock_status: 'in_stock', stock_quantity: 5, image_url: 'https://cdn.example.com/1.jpg' },
    { id: 'p-punjabi-oos', name: 'Cotton Punjabi', code: 'M-102', category_id: uuidMenPunjabi, main_category_id: 'men', subcategory_id: 'men-punjabi', slug: 'men--punjabi--cotton', is_active: true, stock_status: 'out_of_stock', stock_quantity: 0, image_url: '' },
    { id: 'p-shirt-1', name: 'Formal Shirt', code: 'M-201', category_id: uuidMenShirt, main_category_id: 'men', subcategory_id: 'men-shirt', slug: 'men--shirt--formal', is_active: true, stock_status: 'in_stock', stock_quantity: 10, image_url: 'https://cdn.example.com/2.jpg' },
    { id: 'p-men-parent-only', name: 'Parent Only Item', code: 'M-301', category_id: null, main_category_id: 'men', subcategory_id: null, slug: 'men--general-item', is_active: true, stock_status: 'in_stock', stock_quantity: 3, image_url: 'https://cdn.example.com/3.jpg' },
    { id: 'p-women-1', name: 'Party Dress', code: 'W-101', category_id: uuidWomenDress, main_category_id: 'women', subcategory_id: 'women-dress', slug: 'women--dress--party', is_active: true, stock_status: 'in_stock', stock_quantity: 7, image_url: 'https://cdn.example.com/4.jpg' },
    { id: 'p-uncat-1', name: 'Mystery Box', code: 'U-101', category_id: null, main_category_id: null, subcategory_id: null, slug: 'mystery-box', is_active: true, stock_status: 'in_stock', stock_quantity: 2, image_url: '' },
  ];

  // Subcategory filter MUST exclude sibling subs, parent-only items, and other parents
  const subFilter = buildCanonicalProductFilter({
    mainCategoryId: 'men',
    subcategoryId: 'men-punjabi',
    uuidMap,
    hierarchy,
    hierarchyLoaded: true,
  });
  assert.equal(subFilter.unresolvedSubcategory, false);
  assert.ok(!subFilter.slugNeedles.includes('men'));
  assert.ok(!subFilter.categoryUuids.includes(uuidMenShirt));
  assert.deepEqual(
    sampleRows.filter((r) => subFilter.matchesRow(r)).map((r) => r.id),
    ['p-punjabi-1', 'p-punjabi-oos']
  );

  // Search inside subcategory narrows strictly within that subcategory
  const subSearchFilter = buildCanonicalProductFilter({
    mainCategoryId: 'men',
    subcategoryId: 'men-punjabi',
    search: 'shirt',
    uuidMap,
    hierarchy,
    hierarchyLoaded: true,
  });
  assert.deepEqual(sampleRows.filter((r) => subSearchFilter.matchesRow(r)), []);

  // Stock filter inside subcategory
  const subMissingImg = buildCanonicalProductFilter({
    mainCategoryId: 'men',
    subcategoryId: 'men-punjabi',
    stockFilter: 'missing_image',
    uuidMap,
    hierarchy,
    hierarchyLoaded: true,
  });
  assert.deepEqual(
    sampleRows.filter((r) => subMissingImg.matchesRow(r)).map((r) => r.id),
    ['p-punjabi-oos']
  );

  // Mismatched subcategory MUST return empty + unresolvedSubcategory=true (NEVER fall back to parent!)
  const mismatchFilter = buildCanonicalProductFilter({
    mainCategoryId: 'men',
    subcategoryId: 'women-dress',
    uuidMap,
    hierarchy,
    hierarchyLoaded: true,
  });
  assert.equal(mismatchFilter.unresolvedSubcategory, true);
  assert.deepEqual(sampleRows.filter((r) => mismatchFilter.matchesRow(r)), []);

  // Main category includes products across its subcategories
  const mainFilter = buildCanonicalProductFilter({
    mainCategoryId: 'men',
    uuidMap,
    hierarchy,
    hierarchyLoaded: true,
  });
  assert.deepEqual(
    sampleRows.filter((r) => mainFilter.matchesRow(r)).map((r) => r.id),
    ['p-punjabi-1', 'p-punjabi-oos', 'p-shirt-1', 'p-men-parent-only']
  );

  // Uncategorized excludes all categorized rows
  const uncatFilter = buildCanonicalProductFilter({
    mainCategoryId: 'uncategorized',
    uuidMap,
    hierarchy,
    hierarchyLoaded: true,
  });
  assert.deepEqual(
    sampleRows.filter((r) => uncatFilter.matchesRow(r)).map((r) => r.id),
    ['p-uncat-1']
  );

  // 6. Bug #19: URL state parsing / serialization round-trip & legacy alias compatibility
  const serialized = serializeAdminProductsUrlParams({
    category: 'men',
    subcategory: 'men-punjabi',
    search: 'silk',
    status: 'active',
    stock: 'in_stock',
    sort: 'newest',
    page: 3,
    view: 'grid',
  });
  const parsed = parseAdminProductsUrlParams(serialized);
  assert.equal(parsed.category, 'men');
  assert.equal(parsed.subcategory, 'men-punjabi');
  assert.equal(parsed.search, 'silk');
  assert.equal(parsed.status, 'active');
  assert.equal(parsed.stock, 'in_stock');
  assert.equal(parsed.sort, 'newest');
  assert.equal(parsed.page, 3);
  assert.equal(parsed.view, 'grid');

  // Legacy ?sub= and ?q= support
  const legacyParsed = parseAdminProductsUrlParams(new URLSearchParams('category=men&sub=men-shirt&q=formal&page=2'));
  assert.equal(legacyParsed.subcategory, 'men-shirt');
  assert.equal(legacyParsed.search, 'formal');
  assert.equal(legacyParsed.page, 2);

  // Selecting 'all' clears subcategory in URL params
  const clearedUrl = serializeAdminProductsUrlParams({ category: 'all' }, serialized);
  assert.equal(clearedUrl.get('category'), 'all');
  assert.equal(clearedUrl.get('subcategory'), null);
  assert.equal(clearedUrl.get('sub'), null);

  // 7. Worker snapshot strict subcategory & segment-boundary filtering
  const snapshot: CatalogPublicSnapshot = {
    version: 'v-test',
    hash: 'h-test',
    generated_at: '2026-12-30T00:00:00Z',
    snapshot_format: 'slim-v1',
    total_active_products: sampleRows.length,
    products: sampleRows,
    categories: [
      { id: 'men', slug: 'men', name: 'Men' },
      { id: 'women', slug: 'women', name: 'Women' },
    ],
    subcategories: [
      { id: uuidMenPunjabi, category_id: 'men', slug: 'punjabi', name: 'Punjabi' },
      { id: uuidMenShirt, category_id: 'men', slug: 'shirt', name: 'Shirt' },
      { id: uuidWomenDress, category_id: 'women', slug: 'dress', name: 'Dress' },
    ],
    category_counts: [],
    banners: [],
    public_settings: {},
    versions: {},
  };

  const snapSubRes = filterAndPaginateSnapshotProducts(
    snapshot,
    new URL('https://example.com/api/catalog/products?main_category_id=men&subcategory_id=' + uuidMenPunjabi)
  );
  assert.deepEqual(
    snapSubRes.items.map((i) => i.id),
    ['p-punjabi-1', 'p-punjabi-oos']
  );

  // Mismatched parent + subcategory MUST return 0 items (never fall back to parent!)
  const snapMismatchRes = filterAndPaginateSnapshotProducts(
    snapshot,
    new URL('https://example.com/api/catalog/products?main_category_id=men&subcategory_id=' + uuidWomenDress)
  );
  assert.equal(snapMismatchRes.totalCount, 0);
  assert.deepEqual(snapMismatchRes.items, []);

  // Segment-boundary slug matching: 'men' must never match 'women'
  const snapMenSlugRes = filterAndPaginateSnapshotProducts(
    snapshot,
    new URL('https://example.com/api/catalog/products?slug_needles=men')
  );
  assert.ok(!snapMenSlugRes.items.some((i) => i.id === 'p-women-1'));

  // Stock filter + uncategorized
  const snapUncatRes = filterAndPaginateSnapshotProducts(
    snapshot,
    new URL('https://example.com/api/catalog/products?main_category_id=uncategorized')
  );
  assert.deepEqual(
    snapUncatRes.items.map((i) => i.id),
    ['p-uncat-1']
  );
  const snapOosRes = filterAndPaginateSnapshotProducts(
    snapshot,
    new URL('https://example.com/api/catalog/products?main_category_id=men&subcategory_id=' + uuidMenPunjabi + '&stock=out_of_stock')
  );
  assert.deepEqual(
    snapOosRes.items.map((i) => i.id),
    ['p-punjabi-oos']
  );

  // 6. Multi-photo post grouping, pagination integrity & HD URL preservation
  // (a) Single product with 5 photos -> 1 post with 5 ordered images
  const singleMultiPhoto = groupProductsIntoPosts([
    {
      id: 'prod-5',
      name: 'Luxury Panjabi Set',
      category_id: 'men',
      image_url: 'https://cdn.bexobd.com/products/img1_L_1.jpeg',
      gallery: [
        'https://cdn.bexobd.com/products/img2_L_2.jpeg',
        'https://cdn.bexobd.com/products/img3_L_3.jpeg',
        'https://cdn.bexobd.com/products/img4_L_4.jpeg',
        'https://cdn.bexobd.com/products/img5_L_5.jpeg',
      ],
      description: 'Full cotton panjabi with embroidery.',
      is_new: true,
      created_at: '2026-01-10T10:00:00Z',
    },
  ]);
  assert.equal(singleMultiPhoto.length, 1);
  assert.equal(singleMultiPhoto[0].images.length, 5);
  assert.equal(singleMultiPhoto[0].images[0], 'https://cdn.bexobd.com/products/img1_L_1.jpeg');
  assert.equal(singleMultiPhoto[0].images[4], 'https://cdn.bexobd.com/products/img5_L_5.jpeg');

  // (b) Split products sharing post_group_key -> 1 post with deduplicated images & member_products
  const splitGrouped = groupProductsIntoPosts([
    {
      id: 'split-a',
      name: 'Eid Panjabi Variant A',
      code: 'EP-01',
      category_id: 'men',
      post_group_key: 'batch-eid-2026',
      image_url: 'https://cdn.bexobd.com/products/a_L_1.jpeg',
      gallery: ['https://cdn.bexobd.com/products/shared_L_2.jpeg'],
      description: 'Short',
      created_at: '2026-01-10T09:00:00Z',
    },
    {
      id: 'split-b',
      name: 'Eid Panjabi Variant B',
      code: 'EP-02',
      category_id: 'men',
      post_group_key: 'batch-eid-2026',
      image_url: 'https://cdn.bexobd.com/products/b_L_3.jpeg',
      gallery: ['https://cdn.bexobd.com/products/shared_L_2.jpeg'],
      description: 'Longer complete product caption kept on representative post.',
      created_at: '2026-01-10T08:59:00Z',
    },
  ]);
  assert.equal(splitGrouped.length, 1);
  assert.deepEqual(splitGrouped[0].images, [
    'https://cdn.bexobd.com/products/a_L_1.jpeg',
    'https://cdn.bexobd.com/products/shared_L_2.jpeg',
    'https://cdn.bexobd.com/products/b_L_3.jpeg',
  ]);
  assert.equal(splitGrouped[0].member_products.length, 2);
  assert.deepEqual(
    splitGrouped[0].member_products.map((m) => m.id),
    ['split-a', 'split-b']
  );
  assert.equal(
    splitGrouped[0].description,
    'Longer complete product caption kept on representative post.'
  );

  // (c) Similar names with NO post_group_key -> remain 2 separate posts (no guess-merge!)
  const ungroupedSimilar = groupProductsIntoPosts([
    {
      id: 'sim-1',
      name: 'Cotton Punjabi',
      category_id: 'men',
      image_url: 'https://cdn.bexobd.com/products/one_L_1.jpeg',
      gallery: [],
      created_at: '2026-01-10T10:00:00Z',
    },
    {
      id: 'sim-2',
      name: 'Cotton Punjabi',
      category_id: 'men',
      image_url: 'https://cdn.bexobd.com/products/two_L_1.jpeg',
      gallery: [],
      created_at: '2026-01-10T10:00:00Z',
    },
  ]);
  assert.equal(ungroupedSimilar.length, 2);

  // (d) Pagination across grouped posts: zero split groups, zero duplicates, zero missing posts
  const rawRowsForPaging = [
    { id: 'r1', name: 'P1', category_id: uuidMenPunjabi, post_group_key: 'g1', is_new: true, is_active: true, image_url: 'https://cdn.bexobd.com/products/1_L_1.jpeg', gallery: [], created_at: '2026-01-10T12:00:00Z' },
    { id: 'r2', name: 'P1b', category_id: uuidMenPunjabi, post_group_key: 'g1', is_new: true, is_active: true, image_url: 'https://cdn.bexobd.com/products/1_L_2.jpeg', gallery: [], created_at: '2026-01-10T11:59:00Z' },
    { id: 'r3', name: 'P2', category_id: uuidMenPunjabi, post_group_key: 'g2', is_new: true, is_active: true, image_url: 'https://cdn.bexobd.com/products/2_L_1.jpeg', gallery: [], created_at: '2026-01-10T11:00:00Z' },
    { id: 'r4', name: 'P3', category_id: uuidWomenDress, is_new: true, is_active: true, image_url: 'https://cdn.bexobd.com/products/3_L_1.jpeg', gallery: [], created_at: '2026-01-10T10:00:00Z' },
  ];
  const dummySbConfig = { url: 'https://example.supabase.co', anonKey: 'anon', serviceRoleKey: '' };
  const page1 = filterAndGroupCatalogPosts(
    rawRowsForPaging,
    snapshot.categories,
    snapshot.subcategories,
    new URL('https://example.com/api/catalog/posts?filter=new&limit=2'),
    dummySbConfig
  );
  assert.equal(page1.totalCount, 3);
  assert.equal(page1.posts.length, 2);
  assert.equal(page1.hasMore, true);
  assert.ok(page1.nextCursor);
  assert.equal(page1.posts[0].images.length, 2); // g1 kept intact!

  const page2 = filterAndGroupCatalogPosts(
    rawRowsForPaging,
    snapshot.categories,
    snapshot.subcategories,
    new URL(`https://example.com/api/catalog/posts?filter=new&limit=2&cursor=${encodeURIComponent(page1.nextCursor!)}`),
    dummySbConfig
  );
  assert.equal(page2.posts.length, 1);
  assert.equal(page2.hasMore, false);
  const allPagedKeys = [...page1.posts, ...page2.posts].map((p) => p.post_key);
  assert.equal(new Set(allPagedKeys).size, 3);

  // Strict subcategory scope on /api/catalog/posts (mismatched parent+sub -> 0)
  const postsMismatch = filterAndGroupCatalogPosts(
    rawRowsForPaging,
    snapshot.categories,
    snapshot.subcategories,
    new URL(`https://example.com/api/catalog/posts?filter=new&main_category_id=men&subcategory_id=${uuidWomenDress}`),
    dummySbConfig
  );
  assert.equal(postsMismatch.totalCount, 0);
  assert.deepEqual(postsMismatch.posts, []);

  // (e) paginateGroupedPosts sanity check
  const directPage = paginateGroupedPosts(ungroupedSimilar, { limit: 1, offset: 0 });
  assert.equal(directPage.hasMore, true);
  assert.equal(directPage.nextCursor, 'post-offset:1');

  // (f) getPostImageUrl / getHdProductImageUrl NEVER rewrite to _S_, _thumb.webp, or w=400
  const hdL = getPostImageUrl('https://bexobd.com/uploads/products/test_L_123.jpeg');
  assert.ok(!hdL.includes('_S_'));
  assert.ok(!hdL.includes('w=400'));
  assert.ok(decodeURIComponent(hdL).includes('test_L_123.jpeg'));

  const hdWebp = getHdProductImageUrl('https://tblehqhuofxfaqxdfivh.supabase.co/storage/v1/object/public/products/pt_abc.webp');
  assert.ok(!hdWebp.includes('_thumb.webp'));
  assert.ok(!hdWebp.includes('w=400'));
  assert.ok(hdWebp.includes('/pt_abc.webp'));

  // 8. Multi-photo serial-SKU split upload payload & post_group_key sibling linking
  const splitUrls = [
    'https://cdn.bexobd.com/products/hoodie-1.jpeg',
    'https://cdn.bexobd.com/products/hoodie-2.jpeg',
    'https://cdn.bexobd.com/products/hoodie-3.jpeg',
  ];
  const splitPayloads = buildSerialSplitProductPayloads(
    {
      name: 'Stylish Hoodie',
      code: '150311',
      main_category_id: 'men',
      main_category_name: 'Men',
      subcategory_id: 'hoodie',
      subcategory_name: 'Hoodie',
      description: 'Warm fleece hoodie',
      reseller_price: 350,
      regular_price: 470,
      stock_quantity: 50,
      stock_status: 'in_stock',
      image_url: splitUrls[0],
      gallery: splitUrls,
      is_active: true,
      is_new_post: true,
    },
    splitUrls,
    ['150311', '150312', '150313'],
    { postGroupKey: 'batch_150311_test' }
  );
  assert.equal(splitPayloads.length, 3);
  assert.deepEqual(splitPayloads.map((p) => p.code), ['150311', '150312', '150313']);
  assert.deepEqual(splitPayloads.map((p) => p.image_url), splitUrls);
  assert.deepEqual(splitPayloads.map((p) => p.is_new_post), [true, false, false]);
  for (const item of splitPayloads) {
    assert.equal(item.post_group_key, 'batch_150311_test');
    assert.deepEqual(item.gallery, splitUrls);
  }

  // areProductsSameBatch matches via post_group_key even when gallery is single-image and SKUs differ
  assert.equal(
    areProductsSameBatch(
      { id: 'h-1', code: '150311', image_url: splitUrls[0], gallery: [splitUrls[0]], post_group_key: 'batch_150311_test' },
      { id: 'h-2', code: '150312', image_url: splitUrls[1], gallery: [splitUrls[1]], post_group_key: 'batch_150311_test' }
    ),
    true
  );
  // Does NOT match unrelated products
  assert.equal(
    areProductsSameBatch(
      { id: 'h-1', code: '150311', image_url: splitUrls[0], gallery: [splitUrls[0]], post_group_key: 'batch_150311_test' },
      { id: 'h-9', code: '999999', image_url: 'https://cdn.bexobd.com/products/other.jpeg', gallery: ['https://cdn.bexobd.com/products/other.jpeg'], post_group_key: 'batch_other' }
    ),
    false
  );

  // Existing multi-photo split products (shared gallery, no post_group_key) still match
  assert.equal(
    areProductsSameBatch(
      { id: 'old-1', code: '2001', image_url: splitUrls[0], gallery: splitUrls },
      { id: 'old-2', code: '2002', image_url: splitUrls[1], gallery: splitUrls }
    ),
    true
  );

  // /api/catalog/posts?filter=new keeps sibling rows sharing post_group_key even when only row 0 has is_new: true
  const splitRowsForPosts = splitPayloads.map((p, idx) => ({
    ...p,
    id: `hoodie-${idx + 1}`,
    category_id: uuidMenPunjabi,
    is_new: p.is_new_post,
    created_at: `2026-01-11T10:00:0${3 - idx}Z`,
  }));
  const groupedSplitPosts = filterAndGroupCatalogPosts(
    splitRowsForPosts,
    snapshot.categories,
    snapshot.subcategories,
    new URL('https://example.com/api/catalog/posts?filter=new&limit=10'),
    dummySbConfig
  );
  assert.equal(groupedSplitPosts.totalCount, 1);
  assert.equal(groupedSplitPosts.posts[0].images.length, 3);
  assert.deepEqual(
    groupedSplitPosts.posts[0].member_products.map((m) => m.id),
    ['hoodie-1', 'hoodie-2', 'hoodie-3']
  );

  // /api/catalog/products?post_group_key=... returns strictly matching batch siblings
  const snapWithGroups: CatalogPublicSnapshot = {
    ...snapshot,
    products: [
      ...sampleRows,
      ...splitRowsForPosts,
    ],
  };
  const snapGroupRes = filterAndPaginateSnapshotProducts(
    snapWithGroups,
    new URL('https://example.com/api/catalog/products?post_group_key=batch_150311_test&limit=60')
  );
  assert.deepEqual(
    snapGroupRes.items.map((i) => i.id),
    ['hoodie-1', 'hoodie-2', 'hoodie-3']
  );

  console.log('ALL REGRESSION CHECKS PASSED');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
