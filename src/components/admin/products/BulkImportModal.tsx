import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Upload,
  FileSpreadsheet,
  CheckCircle2,
  AlertCircle,
  RotateCcw,
  Layers,
  AlertTriangle,
  History,
  Play,
} from 'lucide-react';
import { MainCategorySection, toBengaliNumber } from '../../../data/categoryCatalog';
import {
  AtomicImportRowResult,
  BULK_UPSERT_BATCH_SIZE,
  BulkImportBatchFailure,
  BulkUpsertBatchProgress,
  importParsedProductsAtomically,
  resumePersistedImportJob,
  retryAtomicImportBatches,
} from '../../../lib/productsService';
import {
  retryFailedProductSync,
  type ProductEventSyncOutcome,
} from '../../../lib/productEventSyncClient';
import {
  listRecentImportJobs,
  type ProductImportJobRecord,
} from '../../../lib/importJobService';
import {
  BulkImportMode,
  parseBulkImportInput,
} from '../../../lib/bulkImportParser';
import { GlassButton } from '@/components/liquid-glass';

interface BulkImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => Promise<void>;
  categoriesHierarchy: MainCategorySection[];
  defaultMainCategoryId?: string;
  defaultSubcategoryId?: string;
}

const PREVIEW_ROW_LIMIT = 50;

const SAMPLE_CSV = `name,code,reseller_price,regular_price,stock_quantity,is_active,description,image_url,stock_status
Cotton Polo T-Shirt,150501,320,490,25,true,"100% Cotton Polo
Available sizes: M, L, XL
Care: Cold wash",https://shopbasebd.com/uploads/sample-polo.jpg,in_stock
Premium Panjabi Set,150502,750,1150,0,no,"Festive Panjabi Set
Embroidery collar",https://shopbasebd.com/uploads/sample-panjabi.jpg,out_of_stock`;

export default function BulkImportModal({
  isOpen,
  onClose,
  onSuccess,
  categoriesHierarchy,
  defaultMainCategoryId,
  defaultSubcategoryId,
}: BulkImportModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [rawInput, setRawInput] = useState('');
  const [selectedMainId, setSelectedMainId] = useState(
    defaultMainCategoryId || categoriesHierarchy[0]?.id || ''
  );
  const [selectedSubId, setSelectedSubId] = useState(
    defaultSubcategoryId || categoriesHierarchy[0]?.subcategories[0]?.id || ''
  );
  const [importMode, setImportMode] = useState<BulkImportMode>('skip');
  const [previewFilter, setPreviewFilter] = useState<'all' | 'valid' | 'error'>('all');
  const [isImporting, setIsImporting] = useState(false);
  const [progress, setProgress] = useState<BulkUpsertBatchProgress | null>(null);
  const [failedBatches, setFailedBatches] = useState<BulkImportBatchFailure[]>([]);
  const [rowResults, setRowResults] = useState<AtomicImportRowResult[]>([]);
  const [parseError, setParseError] = useState<string | null>(null);
  const [summaryMessage, setSummaryMessage] = useState<string | null>(null);
  const [activeFileName, setActiveFileName] = useState<string | null>(null);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [recentJobs, setRecentJobs] = useState<ProductImportJobRecord[]>([]);
  const [jobsTableMissing, setJobsTableMissing] = useState(false);
  const [resumingJobId, setResumingJobId] = useState<string | null>(null);
  const [pendingD1SyncFailure, setPendingD1SyncFailure] = useState<ProductEventSyncOutcome | null>(null);
  const [retryingD1Sync, setRetryingD1Sync] = useState(false);

  const handleRetryD1Sync = async () => {
    if (!pendingD1SyncFailure || retryingD1Sync) return;
    setRetryingD1Sync(true);
    try {
      const outcome = await retryFailedProductSync(pendingD1SyncFailure);
      if (outcome.ok || outcome.disabled || outcome.failedIds.length === 0) {
        setPendingD1SyncFailure(null);
      } else {
        setPendingD1SyncFailure(outcome);
      }
    } finally {
      setRetryingD1Sync(false);
    }
  };

  const refreshRecentJobs = useCallback(async () => {
    const res = await listRecentImportJobs(8);
    setRecentJobs(res.jobs);
    setJobsTableMissing(Boolean(res.tableMissing));
  }, []);

  useEffect(() => {
    if (isOpen) {
      void refreshRecentJobs();
    }
  }, [isOpen, refreshRecentJobs]);

  const activeMainCat = useMemo(
    () => categoriesHierarchy.find((c) => c.id === selectedMainId) || categoriesHierarchy[0],
    [categoriesHierarchy, selectedMainId]
  );

  const matchedSubCat = useMemo(
    () =>
      activeMainCat?.subcategories.find((s) => s.id === selectedSubId || s.slug === selectedSubId) ||
      activeMainCat?.subcategories[0],
    [activeMainCat, selectedSubId]
  );

  // Memoized: parses CSV/JSON ONLY when input text or import mode changes (never on progress/filter renders)
  const parsedResult = useMemo(
    () =>
      parseBulkImportInput(rawInput, {
        mode: importMode,
        defaultMainCategoryId: activeMainCat?.id,
        defaultMainCategoryName: activeMainCat?.nameBn,
        defaultSubcategoryId: matchedSubCat?.id,
        defaultSubcategoryName: matchedSubCat?.name,
      }),
    [rawInput, importMode, activeMainCat?.id, activeMainCat?.nameBn, matchedSubCat?.id, matchedSubCat?.name]
  );

  const filteredPreviewRows = useMemo(() => {
    const source =
      previewFilter === 'valid'
        ? parsedResult.validRows
        : previewFilter === 'error'
        ? parsedResult.errorRows
        : parsedResult.rows;
    return source.slice(0, PREVIEW_ROW_LIMIT);
  }, [parsedResult, previewFilter]);

  const serverErrorResults = useMemo(
    () => rowResults.filter((r) => r.status === 'error'),
    [rowResults]
  );

  if (!isOpen) return null;

  const currentParseErr = parsedResult.fileError;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      setRawInput(text);
      setActiveFileName(file.name || null);
      setActiveJobId(null);
      setParseError(null);
      setSummaryMessage(null);
      setFailedBatches([]);
      setRowResults([]);
      setProgress(null);
      setPreviewFilter('all');
    } catch {
      setParseError('ফাইল পড়তে সমস্যা হয়েছে।');
    } finally {
      e.target.value = '';
    }
  };

  const handleStartImport = async () => {
    if (currentParseErr) {
      setParseError(currentParseErr);
      return;
    }
    if (parsedResult.validRows.length === 0) {
      setParseError('ইমপোর্ট করার জন্য কোনো বৈধ SKU-যুক্ত রো পাওয়া যায়নি।');
      return;
    }

    setIsImporting(true);
    setParseError(null);
    setSummaryMessage(null);
    setFailedBatches([]);
    setRowResults([]);
    setProgress({
      completedBatches: 0,
      totalBatches: Math.ceil(parsedResult.validRows.length / BULK_UPSERT_BATCH_SIZE),
      processedRows: 0,
      totalRows: parsedResult.validRows.length,
      insertedCount: 0,
      updatedCount: 0,
      skippedDuplicates: 0,
      errorCount: 0,
      failedBatchCount: 0,
    });

    const res = await importParsedProductsAtomically(parsedResult.validRows, {
      mode: importMode,
      batchSize: BULK_UPSERT_BATCH_SIZE,
      defaultMainCategoryId: activeMainCat?.id,
      defaultMainCategoryName: activeMainCat?.nameBn,
      defaultSubcategoryId: matchedSubCat?.id,
      defaultSubcategoryName: matchedSubCat?.name,
      fileName: activeFileName,
      onJobCreated: (id) => setActiveJobId(id),
      onProgress: (p) => setProgress(p),
    });

    setIsImporting(false);
    setActiveJobId(res.jobId || null);
    setFailedBatches(res.failedBatches);
    setRowResults(res.rowResults || []);
    if (res.d1Sync && !res.d1Sync.ok && !res.d1Sync.disabled && res.d1Sync.failedIds.length > 0) {
      setPendingD1SyncFailure(res.d1Sync);
    } else if (res.d1Sync?.ok) {
      setPendingD1SyncFailure(null);
    }
    void refreshRecentJobs();

    if (res.insertedCount > 0 || (res.updatedCount || 0) > 0) {
      await onSuccess();
    }

    if (res.failedBatches.length === 0) {
      const excludedNote =
        parsedResult.errorRows.length > 0
          ? ` | প্রিভিউতে ত্রুটির কারণে বাদ: ${toBengaliNumber(parsedResult.errorRows.length)}`
          : '';
      const serverErrNote =
        (res.errorCount || 0) > 0
          ? ` | সার্ভার রো ত্রুটি: ${toBengaliNumber(res.errorCount || 0)}`
          : '';
      const warnNote = res.jobWarning ? ` (${res.jobWarning})` : '';
      setSummaryMessage(
        `সম্পন্ন! নতুন যুক্ত: ${toBengaliNumber(res.insertedCount)} | আপডেট: ${toBengaliNumber(
          res.updatedCount || 0
        )} | স্কিপ: ${toBengaliNumber(res.skippedDuplicates)}${serverErrNote}${excludedNote}${warnNote}`
      );
    } else {
      setParseError(
        `${toBengaliNumber(res.failedBatches.length)} টি ব্যাচ ব্যর্থ হয়েছে (${
          res.error || 'Unknown error'
        })। নিচের বাটন বা জব লিস্ট থেকে নিরাপদে রিট্রাই/রিজিউম করুন।`
      );
    }
  };

  const handleRetryFailed = async () => {
    if (failedBatches.length === 0 || isImporting) return;
    setIsImporting(true);
    setParseError(null);

    const retryRes = await retryAtomicImportBatches(failedBatches, {
      mode: importMode,
      jobId: activeJobId,
      totalJobRows: parsedResult.validRows.length,
      onProgress: (p) => setProgress(p),
    });

    setIsImporting(false);
    setFailedBatches(retryRes.failedBatches);
    if (retryRes.d1Sync && !retryRes.d1Sync.ok && !retryRes.d1Sync.disabled && retryRes.d1Sync.failedIds.length > 0) {
      setPendingD1SyncFailure(retryRes.d1Sync);
    } else if (retryRes.d1Sync?.ok) {
      setPendingD1SyncFailure(null);
    }
    if (retryRes.rowResults && retryRes.rowResults.length > 0) {
      setRowResults((prev) => [...prev, ...retryRes.rowResults!]);
    }
    void refreshRecentJobs();

    if (retryRes.insertedCount > 0 || (retryRes.updatedCount || 0) > 0) {
      await onSuccess();
    }

    if (retryRes.failedBatches.length === 0) {
      setSummaryMessage(
        `রিট্রাই সফল! যুক্ত: ${toBengaliNumber(retryRes.insertedCount)} | আপডেট: ${toBengaliNumber(
          retryRes.updatedCount || 0
        )} | স্কিপ: ${toBengaliNumber(retryRes.skippedDuplicates)}`
      );
    } else {
      setParseError(
        `এখনও ${toBengaliNumber(retryRes.failedBatches.length)} টি ব্যাচ ব্যর্থ রয়েছে (${
          retryRes.error || 'Error'
        })।`
      );
    }
  };

  const handleResumeJob = async (job: ProductImportJobRecord) => {
    if (isImporting) return;
    setIsImporting(true);
    setResumingJobId(job.id);
    setActiveJobId(job.id);
    setParseError(null);
    setSummaryMessage(null);

    const res = await resumePersistedImportJob(job.id, {
      mode: job.mode,
      batchSize: job.batch_size || BULK_UPSERT_BATCH_SIZE,
      totalJobRows: job.total_rows,
      onProgress: (p) => setProgress(p),
    });

    setIsImporting(false);
    setResumingJobId(null);
    setFailedBatches(res.failedBatches);
    setRowResults(res.rowResults || []);
    if (res.d1Sync && !res.d1Sync.ok && !res.d1Sync.disabled && res.d1Sync.failedIds.length > 0) {
      setPendingD1SyncFailure(res.d1Sync);
    } else if (res.d1Sync?.ok) {
      setPendingD1SyncFailure(null);
    }
    void refreshRecentJobs();

    if (res.insertedCount > 0 || (res.updatedCount || 0) > 0) {
      await onSuccess();
    }

    if (res.error) {
      setParseError(`রিজিউম আংশিক বা ব্যর্থ হয়েছে: ${res.error}`);
    } else {
      setSummaryMessage(
        `জব রিজিউম সম্পন্ন! নতুন যুক্ত: ${toBengaliNumber(res.insertedCount)} | আপডেট: ${toBengaliNumber(
          res.updatedCount || 0
        )} | স্কিপ: ${toBengaliNumber(res.skippedDuplicates)} | ত্রুটি: ${toBengaliNumber(res.errorCount || 0)}`
      );
    }
  };

  const progressPct =
    progress && progress.totalRows > 0
      ? Math.min(100, Math.round((progress.processedRows / progress.totalRows) * 100))
      : 0;

  return (
    <div className="fixed inset-0 z-[85] bg-zinc-950/50 flex items-center justify-center p-4">
      <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl w-full max-w-4xl shadow-sm overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-5 py-4 bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-[10px] bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-900/50 text-[#c2410c] dark:text-orange-400 flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-4 h-4" strokeWidth={1.5} />
            </div>
            <div>
              <h3 className="font-bold text-sm text-zinc-900 dark:text-zinc-50">
                বাল্ক প্রোডাক্ট ইমপোর্ট (SKU-ভিত্তিক, ২০০ রো ব্যাচ)
              </h3>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                স্থায়ী SKU/code আবশ্যিক • quote-safe multiline CSV • image URL অপরিবর্তিত থাকে • atomic sort_order
              </p>
            </div>
          </div>

          <GlassButton
            type="button"
            disabled={isImporting}
            onClick={onClose}
            className="p-1.5 hover:bg-zinc-200/60 dark:hover:bg-zinc-800 rounded-[8px] text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer disabled:opacity-40 transition-colors"
           tint={0.5}>
            <X className="w-4 h-4" strokeWidth={1.5} />
          </GlassButton>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4 text-xs flex-1">
          {/* Saved Import Jobs (Resume by Admin Click) */}
          {recentJobs.length > 0 && (
            <div className="border border-zinc-200 dark:border-zinc-800 rounded-[10px] overflow-hidden">
              <div className="px-3.5 py-2 bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
                <span className="font-semibold text-zinc-800 dark:text-zinc-200 flex items-center gap-1.5 text-[11px]">
                  <History className="w-3.5 h-3.5 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />
                  সংরক্ষিত ইমপোর্ট জব (Resume / Safe Retry)
                </span>
                <GlassButton
                  type="button"
                  disabled={isImporting}
                  onClick={() => void refreshRecentJobs()}
                  className="text-[11px] font-medium text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
                 tint={0.5}>
                  রিফ্রেশ
                </GlassButton>
              </div>
              <div className="divide-y divide-zinc-200 dark:divide-zinc-800 max-h-40 overflow-y-auto">
                {recentJobs.map((job) => {
                  const canResume =
                    job.status === 'pending' ||
                    job.status === 'running' ||
                    job.status === 'partial' ||
                    job.status === 'failed';
                  return (
                    <div
                      key={job.id}
                      className="px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-[#111113]"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 font-semibold text-zinc-900 dark:text-zinc-100">
                          <span className="truncate max-w-[200px]">
                            {job.file_name || `Job ${job.id.slice(0, 8)}`}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${
                              job.status === 'completed'
                                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400'
                                : job.status === 'failed'
                                ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400'
                                : 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400'
                            }`}
                          >
                            {job.status}
                          </span>
                          <span className="text-[10px] font-mono text-zinc-500">
                            {job.mode}
                          </span>
                        </div>
                        <div className="text-[10px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                          মোট: {toBengaliNumber(job.total_rows)} • নতুন: {toBengaliNumber(job.inserted_count)} • আপডেট:{' '}
                          {toBengaliNumber(job.updated_count)} • স্কিপ: {toBengaliNumber(job.skipped_count)} • ব্যর্থ:{' '}
                          {toBengaliNumber(job.failed_count)}
                        </div>
                      </div>
                      {canResume && (
                        <GlassButton
                          type="button"
                          disabled={isImporting}
                          onClick={() => void handleResumeJob(job)}
                          className="h-7 px-2.5 bg-amber-600 hover:bg-amber-700 text-white rounded-[6px] text-[11px] font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50 shrink-0"
                         size="sm" material="tinted" tint={0.5}>
                          <Play className="w-3 h-3" strokeWidth={1.75} />
                          <span>{resumingJobId === job.id ? 'চলছে...' : 'Resume করুন'}</span>
                        </GlassButton>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {jobsTableMissing && (
            <div className="px-3 py-2 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 rounded-[8px] text-[11px] text-amber-800 dark:text-amber-300">
              Phase 4 SQL migration (product_import_jobs) এখনো apply করা হয়নি; জব রিজিউম ডাটাবেজ স্টোরেজ সক্রিয় করতে মাইগ্রেশন রান করুন।
            </div>
          )}

          {/* Default Category Selector + Import Mode */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-3.5 rounded-[10px]">
            <div>
              <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                ডিফল্ট মেইন ক্যাটাগরি (নতুন রো)
              </label>
              <select
                value={activeMainCat?.id || ''}
                onChange={(e) => {
                  const nextMain = categoriesHierarchy.find((c) => c.id === e.target.value);
                  setSelectedMainId(e.target.value);
                  setSelectedSubId(nextMain?.subcategories[0]?.id || '');
                }}
                disabled={isImporting}
                className="w-full h-9 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-xs font-semibold text-zinc-800 dark:text-zinc-200 focus:outline-none focus:border-[#c2410c]"
              >
                {categoriesHierarchy.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.nameBn}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                ডিফল্ট সাব-ক্যাটাগরি (নতুন রো)
              </label>
              <select
                value={selectedSubId}
                onChange={(e) => setSelectedSubId(e.target.value)}
                disabled={isImporting}
                className="w-full h-9 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-xs font-semibold text-zinc-800 dark:text-zinc-200 focus:outline-none focus:border-[#c2410c]"
              >
                {(activeMainCat?.subcategories || []).map((sub) => (
                  <option key={sub.id} value={sub.id}>
                    {sub.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                ইমপোর্ট মোড (বিদ্যমান SKU)
              </label>
              <select
                value={importMode}
                onChange={(e) => setImportMode(e.target.value as BulkImportMode)}
                disabled={isImporting}
                className="w-full h-9 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-xs font-semibold text-zinc-800 dark:text-zinc-200 focus:outline-none focus:border-[#c2410c]"
              >
                <option value="skip">স্কিপ করুন (ডিফল্ট ও নিরাপদ)</option>
                <option value="update">আপডেট করুন (শুধু ফাইলে থাকা কলাম)</option>
              </select>
            </div>
          </div>

          {/* File upload & Sample actions */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.json,.txt"
                onChange={handleFileChange}
                className="hidden"
              />
              <GlassButton
                type="button"
                disabled={isImporting}
                onClick={() => fileInputRef.current?.click()}
                className="h-8 px-3 bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 text-zinc-800 dark:text-zinc-200 font-semibold rounded-[8px] border border-zinc-200 dark:border-zinc-800 flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors"
               size="sm" material="tinted" tint={0.5}>
                <Upload className="w-3.5 h-3.5 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />
                <span>CSV / JSON ফাইল আপলোড</span>
              </GlassButton>

              <GlassButton
                type="button"
                disabled={isImporting}
                onClick={() => {
                  setRawInput(SAMPLE_CSV);
                  setParseError(null);
                  setSummaryMessage(null);
                  setRowResults([]);
                  setFailedBatches([]);
                }}
                className="h-8 px-3 bg-white dark:bg-[#111113] hover:bg-zinc-50 dark:hover:bg-zinc-900 text-zinc-700 dark:text-zinc-300 font-semibold rounded-[8px] border border-zinc-200 dark:border-zinc-800 cursor-pointer disabled:opacity-50 transition-colors"
               size="sm" material="tinted" tint={0.5}>
                স্যাম্পল CSV দিন
              </GlassButton>
            </div>

            {importMode === 'update' && (
              <span className="text-[11px] font-medium text-amber-700 dark:text-amber-400 flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5" strokeWidth={1.5} />
                আপডেট মোড: ফাইলে না থাকা কলাম অপরিবর্তিত থাকবে
              </span>
            )}
          </div>

          {/* Textarea */}
          <div>
            <label className="block font-semibold text-zinc-800 dark:text-zinc-200 mb-1.5 tabular-nums">
              CSV অথবা JSON পেস্ট করুন (মোট রো: {toBengaliNumber(parsedResult.rows.length)} | বৈধ:{' '}
              {toBengaliNumber(parsedResult.validRows.length)} | ত্রুটি:{' '}
              {toBengaliNumber(parsedResult.errorRows.length)})
            </label>
            <textarea
              rows={6}
              value={rawInput}
              disabled={isImporting}
              onChange={(e) => {
                setRawInput(e.target.value);
                setParseError(null);
                setSummaryMessage(null);
                setRowResults([]);
              }}
              placeholder="name,code,reseller_price,regular_price,stock_quantity,is_active,description,image_url,stock_status"
              className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] p-3 font-mono text-[11px] text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
            />
          </div>

          {/* Validation Preview Table */}
          {parsedResult.rows.length > 0 && (
            <div className="border border-zinc-200 dark:border-zinc-800 rounded-[10px] overflow-hidden">
              <div className="px-3.5 py-2.5 bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold tabular-nums">
                  <span className="text-zinc-800 dark:text-zinc-200">
                    প্রিভিউ ({parsedResult.format.toUpperCase()})
                  </span>
                  <span className="text-emerald-700 dark:text-emerald-400">
                    বৈধ: {toBengaliNumber(parsedResult.validRows.length)}
                  </span>
                  {parsedResult.errorRows.length > 0 && (
                    <span className="text-rose-700 dark:text-rose-400">
                      ত্রুটি: {toBengaliNumber(parsedResult.errorRows.length)}
                    </span>
                  )}
                  {parsedResult.missingSkuCount > 0 && (
                    <span className="text-rose-700 dark:text-rose-400">
                      SKU নেই: {toBengaliNumber(parsedResult.missingSkuCount)}
                    </span>
                  )}
                  {parsedResult.duplicateSkuCount > 0 && (
                    <span className="text-amber-700 dark:text-amber-400">
                      ফাইলে ডুপ্লিকেট SKU: {toBengaliNumber(parsedResult.duplicateSkuCount)}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1">
                  {(['all', 'valid', 'error'] as const).map((tab) => (
                    <GlassButton
                      key={tab}
                      type="button"
                      onClick={() => setPreviewFilter(tab)}
                      className={`px-2.5 py-1 rounded-[6px] text-[11px] font-semibold cursor-pointer transition-colors ${
                        previewFilter === tab
                          ? 'bg-[#c2410c] text-white'
                          : 'bg-white dark:bg-[#111113] text-zinc-600 dark:text-zinc-400 border border-zinc-200 dark:border-zinc-800'
                      }`}
                     material="tinted" tint={0.5}>
                      {tab === 'all' ? 'সব' : tab === 'valid' ? 'বৈধ' : 'ত্রুটি'}
                    </GlassButton>
                  ))}
                </div>
              </div>

              <div className="overflow-x-auto max-h-56 overflow-y-auto">
                <table className="w-full text-left border-collapse text-[11px]">
                  <thead className="bg-zinc-100/80 dark:bg-zinc-800/80 text-zinc-700 dark:text-zinc-300 sticky top-0">
                    <tr>
                      <th className="py-1.5 px-2.5 font-semibold whitespace-nowrap">রো</th>
                      <th className="py-1.5 px-2.5 font-semibold whitespace-nowrap">SKU/code</th>
                      <th className="py-1.5 px-2.5 font-semibold">নাম</th>
                      <th className="py-1.5 px-2.5 font-semibold whitespace-nowrap">স্টক</th>
                      <th className="py-1.5 px-2.5 font-semibold whitespace-nowrap">সক্রিয়</th>
                      {importMode === 'update' && (
                        <th className="py-1.5 px-2.5 font-semibold">আপডেট কলাম</th>
                      )}
                      <th className="py-1.5 px-2.5 font-semibold">অবস্থা / ত্রুটি</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                    {filteredPreviewRows.map((row) => (
                      <tr
                        key={`${row.rowNumber}-${row.codeKey || 'nosku'}`}
                        className={
                          row.status === 'error'
                            ? 'bg-rose-50/70 dark:bg-rose-950/20'
                            : 'bg-white dark:bg-[#111113]'
                        }
                      >
                        <td className="py-1.5 px-2.5 font-mono tabular-nums text-zinc-500">
                          {row.rowNumber}
                        </td>
                        <td className="py-1.5 px-2.5 font-mono font-semibold text-zinc-900 dark:text-zinc-100 whitespace-nowrap">
                          {row.code || <span className="text-rose-600">—</span>}
                        </td>
                        <td className="py-1.5 px-2.5 max-w-[180px] truncate text-zinc-800 dark:text-zinc-200">
                          {row.data.name || <span className="text-zinc-400">—</span>}
                        </td>
                        <td className="py-1.5 px-2.5 font-mono tabular-nums text-zinc-700 dark:text-zinc-300 whitespace-nowrap">
                          {row.data.stock_quantity !== undefined ? row.data.stock_quantity : '—'}
                        </td>
                        <td className="py-1.5 px-2.5 font-mono whitespace-nowrap">
                          {row.data.is_active !== undefined ? (
                            <span
                              className={
                                row.data.is_active
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-rose-700 dark:text-rose-400'
                              }
                            >
                              {String(row.data.is_active)}
                            </span>
                          ) : (
                            <span className="text-zinc-400">—</span>
                          )}
                        </td>
                        {importMode === 'update' && (
                          <td className="py-1.5 px-2.5 font-mono text-[10px] text-zinc-600 dark:text-zinc-400 max-w-[180px] truncate">
                            {row.presentColumns.join(', ') || '—'}
                          </td>
                        )}
                        <td className="py-1.5 px-2.5">
                          {row.status === 'valid' ? (
                            <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                              বৈধ
                            </span>
                          ) : (
                            <span className="text-rose-700 dark:text-rose-400 font-medium">
                              {row.errors.join(' • ')}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {(previewFilter === 'all'
                ? parsedResult.rows.length
                : previewFilter === 'valid'
                ? parsedResult.validRows.length
                : parsedResult.errorRows.length) > PREVIEW_ROW_LIMIT && (
                <div className="px-3 py-1.5 bg-zinc-50 dark:bg-zinc-900 border-t border-zinc-200 dark:border-zinc-800 text-[11px] text-zinc-500">
                  প্রথম {toBengaliNumber(PREVIEW_ROW_LIMIT)} টি রো দেখানো হচ্ছে।
                </div>
              )}
            </div>
          )}

          {/* Progress Bar */}
          {progress && (
            <div className="p-3.5 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] space-y-2.5">
              <div className="flex items-center justify-between font-semibold text-zinc-800 dark:text-zinc-200">
                <span className="flex items-center gap-1.5 tabular-nums">
                  <Layers className="w-4 h-4 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />
                  ব্যাচ অগ্রগতি: {toBengaliNumber(progress.completedBatches)} /{' '}
                  {toBengaliNumber(progress.totalBatches)}
                </span>
                <span className="font-mono tabular-nums text-[#c2410c] dark:text-orange-400">
                  {progressPct}%
                </span>
              </div>
              <div className="w-full h-2 bg-zinc-200 dark:bg-zinc-800 rounded-md overflow-hidden">
                <div
                  className="h-full bg-[#c2410c] transition-all duration-300"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <div className="flex flex-wrap items-center gap-4 text-[11px] text-zinc-600 dark:text-zinc-400 font-medium tabular-nums">
                <span>
                  প্রক্রিয়াকৃত: {toBengaliNumber(progress.processedRows)} /{' '}
                  {toBengaliNumber(progress.totalRows)}
                </span>
                <span className="text-emerald-700 dark:text-emerald-400">
                  নতুন: {toBengaliNumber(progress.insertedCount)}
                </span>
                <span className="text-sky-700 dark:text-sky-400">
                  আপডেট: {toBengaliNumber(progress.updatedCount || 0)}
                </span>
                <span className="text-amber-700 dark:text-amber-400">
                  স্কিপ: {toBengaliNumber(progress.skippedDuplicates)}
                </span>
                {(progress.errorCount || 0) > 0 && (
                  <span className="text-rose-700 dark:text-rose-400">
                    রো ত্রুটি: {toBengaliNumber(progress.errorCount || 0)}
                  </span>
                )}
                {progress.failedBatchCount > 0 && (
                  <span className="text-rose-700 dark:text-rose-400">
                    ব্যর্থ ব্যাচ: {toBengaliNumber(progress.failedBatchCount)}
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Server Per-Row Errors */}
          {serverErrorResults.length > 0 && (
            <div className="p-3 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 rounded-[10px] space-y-1.5">
              <div className="font-semibold text-rose-800 dark:text-rose-300 flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                সার্ভার রো ত্রুটি ({toBengaliNumber(serverErrorResults.length)})
              </div>
              <ul className="space-y-1 text-[11px] text-rose-700 dark:text-rose-300 font-mono max-h-32 overflow-y-auto">
                {serverErrorResults.slice(0, 50).map((errItem, idx) => (
                  <li key={`${errItem.row_number}-${errItem.code}-${idx}`}>
                    Row {errItem.row_number} [{errItem.code || '—'}]: {errItem.message}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Messages */}
          {(parseError || currentParseErr) && (rawInput.trim() || activeJobId) && (
            <div className="p-3 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 text-rose-800 dark:text-rose-300 rounded-[10px] flex items-start gap-2 font-semibold">
              <AlertCircle
                className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5"
                strokeWidth={1.5}
              />
              <span>{parseError || currentParseErr}</span>
            </div>
          )}

          {summaryMessage && (
            <div className="p-3 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50 text-emerald-900 dark:text-emerald-300 rounded-[10px] flex items-start gap-2 font-semibold">
              <CheckCircle2
                className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5"
                strokeWidth={1.5}
              />
              <span>{summaryMessage}</span>
            </div>
          )}

          {pendingD1SyncFailure && pendingD1SyncFailure.failedIds.length > 0 && (
            <div className="p-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 text-amber-900 dark:text-amber-200 rounded-[10px] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-start gap-2 min-w-0">
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" strokeWidth={1.5} />
                <div className="text-[11px] leading-snug">
                  <div className="font-semibold">
                    Supabase সেভ সংরক্ষিত আছে, তবে {toBengaliNumber(pendingD1SyncFailure.failedIds.length)}টি প্রোডাক্টের D1 সিঙ্ক ব্যর্থ হয়েছে।
                  </div>
                  <div className="opacity-90">
                    {pendingD1SyncFailure.error ? `${pendingD1SyncFailure.error} · ` : ''}
                    রিট্রাই কিউটি সেশন-ভিত্তিক (ট্যাব বন্ধ করলে হারাবে)।
                  </div>
                </div>
              </div>
              <GlassButton
                type="button"
                disabled={retryingD1Sync}
                onClick={handleRetryD1Sync}
                className="h-8 px-3 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
               size="sm" material="tinted" tint={0.5}>
                <RotateCcw className={`w-3.5 h-3.5 ${retryingD1Sync ? 'animate-spin' : ''}`} strokeWidth={1.5} />
                <span>{retryingD1Sync ? 'রিট্রাই হচ্ছে...' : 'Retry Failed Sync'}</span>
              </GlassButton>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-zinc-50 dark:bg-zinc-900 border-t border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div>
            {failedBatches.length > 0 && (
              <GlassButton
                type="button"
                disabled={isImporting}
                onClick={handleRetryFailed}
                className="h-8 px-3.5 bg-amber-600 hover:bg-amber-700 text-white font-semibold rounded-[8px] text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors"
               size="sm" material="tinted" tint={0.5}>
                <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span>ব্যর্থ ব্যাচ রিট্রাই করুন ({toBengaliNumber(failedBatches.length)})</span>
              </GlassButton>
            )}
          </div>

          <div className="flex items-center gap-2">
            <GlassButton
              type="button"
              disabled={isImporting}
              onClick={onClose}
              className="h-9 px-4 bg-white dark:bg-[#111113] hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-800 font-semibold rounded-[10px] text-xs cursor-pointer disabled:opacity-50 transition-colors"
             material="tinted" tint={0.5}>
              বন্ধ করুন
            </GlassButton>
            <GlassButton
              type="button"
              disabled={isImporting || parsedResult.validRows.length === 0 || Boolean(currentParseErr)}
              onClick={handleStartImport}
              className="h-9 px-4 bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold rounded-[10px] text-xs cursor-pointer disabled:opacity-50 flex items-center gap-1.5 transition-colors tabular-nums"
             material="tinted" tint={0.5}>
              <Upload className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span>
                {isImporting
                  ? 'ইমপোর্ট চলছে...'
                  : `${toBengaliNumber(parsedResult.validRows.length)} টি বৈধ রো ইমপোর্ট করুন (${
                      importMode === 'update' ? 'Update' : 'Skip'
                    })`}
              </span>
            </GlassButton>
          </div>
        </div>
      </div>
    </div>
  );
}
