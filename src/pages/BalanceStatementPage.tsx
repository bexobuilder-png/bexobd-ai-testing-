import React, { useState, useEffect, useMemo } from 'react';
import { FileText, Search, Wallet, Info, X } from 'lucide-react';
import DashboardLayout from '../components/dashboard/DashboardLayout';
import { useAuth } from '../contexts/AuthContext';
import {
  walletLedgerService,
  type WalletCursor,
  type WalletTransaction,
} from '../lib/walletLedgerService';
import { useRealtimeCache } from '../lib/realtimeCache';
import TypewriterLoader from '../components/ui/TypewriterLoader';
import { GlassButton } from '@/components/liquid-glass';

type SortField = 'created_at' | 'title' | 'amount' | 'running_balance';
type SortDirection = 'asc' | 'desc';

export default function BalanceStatementPage() {
  const { profile, user } = useAuth();
  const activeUserId = user?.id || profile?.id || '';
  const { useSectionData } = useRealtimeCache();
  const {
    data: walletCache,
    isLoading: loading,
    refetch: loadData,
  } = useSectionData<{
    transactions: WalletTransaction[];
    balance: number;
    hasMore?: boolean;
    nextCursor?: WalletCursor | null;
  }>('wallet');

  const [olderTransactions, setOlderTransactions] = useState<WalletTransaction[]>([]);
  const [olderCursor, setOlderCursor] = useState<WalletCursor | null>(null);
  const [olderHasMore, setOlderHasMore] = useState<boolean | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);

  useEffect(() => {
    setOlderTransactions([]);
    setOlderCursor(null);
    setOlderHasMore(null);
  }, [activeUserId]);

  const transactions = useMemo(() => {
    const firstPage = walletCache?.transactions || [];
    if (olderTransactions.length === 0) return firstPage;
    const seen = new Set(firstPage.map((t) => t.id));
    const merged = [...firstPage];
    for (const oldItem of olderTransactions) {
      if (!seen.has(oldItem.id)) {
        seen.add(oldItem.id);
        merged.push(oldItem);
      }
    }
    return merged;
  }, [walletCache?.transactions, olderTransactions]);

  const activeCursor = olderCursor ?? walletCache?.nextCursor ?? null;
  const canLoadOlder = olderHasMore !== null ? olderHasMore : Boolean(walletCache?.hasMore);

  const handleLoadOlder = async () => {
    if (!activeUserId || loadingOlder || !canLoadOlder) return;
    setLoadingOlder(true);
    try {
      const res = await walletLedgerService.getUserTransactionsPage(activeUserId, {
        limit: 50,
        cursor: activeCursor,
        includePassive: false,
      });
      setOlderTransactions((prev) => [...prev, ...res.transactions]);
      setOlderCursor(res.nextCursor);
      setOlderHasMore(res.hasMore);
    } finally {
      setLoadingOlder(false);
    }
  };

  const [searchTerm, setSearchTerm] = useState('');
  const [entriesPerPage, setEntriesPerPage] = useState<number>(100);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [sortField, setSortField] = useState<SortField>('created_at');
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');

  useEffect(() => {
    loadData();

    const handleWalletUpdated = () => loadData();
    const handleRechargeUpdated = () => loadData();
    const handleAddBalanceUpdated = () => loadData();
    const handleOrdersUpdated = () => loadData();

    window.addEventListener('bexo_wallet_updated', handleWalletUpdated);
    window.addEventListener('bexo_recharge_status_updated', handleRechargeUpdated);
    window.addEventListener('bexo_add_balance_updated', handleAddBalanceUpdated);
    window.addEventListener('bexo_orders_updated', handleOrdersUpdated);

    return () => {
      window.removeEventListener('bexo_wallet_updated', handleWalletUpdated);
      window.removeEventListener('bexo_recharge_status_updated', handleRechargeUpdated);
      window.removeEventListener('bexo_add_balance_updated', handleAddBalanceUpdated);
      window.removeEventListener('bexo_orders_updated', handleOrdersUpdated);
    };
  }, [profile?.id, user?.id]);

  const parseTransactionDate = (dateStr: string): Date => {
    const d = new Date(dateStr);
    if (!isNaN(d.getTime())) return d;
    return new Date();
  };

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDirection(field === 'created_at' ? 'desc' : 'asc');
    }
  };

  const filteredAndSortedTransactions = useMemo(() => {
    let result = [...transactions];

    if (searchTerm.trim()) {
      const q = searchTerm.toLowerCase().trim();
      result = result.filter((trx) => {
        const titleMatch = (trx.title || '').toLowerCase().includes(q);
        const detailsMatch = (trx.details || '').toLowerCase().includes(q);
        const refMatch = (trx.reference_id || '').toLowerCase().includes(q);
        const amountMatch = String(trx.amount).includes(q);
        const balanceMatch = String(trx.running_balance).includes(q);
        const dateMatch = (trx.created_at || '').toLowerCase().includes(q);
        return (
          titleMatch ||
          detailsMatch ||
          refMatch ||
          amountMatch ||
          balanceMatch ||
          dateMatch
        );
      });
    }

    result.sort((a, b) => {
      let comparison = 0;
      if (sortField === 'created_at') {
        comparison =
          parseTransactionDate(a.created_at).getTime() -
          parseTransactionDate(b.created_at).getTime();
      } else if (sortField === 'title') {
        comparison = (a.title || '').localeCompare(b.title || '', 'bn');
      } else if (sortField === 'amount') {
        const signedA = a.trx_type === 'debit' ? -Math.abs(a.amount) : Math.abs(a.amount);
        const signedB = b.trx_type === 'debit' ? -Math.abs(b.amount) : Math.abs(b.amount);
        comparison = signedA - signedB;
      } else if (sortField === 'running_balance') {
        comparison = a.running_balance - b.running_balance;
      }
      return sortDirection === 'asc' ? comparison : -comparison;
    });

    return result;
  }, [transactions, searchTerm, sortField, sortDirection]);

  const totalEntries = filteredAndSortedTransactions.length;
  const totalPages = Math.max(1, Math.ceil(totalEntries / entriesPerPage));
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const startIndex = (safeCurrentPage - 1) * entriesPerPage;
  const endIndex = Math.min(startIndex + entriesPerPage, totalEntries);
  const currentEntries = filteredAndSortedTransactions.slice(startIndex, endIndex);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const visiblePageNumbers = useMemo(() => {
    const pages: number[] = [];
    const maxVisible = 5;
    let start = Math.max(1, safeCurrentPage - 2);
    const end = Math.min(totalPages, start + maxVisible - 1);
    if (end - start + 1 < maxVisible) {
      start = Math.max(1, end - maxVisible + 1);
    }
    for (let i = start; i <= end; i++) {
      pages.push(i);
    }
    return pages;
  }, [safeCurrentPage, totalPages]);

  const formatTableDateTime = (dateStr: string) => {
    const d = parseTransactionDate(dateStr);
    const pad = (n: number) => String(n).padStart(2, '0');
    const datePart = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const timePart = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    return { datePart, timePart };
  };

  const formatLedgerNumber = (val: number) => {
    const rounded = Math.round(val * 100) / 100;
    if (Number.isInteger(rounded)) {
      return rounded.toLocaleString('en-US');
    }
    return rounded.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  };

  return (
    <DashboardLayout>
      <div className="w-full max-w-4xl mx-auto space-y-3 sm:space-y-3.5 pb-10">
        {/* 1. Top Header Banner */}
        <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111113]">
          <div className="px-4 py-3.5 sm:px-5 sm:py-4 flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-[10px] bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-center justify-center shrink-0">
                <Wallet className="w-5 h-5 text-[#104b98] dark:text-sky-400" strokeWidth={1.5} />
              </div>

              <div className="min-w-0">
                <h1 className="text-base sm:text-lg font-bold text-zinc-900 dark:text-zinc-100 tracking-tight leading-tight">
                  ব্যালেন্স স্টেটমেন্ট
                </h1>
                <p className="text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400 font-medium mt-0.5">
                  আপনার লেনদেনের সম্পূর্ণ হিস্টোরি দেখুন
                </p>
              </div>
            </div>
            {walletCache !== null && (
              <div className="px-3.5 py-1.5 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-right">
                <div className="text-[10px] font-semibold text-zinc-500 dark:text-zinc-400">বর্তমান ব্যালেন্স</div>
                <div className="text-sm sm:text-base font-bold text-[#104b98] dark:text-sky-400 tabular-nums">
                  ৳{formatLedgerNumber(Number(walletCache.balance || 0))}
                </div>
              </div>
            )}
          </div>
        </section>

        {/* 2. Search Input Bar */}
        <div className="relative">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" strokeWidth={1.5} />
          <input
            type="text"
            placeholder="Search..."
            aria-label="লেনদেন খুঁজুন"
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setCurrentPage(1);
            }}
            className="w-full h-10 sm:h-[42px] pl-9 pr-9 py-1.5 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs sm:text-[13px] text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-[#c2410c] transition-colors"
          />
          {searchTerm && (
            <GlassButton
              type="button"
              onClick={() => {
                setSearchTerm('');
                setCurrentPage(1);
              }}
              aria-label="সার্চ মুছুন"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 p-1 rounded-[8px] cursor-pointer"
             tint={0.5}>
              <X className="w-3.5 h-3.5" strokeWidth={1.5} />
            </GlassButton>
          )}
        </div>

        {/* 3. 4-Column Statement Table */}
        <div className="bg-white dark:bg-[#111113] rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#104b98] text-white text-[11px] sm:text-xs font-semibold select-none divide-x divide-white/15">
                  <th
                    onClick={() => handleSort('created_at')}
                    className="py-2.5 px-2.5 sm:px-3 cursor-pointer hover:bg-[#0d3b7a] transition-colors w-[78px] sm:w-[116px]"
                  >
                    তারিখ ও সময়
                  </th>
                  <th
                    onClick={() => handleSort('title')}
                    className="py-2.5 px-2.5 sm:px-3 cursor-pointer hover:bg-[#0d3b7a] transition-colors"
                  >
                    লেনদেনের বিবরণ
                  </th>
                  <th
                    onClick={() => handleSort('amount')}
                    className="py-2.5 px-2 sm:px-3 text-center cursor-pointer hover:bg-[#0d3b7a] transition-colors w-[64px] sm:w-[96px]"
                  >
                    <span className="leading-tight">
                      পরিমাণ
                      <span className="block sm:inline sm:ml-1">(৳)</span>
                    </span>
                  </th>
                  <th
                    onClick={() => handleSort('running_balance')}
                    className="py-2.5 px-2 sm:px-3 text-center cursor-pointer hover:bg-[#0d3b7a] transition-colors w-[66px] sm:w-[96px]"
                  >
                    <span className="leading-tight">
                      ব্যালেন্স
                      <span className="block sm:inline sm:ml-1">(৳)</span>
                    </span>
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800 text-[11px] sm:text-xs">
                {(loading || walletCache === null) ? (
                  <tr>
                    <td colSpan={4} className="py-6 px-4">
                      <TypewriterLoader
                        variant="impala"
                        label="ব্যালেন্স স্টেটমেন্ট লোড হচ্ছে..."
                      />
                    </td>
                  </tr>
                ) : currentEntries.length === 0 ? (
                  <tr>
                    <td
                      colSpan={4}
                      className="py-10 px-4 text-center text-zinc-500 dark:text-zinc-400"
                    >
                      <div className="flex flex-col items-center justify-center gap-1.5">
                        <div className="w-10 h-10 rounded-[10px] bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-center justify-center">
                          <FileText className="w-5 h-5 text-[#104b98] dark:text-sky-400" strokeWidth={1.5} />
                        </div>
                        <p className="font-semibold text-xs sm:text-sm text-zinc-800 dark:text-zinc-200">
                          কোনো লেনদেন রেকর্ড পাওয়া যায়নি
                        </p>
                      </div>
                    </td>
                  </tr>
                ) : (
                  currentEntries.map((trx) => {
                    const isCredit = trx.trx_type === 'credit';
                    const { datePart, timePart } = formatTableDateTime(trx.created_at);
                    const absAmt = Math.abs(trx.amount);
                    const isZero = absAmt === 0;
                    const formattedAmount = isZero
                      ? '0'
                      : isCredit
                      ? formatLedgerNumber(absAmt)
                      : `-${formatLedgerNumber(absAmt)}`;
                    const formattedBalance = formatLedgerNumber(trx.running_balance);

                    return (
                      <tr
                        key={trx.id}
                        className="odd:bg-white even:bg-zinc-50/70 dark:odd:bg-[#111113] dark:even:bg-zinc-900/40 divide-x divide-zinc-200/70 dark:divide-zinc-800/80"
                      >
                        <td className="py-2 sm:py-2.5 px-2 sm:px-3 align-top tabular-nums text-[10px] sm:text-[11px] font-medium text-zinc-800 dark:text-zinc-300 leading-tight">
                          <div className="whitespace-nowrap">{datePart}</div>
                          <div className="text-zinc-500 dark:text-zinc-400 whitespace-nowrap mt-0.5">
                            {timePart}
                          </div>
                        </td>

                        <td className="py-2 sm:py-2.5 px-2 sm:px-3 align-top text-zinc-900 dark:text-zinc-100 font-medium leading-snug break-words">
                          {trx.title}
                        </td>

                        <td className="py-2 sm:py-2.5 px-1.5 sm:px-3 text-center align-middle whitespace-nowrap tabular-nums">
                          <span
                            className={`font-bold text-[11px] sm:text-xs ${
                              isZero || isCredit
                                ? 'text-[#059669] dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {formattedAmount}
                          </span>
                        </td>

                        <td className="py-2 sm:py-2.5 px-1.5 sm:px-3 text-center align-middle whitespace-nowrap tabular-nums font-bold text-[11px] sm:text-xs text-zinc-900 dark:text-zinc-100">
                          {formattedBalance}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* 4. Entries Selector + Showing Summary + Pagination */}
        <div className="space-y-2.5 pt-0.5">
          <div className="flex items-center justify-center gap-2 text-[11px] sm:text-xs font-semibold text-zinc-700 dark:text-zinc-300">
            <span>Show</span>
            <select
              aria-label="প্রতি পেজে এন্ট্রি সংখ্যা"
              value={entriesPerPage}
              onChange={(e) => {
                setEntriesPerPage(Number(e.target.value));
                setCurrentPage(1);
              }}
              className="h-8 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[8px] px-2.5 py-1 text-[11px] sm:text-xs font-semibold text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c] cursor-pointer tabular-nums"
            >
              <option value={10}>10</option>
              <option value={25}>25</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
            </select>
            <span>entries</span>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-between gap-2.5 text-[11px] sm:text-xs text-zinc-600 dark:text-zinc-400">
            <div className="font-medium tabular-nums">
              {(loading || walletCache === null) && totalEntries === 0 ? (
                'ব্যালেন্স স্টেটমেন্ট লোড হচ্ছে...'
              ) : totalEntries === 0 ? (
                'কোনো লেনদেন পাওয়া যায়নি (০টি এন্ট্রি)'
              ) : (
                <>
                  Showing <span className="font-bold text-zinc-900 dark:text-zinc-100">{startIndex + 1}</span> to{' '}
                  <span className="font-bold text-zinc-900 dark:text-zinc-100">{endIndex}</span> of{' '}
                  <span className="font-bold text-zinc-900 dark:text-zinc-100">{totalEntries}</span> entries
                </>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <GlassButton
                type="button"
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={safeCurrentPage <= 1}
                className="h-8 px-3 py-1 rounded-[8px] bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-45 text-[11px] sm:text-xs font-semibold text-zinc-800 dark:text-zinc-200 transition-colors cursor-pointer disabled:cursor-not-allowed"
               size="sm" material="tinted" tint={0.5}>
                Previous
              </GlassButton>

              {visiblePageNumbers.map((pageNum) => (
                <GlassButton
                  key={pageNum}
                  type="button"
                  onClick={() => setCurrentPage(pageNum)}
                  className={`min-w-[32px] h-8 px-2 py-1 rounded-[8px] text-[11px] sm:text-xs font-semibold tabular-nums transition-colors cursor-pointer ${
                    safeCurrentPage === pageNum
                      ? 'bg-[#104b98] text-white border border-[#104b98]'
                      : 'bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800'
                  }`}
                 size="sm" material="tinted" tint={0.5}>
                  {pageNum}
                </GlassButton>
              ))}

              <GlassButton
                type="button"
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                disabled={safeCurrentPage >= totalPages}
                className="h-8 px-3 py-1 rounded-[8px] bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-45 text-[11px] sm:text-xs font-semibold text-zinc-800 dark:text-zinc-200 transition-colors cursor-pointer disabled:cursor-not-allowed"
               size="sm" material="tinted" tint={0.5}>
                Next
              </GlassButton>
            </div>
          </div>

          {canLoadOlder && (
            <div className="flex justify-center pt-1">
              <GlassButton
                type="button"
                onClick={handleLoadOlder}
                disabled={loadingOlder}
                className="px-4 py-1.5 rounded-[8px] bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 border border-zinc-200 dark:border-zinc-700 text-[#104b98] dark:text-sky-400 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
               material="tinted" tint={0.5}>
                {loadingOlder ? 'লোড হচ্ছে...' : 'আরও পুরোনো লেনদেন লোড করুন'}
              </GlassButton>
            </div>
          )}
        </div>

        {/* 5. Bottom Info Notice Banner */}
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111113] px-3.5 py-3 sm:px-4">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-[8px] bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-[#104b98] dark:text-sky-400 flex items-center justify-center shrink-0">
              <Info className="w-4 h-4" strokeWidth={1.5} />
            </div>
            <p className="text-[11px] sm:text-xs font-semibold text-zinc-700 dark:text-zinc-300 leading-snug">
              এই স্টেটমেন্টে আপনার সকল লেনদেনের বিবরণ দেখানো হচ্ছে।
            </p>
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}
