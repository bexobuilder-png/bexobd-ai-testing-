import { useState, useMemo } from 'react';
import {
  CheckCircle2,
  Clock,
  RefreshCw,
  Wallet,
  Plus,
  Search,
  Copy,
  Check,
  X,
  ArrowLeft,
  FileText,
  Hash,
  Calendar,
  Smartphone,
  Info
} from 'lucide-react';
import { Link } from 'react-router-dom';
import SharedMethodEmblem from '../payout/MethodEmblem';
import { toBengaliNumber } from '../../data/categoryCatalog';
import { GlassButton } from '@/components/liquid-glass';

export interface PayoutHistoryItem {
  id: string;
  requestRef: string;
  amount: number;
  charge?: number;
  method: string;
  accountNumber: string;
  accountType?: string;
  bankName?: string;
  accountHolder?: string;
  adminNote?: string;
  status: 'completed' | 'processing' | 'rejected' | 'pending';
  date: string;
  rawCreatedAt: string;
  trxId: string;
  isPassive?: boolean;
}

export interface ReceiptBannerSummary {
  withdrawalId: string;
  trxId: string;
  amount: number;
  method: string;
  accountNumber: string;
}

interface WithdrawalHistoryViewProps {
  payoutList: PayoutHistoryItem[];
  loading: boolean;
  availableBalance: number;
  showBalance: boolean;
  onToggleBalance: () => void;
  onRefresh: () => void;
  onNewWithdraw: () => void;
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
  receipt?: ReceiptBannerSummary | null;
  historyFilter: 'all' | 'pending' | 'processing' | 'completed' | 'rejected';
  onFilterChange: (filter: 'all' | 'pending' | 'processing' | 'completed' | 'rejected') => void;
  getMethodTitle: (methodKey: string) => string;
  getMethodMeta: (methodKey: string) => {
    title: string;
    shortName: string;
    iconKey?: string;
    logoUrl?: string;
    brandColor?: string;
  };
}

function formatIsoDate(dateInput: string): string {
  if (!dateInput) return '—';
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '—';
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function getPayoutTypeTag(item: PayoutHistoryItem): { label: string; className: string } {
  if (item.isPassive) {
    return {
      label: '(প্যাসিভ)',
      className: 'bg-[#fef3c7] dark:bg-amber-950/60 text-[#b45309] dark:text-amber-300'
    };
  }
  const lowerMethod = (item.method || '').toLowerCase();
  if (lowerMethod.includes('bank')) {
    return {
      label: '(ব্যাংক)',
      className: 'bg-[#e0edff] dark:bg-blue-950/60 text-[#0052cc] dark:text-blue-300'
    };
  }
  return {
    label: '(ইনস্ট্যান্ট)',
    className: 'bg-[#ffe4ec] dark:bg-rose-950/50 text-[#be123c] dark:text-rose-300'
  };
}

export default function WithdrawalHistoryView({
  payoutList,
  loading,
  availableBalance,
  showBalance,
  onToggleBalance,
  onRefresh,
  onNewWithdraw,
  hasMore = false,
  loadingMore = false,
  onLoadMore,
  receipt,
  historyFilter,
  onFilterChange,
  getMethodTitle,
  getMethodMeta
}: WithdrawalHistoryViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedItem, setSelectedItem] = useState<PayoutHistoryItem | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const handleCopy = (value: string, key: string) => {
    if (!value) return;
    void navigator.clipboard?.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const counts = useMemo(() => {
    return {
      all: payoutList.length,
      pending: payoutList.filter((p) => p.status === 'pending').length,
      processing: payoutList.filter((p) => p.status === 'processing').length,
      completed: payoutList.filter((p) => p.status === 'completed').length,
      rejected: payoutList.filter((p) => p.status === 'rejected').length
    };
  }, [payoutList]);

  const filteredHistory = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return payoutList.filter((item) => {
      if (historyFilter !== 'all' && item.status !== historyFilter) return false;
      if (!q) return true;
      return (
        item.method.toLowerCase().includes(q) ||
        item.accountNumber.toLowerCase().includes(q) ||
        item.trxId.toLowerCase().includes(q) ||
        item.requestRef.toLowerCase().includes(q) ||
        String(item.amount).includes(q)
      );
    });
  }, [payoutList, historyFilter, searchQuery]);

  const filterTabs = [
    { id: 'all', label: 'সবগুলো', count: counts.all },
    { id: 'pending', label: 'পেন্ডিং', count: counts.pending },
    { id: 'processing', label: 'প্রসেসিং', count: counts.processing },
    { id: 'completed', label: 'সাকসেস', count: counts.completed },
    { id: 'rejected', label: 'ফেইল্ড', count: counts.rejected }
  ] as const;

  return (
    <div className="space-y-4">
      {/* Live Receipt Banner if user just submitted a withdrawal */}
      {receipt && (
        <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-800/60 p-3.5 flex items-center gap-3">
          <div className="w-9 h-9 rounded-[10px] bg-emerald-600 text-white flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-5 h-5" strokeWidth={1.5} />
          </div>
          <div className="text-xs leading-relaxed">
            <p className="font-bold text-emerald-800 dark:text-emerald-300">
              উত্তোলনের অনুরোধ জমা হয়েছে
            </p>
            <p className="text-zinc-600 dark:text-zinc-300">
              আপনার ৳{receipt.amount.toLocaleString('en-US')} টাকা{' '}
              {getMethodTitle(receipt.method)}-এ পেন্ডিং তালিকায় যুক্ত হয়েছে এবং ব্যালেন্স থেকে কেটে নেওয়া হয়েছে।
            </p>
          </div>
        </div>
      )}

      {/* Remaining Withdrawable Balance Banner */}
      <div className="rounded-2xl bg-zinc-900 dark:bg-[#111113] border border-zinc-800 p-4 sm:p-5 text-white flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-[10px] bg-[#c2410c] flex items-center justify-center shrink-0">
            <Wallet className="w-5 h-5 text-white" strokeWidth={1.5} />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] text-zinc-400 font-medium">অবশিষ্ট উত্তোলনযোগ্য ব্যালেন্স</p>
            <p className="text-xl sm:text-2xl font-bold tracking-tight tabular-nums truncate">
              {showBalance
                ? `৳ ${availableBalance.toLocaleString('en-US', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2
                  })}`
                : '৳ ••••••'}
            </p>
          </div>
        </div>
        <GlassButton
          type="button"
          onClick={onToggleBalance}
          className="px-3.5 py-2 rounded-[10px] bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-xs font-semibold text-zinc-100 whitespace-nowrap cursor-pointer shrink-0 transition-colors"
         material="tinted" tint={0.5}>
          {showBalance ? 'লুকান' : 'দেখুন'}
        </GlassButton>
      </div>

      {/* Main Withdrawal History Card */}
      <div className="bg-white dark:bg-[#111113] rounded-2xl border border-zinc-200 dark:border-zinc-800 p-4 sm:p-6 space-y-4">
        {/* Top Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-[10px] bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-center justify-center shrink-0">
              <Wallet className="w-5 h-5 text-[#c2410c]" strokeWidth={1.5} />
            </div>
            <div className="min-w-0">
              <h1 className="text-lg sm:text-xl font-bold text-zinc-900 dark:text-zinc-100 tracking-tight">
                উত্তোলনের ইতিহাস
              </h1>
              <p className="text-xs sm:text-[13px] text-zinc-500 dark:text-zinc-400">
                আপনার উত্তোলনের সকল হিস্টোরি এখানে দেখুন
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <GlassButton
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="min-h-[40px] min-w-[40px] rounded-[10px] border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-600 dark:text-zinc-300 flex items-center justify-center cursor-pointer transition-colors"
              title="রিফ্রেশ করুন"
              aria-label="রিফ্রেশ করুন"
             material="tinted" tint={0.5}>
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-[#c2410c]' : ''}`} strokeWidth={1.5} />
            </GlassButton>
            <GlassButton
              type="button"
              onClick={onNewWithdraw}
              className="min-h-[40px] px-3.5 py-2 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0"
             material="tinted" tint={0.5}>
              <Plus className="w-4 h-4" strokeWidth={1.5} />
              <span>নতুন উত্তোলন</span>
            </GlassButton>
          </div>
        </div>

        {/* Status Filter Tabs & Optional Search */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {filterTabs.map((tab) => {
              const active = historyFilter === tab.id;
              return (
                <GlassButton
                  key={tab.id}
                  type="button"
                  onClick={() => onFilterChange(tab.id)}
                  className={`px-3 py-1.5 rounded-[10px] text-xs font-semibold whitespace-nowrap shrink-0 border transition-colors cursor-pointer tabular-nums ${
                    active
                      ? 'bg-[#c2410c] text-white border-[#c2410c]'
                      : 'bg-zinc-50 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                  }`}
                 material="tinted" tint={0.5}>
                  {tab.label} ({toBengaliNumber(tab.count)})
                </GlassButton>
              );
            })}
          </div>

          {payoutList.length > 0 && (
            <div className="relative sm:w-52 shrink-0">
              <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" strokeWidth={1.5} />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="নম্বর বা TrxID খুঁজুন..."
                className="w-full pl-8 pr-3 py-1.5 rounded-[10px] border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-xs text-zinc-800 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-[#c2410c]"
              />
            </div>
          )}
        </div>

        {/* 3-Column Ledger Table */}
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden bg-white dark:bg-[#111113]">
          {loading && payoutList.length === 0 ? (
            <div>
              <div className="bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 px-4 py-3 grid grid-cols-12 text-zinc-700 dark:text-zinc-300 text-xs sm:text-[13px] font-semibold">
                <div className="col-span-6">তারিখ ও ওয়ালেট</div>
                <div className="col-span-3 text-center">এমাউন্ট</div>
                <div className="col-span-3 text-center">স্ট্যাটাস</div>
              </div>
              <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="px-4 py-4 grid grid-cols-12 gap-3 items-center">
                    <div className="col-span-6 space-y-2">
                      <div className="h-3.5 w-32 bg-zinc-200 dark:bg-zinc-800 rounded" />
                      <div className="h-3 w-28 bg-zinc-100 dark:bg-zinc-800/70 rounded" />
                    </div>
                    <div className="col-span-3 flex justify-center">
                      <div className="h-4 w-12 bg-zinc-200 dark:bg-zinc-800 rounded" />
                    </div>
                    <div className="col-span-3 flex justify-center">
                      <div className="h-6 w-20 bg-zinc-200 dark:bg-zinc-800 rounded-md" />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : filteredHistory.length === 0 ? (
            <div>
              <div className="bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 text-xs sm:text-[13px] font-semibold grid grid-cols-12">
                <div className="col-span-6 px-3.5 sm:px-4 py-3 border-r border-zinc-200 dark:border-zinc-800">
                  তারিখ ও ওয়ালেট
                </div>
                <div className="col-span-3 px-2 sm:px-4 py-3 text-center border-r border-zinc-200 dark:border-zinc-800">
                  এমাউন্ট
                </div>
                <div className="col-span-3 px-2 sm:px-4 py-3 text-center">
                  স্ট্যাটাস
                </div>
              </div>
              <div className="py-10 px-4 text-center space-y-3">
                <div className="w-12 h-12 rounded-xl bg-zinc-100 dark:bg-zinc-900 text-zinc-400 flex items-center justify-center mx-auto">
                  <Wallet className="w-6 h-6" strokeWidth={1.5} />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-bold text-zinc-800 dark:text-zinc-200">
                    {payoutList.length === 0
                      ? 'এখনো কোনো উত্তোলনের ইতিহাস নেই'
                      : 'এই ফিল্টারে কোনো উত্তোলন পাওয়া যায়নি'}
                  </p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    {payoutList.length === 0
                      ? 'আপনার প্রথম টাকা উত্তোলনের আবেদন করলে এখানে পেন্ডিং ও সাকসেস হিস্টোরি দেখতে পাবেন।'
                      : 'অন্য স্ট্যাটাস নির্বাচন করুন অথবা সার্চ পরিবর্তন করে দেখুন।'}
                  </p>
                </div>
                {payoutList.length === 0 && (
                  <GlassButton
                    type="button"
                    onClick={onNewWithdraw}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white text-xs font-semibold cursor-pointer transition-colors"
                   material="tinted" tint={0.5}>
                    <Plus className="w-4 h-4" strokeWidth={1.5} />
                    <span>প্রথম উত্তোলন করুন</span>
                  </GlassButton>
                )}
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 text-xs sm:text-[13px] font-semibold">
                    <th className="px-3 sm:px-4 py-3 text-left border-r border-zinc-200 dark:border-zinc-800 w-[47%]">
                      তারিখ ও ওয়ালেট
                    </th>
                    <th className="px-2 sm:px-4 py-3 text-center border-r border-zinc-200 dark:border-zinc-800 w-[23%]">
                      এমাউন্ট
                    </th>
                    <th className="px-2 sm:px-4 py-3 text-center w-[30%]">
                      স্ট্যাটাস
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                  {filteredHistory.map((item) => {
                    const typeTag = getPayoutTypeTag(item);
                    const isoDate = formatIsoDate(item.rawCreatedAt);
                    const hasCharge = Boolean(item.charge && item.charge > 0);

                    return (
                      <tr
                        key={item.id}
                        onClick={() => setSelectedItem(item)}
                        className="hover:bg-zinc-50 dark:hover:bg-zinc-900/70 transition-colors cursor-pointer"
                      >
                        {/* Column 1: তারিখ ও ওয়ালেট */}
                        <td className="px-3 sm:px-4 py-3.5 align-middle">
                          <div className="flex items-center flex-wrap gap-1.5">
                            <span className="text-xs sm:text-[13px] font-bold text-zinc-900 dark:text-zinc-100 tabular-nums">
                              {isoDate}
                            </span>
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] sm:text-[11px] font-semibold leading-none whitespace-nowrap ${typeTag.className}`}
                            >
                              {typeTag.label}
                            </span>
                          </div>
                          <div
                            className="mt-1 text-xs sm:text-[13px] font-medium text-zinc-600 dark:text-zinc-300 tabular-nums truncate max-w-[165px] sm:max-w-[260px]"
                            title={`${item.method}>${item.accountNumber || '—'}`}
                          >
                            {item.method}&gt;{item.accountNumber || '—'}
                          </div>
                        </td>

                        {/* Column 2: এমাউন্ট */}
                        <td className="px-2 sm:px-4 py-3.5 text-center align-middle">
                          <div className="text-sm sm:text-base font-bold text-zinc-900 dark:text-zinc-100 tabular-nums">
                            {item.amount.toLocaleString('en-US')}
                          </div>
                          {hasCharge && (
                            <div className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 tabular-nums mt-0.5">
                              (-{item.charge})
                            </div>
                          )}
                        </td>

                        {/* Column 3: স্ট্যাটাস */}
                        <td className="px-2 sm:px-4 py-3.5 text-center align-middle">
                          {item.status === 'completed' ? (
                            <div className="inline-flex flex-col items-center">
                              <span className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/60 text-emerald-700 dark:text-emerald-300 text-[11px] sm:text-xs font-semibold whitespace-nowrap">
                                <Check className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
                                <span>Success</span>
                              </span>
                              {item.trxId && (
                                <span className="mt-1 text-[10px] sm:text-[11px] font-mono font-semibold text-zinc-600 dark:text-zinc-300 truncate max-w-[110px] sm:max-w-[150px] tabular-nums">
                                  {item.trxId}
                                </span>
                              )}
                            </div>
                          ) : item.status === 'processing' ? (
                            <div className="inline-flex flex-col items-center">
                              <span className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1 rounded-md bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800/60 text-blue-700 dark:text-blue-300 text-[11px] sm:text-xs font-semibold whitespace-nowrap">
                                <RefreshCw className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                                <span>Processing</span>
                              </span>
                              <span className="mt-1 text-[10px] font-medium text-blue-700/80 dark:text-blue-300/80">
                                প্রসেসিং চলছে
                              </span>
                            </div>
                          ) : item.status === 'rejected' ? (
                            <div className="inline-flex flex-col items-center">
                              <span className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1 rounded-md bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/60 text-rose-700 dark:text-rose-300 text-[11px] sm:text-xs font-semibold whitespace-nowrap">
                                <X className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
                                <span>Failed</span>
                              </span>
                              <span className="mt-1 text-[10px] font-medium text-rose-700/80 dark:text-rose-300/80">
                                রিফান্ড হয়েছে
                              </span>
                            </div>
                          ) : (
                            <div className="inline-flex flex-col items-center">
                              <span className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1 rounded-md bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/60 text-amber-700 dark:text-amber-300 text-[11px] sm:text-xs font-semibold whitespace-nowrap">
                                <Clock className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                                <span>Pending</span>
                              </span>
                              <span className="mt-1 text-[10px] font-medium text-amber-700/80 dark:text-amber-300/80">
                                অপেক্ষমান
                              </span>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {hasMore && onLoadMore && (
          <div className="flex justify-center pt-1">
            <GlassButton
              type="button"
              onClick={onLoadMore}
              disabled={loadingMore}
              className="px-4 py-2 rounded-[10px] border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 text-xs font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer disabled:opacity-60 inline-flex items-center gap-2"
             material="tinted" tint={0.5}>
              {loadingMore && <RefreshCw className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />}
              <span>{loadingMore ? 'লোড হচ্ছে...' : 'আরও ৫০টি উত্তোলন লোড করুন (Load more)'}</span>
            </GlassButton>
          </div>
        )}

        {/* Bottom Navigation Links */}
        <div className="pt-1 flex items-center justify-between gap-2 text-xs">
          <Link
            to="/dashboard"
            className="font-semibold text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200 inline-flex items-center gap-1"
          >
            <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span>ড্যাশবোর্ডে ফিরুন</span>
          </Link>
          <Link
            to="/dashboard/reports/balance"
            className="font-semibold text-[#c2410c] dark:text-orange-400 hover:underline"
          >
            সম্পূর্ণ ব্যালেন্স স্টেটমেন্ট →
          </Link>
        </div>
      </div>

      {/* Transaction Detail Modal (on row click) */}
      {selectedItem && (
        <div
          className="fixed inset-0 z-50 bg-zinc-950/65 flex items-center justify-center p-4"
          onClick={() => setSelectedItem(null)}
        >
          <div
            className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-2xl max-w-md w-full overflow-hidden shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <FileText className="w-4 h-4 shrink-0 text-[#c2410c]" strokeWidth={1.5} />
                <h3 className="text-sm sm:text-base font-bold text-zinc-900 dark:text-zinc-100 truncate">
                  উত্তোলনের বিস্তারিত তথ্য
                </h3>
              </div>
              <GlassButton
                type="button"
                onClick={() => setSelectedItem(null)}
                className="w-8 h-8 rounded-[8px] border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-500 dark:text-zinc-300 flex items-center justify-center cursor-pointer shrink-0"
                aria-label="বন্ধ করুন"
               size="sm" tint={0.5}>
                <X className="w-4 h-4" strokeWidth={1.5} />
              </GlassButton>
            </div>

            <div className="p-5 space-y-4">
              {/* Method + Status Summary */}
              {(() => {
                const meta = getMethodMeta(selectedItem.method);
                return (
                  <div className="p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <SharedMethodEmblem
                        method={selectedItem.method}
                        iconKey={meta.iconKey}
                        logoUrl={meta.logoUrl}
                        brandColor={meta.brandColor}
                        size="md"
                      />
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-zinc-900 dark:text-zinc-100 truncate">
                          {meta.title}
                        </div>
                        <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                          {selectedItem.accountType || 'Personal'}
                          {selectedItem.bankName ? ` · ${selectedItem.bankName}` : ''}
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-lg font-bold text-zinc-900 dark:text-zinc-100 tabular-nums">
                        ৳ {selectedItem.amount.toLocaleString('en-US')}
                      </div>
                      {(selectedItem.charge ?? 0) > 0 && (
                        <div className="text-[10px] font-semibold text-zinc-500 dark:text-zinc-400 tabular-nums">
                          ফি: ৳{selectedItem.charge} · প্রাপ্য: ৳{Math.max(0, selectedItem.amount - (selectedItem.charge || 0)).toLocaleString('en-US')}
                        </div>
                      )}
                      <div className="text-[11px] font-semibold">
                        {selectedItem.status === 'completed' ? (
                          <span className="text-emerald-700 dark:text-emerald-400">Success (Paid)</span>
                        ) : selectedItem.status === 'processing' ? (
                          <span className="text-blue-700 dark:text-blue-400">Processing</span>
                        ) : selectedItem.status === 'rejected' ? (
                          <span className="text-rose-700 dark:text-rose-400">Failed (রিফান্ড)</span>
                        ) : (
                          <span className="text-amber-700 dark:text-amber-400">Pending</span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Detail Rows */}
              <div className="divide-y divide-zinc-100 dark:divide-zinc-800 text-xs sm:text-sm">
                <div className="py-2.5 flex items-center justify-between gap-2">
                  <span className="text-zinc-500 dark:text-zinc-400 flex items-center gap-1.5">
                    <Smartphone className="w-3.5 h-3.5 text-[#c2410c]" strokeWidth={1.5} />
                    <span>অ্যাকাউন্ট নম্বর:</span>
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono font-bold text-zinc-900 dark:text-zinc-100 tabular-nums">
                      {selectedItem.accountNumber || '—'}
                    </span>
                    {selectedItem.accountNumber && (
                      <GlassButton
                        type="button"
                        onClick={() => handleCopy(selectedItem.accountNumber, 'acc')}
                        className="p-1 rounded hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-400 hover:text-[#c2410c] cursor-pointer"
                        title="কপি করুন"
                       tint={0.5}>
                        {copiedKey === 'acc' ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" strokeWidth={1.5} />
                        ) : (
                          <Copy className="w-3.5 h-3.5" strokeWidth={1.5} />
                        )}
                      </GlassButton>
                    )}
                  </div>
                </div>

                {selectedItem.accountHolder && (
                  <div className="py-2.5 flex items-center justify-between gap-2">
                    <span className="text-zinc-500 dark:text-zinc-400">অ্যাকাউন্ট হোল্ডার:</span>
                    <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                      {selectedItem.accountHolder}
                    </span>
                  </div>
                )}

                <div className="py-2.5 flex items-center justify-between gap-2">
                  <span className="text-zinc-500 dark:text-zinc-400 flex items-center gap-1.5">
                    <Hash className="w-3.5 h-3.5 text-[#c2410c]" strokeWidth={1.5} />
                    <span>রিকোয়েস্ট আইডি:</span>
                  </span>
                  <span className="font-mono font-semibold text-zinc-700 dark:text-zinc-300 tabular-nums">
                    #{selectedItem.requestRef}
                  </span>
                </div>

                {selectedItem.trxId && (
                  <div className="py-2.5 flex items-center justify-between gap-2">
                    <span className="text-zinc-500 dark:text-zinc-400 flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" strokeWidth={1.5} />
                      <span>ট্রানজেকশন আইডি (TrxID):</span>
                    </span>
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                        {selectedItem.trxId}
                      </span>
                      <GlassButton
                        type="button"
                        onClick={() => handleCopy(selectedItem.trxId, 'trx')}
                        className="p-1 rounded hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-400 hover:text-emerald-600 cursor-pointer"
                        title="TrxID কপি করুন"
                       tint={0.5}>
                        {copiedKey === 'trx' ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" strokeWidth={1.5} />
                        ) : (
                          <Copy className="w-3.5 h-3.5" strokeWidth={1.5} />
                        )}
                      </GlassButton>
                    </div>
                  </div>
                )}

                <div className="py-2.5 flex items-center justify-between gap-2">
                  <span className="text-zinc-500 dark:text-zinc-400 flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-[#c2410c]" strokeWidth={1.5} />
                    <span>তারিখ ও সময়:</span>
                  </span>
                  <span className="font-medium text-zinc-700 dark:text-zinc-300 tabular-nums">
                    {selectedItem.date}
                  </span>
                </div>
              </div>

              {(selectedItem.adminNote || selectedItem.status === 'rejected') && (
                <div
                  className={`p-3 rounded-[10px] border text-xs flex items-start gap-2 ${
                    selectedItem.status === 'rejected'
                      ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800/50 text-rose-800 dark:text-rose-200'
                      : 'bg-zinc-50 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300'
                  }`}
                >
                  <Info className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.5} />
                  <div className="space-y-0.5">
                    {selectedItem.status === 'rejected' && (
                      <p className="font-semibold">
                        এই উত্তোলনটি বাতিল হওয়ায় ৳{selectedItem.amount.toLocaleString('en-US')} আপনার ওয়ালেট ব্যালেন্সে রিফান্ড করা হয়েছে।
                      </p>
                    )}
                    {selectedItem.adminNote && <p>নোট: {selectedItem.adminNote}</p>}
                  </div>
                </div>
              )}

              <GlassButton
                type="button"
                onClick={() => setSelectedItem(null)}
                className="w-full py-2.5 rounded-[10px] bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-800 text-zinc-800 dark:text-zinc-200 text-xs font-semibold cursor-pointer transition-colors"
               material="tinted" tint={0.5}>
                বন্ধ করুন
              </GlassButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
