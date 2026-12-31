# AI Studio handoff: product category + targeted Cloudflare catalog sync

## Goal

Make product category filtering work and make app-driven product changes visible in the Cloudflare catalog without downloading the entire Supabase product table after every change.

Use the current project source as the source of truth. Keep the existing product mutation architecture: Supabase remains the source of truth; confirmed changed product IDs are sent to the Cloudflare Worker; D1 is the read cache; KV publishes the public catalog snapshot built from D1.

## Source files and boundaries

- `Dropshipping--main (5).zip` is the current project. Edit this version only.
- `Dropshipping--main (4).zip` is a read-only reference for prior category behavior. Do not replace current files with the older ZIP.
- Make no theme, layout, CSS, or visual changes.
- Make no order/checkout changes.
- Do not add a full Supabase product scan to an individual add/update/delete path.
- Do not add automatic polling or cron jobs.
- Do not run destructive SQL or delete products as part of this implementation.

## Findings from the current source

1. `worker/catalogAndMedia.ts` has a strict subcategory matcher that reads `s.id`; production subcategory rows can use `sub_id` and `main_id`. A failed subcategory lookup can empty the results even if the frontend supplied a matching `category_ids` UUID.
2. `src/lib/productsService.ts` already sends changed product IDs to `/api/admin/catalog/sync-products` after many product writes. `src/components/admin/products/adminProductService.ts`, `src/lib/catalogHierarchyService.ts`, and `src/lib/freelanceService.ts` also contain product event-sync call sites. Audit all product writes; do not add duplicate calls.
3. `worker/productEventSync.ts` already validates ID-only requests, fetches only requested product rows for upserts, verifies delete tombstones, and updates D1. It defines `refreshSnapshotFromD1SingleFlight`, but currently returns `deferred_no_full_rebuild` instead of publishing the KV snapshot after changes.
4. `wrangler.jsonc` has automatic sync disabled and no cron jobs, but does not set `CATALOG_EVENT_SYNC_ENABLED`. The event endpoint defaults off. Manual sync is enabled.
5. `scripts/test-product-event-sync.ts` intentionally asserts event sync is disabled in the default Wrangler config and that event sync writes zero KV data. Update these expectations if the requested behavior is implemented.
6. The existing app delete paths call `delete_products_with_tombstone` in Supabase, verify the IDs actually deleted, then send those confirmed IDs to the Worker. The Worker must delete only the D1 mirror after tombstone verification; it must not issue a second Supabase delete.

## Required behavior

### A. Fix product subcategory filtering

In `worker/catalogAndMedia.ts`:

- Use `s?.sub_id ?? s?.id` when resolving the subcategory identifier, while preserving compatibility with older rows that use `id`.
- Use `s?.main_id` (with existing parent-field fallbacks) to validate the selected parent.
- Resolve the frontend composite subcategory selection against existing category/subcategory metadata and map it to the product category UUID. Do not assume exact string equality: the UI can send a triple-dash composite while stored `categories.slug` values can use double dashes and a timestamp suffix. Normalize/resolve only the intended parent + subcategory, and verify the mapping with a production-shaped regression fixture.
- Preserve a supplied `category_ids` UUID match even if composite-slug/subcategory metadata cannot be resolved.
- Keep the filter strict: a subcategory belonging to another parent must still return zero results; do not widen a failed/mismatched subcategory request to the parent category.
- Review the parallel matcher used by `filterAndGroupCatalogPosts`. Change it only if the same production-shaped data bug affects that endpoint, and cover any change with a test.

### B. Sync only changed products to D1

For product changes made through the app:

- Keep Supabase as the source of truth. Do not move product writes to D1.
- After a successful Supabase add/update, send only the IDs confirmed as inserted or updated to the existing Worker event endpoint.
- After a successful Supabase delete RPC, send only IDs confirmed by `extractConfirmedDeletedIdsFromRpc`.
- Never send client-supplied product payloads to the event endpoint; it must fetch authoritative rows from Supabase for upserts and keep the existing admin authorization.
- Keep the existing batch limits. The client sends at most 250 IDs per Worker request; the Worker fetches upsert rows in chunks of 50 IDs. Do not make one Worker request per item in bulk actions.
- Audit all product mutation call sites. Sync each successful ID once, skip failed/unchanged writes, and await/report sync outcomes where the function already has an async result. Do not silently swallow an event-sync failure.
- If Supabase mutation succeeds but Cloudflare sync fails, do not roll back the Supabase mutation. Clearly record/report that Cloudflare propagation is pending and preserve the existing retry/manual recovery path.

### C. Publish KV from D1 after event changes

In `worker/productEventSync.ts`:

- Reuse the existing `refreshSnapshotFromD1SingleFlight` helper and `buildSnapshotFromD1` / `publishVerifiedKvGeneration`. Do not fetch the full Supabase catalog to make a snapshot.
- After an event actually changes D1, rebuild the snapshot from D1 and publish the verified KV generation. Make the result fields truthful: `kv_published`, `kv_writes`, `kv_propagation`, `kv_refresh_error`, and status/success must reflect the publish result.
- Ensure an event retry can repair a failed KV publish even when the product row is already unchanged in D1. Use a safe retry condition or durable pending-refresh marker; do not report successful propagation while KV is stale.
- If a batch partially changes D1, publish those committed changes even if another ID in the batch failed or a later D1 write hit a limit.
- If the snapshot content hash is unchanged, rely on `publishVerifiedKvGeneration`’s no-op behavior; do not force KV writes.
- Keep the existing Worker behavior that purges product/catalog edge-cache keys after D1/KV propagation. Do not report `published` unless the verified publisher confirms success.

### D. Keep configuration safe

In `wrangler.jsonc`:

- Set `CATALOG_EVENT_SYNC_ENABLED` to `"true"` so the existing changed-ID endpoint is enabled in the deployed Worker.
- Keep `CATALOG_AUTO_SYNC_ENABLED` as `"false"`.
- Keep `CATALOG_MANUAL_SYNC_ENABLED` as `"true"` for explicit admin recovery.
- Keep `triggers.crons` empty.
- Do not add secrets or service-role keys to checked-in config. The Worker service-role key remains a Worker secret.

Confirm the deployed Worker’s event flag after deployment; the checked-in Wrangler file alone does not prove the live variable value.

## Expected Supabase request/egress behavior

- A normal add/update still makes its existing Supabase mutation request, then the Worker makes a targeted read for the submitted ID (upsert reads are batched, up to 50 IDs per Supabase request).
- A normal delete still makes its existing secure Supabase tombstone/delete RPC, then the Worker makes a targeted tombstone lookup (up to 50 IDs per request) and deletes confirmed IDs from D1.
- There must be no full Supabase product-table scan in the per-change event path.
- KV snapshot construction reads the existing catalog from D1, not Supabase. This can read the full D1 catalog and publish changed KV chunks/manifests; it may have Cloudflare D1/KV cost, but it does not add full-catalog Supabase egress.
- Bulk changes remain batched by IDs. One Worker event request per up-to-250 IDs, not one per product; Supabase source reads stay chunked by the existing Worker limit.
- Manual/full reconciliation is separate from per-change event sync and may perform broader Supabase reads. Do not invoke it after every individual product mutation.

## Important delete boundary

This guarantees propagation for deletes that go through the app’s existing secure `delete_products_with_tombstone` RPC and return confirmed deleted IDs. A direct table deletion in Supabase Dashboard may bypass the app event request and may not create a tombstone. Do not claim such out-of-band deletes are immediately propagated unless an existing tombstone/reconciliation path confirms them. The manual sync/reconciliation path is the recovery mechanism; keep its safeguards.

## Files to change or audit

| File | Expected action |
| --- | --- |
| `worker/catalogAndMedia.ts` | Fix production-shaped subcategory/category UUID resolution; preserve strict parent matching. |
| `worker/productEventSync.ts` | Publish a verified D1-built KV snapshot after changes; make retry and status reporting correct. |
| `wrangler.jsonc` | Enable `CATALOG_EVENT_SYNC_ENABLED`; preserve manual sync on, auto sync off, and empty crons. |
| `scripts/test-regressions.ts` | Add production-shaped subcategory and composite-slug regression coverage. |
| `scripts/test-product-event-sync.ts` | Replace old “disabled/deferred/no KV publish” expectations; test targeted propagation, retry, and safety. |
| `src/lib/productsService.ts` | Audit existing create/update/delete event-sync calls; change only missing or incorrectly awaited propagation. |
| `src/components/admin/products/adminProductService.ts` | Audit successful single/bulk/import/variant mutations for one targeted event sync per successful ID batch. |
| `src/lib/catalogHierarchyService.ts` | Audit category-move product updates so changed IDs reach the event endpoint. |
| `src/lib/freelanceService.ts` | Audit product-row mutations and the current fire-and-forget delete sync; await/report it if this product path is meant to propagate to the catalog. |
| `src/lib/productEventSyncClient.ts` | Change only if needed to correctly classify `refresh_failed` and retry the affected IDs without claiming KV success. |
| `worker/index.ts` | Inspect existing event route/cache purge behavior; change only if required for accurate KV publication status/cache invalidation. |

Do not edit every listed file automatically. First trace the current call graph; retain files unchanged when the existing code already meets the requirement.

## Required tests

Use existing test scripts and real SQLite/mock KV patterns; do not add a new test framework.

1. **Category regression:** production-shaped snapshot subcategory rows (`sub_id`, `main_id`), a composite selected value, category rows whose `slug` is composite and `id` is UUID, and products with that UUID in `category_id`. Assert expected products are returned.
2. **Strict scope:** a subcategory for a different parent still returns zero. UUID category matching must not widen a mismatched parent scope.
3. **Single upsert:** Worker fetches only the requested ID, updates D1, publishes the D1-built KV snapshot, and a public catalog read sees the new product.
4. **Single update:** changed product data is visible in KV-backed catalog output after successful event sync.
5. **Single delete:** Supabase tombstone confirmation is required; only confirmed product IDs are deleted from D1; the published snapshot no longer includes the product.
6. **Fail-closed delete:** missing tombstone does not delete from D1 and returns a failure.
7. **No-op/retry:** unchanged product causes no D1 product write and no unnecessary KV write. A previous KV publish failure can be retried and must eventually publish even if the product row is already current in D1.
8. **Partial failure:** successfully committed D1 IDs still get reflected in KV; failed IDs remain reported for retry.
9. **Bulk:** 100 changed IDs produce one Worker request from the client and bounded Supabase ID chunks; verify there is no per-item Worker call and no full-table Supabase query.
10. **Security/config:** guest/reseller/sub-admin authorization stays enforced; event IDs only (no product payload); maximum ID bounds; auto sync remains false; manual sync true; no cron; event sync explicitly enabled.
11. **Category counts:** count metadata and snapshot contents reflect adds, updates, and deletes.

## Commands and release evidence

Run the repository’s existing checks (after installing the lockfile dependencies if needed):

```text
npx tsx scripts/test-regressions.ts
npx tsx scripts/test-product-event-sync.ts
npm run build
```

Report:

- Exact changed files.
- Each command and its actual result.
- Confirmed Worker config values.
- Verified live category counts only if actually checked; otherwise write `NOT TESTED`.
- Supabase request measurements from tests. Do not claim zero egress: targeted Supabase writes/reads and tombstone reads still count.
- KV publication status and any Cloudflare D1/KV costs or limits observed.

## Paste-ready instruction for AI Studio

Use the current uploaded project as the only edit source. Treat the earlier uploaded ZIP as read-only reference for category behavior; never replace the current project with it. Implement the requirements in this handoff and inspect each listed call site before changing it. Keep Supabase as the source of truth. For app-driven product add/update/delete, synchronize only confirmed changed IDs through the existing authenticated Worker event endpoint; do not scan all Supabase products per mutation. After D1 changes, publish a verified KV catalog snapshot built from D1 and make retries repair KV publication failures. Enable `CATALOG_EVENT_SYNC_ENABLED=true` while preserving manual sync enabled, auto sync disabled, and no crons. Fix the production subcategory snapshot shape/composite-slug/UUID match bug with strict parent validation. Add and run the listed regression/integration checks. Do not change theme, CSS, orders, or unrelated behavior. Do not run destructive SQL, invent APIs, or claim live checks that were not performed. Return a concise implementation report with files, tests, request counts, and any `NOT TESTED` items.
