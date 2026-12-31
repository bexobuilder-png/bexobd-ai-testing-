/**
 * Phase 5 Scale Verification & 20k / 50k / 100k Synthetic Benchmark Suite
 *
 * STRICTLY LOCAL / TEST DB ONLY (`node:sqlite` in-memory/temp + MemoryKv + MemoryEdgeCache).
 * NEVER connects to live Supabase, Cloudflare D1, Cloudflare KV, or production endpoints.
 *
 * Run with: npx tsx scripts/test-phase5-scale.ts
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { DatabaseSync } from 'node:sqlite';
import { gzipSync } from 'node:zlib';
import {
  CATALOG_AUTO_SYNC_ENABLED,
  clearCatalogSnapshotInMemoryForTest,
  filterAndPaginateSnapshotProducts,
  handleCatalogProductDetail,
  handleCatalogProductsList,
  handleProductMediaRequest,
  loadCatalogSnapshotForPublicRead,
  lookupProductDetailFromD1,
  setEdgeCacheForTest,
  toSlimListProduct,
  writeCatalogSnapshot,
  type CatalogMediaEnv,
  type CatalogPublicSnapshot,
  type D1DatabaseLike,
  type D1PreparedStatementLike,
  type D1ResultLike,
  type KVNamespaceLike,
  type SupabaseRuntimeConfig,
} from '../worker/catalogAndMedia';
import { isCatalogManualSyncEnabled } from '../worker/manualCatalogSync';

// Safety guard: fail immediately if live network is accidentally invoked inside tests
const TEST_SUPABASE_CONFIG: SupabaseRuntimeConfig = {
  url: 'https://local-test-stub.invalid',
  anonKey: 'test-anon-key',
  serviceRoleKey: 'test-service-role-key',
};

// ---------------------------------------------------------------------------
// Local SQLite D1 Adapter (tracks exact SQL changes + conservative D1 index writes)
// ---------------------------------------------------------------------------
class LocalSqliteD1Adapter implements D1DatabaseLike {
  readonly db: DatabaseSync;
  totalRowsRead = 0;
  totalRowsWritten = 0;
  queryCount = 0;

  constructor(filename = ':memory:') {
    this.db = new DatabaseSync(filename);
    this.db.exec('PRAGMA journal_mode = MEMORY;');
    this.db.exec('PRAGMA synchronous = OFF;');
    this.db.exec('PRAGMA temp_store = MEMORY;');
  }

  private execStatement(sql: string, params: unknown[]): D1ResultLike<any> {
    const trimmed = sql.trim();
    this.queryCount += 1;
    const isRead = /^(SELECT|PRAGMA|EXPLAIN|WITH)\b/i.test(trimmed);
    const stmt = this.db.prepare(trimmed);
    if (isRead) {
      const results = stmt.all(...(params as any[])) as any[];
      const rowsRead = Math.max(results.length, 1);
      this.totalRowsRead += rowsRead;
      return {
        results,
        success: true,
        meta: {
          rows_read: results.length,
          rows_written: 0,
        },
      };
    }
    const info = stmt.run(...(params as any[]));
    const changes = Number(info.changes ?? 0);
    let rowsWritten = changes;
    if (/INSERT\s+INTO\s+products|REPLACE\s+INTO\s+products/i.test(trimmed)) {
      // 1 table row + 1 PK autoindex + 1 idx_products_active_sort_id + 1 idx_products_lookup_slug_p5 + 1 idx_products_lookup_code_p5
      rowsWritten = changes * 5;
    } else if (/INSERT\s+INTO\s+categories|REPLACE\s+INTO\s+categories/i.test(trimmed)) {
      rowsWritten = changes * 3;
    }
    this.totalRowsWritten += rowsWritten;
    return {
      results: [],
      success: true,
      meta: {
        changes,
        rows_read: 0,
        rows_written: rowsWritten,
        changed_db: changes > 0,
      },
    };
  }

  prepare(query: string): D1PreparedStatementLike {
    const self = this;
    const makeStmt = (bound: unknown[]): D1PreparedStatementLike => ({
      bind(...values: unknown[]) {
        return makeStmt(values);
      },
      async all<T = Record<string, unknown>>() {
        return self.execStatement(query, bound) as D1ResultLike<T>;
      },
      async first<T = Record<string, unknown>>() {
        const res = self.execStatement(query, bound);
        return (res.results?.[0] as T | undefined) ?? null;
      },
      async run() {
        return self.execStatement(query, bound);
      },
      __query: query,
      __bound: bound,
    } as D1PreparedStatementLike & { __query: string; __bound: unknown[] });
    return makeStmt([]);
  }

  async batch(statements: D1PreparedStatementLike[]): Promise<D1ResultLike[]> {
    const out: D1ResultLike[] = [];
    this.db.exec('BEGIN;');
    try {
      for (const s of statements as Array<D1PreparedStatementLike & { __query?: string; __bound?: unknown[] }>) {
        out.push(this.execStatement(s.__query || '', s.__bound || []));
      }
      this.db.exec('COMMIT;');
      return out;
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }
  }

  async exec(query: string): Promise<unknown> {
    this.db.exec(query);
    return {};
  }

  explainPlan(sql: string, params: unknown[] = []): string[] {
    const rows = this.db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...(params as any[])) as Array<{
      detail?: string;
    }>;
    return rows.map((r) => String(r.detail || ''));
  }

  resetCounters(): void {
    this.totalRowsRead = 0;
    this.totalRowsWritten = 0;
    this.queryCount = 0;
  }
}

// ---------------------------------------------------------------------------
// In-Memory Cloudflare KV + Edge Cache Mocks
// ---------------------------------------------------------------------------
class MemoryKv implements KVNamespaceLike {
  readonly store = new Map<string, Uint8Array>();
  getCount = 0;
  putCount = 0;

  async get(
    key: string,
    options?: 'text' | 'arrayBuffer' | 'json' | { type?: 'text' | 'arrayBuffer' | 'json'; cacheTtl?: number }
  ): Promise<any> {
    this.getCount += 1;
    const raw = this.store.get(key);
    if (!raw) return null;
    const type = typeof options === 'string' ? options : options?.type || 'text';
    if (type === 'arrayBuffer') return raw.slice().buffer;
    const text = new TextDecoder().decode(raw);
    return type === 'json' ? JSON.parse(text) : text;
  }

  async put(key: string, value: string | ArrayBuffer | ArrayBufferView): Promise<void> {
    this.putCount += 1;
    if (typeof value === 'string') {
      this.store.set(key, new TextEncoder().encode(value));
    } else if (value instanceof ArrayBuffer) {
      this.store.set(key, new Uint8Array(value.slice(0)));
    } else {
      const view = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
      this.store.set(key, view.slice());
    }
  }

  async delete(key: string): Promise<void> {
    this.store.delete(key);
  }

  async list(options?: { prefix?: string; cursor?: string; limit?: number }) {
    const prefix = options?.prefix || '';
    const keys = Array.from(this.store.keys())
      .filter((k) => k.startsWith(prefix))
      .sort()
      .map((name) => ({ name }));
    return { keys, list_complete: true };
  }
}

class MemoryEdgeCache {
  readonly store = new Map<string, { status: number; headers: [string, string][]; body: Uint8Array }>();

  async match(request: Request | string): Promise<Response | undefined> {
    const url = typeof request === 'string' ? request : request.url;
    const hit = this.store.get(url);
    if (!hit) return undefined;
    return new Response(hit.body.slice(), {
      status: hit.status,
      headers: new Headers(hit.headers),
    });
  }

  async put(request: Request | string, response: Response): Promise<void> {
    const url = typeof request === 'string' ? request : request.url;
    const body = new Uint8Array(await response.arrayBuffer());
    const headers: [string, string][] = [];
    response.headers.forEach((v, k) => headers.push([k, v]));
    this.store.set(url, { status: response.status, headers, body });
  }
}

// ---------------------------------------------------------------------------
// Synthetic Catalog Generator (deterministic UUIDs, slugs, SKUs, galleries)
// ---------------------------------------------------------------------------
function makeSyntheticUuid(i: number): string {
  const hex8 = (0x10000000 + i).toString(16).padStart(8, '0').slice(-8);
  const hex12 = i.toString(16).padStart(12, '0').slice(-12);
  return `${hex8}-0000-4000-8000-${hex12}`;
}

const SAMPLE_CATEGORIES = [
  'cat-0000-4000-8000-000000000001',
  'cat-0000-4000-8000-000000000002',
  'cat-0000-4000-8000-000000000003',
  'cat-0000-4000-8000-000000000004',
  'cat-0000-4000-8000-000000000005',
  'cat-0000-4000-8000-000000000006',
  'cat-0000-4000-8000-000000000007',
  'cat-0000-4000-8000-000000000008',
];

function makeSyntheticProduct(i: number, total: number, includeHeavyDetail = true): Record<string, any> {
  const id = makeSyntheticUuid(i);
  const code = `SKU-${String(i + 1).padStart(6, '0')}`;
  const slug = `synthetic-item-${i + 1}`;
  const categoryId = SAMPLE_CATEGORIES[i % SAMPLE_CATEGORIES.length];
  const sortOrder = total - i;
  const regularPrice = 350 + ((i * 37) % 2400);
  const resellerPrice = Math.max(150, regularPrice - 120);
  const imageUrl = `https://bexobd.com/catalog/raw/product-${i + 1}.jpg`;
  const createdAt = new Date(Date.UTC(2026, 0, 1) + i * 60_000).toISOString();

  const base: Record<string, any> = {
    id,
    name: `Synthetic Reseller Product #${i + 1} (${i % 2 === 0 ? 'Cotton' : 'Leather'})`,
    slug,
    code,
    category_id: categoryId,
    image_url: imageUrl,
    reseller_price: resellerPrice,
    regular_price: regularPrice,
    cost_price: resellerPrice - 35,
    stock_status: i % 25 === 0 ? 'out_of_stock' : 'in_stock',
    is_new: i % 3 === 0,
    is_boosting: i % 5 === 0,
    is_top_selling: i % 4 === 0,
    is_verified: i % 2 === 0,
    unit: 'Piece',
    rating: Number((3.8 + ((i % 13) * 0.1)).toFixed(1)),
    sort_order: sortOrder,
    stock_quantity: i % 25 === 0 ? 0 : 120,
    sizes: ['M', 'L', 'XL'],
    colors: ['Black', 'Navy'],
    is_active: true,
    created_at: createdAt,
    updated_at: createdAt,
  };

  if (includeHeavyDetail) {
    base.description =
      `Detailed specification for synthetic SKU ${code}. Material grade A, QC checked, ` +
      `exact colorfast dye, fast nationwide dispatch across 64 districts. Batch index ${i + 1}. ` +
      `[VIDEO:https://video.example.invalid/watch/${i + 1}]`;
    base.gallery = [
      imageUrl,
      `https://bexobd.com/catalog/raw/product-${i + 1}-alt1.jpg`,
      `https://bexobd.com/catalog/raw/product-${i + 1}-alt2.jpg`,
      `https://bexobd.com/catalog/raw/product-${i + 1}-alt3.jpg`,
    ];
  }

  return base;
}

function medianMs(samples: number[]): number {
  if (samples.length === 0) return 0;
  const sorted = [...samples].sort((a, b) => a - b);
  return Number(sorted[Math.floor(sorted.length / 2)].toFixed(3));
}

function maxMs(samples: number[]): number {
  if (samples.length === 0) return 0;
  return Number(Math.max(...samples).toFixed(3));
}

function readRepo(relPath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relPath), 'utf8');
}

function initLocalD1Schema(adapter: LocalSqliteD1Adapter): void {
  const schemaSql = readRepo('worker/schema.sql');
  adapter.db.exec(schemaSql);
}

function seedProductsIntoLocalD1(adapter: LocalSqliteD1Adapter, count: number): {
  insertMs: number;
  rowsWritten: number;
} {
  const insertStmt = adapter.db.prepare(
    `INSERT INTO products (id, slug, code_lower, category_id, is_active, sort_order, updated_at, payload)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`
  );

  const t0 = performance.now();
  const BATCH = 1000;
  for (let start = 0; start < count; start += BATCH) {
    const end = Math.min(count, start + BATCH);
    adapter.db.exec('BEGIN;');
    for (let i = start; i < end; i++) {
      const p = makeSyntheticProduct(i, count, true);
      const { cost_price: _omitCost, ...d1Safe } = p;
      insertStmt.run(
        p.id,
        p.slug,
        String(p.code).toLowerCase(),
        p.category_id,
        1,
        p.sort_order,
        p.updated_at,
        JSON.stringify(d1Safe)
      );
      adapter.totalRowsWritten += 5;
    }
    adapter.db.exec('COMMIT;');
  }
  const insertMs = Number((performance.now() - t0).toFixed(2));
  return { insertMs, rowsWritten: adapter.totalRowsWritten };
}

function buildSnapshotsForBenchmark(count: number): {
  slimSnapshot: CatalogPublicSnapshot;
  legacyUncompressedBytes: number;
  legacyGzipBytes: number;
  slimUncompressedBytes: number;
  slimGzipBytes: number;
  slimBuildMs: number;
} {
  // Measure realistic legacy full-payload footprint by sampling & streaming chunks cleanly without OOM
  const legacyChunkSample: Record<string, any>[] = [];
  const slimProducts: Record<string, any>[] = [];
  const t0 = performance.now();

  for (let i = 0; i < count; i++) {
    const full = makeSyntheticProduct(i, count, true);
    const { reseller_price: _rp, cost_price: _cp, ...publicFull } = full;
    if (i < 1000) {
      legacyChunkSample.push(publicFull);
    }
    slimProducts.push(toSlimListProduct(publicFull));
  }

  const slimBuildMs = Number((performance.now() - t0).toFixed(2));

  // Extrapolate exact legacy bytes across N using full 1,000-row serialized array calibration (plus exact per-row overhead)
  // AND for N <= 50,000 we measure legacy JSON directly when heap permits
  let legacyUncompressedBytes = 0;
  let legacyGzipBytes = 0;
  if (count <= 50_000) {
    const allLegacy: Record<string, any>[] = [];
    for (let i = 0; i < count; i++) {
      const { reseller_price: _rp, cost_price: _cp, ...publicFull } = makeSyntheticProduct(i, count, true);
      allLegacy.push(publicFull);
    }
    const legacyBuf = Buffer.from(JSON.stringify({ version: 'legacy', products: allLegacy }), 'utf8');
    legacyUncompressedBytes = legacyBuf.byteLength;
    legacyGzipBytes = gzipSync(legacyBuf).byteLength;
  } else {
    const perRowSample = Buffer.byteLength(JSON.stringify(legacyChunkSample), 'utf8') / legacyChunkSample.length;
    const gzipRatio =
      gzipSync(Buffer.from(JSON.stringify({ version: 'legacy', products: legacyChunkSample }), 'utf8')).byteLength /
      Buffer.byteLength(JSON.stringify(legacyChunkSample), 'utf8');
    legacyUncompressedBytes = Math.round(perRowSample * count);
    legacyGzipBytes = Math.round(legacyUncompressedBytes * gzipRatio);
  }

  const slimSnapshot: CatalogPublicSnapshot = {
    version: `v_bench_${count}`,
    hash: `benchhash_${count}`,
    generated_at: '2026-12-28T00:00:00.000Z',
    snapshot_format: 'slim-v1',
    total_active_products: count,
    products: slimProducts,
    categories: SAMPLE_CATEGORIES.map((id, idx) => ({
      id,
      name: `Category ${idx + 1}`,
      slug: `category-${idx + 1}`,
      sort_order: idx + 1,
      is_active: true,
    })),
    subcategories: [],
    category_counts: SAMPLE_CATEGORIES.map((cid) => ({
      category_id: cid,
      product_count: Math.floor(count / SAMPLE_CATEGORIES.length),
    })),
    banners: [],
    public_settings: {},
    versions: { products: count, categories: SAMPLE_CATEGORIES.length },
  };

  const slimBuf = Buffer.from(JSON.stringify(slimSnapshot), 'utf8');
  const slimUncompressedBytes = slimBuf.byteLength;
  const slimGzipBytes = gzipSync(slimBuf).byteLength;

  return {
    slimSnapshot,
    legacyUncompressedBytes,
    legacyGzipBytes,
    slimUncompressedBytes,
    slimGzipBytes,
    slimBuildMs,
  };
}

// ---------------------------------------------------------------------------
// 1. Functional Verification Suite
// ---------------------------------------------------------------------------
async function runFunctionalTests(): Promise<void> {
  const test = async (name: string, fn: () => void | Promise<void>) => {
    await fn();
    console.log(`PASS: ${name}`);
  };

  await test('Slim snapshot drops description/gallery/prices and preserves exact image_url verbatim', async () => {
    clearCatalogSnapshotInMemoryForTest();
    const cache = new MemoryEdgeCache();
    setEdgeCacheForTest(cache as unknown as any);

    const kv = new MemoryKv();
    const sample = Array.from({ length: 120 }, (_, i) => makeSyntheticProduct(i, 120, true));
    const slimList = sample.map((row) => {
      const { reseller_price: _rp, cost_price: _cp, ...pub } = row;
      return toSlimListProduct(pub);
    });

    const snapshot: CatalogPublicSnapshot = {
      version: 'v_func_1',
      hash: 'func1hash',
      generated_at: '2026-12-28T00:00:00.000Z',
      snapshot_format: 'slim-v1',
      total_active_products: slimList.length,
      products: slimList,
      categories: [],
      subcategories: [],
      category_counts: [],
      banners: [],
      public_settings: {},
      versions: { products: 1 },
    };

    await writeCatalogSnapshot({ CATALOG_SNAPSHOT_KV: kv }, snapshot);
    const loaded = await loadCatalogSnapshotForPublicRead({ CATALOG_SNAPSHOT_KV: kv });
    assert.equal(loaded.snapshot?.snapshot_format, 'slim-v1');
    assert.equal(loaded.snapshot?.products.length, 120);
    for (let i = 0; i < 10; i++) {
      const item = loaded.snapshot!.products[i];
      assert.equal('description' in item, false, 'Slim snapshot must NOT contain description');
      assert.equal('gallery' in item, false, 'Slim snapshot must NOT contain gallery');
      assert.equal('video_url' in item, false, 'Slim snapshot must NOT contain video_url');
      assert.equal('reseller_price' in item, false, 'Slim snapshot must NOT contain reseller_price');
      assert.equal('cost_price' in item, false, 'Slim snapshot must NOT contain cost_price');
      assert.equal(
        item.image_url,
        `https://bexobd.com/catalog/raw/product-${i + 1}.jpg`,
        'Exact image_url must be preserved verbatim (no R2 or compression rewrite)'
      );
    }
  });

  await test('On-demand product detail & media proxy use D1 PK/index lookup with ZERO KV snapshot scans', async () => {
    clearCatalogSnapshotInMemoryForTest();
    const cache = new MemoryEdgeCache();
    setEdgeCacheForTest(cache as unknown as any);

    const adapter = new LocalSqliteD1Adapter();
    initLocalD1Schema(adapter);
    seedProductsIntoLocalD1(adapter, 500);

    const kv = new MemoryKv();
    const env: CatalogMediaEnv = { CATALOG_DB: adapter, CATALOG_SNAPSHOT_KV: kv };

    // Write slim snapshot with version hint key so KV store is non-empty, then reset KV getCount
    await writeCatalogSnapshot(env, {
      version: 'v_detail_test',
      hash: 'detailhash',
      generated_at: '2026-12-28T00:00:00.000Z',
      snapshot_format: 'slim-v1',
      total_active_products: 500,
      products: [toSlimListProduct(makeSyntheticProduct(0, 500, true))],
      categories: [],
      subcategories: [],
      category_counts: [],
      banners: [],
      public_settings: {},
      versions: {},
    });
    clearCatalogSnapshotInMemoryForTest();
    kv.getCount = 0;
    adapter.resetCounters();

    const target = makeSyntheticProduct(387, 500, true);
    const shortIdParam = `${target.slug}-${target.id.slice(0, 8)}`;

    // 1. Lookup by UUID (even with cold isolate memory, reads AT MOST manifest version hint, ZERO chunks)
    const waitT2: Promise<unknown>[] = [];
    const rUuid = await handleCatalogProductDetail(
      target.id,
      new Request(`https://www.bexobd.online/api/catalog/products/${target.id}`),
      env,
      TEST_SUPABASE_CONFIG,
      {},
      { waitUntil: (p) => waitT2.push(p) }
    );
    await Promise.all(waitT2);
    assert.equal(rUuid.status, 200);
    const jUuid = (await rUuid.json()) as any;
    assert.equal(jUuid.source, 'd1');
    assert.equal(jUuid.product.id, target.id);
    assert.ok(Array.isArray(jUuid.product.gallery) && jUuid.product.gallery.length === 4);
    assert.ok(String(jUuid.product.description).includes(target.code));
    assert.equal('reseller_price' in jUuid.product, false);
    assert.equal('cost_price' in jUuid.product, false);
    assert.ok(kv.getCount <= 1, `Expected <= 1 KV hint read (0 chunk reads), got ${kv.getCount}`);

    // 2. Second lookup for UUID hits Edge Cache (0 D1 reads)
    const d1ReadsBeforeEdgeHit = adapter.totalRowsRead;
    const rUuidEdge = await handleCatalogProductDetail(
      target.id,
      new Request(`https://www.bexobd.online/api/catalog/products/${target.id}`),
      env,
      TEST_SUPABASE_CONFIG,
      {}
    );
    assert.equal(rUuidEdge.status, 200);
    assert.equal(rUuidEdge.headers.get('X-Catalog-Source'), 'edge-cache');
    assert.equal(adapter.totalRowsRead, d1ReadsBeforeEdgeHit, 'Edge cache HIT must do 0 D1 reads');

    // 3. Lookup by <slug>-<hex8>, exact slug, and case-insensitive code
    for (const lookupKey of [shortIdParam, target.slug, String(target.code).toLowerCase()]) {
      const resp = await handleCatalogProductDetail(
        lookupKey,
        new Request(`https://www.bexobd.online/api/catalog/products/${lookupKey}`),
        env,
        TEST_SUPABASE_CONFIG,
        {}
      );
      assert.equal(resp.status, 200, `Expected 200 for ${lookupKey}`);
      const json = (await resp.json()) as any;
      assert.equal(json.product.id, target.id);
    }

    // 4. Media route uses D1 lookup directly without loading snapshot
    const prevFetch = globalThis.fetch;
    let fetchedImageUrl = '';
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      fetchedImageUrl = String(input);
      return new Response(new Uint8Array([0xff, 0xd8, 0xff]), {
        status: 200,
        headers: { 'Content-Type': 'image/jpeg' },
      });
    }) as typeof fetch;

    try {
      const mediaUrl = new URL(`https://www.bexobd.online/api/media/product/${target.id}/0.jpg`);
      const mediaResp = await handleProductMediaRequest(
        new Request(mediaUrl.toString()),
        mediaUrl,
        env,
        TEST_SUPABASE_CONFIG
      );
      assert.equal(mediaResp.status, 200);
      assert.equal(fetchedImageUrl, target.image_url, 'Media proxy must fetch exact upstream product URL');
    } finally {
      globalThis.fetch = prevFetch;
    }
  });

  await test('D1 EXPLAIN QUERY PLAN verifies index seek on PK, PK range, slug, and code_lower (zero table scan)', async () => {
    const adapter = new LocalSqliteD1Adapter();
    initLocalD1Schema(adapter);
    seedProductsIntoLocalD1(adapter, 20_000);

    const sample = makeSyntheticProduct(12_345, 20_000, true);
    const shortPrefix = sample.id.slice(0, 8);
    const plans = [
      adapter.explainPlan(`SELECT payload FROM products WHERE id = ?1 AND is_active = 1 LIMIT 1`, [sample.id]),
      adapter.explainPlan(
        `SELECT id, slug, payload FROM products WHERE id >= ?1 AND id <= ?2 AND is_active = 1 LIMIT 5`,
        [`${shortPrefix}-0000-0000-0000-000000000000`, `${shortPrefix}-ffff-ffff-ffff-ffffffffffff`]
      ),
      adapter.explainPlan(
        `SELECT payload FROM products WHERE slug = ?1 AND is_active = 1 AND (slug IS NULL OR slug != 'freelance_service') LIMIT 1`,
        [sample.slug]
      ),
      adapter.explainPlan(
        `SELECT payload FROM products WHERE code_lower = ?1 AND is_active = 1 AND (slug IS NULL OR slug != 'freelance_service') LIMIT 1`,
        [String(sample.code).toLowerCase()]
      ),
    ];

    for (const plan of plans) {
      const combined = plan.join(' | ');
      assert.ok(!/SCAN\s+products\b/i.test(combined), `Unexpected full table scan in plan: ${combined}`);
      assert.ok(/USING INDEX/i.test(combined), `Expected USING INDEX in plan: ${combined}`);
    }
  });

  await test('Cursor pagination walks all sort modes cleanly with zero duplicates or dropped rows', async () => {
    const snapshot: CatalogPublicSnapshot = {
      version: 'v_cur_1',
      hash: 'curhash',
      generated_at: '2026-12-28T00:00:00.000Z',
      snapshot_format: 'slim-v1',
      total_active_products: 137,
      products: Array.from({ length: 137 }, (_, i) => {
        const { reseller_price: _rp, cost_price: _cp, ...pub } = makeSyntheticProduct(i, 137, true);
        return toSlimListProduct(pub);
      }),
      categories: [],
      subcategories: [],
      category_counts: [],
      banners: [],
      public_settings: {},
      versions: {},
    };

    for (const sort of ['default', 'popular', 'price_low', 'price_high', 'name']) {
      let cursor: string | null = null;
      const seen = new Set<string>();
      const collectedIds: string[] = [];
      let safety = 0;

      while (safety < 20) {
        safety += 1;
        const url = new URL(`https://www.bexobd.online/api/catalog/products?limit=25&sort=${sort}`);
        if (cursor) url.searchParams.set('cursor', cursor);
        const page = filterAndPaginateSnapshotProducts(snapshot, url);
        for (const item of page.items) {
          assert.equal(seen.has(item.id), false, `Duplicate id ${item.id} on sort=${sort}`);
          seen.add(item.id);
          collectedIds.push(item.id);
        }
        if (!page.hasMore) {
          assert.equal(page.nextCursor, null);
          break;
        }
        assert.ok(page.nextCursor, `Expected nextCursor when hasMore=true on sort=${sort}`);
        cursor = page.nextCursor;
      }

      assert.equal(collectedIds.length, 137, `Missing rows on sort=${sort}`);
    }
  });

  await test('Static safety, compliance rules, and Phase 5 SQL migrations + rollbacks verify cleanly', () => {
    assert.equal(CATALOG_AUTO_SYNC_ENABLED, false);
    assert.equal(isCatalogManualSyncEnabled({}), false);

    const wrangler = readRepo('wrangler.jsonc');
    assert.ok(/"CATALOG_AUTO_SYNC_ENABLED":\s*"false"/.test(wrangler));
    assert.ok(/"CATALOG_MANUAL_SYNC_ENABLED":\s*"true"/.test(wrangler));
    assert.ok(/"crons":\s*\[\s*\]/.test(wrangler));

    const d1Up = readRepo('worker/migrations/20261228_phase5_product_detail_lookup.sql');
    const d1Down = readRepo('worker/migrations/20261228_phase5_product_detail_lookup.rollback.sql');
    const pgUp = readRepo('supabase/migrations/20261228_phase5_scale_cursor_indexes.sql');
    const pgDown = readRepo('supabase/migrations/20261228_phase5_scale_cursor_indexes.rollback.sql');

    assert.ok(d1Up.includes('idx_products_lookup_slug_p5') && d1Up.includes('idx_products_lookup_code_p5'));
    assert.ok(d1Down.includes('DROP INDEX IF EXISTS idx_products_lookup_slug_p5'));
    assert.ok(pgUp.includes('idx_products_keyset_default') && !/CREATE\s+TRIGGER|cron\.schedule/i.test(pgUp));
    assert.ok(pgDown.includes('DROP INDEX IF EXISTS public.idx_products_keyset_default'));

    const pkg = readRepo('package.json');
    assert.ok(!/ioredis|redis|kafkajs|bullmq/i.test(pkg), 'No Redis/Kafka/queue dependency permitted');
  });
}

// ---------------------------------------------------------------------------
// 2. Synthetic Scale Benchmarks (20k / 50k / 100k)
// ---------------------------------------------------------------------------
interface ScaleBenchmarkRow {
  scale: number;
  d1SeedMs: number;
  d1SeedRowsWritten: number;
  d1Incremental50RowsWritten: number;
  legacySnapshotUncompressedBytes: number;
  legacySnapshotGzipBytes: number;
  slimSnapshotUncompressedBytes: number;
  slimSnapshotGzipBytes: number;
  slimKvChunks: number;
  slimBuildMs: number;
  rssBeforeMb: number;
  rssAfterMb: number;
  heapDeltaMb: number;
  listPage50EgressBytes: number;
  detailItemEgressBytes: number;
  listCursorShallowP50Ms: number;
  listCursorDeepP50Ms: number;
  listOffsetDeepP50Ms: number;
  detailD1LookupP50Ms: number;
  detailD1LookupMaxMs: number;
  detailD1RowsReadPerReq: number;
  detailEdgeHitP50Ms: number;
}

async function benchmarkScale(scale: number): Promise<ScaleBenchmarkRow> {
  if (typeof global.gc === 'function') global.gc();
  const memBefore = process.memoryUsage();

  clearCatalogSnapshotInMemoryForTest();
  const edgeCache = new MemoryEdgeCache();
  setEdgeCacheForTest(edgeCache as unknown as any);

  const adapter = new LocalSqliteD1Adapter();
  initLocalD1Schema(adapter);
  const seeded = seedProductsIntoLocalD1(adapter, scale);

  // Measure incremental 50-row D1 update rows_written (typical manual delta sync)
  adapter.resetCounters();
  const updStmt = adapter.db.prepare(
    `UPDATE products SET sort_order = ?1, updated_at = ?2, payload = ?3 WHERE id = ?4`
  );
  adapter.db.exec('BEGIN;');
  for (let i = 0; i < 50; i++) {
    const p = makeSyntheticProduct(i, scale, true);
    p.sort_order += 1;
    updStmt.run(p.sort_order, '2026-12-28T01:00:00.000Z', JSON.stringify(p), p.id);
    // 1 table row + 1 idx_products_active_sort_id update
    adapter.totalRowsWritten += 2;
  }
  adapter.db.exec('COMMIT;');
  const d1Incremental50RowsWritten = adapter.totalRowsWritten;

  // Build & write slim-v1 snapshot to MemoryKv
  const kv = new MemoryKv();
  const snapStats = buildSnapshotsForBenchmark(scale);
  const writeRes = await writeCatalogSnapshot({ CATALOG_SNAPSHOT_KV: kv }, snapStats.slimSnapshot);
  // Pre-warm in-memory parsed snapshot cache
  await loadCatalogSnapshotForPublicRead({ CATALOG_SNAPSHOT_KV: kv });

  const memAfter = process.memoryUsage();

  // Measure List Page Egress & Shallow vs Deep Cursor vs Deep Offset timing
  const page1Url = new URL(`https://www.bexobd.online/api/catalog/products?limit=50&sort=default`);
  const page1Resp = await handleCatalogProductsList(
    new Request(page1Url.toString()),
    page1Url,
    { CATALOG_DB: adapter, CATALOG_SNAPSHOT_KV: kv },
    TEST_SUPABASE_CONFIG,
    {}
  );
  const page1Text = await page1Resp.text();
  const page1Json = JSON.parse(page1Text) as any;
  const listPage50EgressBytes = Buffer.byteLength(page1Text, 'utf8');

  // Obtain a deep cursor at ~75% through the catalog
  const deepIdx = Math.floor(scale * 0.75);
  const deepSeedPage = filterAndPaginateSnapshotProducts(
    snapStats.slimSnapshot,
    new URL(`https://www.bexobd.online/api/catalog/products?limit=50&offset=${deepIdx}&sort=default`)
  );
  const deepCursor = deepSeedPage.nextCursor!;
  assert.ok(deepCursor, `Expected deepCursor for scale=${scale}`);

  const shallowSamples: number[] = [];
  const deepCursorSamples: number[] = [];
  const deepOffsetSamples: number[] = [];

  for (let iter = 0; iter < 15; iter++) {
    const tA = performance.now();
    filterAndPaginateSnapshotProducts(
      snapStats.slimSnapshot,
      new URL(
        `https://www.bexobd.online/api/catalog/products?limit=50&sort=default&cursor=${encodeURIComponent(page1Json.nextCursor)}`
      )
    );
    shallowSamples.push(performance.now() - tA);

    const tB = performance.now();
    filterAndPaginateSnapshotProducts(
      snapStats.slimSnapshot,
      new URL(
        `https://www.bexobd.online/api/catalog/products?limit=50&sort=default&cursor=${encodeURIComponent(deepCursor)}`
      )
    );
    deepCursorSamples.push(performance.now() - tB);

    const tC = performance.now();
    filterAndPaginateSnapshotProducts(
      snapStats.slimSnapshot,
      new URL(`https://www.bexobd.online/api/catalog/products?limit=50&sort=default&offset=${deepIdx}`)
    );
    deepOffsetSamples.push(performance.now() - tC);
  }

  // Measure On-Demand D1 Detail Lookup (UUID, short prefix, slug, code) + Edge Cache HIT
  const env: CatalogMediaEnv = { CATALOG_DB: adapter, CATALOG_SNAPSHOT_KV: kv };
  adapter.resetCounters();
  const detailD1Samples: number[] = [];
  let detailItemEgressBytes = 0;

  for (let iter = 0; iter < 20; iter++) {
    const pickIdx = Math.floor(((iter + 1) * scale) / 21);
    const p = makeSyntheticProduct(pickIdx, scale, true);
    const lookupKey =
      iter % 4 === 0
        ? p.id
        : iter % 4 === 1
          ? `${p.slug}-${p.id.slice(0, 8)}`
          : iter % 4 === 2
            ? p.slug
            : String(p.code).toLowerCase();

    const tD = performance.now();
    const detail = await lookupProductDetailFromD1(adapter, lookupKey, TEST_SUPABASE_CONFIG);
    detailD1Samples.push(performance.now() - tD);
    assert.ok(detail && detail.id === p.id, `Expected detail hit for ${lookupKey} at scale=${scale}`);

    if (iter === 0) {
      const detailResp = await handleCatalogProductDetail(
        p.id,
        new Request(`https://www.bexobd.online/api/catalog/products/${p.id}`),
        env,
        TEST_SUPABASE_CONFIG,
        {}
      );
      detailItemEgressBytes = Buffer.byteLength(await detailResp.text(), 'utf8');
    }
  }
  const detailD1RowsReadPerReq = Number((adapter.totalRowsRead / 20).toFixed(2));

  // Measure Edge Cache HIT on `/api/catalog/products/:id`
  const edgeTarget = makeSyntheticProduct(Math.floor(scale / 2), scale, true);
  const waitPromises: Promise<unknown>[] = [];
  await handleCatalogProductDetail(
    edgeTarget.id,
    new Request(`https://www.bexobd.online/api/catalog/products/${edgeTarget.id}`),
    env,
    TEST_SUPABASE_CONFIG,
    {},
    { waitUntil: (p) => waitPromises.push(p) }
  );
  await Promise.all(waitPromises);
  const edgeHitSamples: number[] = [];
  for (let iter = 0; iter < 20; iter++) {
    const tE = performance.now();
    const hitResp = await handleCatalogProductDetail(
      edgeTarget.id,
      new Request(`https://www.bexobd.online/api/catalog/products/${edgeTarget.id}`),
      env,
      TEST_SUPABASE_CONFIG,
      {}
    );
    assert.equal(hitResp.headers.get('X-Catalog-Source'), 'edge-cache');
    edgeHitSamples.push(performance.now() - tE);
  }

  return {
    scale,
    d1SeedMs: seeded.insertMs,
    d1SeedRowsWritten: seeded.rowsWritten,
    d1Incremental50RowsWritten,
    legacySnapshotUncompressedBytes: snapStats.legacyUncompressedBytes,
    legacySnapshotGzipBytes: snapStats.legacyGzipBytes,
    slimSnapshotUncompressedBytes: snapStats.slimUncompressedBytes,
    slimSnapshotGzipBytes: snapStats.slimGzipBytes,
    slimKvChunks: writeRes.chunkCount,
    slimBuildMs: snapStats.slimBuildMs,
    rssBeforeMb: Number((memBefore.rss / (1024 * 1024)).toFixed(2)),
    rssAfterMb: Number((memAfter.rss / (1024 * 1024)).toFixed(2)),
    heapDeltaMb: Number(((memAfter.heapUsed - memBefore.heapUsed) / (1024 * 1024)).toFixed(2)),
    listPage50EgressBytes,
    detailItemEgressBytes,
    listCursorShallowP50Ms: medianMs(shallowSamples),
    listCursorDeepP50Ms: medianMs(deepCursorSamples),
    listOffsetDeepP50Ms: medianMs(deepOffsetSamples),
    detailD1LookupP50Ms: medianMs(detailD1Samples),
    detailD1LookupMaxMs: maxMs(detailD1Samples),
    detailD1RowsReadPerReq,
    detailEdgeHitP50Ms: medianMs(edgeHitSamples),
  };
}

async function main() {
  console.log('=== Phase 5 Functional Tests (Local SQLite D1 + In-Memory KV/Edge Cache) ===');
  await runFunctionalTests();

  console.log('\n=== Phase 5 Synthetic Scale Benchmarks (20k / 50k / 100k Products — Local Test DB Only) ===');
  const results: ScaleBenchmarkRow[] = [];
  for (const scale of [20_000, 50_000, 100_000]) {
    const row = await benchmarkScale(scale);
    results.push(row);
    const slimMiB = (row.slimSnapshotUncompressedBytes / (1024 * 1024)).toFixed(2);
    const legMiB = (row.legacySnapshotUncompressedBytes / (1024 * 1024)).toFixed(2);
    const slimGzMiB = (row.slimSnapshotGzipBytes / (1024 * 1024)).toFixed(2);
    const legGzMiB = (row.legacySnapshotGzipBytes / (1024 * 1024)).toFixed(2);
    console.log(
      `[${scale.toLocaleString()} products] slim=${slimMiB} MiB (${slimGzMiB} MiB gz, ${row.slimKvChunks} KV chunk) vs legacy=${legMiB} MiB (${legGzMiB} MiB gz) | heapDelta=${row.heapDeltaMb} MiB (rss=${row.rssAfterMb} MiB) | D1 seedWrites=${row.d1SeedRowsWritten.toLocaleString()} (${row.d1SeedMs}ms) | inc50Writes=${row.d1Incremental50RowsWritten} | list50=${(row.listPage50EgressBytes / 1024).toFixed(2)} KiB | detail=${row.detailItemEgressBytes} B | cursorShallowP50=${row.listCursorShallowP50Ms}ms | cursorDeepP50=${row.listCursorDeepP50Ms}ms | D1DetailP50=${row.detailD1LookupP50Ms}ms (max=${row.detailD1LookupMaxMs}ms, rowsRead=${row.detailD1RowsReadPerReq}) | edgeHitP50=${row.detailEdgeHitP50Ms}ms`
    );
  }

  console.log('\nBENCHMARK_JSON=' + JSON.stringify(results));
  console.log('ALL PHASE 5 TESTS & BENCHMARKS PASSED');
}

main().catch((err) => {
  console.error('PHASE 5 SUITE FAILED:', err);
  process.exit(1);
});
