import { useState, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { walletLedgerService } from '../../lib/walletLedgerService';
import { toBengaliNumber } from '../../data/categoryCatalog';
import { 
  HandCoins, 
  Search, 
  Filter, 
  RefreshCw, 
  Clock, 
  CheckCircle2, 
  XCircle, 
  AlertCircle, 
  Copy, 
  Check, 
  User, 
  Phone, 
  Building2, 
  CreditCard, 
  ExternalLink,
  ShieldCheck,
  ArrowDownToLine,
  ChevronRight,
  Send,
  FileText,
  X
} from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass';

export interface WithdrawalRecord {
  id: string;
  user_id: string;
  amount: number;
  payment_method: string;
  account_number: string;
  account_type?: string;
  bank_name?: string;
  bank_branch?: string;
  account_holder?: string;
  status: 'Pending' | 'Processing' | 'Completed' | 'Rejected';
  admin_note?: string;
  trx_id?: string;
  is_passive?: boolean;
  created_at: string;
  updated_at?: string;
  user_profile?: {
    personal_name?: string;
    business_name?: string;
    email?: string;
    mobile_number?: string;
  };
}

let withdrawalKpiRpcAvailable: boolean | null = null;

export default function AdminWithdrawalsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [withdrawals, setWithdrawals] = useState<WithdrawalRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState(() => (searchParams.get('payout') || '').trim());
  const [debouncedSearch, setDebouncedSearch] = useState(() => (searchParams.get('payout') || '').trim());

  const mapStatusParam = (param: string | null): 'ALL' | 'Pending' | 'Processing' | 'Completed' | 'Rejected' => {
    const s = (param || '').toLowerCase();
    if (s === 'pending') return 'Pending';
    if (s === 'processing') return 'Processing';
    if (s === 'approved' || s === 'completed') return 'Completed';
    if (s === 'rejected') return 'Rejected';
    return 'ALL';
  };

  const [statusFilter, setStatusFilter] = useState<'ALL' | 'Pending' | 'Processing' | 'Completed' | 'Rejected'>(() =>
    mapStatusParam(searchParams.get('status'))
  );
  const [methodFilter, setMethodFilter] = useState<string>('ALL');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Action Modal State
  const [activeItem, setActiveItem] = useState<WithdrawalRecord | null>(null);
  const [actionType, setActionType] = useState<'complete' | 'reject' | 'processing' | null>(null);
  const [trxIdInput, setTrxIdInput] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [isSubmittingAction, setIsSubmittingAction] = useState(false);
  const [actionMessage, setActionMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [page, setPage] = useState<number>(1);
  const [totalRecords, setTotalRecords] = useState<number>(0);
  const [kpiSummary, setKpiSummary] = useState({
    totalCount: 0,
    pendingCount: 0,
    pendingTotalAmount: 0,
    completedCount: 0,
    completedTotalAmount: 0,
    rejectedCount: 0
  });

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    setPage(1);
    setStatusFilter(mapStatusParam(searchParams.get('status')));
    const payoutId = (searchParams.get('payout') || '').trim();
    if (payoutId) {
      setSearchQuery(payoutId);
      setDebouncedSearch(payoutId);
    } else {
      setSearchQuery('');
      setDebouncedSearch('');
    }
  }, [searchParams]);

  const fetchKpiSummary = async () => {
    try {
      if (withdrawalKpiRpcAvailable !== false) {
        const { data: rpcData, error: rpcErr } = await supabase.rpc('get_admin_withdrawal_kpi_summary');
        if (!rpcErr && rpcData && typeof rpcData === 'object') {
          withdrawalKpiRpcAvailable = true;
          const r = rpcData as Record<string, unknown>;
          setKpiSummary({
            totalCount: Number(r.total_count ?? r.totalCount) || 0,
            pendingCount: Number(r.pending_count ?? r.pendingCount) || 0,
            pendingTotalAmount: Number(r.pending_total_amount ?? r.pendingTotalAmount) || 0,
            completedCount: Number(r.completed_count ?? r.completedCount) || 0,
            completedTotalAmount: Number(r.completed_total_amount ?? r.completedTotalAmount) || 0,
            rejectedCount: Number(r.rejected_count ?? r.rejectedCount) || 0,
          });
          return;
        }
        if (rpcErr?.code === 'PGRST202' || rpcErr?.code === '42883') {
          withdrawalKpiRpcAvailable = false;
        }
      }

      const { data: allRows, error: sumErr } = await supabase
        .from('withdrawals')
        .select('status, amount')
        .limit(5000);

      if (sumErr || !allRows) return;

      let pendingCount = 0;
      let pendingTotalAmount = 0;
      let completedCount = 0;
      let completedTotalAmount = 0;
      let rejectedCount = 0;

      for (const row of allRows) {
        const amt = Number(row.amount) || 0;
        if (row.status === 'Pending') {
          pendingCount += 1;
          pendingTotalAmount += amt;
        } else if (row.status === 'Completed') {
          completedCount += 1;
          completedTotalAmount += amt;
        } else if (row.status === 'Rejected') {
          rejectedCount += 1;
        }
      }

      setKpiSummary({
        totalCount: allRows.length,
        pendingCount,
        pendingTotalAmount,
        completedCount,
        completedTotalAmount,
        rejectedCount
      });
    } catch {
      // Non-critical stats summary
    }
  };

  const withdrawalPageCursorsRef = useRef<Map<number, { created_at: string; id: string }>>(new Map());
  const prevWithdrawalFilterKeyRef = useRef<string>('');

  const fetchWithdrawals = async (targetPage = page) => {
    try {
      setLoading(true);

      const filterKey = `${statusFilter}|${methodFilter}|${debouncedSearch}`;
      if (prevWithdrawalFilterKeyRef.current !== filterKey) {
        prevWithdrawalFilterKeyRef.current = filterKey;
        withdrawalPageCursorsRef.current.clear();
      }

      const pageSize = 20;
      const from = (targetPage - 1) * pageSize;
      const to = from + pageSize - 1;
      const pageCursor = targetPage > 1 ? withdrawalPageCursorsRef.current.get(targetPage) : undefined;
      const useKeyset = Boolean(pageCursor?.created_at && pageCursor?.id);

      let query = supabase
        .from('withdrawals')
        .select(
          'id, user_id, amount, payment_method, account_number, account_type, bank_name, bank_branch, account_holder, status, admin_note, trx_id, is_passive, created_at, updated_at',
          useKeyset ? undefined : { count: 'exact' }
        )
        .order('created_at', { ascending: false })
        .order('id', { ascending: false });

      if (statusFilter !== 'ALL') {
        query = query.eq('status', statusFilter);
      }

      if (methodFilter !== 'ALL') {
        query = query.ilike('payment_method', `%${methodFilter}%`);
      }

      if (debouncedSearch) {
        const safeQ = debouncedSearch.replace(/[,()\\]/g, ' ').trim();
        if (safeQ) {
          // Match resellers by name/business/phone as well as withdrawal fields
          let matchedUserIds: string[] = [];
          try {
            const { data: matchedProfiles } = await supabase
              .from('profiles')
              .select('id')
              .or(`personal_name.ilike.%${safeQ}%,business_name.ilike.%${safeQ}%,mobile_number.ilike.%${safeQ}%`)
              .limit(50);
            matchedUserIds = (matchedProfiles || []).map((p: any) => p.id).filter(Boolean);
          } catch {}

          const orParts = [
            `id.ilike.%${safeQ}%`,
            `account_number.ilike.%${safeQ}%`,
            `trx_id.ilike.%${safeQ}%`,
            `payment_method.ilike.%${safeQ}%`
          ];
          if (matchedUserIds.length > 0) {
            orParts.push(`user_id.in.(${matchedUserIds.join(',')})`);
          }
          query = query.or(orParts.join(','));
        }
      }

      if (useKeyset && pageCursor) {
        const caVal = `"${pageCursor.created_at.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
        const idVal = `"${pageCursor.id.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
        query = query.or(`created_at.lt.${caVal},and(created_at.eq.${caVal},id.lt.${idVal})`).limit(pageSize);
      } else {
        query = query.range(from, to);
      }

      const { data: wData, error: wError, count } = await query;

      if (wError) {
        console.warn('Error fetching withdrawals:', wError.message);
      }

      const withdrawalRows: any[] = Array.isArray(wData) ? (wData as any[]) : [];

      if (typeof count === 'number') {
        setTotalRecords(count);
      } else if (!useKeyset) {
        setTotalRecords(withdrawalRows.length);
      }

      if (!wError && withdrawalRows.length === pageSize) {
        const tail = withdrawalRows[withdrawalRows.length - 1];
        if (tail?.created_at && tail?.id) {
          withdrawalPageCursorsRef.current.set(targetPage + 1, {
            created_at: String(tail.created_at),
            id: String(tail.id),
          });
        }
      }

      // Fetch profiles only for users in the current page
      const userIds = Array.from(new Set((wData || []).map((w: any) => w.user_id).filter(Boolean)));
      const profilesMap = new Map<string, any>();
      if (userIds.length > 0) {
        const { data: pData } = await supabase
          .from('profiles')
          .select('id, personal_name, business_name, email, mobile_number')
          .in('id', userIds);

        if (pData) {
          pData.forEach((p: any) => profilesMap.set(p.id, p));
        }
      }

      let records: WithdrawalRecord[] = [];

      if (!wError && wData && wData.length > 0) {
        records = wData.map((item: any) => {
          const methodStr = String(item.payment_method || '');
          const accTypeStr = String(item.account_type || '');
          const inferredPassive = Boolean(
            item.is_passive ||
            methodStr.toLowerCase().includes('passive') ||
            accTypeStr.toLowerCase().includes('passive')
          );
          return {
            id: item.id,
            user_id: item.user_id,
            amount: Number(item.amount) || 0,
            payment_method: methodStr.replace(/\s*\(Passive\)\s*/i, '') || 'bKash',
            account_number: item.account_number || '',
            account_type: accTypeStr || 'Personal',
            bank_name: item.bank_name || '',
            bank_branch: item.bank_branch || '',
            account_holder: item.account_holder || '',
            status: item.status || 'Pending',
            admin_note: item.admin_note || '',
            trx_id: item.trx_id || '',
            is_passive: inferredPassive,
            created_at: item.created_at,
            updated_at: item.updated_at,
            user_profile: profilesMap.get(item.user_id) || {}
          };
        });
      }

      records.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
      setWithdrawals(records);
    } catch (error) {
      console.error('Error loading withdrawals:', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchWithdrawals(page);
  }, [page, statusFilter, methodFilter, debouncedSearch]);

  useEffect(() => {
    void fetchKpiSummary();

    const channel = supabase.channel('admin_withdrawals_realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'withdrawals' }, () => {
        void fetchWithdrawals(page);
        void fetchKpiSummary();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [page, statusFilter, methodFilter, debouncedSearch]);

  const copyToClipboard = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleOpenAction = (item: WithdrawalRecord, type: 'complete' | 'reject' | 'processing') => {
    setActiveItem(item);
    setActionType(type);
    setTrxIdInput(item.trx_id || '');
    setNoteInput(item.admin_note || '');
    setActionMessage(null);
  };

  const handleCloseModal = () => {
    setActiveItem(null);
    setActionType(null);
    setTrxIdInput('');
    setNoteInput('');
    setActionMessage(null);
  };

  const handleSubmitAction = async () => {
    if (!activeItem || !actionType) return;

    try {
      setIsSubmittingAction(true);
      setActionMessage(null);

      const newStatus = 
        actionType === 'complete' ? 'Completed' :
        actionType === 'reject' ? 'Rejected' : 'Processing';

      const { error: updateError } = await supabase
        .from('withdrawals')
        .update({
          status: newStatus,
          trx_id: trxIdInput.trim() || null,
          admin_note: noteInput.trim() || null,
          updated_at: new Date().toISOString()
        })
        .eq('id', activeItem.id);

      if (updateError) {
        throw new Error(updateError.message || 'উত্তোলন স্ট্যাটাস আপডেট করা যায়নি।');
      }

      const ledgerStatus =
        newStatus === 'Completed'
          ? 'completed'
          : newStatus === 'Rejected'
          ? 'rejected'
          : 'processing';
      const ledgerDetails = trxIdInput.trim()
        ? `অ্যাকাউন্ট: ${activeItem.account_number} | TrxID: ${trxIdInput.trim()}`
        : noteInput.trim()
        ? `অ্যাকাউন্ট: ${activeItem.account_number} | নোট: ${noteInput.trim()}`
        : undefined;

      await walletLedgerService.updateStatusByReferenceId(
        activeItem.id,
        ledgerStatus,
        ledgerDetails
      );

      if (newStatus === 'Rejected' && activeItem.status !== 'Rejected') {
        await walletLedgerService.recordWithdrawalRefund({
          userId: activeItem.user_id,
          amount: activeItem.amount,
          isPassive: activeItem.is_passive,
          referenceId: activeItem.id,
          reason: noteInput.trim() || 'অ্যাডমিন কর্তৃক উত্তোলন আবেদন বাতিল করা হয়েছে এবং টাকা ব্যালেন্সে ফেরত প্রদান করা হয়েছে।'
        });
      }

      setWithdrawals(prev => prev.map(w => {
        if (w.id === activeItem.id) {
          return {
            ...w,
            status: newStatus,
            trx_id: trxIdInput.trim() || undefined,
            admin_note: noteInput.trim() || undefined,
            updated_at: new Date().toISOString()
          };
        }
        return w;
      }));

      window.dispatchEvent(new CustomEvent('bexo_wallet_updated', { detail: { userId: activeItem.user_id } }));
      void fetchKpiSummary();
      handleCloseModal();
    } catch (err: any) {
      console.error('Failed to update withdrawal:', err);
      setActionMessage({ type: 'error', text: err.message || 'স্ট্যাটাস আপডেট করতে সমস্যা হয়েছে।' });
    } finally {
      setIsSubmittingAction(false);
    }
  };

  const filteredWithdrawals = withdrawals;

  return (
    <div className="space-y-5 pb-16">
      {/* Header */}
      <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-[10px] bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-900/50 text-[#c2410c] dark:text-orange-400 flex items-center justify-center shrink-0">
            <HandCoins className="w-5 h-5" strokeWidth={1.5} />
          </div>
          <div>
            <h1 className="text-lg font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
              উত্তোলন ও পে-আউট রিকোয়েস্ট (Withdrawals)
            </h1>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              রিসেলারদের টাকা উত্তোলনের আবেদনসমূহ যাচাই ও ট্রানজেকশন আইডি প্রদান করুন।
            </p>
          </div>
        </div>

        <GlassButton
          onClick={() => {
            void fetchWithdrawals(page);
            void fetchKpiSummary();
          }}
          disabled={loading}
          className="h-9 inline-flex items-center gap-2 px-3.5 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 rounded-[10px] text-xs font-semibold transition-colors cursor-pointer shrink-0 disabled:opacity-50"
         material="tinted" tint={0.5}>
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-[#c2410c]' : ''}`} strokeWidth={1.5} />
          <span>রিফ্রেশ</span>
        </GlassButton>
      </div>

      {/* Analytics Metric Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4">
          <span className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider">মোট রিকোয়েস্ট</span>
          <div className="text-2xl font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-50 mt-1">
            {toBengaliNumber(kpiSummary.totalCount)} <span className="text-xs font-sans font-normal text-zinc-400">টি</span>
          </div>
        </div>

        <div className="bg-white dark:bg-[#111113] border border-amber-200 dark:border-amber-900/50 rounded-xl p-4">
          <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 uppercase tracking-wider">অপেক্ষমান (Pending)</span>
          <div className="text-2xl font-bold font-mono tabular-nums text-amber-700 dark:text-amber-400 mt-1">
            {toBengaliNumber(kpiSummary.pendingCount)} <span className="text-xs font-sans font-normal text-amber-600/80 dark:text-amber-400/80">টি</span>
          </div>
          <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1 tabular-nums">৳{toBengaliNumber(kpiSummary.pendingTotalAmount)} পরিশোধ বাকি</div>
        </div>

        <div className="bg-white dark:bg-[#111113] border border-emerald-200 dark:border-emerald-900/50 rounded-xl p-4">
          <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 uppercase tracking-wider">পরিশোধিত (Completed)</span>
          <div className="text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
            {toBengaliNumber(kpiSummary.completedCount)} <span className="text-xs font-sans font-normal text-emerald-600/80 dark:text-emerald-400/80">টি</span>
          </div>
          <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1 tabular-nums">৳{toBengaliNumber(kpiSummary.completedTotalAmount)} মোট পরিশোধিত</div>
        </div>

        <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4">
          <span className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 uppercase tracking-wider">বাতিল (Rejected)</span>
          <div className="text-2xl font-bold font-mono tabular-nums text-rose-600 dark:text-rose-400 mt-1">
            {toBengaliNumber(kpiSummary.rejectedCount)} <span className="text-xs font-sans font-normal text-zinc-400">টি</span>
          </div>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-3.5 flex flex-col md:flex-row items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 w-full md:w-auto">
          {([
            { id: 'ALL', label: 'সকল' },
            { id: 'Pending', label: 'পেন্ডিং' },
            { id: 'Processing', label: 'প্রসেসিং' },
            { id: 'Completed', label: 'সম্পন্ন' },
            { id: 'Rejected', label: 'বাতিল' }
          ] as const).map(tab => {
            const isActive = statusFilter === tab.id;
            return (
              <GlassButton
                key={tab.id}
                onClick={() => {
                  setPage(1);
                  setStatusFilter(tab.id);
                  setSearchParams((prev) => {
                    const next = new URLSearchParams(prev);
                    if (tab.id === 'ALL') {
                      next.delete('status');
                    } else {
                      next.set('status', tab.id.toLowerCase());
                    }
                    return next;
                  });
                }}
                className={`h-8 px-3 rounded-[8px] text-xs font-semibold transition-colors cursor-pointer border ${
                  isActive
                    ? 'bg-[#c2410c] text-white border-[#c2410c]'
                    : 'bg-zinc-50 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                }`}
               size="sm" material="tinted" tint={0.5}>
                {tab.label}
              </GlassButton>
            );
          })}
        </div>

        <div className="relative w-full md:w-72">
          <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" strokeWidth={1.5} />
          <input
            type="text"
            placeholder="রিসেলার, একাউন্ট বা TrxID..."
            value={searchQuery}
            onChange={(e) => {
              setPage(1);
              setSearchQuery(e.target.value);
            }}
            className="w-full h-9 pl-9 pr-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 focus:outline-none focus:border-[#c2410c]"
          />
        </div>
      </div>

      {/* Withdrawals List */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map(i => (
            <div key={i} className="h-24 bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl" />
          ))}
        </div>
      ) : filteredWithdrawals.length === 0 ? (
        <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-12 text-center text-xs font-medium text-zinc-500 dark:text-zinc-400">
          কোনো উত্তোলনের আবেদন পাওয়া যায়নি।
        </div>
      ) : (
        <div className="space-y-3">
          {filteredWithdrawals.map(item => {
            const reseller = item.user_profile;
            const isPending = item.status === 'Pending';

            return (
              <div
                key={item.id}
                className={`bg-white dark:bg-[#111113] border rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 transition-colors ${
                  isPending ? 'border-amber-300 dark:border-amber-800/70' : 'border-zinc-200 dark:border-zinc-800'
                }`}
              >
                <div className="space-y-2 flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`px-2 py-0.5 text-[10px] font-semibold uppercase rounded-md border ${
                      item.status === 'Completed' ? 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-900/50' :
                      item.status === 'Rejected' ? 'bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-400 border-rose-200 dark:border-rose-900/50' :
                      item.status === 'Processing' ? 'bg-blue-50 dark:bg-blue-950/30 text-[#104b98] dark:text-blue-400 border-blue-200 dark:border-blue-900/50' :
                      'bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-900/50'
                    }`}>
                      {item.status}
                    </span>
                    {item.is_passive && (
                      <span className="px-2 py-0.5 text-[10px] font-semibold rounded-md bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/60">
                        Passive
                      </span>
                    )}
                    <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100">{item.payment_method}</span>
                    <span className="text-[11px] text-zinc-400 tabular-nums">• {new Date(item.created_at).toLocaleDateString()}</span>
                  </div>

                  <div className="flex flex-wrap items-center gap-4 text-xs">
                    <div>
                      <span className="text-zinc-500 dark:text-zinc-400">রিসেলার: </span>
                      <strong className="text-zinc-900 dark:text-zinc-100 font-semibold">{reseller?.personal_name || 'N/A'}</strong>
                    </div>
                    <div>
                      <span className="text-zinc-500 dark:text-zinc-400">একাউন্ট: </span>
                      <strong className="font-mono tabular-nums text-zinc-900 dark:text-zinc-100">{item.account_number}</strong>
                    </div>
                  </div>

                  {item.trx_id && (
                    <p className="text-xs text-emerald-700 dark:text-emerald-400 font-mono font-semibold">
                      TrxID: {item.trx_id}
                    </p>
                  )}

                  {item.admin_note && (
                    <p className="text-xs text-zinc-600 dark:text-zinc-400">
                      নোট: {item.admin_note}
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-between lg:justify-end gap-4 border-t lg:border-t-0 border-zinc-100 dark:border-zinc-800 pt-3 lg:pt-0 shrink-0">
                  <div className="text-left lg:text-right">
                    <p className="text-[10px] text-zinc-400 font-semibold uppercase tracking-wider">পরিমাণ</p>
                    <p className="text-xl font-bold font-mono tabular-nums text-[#c2410c] dark:text-orange-400">৳{toBengaliNumber(item.amount)}</p>
                  </div>

                  {(isPending || item.status === 'Processing') && (
                    <div className="flex flex-wrap gap-2">
                      {isPending && (
                        <GlassButton
                          onClick={() => handleOpenAction(item, 'processing')}
                          className="h-8 px-3 bg-amber-50 dark:bg-amber-950/30 hover:bg-amber-100 dark:hover:bg-amber-900/40 border border-amber-200 dark:border-amber-900/50 text-amber-800 dark:text-amber-300 rounded-[8px] text-xs font-semibold cursor-pointer transition-colors"
                         size="sm" material="tinted" tint={0.5}>
                          প্রসেসিং
                        </GlassButton>
                      )}
                      <GlassButton
                        onClick={() => handleOpenAction(item, 'complete')}
                        className="h-8 px-3.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-[8px] text-xs font-semibold cursor-pointer transition-colors"
                       size="sm" material="tinted" tint={0.5}>
                        অনুমোদন
                      </GlassButton>
                      <GlassButton
                        onClick={() => handleOpenAction(item, 'reject')}
                        className="h-8 px-3.5 bg-white dark:bg-zinc-900 hover:bg-rose-50 dark:hover:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 text-rose-600 dark:text-rose-400 rounded-[8px] text-xs font-semibold cursor-pointer transition-colors"
                       size="sm" material="tinted" tint={0.5}>
                        বাতিল
                      </GlassButton>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Pagination Controls */}
      {totalRecords > 20 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-[#111113] px-4 py-3 rounded-xl border border-zinc-200 dark:border-zinc-800">
          <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400 tabular-nums">
            মোট <span className="font-semibold text-zinc-900 dark:text-zinc-100">{totalRecords}</span> টির মধ্যে দেখাচ্ছে{' '}
            <span className="font-semibold text-zinc-900 dark:text-zinc-100">{(page - 1) * 20 + 1} - {Math.min(page * 20, totalRecords)}</span>
          </p>
          <div className="flex items-center gap-2">
            <GlassButton
              onClick={() => setPage(p => Math.max(1, p - 1))}
              disabled={page <= 1}
              className="h-8 px-3 text-xs font-semibold rounded-[8px] border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
             size="sm" material="tinted" tint={0.5}>
              পূর্ববর্তী
            </GlassButton>
            <span className="text-xs font-semibold px-2 text-zinc-600 dark:text-zinc-300 tabular-nums">
              পৃষ্ঠা {page} / {Math.ceil(totalRecords / 20)}
            </span>
            <GlassButton
              onClick={() => setPage(p => p + 1)}
              disabled={page * 20 >= totalRecords}
              className="h-8 px-3 text-xs font-semibold rounded-[8px] border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
             size="sm" material="tinted" tint={0.5}>
              পরবর্তী
            </GlassButton>
          </div>
        </div>
      )}

      {/* Action Modal */}
      {activeItem && actionType && (
        <div className="fixed inset-0 bg-zinc-950/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl max-w-md w-full p-5 shadow-sm space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h3 className="font-bold text-sm text-zinc-900 dark:text-zinc-50">
                {actionType === 'complete' ? 'পেমেন্ট অনুমোদন' : actionType === 'processing' ? 'প্রসেসিং হিসেবে চিহ্নিত করুন' : 'উত্তোলন বাতিল'}
              </h3>
              <GlassButton
                type="button"
                onClick={handleCloseModal}
                aria-label="বন্ধ করুন"
                className="p-1.5 rounded-[8px] text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
               tint={0.5}>
                <X className="w-4 h-4" strokeWidth={1.5} />
              </GlassButton>
            </div>

            {actionMessage && (
              <div className={`p-3 rounded-[10px] text-xs font-semibold border ${
                actionMessage.type === 'error'
                  ? 'bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-400 border-rose-200 dark:border-rose-900/50'
                  : 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-900/50'
              }`}>
                {actionMessage.text}
              </div>
            )}

            {actionType === 'complete' && (
              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                  ট্রানজেকশন আইডি (TrxID)
                </label>
                <input
                  type="text"
                  placeholder="উদা: BK92847190"
                  value={trxIdInput}
                  onChange={(e) => setTrxIdInput(e.target.value)}
                  className="w-full h-9 px-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs text-zinc-900 dark:text-zinc-100 font-mono focus:outline-none focus:border-[#c2410c]"
                />
              </div>
            )}

            {(actionType === 'reject' || actionType === 'processing') && (
              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                  {actionType === 'reject' ? 'বাতিলের কারণ' : 'প্রসেসিং নোট (ঐচ্ছিক)'}
                </label>
                <textarea
                  rows={2}
                  placeholder={actionType === 'reject' ? 'ভুল একাউন্ট নম্বর...' : 'যেমন: ভেরিফিকেশন চলছে...'}
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  className="w-full px-3 py-2 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                />
              </div>
            )}

            <div className="flex gap-2 pt-2 border-t border-zinc-100 dark:border-zinc-800">
              <GlassButton
                onClick={handleCloseModal}
                className="flex-1 h-9 bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs font-semibold cursor-pointer transition-colors"
               material="tinted" tint={0.5}>
                বাতিল
              </GlassButton>
              <GlassButton
                onClick={handleSubmitAction}
                disabled={isSubmittingAction}
                className="flex-1 h-9 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] text-xs font-semibold cursor-pointer disabled:opacity-50 transition-colors"
               material="tinted" tint={0.5}>
                {isSubmittingAction ? 'প্রসেস হচ্ছে...' : 'কনফার্ম করুন'}
              </GlassButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
