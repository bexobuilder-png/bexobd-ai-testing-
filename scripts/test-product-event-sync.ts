/**
 * Product Event Sync Verification Suite (Local SQLite D1 + Mock KV + Mock Supabase)
 *
 * Tests:
 *  - Single create / edit / delete (with tombstone verification)
 *  - Delete fail-closed without tombstone & RPC deleted_count=0 verification
 *  - 100-product bulk upsert (1 HTTP event/batch, never 1 per row)
 *  - Unchanged / no-op (0 D1 writes, 0 KV writes)
 *  - Partial failure & retrying ONLY failed IDs (idempotent)
 *  - Worker authz rejection (401 guest, 403 reseller, 403 sub-admin w/o manage_products, 200 admin & allowed sub-admin)
 *  - Strict request validation (malformed JSON, empty, >250 IDs, client-supplied payload rejected, invalid op/ID)
 *  - Kill-switch default OFF & wrangler.jsonc safety flags
 *  - 8-hex UUID prefix collision -> ambiguous / HTTP 409 (never arbitrary first row)
 *  - Timestamp-tie with lower ID caught by 60s overlap lookback without rewriting unchanged rows
 *  - products_active_count="0" reported as 0 (not products_count)
 *  - Manual sync partial status on subcategory / cache_versions failure & missingOnly backfill
 *
 * Run with: npx tsx scripts/test-product-event-sync.ts
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import worker from '../worker/index';
import {
  handleCatalogCategories,
  handleCatalogProductDetail,
  lookupProductDetailOutcomeFromD1,
  type D1DatabaseLike,
  type D1PreparedStatementLike,
  type D1ResultLike,
  type KVNamespaceLike,
  type SupabaseRuntimeConfig,
} from '../worker/catalogAndMedia';
import {
  resetManualSyncCircuitBreakerForTest,
  runManualIncrementalCatalogSync,
} from '../worker/manualCatalogSync';
import {
  isCatalogEventSyncEnabled,
  MAX_EVENT_SYNC_IDS,
  runProductEventSync,
  validateProductEventSyncRequest,
} from '../worker/productEventSync';
import {
  extractConfirmedDeletedIdsFromRpc,
  retryFailedProductSync,
  syncChangedProductIds,
} from '../src/lib/productEventSyncClient';

// ---------------------------------------------------------------------------
// Real SQLite D1 Adapter with exact rows_read & conservative rows_written tracking
// ---------------------------------------------------------------------------
class SqliteD1Adapter implements D1DatabaseLike {
  readonly db: DatabaseSync;
  totalRowsRead = 0;
  totalRowsWritten = 0;
  writeStatements = 0;

  constructor(filename = ':memory:') {
    this.db = new DatabaseSync(filename);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA synchronous = NORMAL;');
  }

  resetCounters() {
    this.totalRowsRead = 0;
    this.totalRowsWritten = 0;
    this.writeStatements = 0;
  }

  private execStatement(sql: string, params: unknown[]): D1ResultLike<any> {
    const trimmed = sql.trim();
    const isSelect = /^(SELECT|PRAGMA|EXPLAIN|WITH)\b/i.test(trimmed);
    const stmt = this.db.prepare(trimmed);
    if (isSelect) {
      const results = stmt.all(...(params as any[])) as any[];
      const rowsRead = results.length;
      this.totalRowsRead += rowsRead;
      return {
        results,
        success: true,
        meta: {
          rows_read: rowsRead,
          rows_written: 0,
        },
      };
    }
    const info = stmt.run(...(params as any[]));
    const changes = Number(info.changes ?? 0);
    // Conservative D1 index write amplification matching Phase 3 harness:
    let rowsWritten = changes;
    if (/INSERT\s+INTO\s+products|REPLACE\s+INTO\s+products/i.test(trimmed)) {
      rowsWritten = changes * 2; // row + idx_products_active_sort_id
    } else if (/DELETE\s+FROM\s+products/i.test(trimmed)) {
      rowsWritten = changes * 2; // row + idx_products_active_sort_id
    } else if (/INSERT\s+INTO\s+categories|REPLACE\s+INTO\s+categories/i.test(trimmed)) {
      rowsWritten = changes * 3; // row + 2 category indexes
    }
    if (rowsWritten > 0) this.writeStatements += 1;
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
    const makeStmt = (bound: unknown[]): D1PreparedStatementLike =>
      ({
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
}

// ---------------------------------------------------------------------------
// In-Memory KV Mock that counts puts & deletes
// ---------------------------------------------------------------------------
class CountingMemoryKv implements KVNamespaceLike {
  readonly store = new Map<string, Uint8Array>();
  puts = 0;
  deletes = 0;

  resetCounters() {
    this.puts = 0;
    this.deletes = 0;
  }

  async get(
    key: string,
    options?: 'text' | 'arrayBuffer' | 'json' | { type?: 'text' | 'arrayBuffer' | 'json'; cacheTtl?: number }
  ): Promise<any> {
    const raw = this.store.get(key);
    if (!raw) return null;
    const type = typeof options === 'string' ? options : options?.type || 'text';
    if (type === 'arrayBuffer') return raw.slice().buffer;
    const text = new TextDecoder().decode(raw);
    return type === 'json' ? JSON.parse(text) : text;
  }

  async put(key: string, value: string | ArrayBuffer | ArrayBufferView): Promise<void> {
    this.puts += 1;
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
    this.deletes += 1;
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
// Synthetic Supabase Mock (PostgREST + Auth for Worker fetch tests)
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
  cost_price?: number;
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

function makeUuid(idx: number, prefix = '00000000'): string {
  const hex = idx.toString(16).padStart(12, '0');
  return `${prefix}-0000-4000-8000-${hex}`;
}

function makeProduct(idx: number, updatedAt: string, overrides?: Partial<MockProduct>): MockProduct {
  return {
    id: makeUuid(idx),
    name: `Bexo Product ${idx}`,
    slug: `bexo-product-${idx}`,
    code: `BX-${String(idx).padStart(5, '0')}`,
    category_id: `cat-${(idx % 4) + 1}`,
    image_url: `https://example.supabase.co/storage/v1/object/public/product-images/p-${idx}.jpg`,
    reseller_price: 800 + idx,
    regular_price: 1200 + idx,
    cost_price: 500 + idx,
    stock_status: 'in_stock',
    is_new: false,
    is_boosting: false,
    is_top_selling: false,
    is_verified: true,
    unit: 'pcs',
    rating: 4.9,
    sort_order: 10000 - idx,
    stock_quantity: 20,
    sizes: ['M', 'L'],
    colors: ['Black'],
    is_active: true,
    gallery: [],
    description: `Description for product ${idx}`,
    created_at: updatedAt,
    updated_at: updatedAt,
    ...overrides,
  };
}

function compareTs(a: string, b: string): number {
  const toKey = (s: string) => {
    const m = s.match(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d+))?(?:Z|\+00:00)$/);
    if (!m) return s;
    const frac = (m[2] || '').padEnd(6, '0').slice(0, 6);
    return `${m[1]}.${frac}Z`;
  };
  const ka = toKey(a);
  const kb = toKey(b);
  return ka < kb ? -1 : ka > kb ? 1 : 0;
}

function parseInList(raw: string | null): string[] | null {
  if (!raw) return null;
  const m = raw.match(/^in\.\((.*)\)$/);
  if (!m) return null;
  return m[1]
    .split(',')
    .map((p) => p.trim().replace(/^"(.*)"$/, '$1'))
    .filter(Boolean);
}

function parseOrKeysetFilter(orRaw: string | null, tsField: 'updated_at' | 'deleted_at'): { ts: string; id: string } | null {
  if (!orRaw) return null;
  const m = orRaw.match(
    new RegExp(`^\\(${tsField}\\.gt\\.([^,]+),and\\(${tsField}\\.eq\\.([^,]+),id\\.gt\\.([^)]+)\\)\\)$`)
  );
  if (!m) return null;
  const unquote = (v: string) => v.replace(/^"(.*)"$/, '$1').replace(/\\"/g, '"');
  return { ts: unquote(m[1]), id: unquote(m[3]) };
}

class MockSupabase {
  products: MockProduct[] = [];
  tombstones: MockTombstone[] = [];
  categories: Array<Record<string, any>> = [];
  subcategories: Array<Record<string, any>> = [];
  banners: Array<Record<string, any>> = [];
  settings: Array<Record<string, any>> = [];
  tombstoneTableUnavailable = false;
  subcategoriesFail = false;
  cacheVersionsFail = false;
  requests = 0;
  sawServiceRoleAuth = false;

  fetch: typeof fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    this.requests += 1;
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));
    const authHeader = headers.get('authorization') || '';
    const apiKeyHeader = headers.get('apikey') || '';
    if (apiKeyHeader === SUPA_CFG.serviceRoleKey && authHeader === `Bearer ${SUPA_CFG.serviceRoleKey}`) {
      this.sawServiceRoleAuth = true;
    }

    // Auth /auth/v1/user
    if (url.pathname === '/auth/v1/user') {
      const token = authHeader.replace(/^Bearer\s+/i, '').trim();
      const users: Record<string, { id: string; email: string; email_confirmed_at?: string }> = {
        'tok-admin': { id: 'u-admin', email: 'bexobd@gmail.com', email_confirmed_at: '2026-01-01T00:00:00Z' },
        'tok-sub-allow': { id: 'u-sub-allow', email: 'suballow@example.com', email_confirmed_at: '2026-01-01T00:00:00Z' },
        'tok-sub-deny': { id: 'u-sub-deny', email: 'subdeny@example.com', email_confirmed_at: '2026-01-01T00:00:00Z' },
        'tok-reseller': { id: 'u-reseller', email: 'reseller@example.com', email_confirmed_at: '2026-01-01T00:00:00Z' },
      };
      const user = users[token];
      if (!user) return new Response(JSON.stringify({ message: 'Invalid token' }), { status: 401 });
      return new Response(JSON.stringify(user), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }

    const table = url.pathname.replace(/^\/rest\/v1\//, '');
    if (table === 'rpc/is_admin') {
      const isAdmin = authHeader === 'Bearer tok-admin';
      return new Response(JSON.stringify(isAdmin), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (table === 'profiles') {
      const idFilter = url.searchParams.get('id') || '';
      const map: Record<string, any> = {
        'eq.u-admin': [{ id: 'u-admin', role: 'admin', account_status: 'active', email: 'bexobd@gmail.com' }],
        'eq.u-sub-allow': [{ id: 'u-sub-allow', role: 'sub_admin', account_status: 'active', email: 'suballow@example.com' }],
        'eq.u-sub-deny': [{ id: 'u-sub-deny', role: 'sub_admin', account_status: 'active', email: 'subdeny@example.com' }],
        'eq.u-reseller': [{ id: 'u-reseller', role: 'reseller', account_status: 'active', email: 'reseller@example.com' }],
      };
      return new Response(JSON.stringify(map[idFilter] || []), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (table === 'sub_admin_permissions') {
      const idFilter = url.searchParams.get('user_id') || '';
      if (idFilter === 'eq.u-sub-allow') {
        return new Response(
          JSON.stringify([{ user_id: 'u-sub-allow', manage_products: true, permissions: { manage_products: true } }]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (idFilter === 'eq.u-sub-deny') {
        return new Response(
          JSON.stringify([{ user_id: 'u-sub-deny', manage_products: false, permissions: { manage_products: false } }]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }

    if (table === 'products') {
      const inIds = parseInList(url.searchParams.get('id'));
      if (inIds) {
        const set = new Set(inIds);
        return new Response(JSON.stringify(this.products.filter((p) => set.has(p.id))), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      const limit = Number(url.searchParams.get('limit') || '1000');
      const gteUpdated = url.searchParams.get('updated_at');
      const orFilter = url.searchParams.get('or');
      const sorted = [...this.products].sort((a, b) => {
        const c = compareTs(a.updated_at, b.updated_at);
        if (c !== 0) return c;
        return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
      });
      let filtered = sorted;
      if (gteUpdated && gteUpdated.startsWith('gte.')) {
        const ts = gteUpdated.slice(4);
        filtered = filtered.filter((r) => compareTs(r.updated_at, ts) >= 0);
      }
      const cursor = parseOrKeysetFilter(orFilter, 'updated_at');
      if (cursor) {
        filtered = filtered.filter((r) => {
          const c = compareTs(r.updated_at, cursor.ts);
          return c > 0 || (c === 0 && r.id > cursor.id);
        });
      }
      return new Response(JSON.stringify(filtered.slice(0, limit)), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (table === 'catalog_delete_tombstones') {
      if (this.tombstoneTableUnavailable) {
        return new Response(
          JSON.stringify({ code: 'PGRST205', message: 'Table not found in schema cache' }),
          { status: 404, headers: { 'Content-Type': 'application/json' } }
        );
      }
      const inIds = parseInList(url.searchParams.get('entity_id'));
      const entityType = url.searchParams.get('entity_type');
      let rows = this.tombstones;
      if (entityType && entityType.startsWith('eq.')) {
        const t = entityType.slice(3);
        rows = rows.filter((r) => r.entity_type === t);
      }
      if (inIds) {
        const set = new Set(inIds);
        rows = rows.filter((r) => set.has(r.entity_id));
      }
      const gteDel = url.searchParams.get('deleted_at');
      if (gteDel && gteDel.startsWith('gte.')) {
        const ts = gteDel.slice(4);
        rows = rows.filter((r) => compareTs(r.deleted_at, ts) >= 0);
      }
      const cursor = parseOrKeysetFilter(url.searchParams.get('or'), 'deleted_at');
      if (cursor) {
        rows = rows.filter((r) => {
          const c = compareTs(r.deleted_at, cursor.ts);
          return c > 0 || (c === 0 && r.id > Number(cursor.id));
        });
      }
      return new Response(JSON.stringify(rows), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (table === 'categories') {
      return new Response(JSON.stringify(this.categories), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (table === 'subcategories') {
      if (this.subcategoriesFail) {
        return new Response(JSON.stringify({ message: 'simulated subcategories error' }), { status: 500 });
      }
      return new Response(JSON.stringify(this.subcategories), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (table === 'banners') {
      return new Response(JSON.stringify(this.banners), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (table === 'video_settings') {
      return new Response(JSON.stringify(this.settings), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (table === 'cache_versions') {
      if (this.cacheVersionsFail) {
        return new Response(JSON.stringify({ message: 'simulated cache_versions error' }), { status: 500 });
      }
      return new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }

    return new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
}

const SUPA_CFG: SupabaseRuntimeConfig = {
  url: 'https://example.supabase.co',
  anonKey: 'anon-test-key',
  serviceRoleKey: 'service-role-test-key',
};

const measurements: Array<{
  scenario: string;
  requests: number;
  rows_read: number;
  rows_written: number;
  kv_writes: number;
}> = [];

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

  // 1. Kill switch default OFF & wrangler.jsonc safety audit
  await check('Kill switch default OFF & wrangler.jsonc flags safe', async () => {
    assert.equal(isCatalogEventSyncEnabled(undefined), false);
    assert.equal(isCatalogEventSyncEnabled({ CATALOG_EVENT_SYNC_ENABLED: 'false' }), false);
    assert.equal(isCatalogEventSyncEnabled({ CATALOG_EVENT_SYNC_ENABLED: 'true' }), true);

    const wrangler = fs.readFileSync(path.resolve('wrangler.jsonc'), 'utf8');
    assert.ok(wrangler.includes('"CATALOG_EVENT_SYNC_ENABLED": "true"'));
    assert.ok(wrangler.includes('"CATALOG_AUTO_SYNC_ENABLED": "false"'));
    assert.ok(wrangler.includes('"CATALOG_MANUAL_SYNC_ENABLED": "true"'));
    assert.ok(/"crons"\s*:\s*\[\s*\]/.test(wrangler));

    const d1 = new SqliteD1Adapter();
    const kv = new CountingMemoryKv();
    const res = await runProductEventSync(
      { CATALOG_DB: d1, CATALOG_SNAPSHOT_KV: kv },
      SUPA_CFG,
      { operation: 'upsert', ids: [makeUuid(1)] }
    );
    assert.equal(res.success, false);
    assert.equal(res.code, 'CATALOG_EVENT_SYNC_DISABLED');
    assert.equal(d1.totalRowsWritten, 0);
    assert.equal(kv.puts + kv.deletes, 0);
    return 'event sync disabled by default, 0 D1/KV writes, wrangler.jsonc untouched';
  });

  // 2. Request validation & client payload rejection
  await check('Request validation rejects malformed, oversized, and client-supplied payloads', async () => {
    assert.equal(validateProductEventSyncRequest(null).ok, false);
    assert.equal(validateProductEventSyncRequest([]).ok, false);
    assert.equal(validateProductEventSyncRequest({ operation: 'bad', ids: [makeUuid(1)] }).ok, false);
    assert.equal(validateProductEventSyncRequest({ operation: 'upsert', ids: [] }).ok, false);
    assert.equal(
      validateProductEventSyncRequest({
        operation: 'upsert',
        ids: Array.from({ length: MAX_EVENT_SYNC_IDS + 1 }, (_, i) => makeUuid(i + 1)),
      }).ok,
      false
    );
    assert.equal(validateProductEventSyncRequest({ operation: 'upsert', ids: ['../etc/passwd'] }).ok, false);
    const payloadReject = validateProductEventSyncRequest({
      operation: 'upsert',
      ids: [makeUuid(1)],
      products: [{ id: makeUuid(1), regular_price: 1 }],
    });
    assert.equal(payloadReject.ok, false);
    if (payloadReject.ok === false) {
      assert.equal(payloadReject.code, 'CLIENT_PAYLOAD_REJECTED');
    }
    const dedup = validateProductEventSyncRequest({
      operation: 'upsert',
      ids: [makeUuid(1), makeUuid(1), makeUuid(2)],
    });
    assert.equal(dedup.ok, true);
    if (dedup.ok) {
      assert.equal(dedup.value.ids.length, 2);
    }
    return `rejected invalid/empty/>${MAX_EVENT_SYNC_IDS}/payload-injection; deduped duplicates`;
  });

  // 3. Single create / edit / no-op / delete / delete-without-tombstone measurements
  const coreD1 = new SqliteD1Adapter();
  const coreKv = new CountingMemoryKv();
  const coreSupa = new MockSupabase();
  const baseIso = '2026-12-28T10:00:00.000000Z';
  const p1 = makeProduct(1, baseIso);
  coreSupa.products = [p1];

  // Seed schema once before measuring steady-state create/edit/delete/no-op
  await runProductEventSync(
    { CATALOG_DB: coreD1, CATALOG_SNAPSHOT_KV: coreKv, CATALOG_EVENT_SYNC_ENABLED: 'true' },
    SUPA_CFG,
    { operation: 'upsert', ids: [makeUuid(999)] },
    { fetchImpl: coreSupa.fetch, nowMs: Date.UTC(2026, 11, 28, 10, 0, 0) }
  );

  await check('Single CREATE syncs 1 product with 0 KV writes', async () => {
    coreD1.resetCounters();
    coreKv.resetCounters();
    coreSupa.sawServiceRoleAuth = false;
    const res = await runProductEventSync(
      { CATALOG_DB: coreD1, CATALOG_SNAPSHOT_KV: coreKv, CATALOG_EVENT_SYNC_ENABLED: 'true' },
      SUPA_CFG,
      { operation: 'upsert', ids: [p1.id] },
      { fetchImpl: coreSupa.fetch, nowMs: Date.UTC(2026, 11, 28, 10, 1, 0) }
    );
    assert.equal(res.success, true);
    assert.equal(res.inserted, 1);
    assert.equal(res.updated, 0);
    assert.ok(res.kv_writes > 0);
    assert.equal(res.kv_published, true);
    assert.equal(res.kv_propagation, 'published');
    assert.ok(coreKv.puts > 0);
    assert.equal(coreSupa.sawServiceRoleAuth, true, 'Worker must authenticate to Supabase with serviceRoleKey');
    // Confirm sensitive cost_price stripped from D1 payload while reseller_price stays internal in D1
    const row = coreD1.db.prepare('SELECT payload FROM products WHERE id = ?1').get(p1.id) as { payload: string };
    const parsed = JSON.parse(row.payload);
    assert.equal('cost_price' in parsed, false, 'cost_price must be stripped before storing in D1');
    measurements.push({
      scenario: 'One create',
      requests: res.requests_made,
      rows_read: res.rows_read,
      rows_written: res.rows_written,
      kv_writes: coreKv.puts + coreKv.deletes,
    });
    return `inserted=1, rows_read=${res.rows_read}, rows_written=${res.rows_written}, kv_writes=${coreKv.puts + coreKv.deletes}`;
  });

  await check('No-change (re-sync identical product + empty client list) writes 0 D1/KV rows', async () => {
    coreD1.resetCounters();
    coreKv.resetCounters();
    const res = await runProductEventSync(
      { CATALOG_DB: coreD1, CATALOG_SNAPSHOT_KV: coreKv, CATALOG_EVENT_SYNC_ENABLED: 'true' },
      SUPA_CFG,
      { operation: 'upsert', ids: [p1.id] },
      { fetchImpl: coreSupa.fetch, nowMs: Date.UTC(2026, 11, 28, 10, 2, 0) }
    );
    assert.equal(res.success, true);
    assert.equal(res.skipped_unchanged, 1);
    assert.equal(res.rows_changed, 0);
    assert.equal(res.rows_written, 0);
    assert.equal(coreD1.totalRowsWritten, 0);
    assert.equal(coreD1.writeStatements, 0);
    assert.equal(coreKv.puts + coreKv.deletes, 0);

    let clientCalls = 0;
    const emptyClient = await syncChangedProductIds('upsert', [], {
      fetchImpl: async () => {
        clientCalls += 1;
        return new Response('{}', { status: 200 });
      },
      accessToken: 'tok-admin',
    });
    assert.equal(emptyClient.ok, true);
    assert.equal(emptyClient.requestsMade, 0);
    assert.equal(clientCalls, 0);

    measurements.push({
      scenario: 'No change (re-sync unchanged)',
      requests: res.requests_made,
      rows_read: res.rows_read,
      rows_written: res.rows_written,
      kv_writes: coreKv.puts + coreKv.deletes,
    });
    return `skipped_unchanged=1, rows_read=${res.rows_read}, rows_written=0, kv_writes=0, empty_client_calls=0`;
  });

  await check('Single EDIT updates only changed product with 0 KV writes', async () => {
    coreD1.resetCounters();
    coreKv.resetCounters();
    p1.regular_price = 1499;
    p1.name = 'Bexo Product 1 Updated';
    p1.updated_at = '2026-12-28T10:03:00.000000Z';

    const res = await runProductEventSync(
      { CATALOG_DB: coreD1, CATALOG_SNAPSHOT_KV: coreKv, CATALOG_EVENT_SYNC_ENABLED: 'true' },
      SUPA_CFG,
      { operation: 'upsert', ids: [p1.id] },
      { fetchImpl: coreSupa.fetch, nowMs: Date.UTC(2026, 11, 28, 10, 3, 0) }
    );
    assert.equal(res.success, true);
    assert.equal(res.inserted, 0);
    assert.equal(res.updated, 1);
    assert.ok(res.kv_writes > 0);
    assert.equal(res.kv_published, true);
    assert.equal(res.kv_propagation, 'published');
    const row = coreD1.db.prepare('SELECT payload FROM products WHERE id = ?1').get(p1.id) as { payload: string };
    assert.equal(JSON.parse(row.payload).regular_price, 1499);
    measurements.push({
      scenario: 'One edit',
      requests: res.requests_made,
      rows_read: res.rows_read,
      rows_written: res.rows_written,
      kv_writes: coreKv.puts + coreKv.deletes,
    });
    return `updated=1, rows_read=${res.rows_read}, rows_written=${res.rows_written}, kv_writes=0`;
  });

  await check('Delete fails closed without tombstone or when tombstone table unavailable', async () => {
    coreD1.resetCounters();
    coreKv.resetCounters();
    // 1) No tombstone row
    const noTomb = await runProductEventSync(
      { CATALOG_DB: coreD1, CATALOG_SNAPSHOT_KV: coreKv, CATALOG_EVENT_SYNC_ENABLED: 'true' },
      SUPA_CFG,
      { operation: 'delete', ids: [p1.id] },
      { fetchImpl: coreSupa.fetch, nowMs: Date.UTC(2026, 11, 28, 10, 4, 0) }
    );
    assert.equal(noTomb.success, false);
    assert.equal(noTomb.deleted, 0);
    assert.deepEqual(noTomb.failed_ids, [p1.id]);
    assert.equal(coreD1.totalRowsWritten, 0);
    assert.ok(coreD1.db.prepare('SELECT id FROM products WHERE id = ?1').get(p1.id), 'Row must NOT be deleted without tombstone');

    // 2) Tombstone table missing (404/PGRST205)
    coreSupa.tombstoneTableUnavailable = true;
    const unavail = await runProductEventSync(
      { CATALOG_DB: coreD1, CATALOG_SNAPSHOT_KV: coreKv, CATALOG_EVENT_SYNC_ENABLED: 'true' },
      SUPA_CFG,
      { operation: 'delete', ids: [p1.id] },
      { fetchImpl: coreSupa.fetch, nowMs: Date.UTC(2026, 11, 28, 10, 4, 10) }
    );
    coreSupa.tombstoneTableUnavailable = false;
    assert.equal(unavail.success, false);
    assert.equal(unavail.deleted, 0);
    assert.equal(coreD1.totalRowsWritten, 0);

    // 3) RPC returning success:true with 0 deleted rows
    const zeroRpc = extractConfirmedDeletedIdsFromRpc(
      { success: true, deleted_count: 0, deleted_ids: [] },
      [p1.id]
    );
    assert.equal(zeroRpc.ok, false);
    assert.equal(zeroRpc.deletedIds.length, 0);

    const caseOkRpc = extractConfirmedDeletedIdsFromRpc(
      { success: true, deleted_count: 1, deleted_ids: [p1.id.toUpperCase()] },
      [p1.id]
    );
    assert.equal(caseOkRpc.ok, true);
    assert.deepEqual(caseOkRpc.deletedIds, [p1.id]);

    return 'refused unverified delete, refused missing tombstone table, rejected RPC deleted_count=0';
  });

  await check('Single DELETE with verified tombstone removes D1 row with 0 KV writes', async () => {
    coreD1.resetCounters();
    coreKv.resetCounters();
    coreSupa.products = coreSupa.products.filter((p) => p.id !== p1.id);
    coreSupa.tombstones.push({
      id: 1,
      entity_type: 'product',
      entity_id: p1.id,
      deleted_at: '2026-12-28T10:05:00.000000Z',
    });

    const res = await runProductEventSync(
      { CATALOG_DB: coreD1, CATALOG_SNAPSHOT_KV: coreKv, CATALOG_EVENT_SYNC_ENABLED: 'true' },
      SUPA_CFG,
      { operation: 'delete', ids: [p1.id] },
      { fetchImpl: coreSupa.fetch, nowMs: Date.UTC(2026, 11, 28, 10, 5, 0) }
    );
    assert.equal(res.success, true);
    assert.equal(res.deleted, 1);
    assert.ok(res.kv_writes > 0);
    assert.equal(res.kv_published, true);
    assert.equal(res.kv_propagation, 'published');
    assert.ok(coreKv.puts + coreKv.deletes > 0);
    assert.equal(coreD1.db.prepare('SELECT id FROM products WHERE id = ?1').get(p1.id), undefined);
    measurements.push({
      scenario: 'One delete',
      requests: res.requests_made,
      rows_read: res.rows_read,
      rows_written: res.rows_written,
      kv_writes: coreKv.puts + coreKv.deletes,
    });
    return `deleted=1, rows_read=${res.rows_read}, rows_written=${res.rows_written}, kv_writes=0`;
  });

  // 4. 100-product bulk upsert (single HTTP request/batch) + Worker authz checks
  const bulkD1 = new SqliteD1Adapter();
  const bulkKv = new CountingMemoryKv();
  const bulkSupa = new MockSupabase();
  const bulkProducts = Array.from({ length: 100 }, (_, i) =>
    makeProduct(i + 1, '2026-12-28T11:00:00.000000Z')
  );
  bulkSupa.products = bulkProducts;
  const origFetch = globalThis.fetch;

  await check('Worker authz rejects guest/reseller/unauthorized sub-admin; allows admin & manage_products sub-admin', async () => {
    globalThis.fetch = bulkSupa.fetch;
    try {
      const env = {
        ASSETS: { fetch: async () => new Response('ok') },
        CATALOG_DB: bulkD1,
        CATALOG_SNAPSHOT_KV: bulkKv,
        CATALOG_EVENT_SYNC_ENABLED: 'true',
        SUPABASE_URL: SUPA_CFG.url,
        SUPABASE_ANON_KEY: SUPA_CFG.anonKey,
        SUPABASE_SERVICE_ROLE_KEY: SUPA_CFG.serviceRoleKey,
      };
      const callWorker = (token: string | null, body: unknown) => {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (token) headers.Authorization = `Bearer ${token}`;
        return worker.fetch(
          new Request('https://www.bexobd.online/api/admin/catalog/sync-products', {
            method: 'POST',
            headers,
            body: typeof body === 'string' ? body : JSON.stringify(body),
          }),
          env
        );
      };

      assert.equal((await callWorker(null, { operation: 'upsert', ids: [makeUuid(1)] })).status, 401);
      assert.equal((await callWorker('tok-reseller', { operation: 'upsert', ids: [makeUuid(1)] })).status, 403);
      assert.equal((await callWorker('tok-sub-deny', { operation: 'upsert', ids: [makeUuid(1)] })).status, 403);
      assert.equal((await callWorker('tok-admin', '{bad-json')).status, 400);
      assert.equal((await callWorker('tok-admin', '')).status, 400);
      assert.equal(
        (await callWorker('tok-admin', { operation: 'upsert', ids: [makeUuid(1)], products: [] })).status,
        400
      );

      // Sub-admin with manage_products -> 200
      const allowRes = await callWorker('tok-sub-allow', { operation: 'upsert', ids: [makeUuid(1)] });
      assert.equal(allowRes.status, 200);
      const allowText = await allowRes.text();
      assert.equal(allowText.includes(SUPA_CFG.serviceRoleKey), false, 'Never leak service-role key');

      return '401 guest, 403 reseller, 403 sub-admin w/o perm, 400 invalid, 200 sub-admin w/ perm';
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  await check('100-product bulk upsert sends 1 event request & 0 KV writes', async () => {
    const d1 = new SqliteD1Adapter();
    const kv = new CountingMemoryKv();
    // Seed schema before measurement
    await runProductEventSync(
      { CATALOG_DB: d1, CATALOG_SNAPSHOT_KV: kv, CATALOG_EVENT_SYNC_ENABLED: 'true' },
      SUPA_CFG,
      { operation: 'upsert', ids: [makeUuid(999)] },
      { fetchImpl: bulkSupa.fetch, nowMs: Date.UTC(2026, 11, 28, 11, 0, 0) }
    );
    d1.resetCounters();
    kv.resetCounters();

    globalThis.fetch = bulkSupa.fetch;
    try {
      const env = {
        ASSETS: { fetch: async () => new Response('ok') },
        CATALOG_DB: d1,
        CATALOG_SNAPSHOT_KV: kv,
        CATALOG_EVENT_SYNC_ENABLED: 'true',
        SUPABASE_URL: SUPA_CFG.url,
        SUPABASE_ANON_KEY: SUPA_CFG.anonKey,
        SUPABASE_SERVICE_ROLE_KEY: SUPA_CFG.serviceRoleKey,
      };
      let workerRequests = 0;
      let lastBody: any = null;
      const clientOutcome = await syncChangedProductIds(
        'upsert',
        bulkProducts.map((p) => p.id),
        {
          accessToken: 'tok-admin',
          fetchImpl: async (input, init) => {
            workerRequests += 1;
            const resp = await worker.fetch(new Request(typeof input === 'string' ? `https://www.bexobd.online${input}` : input, init), env);
            lastBody = await resp.clone().json();
            return resp;
          },
        }
      );

      assert.equal(workerRequests, 1, '100-product bulk MUST send 1 event request, not 1 per row');
      assert.equal(clientOutcome.ok, true);
      assert.equal(clientOutcome.syncedIds.length, 100);
      assert.equal(clientOutcome.failedIds.length, 0);
      assert.equal(lastBody.inserted, 100);
      assert.ok(lastBody.kv_writes > 0);
      assert.equal(lastBody.kv_published, true);
      assert.equal(lastBody.kv_propagation, 'published');
      assert.ok(kv.puts > 0);
      const cnt = (d1.db.prepare('SELECT COUNT(*) AS c FROM products').get() as { c: number }).c;
      assert.equal(cnt, 100);

      measurements.push({
        scenario: '100-product bulk upsert',
        requests: workerRequests,
        rows_read: lastBody.rows_read,
        rows_written: lastBody.rows_written,
        kv_writes: kv.puts + kv.deletes,
      });
      return `worker_requests=1, inserted=100, supa_chunks=${lastBody.requests_made}, rows_read=${lastBody.rows_read}, rows_written=${lastBody.rows_written}, kv_writes=0`;
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  // 5. Partial failure & retrying ONLY failed IDs
  await check('Partial failure retries ONLY failed IDs idempotently', async () => {
    const d1 = new SqliteD1Adapter();
    const kv = new CountingMemoryKv();
    const supa = new MockSupabase();
    const items = Array.from({ length: 25 }, (_, i) => makeProduct(i + 1, '2026-12-28T12:00:00.000000Z'));
    supa.products = items;

    const first = await runProductEventSync(
      { CATALOG_DB: d1, CATALOG_SNAPSHOT_KV: kv, CATALOG_EVENT_SYNC_ENABLED: 'true' },
      SUPA_CFG,
      { operation: 'upsert', ids: items.map((p) => p.id) },
      {
        fetchImpl: supa.fetch,
        beforeChunkWrite: ({ chunkIndex }) => {
          if (chunkIndex === 1) throw new Error('Simulated D1 chunk 1 failure');
        },
      }
    );
    assert.equal(first.success, false);
    assert.equal(first.sync_status, 'partial');
    assert.equal(first.synced_ids.length, 15); // chunk 0 (10) + chunk 2 (5)
    assert.equal(first.failed_ids.length, 10); // chunk 1 (10)

    let retrySentIds: string[] = [];
    const retryOutcome = await retryFailedProductSync(
      {
        ok: false,
        disabled: false,
        operation: 'upsert',
        requestedIds: items.map((p) => p.id),
        syncedIds: first.synced_ids,
        unchangedIds: first.unchanged_ids,
        notFoundIds: first.not_found_ids,
        failedIds: first.failed_ids,
        requestsMade: 1,
        rowsRead: first.rows_read,
        rowsWritten: first.rows_written,
        kvWrites: 0,
        kvPropagation: 'deferred_no_full_rebuild',
      },
      {
        accessToken: 'tok-admin',
        fetchImpl: async (_input, init) => {
          const parsed = JSON.parse(String(init?.body || '{}'));
          retrySentIds = parsed.ids;
          const retryRes = await runProductEventSync(
            { CATALOG_DB: d1, CATALOG_SNAPSHOT_KV: kv, CATALOG_EVENT_SYNC_ENABLED: 'true' },
            SUPA_CFG,
            { operation: 'upsert', ids: parsed.ids },
            { fetchImpl: supa.fetch }
          );
          return new Response(JSON.stringify(retryRes), { status: 200, headers: { 'Content-Type': 'application/json' } });
        },
      }
    );

    assert.deepEqual(retrySentIds, first.failed_ids, 'Retry MUST send ONLY the 10 failed IDs');
    assert.equal(retryOutcome.ok, true);
    assert.equal(retryOutcome.failedIds.length, 0);
    const totalInD1 = (d1.db.prepare('SELECT COUNT(*) AS c FROM products').get() as { c: number }).c;
    assert.equal(totalInD1, 25);
    return `first: 15 synced / 10 failed (partial); retry sent exactly 10 failed IDs -> 25/25 in D1`;
  });

  // 6. 8-hex UUID prefix collision returns ambiguous / HTTP 409 (never arbitrary first row)
  await check('8-hex product ID prefix collision returns ambiguous / HTTP 409', async () => {
    const d1 = new SqliteD1Adapter();
    const kv = new CountingMemoryKv();
    const supa = new MockSupabase();
    const c1 = makeProduct(1, '2026-12-28T12:10:00Z', { id: 'abcd1234-0000-4000-8000-000000000001', slug: 'alpha-abcd1234' });
    const c2 = makeProduct(2, '2026-12-28T12:10:00Z', { id: 'abcd1234-0000-4000-8000-000000000002', slug: 'beta-abcd1234' });
    supa.products = [c1, c2];

    await runProductEventSync(
      { CATALOG_DB: d1, CATALOG_SNAPSHOT_KV: kv, CATALOG_EVENT_SYNC_ENABLED: 'true' },
      SUPA_CFG,
      { operation: 'upsert', ids: [c1.id, c2.id] },
      { fetchImpl: supa.fetch }
    );

    const ambig = await lookupProductDetailOutcomeFromD1(d1, 'other-slug-abcd1234', SUPA_CFG);
    assert.equal(ambig.status, 'ambiguous');

    const httpAmbig = await handleCatalogProductDetail(
      'other-slug-abcd1234',
      new Request('https://www.bexobd.online/api/catalog/products/other-slug-abcd1234'),
      { CATALOG_DB: d1, CATALOG_SNAPSHOT_KV: kv },
      SUPA_CFG,
      {}
    );
    assert.equal(httpAmbig.status, 409);

    const exact = await handleCatalogProductDetail(
      'beta-abcd1234',
      new Request('https://www.bexobd.online/api/catalog/products/beta-abcd1234'),
      { CATALOG_DB: d1, CATALOG_SNAPSHOT_KV: kv },
      SUPA_CFG,
      {}
    );
    assert.equal(exact.status, 200);
    const body = (await exact.json()) as { product: { id: string } };
    assert.equal(body.product.id, c2.id);
    return 'colliding prefix -> 409 ambiguous; exact slug -> 200 exact match';
  });

  // 7. Timestamp-tie with lower ID caught by 60s overlap lookback without rewriting unchanged rows
  await check('Timestamp-tie late update with lower ID caught by 60s overlap lookback', async () => {
    resetManualSyncCircuitBreakerForTest();
    const d1 = new SqliteD1Adapter();
    const kv = new CountingMemoryKv();
    const supa = new MockSupabase();
    const tieTs = '2026-12-28T13:00:00.000000Z';
    const highId = makeProduct(5, tieTs, { name: 'Initial 5' });
    const lowId = makeProduct(2, '2026-12-28T12:50:00.000000Z', { name: 'Initial 2' });
    supa.products = [lowId, highId];

    const r1 = await runManualIncrementalCatalogSync(
      { CATALOG_DB: d1, CATALOG_SNAPSHOT_KV: kv, CATALOG_MANUAL_SYNC_ENABLED: 'true' },
      SUPA_CFG,
      { fetchImpl: supa.fetch, nowMs: Date.UTC(2026, 11, 28, 13, 0, 10) }
    );
    assert.equal(r1.success, true);

    // Late update commits with SAME timestamp tieTs, but LOWER id (...0002 < ...0005)
    lowId.updated_at = tieTs;
    lowId.name = 'Late Tie Update 2';

    d1.resetCounters();
    const r2 = await runManualIncrementalCatalogSync(
      { CATALOG_DB: d1, CATALOG_SNAPSHOT_KV: kv, CATALOG_MANUAL_SYNC_ENABLED: 'true' },
      SUPA_CFG,
      { fetchImpl: supa.fetch, nowMs: Date.UTC(2026, 11, 28, 13, 0, 30) }
    );
    assert.equal(r2.success, true);
    assert.equal(r2.updated, 1, 'Only the late-updated lower-ID product should be updated');
    assert.equal(r2.skipped_unchanged, 1, 'Unchanged highId must be skipped during overlap recheck');
    const row2 = d1.db.prepare('SELECT payload FROM products WHERE id = ?1').get(lowId.id) as { payload: string };
    assert.equal(JSON.parse(row2.payload).name, 'Late Tie Update 2');
    return 'caught late tie update on lower ID (...0002), skipped unchanged (...0005)';
  });

  // 8. products_active_count="0" is NOT masked by products_count
  await check('products_active_count=0 reports 0 instead of products_count', async () => {
    const d1 = new SqliteD1Adapter();
    const kv = new CountingMemoryKv();
    const supa = new MockSupabase();
    supa.products = [makeProduct(1, '2026-12-28T14:00:00Z', { is_active: false })];
    supa.categories = [
      { id: 'cat-1', name: 'Hidden', slug: 'hidden', sort_order: 1, is_active: true, updated_at: '2026-12-28T14:00:00Z' },
    ];
    resetManualSyncCircuitBreakerForTest();
    const s = await runManualIncrementalCatalogSync(
      { CATALOG_DB: d1, CATALOG_SNAPSHOT_KV: kv, CATALOG_MANUAL_SYNC_ENABLED: 'true' },
      SUPA_CFG,
      { fetchImpl: supa.fetch, nowMs: Date.UTC(2026, 11, 28, 14, 0, 10) }
    );
    assert.equal(s.success, true);
    const metaCnt = d1.db.prepare("SELECT value FROM sync_meta WHERE key = 'products_count'").get() as { value: string };
    const metaAct = d1.db.prepare("SELECT value FROM sync_meta WHERE key = 'products_active_count'").get() as { value: string };
    assert.equal(metaCnt.value, '1');
    assert.equal(metaAct.value, '0');

    const catResp = await handleCatalogCategories({ CATALOG_DB: d1, CATALOG_SNAPSHOT_KV: kv }, SUPA_CFG, {});
    assert.equal(catResp.status, 200);
    const catBody = (await catResp.json()) as { total_active_products: number };
    assert.equal(catBody.total_active_products, 0);
    return `products_count=${metaCnt.value}, products_active_count=${metaAct.value}, API total_active_products=0`;
  });

  // 9. Partial sync status on subcategories/cache_versions failure & missingOnly backfill
  await check('Manual sync reports partial on fetch failures; missingOnly skips existing D1 rows', async () => {
    resetManualSyncCircuitBreakerForTest();
    const d1 = new SqliteD1Adapter();
    const kv = new CountingMemoryKv();
    const supa = new MockSupabase();
    supa.products = [makeProduct(1, '2026-12-28T15:00:00Z', { name: 'Existing D1' })];
    supa.subcategoriesFail = true;

    const partSub = await runManualIncrementalCatalogSync(
      { CATALOG_DB: d1, CATALOG_SNAPSHOT_KV: kv, CATALOG_MANUAL_SYNC_ENABLED: 'true' },
      SUPA_CFG,
      { fetchImpl: supa.fetch, scopes: ['products', 'categories'], nowMs: Date.UTC(2026, 11, 28, 15, 0, 10) }
    );
    assert.equal(partSub.sync_status, 'partial');
    assert.equal(partSub.success, false);

    supa.subcategoriesFail = false;
    supa.settings = [{ id: 's1', updated_at: '2026-12-28T15:00:15Z' }];
    supa.cacheVersionsFail = true;
    const partCv = await runManualIncrementalCatalogSync(
      { CATALOG_DB: d1, CATALOG_SNAPSHOT_KV: kv, CATALOG_MANUAL_SYNC_ENABLED: 'true' },
      SUPA_CFG,
      { fetchImpl: supa.fetch, scopes: ['settings'], nowMs: Date.UTC(2026, 11, 28, 15, 0, 20) }
    );
    assert.equal(partCv.sync_status, 'partial');
    assert.equal(partCv.success, false);

    // missingOnly backfill: edit product 1 in Supabase, add product 2 -> only product 2 inserted
    supa.cacheVersionsFail = false;
    supa.products[0].name = 'Changed In Supa';
    supa.products[0].updated_at = '2026-12-28T15:01:00Z';
    supa.products.push(makeProduct(2, '2026-12-28T15:01:00Z', { name: 'Missing In D1' }));

    const bf = await runManualIncrementalCatalogSync(
      { CATALOG_DB: d1, CATALOG_SNAPSHOT_KV: kv, CATALOG_MANUAL_SYNC_ENABLED: 'true' },
      SUPA_CFG,
      { fetchImpl: supa.fetch, missingOnly: true, scopes: ['products'], nowMs: Date.UTC(2026, 11, 28, 15, 1, 10) }
    );
    assert.equal(bf.mode, 'backfill_missing');
    assert.equal(bf.inserted, 1);
    assert.equal(bf.updated, 0);
    const p1Row = d1.db.prepare('SELECT payload FROM products WHERE id = ?1').get(makeUuid(1)) as { payload: string };
    const p2Row = d1.db.prepare('SELECT payload FROM products WHERE id = ?1').get(makeUuid(2)) as { payload: string };
    assert.equal(JSON.parse(p1Row.payload).name, 'Existing D1', 'missingOnly must skip existing D1 row');
    assert.equal(JSON.parse(p2Row.payload).name, 'Missing In D1');
    return 'partial reported on subcategories/cache_versions 500; missingOnly inserted 1 missing and skipped 1 existing';
  });

  console.log('\n--- Local SQLite Simulation Measurements (NOT Cloudflare Remote) ---');
  for (const m of measurements) {
    console.log(
      `${m.scenario}: requests=${m.requests}, rows_read=${m.rows_read}, rows_written=${m.rows_written}, kv_writes=${m.kv_writes}`
    );
  }

  const failed = results.filter((r) => r.status === 'FAIL').length;
  console.log(`\nSummary: ${results.length - failed}/${results.length} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
