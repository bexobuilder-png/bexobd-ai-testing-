import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  RefreshCw,
  CheckCircle2,
  XCircle,
  Zap,
  Search,
  Database,
  Layers,
  Package,
  FolderTree,
  Clock,
  AlertTriangle,
  Filter
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import {
  fetchSyncLogs,
  fetchManualSyncStatus,
  triggerForceSync,
  triggerD1CatalogSync,
  type SyncLogEntry,
  type CacheVersionRow,
  type ManualCatalogSyncStatus
} from '../../lib/syncLogService';
import { GlassButton } from '@/components/liquid-glass';

function formatSyncTimestamp(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('bn-BD', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function getEntityMeta(entity: string) {
  switch (entity) {
    case 'categories':
      return {
        label: 'Categories',
        bnLabel: 'মেইন ক্যাটাগরি',
        icon: Layers,
        badgeClass: 'bg-blue-50 dark:bg-blue-950/30 text-blue-700 dark:text-blue-400 border-blue-200 dark:border-blue-900/60',
      };
    case 'subcategories':
      return {
        label: 'Subcategories',
        bnLabel: 'সাব-ক্যাটাগরি',
        icon: FolderTree,
        badgeClass: 'bg-indigo-50 dark:bg-indigo-950/30 text-indigo-700 dark:text-indigo-400 border-indigo-200 dark:border-indigo-900/60',
      };
    case 'products':
      return {
        label: 'Products',
        bnLabel: 'প্রোডাক্ট',
        icon: Package,
        badgeClass: 'bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-400 border-amber-200 dark:border-amber-900/60',
      };
    case 'force_sync':
      return {
        label: 'Force Sync',
        bnLabel: 'ফোর্স সিঙ্ক',
        icon: Zap,
        badgeClass: 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-900/60',
      };
    default:
      return {
        label: entity || 'System',
        bnLabel: entity || 'সিস্টেম',
        icon: Database,
        badgeClass: 'bg-zinc-100 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800',
      };
  }
}

function getActionLabel(action: string): string {
  switch (action) {
    case 'create':
      return 'তৈরি (Create)';
    case 'update':
      return 'আপডেট (Update)';
    case 'delete':
      return 'ডিলিট (Delete)';
    case 'bulk_move':
      return 'বাল্ক মুভ (Bulk Move)';
    case 'bulk_update':
      return 'বাল্ক আপডেট (Bulk Update)';
    case 'bulk_delete':
      return 'বাল্ক ডিলিট (Bulk Delete)';
    case 'force_sync':
      return 'ক্যাশ ইনভ্যালিডেশন (Force Sync)';
    default:
      return action || 'Sync';
  }
}

export default function AdminSyncLogsPage() {
  const { user, profile } = useAuth();
  const actorEmail = user?.email || profile?.email || undefined;

  const [logs, setLogs] = useState<SyncLogEntry[]>([]);
  const [cacheVersions, setCacheVersions] = useState<CacheVersionRow[]>([]);
  const [manualSyncStatus, setManualSyncStatus] = useState<ManualCatalogSyncStatus | null>(null);
  const [requiresMigration, setRequiresMigration] = useState(false);
  const [loading, setLoading] = useState(true);
  const [forceSyncing, setForceSyncing] = useState(false);
  const [manualSyncing, setManualSyncing] = useState(false);
  const [entityFilter, setEntityFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'success' | 'failed'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [toast, setToast] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

  const showToast = (text: string, type: 'success' | 'error' = 'success') => {
    setToast({ text, type });
    setTimeout(() => setToast(null), 4500);
  };

  const loadLogs = useCallback(async () => {
    setLoading(true);
    const [res, statusRes] = await Promise.all([
      fetchSyncLogs(50),
      fetchManualSyncStatus(),
    ]);
    setLogs(res.logs);
    setCacheVersions(res.cacheVersions);
    setManualSyncStatus(statusRes);
    setRequiresMigration(res.requiresMigration);
    if (res.error && !res.requiresMigration) {
      showToast(`সিঙ্ক লগ লোড করতে সমস্যা: ${res.error}`, 'error');
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadLogs();
    const handleUpdated = () => {
      void loadLogs();
    };
    window.addEventListener('bexo_sync_logs_updated', handleUpdated);
    return () => window.removeEventListener('bexo_sync_logs_updated', handleUpdated);
  }, [loadLogs]);

  const handleForceSync = async () => {
    if (forceSyncing) return;
    setForceSyncing(true);
    const res = await triggerForceSync(actorEmail);
    setForceSyncing(false);

    if (res.success) {
      showToast('সকল ইউজার ডিভাইসের ক্যাশ ইনভ্যালিডেট ও Force Sync সম্পন্ন হয়েছে।');
    } else {
      showToast(`Force Sync ব্যর্থ হয়েছে: ${res.error || 'অজানা ত্রুটি'}`, 'error');
    }
    await loadLogs();
  };

  const isAutoSyncOn = manualSyncStatus?.auto_sync_enabled === true;
  const isManualSwitchOn = manualSyncStatus?.manual_sync_enabled === true;
  const isLockActive = manualSyncStatus?.lock?.active === true;
  const hasMoreToResume = Boolean(
    manualSyncStatus?.checkpoint?.has_more || manualSyncStatus?.tombstone_checkpoint?.has_more
  );
  const isManualSyncDisabled = loading || manualSyncing || !isManualSwitchOn || isLockActive;
  const manualSyncDisabledReason = loading
    ? 'সিঙ্ক স্ট্যাটাস লোড হচ্ছে...'
    : manualSyncing
      ? 'ইনক্রিমেন্টাল সিঙ্ক চলছে...'
      : isLockActive
        ? 'অন্য একটি সিঙ্ক চলছে'
        : !isManualSwitchOn
          ? manualSyncStatus?.fetch_error
            ? `স্ট্যাটাস যাচাই ব্যর্থ: ${manualSyncStatus.fetch_error}`
            : 'CATALOG_MANUAL_SYNC_ENABLED বন্ধ আছে'
          : 'শুধু পরিবর্তিত ও ডিলিট হওয়া রো সিঙ্ক করুন';

  const handleManualIncrementalSync = async () => {
    if (isManualSyncDisabled) return;
    setManualSyncing(true);
    const res = await triggerD1CatalogSync({ actorEmail });
    setManualSyncing(false);

    if (res.success || res.sync_status === 'partial') {
      const prodW = res.d1_product_rows_written ?? res.rows_written ?? 0;
      const metaW = res.d1_meta_rows_written ?? 0;
      const cvTag = res.cache_version ? `, v${res.cache_version}` : '';
      showToast(
        res.sync_status === 'partial'
          ? `আংশিক সিঙ্ক সম্পন্ন (আরো বাকি আছে): changed=${res.rows_changed ?? 0} (+${res.inserted ?? 0}/~${res.updated ?? 0}/-${res.deleted ?? 0}), product_w=${prodW}, meta_w=${metaW}${cvTag}`
          : `ইনক্রিমেন্টাল সিঙ্ক সম্পন্ন: changed=${res.rows_changed ?? 0} (+${res.inserted ?? 0}/~${res.updated ?? 0}/-${res.deleted ?? 0}), product_w=${prodW}, meta_w=${metaW}, kv=${res.snapshot_published ? 'published' : 'unchanged'}${cvTag}`
      );
    } else {
      showToast(`Manual Incremental Sync ব্যর্থ হয়েছে: ${res.error || 'অজানা ত্রুটি'}`, 'error');
    }
    await loadLogs();
  };

  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return logs.filter((entry) => {
      if (entityFilter !== 'all' && entry.entity_type !== entityFilter) return false;
      if (statusFilter !== 'all' && entry.status !== statusFilter) return false;
      if (q) {
        const hay = `${entry.entity_type} ${entry.action} ${entry.target_name} ${entry.details} ${entry.actor_email || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [logs, entityFilter, statusFilter, searchQuery]);

  const summaryStats = useMemo(() => {
    const total = logs.length;
    const successCount = logs.filter((l) => l.status === 'success').length;
    const failedCount = logs.filter((l) => l.status === 'failed').length;
    return { total, successCount, failedCount };
  }, [logs]);

  return (
    <div className="space-y-5 pb-16 text-xs">
      {toast && (
        <div
          className={`fixed top-16 right-6 z-[100] px-4 py-3 rounded-[10px] shadow-sm flex items-center gap-2 text-xs font-semibold border ${
            toast.type === 'error'
              ? 'bg-rose-50 dark:bg-rose-950/90 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-900'
              : 'bg-emerald-50 dark:bg-emerald-950/90 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900'
          }`}
        >
          {toast.type === 'error' ? (
            <XCircle className="w-4 h-4 shrink-0" strokeWidth={1.5} />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0" strokeWidth={1.5} />
          )}
          <span>{toast.text}</span>
        </div>
      )}

      {/* Header */}
      <div className="bg-white dark:bg-[#111113] rounded-xl border border-zinc-200 dark:border-zinc-800 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-[10px] bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900/60 text-[#104b98] dark:text-blue-400 flex items-center justify-center shrink-0">
            <RefreshCw className="w-5 h-5" strokeWidth={1.5} />
          </div>
          <div>
            <h1 className="text-base sm:text-lg font-bold text-zinc-900 dark:text-zinc-100">
              Sync Logs (ডাটা সিঙ্ক লগ)
            </h1>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              সর্বশেষ ৫০টি ক্যাটাগরি, সাব-ক্যাটাগরি ও প্রোডাক্ট সিঙ্ক ইভেন্ট এবং ইউজার ডিভাইস ক্যাশ ইনভ্যালিডেশন স্ট্যাটাস।
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <GlassButton
            type="button"
            onClick={() => void loadLogs()}
            disabled={loading}
            className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-[10px] border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 text-xs font-semibold cursor-pointer disabled:opacity-60 transition-colors whitespace-nowrap"
           material="tinted" tint={0.5}>
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} strokeWidth={1.5} />
            <span>রিফ্রেশ</span>
          </GlassButton>

          <GlassButton
            type="button"
            onClick={() => void handleManualIncrementalSync()}
            disabled={isManualSyncDisabled}
            title={manualSyncDisabledReason}
            className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-[10px] border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-zinc-800 dark:text-zinc-200 text-xs font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
           material="tinted" tint={0.5}>
            <Database className={`w-3.5 h-3.5 ${manualSyncing ? 'animate-pulse text-[#c2410c]' : 'text-[#104b98] dark:text-blue-400'}`} strokeWidth={1.5} />
            <span>
              {manualSyncing
                ? 'সিঙ্ক হচ্ছে...'
                : hasMoreToResume
                  ? 'Resume Incremental Sync'
                  : 'Manual Incremental Sync'}
            </span>
          </GlassButton>

          <GlassButton
            type="button"
            onClick={handleForceSync}
            disabled={forceSyncing}
            className="h-9 inline-flex items-center gap-2 px-4 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white text-xs font-semibold cursor-pointer disabled:opacity-60 transition-colors whitespace-nowrap"
           material="tinted" tint={0.5}>
            <Zap className={`w-3.5 h-3.5 ${forceSyncing ? 'animate-spin' : ''}`} strokeWidth={1.5} />
            <span>{forceSyncing ? 'সিঙ্ক হচ্ছে...' : 'Force Sync'}</span>
          </GlassButton>
        </div>
      </div>

      {/* Manual Incremental Sync Status Panel (Last Sync Time, Changed Rows, Errors) */}
      <div className="bg-white dark:bg-[#111113] rounded-xl border border-zinc-200 dark:border-zinc-800 p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-[#104b98] dark:text-blue-400 shrink-0" strokeWidth={1.5} />
            <h2 className="text-xs font-bold text-zinc-900 dark:text-zinc-100">
              Manual Incremental D1/KV Sync Status
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
            <span
              className={`px-2 py-0.5 rounded-md border ${
                isAutoSyncOn
                  ? 'border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300'
                  : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300'
              }`}
            >
              Auto Sync: {loading ? 'যাচাই হচ্ছে...' : isAutoSyncOn ? 'চালু (ON)' : 'বন্ধ (OFF)'}
            </span>
            <span
              className={`px-2 py-0.5 rounded-md border ${
                isManualSwitchOn
                  ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400'
                  : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400'
              }`}
            >
              Manual Switch: {loading ? 'যাচাই হচ্ছে...' : manualSyncStatus?.fetch_error ? 'অজানা (Error)' : isManualSwitchOn ? 'চালু (ON)' : 'বন্ধ (OFF)'}
            </span>
            {manualSyncStatus?.last_run?.cache_version != null && (
              <span className="px-2 py-0.5 rounded-md border border-blue-200 dark:border-blue-900/60 bg-blue-50 dark:bg-blue-950/30 text-[#104b98] dark:text-blue-400 font-mono tabular-nums">
                Version: v{manualSyncStatus.last_run.cache_version}
              </span>
            )}
            {hasMoreToResume && (
              <span className="px-2 py-0.5 rounded-md border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300">
                Resume বাকি আছে
              </span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-[10px] border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 p-3">
            <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">সর্বশেষ সিঙ্ক সময়</p>
            <p className="text-xs font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-100 mt-1">
              {formatSyncTimestamp(manualSyncStatus?.last_sync_at || undefined)}
            </p>
            <p className="text-[10px] text-zinc-500 dark:text-zinc-400 mt-0.5">
              অবস্থা: {manualSyncStatus?.last_sync_status || 'idle'}
            </p>
          </div>

          <div className="rounded-[10px] border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 p-3">
            <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">পরিবর্তিত রো (সর্বশেষ রান)</p>
            <p className="text-sm font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-100 mt-1">
              {manualSyncStatus?.last_run?.rows_changed ?? 0}
            </p>
            <p className="text-[10px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400 mt-0.5">
              চেষ্টা: {manualSyncStatus?.last_run?.attempted_count ?? 0} | +{manualSyncStatus?.last_run?.inserted ?? 0} / ~{manualSyncStatus?.last_run?.updated ?? 0} / -{manualSyncStatus?.last_run?.deleted ?? 0} | ব্যর্থ: {manualSyncStatus?.last_run?.failed_count ?? 0}
            </p>
          </div>

          <div className="rounded-[10px] border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 p-3">
            <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">D1 রাইট (আজকের সীমা)</p>
            <p className="text-sm font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-100 mt-1">
              {(manualSyncStatus?.daily_guard?.rows_written_today ?? 0).toLocaleString()} /{' '}
              {(manualSyncStatus?.daily_guard?.limit ?? 90000).toLocaleString()}
            </p>
            <p className="text-[10px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400 mt-0.5">
              প্রোডাক্ট: {manualSyncStatus?.last_run?.d1_product_rows_written ?? manualSyncStatus?.last_run?.rows_written ?? 0} | মেটা: {manualSyncStatus?.last_run?.d1_meta_rows_written ?? 0}
            </p>
          </div>

          <div className="rounded-[10px] border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 p-3">
            <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">সর্বশেষ ত্রুটি (Error)</p>
            <p
              className={`text-xs mt-1 break-words ${
                manualSyncStatus?.last_error || manualSyncStatus?.fetch_error
                  ? 'font-semibold text-rose-600 dark:text-rose-400'
                  : 'text-emerald-700 dark:text-emerald-400 font-medium'
              }`}
            >
              {manualSyncStatus?.last_error || manualSyncStatus?.fetch_error || 'কোনো ত্রুটি নেই'}
            </p>
          </div>
        </div>
      </div>

      {/* Migration Notice (shown only when public.sync_logs is not created yet) */}
      {requiresMigration && (
        <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 rounded-xl p-4 flex items-start gap-3">
          <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" strokeWidth={1.5} />
          <div className="text-xs text-amber-900 dark:text-amber-200 space-y-1">
            <p className="font-bold">
              ক্রস-ডিভাইস পার্সিস্টেন্ট Sync Logs সংরক্ষণের জন্য Supabase-এ <code className="bg-amber-100 dark:bg-amber-900/50 px-1.5 py-0.5 rounded font-mono">sync_logs</code> টেবিল তৈরি করুন।
            </p>
            <p className="text-amber-800 dark:text-amber-300">
              Supabase SQL Editor-এ <code className="bg-amber-100 dark:bg-amber-900/50 px-1.5 py-0.5 rounded font-mono">supabase/sync-logs-setup.sql</code> (অথবা <code className="bg-amber-100 dark:bg-amber-900/50 px-1.5 py-0.5 rounded font-mono">supabase/fix-categories-products-sync.sql</code>) রান করুন। ততক্ষণ পর্যন্ত এই ডিভাইসের লোকাল সিঙ্ক লগ এবং লাইভ <code className="font-mono">cache_versions</code> দেখানো হচ্ছে।
            </p>
          </div>
        </div>
      )}

      {/* Summary + Live Cache Versions Strip */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-4 grid grid-cols-3 gap-3">
          <div className="bg-white dark:bg-[#111113] rounded-xl border border-zinc-200 dark:border-zinc-800 p-4">
            <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">মোট ইভেন্ট</p>
            <p className="text-xl font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-100 mt-1">{summaryStats.total}</p>
          </div>
          <div className="bg-white dark:bg-[#111113] rounded-xl border border-zinc-200 dark:border-zinc-800 p-4">
            <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">সফল</p>
            <p className="text-xl font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-1">{summaryStats.successCount}</p>
          </div>
          <div className="bg-white dark:bg-[#111113] rounded-xl border border-zinc-200 dark:border-zinc-800 p-4">
            <p className="text-[11px] font-medium text-rose-700 dark:text-rose-400">ব্যর্থ</p>
            <p className="text-xl font-bold font-mono tabular-nums text-rose-600 dark:text-rose-400 mt-1">{summaryStats.failedCount}</p>
          </div>
        </div>

        <div className="lg:col-span-8 bg-white dark:bg-[#111113] rounded-xl border border-zinc-200 dark:border-zinc-800 p-4 flex flex-col justify-center">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 flex items-center gap-1.5">
              <Database className="w-3.5 h-3.5 text-[#104b98] dark:text-blue-400" strokeWidth={1.5} />
              লাইভ রিমোট Cache Versions (সকল ইউজার ডিভাইস)
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {cacheVersions.length > 0 ? (
              cacheVersions.map((cv) => (
                <div
                  key={cv.key}
                  className="inline-flex items-center gap-2 px-3 py-1.5 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs"
                >
                  <span className="font-semibold text-zinc-700 dark:text-zinc-300">{cv.key}</span>
                  <span className="px-1.5 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-900/60 text-[#104b98] dark:text-blue-400 font-mono font-semibold tabular-nums text-[11px]">
                    v{cv.version}
                  </span>
                </div>
              ))
            ) : (
              <span className="text-xs text-zinc-400">কোনো রিমোট cache_versions পাওয়া যায়নি</span>
            )}
          </div>
        </div>
      </div>

      {/* Filters & Search */}
      <div className="bg-white dark:bg-[#111113] rounded-xl border border-zinc-200 dark:border-zinc-800 p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-500 dark:text-zinc-400 mr-1">
            <Filter className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span>ফিল্টার:</span>
          </div>
          {[
            { id: 'all', label: 'সব' },
            { id: 'categories', label: 'ক্যাটাগরি' },
            { id: 'subcategories', label: 'সাব-ক্যাটাগরি' },
            { id: 'products', label: 'প্রোডাক্ট' },
            { id: 'force_sync', label: 'Force Sync' },
          ].map((opt) => (
            <GlassButton
              key={opt.id}
              type="button"
              onClick={() => setEntityFilter(opt.id)}
              className={`h-8 px-3 rounded-[8px] text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                entityFilter === opt.id
                  ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 border-zinc-900 dark:border-zinc-100'
                  : 'bg-zinc-50 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800'
              }`}
             size="sm" material="tinted" tint={0.5}>
              {opt.label}
            </GlassButton>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | 'success' | 'failed')}
            className="h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-xs font-semibold text-zinc-700 dark:text-zinc-300 focus:outline-none focus:border-[#c2410c]"
          >
            <option value="all">সব স্ট্যাটাস</option>
            <option value="success">শুধু সফল</option>
            <option value="failed">শুধু ব্যর্থ</option>
          </select>

          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" strokeWidth={1.5} />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="নাম বা বিবরণ খুঁজুন..."
              className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] pl-8 pr-3 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:bg-white dark:focus:bg-zinc-950 focus:border-[#c2410c]"
            />
          </div>
        </div>
      </div>

      {/* Sync Events List (Last 50) */}
      <div className="bg-white dark:bg-[#111113] rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
        {loading ? (
          <div className="p-10 text-center space-y-2">
            <RefreshCw className="w-5 h-5 text-[#c2410c] animate-spin mx-auto" strokeWidth={1.5} />
            <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">সর্বশেষ ৫০টি সিঙ্ক লগ লোড হচ্ছে...</p>
          </div>
        ) : filteredLogs.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Database className="w-7 h-7 text-zinc-300 dark:text-zinc-700 mx-auto" strokeWidth={1.5} />
            <p className="text-sm font-bold text-zinc-700 dark:text-zinc-300">কোনো সিঙ্ক লগ পাওয়া যায়নি</p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              নতুন ক্যাটাগরি/প্রোডাক্ট তৈরি, আপডেট বা Force Sync করলে এখানে লগ দেখা যাবে।
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                  <th className="py-3 px-4">স্ট্যাটাস</th>
                  <th className="py-3 px-4">ধরন (Entity)</th>
                  <th className="py-3 px-4">অ্যাকশন ও টার্গেট</th>
                  <th className="py-3 px-4">বিস্তারিত</th>
                  <th className="py-3 px-4">সময়</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800 text-xs">
                {filteredLogs.map((log) => {
                  const meta = getEntityMeta(log.entity_type);
                  const EntityIcon = meta.icon;
                  const isSuccess = log.status === 'success';
                  const isPartial = log.status === 'partial';
                  return (
                    <tr key={log.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-900/60 transition-colors">
                      <td className="py-3 px-4 whitespace-nowrap">
                        {isSuccess ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/60 font-semibold text-[11px]">
                            <CheckCircle2 className="w-3 h-3" strokeWidth={1.5} />
                            <span>সফল</span>
                          </span>
                        ) : isPartial ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-900/60 font-semibold text-[11px]">
                            <AlertTriangle className="w-3 h-3" strokeWidth={1.5} />
                            <span>আংশিক</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-900/60 font-semibold text-[11px]">
                            <XCircle className="w-3 h-3" strokeWidth={1.5} />
                            <span>ব্যর্থ</span>
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border font-semibold text-[11px] ${meta.badgeClass}`}
                        >
                          <EntityIcon className="w-3 h-3" strokeWidth={1.5} />
                          <span>{meta.bnLabel}</span>
                        </span>
                      </td>

                      <td className="py-3 px-4">
                        <div className="font-semibold text-zinc-900 dark:text-zinc-100">{log.target_name || '—'}</div>
                        <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 flex items-center gap-2">
                          <span>{getActionLabel(log.action)}</span>
                          {log.cache_version != null && (
                            <span className="px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 font-mono tabular-nums text-[10px]">
                              v{log.cache_version}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-4 max-w-md">
                        <p className={`text-xs ${isSuccess ? 'text-zinc-600 dark:text-zinc-400' : 'text-rose-600 dark:text-rose-400 font-semibold'}`}>
                          {log.details || '—'}
                        </p>
                        {log.actor_email && (
                          <p className="text-[10px] text-zinc-400 mt-0.5 font-mono">{log.actor_email}</p>
                        )}
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap text-[11px] text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
                        <div className="inline-flex items-center gap-1">
                          <Clock className="w-3 h-3 text-zinc-400" strokeWidth={1.5} />
                          <span>{formatSyncTimestamp(log.created_at)}</span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
