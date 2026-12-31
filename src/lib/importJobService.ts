import { supabase, isSupabaseConfigured } from './supabase';
import type { BulkImportMode } from './bulkImportParser';

export type ImportJobStatus =
  | 'pending'
  | 'running'
  | 'partial'
  | 'completed'
  | 'failed'
  | 'cancelled';

export type ImportJobRowStatus = 'pending' | 'inserted' | 'updated' | 'skipped' | 'failed';

export interface ProductImportJobRecord {
  id: string;
  created_by?: string | null;
  actor_email?: string | null;
  file_name?: string | null;
  mode: BulkImportMode;
  status: ImportJobStatus;
  total_rows: number;
  processed_rows: number;
  inserted_count: number;
  updated_count: number;
  skipped_count: number;
  failed_count: number;
  batch_size: number;
  default_main_category_id?: string | null;
  default_subcategory_id?: string | null;
  last_error?: string | null;
  created_at: string;
  updated_at: string;
  completed_at?: string | null;
}

export interface ProductImportJobRowRecord {
  id?: number;
  job_id: string;
  row_number: number;
  code: string;
  code_key: string;
  batch_index: number;
  status: ImportJobRowStatus;
  attempt_count: number;
  error_message?: string | null;
  raw_payload: Record<string, any>;
  updated_at?: string;
}

export interface ImportJobSummaryCounts {
  status: ImportJobStatus;
  processedRows: number;
  insertedCount: number;
  updatedCount: number;
  skippedCount: number;
  failedCount: number;
  lastError: string | null;
}

export function normalizeImportCodeKey(raw: string): string {
  const bnMap: Record<string, string> = {
    '০': '0',
    '১': '1',
    '২': '2',
    '৩': '3',
    '৪': '4',
    '৫': '5',
    '৬': '6',
    '৭': '7',
    '৮': '8',
    '৯': '9',
  };
  return String(raw || '')
    .replace(/[০-৯]/g, (d) => bnMap[d] || d)
    .trim()
    .replace(/^#/, '')
    .toLowerCase();
}

export function computeImportJobSummary(
  rows: Array<{ status: ImportJobRowStatus; error_message?: string | null }>,
  totalRows: number
): ImportJobSummaryCounts {
  let insertedCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;
  let failedCount = 0;
  let pendingCount = 0;
  let lastError: string | null = null;

  for (const r of rows) {
    if (r.status === 'inserted') insertedCount++;
    else if (r.status === 'updated') updatedCount++;
    else if (r.status === 'skipped') skippedCount++;
    else if (r.status === 'failed') {
      failedCount++;
      if (r.error_message && !lastError) {
        lastError = r.error_message;
      }
    } else {
      pendingCount++;
    }
  }

  const processedRows = insertedCount + updatedCount + skippedCount + failedCount;
  const effectivePendingCount = pendingCount + Math.max(0, totalRows - rows.length);
  let status: ImportJobStatus;
  if (totalRows === 0) {
    status = 'completed';
  } else if (processedRows === 0) {
    status = effectivePendingCount > 0 ? 'pending' : 'completed';
  } else if (effectivePendingCount > 0) {
    status = failedCount > 0 || rows.length < totalRows ? 'partial' : 'running';
  } else if (failedCount === 0) {
    status = 'completed';
  } else if (insertedCount + updatedCount + skippedCount > 0) {
    status = 'partial';
  } else {
    status = 'failed';
  }

  return {
    status,
    processedRows,
    insertedCount,
    updatedCount,
    skippedCount,
    failedCount,
    lastError,
  };
}

export function isMissingImportJobsTableError(err: any): boolean {
  const code = String(err?.code || '');
  const msg = String(err?.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('product_import_jobs') ||
    msg.includes('product_import_job_rows')
  );
}

const JOB_ROW_INSERT_CHUNK = 100;

export async function createPersistedImportJob(params: {
  mode: BulkImportMode;
  batchSize: number;
  payloads: Record<string, any>[];
  fileName?: string | null;
  defaultMainCategoryId?: string | null;
  defaultSubcategoryId?: string | null;
}): Promise<{ job: ProductImportJobRecord | null; tableMissing?: boolean; error?: string }> {
  if (!isSupabaseConfigured()) {
    return { job: null, error: 'Supabase is not configured' };
  }

  try {
    const { data: sessionData } = await supabase.auth.getSession();
    const user = sessionData?.session?.user || null;
    const nowIso = new Date().toISOString();

    const { data: jobRow, error: jobErr } = await supabase
      .from('product_import_jobs')
      .insert({
        created_by: user?.id || null,
        actor_email: user?.email || null,
        file_name: params.fileName ? String(params.fileName).slice(0, 200) : null,
        mode: params.mode,
        status: 'running',
        total_rows: params.payloads.length,
        processed_rows: 0,
        inserted_count: 0,
        updated_count: 0,
        skipped_count: 0,
        failed_count: 0,
        batch_size: Math.max(1, Math.min(500, params.batchSize)),
        default_main_category_id: params.defaultMainCategoryId || null,
        default_subcategory_id: params.defaultSubcategoryId || null,
        created_at: nowIso,
        updated_at: nowIso,
      })
      .select('*')
      .single();

    if (jobErr || !jobRow) {
      return {
        job: null,
        tableMissing: isMissingImportJobsTableError(jobErr),
        error: jobErr?.message || 'Failed to create import job record',
      };
    }

    const rowRecords = params.payloads.map((payload, idx) => ({
      job_id: jobRow.id,
      row_number: Number(payload.row_number || idx + 1),
      code: String(payload.code || '').trim(),
      code_key: normalizeImportCodeKey(String(payload.code || '')),
      batch_index: Math.floor(idx / Math.max(1, params.batchSize)),
      status: 'pending' as const,
      attempt_count: 0,
      error_message: null,
      raw_payload: payload,
      updated_at: nowIso,
    }));

    for (let i = 0; i < rowRecords.length; i += JOB_ROW_INSERT_CHUNK) {
      const chunk = rowRecords.slice(i, i + JOB_ROW_INSERT_CHUNK);
      const { error: rowsErr } = await supabase
        .from('product_import_job_rows')
        .upsert(chunk, { onConflict: 'job_id,row_number' });
      if (rowsErr) {
        await supabase
          .from('product_import_jobs')
          .update({
            status: 'failed',
            last_error: rowsErr.message || 'Failed to persist import job rows',
            updated_at: new Date().toISOString(),
          })
          .eq('id', jobRow.id);
        return {
          job: null,
          tableMissing: isMissingImportJobsTableError(rowsErr),
          error: rowsErr.message || 'Failed to persist import job rows',
        };
      }
    }

    return { job: jobRow as ProductImportJobRecord };
  } catch (err: any) {
    return {
      job: null,
      tableMissing: isMissingImportJobsTableError(err),
      error: err?.message || 'Unexpected error creating import job',
    };
  }
}

export async function checkpointImportJobBatch(params: {
  jobId: string;
  batchRows: Record<string, any>[];
  rowResults: Array<{ row_number: number; code?: string; status: string; message?: string }>;
  batchError?: string | null;
  incrementAttempt?: boolean;
}): Promise<{ error?: string }> {
  if (!isSupabaseConfigured() || !params.jobId) return {};
  try {
    const nowIso = new Date().toISOString();
    const resultByRowNum = new Map<number, { status: string; message?: string }>();
    for (const r of params.rowResults) {
      resultByRowNum.set(Number(r.row_number), { status: r.status, message: r.message });
    }

    const rowNumbers = params.batchRows.map((r, idx) => Number(r.row_number || idx + 1));
    const { data: existingRows } = await supabase
      .from('product_import_job_rows')
      .select('row_number, attempt_count')
      .eq('job_id', params.jobId)
      .in('row_number', rowNumbers);

    const attemptMap = new Map<number, number>();
    if (Array.isArray(existingRows)) {
      for (const er of existingRows) {
        attemptMap.set(Number(er.row_number), Number(er.attempt_count || 0));
      }
    }

    const upsertRecords = params.batchRows.map((payload, idx) => {
      const rowNum = Number(payload.row_number || idx + 1);
      const prevAttempts = attemptMap.get(rowNum) ?? 0;
      const nextAttempts = params.incrementAttempt === false ? prevAttempts : prevAttempts + 1;
      const serverRes = resultByRowNum.get(rowNum);

      let nextStatus: ImportJobRowStatus = 'failed';
      let errorMessage: string | null = params.batchError || null;

      if (!params.batchError && serverRes) {
        if (
          serverRes.status === 'inserted' ||
          serverRes.status === 'updated' ||
          serverRes.status === 'skipped'
        ) {
          nextStatus = serverRes.status;
          errorMessage = null;
        } else {
          nextStatus = 'failed';
          errorMessage = serverRes.message || 'Row import error';
        }
      } else if (!params.batchError && !serverRes) {
        nextStatus = 'failed';
        errorMessage = 'No server status returned for this row.';
      }

      return {
        job_id: params.jobId,
        row_number: rowNum,
        code: String(payload.code || '').trim(),
        code_key: normalizeImportCodeKey(String(payload.code || '')),
        status: nextStatus,
        attempt_count: nextAttempts,
        error_message: errorMessage ? errorMessage.slice(0, 500) : null,
        raw_payload: payload,
        updated_at: nowIso,
      };
    });

    for (let i = 0; i < upsertRecords.length; i += JOB_ROW_INSERT_CHUNK) {
      const chunk = upsertRecords.slice(i, i + JOB_ROW_INSERT_CHUNK);
      await supabase
        .from('product_import_job_rows')
        .upsert(chunk, { onConflict: 'job_id,row_number' });
    }

    return {};
  } catch (err: any) {
    return { error: err?.message || 'Failed to checkpoint import job rows' };
  }
}

export async function finalizeImportJobSummary(
  jobId: string,
  totalRows: number
): Promise<ProductImportJobRecord | null> {
  if (!isSupabaseConfigured() || !jobId) return null;
  try {
    const allRows: Array<{ status: ImportJobRowStatus; error_message?: string | null }> = [];
    const PAGE = 1000;
    let lastRowNumber = -1;

    while (true) {
      const { data, error } = await supabase
        .from('product_import_job_rows')
        .select('row_number, status, error_message')
        .eq('job_id', jobId)
        .gt('row_number', lastRowNumber)
        .order('row_number', { ascending: true })
        .limit(PAGE);

      if (error || !data || data.length === 0) break;
      allRows.push(...(data as Array<{ status: ImportJobRowStatus; error_message?: string | null }>));
      if (data.length < PAGE) break;
      const tailRowNum = Number((data[data.length - 1] as any)?.row_number);
      if (!Number.isFinite(tailRowNum) || tailRowNum <= lastRowNumber) break;
      lastRowNumber = tailRowNum;
    }

    const summary = computeImportJobSummary(allRows, totalRows);
    const nowIso = new Date().toISOString();
    const { data: updatedJob } = await supabase
      .from('product_import_jobs')
      .update({
        status: summary.status,
        processed_rows: summary.processedRows,
        inserted_count: summary.insertedCount,
        updated_count: summary.updatedCount,
        skipped_count: summary.skippedCount,
        failed_count: summary.failedCount,
        last_error: summary.lastError,
        updated_at: nowIso,
        completed_at: summary.status === 'completed' ? nowIso : null,
      })
      .eq('id', jobId)
      .select('*')
      .maybeSingle();

    return (updatedJob as ProductImportJobRecord | null) ?? null;
  } catch {
    return null;
  }
}

export async function listRecentImportJobs(
  limit = 10
): Promise<{ jobs: ProductImportJobRecord[]; tableMissing?: boolean; error?: string }> {
  if (!isSupabaseConfigured()) return { jobs: [] };
  try {
    const { data, error } = await supabase
      .from('product_import_jobs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(Math.max(1, Math.min(50, limit)));

    if (error) {
      return {
        jobs: [],
        tableMissing: isMissingImportJobsTableError(error),
        error: error.message,
      };
    }

    return { jobs: (data || []) as ProductImportJobRecord[] };
  } catch (err: any) {
    return {
      jobs: [],
      tableMissing: isMissingImportJobsTableError(err),
      error: err?.message || 'Failed to load import jobs',
    };
  }
}

export async function fetchResumableImportJobRows(
  jobId: string
): Promise<{ rows: ProductImportJobRowRecord[]; error?: string }> {
  if (!isSupabaseConfigured() || !jobId) return { rows: [] };
  try {
    const rows: ProductImportJobRowRecord[] = [];
    const PAGE = 500;
    let lastBatch: number | null = null;
    let lastRow: number | null = null;

    while (true) {
      let q = supabase
        .from('product_import_job_rows')
        .select('*')
        .eq('job_id', jobId)
        .in('status', ['pending', 'failed'])
        .order('batch_index', { ascending: true })
        .order('row_number', { ascending: true })
        .limit(PAGE);

      if (lastBatch !== null && lastRow !== null) {
        q = q.or(`batch_index.gt.${lastBatch},and(batch_index.eq.${lastBatch},row_number.gt.${lastRow})`);
      }

      const { data, error } = await q;

      if (error) {
        return { rows: [], error: error.message };
      }
      if (!data || data.length === 0) break;
      rows.push(...(data as ProductImportJobRowRecord[]));
      if (data.length < PAGE) break;
      const tail = data[data.length - 1] as any;
      const nextBatch = Number(tail?.batch_index);
      const nextRow = Number(tail?.row_number);
      if (
        !Number.isFinite(nextBatch) ||
        !Number.isFinite(nextRow) ||
        (nextBatch === lastBatch && nextRow === lastRow)
      ) {
        break;
      }
      lastBatch = nextBatch;
      lastRow = nextRow;
    }

    return { rows };
  } catch (err: any) {
    return { rows: [], error: err?.message || 'Failed to load resumable import rows' };
  }
}
