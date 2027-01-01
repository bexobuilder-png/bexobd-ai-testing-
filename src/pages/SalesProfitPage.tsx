import { useState, useEffect, useMemo } from 'react';
import {
  BarChart3,
  RefreshCw,
  ShoppingBag,
  Info,
  Search,
  RotateCcw,
  ClipboardList,
  TrendingUp,
  Zap,
  CheckCircle2,
  Package
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import DashboardLayout from '../components/dashboard/DashboardLayout';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { toBengaliNumber } from '../data/categoryCatalog';
import { computeOrderProfitMetrics, isSyntheticDemoOrder, normalizeOrderStatus } from '../lib/realtimeCache';
import TypewriterLoader from '../components/ui/TypewriterLoader';
import { GlassButton } from '@/components/liquid-glass';

function parseLocalDateBound(dateStr: string, endOfDay = false): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return new Date(dateStr);
  return endOfDay
    ? new Date(y, m - 1, d, 23, 59, 59, 999)
    : new Date(y, m - 1, d, 0, 0, 0, 0);
}

interface SalesRecord {
  id: string;
  date: string;
  rawDate?: string;
  pieces: number;
  wholesale: number;
  selling: number;
  profit: number;
  status?: string;
  orderNumber?: string;
  customerName?: string;
}

export default function SalesProfitPage() {
  const { profile, user } = useAuth();
  const navigate = useNavigate();
  const activeUserId = user?.id || profile?.id || '';
  const [salesRecords, setSalesRecords] = useState<SalesRecord[]>([]);
  const [loading, setLoading] = useState(true);

  // Date Filtering State
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');
  const [activePeriod, setActivePeriod] = useState<'all' | 'today' | '7days' | 'month'>('all');
  const [appliedFilters, setAppliedFilters] = useState<{ fromDate: string; toDate: string }>({
    fromDate: '',
    toDate: ''
  });

  const fetchOrdersFromDatabase = async () => {
    if (!activeUserId) {
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      let orderCols = [
        'id',
        'order_number',
        'user_id',
        'total_items',
        'product_subtotal',
        'total_amount',
        'delivery_charge',
        'advance_delivery_charge',
        'payment_status',
        'reseller_profit',
        'profit',
        'wholesale_subtotal',
        'order_status',
        'delivery_status',
        'customer_name',
        'created_at',
        'updated_at',
      ];
      let dbOrders: any[] | null = null;
      let fetchErr: any = null;

      for (let attempt = 0; attempt < 5; attempt++) {
        const selectStr = `${orderCols.join(', ')}, order_items(id, quantity, wholesale_price, selling_price, unit_price, subtotal, profit)`;
        let query = supabase
          .from('orders')
          .select(selectStr)
          .or('order_status.ilike.%deliver%,order_status.ilike.%complete%,delivery_status.ilike.%deliver%,delivery_status.ilike.%complete%')
          .order('created_at', { ascending: false })
          .limit(1000);

        if (profile?.role !== 'admin' && profile?.role !== 'administrator') {
          query = query.eq('user_id', activeUserId);
        }

        const res = await query;
        dbOrders = res.data as any[] | null;
        fetchErr = res.error;
        if (!fetchErr) break;

        const msg = String(fetchErr.message || '');
        const isMissingCol =
          fetchErr.code === '42703' ||
          fetchErr.code === 'PGRST204' ||
          /column .* does not exist/i.test(msg);
        if (!isMissingCol) break;

        const match =
          msg.match(/column\s+(?:[a-zA-Z0-9_]+\.)?"?([a-zA-Z0-9_]+)"?\s+does not exist/i) ||
          msg.match(/'([a-zA-Z0-9_]+)'\s+column/i);
        const missingCol = match?.[1];
        if (!missingCol || !orderCols.includes(missingCol)) break;
        orderCols = orderCols.filter((c) => c !== missingCol);
      }

      if (fetchErr) throw fetchErr;

      const rawOrders = dbOrders || [];
      processOrders(rawOrders);
    } catch (err) {
      console.error('Error fetching database sales profit records:', err);
    } finally {
      setLoading(false);
    }
  };

  const processOrders = (ordersList: any[]) => {
    const deliveredOrders = ordersList.filter((ord: any) => {
      if (isSyntheticDemoOrder(ord)) return false;
      return normalizeOrderStatus(ord.order_status || ord.status, ord.delivery_status) === 'delivered';
    });

    const formatted: SalesRecord[] = deliveredOrders.map((ord) => {
      const d = ord.created_at
        ? new Date(ord.created_at)
        : ord.updated_at
        ? new Date(ord.updated_at)
        : new Date();
      const rawIso = d.toISOString();
      const year = d.getFullYear();
      const month = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      const dateStr = toBengaliNumber(`${year}-${month}-${day}`);

      const { pieces, wholesale, selling, earnedProfit } = computeOrderProfitMetrics({
        ...ord,
        status: 'delivered',
      });

      return {
        id: ord.id || ord.order_number || Math.random().toString(),
        orderNumber: ord.order_number,
        customerName: ord.customer_name || 'Customer',
        date: dateStr,
        rawDate: rawIso,
        pieces,
        wholesale,
        selling,
        profit: earnedProfit,
        status: ord.order_status || ord.delivery_status || 'Delivered'
      };
    });

    setSalesRecords(formatted);
  };

  useEffect(() => {
    fetchOrdersFromDatabase();

    const handleOrderPlaced = () => {
      fetchOrdersFromDatabase();
    };

    window.addEventListener('bexo_order_placed', handleOrderPlaced);
    window.addEventListener('bexo_orders_updated', handleOrderPlaced);
    window.addEventListener('bexo_wallet_updated', handleOrderPlaced);

    let channel: any = null;
    if (activeUserId) {
      channel = supabase
        .channel(`sales_profit_sync_${activeUserId}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'orders', filter: `user_id=eq.${activeUserId}` },
          () => {
            fetchOrdersFromDatabase();
          }
        )
        .subscribe();
    }

    return () => {
      window.removeEventListener('bexo_order_placed', handleOrderPlaced);
      window.removeEventListener('bexo_orders_updated', handleOrderPlaced);
      window.removeEventListener('bexo_wallet_updated', handleOrderPlaced);
      if (channel) {
        supabase.removeChannel(channel);
      }
    };
  }, [activeUserId]);

  const handleApplyFilter = () => {
    setAppliedFilters({ fromDate, toDate });
  };

  const handleResetFilter = () => {
    setFromDate('');
    setToDate('');
    setActivePeriod('all');
    setAppliedFilters({ fromDate: '', toDate: '' });
  };

  const handleQuickFilter = (period: 'today' | '7days' | 'month' | 'all') => {
    setActivePeriod(period);
    const now = new Date();
    const toStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

    if (period === 'all') {
      setFromDate('');
      setToDate('');
      setAppliedFilters({ fromDate: '', toDate: '' });
      return;
    }

    let from = new Date();
    if (period === 'today') {
      // today
    } else if (period === '7days') {
      from.setDate(now.getDate() - 7);
    } else if (period === 'month') {
      from = new Date(now.getFullYear(), now.getMonth(), 1);
    }

    const fromStr = `${from.getFullYear()}-${String(from.getMonth() + 1).padStart(2, '0')}-${String(from.getDate()).padStart(2, '0')}`;
    setFromDate(fromStr);
    setToDate(toStr);
    setAppliedFilters({ fromDate: fromStr, toDate: toStr });
  };

  const filteredSalesRecords = useMemo(() => {
    return salesRecords.filter(row => {
      if (appliedFilters.fromDate && row.rawDate) {
        const rowD = new Date(row.rawDate);
        const fromD = parseLocalDateBound(appliedFilters.fromDate, false);
        if (rowD < fromD) return false;
      }
      if (appliedFilters.toDate && row.rawDate) {
        const rowD = new Date(row.rawDate);
        const toD = parseLocalDateBound(appliedFilters.toDate, true);
        if (rowD > toD) return false;
      }
      return true;
    });
  }, [salesRecords, appliedFilters]);

  const totalSelling = filteredSalesRecords.reduce((sum, r) => sum + r.selling, 0);
  const totalProfit = filteredSalesRecords.reduce((sum, r) => sum + r.profit, 0);
  const totalPieces = filteredSalesRecords.reduce((sum, r) => sum + r.pieces, 0);

  return (
    <DashboardLayout>
      <div className="w-full max-w-6xl mx-auto py-1 sm:py-2 space-y-3.5 sm:space-y-4 font-sans text-zinc-800 dark:text-zinc-200">
        
        {/* 1. Unified 4-Tab Header matching Order List */}
        <div className="rounded-xl p-1.5 sm:p-2 bg-zinc-100/80 dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800">
          <div className="grid grid-cols-4 gap-1.5 sm:gap-2">
            <GlassButton
              type="button"
              onClick={() => navigate('/dashboard/orders?tab=list')}
              className="flex flex-col items-center justify-center gap-1 sm:gap-1.5 py-2.5 px-1 sm:px-3 rounded-[10px] transition-colors cursor-pointer bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-800"
             material="tinted" tint={0.5}>
              <ClipboardList className="w-5 h-5 shrink-0 text-[#104b98] dark:text-sky-400" strokeWidth={1.5} />
              <span className="text-[10px] min-[380px]:text-[11px] sm:text-xs md:text-[13px] font-bold leading-tight whitespace-nowrap truncate max-w-full">
                অর্ডার লিস্ট
              </span>
            </GlassButton>

            <GlassButton
              type="button"
              onClick={() => navigate('/dashboard/orders?tab=report')}
              className="flex flex-col items-center justify-center gap-1 sm:gap-1.5 py-2.5 px-1 sm:px-3 rounded-[10px] transition-colors cursor-pointer bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-800"
             material="tinted" tint={0.5}>
              <BarChart3 className="w-5 h-5 shrink-0 text-[#104b98] dark:text-sky-400" strokeWidth={1.5} />
              <span className="text-[10px] min-[380px]:text-[11px] sm:text-xs md:text-[13px] font-bold leading-tight whitespace-nowrap truncate max-w-full">
                অর্ডার রিপোর্ট
              </span>
            </GlassButton>

            <GlassButton
              type="button"
              onClick={() => navigate('/dashboard/orders?tab=sales')}
              className="flex flex-col items-center justify-center gap-1 sm:gap-1.5 py-2.5 px-1 sm:px-3 rounded-[10px] transition-colors cursor-pointer bg-[#c2410c] text-white border border-[#c2410c]"
             material="tinted" tint={0.5}>
              <TrendingUp className="w-5 h-5 shrink-0 text-white" strokeWidth={1.5} />
              <span className="text-[10px] min-[380px]:text-[11px] sm:text-xs md:text-[13px] font-bold leading-tight whitespace-nowrap truncate max-w-full">
                সেলস ড্যাশবোর্ড
              </span>
            </GlassButton>

            <GlassButton
              type="button"
              onClick={() => navigate('/dashboard/orders?tab=active&status=active')}
              className="flex flex-col items-center justify-center gap-1 sm:gap-1.5 py-2.5 px-1 sm:px-3 rounded-[10px] transition-colors cursor-pointer bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-800"
             material="tinted" tint={0.5}>
              <Zap className="w-5 h-5 shrink-0 text-[#104b98] dark:text-sky-400" strokeWidth={1.5} />
              <span className="text-[10px] min-[380px]:text-[11px] sm:text-xs md:text-[13px] font-bold leading-tight whitespace-nowrap truncate max-w-full">
                অ্যাক্টিভ অর্ডারস
              </span>
            </GlassButton>
          </div>
        </div>

        {/* 2. Date Filter Card */}
        <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-3.5 sm:p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-zinc-100 dark:border-zinc-800">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-[8px] bg-[#104b98] text-white flex items-center justify-center shrink-0">
                <TrendingUp className="w-4 h-4" strokeWidth={1.5} />
              </div>
              <h1 className="text-sm sm:text-base font-bold text-zinc-900 dark:text-white">
                সেলস &amp; প্রফিট স্টেটমেন্ট
              </h1>
            </div>

            <GlassButton
              type="button"
              onClick={fetchOrdersFromDatabase}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] text-xs font-semibold bg-zinc-50 dark:bg-zinc-900 text-[#104b98] dark:text-sky-400 border border-zinc-200 dark:border-zinc-800 hover:bg-[#104b98] hover:text-white transition-colors cursor-pointer"
              title="সর্বশেষ তথ্য রিফ্রেশ করুন"
             material="tinted" tint={0.5}>
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} strokeWidth={1.5} />
              <span>রিফ্রেশ</span>
            </GlassButton>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-zinc-500 font-semibold mr-1">সময়সীমা:</span>
            {([
              { key: 'all', label: 'সকল সময়' },
              { key: 'today', label: 'আজ' },
              { key: '7days', label: 'গত ৭ দিন' },
              { key: 'month', label: 'এই মাস' },
            ] as const).map(item => (
              <GlassButton
                key={item.key}
                type="button"
                onClick={() => handleQuickFilter(item.key)}
                className={`px-3 py-1 text-xs font-semibold rounded-[8px] border transition-colors cursor-pointer ${
                  activePeriod === item.key
                    ? 'bg-[#c2410c] text-white border-[#c2410c]'
                    : 'bg-zinc-50 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                }`}
               material="tinted" tint={0.5}>
                {item.label}
              </GlassButton>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <div className="flex items-center gap-1.5 text-xs flex-1 min-w-[140px]">
              <span className="text-zinc-600 dark:text-zinc-400 font-medium">হতে:</span>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="flex-1 h-9 px-2.5 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs text-zinc-900 dark:text-zinc-100 focus:outline-hidden focus:border-[#c2410c]"
              />
            </div>
            <div className="flex items-center gap-1.5 text-xs flex-1 min-w-[140px]">
              <span className="text-zinc-600 dark:text-zinc-400 font-medium">পর্যন্ত:</span>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="flex-1 h-9 px-2.5 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs text-zinc-900 dark:text-zinc-100 focus:outline-hidden focus:border-[#c2410c]"
              />
            </div>

            <GlassButton
              type="button"
              onClick={handleApplyFilter}
              className="h-9 px-4 bg-[#c2410c] hover:bg-[#9a3412] text-white text-xs font-bold rounded-[10px] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
             material="tinted" tint={0.5}>
              <Search className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span>ফিল্টার</span>
            </GlassButton>

            <GlassButton
              type="button"
              onClick={handleResetFilter}
              className="h-9 px-3 bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 text-xs font-semibold rounded-[10px] inline-flex items-center gap-1 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors cursor-pointer"
             material="tinted" tint={0.5}>
              <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span>রিসেট</span>
            </GlassButton>
          </div>
        </div>

        {/* 3. KPI Overview Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
          <div className="p-3.5 rounded-xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 text-center">
            <span className="text-emerald-700 dark:text-emerald-400 block font-semibold">মোট সফল সেলস</span>
            <strong className="mt-1.5 inline-block px-2.5 py-0.5 rounded-md bg-emerald-700 text-white text-sm sm:text-base font-bold tabular-nums">
              ৳{toBengaliNumber(totalSelling.toLocaleString('en-US'))}
            </strong>
          </div>

          <div className="p-3.5 rounded-xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 text-center">
            <span className="text-rose-700 dark:text-rose-400 block font-semibold">মোট অর্জিত প্রফিট</span>
            <strong className="mt-1.5 inline-block px-2.5 py-0.5 rounded-md bg-rose-700 text-white text-sm sm:text-base font-bold tabular-nums">
              ৳{toBengaliNumber(totalProfit.toLocaleString('en-US'))}
            </strong>
          </div>

          <div className="p-3.5 rounded-xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 text-center">
            <span className="text-[#104b98] dark:text-sky-400 block font-semibold">ডেলিভারিকৃত পিস</span>
            <strong className="mt-1.5 inline-block px-2.5 py-0.5 rounded-md bg-[#104b98] text-white text-sm sm:text-base font-bold tabular-nums">
              {toBengaliNumber(totalPieces)} টি
            </strong>
          </div>

          <div className="p-3.5 rounded-xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 text-center">
            <span className="text-[#c2410c] dark:text-orange-400 block font-semibold">সফল ডেলিভারি অর্ডার</span>
            <strong className="mt-1.5 inline-block px-2.5 py-0.5 rounded-md bg-[#c2410c] text-white text-sm sm:text-base font-bold tabular-nums">
              {toBengaliNumber(filteredSalesRecords.length)} টি
            </strong>
          </div>
        </div>

        {/* 4. Sales & Profit Table */}
        <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden p-2 sm:p-3.5">
          <div className="overflow-x-auto rounded-[10px] border border-zinc-200 dark:border-zinc-800">
            <table className="w-full border-collapse text-left text-xs sm:text-sm">
              <thead>
                <tr className="bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 font-bold border-b border-zinc-200 dark:border-zinc-800">
                  <th className="p-3 whitespace-nowrap border-r border-zinc-200 dark:border-zinc-800">
                    অর্ডার তারিখ
                  </th>
                  <th className="p-3 whitespace-nowrap border-r border-zinc-200 dark:border-zinc-800 text-center">
                    পিচ
                  </th>
                  <th className="p-3 whitespace-nowrap border-r border-zinc-200 dark:border-zinc-800 text-right">
                    ক্রয়মূল্য
                  </th>
                  <th className="p-3 whitespace-nowrap border-r border-zinc-200 dark:border-zinc-800 text-right">
                    বিক্রয়মূল্য
                  </th>
                  <th className="p-3 whitespace-nowrap text-right">
                    প্রফিট
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {loading ? (
                  <tr>
                    <td colSpan={5} className="p-6">
                      <TypewriterLoader
                        variant="bobcat"
                        label="সেলস ও প্রফিট রিপোর্ট তৈরি হচ্ছে..."
                      />
                    </td>
                  </tr>
                ) : filteredSalesRecords.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-10 text-center">
                      <div className="max-w-md mx-auto space-y-3">
                        <div className="w-12 h-12 mx-auto rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-[#104b98] dark:text-sky-400 flex items-center justify-center">
                          <ShoppingBag className="w-6 h-6" strokeWidth={1.5} />
                        </div>
                        <p className="font-bold text-zinc-900 dark:text-zinc-100 text-sm sm:text-base">
                          এখনো কোনো সফলভাবে ডেলিভারিকৃত অর্ডার নেই
                        </p>
                        <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 leading-relaxed">
                          কাস্টমারের কাছে প্রোডাক্ট সফলভাবে ডেলিভারি সম্পন্ন হলে এবং অ্যাডমিন প্যানেল থেকে আপনার ব্যালেন্সে প্রফিট ক্রেডিট করা হলেই কেবল সেই অর্ডারের সেলস ও অর্জিত প্রফিট এখানে যুক্ত হবে।
                        </p>
                        <div className="pt-2 flex items-center justify-center gap-3">
                          <Link
                            to="/dashboard/orders"
                            className="inline-flex items-center gap-1.5 px-4 py-2 bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200 font-semibold text-xs rounded-[10px] hover:bg-zinc-200 dark:hover:bg-zinc-800 transition-colors"
                          >
                            অর্ডার লিস্ট দেখুন
                          </Link>
                          <Link
                            to="/dashboard/products"
                            className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#c2410c] hover:bg-[#9a3412] text-white font-bold text-xs rounded-[10px] transition-colors"
                          >
                            প্রোডাক্ট ক্যাটালগ
                          </Link>
                        </div>
                      </div>
                    </td>
                  </tr>
                ) : (
                  filteredSalesRecords.map((row) => (
                    <tr key={row.id} className="odd:bg-zinc-50/50 even:bg-white dark:odd:bg-zinc-900/40 dark:even:bg-[#111113] hover:bg-zinc-100/60 dark:hover:bg-zinc-800/50 transition-colors tabular-nums">
                      <td className="p-3 font-semibold text-zinc-900 dark:text-zinc-200 whitespace-nowrap border-r border-zinc-100 dark:border-zinc-800">
                        {row.date}
                      </td>
                      <td className="p-3 text-center font-bold text-zinc-700 dark:text-zinc-300 whitespace-nowrap border-r border-zinc-100 dark:border-zinc-800">
                        {toBengaliNumber(row.pieces)}
                      </td>
                      <td className="p-3 text-right font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap border-r border-zinc-100 dark:border-zinc-800">
                        {toBengaliNumber(row.wholesale)}৳
                      </td>
                      <td className="p-3 text-right font-bold text-zinc-900 dark:text-zinc-100 whitespace-nowrap border-r border-zinc-100 dark:border-zinc-800">
                        {toBengaliNumber(row.selling)}৳
                      </td>
                      <td className="p-3 text-right font-bold text-rose-700 dark:text-rose-400 whitespace-nowrap">
                        {toBengaliNumber(row.profit)}৳
                      </td>
                    </tr>
                  ))
                )}

                {filteredSalesRecords.length > 0 && (
                  <tr className="bg-zinc-50 dark:bg-zinc-900 font-bold border-t border-zinc-200 dark:border-zinc-800 tabular-nums">
                    <td className="p-3 text-[#104b98] dark:text-sky-400 whitespace-nowrap border-r border-zinc-200 dark:border-zinc-800">
                      টোটাল সেলস &amp; প্রফিট
                    </td>
                    <td className="p-3 text-center text-zinc-900 dark:text-white border-r border-zinc-200 dark:border-zinc-800">
                      {toBengaliNumber(totalPieces)}
                    </td>
                    <td className="p-3 border-r border-zinc-200 dark:border-zinc-800"></td>
                    <td className="p-3 text-right text-emerald-700 dark:text-emerald-400 whitespace-nowrap border-r border-zinc-200 dark:border-zinc-800">
                      {toBengaliNumber(totalSelling.toLocaleString('en-US'))}৳
                    </td>
                    <td className="p-3 text-right text-rose-700 dark:text-rose-400 whitespace-nowrap">
                      {toBengaliNumber(totalProfit.toLocaleString('en-US'))}৳
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Mobile Cards */}
        {filteredSalesRecords.length > 0 && (
          <div className="md:hidden space-y-2.5">
            {filteredSalesRecords.map((row) => (
              <div
                key={row.id}
                className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-3.5 flex items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-1 flex-1">
                  <div className="flex items-center gap-2">
                    <Package className="w-4 h-4 text-[#104b98] dark:text-sky-400 shrink-0" strokeWidth={1.5} />
                    <span className="font-bold text-xs text-zinc-900 dark:text-white truncate tabular-nums">
                      অর্ডার: {row.date}
                    </span>
                    <span className="text-[10px] font-mono text-zinc-400">#{row.orderNumber}</span>
                  </div>
                  <p className="text-xs text-zinc-600 dark:text-zinc-400 truncate tabular-nums">
                    {row.customerName} · {toBengaliNumber(row.pieces)} পিস
                  </p>
                  <div className="flex items-center gap-2 pt-0.5">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-semibold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60">
                      <CheckCircle2 className="w-3 h-3" strokeWidth={1.5} /> Delivered
                    </span>
                    {row.orderNumber && (
                      <Link
                        to={`/dashboard/orders?openInvoice=${row.orderNumber}`}
                        className="px-2 py-0.5 bg-white dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-700 text-[#104b98] dark:text-sky-400 hover:bg-[#104b98] hover:text-white hover:border-[#104b98] rounded-[8px] text-[11px] font-semibold transition-colors"
                      >
                        বিস্তারিত »
                      </Link>
                    )}
                  </div>
                </div>

                <div className="shrink-0 text-right border-l border-zinc-200 dark:border-zinc-800 pl-3 space-y-0.5 text-xs tabular-nums">
                  <p className="text-zinc-600 dark:text-zinc-300">ক্রয়: <strong className="text-emerald-700 dark:text-emerald-400">{toBengaliNumber(row.wholesale)}</strong></p>
                  <p className="text-zinc-600 dark:text-zinc-300">বিক্রয়: <strong className="text-zinc-900 dark:text-white">{toBengaliNumber(row.selling)}</strong></p>
                  <p className="text-zinc-600 dark:text-zinc-300">প্রফিট: <strong className="text-rose-700 dark:text-rose-400">{toBengaliNumber(row.profit)}</strong></p>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Bottom Summary Banner */}
        <div className="bg-zinc-50 dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl px-4 py-3 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs sm:text-sm font-semibold text-zinc-800 dark:text-zinc-200">
          <TrendingUp className="w-4 h-4 text-[#104b98] dark:text-sky-400 shrink-0" strokeWidth={1.5} />
          <span>
            মোট অর্ডার: <strong className="tabular-nums">{toBengaliNumber(filteredSalesRecords.length)}</strong>
          </span>
          <span className="text-zinc-300 dark:text-zinc-700">|</span>
          <span>
            মোট বিক্রয়: <strong className="text-[#104b98] dark:text-sky-400 tabular-nums">{toBengaliNumber(totalSelling.toLocaleString('en-US'))}৳</strong>
          </span>
          <span className="text-zinc-300 dark:text-zinc-700">|</span>
          <span>
            মোট প্রফিট: <strong className="text-rose-700 dark:text-rose-400 tabular-nums">{toBengaliNumber(totalProfit.toLocaleString('en-US'))}৳</strong>
          </span>
        </div>

        {/* Info Notice */}
        <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400 px-1 pt-0.5">
          <Info className="w-3.5 h-3.5 text-[#104b98] dark:text-sky-400 shrink-0" strokeWidth={1.5} />
          <span>
            শুধুমাত্র সফলভাবে ডেলিভারি সম্পন্ন হওয়া (Delivered) এবং ব্যালেন্সে প্রফিটের টাকা যুক্ত হওয়া অর্ডারগুলোই এই স্টেটমেন্টে সংরক্ষিত হয়।
          </span>
        </div>

      </div>
    </DashboardLayout>
  );
}
