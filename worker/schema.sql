-- ==============================================================================
-- Cloudflare D1 Catalog Database Schema (bexobd-catalog)
-- Database ID: f3d261e8-2fa9-494d-b2e7-4f75da6c7c21
-- High-Performance Indexed Catalog Store for BexoBD Storefront & Media Proxy
-- ==============================================================================

-- 1. Products Table & Composite Indexes
CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  slug TEXT,
  code_lower TEXT,
  category_id TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT,
  payload TEXT NOT NULL
);

-- Primary composite index for storefront snapshot query (covers WHERE is_active=1 ORDER BY sort_order DESC, id ASC)
CREATE INDEX IF NOT EXISTS idx_products_active_sort_id ON products (is_active, sort_order DESC, id ASC);

-- Phase 5: Selective partial indexes for on-demand product detail & media lookups by slug/code (0 full-snapshot scan)
CREATE INDEX IF NOT EXISTS idx_products_lookup_slug_p5 ON products (slug) WHERE slug IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_products_lookup_code_p5 ON products (code_lower) WHERE code_lower IS NOT NULL;

-- Note: Old unused indexes removed in Phase 3 stay dropped; UUID & 8-char prefix lookups use PK sqlite_autoindex_products_1.

-- 2. Categories & Subcategories Table & Indexes
CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  slug TEXT,
  main_id TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT,
  payload TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_categories_kind_sort ON categories (kind, sort_order ASC);
CREATE INDEX IF NOT EXISTS idx_categories_active_sort ON categories (is_active, sort_order ASC);

-- 3. Banners Table
CREATE TABLE IF NOT EXISTS banners (
  id TEXT PRIMARY KEY,
  order_index INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT,
  payload TEXT NOT NULL
);

-- 4. Public Video & Cache Settings Table
CREATE TABLE IF NOT EXISTS public_settings (
  key TEXT PRIMARY KEY,
  payload TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- 5. Sync Meta Table (cursors, daily write guard, per-table sync timestamps)
CREATE TABLE IF NOT EXISTS sync_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- 6. Sync State Table (precomputed catalog summary, active totals, category product counts)
CREATE TABLE IF NOT EXISTS sync_state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- 7. Distributed Sync Lease Lock Table (one sync at a time across all Worker isolates)
CREATE TABLE IF NOT EXISTS sync_locks (
  lock_name TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  acquired_at TEXT NOT NULL,
  heartbeat_at TEXT NOT NULL,
  expires_at_ms INTEGER NOT NULL
);
