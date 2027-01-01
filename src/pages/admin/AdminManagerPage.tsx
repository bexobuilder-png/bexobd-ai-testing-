import React, { useState, useEffect } from 'react';
import { 
  Calculator, Search, RefreshCw, CheckCircle2, Clock, ArrowUpRight, 
  ArrowDownRight, DollarSign, Users, Package, Truck, CreditCard, Send, 
  AlertCircle, Eye, FileText, Wallet, Building, Phone, Check, RotateCcw
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { managerService, type ManagerOrderData, type ResellerProfitSummary } from '../../lib/managerService';
import { toBengaliNumber } from '../../data/categoryCatalog';
import OrderDetailsModal from '../../components/admin/orders/OrderDetailsModal';
import { GlassButton } from '@/components/liquid-glass';

export default function AdminManagerPage() {
  const [loading, setLoading] = useState(true);
  const [orders, setOrders] = useState<ManagerOrderData[]>([]);
  const [resellers, setResellers] = useState<ResellerProfitSummary[]>([]);
  const [stats, setStats] = useState({
    totalProfitPool: 0,
    pendingTransferProfit: 0,
    settledProfit: 0,
    totalDeliveredOrders: 0,
    pendingOrdersCount: 0,
    totalResellersCount: 0
  });

  const [activeTab, setActiveTab] = useState<'orders' | 'resellers' | 'history'>('orders');
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'settled'>('all');
  const [toastMsg, setToastMsg] = useState('');
  const [selectedOrder, setSelectedOrder] = useState<any>(null);
  const [isOrderModalOpen, setIsOrderModalOpen] = useState(false);

  // Transfer action modal state
  const [transferTargetOrder, setTransferTargetOrder] = useState<ManagerOrderData | null>(null);
  const [transferAmount, setTransferAmount] = useState<number>(0);
  const [transferNote, setTransferNote] = useState('');
  const [transferring, setTransferring] = useState(false);

  // Payout from wallet modal state
  const [payoutTargetReseller, setPayoutTargetReseller] = useState<ResellerProfitSummary | null>(null);
  const [payoutAmount, setPayoutAmount] = useState<number>(0);
  const [payoutMethod, setPayoutMethod] = useState('bKash');
  const [payoutAccount, setPayoutAccount] = useState('');
  const [payoutNote, setPayoutNote] = useState('');
  const [processingPayout, setProcessingPayout] = useState(false);

  // Add money to wallet modal state
  const [addMoneyTargetReseller, setAddMoneyTargetReseller] = useState<ResellerProfitSummary | null>(null);
  const [addMoneyAmount, setAddMoneyAmount] = useState<number>(0);
  const [addMoneyReason, setAddMoneyReason] = useState('অর্ডারের প্রফিট ক্রেডিট');
  const [addMoneyNote, setAddMoneyNote] = useState('');
  const [addingMoney, setAddingMoney] = useState(false);

  // Recent transactions for history tab
  const [historyTransactions, setHistoryTransactions] = useState<any[]>([]);
  const [managerPage, setManagerPage] = useState(1);
  const [hasMoreOrders, setHasMoreOrders] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(''), 4000);
  };

  const loadData = async (targetPage = 1, append = false) => {
    try {
      if (append) setLoadingMore(true);
      else setLoading(true);

      const res = await managerService.fetchManagerData(targetPage, 50);
      setHasMoreOrders(res.hasMore);
      setManagerPage(targetPage);

      if (append) {
        setOrders((prev) => {
          const seen = new Set(prev.map((o) => o.id));
          return [...prev, ...res.orders.filter((o) => !seen.has(o.id))];
        });
        setResellers((prev) => {
          const byId = new Map(prev.map((r) => [r.userId, r]));
          res.resellers.forEach((r) => {
            if (!byId.has(r.userId)) byId.set(r.userId, r);
          });
          return Array.from(byId.values());
        });
      } else {
        setOrders(res.orders);
        setResellers(res.resellers);
        setStats(res.stats);

        const { data: trxData } = await supabase
          .from('wallet_transactions')
          .select('id, user_id, trx_type, amount, title, details, reference_type, reference_id, running_balance, status, created_at')
          .in('reference_type', ['order_delivery', 'withdrawal'])
          .order('created_at', { ascending: false })
          .limit(50);

        setHistoryTransactions(trxData || []);
      }
    } catch (err: any) {
      console.error('Error loading manager data:', err);
      showToast('ডাটা লোড করতে সমস্যা হয়েছে');
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    void loadData(1, false);

    let reloadTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleReload = () => {
      if (reloadTimer) clearTimeout(reloadTimer);
      reloadTimer = setTimeout(() => {
        void loadData(1, false);
      }, 1500);
    };

    window.addEventListener('bexo_order_placed', scheduleReload);
    window.addEventListener('bexo_wallet_updated', scheduleReload);

    const channel = supabase.channel('admin_manager_realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, scheduleReload)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'wallet_transactions' }, scheduleReload)
      .subscribe();

    return () => {
      if (reloadTimer) clearTimeout(reloadTimer);
      window.removeEventListener('bexo_order_placed', scheduleReload);
      window.removeEventListener('bexo_wallet_updated', scheduleReload);
      supabase.removeChannel(channel);
    };
  }, []);

  const filteredOrders = orders.filter((o) => {
    if (statusFilter === 'pending' && o.is_profit_transferred) return false;
    if (statusFilter === 'settled' && !o.is_profit_transferred) return false;

    if (searchTerm.trim()) {
      const q = searchTerm.toLowerCase().trim();
      const numMatch = (o.order_number || '').toLowerCase().includes(q);
      const custMatch = (o.customer_name || '').toLowerCase().includes(q);
      const phoneMatch = (o.customer_phone || '').includes(q);
      const reseller = o.reseller_info;
      const resMatch = reseller && (
        (reseller.personal_name || '').toLowerCase().includes(q) ||
        (reseller.business_name || '').toLowerCase().includes(q) ||
        (reseller.mobile_number || '').includes(q)
      );
      return numMatch || custMatch || phoneMatch || resMatch;
    }
    return true;
  });

  const filteredResellers = resellers.filter((r) => {
    if (searchTerm.trim()) {
      const q = searchTerm.toLowerCase().trim();
      return (
        r.name.toLowerCase().includes(q) ||
        r.businessName.toLowerCase().includes(q) ||
        r.phone.includes(q) ||
        r.email.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const handleConfirmTransfer = async () => {
    if (!transferTargetOrder) return;
    try {
      setTransferring(true);
      const result = await managerService.transferProfitToReseller({
        order: transferTargetOrder,
        profitAmount: transferAmount,
        customNote: transferNote
      });

      if (result.success) {
        showToast(`✓ সফলভাবে ৳${transferAmount} প্রফিট ট্রান্সফার হয়েছে!`);
        setTransferTargetOrder(null);
        await loadData();
      } else {
        showToast(`ত্রুটি: ${result.error || 'ট্রান্সফার ব্যর্থ হয়েছে'}`);
      }
    } catch (err: any) {
      showToast(`ত্রুটি: ${err.message || 'ট্রান্সফার করতে সমস্যা হয়েছে'}`);
    } finally {
      setTransferring(false);
    }
  };

  const handleConfirmPayout = async () => {
    if (!payoutTargetReseller) return;
    try {
      setProcessingPayout(true);
      const result = await managerService.payoutResellerFromWallet({
        userId: payoutTargetReseller.userId,
        amount: payoutAmount,
        payoutMethod,
        accountNumber: payoutAccount,
        note: payoutNote
      });

      if (result.success) {
        showToast(`✓ সফলভাবে ৳${payoutAmount} পরিশোধ করা হয়েছে!`);
        setPayoutTargetReseller(null);
        await loadData();
      } else {
        showToast(`ত্রুটি: ${result.error || 'পেমেন্ট ব্যর্থ হয়েছে'}`);
      }
    } catch (err: any) {
      showToast(`ত্রুটি: ${err.message || 'পেমেন্ট করতে সমস্যা হয়েছে'}`);
    } finally {
      setProcessingPayout(false);
    }
  };

  const handleConfirmAddMoney = async () => {
    if (!addMoneyTargetReseller) return;
    try {
      setAddingMoney(true);
      const result = await managerService.addBalanceToResellerWallet({
        userId: addMoneyTargetReseller.userId,
        amount: addMoneyAmount,
        reason: addMoneyReason,
        note: addMoneyNote
      });

      if (result.success) {
        showToast(`✓ সফলভাবে ৳${addMoneyAmount} টাকা যোগ হয়েছে!`);
        setAddMoneyTargetReseller(null);
        await loadData();
      } else {
        showToast(`ত্রুটি: ${result.error || 'টাকা যোগ করা ব্যর্থ হয়েছে'}`);
      }
    } catch (err: any) {
      showToast(`ত্রুটি: ${err.message || 'টাকা যোগ করতে সমস্যা হয়েছে'}`);
    } finally {
      setAddingMoney(false);
    }
  };

  return (
    <div className="space-y-5 pb-16 text-xs">
      {/* Toast Alert */}
      {toastMsg && (
        <div className="fixed top-16 right-6 z-50 bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 border border-zinc-800 dark:border-zinc-200 px-4 py-3 rounded-[10px] shadow-sm flex items-center gap-2 text-xs font-semibold">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 dark:text-emerald-600 shrink-0" strokeWidth={1.5} />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* PAGE HEADER */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 p-5 rounded-xl">
        <div className="flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-[10px] bg-orange-50 dark:bg-orange-950/40 border border-orange-200 dark:border-orange-900/60 text-[#c2410c] flex items-center justify-center shrink-0">
            <Calculator className="w-5 h-5" strokeWidth={1.5} />
          </div>
          <div>
            <h1 className="text-base sm:text-lg font-bold text-zinc-900 dark:text-zinc-100">ম্যানেজার পয়েন্ট ও প্রফিট সেটেলমেন্ট</h1>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              ডেলিভারি হওয়া অর্ডার, রিসেলার প্রফিট ও পে-আউট হিসেব কন্ট্রোল
            </p>
          </div>
        </div>

        <GlassButton
          onClick={() => void loadData(1, false)}
          disabled={loading}
          className="h-9 px-3.5 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs font-semibold transition-colors flex items-center gap-2 shrink-0 cursor-pointer disabled:opacity-50 whitespace-nowrap"
         material="tinted" tint={0.5}>
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-[#c2410c]' : ''}`} strokeWidth={1.5} />
          <span>রিফ্রেশ</span>
        </GlassButton>
      </div>

      {/* KPI CARDS (5 key metrics on manager overview) */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
        <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4">
          <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400 block">সর্বমোট রিসেলার প্রফিট</span>
          <p className="text-xl font-bold font-mono text-zinc-900 dark:text-zinc-100 mt-1 tabular-nums">৳{toBengaliNumber(stats.totalProfitPool)}</p>
        </div>

        <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4">
          <span className="text-xs font-medium text-amber-700 dark:text-amber-400 block">পেন্ডিং ট্রান্সফার</span>
          <p className="text-xl font-bold font-mono text-amber-600 dark:text-amber-400 mt-1 tabular-nums">৳{toBengaliNumber(stats.pendingTransferProfit)}</p>
        </div>

        <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4">
          <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400 block">পরিশোধিত প্রফিট</span>
          <p className="text-xl font-bold font-mono text-emerald-600 dark:text-emerald-400 mt-1 tabular-nums">৳{toBengaliNumber(stats.settledProfit)}</p>
        </div>

        <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4">
          <span className="text-xs font-medium text-[#104b98] dark:text-blue-400 block">মোট রিসেলার</span>
          <p className="text-xl font-bold font-mono text-[#104b98] dark:text-blue-400 mt-1 tabular-nums">{toBengaliNumber(stats.totalResellersCount)} জন</p>
        </div>

        <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 col-span-2 lg:col-span-1">
          <span className="text-xs font-medium text-[#c2410c] block">ডেলিভার্ড অর্ডার</span>
          <p className="text-xl font-bold font-mono text-[#c2410c] mt-1 tabular-nums">{toBengaliNumber(stats.totalDeliveredOrders)} টি</p>
        </div>
      </div>

      {/* TOOLBAR & TABS */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 p-3 rounded-xl">
        <div className="flex items-center gap-1 p-1 bg-zinc-100 dark:bg-zinc-900 rounded-[10px] border border-zinc-200 dark:border-zinc-800 overflow-x-auto w-full sm:w-auto">
          <GlassButton
            onClick={() => setActiveTab('orders')}
            className={`h-8 px-3 rounded-[8px] font-semibold text-xs whitespace-nowrap cursor-pointer transition-colors ${
              activeTab === 'orders'
                ? 'bg-white dark:bg-[#111113] text-zinc-900 dark:text-zinc-100 border border-zinc-200 dark:border-zinc-800'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
            }`}
           size="sm" material="tinted" tint={0.5}>
            ডেলিভার্ড অর্ডার ({toBengaliNumber(orders.length)})
          </GlassButton>
          <GlassButton
            onClick={() => setActiveTab('resellers')}
            className={`h-8 px-3 rounded-[8px] font-semibold text-xs whitespace-nowrap cursor-pointer transition-colors ${
              activeTab === 'resellers'
                ? 'bg-white dark:bg-[#111113] text-zinc-900 dark:text-zinc-100 border border-zinc-200 dark:border-zinc-800'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
            }`}
           size="sm" material="tinted" tint={0.5}>
            রিসেলার সামারি ({toBengaliNumber(resellers.length)})
          </GlassButton>
          <GlassButton
            onClick={() => setActiveTab('history')}
            className={`h-8 px-3 rounded-[8px] font-semibold text-xs whitespace-nowrap cursor-pointer transition-colors ${
              activeTab === 'history'
                ? 'bg-white dark:bg-[#111113] text-zinc-900 dark:text-zinc-100 border border-zinc-200 dark:border-zinc-800'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
            }`}
           size="sm" material="tinted" tint={0.5}>
            সেটেলমেন্ট হিস্ট্রি
          </GlassButton>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          {activeTab === 'orders' && (
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              className="h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-xs font-semibold text-zinc-700 dark:text-zinc-300 focus:outline-none focus:border-[#c2410c]"
            >
              <option value="all">সকল</option>
              <option value="pending">পেন্ডিং</option>
              <option value="settled">ট্রান্সফারকৃত</option>
            </select>
          )}
          <div className="relative flex-1 sm:w-64">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" strokeWidth={1.5} />
            <input
              type="text"
              placeholder="খুঁজুন..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] pl-9 pr-3 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
            />
          </div>
        </div>
      </div>

      {/* TAB 1: ORDERS TABLE */}
      {activeTab === 'orders' && (
        <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[850px] text-xs">
              <thead>
                <tr className="bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                  <th className="py-3 px-4">অর্ডার #</th>
                  <th className="py-3 px-4">রিসেলার</th>
                  <th className="py-3 px-4">পাইকারি / বিক্রয় দর</th>
                  <th className="py-3 px-4">প্রফিট</th>
                  <th className="py-3 px-4 text-right">অ্যাকশন / স্ট্যাটাস</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {loading ? (
                  Array.from({ length: 4 }).map((_, i) => (
                    <tr key={i}>
                      <td className="py-3 px-4"><div className="h-4 w-24 bg-zinc-100 dark:bg-zinc-900 rounded" /></td>
                      <td className="py-3 px-4"><div className="h-4 w-32 bg-zinc-100 dark:bg-zinc-900 rounded" /></td>
                      <td className="py-3 px-4"><div className="h-4 w-32 bg-zinc-100 dark:bg-zinc-900 rounded" /></td>
                      <td className="py-3 px-4"><div className="h-4 w-16 bg-zinc-100 dark:bg-zinc-900 rounded" /></td>
                      <td className="py-3 px-4 text-right"><div className="h-6 w-20 bg-zinc-100 dark:bg-zinc-900 rounded ml-auto" /></td>
                    </tr>
                  ))
                ) : filteredOrders.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-12 text-center text-zinc-500 dark:text-zinc-400">
                      কোনো ডেলিভার্ড অর্ডার পাওয়া যায়নি
                    </td>
                  </tr>
                ) : (
                  filteredOrders.map(ord => (
                    <tr key={ord.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-900/60 transition-colors">
                      <td className="py-3 px-4">
                        <span className="font-mono font-bold text-zinc-900 dark:text-zinc-100 tabular-nums">#{ord.order_number}</span>
                        <div className="text-[10px] text-zinc-500 dark:text-zinc-400">{ord.customer_name}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-zinc-900 dark:text-zinc-100">{ord.reseller_info?.personal_name || 'রিসেলার'}</div>
                        <div className="text-[10px] text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">{ord.reseller_info?.mobile_number}</div>
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                        <div>পাইকারি: ৳{toBengaliNumber(ord.wholesale_subtotal)}</div>
                        <div className="text-zinc-500 dark:text-zinc-400">বিক্রয়: ৳{toBengaliNumber(ord.product_subtotal)}</div>
                      </td>
                      <td className="py-3 px-4 font-mono font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                        +৳{toBengaliNumber(ord.reseller_profit)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-2">
                          <GlassButton
                            onClick={() => {
                              setSelectedOrder(ord);
                              setIsOrderModalOpen(true);
                            }}
                            className="h-7 px-2.5 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 rounded-[8px] font-semibold text-[11px] flex items-center gap-1 cursor-pointer whitespace-nowrap"
                           size="sm" material="tinted" tint={0.5}>
                            <Eye className="w-3 h-3 text-[#c2410c]" strokeWidth={1.5} />
                            <span>বিস্তারিত</span>
                          </GlassButton>
                          {!ord.is_profit_transferred ? (
                            <GlassButton
                              onClick={() => {
                                setTransferTargetOrder(ord);
                                setTransferAmount(ord.reseller_profit);
                                setTransferNote(`ম্যানেজার পয়েন্ট অর্ডার #${ord.order_number} প্রফিট`);
                              }}
                              className="h-7 px-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-[8px] font-semibold text-[11px] cursor-pointer whitespace-nowrap"
                             size="sm" material="tinted" tint={0.5}>
                              ট্রান্সফার করুন
                            </GlassButton>
                          ) : (
                            <span className="px-2 py-0.5 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/60 rounded-md text-[10px] font-semibold">
                              ট্রান্সফারকৃত
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          {hasMoreOrders && (
            <div className="p-3 border-t border-zinc-200 dark:border-zinc-800 flex justify-center bg-zinc-50 dark:bg-zinc-900">
              <GlassButton
                type="button"
                onClick={() => void loadData(managerPage + 1, true)}
                disabled={loadingMore}
                className="h-8 px-4 rounded-[10px] bg-white dark:bg-zinc-950 hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-xs font-semibold text-zinc-700 dark:text-zinc-300 cursor-pointer disabled:opacity-50"
               size="sm" material="tinted" tint={0.5}>
                {loadingMore ? 'লোড হচ্ছে...' : 'আরও ৫০টি অর্ডার লোড করুন'}
              </GlassButton>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: RESELLERS SUMMARY */}
      {activeTab === 'resellers' && (
        <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[900px] text-xs">
              <thead>
                <tr className="bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                  <th className="py-3 px-4">রিসেলার ও শপ</th>
                  <th className="py-3 px-4">অর্ডার (মোট/ডেলিভার্ড)</th>
                  <th className="py-3 px-4">মোট প্রফিট</th>
                  <th className="py-3 px-4">পেন্ডিং প্রফিট</th>
                  <th className="py-3 px-4">ওয়ালেট ব্যালেন্স</th>
                  <th className="py-3 px-4 text-right">ওয়ালেট অ্যাকশন</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {loading ? (
                  Array.from({ length: 4 }).map((_, i) => (
                    <tr key={i}>
                      <td className="py-3 px-4"><div className="h-4 w-36 bg-zinc-100 dark:bg-zinc-900 rounded" /></td>
                      <td className="py-3 px-4"><div className="h-4 w-20 bg-zinc-100 dark:bg-zinc-900 rounded" /></td>
                      <td className="py-3 px-4"><div className="h-4 w-20 bg-zinc-100 dark:bg-zinc-900 rounded" /></td>
                      <td className="py-3 px-4"><div className="h-4 w-20 bg-zinc-100 dark:bg-zinc-900 rounded" /></td>
                      <td className="py-3 px-4"><div className="h-4 w-20 bg-zinc-100 dark:bg-zinc-900 rounded" /></td>
                      <td className="py-3 px-4 text-right"><div className="h-6 w-32 bg-zinc-100 dark:bg-zinc-900 rounded ml-auto" /></td>
                    </tr>
                  ))
                ) : filteredResellers.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-12 text-center text-zinc-500 dark:text-zinc-400">
                      কোনো রিসেলার পাওয়া যায়নি
                    </td>
                  </tr>
                ) : (
                  filteredResellers.map(r => (
                    <tr key={r.userId} className="hover:bg-zinc-50 dark:hover:bg-zinc-900/60 transition-colors">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-zinc-900 dark:text-zinc-100">{r.name}</div>
                        {r.businessName && <div className="text-[11px] text-[#c2410c] font-medium">{r.businessName}</div>}
                        <div className="text-[10px] text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">{r.phone || r.email}</div>
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums">
                        <span className="font-bold text-zinc-800 dark:text-zinc-200">{toBengaliNumber(r.totalOrders)}</span> /{' '}
                        <span className="text-emerald-600 dark:text-emerald-400 font-bold">{toBengaliNumber(r.deliveredOrders)}</span>
                      </td>
                      <td className="py-3 px-4 font-mono font-bold tabular-nums text-zinc-800 dark:text-zinc-200">
                        ৳{toBengaliNumber(r.totalProfitEarned)}
                      </td>
                      <td className="py-3 px-4 font-mono font-bold tabular-nums text-amber-600 dark:text-amber-400">
                        ৳{toBengaliNumber(r.pendingProfit)}
                      </td>
                      <td className="py-3 px-4 font-mono font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                        ৳{toBengaliNumber(r.currentBalance)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <GlassButton
                            onClick={() => {
                              setAddMoneyTargetReseller(r);
                              setAddMoneyAmount(Math.max(0, r.pendingProfit));
                              setAddMoneyReason('অর্ডারের প্রফিট ক্রেডিট');
                              setAddMoneyNote('');
                            }}
                            className="h-7 px-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-[8px] font-semibold text-[11px] flex items-center gap-1 cursor-pointer whitespace-nowrap"
                           size="sm" material="tinted" tint={0.5}>
                            <ArrowUpRight className="w-3 h-3" strokeWidth={1.5} />
                            <span>টাকা যোগ</span>
                          </GlassButton>
                          <GlassButton
                            onClick={() => {
                              setPayoutTargetReseller(r);
                              setPayoutAmount(Math.max(0, r.currentBalance));
                              setPayoutMethod('bKash');
                              setPayoutAccount(r.phone || '');
                              setPayoutNote('');
                            }}
                            className="h-7 px-2.5 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[8px] font-semibold text-[11px] flex items-center gap-1 cursor-pointer whitespace-nowrap"
                           size="sm" material="tinted" tint={0.5}>
                            <Send className="w-3 h-3" strokeWidth={1.5} />
                            <span>পে-আউট</span>
                          </GlassButton>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: SETTLEMENT HISTORY */}
      {activeTab === 'history' && (
        <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[800px] text-xs">
              <thead>
                <tr className="bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider">
                  <th className="py-3 px-4">তারিখ</th>
                  <th className="py-3 px-4">বিবরণ ও রেফারেন্স</th>
                  <th className="py-3 px-4">ধরণ</th>
                  <th className="py-3 px-4 text-right">পরিমাণ</th>
                  <th className="py-3 px-4 text-right">পরবর্তী ব্যালেন্স</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {historyTransactions.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-12 text-center text-zinc-500 dark:text-zinc-400">
                      কোনো সেটেলমেন্ট হিস্ট্রি পাওয়া যায়নি
                    </td>
                  </tr>
                ) : (
                  historyTransactions
                    .filter(trx => {
                      if (!searchTerm.trim()) return true;
                      const q = searchTerm.toLowerCase();
                      return (
                        (trx.title || '').toLowerCase().includes(q) ||
                        (trx.details || '').toLowerCase().includes(q) ||
                        (trx.reference_id || '').toLowerCase().includes(q)
                      );
                    })
                    .map(trx => {
                      const isCredit = trx.trx_type === 'credit';
                      return (
                        <tr key={trx.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-900/60 transition-colors">
                          <td className="py-3 px-4 font-mono tabular-nums text-[11px] text-zinc-500 dark:text-zinc-400 whitespace-nowrap">
                            {new Date(trx.created_at).toLocaleString('bn-BD', { dateStyle: 'medium', timeStyle: 'short' })}
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-semibold text-zinc-900 dark:text-zinc-100">{trx.title}</div>
                            {trx.details && <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">{trx.details}</div>}
                            {trx.reference_id && <span className="text-[10px] font-mono tabular-nums text-[#c2410c] dark:text-orange-400">Ref: {trx.reference_id}</span>}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold border ${
                              isCredit
                                ? 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-900/60'
                                : 'bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-400 border-rose-200 dark:border-rose-900/60'
                            }`}>
                              {isCredit ? 'ক্রেডিট (+)' : 'পে-আউট (-)'}
                            </span>
                          </td>
                          <td className={`py-3 px-4 text-right font-mono tabular-nums font-bold whitespace-nowrap ${isCredit ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                            {isCredit ? '+' : '-'}৳{toBengaliNumber(Math.abs(Number(trx.amount) || 0))}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-zinc-900 dark:text-zinc-100 whitespace-nowrap">
                            ৳{toBengaliNumber(Number(trx.running_balance) || 0)}
                          </td>
                        </tr>
                      );
                    })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Transfer Action Modal */}
      {transferTargetOrder && (
        <div className="fixed inset-0 bg-zinc-950/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl max-w-md w-full overflow-hidden shadow-sm">
            <div className="px-5 py-4 bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800">
              <h3 className="font-bold text-sm text-zinc-900 dark:text-zinc-100">প্রফিট ট্রান্সফার</h3>
            </div>
            <div className="p-5 space-y-4">
              <div className="bg-zinc-50 dark:bg-zinc-900 p-3 rounded-[10px] border border-zinc-200 dark:border-zinc-800 text-xs space-y-1 text-zinc-700 dark:text-zinc-300">
                <p>অর্ডার #: <strong className="font-mono tabular-nums text-zinc-900 dark:text-zinc-100">#{transferTargetOrder.order_number}</strong></p>
                <p>রিসেলার: <strong className="text-zinc-900 dark:text-zinc-100">{transferTargetOrder.reseller_info?.personal_name || 'রিসেলার'}</strong></p>
              </div>
              <div className="space-y-3 text-xs">
                <div>
                  <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">প্রফিট পরিমাণ (৳)</label>
                  <input
                    type="number"
                    min={1}
                    value={transferAmount}
                    onChange={(e) => setTransferAmount(Number(e.target.value))}
                    className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 font-mono tabular-nums font-bold text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">নোট (ঐচ্ছিক)</label>
                  <input
                    type="text"
                    value={transferNote}
                    onChange={(e) => setTransferNote(e.target.value)}
                    className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                  />
                </div>
              </div>
              <div className="flex gap-2.5 pt-1">
                <GlassButton
                  onClick={() => setTransferTargetOrder(null)}
                  className="flex-1 h-9 bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 rounded-[10px] text-xs font-semibold cursor-pointer transition-colors"
                 material="tinted" tint={0.5}>
                  বাতিল
                </GlassButton>
                <GlassButton
                  onClick={handleConfirmTransfer}
                  disabled={transferring}
                  className="flex-1 h-9 bg-emerald-600 hover:bg-emerald-700 text-white rounded-[10px] text-xs font-semibold disabled:opacity-50 cursor-pointer transition-colors"
                 material="tinted" tint={0.5}>
                  {transferring ? 'প্রসেস হচ্ছে...' : 'কনফার্ম করুন'}
                </GlassButton>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Add Money Modal */}
      {addMoneyTargetReseller && (
        <div className="fixed inset-0 bg-zinc-950/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl max-w-md w-full overflow-hidden shadow-sm">
            <div className="px-5 py-4 bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800">
              <h3 className="font-bold text-sm text-zinc-900 dark:text-zinc-100">রিসেলার ওয়ালেটে টাকা যোগ করুন</h3>
            </div>
            <div className="p-5 space-y-4">
              <div className="bg-zinc-50 dark:bg-zinc-900 p-3 rounded-[10px] border border-zinc-200 dark:border-zinc-800 text-xs space-y-1 text-zinc-700 dark:text-zinc-300">
                <p>রিসেলার: <strong className="text-zinc-900 dark:text-zinc-100">{addMoneyTargetReseller.name}</strong></p>
                <p>বর্তমান ব্যালেন্স: <strong className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400">৳{toBengaliNumber(addMoneyTargetReseller.currentBalance)}</strong></p>
              </div>
              <div className="space-y-3 text-xs">
                <div>
                  <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">টাকার পরিমাণ (৳)</label>
                  <input
                    type="number"
                    min={1}
                    value={addMoneyAmount}
                    onChange={(e) => setAddMoneyAmount(Number(e.target.value))}
                    className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 font-mono tabular-nums font-bold text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">কারণ</label>
                  <input
                    type="text"
                    value={addMoneyReason}
                    onChange={(e) => setAddMoneyReason(e.target.value)}
                    className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">বিস্তারিত নোট (ঐচ্ছিক)</label>
                  <textarea
                    rows={2}
                    value={addMoneyNote}
                    onChange={(e) => setAddMoneyNote(e.target.value)}
                    className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] p-2.5 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                  />
                </div>
              </div>
              <div className="flex gap-2.5 pt-1">
                <GlassButton
                  onClick={() => setAddMoneyTargetReseller(null)}
                  className="flex-1 h-9 bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 rounded-[10px] text-xs font-semibold cursor-pointer transition-colors"
                 material="tinted" tint={0.5}>
                  বাতিল
                </GlassButton>
                <GlassButton
                  onClick={handleConfirmAddMoney}
                  disabled={addingMoney}
                  className="flex-1 h-9 bg-emerald-600 hover:bg-emerald-700 text-white rounded-[10px] text-xs font-semibold disabled:opacity-50 cursor-pointer transition-colors"
                 material="tinted" tint={0.5}>
                  {addingMoney ? 'প্রসেস হচ্ছে...' : 'ওয়ালেটে যোগ করুন'}
                </GlassButton>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Direct Payout Modal */}
      {payoutTargetReseller && (
        <div className="fixed inset-0 bg-zinc-950/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl max-w-md w-full overflow-hidden shadow-sm">
            <div className="px-5 py-4 bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800">
              <h3 className="font-bold text-sm text-zinc-900 dark:text-zinc-100">ওয়ালেট থেকে পে-আউট পরিশোধ</h3>
            </div>
            <div className="p-5 space-y-4">
              <div className="bg-zinc-50 dark:bg-zinc-900 p-3 rounded-[10px] border border-zinc-200 dark:border-zinc-800 text-xs space-y-1 text-zinc-700 dark:text-zinc-300">
                <p>রিসেলার: <strong className="text-zinc-900 dark:text-zinc-100">{payoutTargetReseller.name}</strong></p>
                <p>বর্তমান ব্যালেন্স: <strong className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400">৳{toBengaliNumber(payoutTargetReseller.currentBalance)}</strong></p>
              </div>
              <div className="space-y-3 text-xs">
                <div>
                  <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">পে-আউট পরিমাণ (৳)</label>
                  <input
                    type="number"
                    min={1}
                    max={payoutTargetReseller.currentBalance}
                    value={payoutAmount}
                    onChange={(e) => setPayoutAmount(Number(e.target.value))}
                    className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 font-mono tabular-nums font-bold text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">পেমেন্ট মেথড</label>
                  <select
                    value={payoutMethod}
                    onChange={(e) => setPayoutMethod(e.target.value)}
                    className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 font-semibold text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                  >
                    <option value="bKash">bKash</option>
                    <option value="Nagad">Nagad</option>
                    <option value="Rocket">Rocket</option>
                    <option value="Bank">Bank Transfer</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">একাউন্ট নম্বর</label>
                  <input
                    type="text"
                    value={payoutAccount}
                    onChange={(e) => setPayoutAccount(e.target.value)}
                    className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 font-mono tabular-nums text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">নোট (ঐচ্ছিক)</label>
                  <input
                    type="text"
                    value={payoutNote}
                    onChange={(e) => setPayoutNote(e.target.value)}
                    className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                  />
                </div>
              </div>
              <div className="flex gap-2.5 pt-1">
                <GlassButton
                  onClick={() => setPayoutTargetReseller(null)}
                  className="flex-1 h-9 bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 rounded-[10px] text-xs font-semibold cursor-pointer transition-colors"
                 material="tinted" tint={0.5}>
                  বাতিল
                </GlassButton>
                <GlassButton
                  onClick={handleConfirmPayout}
                  disabled={processingPayout}
                  className="flex-1 h-9 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] text-xs font-semibold disabled:opacity-50 cursor-pointer transition-colors"
                 material="tinted" tint={0.5}>
                  {processingPayout ? 'প্রসেস হচ্ছে...' : 'পেমেন্ট কনফার্ম করুন'}
                </GlassButton>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Order Details Modal */}
      {isOrderModalOpen && selectedOrder && (
        <OrderDetailsModal
          order={selectedOrder}
          reseller={selectedOrder.reseller_info}
          onClose={() => {
            setIsOrderModalOpen(false);
            setSelectedOrder(null);
          }}
          onStatusUpdated={() => loadData()}
        />
      )}
    </div>
  );
}
