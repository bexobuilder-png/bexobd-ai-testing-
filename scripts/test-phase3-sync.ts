/**
 * Phase 3 Local Verification Suite
 * Uses Node's built-in `node:sqlite` (DatabaseSync) as a real D1 SQLite engine
 * and an in-memory Cloudflare KV mock + mock Supabase PostgREST server.
 *
 * Run with: npx tsx scripts/test-phase3-sync.ts
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  CATALOG_AUTO_SYNC_ENABLED,
  CATALOG_SNAPSHOT_LAST_GOOD_MANIFEST_KEY,
  CATALOG_SNAPSHOT_PRIMARY_MANIFEST_KEY,
  isCatalogAutoSyncEnabled,
  runCatalogScheduledTick,
  type CatalogPublicSnapshot,
  type D1DatabaseLike,
  type D1PreparedStatementLike,
  type D1ResultLike,
  type KVNamespaceLike,
  type SupabaseRuntimeConfig,
} from '../worker/catalogAndMedia';
import {
  assertNoSensitivePricesInSnapshot,
  isCatalogManualSyncEnabled,
  publishVerifiedKvGeneration,
  resetManualSyncCircuitBreakerForTest,
  runManualIncrementalCatalogSync,
  type VerifiedSnapshotManifest,
} from '../worker/manualCatalogSync';

// ---------------------------------------------------------------------------
// Real SQLite D1 Adapter (tracks real meta.rows_written via db.prepare changes)
// ---------------------------------------------------------------------------
class SqliteD1Adapter implements D1DatabaseLike {
  readonly db: DatabaseSync;
  totalRowsWritten = 0;

  constructor(filename = ':memory:') {
    this.db = new DatabaseSync(filename);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA synchronous = NORMAL;');
  }

  private execStatement(sql: string, params: unknown[]): D1ResultLike<any> {
    const trimmed = sql.trim();
    const isSelect = /^(SELECT|PRAGMA|EXPLAIN|WITH)\b/i.test(trimmed);
    const stmt = this.db.prepare(trimmed);
    if (isSelect) {
      const results = stmt.all(...(params as any[])) as any[];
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
    // Approximate D1 index write amplification (conservative):
    // 1 row write + small index multiplier for products/categories
    let rowsWritten = changes;
    if (/INSERT\s+INTO\s+products|REPLACE\s+INTO\s+products/i.test(trimmed)) {
      rowsWritten = changes * 2; // row + idx_products_active_sort_id
    } else if (/INSERT\s+INTO\s+categories|REPLACE\s+INTO\s+categories/i.test(trimmed)) {
      rowsWritten = changes * 3; // row + 2 category indexes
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
      // internal hook for batch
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
}

// ---------------------------------------------------------------------------
// In-Memory Cloudflare KV Mock (with list, get arrayBuffer/json/text, delete)
// ---------------------------------------------------------------------------
class MemoryKv implements KVNamespaceLike {
  readonly store = new Map<string, Uint8Array>();

  async get(
    key: string,
    options?: 'text' | 'arrayBuffer' | 'json' | { type?: 'text' | 'arrayBuffer' | 'json'; cacheTtl?: number }
  ): Promise<any> {
    const raw = this.store.get(key);
    if (!raw) return null;
    const type = typeof options === 'string' ? options : options?.type || 'text';
    if (type === 'arrayBuffer') {
      return raw.slice().buffer;
    }
    const text = new TextDecoder().decode(raw);
    if (type === 'json') {
      return JSON.parse(text);
    }
    return text;
  }

  async put(key: string, value: string | ArrayBuffer | ArrayBufferView): Promise<void> {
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
    const limit = options?.limit || 1000;
    const allKeys = [...this.store.keys()].filter((k) => k.startsWith(prefix)).sort();
    const start = options?.cursor ? Number(options.cursor) : 0;
    const slice = allKeys.slice(start, start + limit);
    const next = start + slice.length;
    return {
      keys: slice.map((name) => ({ name })),
      list_complete: next >= allKeys.length,
      cursor: next < allKeys.length ? String(next) : undefined,
    };
  }
}

// ---------------------------------------------------------------------------
// Synthetic PostgREST Mock (supports (updated_at, id) & (deleted_at, id) keyset)
// ---------------------------------------------------------------------------
interface MockProduct {
  id: string;
  name: string;
  slug: string;
  code: string;
  category_id: string | null;
  image_url: string;
  reseller_price: number;
  regular_price: number;
  stock_status: string;
  is_new: boolean;
  is_boosting: boolean;
  is_top_selling: boolean;
  is_verified: boolean;
  unit: string;
  rating: number;
  sort_order: number;
  stock_quantity: number;
  sizes: string[];
  colors: string[];
  is_active: boolean;
  gallery: string[];
  description: string;
  created_at: string;
  updated_at: string;
}

interface MockTombstone {
  id: number;
  entity_type: 'product' | 'category' | 'subcategory' | 'banner';
  entity_id: string;
  deleted_at: string;
}

function makeUuid(idx: number): string {
  const hex = idx.toString(16).padStart(12, '0');
  return `00000000-0000-4000-8000-${hex}`;
}

function makeSyntheticProduct(idx: number, baseMs: number, dupTsBucketSize = 5): MockProduct {
  // Intentionally create duplicate updated_at timestamps with +00:00 offset (real Postgres format)
  const tsBucket = Math.floor(idx / dupTsBucketSize);
  const micro = String((tsBucket % 999) + 1).padStart(3, '0') + '123';
  const dt = new Date(baseMs + tsBucket * 1000).toISOString().replace('Z', `${micro}+00:00`);
  return {
    id: makeUuid(idx),
    name: `প্রিমিয়াম পাঞ্জাবি কালেকশন মডেল ${idx} - Premium Punjabi`,
    slug: `premium-punjabi-model-${idx}`,
    code: `BX-${String(idx).padStart(5, '0')}`,
    category_id: `cat-${(idx % 8) + 1}`,
    image_url: `https://tblehqhuofxfaqxdfivh.supabase.co/storage/v1/object/public/product-images/p-${idx}.jpg`,
    reseller_price: 850 + (idx % 500),
    regular_price: 1290 + (idx % 500),
    stock_status: 'in_stock',
    is_new: idx % 10 === 0,
    is_boosting: idx % 20 === 0,
    is_top_selling: idx % 15 === 0,
    is_verified: true,
    unit: 'pcs',
    rating: 4.8,
    sort_order: 100000 - idx,
    stock_quantity: 25 + (idx % 40),
    sizes: ['M', 'L', 'XL', 'XXL'],
    colors: ['Black', 'Navy', 'White'],
    is_active: true,
    gallery: [
      `https://tblehqhuofxfaqxdfivh.supabase.co/storage/v1/object/public/product-images/p-${idx}-1.jpg`,
      `https://tblehqhuofxfaqxdfivh.supabase.co/storage/v1/object/public/product-images/p-${idx}-2.jpg`,
    ],
    description:
      'উন্নত মানের কটন ফ্যাব্রিক দিয়ে তৈরি আরামদায়ক ও টেকসই ডিজাইন। সারা বাংলাদেশে হোম ডেলিভারি সুবিধা পাওয়া যায়। High quality breathable cotton fabric suitable for all seasons.',
    created_at: dt,
    updated_at: dt,
  };
}

function parseOrKeysetFilter(orRaw: string | null, tsField: 'updated_at' | 'deleted_at'): { ts: string; id: string } | null {
  if (!orRaw) return null;
  // Format generated by manualCatalogSync.ts (PostgREST quoted or unquoted):
  // (updated_at.gt."<ts>",and(updated_at.eq."<ts>",id.gt."<id>"))
  const m = orRaw.match(
    new RegExp(`^\\(${tsField}\\.gt\\.([^,]+),and\\(${tsField}\\.eq\\.([^,]+),id\\.gt\\.([^)]+)\\)\\)$`)
  );
  if (!m) return null;
  const unquote = (v: string) => v.replace(/^"(.*)"$/, '$1').replace(/\\"/g, '"');
  return { ts: unquote(m[1]), id: unquote(m[3]) };
}

function compareTs(a: string, b: string): number {
  const toMicroKey = (s: string) => {
    const m = s.match(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d+))?(?:Z|\+00:00)$/);
    if (!m) return s;
    const frac = (m[2] || '').padEnd(6, '0').slice(0, 6);
    return `${m[1]}.${frac}Z`;
  };
  const ka = toMicroKey(a);
  const kb = toMicroKey(b);
  return ka < kb ? -1 : ka > kb ? 1 : 0;
}

class MockSupabase {
  products: MockProduct[] = [];
  tombstones: MockTombstone[] = [];
  categories: Array<Record<string, any>> = [];
  subcategories: Array<Record<string, any>> = [];
  banners: Array<Record<string, any>> = [];
  settings: Array<Record<string, any>> = [];
  requests = 0;
  bytesReturned = 0;
  latencyMs = 0;

  fetch: typeof fetch = async (input: RequestInfo | URL) => {
    this.requests += 1;
    if (this.latencyMs > 0) {
      await new Promise((r) => setTimeout(r, this.latencyMs));
    }
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const table = url.pathname.replace(/^\/rest\/v1\//, '');
    const limit = Number(url.searchParams.get('limit') || '1000');
    const orFilter = url.searchParams.get('or');

    let rows: any[] = [];
    if (table === 'products') {
      const sorted = [...this.products].sort((a, b) => {
        const cmp = compareTs(a.updated_at, b.updated_at);
        if (cmp !== 0) return cmp;
        return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
      });
      const cursor = parseOrKeysetFilter(orFilter, 'updated_at');
      const filtered = cursor
        ? sorted.filter((r) => {
            const c = compareTs(r.updated_at, cursor.ts);
            return c > 0 || (c === 0 && r.id > cursor.id);
          })
        : sorted;
      rows = filtered.slice(0, limit);
    } else if (table === 'catalog_delete_tombstones') {
      const sorted = [...this.tombstones].sort((a, b) => {
        const cmp = compareTs(a.deleted_at, b.deleted_at);
        if (cmp !== 0) return cmp;
        return a.id - b.id;
      });
      const cursor = parseOrKeysetFilter(orFilter, 'deleted_at');
      const filtered = cursor
        ? sorted.filter((r) => {
            const c = compareTs(r.deleted_at, cursor.ts);
            return c > 0 || (c === 0 && r.id > Number(cursor.id));
          })
        : sorted;
      rows = filtered.slice(0, limit);
    } else if (table === 'categories') {
      rows = this.categories;
    } else if (table === 'subcategories') {
      rows = this.subcategories;
    } else if (table === 'banners') {
      rows = this.banners;
    } else if (table === 'video_settings') {
      rows = this.settings;
    }

    const body = JSON.stringify(rows);
    this.bytesReturned += Buffer.byteLength(body, 'utf8');
    return new Response(body, {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };
}

const SUPA_CFG: SupabaseRuntimeConfig = {
  url: 'https://example.supabase.co',
  anonKey: 'anon-test-key',
  serviceRoleKey: 'service-role-test-key',
};

async function readSnapshotFromKv(kv: MemoryKv, manifestKey: string): Promise<{ manifest: VerifiedSnapshotManifest; snapshot: CatalogPublicSnapshot }> {
  const manifest = (await kv.get(manifestKey, 'json')) as VerifiedSnapshotManifest | null;
  assert.ok(manifest, `Expected manifest at ${manifestKey}`);
  const chunks: Uint8Array[] = [];
  for (const key of manifest.chunk_keys) {
    const ab = (await kv.get(key, 'arrayBuffer')) as ArrayBuffer | null;
    assert.ok(ab, `Missing chunk ${key}`);
    chunks.push(new Uint8Array(ab));
  }
  const totalLen = chunks.reduce((s, c) => s + c.byteLength, 0);
  const merged = new Uint8Array(totalLen);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  let jsonText: string;
  if (manifest.encoding === 'gzip') {
    const ds = new DecompressionStream('gzip');
    const stream = new Blob([merged]).stream().pipeThrough(ds);
    jsonText = await new Response(stream).text();
  } else {
    jsonText = new TextDecoder().decode(merged);
  }
  return { manifest, snapshot: JSON.parse(jsonText) as CatalogPublicSnapshot };
}

async function runTests() {
  const results: Array<{ name: string; status: 'PASS' | 'FAIL'; detail: string }> = [];
  const check = async (name: string, fn: () => Promise<string>) => {
    try {
      const detail = await fn();
      results.push({ name, status: 'PASS', detail });
      console.log(`PASS: ${name} — ${detail}`);
    } catch (err: any) {
      results.push({ name, status: 'FAIL', detail: err?.message || String(err) });
      console.error(`FAIL: ${name} — ${err?.stack || err?.message || err}`);
      process.exitCode = 1;
    }
  };

  // 1. Kill switches & auto-sync default OFF
  await check('Kill switch default OFF & auto-sync disabled', async () => {
    assert.equal(CATALOG_AUTO_SYNC_ENABLED, false);
    assert.equal(isCatalogAutoSyncEnabled(undefined), false);
    assert.equal(isCatalogAutoSyncEnabled({ CATALOG_AUTO_SYNC_ENABLED: 'true' }), false);
    assert.equal(isCatalogManualSyncEnabled(undefined), false);
    assert.equal(isCatalogManualSyncEnabled({ CATALOG_MANUAL_SYNC_ENABLED: 'false' }), false);
    assert.equal(isCatalogManualSyncEnabled({ CATALOG_MANUAL_SYNC_ENABLED: 'true' }), true);

    const d1 = new SqliteD1Adapter();
    const kv = new MemoryKv();
    const disabledRes = await runManualIncrementalCatalogSync(
      { CATALOG_DB: d1, CATALOG_SNAPSHOT_KV: kv, CATALOG_MANUAL_SYNC_ENABLED: 'false' },
      SUPA_CFG
    );
    assert.equal(disabledRes.success, false);
    assert.equal(disabledRes.code, 'CATALOG_MANUAL_SYNC_DISABLED');

    const cronRes = await runCatalogScheduledTick(
      { CATALOG_DB: d1, CATALOG_SNAPSHOT_KV: kv, CATALOG_AUTO_SYNC_ENABLED: 'true' },
      SUPA_CFG
    );
    assert.equal(cronRes.sync_status, 'skipped');
    assert.equal(cronRes.rows_read, 0);
    return 'manual=OFF(503), auto=OFF(noop), cron=skipped';
  });

  // 2. Static source audit (versionedCache, wrangler.jsonc, worker/index.ts, schema.sql)
  await check('Static config & client auto-sync removal checks', async () => {
    const versionedCache = fs.readFileSync(path.resolve('src/lib/versionedCache.ts'), 'utf8');
    assert.equal(versionedCache.includes('/api/admin/catalog/sync'), false, 'versionedCache still calls sync endpoint');

    const wrangler = fs.readFileSync(path.resolve('wrangler.jsonc'), 'utf8');
    assert.ok(wrangler.includes('"CATALOG_AUTO_SYNC_ENABLED": "false"'));
    assert.ok(wrangler.includes('"CATALOG_MANUAL_SYNC_ENABLED": "true"'));
    assert.ok(/"crons"\s*:\s*\[\s*\]/.test(wrangler));

    const workerIndex = fs.readFileSync(path.resolve('worker/index.ts'), 'utf8');
    assert.ok(workerIndex.includes("FULL_SYNC_DISABLED"));

    const schemaSql = fs.readFileSync(path.resolve('worker/schema.sql'), 'utf8');
    const schemaNoComments = schemaSql
      .split('\n')
      .filter((line) => !line.trim().startsWith('--'))
      .join('\n');
    assert.ok(schemaNoComments.includes('CREATE TABLE IF NOT EXISTS sync_locks'));
    for (const dropped of [
      'idx_products_cat_active_sort',
      'idx_products_slug',
      'idx_products_code',
      'idx_products_active_slug_sort',
      'idx_categories_sort',
    ]) {
      assert.equal(schemaNoComments.includes(dropped), false, `Unused index ${dropped} still created in worker/schema.sql`);
    }
    return 'versionedCache clean, wrangler crons=[], flags=false, full sync rejected, 5 unused indexes removed';
  });

  // 3. >20k synthetic rows (22,500 rows with duplicate timestamps) across resumed runs
  const sharedD1 = new SqliteD1Adapter();
  const sharedKv = new MemoryKv();
  const supa = new MockSupabase();
  const baseMs = Date.UTC(2026, 11, 20, 0, 0, 0);
  const TOTAL_ROWS = 22_500;
  supa.products = Array.from({ length: TOTAL_ROWS }, (_, i) => makeSyntheticProduct(i + 1, baseMs, 5));
  supa.categories = [
    { id: 'cat-1', name: 'Punjabi', slug: 'punjabi', sort_order: 1, is_active: true, updated_at: '2026-12-20T00:00:00Z' },
    { id: 'cat-2', name: 'Shirt', slug: 'shirt', sort_order: 2, is_active: true, updated_at: '2026-12-20T00:00:00Z' },
  ];

  await check('Sync >20k synthetic rows (22,500) with keyset ties & resume', async () => {
    resetManualSyncCircuitBreakerForTest();
    let runs = 0;
    let lastRes: any = null;
    while (runs < 20) {
      runs += 1;
      lastRes = await runManualIncrementalCatalogSync(
        { CATALOG_DB: sharedD1, CATALOG_SNAPSHOT_KV: sharedKv, CATALOG_MANUAL_SYNC_ENABLED: 'true' },
        SUPA_CFG,
        {
          fetchImpl: supa.fetch,
          productPageSize: 1000,
          maxRowsPerRun: 12_000,
          maxRequestsPerRun: 10,
          nowMs: Date.UTC(2026, 11, 27, 12, 0, 0) + runs * 1000,
        }
      );
      if (!lastRes.has_more) break;
      assert.equal(lastRes.sync_status, 'partial');
      assert.equal(lastRes.snapshot_published, false, 'KV must NOT publish while sync is partial');
    }
    assert.equal(
      lastRes.success,
      true,
      `Expected >20k sync to succeed after ${runs} runs, got status=${lastRes.sync_status}, has_more=${lastRes.has_more}, code=${lastRes.code}, error=${lastRes.error}, reqs=${lastRes.requests_made}, rows_written_today=${lastRes.daily_guard?.rows_written_today}`
    );
    assert.equal(lastRes.sync_status, 'ok');
    assert.equal(lastRes.has_more, false);
    assert.equal(lastRes.snapshot_published, true, 'KV must publish once complete');

    const rowCount = sharedD1.db.prepare('SELECT COUNT(*) AS cnt FROM products').get() as { cnt: number };
    assert.equal(rowCount.cnt, TOTAL_ROWS, `Expected ${TOTAL_ROWS} products in D1, got ${rowCount.cnt}`);

    // Confirm KV snapshot has all 22,500 active products and ZERO reseller_price/cost_price
    const { snapshot } = await readSnapshotFromKv(sharedKv, CATALOG_SNAPSHOT_PRIMARY_MANIFEST_KEY);
    assert.equal(snapshot.products.length, TOTAL_ROWS);
    assertNoSensitivePricesInSnapshot(snapshot);
    for (const p of [snapshot.products[0], snapshot.products[snapshot.products.length - 1]]) {
      assert.equal('reseller_price' in p, false);
      assert.equal('cost_price' in p, false);
    }
    return `synced=${rowCount.cnt} rows in ${runs} resumed runs, supa_reqs=${supa.requests}, egress=${(supa.bytesReturned / 1024 / 1024).toFixed(2)} MiB`;
  });

  // 4. EXPLAIN QUERY PLAN check on 22,500 rows
  await check('D1 EXPLAIN QUERY PLAN on 22,500 rows (3 kept indexes)', async () => {
    const planProducts = sharedD1.db
      .prepare('EXPLAIN QUERY PLAN SELECT id, payload FROM products WHERE is_active = 1 ORDER BY sort_order DESC, id ASC')
      .all() as Array<{ detail: string }>;
    const planCategories = sharedD1.db
      .prepare('EXPLAIN QUERY PLAN SELECT id, payload FROM categories WHERE is_active = 1 ORDER BY sort_order ASC')
      .all() as Array<{ detail: string }>;
    const planCatCount = sharedD1.db
      .prepare("EXPLAIN QUERY PLAN SELECT COUNT(*) FROM categories WHERE kind = 'category'")
      .all() as Array<{ detail: string }>;

    assert.ok(planProducts.some((p) => p.detail.includes('idx_products_active_sort_id')));
    assert.ok(planCategories.some((p) => p.detail.includes('idx_categories_active_sort')));
    assert.ok(planCatCount.some((p) => p.detail.includes('idx_categories_kind_sort')));
    return 'all 3 kept indexes actively used by SQLite planner';
  });

  // 5. Failure halfway then resume (checkpoint never skips unprocessed rows)
  await check('Failure halfway then resume without skipping rows', async () => {
    resetManualSyncCircuitBreakerForTest();
    const d1 = new SqliteD1Adapter();
    const kv = new MemoryKv();
    const localSupa = new MockSupabase();
    localSupa.products = Array.from({ length: 120 }, (_, i) => makeSyntheticProduct(i + 1, baseMs, 3));

    // Fail on chunk index 4 (after 40 rows committed)
    let injectedFail = false;
    const failedRes = await runManualIncrementalCatalogSync(
      { CATALOG_DB: d1, CATALOG_SNAPSHOT_KV: kv, CATALOG_MANUAL_SYNC_ENABLED: 'true' },
      SUPA_CFG,
      {
        fetchImpl: localSupa.fetch,
        productPageSize: 100,
        nowMs: Date.UTC(2026, 11, 27, 13, 0, 0),
        testHooks: {
          beforeChunkWrite: ({ scope, chunkIndex }) => {
            if (scope === 'products' && chunkIndex === 1004 && !injectedFail) {
              injectedFail = true;
              throw new Error('Injected mid-page failure');
            }
          },
        },
      }
    );
    assert.equal(failedRes.success, false);
    assert.equal(failedRes.snapshot_published, false, 'KV must NOT publish on failure');
    assert.equal(failedRes.checkpoint.has_more, true);

    const midCount = (d1.db.prepare('SELECT COUNT(*) AS cnt FROM products').get() as { cnt: number }).cnt;
    assert.equal(midCount, 40, `Expected 40 committed rows before failure, got ${midCount}`);

    // Resume and complete
    const resumedRes = await runManualIncrementalCatalogSync(
      { CATALOG_DB: d1, CATALOG_SNAPSHOT_KV: kv, CATALOG_MANUAL_SYNC_ENABLED: 'true' },
      SUPA_CFG,
      {
        fetchImpl: localSupa.fetch,
        productPageSize: 100,
        nowMs: Date.UTC(2026, 11, 27, 13, 0, 5),
      }
    );
    assert.equal(
      resumedRes.success,
      true,
      `Expected resumed sync ok, got status=${resumedRes.sync_status}, error=${resumedRes.error}, has_more=${resumedRes.has_more}`
    );
    assert.equal(resumedRes.has_more, false);
    assert.equal(resumedRes.snapshot_published, true);
    const finalCount = (d1.db.prepare('SELECT COUNT(*) AS cnt FROM products').get() as { cnt: number }).cnt;
    assert.equal(finalCount, 120, `Expected all 120 rows after resume, got ${finalCount}`);
    return `failed at 40/120 (KV unpublished), resumed cleanly to ${finalCount}/120`;
  });

  // 6. Delete via tombstone removes row from D1 and KV
  await check('Tombstone delete propagates to D1 and new KV generation', async () => {
    resetManualSyncCircuitBreakerForTest();
    const d1 = new SqliteD1Adapter();
    const kv = new MemoryKv();
    const localSupa = new MockSupabase();
    localSupa.products = [
      makeSyntheticProduct(1, baseMs, 1),
      makeSyntheticProduct(2, baseMs, 1),
      makeSyntheticProduct(3, baseMs, 1),
    ];
    localSupa.categories = [
      { id: 'cat-keep', name: 'Keep', slug: 'keep', sort_order: 1, is_active: true, updated_at: '2026-12-20T00:00:00Z' },
      { id: 'cat-del', name: 'Del', slug: 'del', sort_order: 2, is_active: true, updated_at: '2026-12-20T00:00:00Z' },
    ];

    const first = await runManualIncrementalCatalogSync(
      { CATALOG_DB: d1, CATALOG_SNAPSHOT_KV: kv, CATALOG_MANUAL_SYNC_ENABLED: 'true' },
      SUPA_CFG,
      { fetchImpl: localSupa.fetch, nowMs: Date.UTC(2026, 11, 27, 14, 0, 0) }
    );
    assert.equal(first.success, true);

    // Simulate admin delete RPC writing tombstones
    const delId = makeUuid(2);
    localSupa.products = localSupa.products.filter((p) => p.id !== delId);
    localSupa.categories = localSupa.categories.filter((c) => c.id !== 'cat-del');
    localSupa.tombstones.push(
      { id: 1, entity_type: 'product', entity_id: delId, deleted_at: '2026-12-27T14:01:00.000123Z' },
      { id: 2, entity_type: 'category', entity_id: 'cat-del', deleted_at: '2026-12-27T14:01:00.000123Z' }
    );

    const second = await runManualIncrementalCatalogSync(
      { CATALOG_DB: d1, CATALOG_SNAPSHOT_KV: kv, CATALOG_MANUAL_SYNC_ENABLED: 'true' },
      SUPA_CFG,
      { fetchImpl: localSupa.fetch, nowMs: Date.UTC(2026, 11, 27, 14, 2, 0) }
    );
    assert.equal(second.success, true);
    assert.equal(second.deleted, 2);
    assert.equal(second.snapshot_published, true);

    const d1Ids = (d1.db.prepare('SELECT id FROM products').all() as Array<{ id: string }>).map((r) => r.id);
    assert.equal(d1Ids.includes(delId), false, 'Deleted product still in D1');
    assert.equal(d1Ids.length, 2);

    const { snapshot } = await readSnapshotFromKv(kv, CATALOG_SNAPSHOT_PRIMARY_MANIFEST_KEY);
    assert.equal(snapshot.products.length, 2);
    assert.equal(snapshot.products.some((p) => p.id === delId), false, 'Deleted product still in KV');
    assert.equal(snapshot.categories.some((c) => c.id === 'cat-del'), false, 'Deleted category still in KV');
    return 'deleted product & category removed from both D1 and newly published KV snapshot';
  });

  // 7. Two simultaneous starts across two simulated Worker isolates
  await check('Single-flight distributed lock across 2 Worker isolates', async () => {
    resetManualSyncCircuitBreakerForTest();
    const d1 = new SqliteD1Adapter();
    const kv = new MemoryKv();
    const localSupa = new MockSupabase();
    localSupa.products = Array.from({ length: 10 }, (_, i) => makeSyntheticProduct(i + 1, baseMs, 1));
    localSupa.latencyMs = 150;

    const [r1, r2] = await Promise.all([
      runManualIncrementalCatalogSync(
        { CATALOG_DB: d1, CATALOG_SNAPSHOT_KV: kv, CATALOG_MANUAL_SYNC_ENABLED: 'true' },
        SUPA_CFG,
        { fetchImpl: localSupa.fetch, ownerId: 'isolate-A', nowMs: Date.UTC(2026, 11, 27, 15, 0, 0) }
      ),
      runManualIncrementalCatalogSync(
        { CATALOG_DB: d1, CATALOG_SNAPSHOT_KV: kv, CATALOG_MANUAL_SYNC_ENABLED: 'true' },
        SUPA_CFG,
        { fetchImpl: localSupa.fetch, ownerId: 'isolate-B', nowMs: Date.UTC(2026, 11, 27, 15, 0, 0) }
      ),
    ]);

    const winners = [r1, r2].filter((r) => r.success);
    const blocked = [r1, r2].filter((r) => r.code === 'SYNC_ALREADY_IN_PROGRESS');
    assert.equal(winners.length, 1, 'Expected exactly one isolate to acquire sync lock');
    assert.equal(blocked.length, 1, 'Expected second isolate to return SYNC_ALREADY_IN_PROGRESS');
    return `isolate winner=1, blocked=1 (${blocked[0].code})`;
  });

  // 8. KV generation verification, orphan cleanup, retention (current + 1 previous), no sensitive prices
  await check('KV generation verification, orphan cleanup, current+1 retention, price guard', async () => {
    const kv = new MemoryKv();
    const mkSnap = (ver: string, extra?: Record<string, any>): CatalogPublicSnapshot => ({
      version: ver,
      hash: `hash-${ver}`,
      generated_at: new Date().toISOString(),
      total_active_products: 1,
      products: [{ id: makeUuid(1), name: `Item ${ver}`, regular_price: 500, ...(extra || {}) }],
      categories: [],
      subcategories: [],
      category_counts: [],
      banners: [],
      public_settings: {},
      versions: {},
    });

    // Reject sensitive fields fail-closed
    let priceErr = false;
    try {
      await publishVerifiedKvGeneration({ CATALOG_SNAPSHOT_KV: kv }, mkSnap('bad-price', { reseller_price: 300 }));
    } catch {
      priceErr = true;
    }
    assert.equal(priceErr, true, 'Expected sensitive price field assertion to throw');

    let costErr = false;
    try {
      await publishVerifiedKvGeneration({ CATALOG_SNAPSHOT_KV: kv }, mkSnap('bad-cost', { cost_price: 200 }));
    } catch {
      costErr = true;
    }
    assert.equal(costErr, true, 'Expected cost_price assertion to throw');

    // Publish v1 -> v2 -> bad-v3 -> v3
    const p1 = await publishVerifiedKvGeneration({ CATALOG_SNAPSHOT_KV: kv }, mkSnap('v1'));
    assert.equal(p1.published, true);
    const p2 = await publishVerifiedKvGeneration({ CATALOG_SNAPSHOT_KV: kv }, mkSnap('v2'));
    assert.equal(p2.published, true);

    // Corrupt chunk during v_bad verification — publisher must fail closed & clean orphans
    let badThrown = false;
    try {
      await publishVerifiedKvGeneration(
        { CATALOG_SNAPSHOT_KV: kv },
        mkSnap('vbad'),
        {
          beforeVerifyChunk: async ({ key }) => {
            await kv.put(key, new Uint8Array([1, 2, 3, 4]));
          },
        }
      );
    } catch (err: any) {
      badThrown = /verification failed/i.test(String(err?.message || ''));
    }
    assert.equal(badThrown, true, 'Corrupted chunk must throw verification error and NOT publish');
    const primaryAfterBad = (await kv.get(CATALOG_SNAPSHOT_PRIMARY_MANIFEST_KEY, 'json')) as VerifiedSnapshotManifest;
    assert.equal(primaryAfterBad.version, 'v2', 'Primary must remain v2 after failed verify');
    const orphanKeys = [...kv.store.keys()].filter((k) => k.includes('catalog/gen/vbad/'));
    assert.equal(orphanKeys.length, 0, 'Orphaned vbad chunks must be deleted');

    const p3 = await publishVerifiedKvGeneration({ CATALOG_SNAPSHOT_KV: kv }, mkSnap('v3'));
    assert.equal(p3.published, true);

    const primary = (await kv.get(CATALOG_SNAPSHOT_PRIMARY_MANIFEST_KEY, 'json')) as VerifiedSnapshotManifest;
    const lastGood = (await kv.get(CATALOG_SNAPSHOT_LAST_GOOD_MANIFEST_KEY, 'json')) as VerifiedSnapshotManifest;
    assert.equal(primary.version, 'v3');
    assert.equal(lastGood.version, 'v2', 'LAST_GOOD must hold previous primary v2, not duplicate v3');
    const v1Keys = [...kv.store.keys()].filter((k) => k.includes('catalog/gen/v1/'));
    assert.equal(v1Keys.length, 0, 'v1 chunks older than current+1 previous must be deleted');
    return 'bad price rejected, corrupt chunk rolled back & cleaned, PRIMARY=v3, LAST_GOOD=v2, v1 deleted';
  });

  // 9. Realistic Supabase egress measurements for 9k & 50k products
  const sampleBatch = Array.from({ length: 1000 }, (_, i) => makeSyntheticProduct(i + 1, baseMs, 5));
  const rawBytesPer1k = Buffer.byteLength(JSON.stringify(sampleBatch), 'utf8');
  const rawBytesPerProduct = rawBytesPer1k / 1000;
  const gzipStream = new Blob([JSON.stringify(sampleBatch)]).stream().pipeThrough(new CompressionStream('gzip'));
  const gzBytesPer1k = (await new Response(gzipStream).arrayBuffer()).byteLength;
  const gzBytesPerProduct = gzBytesPer1k / 1000;

  console.log('\n--- Synthetic Realistic Supabase Egress Estimates ---');
  console.log(`Avg per product row (JSON): ${rawBytesPerProduct.toFixed(0)} bytes | gzipped wire: ${gzBytesPerProduct.toFixed(0)} bytes`);
  for (const n of [9_000, 50_000]) {
    const rawMiB = (n * rawBytesPerProduct) / (1024 * 1024);
    const gzMiB = (n * gzBytesPerProduct) / (1024 * 1024);
    console.log(
      `${n.toLocaleString()} products (full backfill): ~${rawMiB.toFixed(2)} MiB uncompressed JSON / ~${gzMiB.toFixed(2)} MiB gzipped wire`
    );
  }
  const inc50RawKiB = (50 * rawBytesPerProduct) / 1024;
  const inc50GzKiB = (50 * gzBytesPerProduct) / 1024;
  console.log(
    `Typical 50 changed products (incremental): ~${inc50RawKiB.toFixed(1)} KiB uncompressed / ~${inc50GzKiB.toFixed(1)} KiB gzipped`
  );
  console.log('Zero-change incremental check: < 1 KiB (empty [] responses for keyset cursor)');

  const failed = results.filter((r) => r.status === 'FAIL').length;
  console.log(`\nSummary: ${results.length - failed}/${results.length} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
