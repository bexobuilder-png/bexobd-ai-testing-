# BexoBD Recovery & Incident Runbook

This runbook covers backup, restore, rollback, accidental deletes, quota exhaustion, and service outages for BexoBD Dropshipping (React/Vite + Supabase source of truth + Cloudflare Worker/D1/KV).

**Safety rules (always enforce):**
- Never print, paste, or commit secret keys (`SUPABASE_SERVICE_ROLE_KEY`, `TURNSTILE_SECRET_KEY`, `RESEND_API_KEY`, etc.).
- Keep `CATALOG_AUTO_SYNC_ENABLED=false`, `CATALOG_MANUAL_SYNC_ENABLED=false` (default), and `crons: []` in `wrangler.jsonc`.
- Never run old setup SQL files under `supabase/` against production.
- Never alter product image URLs (always keep exact original URLs).
- Do not use Supabase Logs; rely on app tables (`sync_logs`, `admin_activity_logs`, `product_import_jobs`, `product_import_job_rows`, `admin_email_history`) and Cloudflare runtime metrics.

---

## 1. Backup

Supabase PostgreSQL is the **source of truth**. Cloudflare D1 (`bexobd-catalog`) and KV (`CATALOG_SNAPSHOT_KV`) are derived read caches plus the shared `rate_limits` table.

### A. Supabase PostgreSQL Backup
1. **Scheduled / PITR**: Confirm Supabase daily backups or PITR are enabled in **Supabase Dashboard → Database → Backups**.
2. **Manual logical dump before any schema migration or bulk change** (run from owner workstation, never commit output):
   ```bash
   pg_dump "$SUPABASE_DB_URL" \
     --format=custom \
     --no-owner \
     --no-privileges \
     --file="bexobd_backup_$(date -u +%Y%m%dT%H%M%SZ).dump"
   ```
3. **High-value tables to verify exist in every backup**:
   - Core commerce: `profiles`, `orders`, `order_items`, `wallet_transactions`, `products`, `categories`
   - Phase 1–4 ops: `catalog_delete_tombstones`, `product_import_jobs`, `product_import_job_rows`, `sub_admin_permissions`, `admin_email_history`, `admin_activity_logs`, `sync_logs`
   - Settings: `video_settings` (note: legacy `admin_email_history_v1` row is retained intact until owner verifies migration).

### B. Cloudflare D1 Export (`bexobd-catalog`)
Export a local SQL backup before D1 schema changes:
```bash
npx wrangler d1 export bexobd-catalog --remote \
  --output="d1_bexobd_$(date -u +%Y%m%dT%H%M%SZ).sql"
```
Note: `rate_limits` contains ephemeral window counters only; losing it resets current rate-limit buckets temporarily.

### C. Cloudflare KV Snapshot Metadata
KV holds immutable generation manifests (`catalog:snapshot:manifest:primary`, `catalog:snapshot:manifest:last_good`). No separate backup is required because KV can be rebuilt from Supabase on demand. Record the current active generation ID before major changes:
```bash
npx wrangler kv key get --namespace-id=596f9c7b1de64e4ebc07cd3d4840055a "catalog:snapshot:manifest:primary"
```

### D. Environment Variable Inventory (Names Only)
Keep a secure offline list (password manager / encrypted vault) of required variable **names**:
- Worker secrets: `TURNSTILE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET`, `EMAIL_WEBHOOK_SECRET`, `GEMINI_API_KEY`
- Worker non-secret vars: `ENVIRONMENT`, `TURNSTILE_FAIL_CLOSED`, `CATALOG_AUTO_SYNC_ENABLED`, `CATALOG_MANUAL_SYNC_ENABLED`, `SIGNUP_IP_RATE_LIMIT_MAX`, `SIGNUP_EMAIL_RATE_LIMIT_MAX`, `SIGNUP_RATE_LIMIT_WINDOW_SEC`
- Frontend build vars: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_TURNSTILE_SITE_KEY`, `VITE_VAPID_PUBLIC_KEY`

---

## 2. Restore

### A. Restore Supabase Database
1. Prefer **Supabase Dashboard → Database → Backups** (Restore / PITR to a timestamp **before** the incident).
2. For logical dump restore into a clean/staging database first:
   ```bash
   pg_restore --clean --if-exists --no-owner --no-privileges \
     --dbname="$TARGET_SUPABASE_DB_URL" \
     bexobd_backup_<timestamp>.dump
   ```
3. Verify row counts for `profiles`, `orders`, `products`, `wallet_transactions`, `sub_admin_permissions`, `admin_email_history`, and `admin_activity_logs`.
4. Confirm RLS is still enabled on every table before routing production traffic back.

### B. Restore Cloudflare D1
```bash
npx wrangler d1 execute bexobd-catalog --remote --file="d1_bexobd_<timestamp>.sql"
```
Then re-verify Phase 3 and Phase 4 tables exist (`rate_limits` is created by `worker/migrations/20261227_phase4_rate_limits.sql`).

### C. Rebuild Cloudflare KV Catalog Snapshot (Manual Only)
Keep `CATALOG_AUTO_SYNC_ENABLED=false` and `crons: []`. To rebuild KV after restoring Supabase/D1:
1. Temporarily set `CATALOG_MANUAL_SYNC_ENABLED=true` in Worker dashboard or deployment vars.
2. Trigger a **scoped** manual incremental sync via the authenticated admin endpoint (no full sync/cron).
3. Verify the frontend serves the expected products and categories.
4. Immediately set `CATALOG_MANUAL_SYNC_ENABLED=false` again.

---

## 3. Rollback

### A. Application / Worker Code Rollback
- **Cloudflare Worker**:
  ```bash
  npx wrangler deployments list
  npx wrangler rollback <deployment-id>
  ```
- **Git / Frontend**:
  ```bash
  git log -n 10 --oneline
  git revert <bad-commit-sha>
  git push origin main
  ```
  Wait for Cloudflare deployment to finish and confirm `/api/auth/registration-status` and catalog pages load cleanly.

### B. Database SQL Rollbacks (Reverse Order: Phase 4 → 3 → 2 → 1)
Only run the rollback for the phase you need to undo, and **only after** rolling back application code that writes to those objects:

1. **Phase 4 D1 Rollback**:
   - `worker/migrations/20261227_phase4_rate_limits.rollback.sql`
   - Command:
     ```bash
     npx wrangler d1 execute bexobd-catalog --remote --file=worker/migrations/20261227_phase4_rate_limits.rollback.sql
     ```
2. **Phase 4 Supabase Rollback**:
   - `supabase/migrations/20261227_phase4_durability_roles_logs.rollback.sql`
   - Leaves legacy `video_settings` row `admin_email_history_v1` completely untouched.
   - Warning: drops `product_import_jobs`, `product_import_job_rows`, `sub_admin_permissions`, `admin_email_history`, and `admin_activity_logs` (export them first if you need audit history).
3. **Phase 3 D1 & Supabase Rollbacks** (if rolling back further):
   - `worker/migrations/20261227_phase3_d1_sync_and_indexes.rollback.sql`
   - `supabase/migrations/20261227_phase3_sync_tombstones_and_delete_rpcs.rollback.sql`
4. **Phase 2 Supabase Rollback**:
   - `supabase/migrations/20261227_phase2_import_and_atomic_allocators.rollback.sql`
5. **Phase 1 Supabase Rollback**:
   - `supabase/migrations/20261227_phase1_order_integrity_and_price_exposure.rollback.sql`

---

## 4. Wrong Delete Recovery

### A. Identify What Was Deleted and Who Deleted It
1. Check `public.catalog_delete_tombstones` for deleted product IDs, timestamps, and delete reason:
   ```sql
   SELECT product_id, deleted_at, reason, deleted_by
   FROM public.catalog_delete_tombstones
   ORDER BY deleted_at DESC
   LIMIT 200;
   ```
2. Check `public.admin_activity_logs` for actor attribution (`actor_id`, `actor_role`, `title`, `created_at`) and `public.sync_logs` for bulk delete reports (succeeded vs failed counts).

### B. Restore Deleted Rows from Backup
1. Restore your pre-delete Supabase backup into a **temporary** database/branch (never overwrite live production directly).
2. Export only the missing product rows (preserving exact `id`, `code`, `slug`, `image_url`, `gallery`, pricing, and timestamps).
3. Insert those rows back into production `public.products` with `ON CONFLICT (id) DO NOTHING`.
4. Remove the matching entries from `public.catalog_delete_tombstones` **only after** confirming the restored rows are valid and active in Supabase.

### C. Reconcile D1 & KV After Restore
1. Confirm `CATALOG_AUTO_SYNC_ENABLED=false` stays off.
2. Temporarily enable `CATALOG_MANUAL_SYNC_ENABLED=true`, run a scoped incremental sync covering the restored timestamps/products, verify them on the storefront, then return `CATALOG_MANUAL_SYNC_ENABLED=false`.
3. Never run bulk delete again until reviewing `product_import_jobs` / bulk failure reports.

---

## 5. Quota Exhausted

Always keep automatic sync disabled (`CATALOG_AUTO_SYNC_ENABLED=false`, `crons: []`) during quota incidents.

### A. Supabase Egress Exhausted
1. Confirm storefront reads are served by Cloudflare Worker/D1/KV and not bypassing straight to Supabase.
2. Verify `CATALOG_AUTO_SYNC_ENABLED=false` and `CATALOG_MANUAL_SYNC_ENABLED=false` so no sync traffic hits Supabase.
3. Pause large admin exports, bulk re-imports, and repeated full-table searches in the admin console.
4. Keep `admin_email_history` queries paginated (`LIMIT 200`) and do not store large arrays in `video_settings`.
5. Upgrade Supabase egress tier or wait for billing cycle reset if hard-blocked.

### B. Cloudflare D1 Daily Write Limit (100k writes/day free tier)
1. Each `POST` to `/api/auth/register-otp` (IP + email buckets), `/api/auth/login` (IP), or `/api/contact` (IP) performs **1 PK upsert write** on `rate_limits` (zero secondary indexes). Storefront `GET` catalog reads perform **0** D1 writes.
2. If attacked by a bot flood exhausting D1 writes:
   - Enable Cloudflare WAF **Under Attack Mode** or tighten IP rate-limit rules at the WAF edge so abusive traffic never invokes the Worker/D1.
   - Verify Turnstile is active (`TURNSTILE_SECRET_KEY` set and `TURNSTILE_FAIL_CLOSED=true`).
3. Periodically prune expired rows manually during low traffic if table size grows large:
   ```sql
   DELETE FROM rate_limits WHERE expires_at_ms < (strftime('%s','now') * 1000 - 86400000);
   ```

### C. Cloudflare KV Daily Write Limit (1k writes/day free tier)
1. Do not run repeated manual catalog syncs in a loop.
2. Existing cached snapshots remain readable even when writes are temporarily capped.
3. Batch catalog edits in Supabase first, then run a single scoped manual sync later.

### D. Resend Email Quota Exhausted
1. Check `public.admin_email_history` rows with `status = 'failed'` for provider error messages.
2. Pause non-essential admin bulk emails until the daily/monthly quota resets or the Resend plan is upgraded.
3. Do not retry signup OTP sends in a tight loop; the shared D1 limiter (`SIGNUP_EMAIL_RATE_LIMIT_MAX=5` per `900s`) protects OTP send volume.

---

## 6. Outage Playbook

### A. Supabase Down / Degraded
- Storefront catalog reads continue serving cached data from Cloudflare D1/KV.
- Auth (login/signup), order submission, admin writes, and import jobs will fail until Supabase recovers.
- **Do not** disable RLS or switch write paths to bypass Supabase.
- When Supabase recovers: check incomplete rows in `public.product_import_jobs` (`status IN ('running','partial','failed')`) and click **Resume** in the Bulk Import modal. Resuming submits only `pending`/`failed` rows and is safe to retry.

### B. Cloudflare Worker / D1 Down
- Check Cloudflare Status and recent Worker deployments; run `npx wrangler rollback <previous-id>` if caused by a new deploy.
- If only the `rate_limits` table is missing after a deploy, apply `worker/migrations/20261227_phase4_rate_limits.sql` (while missing, the Worker logs a warning and falls back temporarily to isolate memory).

### C. Turnstile Secret Missing or Cloudflare `siteverify` Down
- **Fail-closed behavior**: In production (`ENVIRONMENT=production`, `TURNSTILE_FAIL_CLOSED=true`, or non-localhost hostname), missing `TURNSTILE_SECRET_KEY` returns HTTP **503** on signup OTP, login, and contact endpoints; `siteverify` failures or timeouts (8s) return HTTP **403**.
- **Immediate checks**:
  1. Confirm `TURNSTILE_SECRET_KEY` exists in Worker secrets (and server env if running Express).
  2. Confirm `VITE_TURNSTILE_SITE_KEY` matches the same Turnstile widget in Cloudflare Dashboard.
  3. Confirm production domain (`bexobd.online`, `www.bexobd.online`) is listed in the widget's allowed hostnames.
- **Never** disable fail-closed protection permanently in production. If `siteverify` suffers a confirmed global Cloudflare outage, communicate temporary downtime or escalate before any short-lived emergency change.

### D. Resend Email Service Down
- Verify `RESEND_API_KEY` and sender domain DNS records (SPF/DKIM).
- Inspect `public.admin_email_history` for failed records (`status = 'failed'`, `error_message`).
- Transactional admin emails log failure rows without crashing the console; resend individually once Resend recovers.

### E. Admin / Sub-Admin Lockout
- **Sub-admin cannot access a module**: Main admin opens **Admin → User Management**, selects the `sub_admin`, reviews the server-enforced permission checklist (`sub_admin_permissions`), and saves changes. Remember `bulk_import_products` and `bulk_delete_products` default to `false` until explicitly granted.
- **Main admin locked out**: Verify the account email is confirmed and listed in `ADMIN_EMAILS`. Use Supabase Auth Dashboard password reset (never expose or bypass auth via client flags).
