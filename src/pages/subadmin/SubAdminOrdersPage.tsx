import { useState, useEffect, useCallback } from 'react';
import {
  ShoppingBag,
  Search,
  Eye,
  X,
  ChevronLeft,
  ChevronRight,
  MapPin,
  Phone,
  Calendar,
  AlertCircle,
  Lock,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { GlassButton } from '@/components/liquid-glass';

interface SubAdminOrderRow {
  id: string;
  order_number?: string;
  user_id?: string;
  customer_name?: string;
  customer_phone?: string;
  delivery_address?: string;
  delivery_district?: string;
  delivery_area?: string;
  order_status?: string;
  delivery_status?: string;
  payment_status?: string;
  total_amount?: number;
  reseller_profit?: number;
  delivery_charge?: number;
  payment_method?: string;
  created_at?: string;
}

const STATUS_OPTIONS = [
  { value: 'all', label: 'সকল স্ট্যাটাস' },
  { value: 'pending', label: 'Pending' },
  { value: 'confirmed', label: 'Confirmed' },
  { value: 'processing', label: 'Processing' },
  { value: 'shipped', label: 'Shipped' },
  { value: 'delivered', label: 'Delivered' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'returned', label: 'Returned' },
];

export default function SubAdminOrdersPage() {
  const { session } = useAuth();
  const [orders, setOrders] = useState<SubAdminOrderRow[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 20;

  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [selectedOrder, setSelectedOrder] = useState<SubAdminOrderRow | null>(null);

  const fetchOrders = useCallback(async () => {
    if (!session?.access_token) return;
    setLoading(true);
    setErrorMsg('');
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
        q: searchQuery,
        status: statusFilter,
      });
      const resp = await fetch(`/api/sub-admin/orders?${params.toString()}`, {
        headers: {
          Authorization: `Bearer ${session.access_token}`,
        },
      });
      const data = await resp.json().catch(() => ({} as any));
      if (!resp.ok || !data?.success) {
        throw new Error(data?.error || 'অর্ডার তালিকা লোড করা যায়নি।');
      }
      setOrders(Array.isArray(data.orders) ? data.orders : []);
      setTotalCount(Number(data.totalCount) || 0);
    } catch (err: any) {
      setErrorMsg(err?.message || 'অর্ডার তালিকা লোড করতে সমস্যা হয়েছে।');
    } finally {
      setLoading(false);
    }
  }, [session?.access_token, page, pageSize, searchQuery, statusFilter]);

  useEffect(() => {
    void fetchOrders();
  }, [fetchOrders]);

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  const formatMoney = (v?: number) =>
    `৳${Number(v || 0).toLocaleString('bn-BD')}`;

  return (
    <div className="space-y-5 pb-12">
      {/* Header */}
      <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-[10px] bg-blue-50 dark:bg-blue-950/50 border border-blue-200/80 dark:border-blue-900/60 text-[#104b98] dark:text-blue-400 flex items-center justify-center shrink-0">
            <ShoppingBag className="w-5 h-5" strokeWidth={1.5} />
          </div>
          <div>
            <h1 className="text-lg font-bold text-zinc-900 dark:text-zinc-100 tracking-tight">
              অর্ডার তালিকা (Read-Only)
            </h1>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              সাব অ্যাডমিন হিসেবে অর্ডার খুঁজে বিস্তারিত দেখতে পারবেন (পরিবর্তন বা ডিলিট বন্ধ রয়েছে)।
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[8px] bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-[11px] font-semibold text-zinc-600 dark:text-zinc-300">
          <Lock className="w-3.5 h-3.5" strokeWidth={1.5} />
          <span>শুধুমাত্র ভিউ</span>
        </span>
      </div>

      {/* Filters */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setPage(1);
          setSearchQuery(searchInput.trim());
        }}
        className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-3.5 flex flex-col sm:flex-row gap-2.5"
      >
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" strokeWidth={1.5} />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="অর্ডার নম্বর, কাস্টমার নাম, ফোন বা জেলা খুঁজুন..."
            className="w-full h-10 pl-9 pr-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-[#104b98]"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => {
            setPage(1);
            setStatusFilter(e.target.value);
          }}
          className="h-10 px-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs font-medium text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#104b98]"
        >
          {STATUS_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        <GlassButton
          type="submit"
          className="h-10 px-4 bg-[#104b98] hover:bg-[#0d3d7d] text-white rounded-[10px] text-xs font-semibold cursor-pointer shrink-0"
         material="tinted" tint={0.5}>
          খুঁজুন
        </GlassButton>
      </form>

      {errorMsg && (
        <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 rounded-xl flex items-start gap-2 text-xs text-rose-700 dark:text-rose-300">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.5} />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Orders Table / Cards */}
      <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-xs text-zinc-500">
            <div className="w-6 h-6 border-2 border-[#104b98] border-t-transparent rounded-full animate-spin mx-auto mb-2" />
            অর্ডার লোড হচ্ছে...
          </div>
        ) : orders.length === 0 ? (
          <div className="p-10 text-center text-xs text-zinc-400">
            কোনো অর্ডার পাওয়া যায়নি।
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-zinc-50 dark:bg-zinc-900/70 border-b border-zinc-200 dark:border-zinc-800 text-zinc-500 dark:text-zinc-400">
                <tr>
                  <th className="px-4 py-3 font-semibold">অর্ডার নম্বর</th>
                  <th className="px-4 py-3 font-semibold">কাস্টমার</th>
                  <th className="px-4 py-3 font-semibold">জেলা</th>
                  <th className="px-4 py-3 font-semibold">মোট মূল্য</th>
                  <th className="px-4 py-3 font-semibold">স্ট্যাটাস</th>
                  <th className="px-4 py-3 font-semibold">তারিখ</th>
                  <th className="px-4 py-3 font-semibold text-right">বিস্তারিত</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {orders.map((order) => (
                  <tr
                    key={order.id}
                    className="hover:bg-zinc-50/70 dark:hover:bg-zinc-900/40 transition-colors"
                  >
                    <td className="px-4 py-3 font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums whitespace-nowrap">
                      {order.order_number || order.id.slice(0, 8)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-zinc-900 dark:text-zinc-100 truncate max-w-[160px]">
                        {order.customer_name || '-'}
                      </div>
                      <div className="text-[11px] text-zinc-500 tabular-nums">
                        {order.customer_phone || '-'}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-zinc-600 dark:text-zinc-300 whitespace-nowrap">
                      {order.delivery_district || '-'}
                    </td>
                    <td className="px-4 py-3 font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums whitespace-nowrap">
                      {formatMoney(order.total_amount)}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className="px-2 py-0.5 rounded-[6px] bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 text-[11px] font-semibold capitalize">
                        {order.order_status || 'pending'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-zinc-500 tabular-nums whitespace-nowrap">
                      {order.created_at
                        ? new Date(order.created_at).toLocaleDateString('bn-BD')
                        : '-'}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <GlassButton
                        type="button"
                        onClick={() => setSelectedOrder(order)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[8px] border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 text-[11px] font-semibold cursor-pointer"
                       tint={0.5}>
                        <Eye className="w-3.5 h-3.5" strokeWidth={1.5} />
                        <span>দেখুন</span>
                      </GlassButton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        <div className="px-4 py-3 border-t border-zinc-200 dark:border-zinc-800 flex items-center justify-between text-xs text-zinc-500">
          <span className="tabular-nums">
            মোট {totalCount.toLocaleString('bn-BD')} টি অর্ডার · পৃষ্ঠা {page}/{totalPages}
          </span>
          <div className="flex items-center gap-1.5">
            <GlassButton
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="p-1.5 rounded-[8px] border border-zinc-200 dark:border-zinc-700 disabled:opacity-40 cursor-pointer"
              aria-label="Previous page"
             tint={0.5}>
              <ChevronLeft className="w-4 h-4" strokeWidth={1.5} />
            </GlassButton>
            <GlassButton
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="p-1.5 rounded-[8px] border border-zinc-200 dark:border-zinc-700 disabled:opacity-40 cursor-pointer"
              aria-label="Next page"
             tint={0.5}>
              <ChevronRight className="w-4 h-4" strokeWidth={1.5} />
            </GlassButton>
          </div>
        </div>
      </div>

      {/* Read-only Order Detail Modal */}
      {selectedOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-zinc-950/60">
          <div className="w-full max-w-md bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-zinc-200 dark:border-zinc-800">
              <div>
                <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                  অর্ডার বিস্তারিত (Read-Only)
                </h2>
                <p className="text-xs text-zinc-500 tabular-nums">
                  {selectedOrder.order_number || selectedOrder.id}
                </p>
              </div>
              <GlassButton
                type="button"
                onClick={() => setSelectedOrder(null)}
                className="p-1.5 rounded-[8px] hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-500 cursor-pointer"
                aria-label="Close"
               tint={0.5}>
                <X className="w-4 h-4" strokeWidth={1.5} />
              </GlassButton>
            </div>

            <div className="space-y-2.5 text-xs">
              <div className="flex justify-between gap-2">
                <span className="text-zinc-500">কাস্টমার নাম</span>
                <span className="font-semibold text-zinc-900 dark:text-zinc-100 text-right">
                  {selectedOrder.customer_name || '-'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-zinc-500 flex items-center gap-1">
                  <Phone className="w-3.5 h-3.5" strokeWidth={1.5} /> মোবাইল
                </span>
                <span className="font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums">
                  {selectedOrder.customer_phone || '-'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-zinc-500 flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5" strokeWidth={1.5} /> জেলা
                </span>
                <span className="font-semibold text-zinc-900 dark:text-zinc-100 text-right">
                  {selectedOrder.delivery_district
                    ? `${selectedOrder.delivery_district}${selectedOrder.delivery_area ? `, ${selectedOrder.delivery_area}` : ''}`
                    : '-'}
                </span>
              </div>
              <div className="p-2.5 rounded-[8px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300">
                {selectedOrder.delivery_address || 'ঠিকানা সংরক্ষিত নেই'}
              </div>
              <div className="grid grid-cols-2 gap-2 pt-1">
                <div className="p-2.5 rounded-[8px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                  <div className="text-[10px] text-zinc-500">মোট মূল্য</div>
                  <div className="text-sm font-bold text-zinc-900 dark:text-zinc-100 tabular-nums">
                    {formatMoney(selectedOrder.total_amount)}
                  </div>
                </div>
                <div className="p-2.5 rounded-[8px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                  <div className="text-[10px] text-zinc-500">ডেলিভারি চার্জ</div>
                  <div className="text-sm font-bold text-zinc-900 dark:text-zinc-100 tabular-nums">
                    {formatMoney(selectedOrder.delivery_charge)}
                  </div>
                </div>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-zinc-500">অর্ডার / ডেলিভারি স্ট্যাটাস</span>
                <span className="font-semibold text-zinc-900 dark:text-zinc-100 capitalize">
                  {selectedOrder.order_status || 'pending'} / {selectedOrder.delivery_status || '-'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-zinc-500 flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5" strokeWidth={1.5} /> তারিখ
                </span>
                <span className="font-medium text-zinc-700 dark:text-zinc-300 tabular-nums">
                  {selectedOrder.created_at
                    ? new Date(selectedOrder.created_at).toLocaleString('bn-BD')
                    : '-'}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
