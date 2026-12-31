# BexoBD Phases 1–5 Production Deployment & Architecture Final Report

**Report Mode:** Final report only (`final-report.md`). No code or SQL files were modified.  
**Deployment Mode:** Direct push to `main` (no feature branches) under **OWNER OVERRIDE**.  
**Workspace Verification Note:** This workspace does not contain a `.git` directory (`fatal: not a git repository`) and has no live Supabase or Cloudflare API/CLI/dashboard access (see `result-cloudflare.md`). Commit hashes, Cloudflare deployment IDs, SQL apply outcomes, and duplicate-audit counts below reflect the exact facts supplied by the owner; repository file paths, schemas, RPCs, bindings, and configuration values were verified directly from workspace files. Anything not directly observed is marked **`UNKNOWN`**.

---

## 1. Commits Phases 1–5 (Direct `main`, No Branches)

| Phase | Branch | Commit Hash | Cloudflare Deployment ID | Supabase SQL Status | Cloudflare D1 SQL Status | Observed / Reported Facts |
|---|---|---|---|---|---|---|
| **Phase 1** | `main` (direct) | `0a7daf9` | `CF25105d54` | **Success** | N/A | Order integrity (`create_order_secure`, `compute_delivery_charge_server`, `create_wallet_transaction_atomic`), active account check (`is_active_account`), direct `orders`/`order_items` `INSERT` revoke, `products` column-level `SELECT` restriction excluding `cost_price` & `reseller_price`, `get_reseller_prices_secure`, `get_admin_product_detail_secure`. |
| **Phase 2** | `main` (direct) | `99c7a70` | `CF06052e47` | **Success** | N/A | Atomic SKU & `sort_order` allocators (`product_counters`, `allocate_product_sku_batch`, `allocate_product_sort_order_batch`) and `bulk_import_products_atomic`. Duplicate SKU audit found **40 duplicate code groups / 264 affected products** (no `UNIQUE` constraint added on `products.code`). |
| **Phase 3** | `main` (direct) | `bbe978e` | `CFbb4297ee` | **Success** | **Success** | Delete tombstones (`catalog_delete_tombstones`), delete RPCs (`delete_products_with_tombstone`, `delete_category_with_tombstone`), keyset index `idx_products_updated_at_id`; D1 `sync_locks` & unused index cleanup. `CATALOG_MANUAL_SYNC_ENABLED` default `"false"`; `CATALOG_AUTO_SYNC_ENABLED` `"false"`; `triggers.crons: []`. |
| **Phase 4** | `main` (direct) | `5f775d4` | `CFe5e0f499` | **Success** | **Success** (`rate_limits`) | Durable import jobs (`product_import_jobs`, `product_import_job_rows`), granular `sub_admin_permissions`, `admin_email_history`, append-only `admin_activity_logs`, `is_active_sub_admin()`, D1 `rate_limits`, strict Turnstile verification. Turnstile keys set; **production widget render NOT TESTED** (blocked by signed-in redirect). |
| **Phase 5** | `main` (direct) | `89c4d49` | `CF0bf3c58c` | **Success** (indexes) | **Success** (indexes) | Scale keyset cursor indexes on Supabase (`products`, `profiles`, `withdrawals`, `orders`) and D1 `code_lower` column + partial lookup indexes (`idx_products_lookup_slug_p5`, `idx_products_lookup_code_p5`) for selective single-product detail/media lookup. |

**Unseen Git / Deployment Metadata (`UNKNOWN`):**
- Commit messages, commit timestamps, and diff stats for `0a7daf9`, `99c7a70`, `bbe978e`, `5f775d4`, and `89c4d49`: **`UNKNOWN`** (`.git` absent in workspace).
- Live Cloudflare Worker deployed version timestamps, D1 row counts/sizes, and KV key counts: **`UNKNOWN`** (no `wrangler` / Cloudflare API access).

---

## 2. Final Architecture (Mermaid)

Verified from `wrangler.jsonc`, `worker/index.ts`, `worker/catalogAndMedia.ts`, `worker/manualCatalogSync.ts`, `worker/rateLimit.ts`, `worker/postgrestCache.ts`, `worker/schema.sql`, `supabase/migrations/20261227_*`, and `supabase/migrations/20261228_*`:

```mermaid
flowchart TB
  User["Browser / Reseller / Admin SPA\n(React + Vite)\nVITE_TURNSTILE_SITE_KEY"]

  subgraph CF["Cloudflare Edge & Worker: dropshipping (./worker/index.ts)"]
    direction TB
    Assets["ASSETS Binding (./dist)\nSPA fallback: single-page-application"]
    EdgeCache["Cloudflare Cache API\n(caches.default)\n/api/catalog/*, /api/sb-read/*,\n/api/media/*, /cdn/images/*, /sitemap.xml"]
    WorkerAPI["Worker API Router\nrun_worker_first:\n/api/*, /cdn/images/*, /sitemap.xml, /robots.txt"]
    SyncCtrl["Sync & Cron Controls (OFF)\nCATALOG_AUTO_SYNC_ENABLED='false'\nCATALOG_MANUAL_SYNC_ENABLED='false'\ntriggers.crons=[]"]
    KV["Cloudflare KV: CATALOG_SNAPSHOT_KV\nID: 596f9c7b1de64e4ebc07cd3d4840055a\nChunked gzip snapshots (catalog/gen/*)\nPRIMARY + LAST_GOOD manifests\n(NO reseller_price / cost_price)"]
    D1["Cloudflare D1: CATALOG_DB (bexobd-catalog)\nID: f3d261e8-2fa9-494d-b2e7-4f75da6c7c21\n• products (+code_lower, slug/code partial indexes)\n• categories, banners, public_settings\n• sync_meta, sync_state, sync_locks\n• rate_limits (PK-only UPSERT)"]
  end

  subgraph SB["Supabase (Source of Truth: Postgres + Auth)"]
    direction TB
    SBAuth["Supabase Auth (/auth/v1/*)\nsignup, resend, otp, token, user"]
    SBRead["Public Tables & Column Grants\nproducts SELECT excludes cost_price & reseller_price\nKeyset indexes (Phase 5)"]
    SBRPC["SECURITY DEFINER RPCs\n• P1: create_order_secure, create_wallet_transaction_atomic,\n  get_reseller_prices_secure, get_admin_product_detail_secure\n• P2: allocate_product_sku_batch, allocate_product_sort_order_batch,\n  bulk_import_products_atomic\n• P3: delete_products_with_tombstone, delete_category_with_tombstone"]
    SBTables["Ops / Security / Audit Tables\n• P2: product_counters\n• P3: catalog_delete_tombstones\n• P4: product_import_jobs, product_import_job_rows,\n  sub_admin_permissions, admin_email_history, admin_activity_logs"]
  end

  subgraph EXT["External Verification & Messaging"]
    Turnstile["Cloudflare Turnstile\n/turnstile/v0/siteverify\n(fail-closed in prod)"]
    Resend["Resend Email API\n+ /api/webhooks/email"]
    Gemini["Gemini API\n(Visual Search & AI Support)"]
  end

  User -->|"Static / SPA"| Assets
  User -->|"GET /api/catalog/*, /cdn/images/*"| EdgeCache
  EdgeCache -->|"MISS"| WorkerAPI
  WorkerAPI -->|"Public snapshot read"| KV
  WorkerAPI -->|"Detail lookup (id/slug/code_lower)\n& reseller prices (service_role)"| D1
  WorkerAPI -->|"Anonymous PostgREST cache\n(/api/sb-read/*)"| SBRead

  User -->|"POST /api/auth/login, /register-otp, /contact"| WorkerAPI
  WorkerAPI -->|"1 PK write/req"| D1
  WorkerAPI -->|"Token verify"| Turnstile
  WorkerAPI -->|"Auth proxy"| SBAuth

  User -->|"Authenticated RPCs & Admin Ops\n(Orders, Wallet, Import, Delete, Logs)"| SBRPC
  SBRPC --> SBTables
  SBRPC --> SBRead

  WorkerAPI -.->|"GATED OFF (503)\nManual POST /api/admin/catalog/sync\nonly if MANUAL_SYNC_ENABLED=true"| SyncCtrl
  SyncCtrl -.->|"service_role keyset read"| SBRead
  SyncCtrl -.->|"Write D1 + verified KV gen"| D1
  SyncCtrl -.-> KV

  WorkerAPI -->|"/api/admin/email/send"| Resend
  WorkerAPI -->|"/api/products/visual-search\n/api/ai-support/*"| Gemini
```

*(Note: `server.ts` and `api/index.ts` also remain in the repository for Express / Vercel SSR/API runtime compatibility, sharing `worker/rateLimit.ts` and `shared/subAdminPermissions.ts`.)*

---

## 3. Every SQL File Apply Order with Rollback

### A. Phases 1–5 SQL Apply Order & Matching Rollbacks (Exact Repo Filenames)

| Order | Phase | Target | Action Type | SQL Filename | Matching Rollback Filename | Live Status |
|---:|---|---|---|---|---|---|
| 1 | P1 | Supabase | Audit (Read-only) | `supabase/migrations/20261227_phase1_audit_past_orders.sql` | *None (read-only `SELECT`)* | `UNKNOWN` |
| 2 | P1 | Supabase | Migration | `supabase/migrations/20261227_phase1_order_integrity_and_price_exposure.sql` | `supabase/migrations/20261227_phase1_order_integrity_and_price_exposure.rollback.sql` | **Applied (Success)** |
| 3 | P2 | Supabase | Audit (Read-only) | `supabase/migrations/20261227_phase2_audit_duplicate_codes.sql` | *None (read-only `SELECT`)* | **Applied (40 groups / 264 products)** |
| 4 | P2 | Supabase | Migration | `supabase/migrations/20261227_phase2_import_and_atomic_allocators.sql` | `supabase/migrations/20261227_phase2_import_and_atomic_allocators.rollback.sql` | **Applied (Success)** |
| 5 | P3 | Supabase | Audit (Read-only) | `supabase/migrations/20261227_phase3_audit_sync_prerequisites.sql` | *None (read-only `SELECT`)* | `UNKNOWN` |
| 6 | P3 | Supabase | Migration | `supabase/migrations/20261227_phase3_sync_tombstones_and_delete_rpcs.sql` | `supabase/migrations/20261227_phase3_sync_tombstones_and_delete_rpcs.rollback.sql` | **Applied (Success)** |
| 7 | P3 | Cloudflare D1 | Migration | `worker/migrations/20261227_phase3_d1_sync_and_indexes.sql` | `worker/migrations/20261227_phase3_d1_sync_and_indexes.rollback.sql` | **Applied (Success)** |
| 8 | P4 | Supabase | Audit (Read-only) | `supabase/migrations/20261227_phase4_audit_prerequisites.sql` | *None (read-only `SELECT`)* | `UNKNOWN` |
| 9 | P4 | Supabase | Migration | `supabase/migrations/20261227_phase4_durability_roles_logs.sql` | `supabase/migrations/20261227_phase4_durability_roles_logs.rollback.sql` | **Applied (Success)** |
| 10 | P4 | Cloudflare D1 | Migration | `worker/migrations/20261227_phase4_rate_limits.sql` | `worker/migrations/20261227_phase4_rate_limits.rollback.sql` | **Applied (Success)** |
| 11 | P5 | Supabase | Migration | `supabase/migrations/20261228_phase5_scale_cursor_indexes.sql` | `supabase/migrations/20261228_phase5_scale_cursor_indexes.rollback.sql` | **Applied (Success)** |
| 12 | P5 | Cloudflare D1 | Migration | `worker/migrations/20261228_phase5_product_detail_lookup.sql` | `worker/migrations/20261228_phase5_product_detail_lookup.rollback.sql` | **Applied (Success)** |

**Mandatory Rollback Sequence (only AFTER rolling back dependent application/Worker code):**
1. `worker/migrations/20261228_phase5_product_detail_lookup.rollback.sql`
2. `supabase/migrations/20261228_phase5_scale_cursor_indexes.rollback.sql`
3. `worker/migrations/20261227_phase4_rate_limits.rollback.sql`
4. `supabase/migrations/20261227_phase4_durability_roles_logs.rollback.sql` *(retains legacy `video_settings.admin_email_history_v1`; drops Phase 4 tables)*
5. `worker/migrations/20261227_phase3_d1_sync_and_indexes.rollback.sql`
6. `supabase/migrations/20261227_phase3_sync_tombstones_and_delete_rpcs.rollback.sql`
7. `supabase/migrations/20261227_phase2_import_and_atomic_allocators.rollback.sql`
8. `supabase/migrations/20261227_phase1_order_integrity_and_price_exposure.rollback.sql` *(restores legacy direct `INSERT` grants/policies and `products` table-level `SELECT`)*

### B. Other SQL Files Present in Repository (Pre-Phase-1 / Base / Setup / Manual)

These files exist in the repository outside the Phases 1–5 sequence. Live execution status in production is **`UNKNOWN`** unless explicitly noted in file comments; `docs/recovery.md` explicitly states **"Never run old setup SQL files under `supabase/` against production."**

- **Pre-Dec 27 Migrations (`supabase/migrations/`):**
  - `supabase/migrations/20261224_order_items_dedupe_rpc.sql` — *Rollback: none in repo (note: Phase 1 revokes `PUBLIC`/`anon`/`authenticated` execute on `insert_order_items_deduped(uuid, jsonb)`).*
  - `supabase/migrations/20261224_phase1_3_4_5_hardening.sql` — *File header states applied `2026-12-24`; rollback instructions embedded in lines 2 (`DROP INDEX` / `DROP CONSTRAINT` / `DROP POLICY`), no separate `.rollback.sql` file.*
  - `supabase/migrations/20261226_reseller_order_edit_cancel_rpc.sql` — *Rollback: none in repo.*
- **Worker / D1 Reference Schema:**
  - `worker/schema.sql` — *Cumulative D1 schema reference (base tables + Phase 3 `sync_locks` + Phase 5 `code_lower` and partial indexes); does not include `rate_limits`.*
  - `supabase/d1-catalog-schema.sql` — *Legacy D1 schema copy (`UNKNOWN` if synced with `worker/schema.sql`).*
- **Manual Docs SQL (`docs/`):**
  - `docs/ai_support_chats_manual.sql` *(no rollback file)*
  - `docs/sub_admin_notes_manual.sql` *(no rollback file)*
- **Legacy / Setup / Patch SQL (`supabase/*.sql`, 44 files total including `d1-catalog-schema.sql` — DO NOT re-run in production):**
  - `supabase/50k-architecture-optimizations.sql`, `supabase/add-change-notifications-system.sql`, `supabase/add-sales-count-to-products.sql`, `supabase/admin-egress-optimization.sql`, `supabase/admin-notifications-setup.sql`, `supabase/admin-setup.sql`, `supabase/ai-support-guest-nullable-migration.sql`, `supabase/ai-support-live-additive-migration.sql`, `supabase/api-integration-setup.sql`, `supabase/app-config-cache-version.sql`, `supabase/balance-statement-setup.sql`, `supabase/complete-database-setup.sql`, `supabase/diagnostic-readonly-audit.sql`, `supabase/email-webhook-events-migration.sql`, `supabase/fix-categories-products-sync.sql`, `supabase/fix-email-change-sync.sql`, `supabase/fix-reload-and-permissions.sql`, `supabase/fix-remaining-audit-issues.sql`, `supabase/fix-search-and-missing-rpcs.sql`, `supabase/fix-visual-recharge-withdraw.sql`, `supabase/invoice-verification-rpc.sql`, `supabase/mobile-recharge-setup.sql`, `supabase/notifications-step-02-backup-and-drop.sql`, `supabase/notifications-step-03-rebuild.sql`, `supabase/orders-setup.sql`, `supabase/payout-accounts-setup.sql`, `supabase/phase1-rls-hardening.sql`, `supabase/products-setup.sql`, `supabase/profile-redesign-setup.sql`, `supabase/push-retry-tracking.sql`, `supabase/referral-system-setup.sql`, `supabase/registration-limits-setup.sql`, `supabase/registration-on-ip-limit-off-migration.sql`, `supabase/review-fix-push-and-admin-rpcs.sql`, `supabase/security-and-system-hardening.sql`, `supabase/setup.sql`, `supabase/support-setup.sql`, `supabase/sync-logs-setup.sql`, `supabase/user-notifications-setup.sql`, `supabase/verify-after-migration.sql`, `supabase/video-payment-setup.sql`, `supabase/webauthn-passkey-migration.sql`, `supabase/withdrawals-setup.sql`. *(No standalone `.rollback.sql` files exist for these 44 files.)*

---

## 4. Code / SQL Deploy Order

All 5 phases have already been applied directly to `main` and production under OWNER OVERRIDE. Below is the **recorded deployment sequence** alongside the **strict dependency order** required if replaying or rolling back:

1. **Pre-flight Secret Check (`result-cloudflare.md`):** Confirm `SUPABASE_SERVICE_ROLE_KEY` is set as a Worker secret on `dropshipping` before Phase 1 column-level `REVOKE` on `public.products` (otherwise D1 sync/reseller-price fetches fail).
2. **Phase 1 (`0a7daf9` / `CF25105d54`):**
   - Deploy compatible client/Worker code calling `create_order_secure`, `create_wallet_transaction_atomic`, `get_reseller_prices_secure`, and `get_admin_product_detail_secure` (client code must not rely on direct `orders`/`order_items` `INSERT` or `products.cost_price`/`reseller_price` `SELECT`).
   - Optionally run `20261227_phase1_audit_past_orders.sql` (read-only).
   - Apply `20261227_phase1_order_integrity_and_price_exposure.sql` in Supabase.
3. **Phase 2 (`99c7a70` / `CF06052e47`):**
   - Run `20261227_phase2_audit_duplicate_codes.sql` (read-only; produced 40 groups / 264 products).
   - Apply `20261227_phase2_import_and_atomic_allocators.sql` in Supabase before or alongside deploying code calling `allocate_product_sku_batch`, `allocate_product_sort_order_batch`, and `bulk_import_products_atomic`.
4. **Phase 3 (`bbe978e` / `CFbb4297ee`):**
   - Run `20261227_phase3_audit_sync_prerequisites.sql` (read-only).
   - Apply `20261227_phase3_sync_tombstones_and_delete_rpcs.sql` in Supabase and `worker/migrations/20261227_phase3_d1_sync_and_indexes.sql` in D1 (`bexobd-catalog`).
   - Deploy Worker/frontend (`bbe978e` / `CFbb4297ee`) with `CATALOG_AUTO_SYNC_ENABLED="false"`, `CATALOG_MANUAL_SYNC_ENABLED="false"`, and `crons: []`.
5. **Phase 4 (`5f775d4` / `CFe5e0f499`):**
   - Configure Turnstile keys (`VITE_TURNSTILE_SITE_KEY` in build vars, `TURNSTILE_SECRET_KEY` in Worker secrets).
   - Run `20261227_phase4_audit_prerequisites.sql` (read-only).
   - Apply `20261227_phase4_durability_roles_logs.sql` in Supabase and `worker/migrations/20261227_phase4_rate_limits.sql` in D1 (Worker code has a temporary memory fallback if `rate_limits` is missing during rollout).
   - Deploy Worker/frontend (`5f775d4` / `CFe5e0f499`).
6. **Phase 5 (`89c4d49` / `CF0bf3c58c`):**
   - Apply `supabase/migrations/20261228_phase5_scale_cursor_indexes.sql` in Supabase and `worker/migrations/20261228_phase5_product_detail_lookup.sql` in D1 (if `code_lower` was already auto-added by `ensureD1Schema`/`ensureMinimalD1Tables`, run only the `UPDATE` backfill + `CREATE INDEX` statements).
   - Deploy Worker/frontend (`89c4d49` / `CF0bf3c58c`).

---

## 5. Verification & Test Table (`PASS` / `FAIL` / `NOT TESTED`)

| Area / Check | Status | Notes / Evidence |
|---|---|---|
| Phase 1 Supabase SQL apply (`0a7daf9` / `CF25105d54`) | **PASS** | Reported applied successfully by owner. |
| Phase 1 Past-order integrity audit (`20261227_phase1_audit_past_orders.sql`) | **UNKNOWN** | Not reported whether executed or what rows were returned. |
| Phase 2 Supabase SQL apply (`99c7a70` / `CF06052e47`) | **PASS** | Reported applied successfully by owner. |
| Phase 2 Duplicate SKU audit (`20261227_phase2_audit_duplicate_codes.sql`) | **PASS** | Executed; returned **40 duplicate code groups / 264 affected products**. |
| Phase 3 Supabase + D1 SQL apply (`bbe978e` / `CFbb4297ee`) | **PASS** | Reported applied successfully by owner; `CATALOG_MANUAL_SYNC_ENABLED` default `"false"`. |
| Phase 4 Supabase + D1 `rate_limits` SQL apply (`5f775d4` / `CFe5e0f499`) | **PASS** | Reported applied successfully by owner; Turnstile keys reported set. |
| Phase 4 Turnstile production widget render (`/login`, `/register`, `/contact`) | **NOT TESTED** | Signed-in browser session redirected away from auth page; signed-out incognito render untested. |
| Phase 5 Supabase + D1 indexes apply (`89c4d49` / `CF0bf3c58c`) | **PASS** | Reported applied successfully by owner. |
| Catalog manual/auto sync (`CATALOG_AUTO_SYNC_ENABLED=false`, `CATALOG_MANUAL_SYNC_ENABLED=false`, `crons=[]`) | **NOT TESTED** | Intentionally disabled by config (`wrangler.jsonc`). |
| Live order creation (`create_order_secure`, checkout, idempotency, delivery charge) | **NOT TESTED** | Explicitly unverified in production. |
| Live bulk import (`bulk_import_products_atomic`, `product_import_jobs` resume) | **NOT TESTED** | Explicitly unverified in production. |
| Live delete (`delete_products_with_tombstone`, `delete_category_with_tombstone`) | **NOT TESTED** | Explicitly unverified in production. |
| Live wallet transactions (`create_wallet_transaction_atomic`, withdrawals, ledger) | **NOT TESTED** | Explicitly unverified in production. |
| Live signup / OTP / login / D1 `rate_limits` enforcement | **NOT TESTED** | Explicitly unverified in production. |
| Load / concurrency / scale cursor pagination & D1 lookup performance | **NOT TESTED** | Explicitly unverified in production. |
| TypeScript / Vite build / automated tests in this turn | **NOT TESTED** | Not run (final-report-only turn; no code/SQL changes). |

---

## 6. Supabase & Cloudflare Dashboard Tasks

### Supabase Dashboard
1. **Backups / PITR:** Open **Database → Backups** and confirm daily backups or Point-in-Time Recovery (PITR) are active (`UNKNOWN` from workspace).
2. **Phase 1 Security Verification:** Run the read-only verification queries at the bottom of `20261227_phase1_order_integrity_and_price_exposure.sql` to confirm:
   - 0 `INSERT` policies remain on `public.orders` and `public.order_items`.
   - `anon` and `authenticated` have 0 `SELECT` column privileges on `products.cost_price` and `products.reseller_price`.
   - `public.insert_order_items_deduped(uuid, jsonb)` `EXECUTE` is `false` for `authenticated`.
3. **Phase 1 Past-Order Audit:** Run `20261227_phase1_audit_past_orders.sql` (read-only) if not yet run and archive results.
4. **Phase 4 Backfill Verification:** Verify `public.admin_email_history` row count matches the legacy `video_settings` (`id = 'admin_email_history_v1'`) array length (keep legacy row intact until verified).
5. **RLS Check:** Confirm RLS is enabled on `product_counters`, `catalog_delete_tombstones`, `product_import_jobs`, `product_import_job_rows`, `sub_admin_permissions`, `admin_email_history`, and `admin_activity_logs`.
6. **Sub-Admin Permissions:** In **Admin → User Management** (backed by `public.sub_admin_permissions`), inspect each `sub_admin` user's permissions (`bulk_import_products` and `bulk_delete_products` default to `false`).

### Cloudflare Dashboard (`dropshipping` Worker, `bexobd-catalog` D1, `CATALOG_SNAPSHOT_KV`, Turnstile)
1. **Builds & Auto-Deploy (`Workers & Pages → dropshipping → Settings → Builds & Deployments`):** Confirm current branch / auto-deploy settings on `main`.
2. **Cron Triggers (`Triggers → Cron Triggers`):** Confirm empty (`[]`).
3. **Variables & Secrets (`Settings → Variables and Secrets`, names only):**
   - Plain vars: confirm `CATALOG_AUTO_SYNC_ENABLED="false"`, `CATALOG_MANUAL_SYNC_ENABLED="false"`, `ENVIRONMENT`, `TURNSTILE_FAIL_CLOSED`, `SIGNUP_IP_RATE_LIMIT_MAX`, `SIGNUP_EMAIL_RATE_LIMIT_MAX`, `SIGNUP_RATE_LIMIT_WINDOW_SEC`.
   - Secrets: confirm `SUPABASE_SERVICE_ROLE_KEY`, `TURNSTILE_SECRET_KEY`, `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET`, `EMAIL_WEBHOOK_SECRET`, `GEMINI_API_KEY`.
   - Frontend build env: confirm `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_TURNSTILE_SITE_KEY`, `VITE_VAPID_PUBLIC_KEY`.
4. **Turnstile Widget Settings:** Confirm `VITE_TURNSTILE_SITE_KEY` matches `TURNSTILE_SECRET_KEY` and allowed hostnames include `bexobd.online` and `www.bexobd.online`.
5. **D1 Verification (`bexobd-catalog`, `f3d261e8-2fa9-494d-b2e7-4f75da6c7c21`):**
   - Confirm `sync_locks`, `rate_limits`, `products.code_lower`, `idx_products_lookup_slug_p5`, and `idx_products_lookup_code_p5` exist, and check whether any `products` rows have `code_lower IS NULL` while `payload` has `$.code`.
   - Record baseline D1 storage size and 24h rows read/written (`UNKNOWN`).
6. **KV Verification (`CATALOG_SNAPSHOT_KV`, `596f9c7b1de64e4ebc07cd3d4840055a`):** Check active manifest keys (`catalog/public_snapshot_v1.manifest.json`, `catalog/public_snapshot_last_good.manifest.json`) and confirm zero sensitive price fields exist in cached snapshots (`UNKNOWN`).
7. **Incognito Auth & Turnstile Smoke Check:** Open `https://www.bexobd.online/login`, `/register`, and `/contact` in a signed-out/incognito browser window and verify `GET /api/auth/registration-status` and Turnstile widget rendering.

---

## 7. Owner Decisions Needed

1. **Duplicate SKU Cleanup (40 groups / 264 products):** Decide how to remediate the 40 duplicate `code` groups (rename/reassign SKUs vs deactivate stale duplicates) before running `update`-mode bulk imports on those SKUs or deciding whether to enforce a future `UNIQUE` index on normalized `products.code`.
2. **First Scoped Manual Incremental Catalog Sync:** Because `CATALOG_AUTO_SYNC_ENABLED="false"`, `CATALOG_MANUAL_SYNC_ENABLED="false"`, and `crons: []`, Supabase catalog edits and `catalog_delete_tombstones` are not automatically reflected in D1/KV. Decide when to temporarily enable `CATALOG_MANUAL_SYNC_ENABLED="true"`, invoke a scoped `POST /api/admin/catalog/sync`, verify storefront output, and set it back to `"false"`.
3. **Production Smoke-Test Window for Untested Flows:** Assign an owner and low-traffic test window (with test accounts/orders) to test the 6 untested critical flows: live order creation, bulk import + job resume, delete + tombstone, wallet transaction, signup/OTP + Turnstile, and load/keyset pagination.
4. **Sub-Admin Permission Grants:** Decide which `sub_admin` accounts should be explicitly granted `bulk_import_products` or `bulk_delete_products` (both default `false`).
5. **Legacy `video_settings.admin_email_history_v1` Retention:** Decide when to archive/remove the legacy `admin_email_history_v1` row in `video_settings` after verifying `public.admin_email_history`.
6. **Direct-to-`main` Override Governance:** Phases 1–5 shipped directly to `main` under OWNER OVERRIDE. Decide whether to restore PR/staging gates before future changes.

---

## 8. Remaining Risks

1. **All Core Transactional & Auth Flows Untested Live:** Live order creation, bulk import, delete with tombstones, wallet transactions, signup/OTP, and load handling are all **`NOT TESTED`** in production. Regressions in RPC parameter binding, RLS interactions, or error handling would only surface on first live user traffic.
2. **Turnstile Fail-Closed Lockout Risk (Production Render Untested):** `verifyTurnstileStrict` in `worker/rateLimit.ts` fails closed in production (HTTP `503` if `TURNSTILE_SECRET_KEY` is missing; HTTP `403` on missing token or `siteverify` rejection). Because production rendering on `/login` and `/register` was blocked by a signed-in redirect (`NOT TESTED`), any `VITE_TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY` mismatch or missing domain (`www.bexobd.online`) in Cloudflare Turnstile would block new signups, logins, and contact submissions.
3. **40 Duplicate Product Code Groups (264 Products):** `bulk_import_products_atomic` refuses to guess when a normalized SKU matches `>1` row in `public.products` (returns `error` in `update` mode, `skipped` in `skip` mode). Bulk updates on these 264 products remain blocked until owner cleanup.
4. **D1/KV Catalog Drift While Sync Is Off:** With `CATALOG_AUTO_SYNC_ENABLED="false"`, `CATALOG_MANUAL_SYNC_ENABLED="false"`, and `crons: []`, new products, edits, and `catalog_delete_tombstones` deletes in Supabase do not propagate to Cloudflare D1 or `CATALOG_SNAPSHOT_KV` until an admin manually enables and runs incremental sync.
5. **Unbounded `rate_limits` Growth & Free-Tier D1 Write Budget:** `rate_limits` in D1 performs 1 PK write per `POST` to `/api/auth/login`, `/api/auth/register-otp` (IP + email), and `/api/contact`. With `crons: []`, expired rows are not auto-pruned and require periodic manual cleanup (`DELETE FROM rate_limits WHERE expires_at_ms < ...` per `docs/recovery.md`); bot floods could still consume D1 free-tier writes (100k/day) unless mitigated at Cloudflare WAF.
6. **Phase 5 D1 `code_lower` Backfill Uncertainty:** In `worker/migrations/20261228_phase5_product_detail_lookup.sql`, `ALTER TABLE products ADD COLUMN code_lower TEXT` fails if `ensureD1Schema`/`ensureMinimalD1Tables` already added `code_lower`. Verify via D1 that `code_lower` is populated (`UPDATE products SET code_lower = ... WHERE code_lower IS NULL`) so SKU-based `/api/catalog/products/:slugOrId` lookups do not miss existing rows (`UNKNOWN` without querying D1).
7. **Unverified Live Infrastructure State:** Without `.git` or Cloudflare/Supabase dashboard access, live D1/KV sizes, Worker error logs, Supabase backup/PITR status, and `20261227_phase1_audit_past_orders.sql` results remain **`UNKNOWN`**.
