# Cloudflare Check — READ ONLY

Date: 2026-12-27  
Scope: Read-only audit prior to Phase 1 deployment. No resources modified, deployed, or deleted. No secret values printed or copied.

## Environment Limitation

This workspace does **not** have `wrangler`, Cloudflare API tokens, or dashboard access. Live Cloudflare account state below is therefore marked **NOT CHECKED**. Repository configuration (`wrangler.jsonc` and `worker/` references) was verified directly.

## Summary Table

| Item | Value | Source |
|---|---|---|
| Worker name | `dropshipping` | `wrangler.jsonc:2` |
| Entrypoint | `./worker/index.ts` | `wrangler.jsonc:3` |
| Compatibility date | `2026-01-01` | `wrangler.jsonc:4` |
| Deployed Worker version & date | **NOT CHECKED** (no `wrangler`/API access) | Requires Cloudflare Dashboard / `wrangler deployments list` |
| Auto-deploy on push to branch or `main` | **NOT CHECKED** — **verify BEFORE pushing** | Requires Cloudflare Dashboard → Workers & Pages → `dropshipping` → Settings → Builds |
| Custom routes / domains | **NOT CHECKED** live; repo uses static assets binding `ASSETS` with `run_worker_first` below | `wrangler.jsonc:12-22` |
| `assets.run_worker_first` | `["/api/*", "/cdn/images/*", "/sitemap.xml", "/robots.txt"]` | `wrangler.jsonc:16-21` |
| `assets.not_found_handling` | `single-page-application` | `wrangler.jsonc:15` |
| Cron triggers | `[]` (empty) | `wrangler.jsonc:9-11` |
| `keep_vars` | `true` | `wrangler.jsonc:5` |
| `CATALOG_AUTO_SYNC_ENABLED` | `"false"` (in repo) / live override **NOT CHECKED** | `wrangler.jsonc:7` |
| D1 binding / name / ID | `CATALOG_DB` / `bexobd-catalog` / `f3d261e8-2fa9-494d-b2e7-4f75da6c7c21` | `wrangler.jsonc:23-29` |
| D1 size | **NOT CHECKED** | Requires Dashboard / `wrangler d1 info bexobd-catalog` |
| D1 daily rows read / written | **NOT CHECKED** | Requires Dashboard → D1 → `bexobd-catalog` → Analytics |
| D1 product count | **NOT CHECKED** | Requires `wrangler d1 execute bexobd-catalog --remote --command "SELECT COUNT(*) AS count FROM products;"` |
| KV binding / ID | `CATALOG_SNAPSHOT_KV` / `596f9c7b1de64e4ebc07cd3d4840055a` | `wrangler.jsonc:30-35` |
| KV size & key count | **NOT CHECKED** | Requires Dashboard → KV → `CATALOG_SNAPSHOT_KV` |
| Recent Worker errors | **NOT CHECKED** | Requires Dashboard → Workers → `dropshipping` → Logs / Metrics |

## Variable & Binding Names Referenced in `worker/` (Names Only, No Values)

From static inspection of `worker/`:

- Bindings: `ASSETS`, `CATALOG_DB`, `CATALOG_SNAPSHOT_KV`
- Plain vars: `CATALOG_AUTO_SYNC_ENABLED` (must remain `"false"`)
- Supabase config names: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (**required** after Phase 1 column revoke for D1 product sync), `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`
- Other secret/var names referenced in Worker: `EMAIL_FROM`, `EMAIL_WEBHOOK_SECRET`, `GEMINI_API_KEY`, `RESEND_API_KEY`, `RESEND_FROM`, `RESEND_WEBHOOK_SECRET`, `TURNSTILE_SECRET_KEY`

> Note: Confirm in Cloudflare Dashboard that `SUPABASE_SERVICE_ROLE_KEY` is configured as a **Secret** on Worker `dropshipping` before running the Phase 1 SQL column revoke, because D1 sync now explicitly refuses to fall back to the anon key when fetching `reseller_price`.

## Read-Only Commands for Owner to Complete Live Check

Run these **before** pushing or applying production SQL:

```bash
# 1. Check deployed version & date (read-only)
npx wrangler deployments list

# 2. Check D1 info & product count (read-only)
npx wrangler d1 info bexobd-catalog
npx wrangler d1 execute bexobd-catalog --remote --command "SELECT COUNT(*) AS product_count FROM products;"

# 3. Check KV namespace key count / list (read-only)
npx wrangler kv key list --namespace-id=596f9c7b1de64e4ebc07cd3d4840055a
```

In the Cloudflare Dashboard (read-only):

1. **Auto-deploy check (DO FIRST)**: Open **Workers & Pages → `dropshipping` → Settings → Builds & Deployments**. Record whether pushes to a feature branch or `main` trigger automatic deployments.
2. **Routes & Triggers**: Check **Domains & Routes** and **Triggers → Cron Triggers** (confirm cron list is empty).
3. **Environment Variables**: Check **Settings → Variables and Secrets** (names only; confirm `CATALOG_AUTO_SYNC_ENABLED=false` and `SUPABASE_SERVICE_ROLE_KEY` exists).
4. **Analytics**: Record D1 **rows read / written (24h)**, KV **storage / keys**, and Worker **recent errors**.
