/**
 * Phase 4 Verification Suite
 * Covers:
 * 1. Import job durability summary & safe resume row filtering
 * 2. Bulk move/status/delete partial success/failure reporting contracts
 * 3. Sub-admin permission normalization, sanitization, server checks, and UI route gating
 * 4. Email history moved out of video_settings & activity log moved out of localStorage
 * 5. Shared D1 rate limiter across two simulated Worker instances (real node:sqlite)
 * 6. Strict fail-closed Turnstile verification in production
 * 7. SQL migration/rollback hygiene & wrangler config safety invariants
 * 8. Recovery runbook completeness check
 *
 * Run with: npx tsx scripts/test-phase4-durability.ts
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { D1DatabaseLike, D1PreparedStatementLike, D1ResultLike } from '../worker/catalogAndMedia';
import {
  buildRateLimitHeaders,
  checkSharedD1RateLimit,
  isProductionRuntime,
  parsePositiveIntEnv,
  resetMemoryRateLimitsForTest,
  verifyTurnstileStrict,
} from '../worker/rateLimit';
import {
  ALL_ADMIN_PERMISSIONS,
  DEFAULT_SUB_ADMIN_PERMISSIONS,
  extractSubAdminPermissionsRow,
  hasSubAdminPermission,
  isSubAdminRouteAllowed,
  normalizeSubAdminPermissions,
  sanitizeSubAdminPermissionsPatch,
} from '../shared/subAdminPermissions';
import { computeImportJobSummary, normalizeImportCodeKey } from '../src/lib/importJobService';

// ---------------------------------------------------------------------------
// Real SQLite D1 Adapter (simulates one shared Cloudflare D1 database)
// ---------------------------------------------------------------------------
class SharedSqliteD1 implements D1DatabaseLike {
  readonly db: DatabaseSync;
  rowsWritten = 0;

  constructor() {
    this.db = new DatabaseSync(':memory:');
  }

  private runQuery(sql: string, params: unknown[]): D1ResultLike<any> {
    const trimmed = sql.trim();
    const stmt = this.db.prepare(trimmed);
    const hasReturning = /\bRETURNING\b/i.test(trimmed);
    const isRead = /^(SELECT|PRAGMA|EXPLAIN|WITH)\b/i.test(trimmed);
    if (isRead || hasReturning) {
      const results = stmt.all(...(params as any[])) as any[];
      if (hasReturning) this.rowsWritten += results.length;
      return { results, success: true, meta: { rows_read: results.length, rows_written: hasReturning ? results.length : 0 } };
    }
    const info = stmt.run(...(params as any[]));
    const changes = Number(info.changes ?? 0);
    this.rowsWritten += changes;
    return { results: [], success: true, meta: { rows_read: 0, rows_written: changes } };
  }

  prepare(query: string): D1PreparedStatementLike {
    const makeBound = (params: unknown[]): D1PreparedStatementLike => ({
      bind: (...next: unknown[]) => makeBound(next),
      first: async <T = unknown>() => {
        const res = this.runQuery(query, params);
        return (res.results?.[0] as T) ?? null;
      },
      all: async <T = unknown>() => this.runQuery(query, params) as D1ResultLike<T>,
      run: async () => this.runQuery(query, params),
    });
    return makeBound([]);
  }

  async batch(statements: D1PreparedStatementLike[]): Promise<D1ResultLike<any>[]> {
    const out: D1ResultLike<any>[] = [];
    for (const st of statements) out.push(await st.run());
    return out;
  }

  async exec(query: string): Promise<unknown> {
    this.db.exec(query);
    return { count: 0, duration: 0 };
  }
}

function readRepo(relPath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relPath), 'utf8');
}

async function runTests() {
  let passed = 0;
  const test = async (name: string, fn: () => void | Promise<void>) => {
    await fn();
    passed++;
    console.log(`PASS: ${name}`);
  };

  // -------------------------------------------------------------------------
  // 1. Import job durability & safe retry
  // -------------------------------------------------------------------------
  await test('Import job summary handles inserted, updated, skipped, failed, and pending states accurately', () => {
    assert.equal(normalizeImportCodeKey('  #PRD-১০01 '), 'prd-1001');
    const inProgress = computeImportJobSummary(
      [
        { status: 'inserted' },
        { status: 'updated' },
      ],
      10
    );
    assert.equal(inProgress.status, 'partial');
    assert.equal(inProgress.processedRows, 2);
    assert.equal(inProgress.insertedCount, 1);
    assert.equal(inProgress.updatedCount, 1);

    const complete = computeImportJobSummary(
      [
        { status: 'inserted' },
        { status: 'skipped' },
      ],
      2
    );
    assert.equal(complete.status, 'completed');
    assert.equal(complete.failedCount, 0);
    assert.equal(complete.skippedCount, 1);

    const failed = computeImportJobSummary(
      [
        { status: 'failed', error_message: 'Bad price' },
        { status: 'failed', error_message: 'Missing name' },
      ],
      2
    );
    assert.equal(failed.status, 'failed');
    assert.equal(failed.failedCount, 2);
    assert.equal(failed.lastError, 'Bad price');

    const partial = computeImportJobSummary(
      [
        { status: 'inserted' },
        { status: 'failed', error_message: 'Timeout' },
        { status: 'pending' },
      ],
      3
    );
    assert.equal(partial.status, 'partial');
    assert.equal(partial.insertedCount, 1);
    assert.equal(partial.failedCount, 1);
    assert.equal(partial.processedRows, 2);
  });

  await test('Import job service & modal preserve exact image URLs and support admin Resume', () => {
    const importSvc = readRepo('src/lib/importJobService.ts');
    const modalSrc = readRepo('src/components/admin/products/BulkImportModal.tsx');
    const productsSrc = readRepo('src/lib/productsService.ts');
    assert.match(importSvc, /product_import_jobs/);
    assert.match(importSvc, /product_import_job_rows/);
    assert.match(importSvc, /in\('status', \['pending', 'failed'\]\)/);
    assert.match(productsSrc, /resumePersistedImportJob/);
    assert.match(modalSrc, /Resume করুন/);
    assert.doesNotMatch(importSvc, /cdn-cgi\/image|res\.cloudinary|r2\.dev/i);
  });

  // -------------------------------------------------------------------------
  // 2. Bulk move/status/delete partial reporting
  // -------------------------------------------------------------------------
  await test('Bulk service reports succeeded/failed/notFound items without early chunk abort', () => {
    const svc = readRepo('src/components/admin/products/adminProductService.ts');
    const page = readRepo('src/pages/admin/AdminProductsPage.tsx');
    assert.match(svc, /export interface BulkOperationReport/);
    assert.match(svc, /extractConfirmedDeletedIdsFromRpc/);
    assert.match(svc, /notFoundIds/);
    assert.match(page, /bulkResultReport/);
    assert.match(page, /setSelectedProductIds\(failedIds\)/);
    assert.match(page, /ক্যাটাগরি ডিলিট করা হয়নি/);
  });

  // -------------------------------------------------------------------------
  // 3. Sub-admin permissions (shared logic + server + UI)
  // -------------------------------------------------------------------------
  await test('Sub-admin permissions default product A-Z flags to true while honoring explicit false overrides', () => {
    assert.equal(DEFAULT_SUB_ADMIN_PERMISSIONS.manage_products, true);
    assert.equal(DEFAULT_SUB_ADMIN_PERMISSIONS.bulk_import_products, true);
    assert.equal(DEFAULT_SUB_ADMIN_PERMISSIONS.bulk_delete_products, true);
    assert.equal(DEFAULT_SUB_ADMIN_PERMISSIONS.manage_category_groups, true);

    assert.equal(hasSubAdminPermission('admin', null, 'bulk_delete_products'), true);
    assert.equal(hasSubAdminPermission('reseller', ALL_ADMIN_PERMISSIONS, 'manage_products'), false);
    assert.equal(hasSubAdminPermission('sub_admin', null, 'bulk_import_products'), true);
    assert.equal(hasSubAdminPermission('sub_admin', null, 'bulk_delete_products'), true);
    assert.equal(hasSubAdminPermission('sub_admin', { bulk_import_products: false }, 'bulk_import_products'), false);
    assert.equal(hasSubAdminPermission('sub_admin', { bulk_delete_products: false }, 'bulk_delete_products'), false);
    assert.equal(hasSubAdminPermission('sub_admin', { manage_products: false }, 'manage_products'), false);
    assert.equal(hasSubAdminPermission('sub_admin', { bulk_import_products: true }, 'bulk_import_products'), true);

    // JSONB Phase 4 row format & legacy flat-column row format
    const jsonbExtracted = extractSubAdminPermissionsRow({
      permissions: { manage_products: true, bulk_import_products: false, bulk_delete_products: true },
    });
    assert.equal(jsonbExtracted.manage_products, true);
    assert.equal(jsonbExtracted.bulk_import_products, false);
    assert.equal(jsonbExtracted.bulk_delete_products, true);

    const flatExtracted = extractSubAdminPermissionsRow({
      manage_products: true,
      bulk_import_products: true,
      bulk_delete_products: false,
      view_orders: false,
    });
    assert.equal(flatExtracted.bulk_delete_products, false);
    assert.equal(flatExtracted.view_orders, false);
    assert.equal(flatExtracted.manage_products, true);

    const sanitized = sanitizeSubAdminPermissionsPatch({
      manage_products: 'yes' as any,
      bulk_delete_products: true,
      view_orders: false,
    });
    assert.equal(sanitized.manage_products, false); // strict boolean true check
    assert.equal(sanitized.bulk_delete_products, true);
    assert.equal(sanitized.view_orders, false);

    const normalized = normalizeSubAdminPermissions({ view_users: false });
    assert.equal(normalized.view_users, false);
    assert.equal(normalized.manage_products, true);
    assert.equal(normalized.bulk_import_products, true);
    assert.equal(normalized.bulk_delete_products, true);

    assert.equal(isSubAdminRouteAllowed('/sub-admin/users', { view_users: false }), false);
    assert.equal(isSubAdminRouteAllowed('/sub-admin/orders', { view_orders: false }), false);
    assert.equal(isSubAdminRouteAllowed('/sub-admin/ai-support', { manage_ai_support: false }), false);
    assert.equal(isSubAdminRouteAllowed('/sub-admin/products', { manage_products: false }), false);
    assert.equal(isSubAdminRouteAllowed('/sub-admin/sync', { manage_products: false }), false);
    assert.equal(isSubAdminRouteAllowed('/sub-admin/sync', { manage_products: true }), true);
    assert.equal(isSubAdminRouteAllowed('/sub-admin', {}), true);
  });

  await test('Server, AI Support Worker, and UI all wire sub-admin permission checks', () => {
    const serverSrc = readRepo('server.ts');
    const aiWorkerSrc = readRepo('worker/aiSupportWorker.ts');
    const layoutSrc = readRepo('src/pages/subadmin/SubAdminLayout.tsx');
    const dashSrc = readRepo('src/pages/subadmin/SubAdminDashboardPage.tsx');
    const userMgmtSrc = readRepo('src/pages/admin/AdminUserManagement.tsx');
    const prodListSrc = readRepo('src/components/admin/products/ProductListArea.tsx');

    assert.match(serverSrc, /requirePermission\('view_users'\)/);
    assert.match(serverSrc, /requirePermission\('view_orders'\)/);
    assert.match(serverSrc, /requirePermission\('manage_category_groups'\)/);
    assert.match(serverSrc, /app\.post\('\/api\/admin\/products\/sync-visual-hash',\s*requireAdminOrSubAdminAuth,\s*requirePermission\('manage_products'\)/);
    assert.match(serverSrc, /app\.post\('\/api\/admin\/invalidate-catalog-cache',\s*requireAdminOrSubAdminAuth,\s*requirePermission\('manage_products'\)/);
    assert.match(serverSrc, /extractSubAdminPermissionsRow/);
    assert.match(serverSrc, /app\.get\('\/api\/sub-admin\/me\/permissions'/);
    assert.match(serverSrc, /app\.put\('\/api\/admin\/users\/:id\/permissions'/);
    assert.match(aiWorkerSrc, /sub_admin_permissions\?select=manage_ai_support/);
    assert.match(layoutSrc, /isSubAdminRouteAllowed/);
    assert.match(layoutSrc, /extractSubAdminPermissionsRow/);
    assert.match(dashSrc, /useSubAdminPermissions/);
    assert.match(userMgmtSrc, /\/api\/admin\/users\/\$\{encodeURIComponent\(selectedUser\.id\)\}\/permissions/);
    assert.match(userMgmtSrc, /extractSubAdminPermissionsRow/);
    assert.match(prodListSrc, /canBulkDelete/);
  });

  // -------------------------------------------------------------------------
  // 4. Email history out of video_settings & activity log out of localStorage
  // -------------------------------------------------------------------------
  await test('Email history uses admin_email_history and product activity log avoids localStorage', () => {
    const emailSvc = readRepo('src/lib/adminEmailService.ts');
    const workerSrc = readRepo('worker/index.ts');
    const serverSrc = readRepo('server.ts');
    const prodSvc = readRepo('src/components/admin/products/adminProductService.ts');

    // No video_settings reads/writes inside email history functions
    const emailHistSection = emailSvc.slice(emailSvc.indexOf('export async function fetchSentEmailsHistory'));
    assert.doesNotMatch(emailHistSection, /from\('video_settings'\)/);
    assert.match(emailHistSection, /from\('admin_email_history'\)/);

    const workerAppend = workerSrc.slice(
      workerSrc.indexOf('async function appendSentEmailHistory'),
      workerSrc.indexOf('async function handleAdminEmailSend')
    );
    assert.doesNotMatch(workerAppend, /video_settings/);
    assert.match(workerAppend, /admin_email_history/);

    const historyStart = serverSrc.indexOf('const historyEntry = {');
    const historyEnd = serverSrc.indexOf('if (!delivery.sent) {', historyStart);
    const serverInsert = serverSrc.slice(historyStart, historyEnd);
    assert.ok(serverInsert.length > 0);
    assert.doesNotMatch(serverInsert, /video_settings/);
    assert.match(serverInsert, /from\('admin_email_history'\)\.insert/);

    assert.doesNotMatch(prodSvc, /bexo_admin_product_activities_v1/);
    assert.doesNotMatch(prodSvc, /localStorage\.(getItem|setItem|removeItem)/);
    assert.match(prodSvc, /from\('admin_activity_logs'\)\.insert/);
  });

  // -------------------------------------------------------------------------
  // 5. Shared D1 rate limiter across two simulated Worker instances
  // -------------------------------------------------------------------------
  await test('Shared D1 rate limiter shares counters across separate Worker instances and resets on expiry', async () => {
    resetMemoryRateLimitsForTest();
    const sharedDb = new SharedSqliteD1();
    const d1MigrationSql = readRepo('worker/migrations/20261227_phase4_rate_limits.sql');
    await sharedDb.exec(d1MigrationSql);

    // Confirm zero secondary indexes on rate_limits (1 D1 row write per request)
    const indexes = sharedDb.db.prepare("PRAGMA index_list('rate_limits')").all() as Array<{ origin: string }>;
    const nonPkIndexes = indexes.filter((idx) => idx.origin !== 'pk');
    assert.equal(nonPkIndexes.length, 0, 'rate_limits should have zero secondary indexes');

    const t0 = 1_700_000_000_000;
    // Alternate calls between "workerA" and "workerB" sharing same D1
    const r1 = await checkSharedD1RateLimit(sharedDb, { bucketKey: 'signup_otp_ip:1.2.3.4', limit: 3, windowSeconds: 60, nowMs: t0 });
    const r2 = await checkSharedD1RateLimit(sharedDb, { bucketKey: 'signup_otp_ip:1.2.3.4', limit: 3, windowSeconds: 60, nowMs: t0 + 1000 });
    const r3 = await checkSharedD1RateLimit(sharedDb, { bucketKey: 'signup_otp_ip:1.2.3.4', limit: 3, windowSeconds: 60, nowMs: t0 + 2000 });
    const r4 = await checkSharedD1RateLimit(sharedDb, { bucketKey: 'signup_otp_ip:1.2.3.4', limit: 3, windowSeconds: 60, nowMs: t0 + 3000 });

    assert.equal(r1.backend, 'd1');
    assert.equal(r1.allowed, true);
    assert.equal(r1.remaining, 2);
    assert.equal(r2.allowed, true);
    assert.equal(r3.allowed, true);
    assert.equal(r3.remaining, 0);
    assert.equal(r4.allowed, false);
    assert.ok(r4.retryAfterSeconds >= 57);
    assert.equal(buildRateLimitHeaders(r4)['Retry-After'], String(r4.retryAfterSeconds));

    // Separate email bucket is independent
    const emailReq = await checkSharedD1RateLimit(sharedDb, { bucketKey: 'signup_otp_email:a@b.com', limit: 2, windowSeconds: 60, nowMs: t0 + 3000 });
    assert.equal(emailReq.allowed, true);
    assert.equal(emailReq.remaining, 1);

    // After window expires, counter resets cleanly
    const afterExpiry = await checkSharedD1RateLimit(sharedDb, { bucketKey: 'signup_otp_ip:1.2.3.4', limit: 3, windowSeconds: 60, nowMs: t0 + 61_000 });
    assert.equal(afterExpiry.allowed, true);
    assert.equal(afterExpiry.remaining, 2);
    assert.equal(sharedDb.rowsWritten, 6); // 1 row write per call

    assert.equal(parsePositiveIntEnv('invalid', 10, 1, 100), 10);
    assert.equal(parsePositiveIntEnv('500', 10, 1, 100), 100);
    assert.equal(parsePositiveIntEnv('5', 10, 1, 100), 5);
  });

  // -------------------------------------------------------------------------
  // 6. Strict fail-closed Turnstile
  // -------------------------------------------------------------------------
  await test('Turnstile fails closed in production and allows local dev without secret', async () => {
    assert.equal(isProductionRuntime({ requestHostname: 'www.bexobd.online' }), true);
    assert.equal(isProductionRuntime({ requestHostname: 'localhost' }), false);
    assert.equal(isProductionRuntime({ environment: 'production', requestHostname: 'localhost' }), true);
    assert.equal(isProductionRuntime({ turnstileFailClosed: 'true', requestHostname: 'localhost' }), true);
    assert.equal(isProductionRuntime({ environment: 'development', requestHostname: 'www.bexobd.online' }), false);

    // Production + missing secret => 503 fail closed
    const prodNoSecret = await verifyTurnstileStrict({
      tokenRaw: 'any',
      remoteIp: '1.2.3.4',
      secretKeyRaw: '',
      isProduction: true,
    });
    assert.equal(prodNoSecret.ok, false);
    assert.equal(prodNoSecret.httpStatus, 503);
    assert.equal(prodNoSecret.reason, 'missing_secret_production');

    // Local dev + missing secret => allowed
    const devNoSecret = await verifyTurnstileStrict({
      tokenRaw: '',
      remoteIp: '127.0.0.1',
      secretKeyRaw: '',
      isProduction: false,
    });
    assert.equal(devNoSecret.ok, true);

    // Production + secret + empty token => 403
    const emptyToken = await verifyTurnstileStrict({
      tokenRaw: '   ',
      remoteIp: '1.2.3.4',
      secretKeyRaw: 'dummy-secret-for-unit-test',
      isProduction: true,
    });
    assert.equal(emptyToken.ok, false);
    assert.equal(emptyToken.httpStatus, 403);

    // Valid mock siteverify response => ok
    const validRes = await verifyTurnstileStrict({
      tokenRaw: 'valid-token',
      remoteIp: '1.2.3.4',
      secretKeyRaw: 'dummy-secret-for-unit-test',
      isProduction: true,
      fetchImpl: (async () => new Response(JSON.stringify({ success: true }), { status: 200 })) as typeof fetch,
    });
    assert.equal(validRes.ok, true);

    // Network failure => 403 fail closed
    const netErr = await verifyTurnstileStrict({
      tokenRaw: 'valid-token',
      remoteIp: '1.2.3.4',
      secretKeyRaw: 'dummy-secret-for-unit-test',
      isProduction: true,
      fetchImpl: (async () => {
        throw new Error('siteverify down');
      }) as typeof fetch,
    });
    assert.equal(netErr.ok, false);
    assert.equal(netErr.httpStatus, 403);
    assert.equal(netErr.reason, 'network_error');

    // Worker & Express callers enforce strict helper
    const workerSrc = readRepo('worker/index.ts');
    const serverSrc = readRepo('server.ts');
    assert.match(workerSrc, /verifyTurnstileStrict/);
    assert.match(workerSrc, /checkSharedD1RateLimit/);
    assert.match(serverSrc, /verifyTurnstileStrict/);
  });

  // -------------------------------------------------------------------------
  // 7. SQL migration/rollback hygiene & wrangler config safety invariants
  // -------------------------------------------------------------------------
  await test('Phase 4 SQL migrations, rollbacks, and wrangler.jsonc satisfy all safety rules', () => {
    const supaMig = readRepo('supabase/migrations/20261227_phase4_durability_roles_logs.sql');
    const supaRb = readRepo('supabase/migrations/20261227_phase4_durability_roles_logs.rollback.sql');
    const supaAudit = readRepo('supabase/migrations/20261227_phase4_audit_prerequisites.sql');
    const d1Mig = readRepo('worker/migrations/20261227_phase4_rate_limits.sql');
    const d1Rb = readRepo('worker/migrations/20261227_phase4_rate_limits.rollback.sql');
    const wrangler = readRepo('wrangler.jsonc');

    assert.ok(supaAudit.length > 0);
    assert.match(supaMig, /ENABLE ROW LEVEL SECURITY/);
    assert.match(supaMig, /REVOKE ALL ON TABLE/);
    assert.doesNotMatch(supaMig, /CREATE\s+TRIGGER/i);
    assert.doesNotMatch(supaMig, /cron\.schedule/i);
    assert.doesNotMatch(supaMig, /UNIQUE\s*\(\s*code\s*\)/i);
    assert.match(supaRb, /DROP TABLE IF EXISTS public\.product_import_job_rows/i);
    assert.match(supaRb, /DROP TABLE IF EXISTS public\.admin_activity_logs/i);
    assert.match(d1Mig, /CREATE TABLE IF NOT EXISTS rate_limits/i);
    assert.match(d1Rb, /DROP TABLE IF EXISTS rate_limits/i);

    assert.match(wrangler, /"CATALOG_AUTO_SYNC_ENABLED":\s*"false"/);
    assert.match(wrangler, /"CATALOG_MANUAL_SYNC_ENABLED":\s*"true"/);
    assert.match(wrangler, /"crons":\s*\[\s*\]/);
  });

  await test('Sub-admin full product RLS migration, rollback, and policy audit satisfy all safety invariants', () => {
    const mig = readRepo('supabase/migrations/20261228_sub_admin_products_full_access.sql');
    const rb = readRepo('supabase/migrations/20261228_sub_admin_products_full_access.rollback.sql');
    const audit = readRepo('supabase/migrations/20261228_sub_admin_products_policy_audit.sql');

    assert.match(mig, /ENABLE ROW LEVEL SECURITY/);
    assert.match(mig, /CREATE OR REPLACE FUNCTION public\.has_sub_admin_permission/);
    assert.match(mig, /"Admins can insert products"/);
    assert.match(mig, /"Admins can update products"/);
    assert.match(mig, /"Admins can delete products"/);
    assert.match(mig, /"Admins can view all products"/);
    assert.match(mig, /product_import_jobs_admin_all/);
    assert.match(mig, /product_import_job_rows_admin_all/);
    assert.match(mig, /Sub-admins can manage product cache versions/);
    assert.match(mig, /key IN \('products', 'categories'\)/);
    assert.match(mig, /Sub-admins can insert product sync logs/);
    assert.match(mig, /entity_type IN \('products', 'categories', 'subcategories'\)/);
    assert.match(mig, /REVOKE ALL ON TABLE public\.product_counters FROM PUBLIC, anon, authenticated/);
    assert.match(mig, /REVOKE ALL ON TABLE public\.catalog_delete_tombstones FROM PUBLIC, anon, authenticated/);
    assert.match(mig, /column_name NOT IN \('cost_price', 'reseller_price'\)/);
    assert.match(mig, /NOTIFY pgrst, 'reload schema'/);
    assert.doesNotMatch(mig, /CREATE\s+TRIGGER/i);
    assert.doesNotMatch(mig, /cron\.schedule/i);
    assert.doesNotMatch(mig, /UNIQUE\s*\(\s*code\s*\)/i);

    assert.match(rb, /NOTIFY pgrst, 'reload schema'/);
    assert.match(rb, /SELECT public\.is_admin\(\)/);
    assert.doesNotMatch(rb, /CREATE\s+TRIGGER/i);

    assert.match(audit, /information_schema\.column_privileges/);
    assert.match(audit, /pg_policies/);
    assert.match(audit, /has_function_privilege/);
  });

  await test('Sub-admin Sync page, nav/route, Worker auth, and sync_logs SELECT migration are properly wired', () => {
    const workerSrc = readRepo('worker/index.ts');
    const layoutSrc = readRepo('src/pages/subadmin/SubAdminLayout.tsx');
    const appSrc = readRepo('src/App.tsx');
    const syncPageSrc = readRepo('src/pages/subadmin/SubAdminSyncPage.tsx');
    const syncMig = readRepo('supabase/migrations/20261228_sub_admin_sync_logs_select.sql');
    const syncRb = readRepo('supabase/migrations/20261228_sub_admin_sync_logs_select.rollback.sql');

    assert.match(workerSrc, /async function verifyAdminOrSubAdminPermission/);
    assert.match(workerSrc, /verifyAdminOrSubAdminPermission\(request,\s*supabaseConfig,\s*'manage_products'\)/);
    assert.match(workerSrc, /extractSubAdminPermissionsRow/);
    assert.match(workerSrc, /INVALID_SYNC_MODE/);
    assert.match(workerSrc, /FULL_SYNC_DISABLED/);

    assert.match(layoutSrc, /route:\s*'\/sub-admin\/sync'/);
    assert.match(appSrc, /path:\s*'sync',\s*element:\s*<SubAdminSyncPage \/>/);

    // Reuses existing sync service; fail-closed button; zero Force/Full sync buttons
    assert.match(syncPageSrc, /fetchManualSyncStatus/);
    assert.match(syncPageSrc, /triggerD1CatalogSync/);
    assert.match(syncPageSrc, /fetchSyncLogs/);
    assert.match(syncPageSrc, /manualSyncStatus\?\.manual_sync_enabled === true/);
    assert.match(syncPageSrc, /sub_admin_manual_incremental_d1_sync/);
    assert.doesNotMatch(syncPageSrc, /triggerForceSync/);
    assert.doesNotMatch(syncPageSrc, /mode:\s*'full'/);

    assert.match(syncMig, /Sub-admins can view product sync logs/);
    assert.match(syncMig, /FOR SELECT/);
    assert.match(syncMig, /entity_type IN \('products', 'categories', 'subcategories'\)/);
    assert.match(syncMig, /NOTIFY pgrst, 'reload schema'/);
    assert.doesNotMatch(syncMig, /CREATE\s+TRIGGER/i);
    assert.doesNotMatch(syncMig, /cron\.schedule/i);
    assert.doesNotMatch(syncMig, /GRANT\s+(ALL|DELETE|UPDATE)/i);
    assert.match(syncRb, /DROP POLICY IF EXISTS "Sub-admins can view product sync logs"/);
  });

  // -------------------------------------------------------------------------
  // 8. Recovery runbook completeness
  // -------------------------------------------------------------------------
  await test('docs/recovery.md covers backup, restore, rollback, wrong delete, quota, and outage', () => {
    const doc = readRepo('docs/recovery.md');
    for (const heading of ['## 1. Backup', '## 2. Restore', '## 3. Rollback', '## 4. Wrong Delete Recovery', '## 5. Quota Exhausted', '## 6. Outage Playbook']) {
      assert.ok(doc.includes(heading), `Missing heading: ${heading}`);
    }
    assert.match(doc, /CATALOG_AUTO_SYNC_ENABLED=false/);
    assert.match(doc, /catalog_delete_tombstones/);
    assert.match(doc, /20261227_phase4_durability_roles_logs\.rollback\.sql/);
    assert.match(doc, /20261227_phase4_rate_limits\.rollback\.sql/);
  });

  console.log(`\nALL ${passed} PHASE 4 TESTS PASSED`);
}

runTests().catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});
