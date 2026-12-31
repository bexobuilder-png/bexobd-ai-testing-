import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { getThumbnailProductImageUrl } from '../../lib/imageOptimizer';
import { 
  Package, Search, Eye, RefreshCw, Clock, Settings, Truck, 
  CheckCircle2, XCircle, ListOrdered, Copy, Check, Phone, MapPin, 
  User, AlertCircle, RotateCcw, MessageSquare, X, Filter
} from 'lucide-react';
import OrderDetailsModal from '../../components/admin/orders/OrderDetailsModal';
import { toBengaliNumber } from '../../data/categoryCatalog';
import {
  parseOrderAddressAndNotes,
  parseOrderMetadata,
  serializeOrderNotes,
  formatBexoBDTimelineDate,
  formatOrderAddressWithNotes,
  parseItemVariantDetails,
  isOrderAdvanceDeliveryPaid
} from '../../lib/orderCreationService';

type TabStatusKey = 'all' | 'pending' | 'processing' | 'shipped' | 'delivered' | 'cancelled' | 'returned';

const ORDERS_PAGE_SIZE = 24;

const ADMIN_ORDER_LIST_SELECT = `
  id, order_number, user_id, total_items, product_subtotal, delivery_charge, total_amount,
  payment_method, payment_status, order_status, delivery_status,
  customer_name, customer_email, customer_phone,
  delivery_address, delivery_district, delivery_area,
  profit, reseller_profit, wholesale_subtotal, notes, created_at,
  order_items (
    id, order_id, product_id, product_name, product_image,
    category_name, subcategory_name, quantity, unit_price, subtotal, profit
  )
`;

export default function AdminOrdersPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [orders, setOrders] = useState<any[]>([]);
  const [profilesMap, setProfilesMap] = useState<Record<string, any>>({});
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [page, setPage] = useState(0);
  const [error, setError] = useState('');
  
  const initialStatusParam = (searchParams.get('status') || '').toLowerCase();
  const validTabKeys: TabStatusKey[] = ['all', 'pending', 'processing', 'shipped', 'delivered', 'cancelled', 'returned'];
  const [activeTab, setActiveTab] = useState<TabStatusKey>(
    validTabKeys.includes(initialStatusParam as TabStatusKey) ? (initialStatusParam as TabStatusKey) : 'all'
  );
  const initialSearchParam = (searchParams.get('search') || '').trim();
  const [searchTerm, setSearchTerm] = useState(initialSearchParam);
  const [debouncedSearchTerm, setDebouncedSearchTerm] = useState(initialSearchParam);
  const [tabCounts, setTabCounts] = useState<Record<TabStatusKey, number>>({
    all: 0,
    pending: 0,
    processing: 0,
    shipped: 0,
    delivered: 0,
    cancelled: 0,
    returned: 0
  });
  
  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [selectedOrder, setSelectedOrder] = useState<any | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);

  useEffect(() => {
    const trimmed = searchTerm.trim();
    const timer = setTimeout(() => {
      setDebouncedSearchTerm(trimmed);
      setSearchParams(
        (prev) => {
          const current = (prev.get('search') || '').trim();
          if (current === trimmed) return prev;
          const next = new URLSearchParams(prev);
          if (trimmed) {
            next.set('search', trimmed);
          } else {
            next.delete('search');
          }
          return next;
        },
        { replace: true }
      );
    }, 300);
    return () => clearTimeout(timer);
  }, [searchTerm, setSearchParams]);

  useEffect(() => {
    const statusParam = (searchParams.get('status') || '').toLowerCase();
    if (validTabKeys.includes(statusParam as TabStatusKey)) {
      setActiveTab(statusParam as TabStatusKey);
    } else if (!statusParam) {
      setActiveTab('all');
    }

    const nextSearchParam = (searchParams.get('search') || '').trim();
    setSearchTerm((prev) => (prev.trim() === nextSearchParam ? prev : nextSearchParam));
    setDebouncedSearchTerm((prev) => (prev === nextSearchParam ? prev : nextSearchParam));
  }, [searchParams]);

  useEffect(() => {
    const orderParam = searchParams.get('order');
    if (!orderParam) {
      setIsModalOpen(false);
      setSelectedOrder(null);
      return;
    }
    const matched = orders.find(o => o.id === orderParam || o.order_number === orderParam);
    if (matched) {
      setSelectedOrder(matched);
      setIsModalOpen(true);
    } else if (!loading) {
      // Deep link outside first page: fetch only that single order cleanly without UUID cast errors
      const cleanParam = orderParam.trim();
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanParam);
      const safeOrderLookup = isUuid
        ? supabase.from('orders').select(ADMIN_ORDER_LIST_SELECT).eq('id', cleanParam).maybeSingle()
        : supabase.from('orders').select(ADMIN_ORDER_LIST_SELECT).eq('order_number', cleanParam).maybeSingle();
      safeOrderLookup.then(({ data }) => {
        if (data) {
          setSelectedOrder(data);
          setIsModalOpen(true);
        }
      });
    }
  }, [searchParams, orders, loading]);

  const normalizeStatus = (order: any): TabStatusKey => {
    const s = (order.order_status || order.delivery_status || '').toLowerCase().trim();
    if (s.includes('return')) return 'returned';
    if (s.includes('cancel')) return 'cancelled';
    if (s.includes('deliver') || s.includes('complete')) return 'delivered';
    if (s.includes('ship') || s.includes('transit')) return 'shipped';
    if (s.includes('process') || s.includes('confirm')) return 'processing';
    return 'pending';
  };

  const fetchOrderCounts = async () => {
    try {
      const [allRes, pendingRes, processingRes, shippedRes, deliveredRes, cancelledRes, returnedRes] =
        await Promise.all([
          supabase.from('orders').select('id', { count: 'exact', head: true }),
          supabase.from('orders').select('id', { count: 'exact', head: true }).or('order_status.ilike.%pending%,order_status.is.null'),
          supabase.from('orders').select('id', { count: 'exact', head: true }).or('order_status.ilike.%process%,order_status.ilike.%confirm%'),
          supabase.from('orders').select('id', { count: 'exact', head: true }).or('order_status.ilike.%ship%,order_status.ilike.%transit%'),
          supabase.from('orders').select('id', { count: 'exact', head: true }).or('order_status.ilike.%deliver%,order_status.ilike.%complete%,delivery_status.ilike.%deliver%'),
          supabase.from('orders').select('id', { count: 'exact', head: true }).ilike('order_status', '%cancel%'),
          supabase.from('orders').select('id', { count: 'exact', head: true }).ilike('order_status', '%return%'),
        ]);

      setTabCounts({
        all: allRes.count || 0,
        pending: pendingRes.count || 0,
        processing: processingRes.count || 0,
        shipped: shippedRes.count || 0,
        delivered: deliveredRes.count || 0,
        cancelled: cancelledRes.count || 0,
        returned: returnedRes.count || 0,
      });
    } catch {
      // Non-critical stats count
    }
  };

  const fetchOrders = async (targetPage = 0, append = false) => {
    try {
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      setError('');

      const from = targetPage * ORDERS_PAGE_SIZE;
      const to = from + ORDERS_PAGE_SIZE - 1;

      let query = supabase
        .from('orders')
        .select(ADMIN_ORDER_LIST_SELECT)
        .order('created_at', { ascending: false })
        .range(from, to);

      if (activeTab === 'delivered') {
        query = query.or('order_status.ilike.%deliver%,order_status.ilike.%complete%,delivery_status.ilike.%deliver%');
      } else if (activeTab === 'processing') {
        query = query.or('order_status.ilike.%process%,order_status.ilike.%confirm%');
      } else if (activeTab === 'shipped') {
        query = query.or('order_status.ilike.%ship%,order_status.ilike.%transit%');
      } else if (activeTab === 'cancelled') {
        query = query.ilike('order_status', '%cancel%');
      } else if (activeTab === 'returned') {
        query = query.ilike('order_status', '%return%');
      } else if (activeTab === 'pending') {
        query = query.or('order_status.ilike.%pending%,order_status.is.null');
      }

      if (debouncedSearchTerm) {
        const safeQ = debouncedSearchTerm.replace(/[,()\\]/g, ' ').trim();
        if (safeQ) {
          query = query.or(`order_number.ilike.%${safeQ}%,customer_name.ilike.%${safeQ}%,customer_phone.ilike.%${safeQ}%`);
        }
      }

      const { data: dbOrders, error: fetchError } = await query;

      if (fetchError) {
        if (fetchError.code === 'PGRST205' || fetchError.code === '42P01') {
          setOrders([]);
          setError('ডাটাবেজে orders টেবিল বিদ্যমান নেই। অনুগ্রহ করে Supabase SQL Editor-এ টেবিল সেটআপ সম্পন্ন করুন।');
          return;
        }
        throw fetchError;
      }

      const rows = dbOrders || [];
      setHasMore(rows.length === ORDERS_PAGE_SIZE);
      setPage(targetPage);

      if (append) {
        setOrders(prev => {
          const seen = new Set(prev.map(o => o.id));
          return [...prev, ...rows.filter((r: any) => !seen.has(r.id))];
        });
      } else {
        setOrders(rows);
      }

      try {
        const userIds = Array.from(new Set(rows.map((o: any) => o.user_id).filter(Boolean)));
        const missingIds = userIds.filter((uid) => !profilesMap[uid]);
        if (missingIds.length > 0) {
          const { data: dbProfiles } = await supabase
            .from('profiles')
            .select('id, personal_name, business_name, email, mobile_number')
            .in('id', missingIds);
          if (dbProfiles) {
            setProfilesMap(prev => {
              const next = { ...prev };
              dbProfiles.forEach((p: any) => {
                next[p.id] = p;
              });
              return next;
            });
          }
        }
      } catch (pe) {
        console.warn('Profiles fetch note:', pe);
      }

      if (!append) {
        void fetchOrderCounts();
      }
    } catch (err: any) {
      console.error('Error fetching orders:', err);
      setError(err.message || 'অর্ডার লোড করতে সমস্যা হয়েছে');
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    fetchOrders(0, false);

    const channel = supabase.channel('admin_orders_page_realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, (payload) => {
        if (payload.eventType === 'UPDATE') {
          const updated = payload.new as any;
          setOrders(prev => prev.map(o => o.id === updated.id ? { ...o, ...updated } : o));
          void fetchOrderCounts();
        } else if (payload.eventType === 'DELETE') {
          const deleted = payload.old as any;
          setOrders(prev => prev.filter(o => o.id !== deleted.id));
          void fetchOrderCounts();
        } else if (payload.eventType === 'INSERT') {
          fetchOrders(0, false);
        }
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [activeTab, debouncedSearchTerm]);

  const filteredOrders = orders;

  const [statusModalState, setStatusModalState] = useState<{
    isOpen: boolean;
    order: any | null;
    targetStatus: string;
    adminNote: string;
    isSaving: boolean;
    modalError: string;
  }>({
    isOpen: false,
    order: null,
    targetStatus: 'Pending',
    adminNote: '',
    isSaving: false,
    modalError: ''
  });

  const handleOpenStatusModal = (order: any, targetStatus: string) => {
    const parsed = parseOrderMetadata(order.delivery_address, order.notes, order);
    setStatusModalState({
      isOpen: true,
      order,
      targetStatus,
      adminNote: parsed.adminNote || '',
      isSaving: false,
      modalError: ''
    });
  };

  const handleSaveStatusModal = async () => {
    if (!statusModalState.order) return;
    const { order, targetStatus, adminNote } = statusModalState;
    setStatusModalState(prev => ({ ...prev, isSaving: true, modalError: '' }));
    try {
      const parsed = parseOrderMetadata(order.delivery_address, order.notes, order);
      const updatedAddress = formatOrderAddressWithNotes(
        parsed.cleanAddress || order.delivery_address,
        parsed.customerComment,
        adminNote.trim()
      );

      const timeline = [...parsed.timeline];
      if (targetStatus !== order.order_status) {
        timeline.unshift({
          id: `tl-${Date.now()}`,
          time: formatBexoBDTimelineDate(new Date()),
          rawTime: new Date().toISOString(),
          author: 'Admin',
          text: `স্ট্যাটাস পরিবর্তন: ${order.order_status || 'Pending'} → ${targetStatus}${adminNote.trim() ? ` (${adminNote.trim()})` : ''}`
        });
      }

      const serializedNotes = serializeOrderNotes({
        customerComment: parsed.customerComment,
        adminNote: adminNote.trim(),
        trackingUrl: parsed.trackingUrl,
        courierNote: parsed.courierNote,
        timeline
      });

      const updatePayload: Record<string, any> = {
        order_status: targetStatus,
        delivery_status: targetStatus,
        delivery_address: updatedAddress,
        notes: serializedNotes || null
      };

      if (targetStatus === 'Delivered') {
        updatePayload.payment_status = 'Paid';
      }

      let { error: updateError } = await supabase
        .from('orders')
        .update(updatePayload)
        .eq('id', order.id);

      if (updateError && (updateError.code === '42703' || updateError.code === 'PGRST204' || (updateError.message || '').toLowerCase().includes('notes'))) {
        const { notes: _omit, ...corePayload } = updatePayload;
        const retry = await supabase.from('orders').update(corePayload).eq('id', order.id);
        updateError = retry.error;
      }

      if (updateError) throw updateError;

      if ((targetStatus === 'Delivered') && order.order_status !== 'Delivered') {
        try {
          const { walletLedgerService } = await import('../../lib/walletLedgerService');
          const profit = order.profit || order.reseller_profit || 0;
          await walletLedgerService.recordOrderDelivery(order, profit);
          const { passiveIncomeService } = await import('../../lib/passiveIncomeService');
          await passiveIncomeService.processOrderCommissions({ ...order, order_status: 'Delivered' });
        } catch (we) {
          console.error('Wallet ledger update note:', we);
        }
      }

      setOrders(prev => prev.map(o => o.id === order.id ? { ...o, ...updatePayload } : o));

      setToastMsg(`✓ #${order.order_number} অর্ডারটি "${targetStatus}" স্ট্যাটাসে আপডেট করা হয়েছে!`);
      setTimeout(() => setToastMsg(null), 3500);

      window.dispatchEvent(new Event('bexo_order_placed'));
      window.dispatchEvent(new Event('bexo_orders_updated'));
      window.dispatchEvent(new Event('bexo_wallet_updated'));
      setStatusModalState({ isOpen: false, order: null, targetStatus: 'Pending', adminNote: '', isSaving: false, modalError: '' });
    } catch (err: any) {
      console.error('Status update failed:', err);
      setStatusModalState(prev => ({
        ...prev,
        isSaving: false,
        modalError: 'স্ট্যাটাস আপডেট করতে সমস্যা হয়েছে: ' + (err.message || 'Error')
      }));
    }
  };

  const copyToClipboard = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const renderStatusBadge = (statusStr: string) => {
    const s = (statusStr || '').toLowerCase();
    if (s.includes('return')) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-pink-50 dark:bg-pink-950/40 text-pink-700 dark:text-pink-400 border border-pink-200 dark:border-pink-900/60">
          <RotateCcw className="w-3 h-3" strokeWidth={1.5} />
          <span>রিটার্ন</span>
        </span>
      );
    }
    if (s.includes('cancel')) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-900/60">
          <XCircle className="w-3 h-3" strokeWidth={1.5} />
          <span>ক্যানসেল</span>
        </span>
      );
    }
    if (s.includes('deliver') || s.includes('complete')) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/60">
          <CheckCircle2 className="w-3 h-3" strokeWidth={1.5} />
          <span>কমপ্লিট</span>
        </span>
      );
    }
    if (s.includes('ship') || s.includes('transit')) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-blue-50 dark:bg-blue-950/40 text-[#104b98] dark:text-blue-400 border border-blue-200 dark:border-blue-900/60">
          <Truck className="w-3 h-3" strokeWidth={1.5} />
          <span>শিপড</span>
        </span>
      );
    }
    if (s.includes('process') || s.includes('confirm')) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-orange-50 dark:bg-orange-950/40 text-[#c2410c] dark:text-orange-400 border border-orange-200 dark:border-orange-900/60">
          <Settings className="w-3 h-3" strokeWidth={1.5} />
          <span>প্রসেসিং</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-900/60">
        <Clock className="w-3 h-3" strokeWidth={1.5} />
        <span>পেন্ডিং</span>
      </span>
    );
  };

  const tabsConfig: { id: TabStatusKey; label: string; icon: React.ElementType }[] = [
    { id: 'all', label: 'সব অর্ডার', icon: ListOrdered },
    { id: 'pending', label: 'পেন্ডিং', icon: Clock },
    { id: 'processing', label: 'প্রসেসিং', icon: Settings },
    { id: 'shipped', label: 'শিপড', icon: Truck },
    { id: 'delivered', label: 'কমপ্লিট', icon: CheckCircle2 },
    { id: 'cancelled', label: 'ক্যানসেল', icon: XCircle },
    { id: 'returned', label: 'রিটার্ন', icon: RotateCcw }
  ];

  return (
    <div className="space-y-5">
      {/* Toast Alert */}
      {toastMsg && (
        <div className="fixed top-16 right-6 z-50 bg-zinc-900 text-white border border-zinc-800 px-4 py-3 rounded-xl shadow-sm flex items-center gap-2 text-xs font-medium">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" strokeWidth={1.5} />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* PAGE HEADER */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-zinc-200 dark:border-zinc-800">
        <div className="flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-[10px] bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-[#c2410c] dark:text-orange-400 flex items-center justify-center shrink-0">
            <Package className="w-5 h-5" strokeWidth={1.5} />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">অর্ডার ম্যানেজমেন্ট</h1>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              কাস্টমার অর্ডার প্রসেসিং, কুরিয়ার স্ট্যাটাস ও ডেলিভারি ট্র্যাকিং
            </p>
          </div>
        </div>

        <button
          onClick={() => fetchOrders(0, false)}
          disabled={loading}
          className="px-3.5 py-2 bg-white dark:bg-[#111113] hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs font-semibold transition-colors flex items-center gap-2 shrink-0 cursor-pointer disabled:opacity-50 min-h-[38px]"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-[#c2410c]' : ''}`} strokeWidth={1.5} />
          <span>রিফ্রেশ</span>
        </button>
      </div>

      {/* KPI CARDS */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4">
          <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">মোট অর্ডার</span>
          <p className="text-2xl font-bold text-zinc-900 dark:text-zinc-100 mt-1 tabular-nums">
            {toBengaliNumber(tabCounts.all)}
          </p>
        </div>
        <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4">
          <span className="text-xs font-medium text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5" strokeWidth={1.5} /> পেন্ডিং অর্ডার
          </span>
          <p className="text-2xl font-bold text-amber-700 dark:text-amber-400 mt-1 tabular-nums">
            {toBengaliNumber(tabCounts.pending)}
          </p>
        </div>
        <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4">
          <span className="text-xs font-medium text-[#104b98] dark:text-blue-400 flex items-center gap-1.5">
            <Settings className="w-3.5 h-3.5" strokeWidth={1.5} /> প্রসেসিং অর্ডার
          </span>
          <p className="text-2xl font-bold text-[#104b98] dark:text-blue-400 mt-1 tabular-nums">
            {toBengaliNumber(tabCounts.processing)}
          </p>
        </div>
        <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4">
          <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={1.5} /> ডেলিভার্ড অর্ডার
          </span>
          <p className="text-2xl font-bold text-emerald-700 dark:text-emerald-400 mt-1 tabular-nums">
            {toBengaliNumber(tabCounts.delivered)}
          </p>
        </div>
      </div>

      {error && (
        <div className="p-4 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 rounded-xl flex items-center justify-between gap-3 text-xs text-rose-700 dark:text-rose-400">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" strokeWidth={1.5} />
            <span>{error}</span>
          </div>
          <button
            onClick={() => fetchOrders(0, false)}
            className="px-3 py-1.5 bg-white dark:bg-zinc-900 border border-rose-200 dark:border-rose-800 rounded-[8px] font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-100/60 cursor-pointer"
          >
            পুনরায় চেষ্টা করুন
          </button>
        </div>
      )}

      {/* TOOLBAR: Search & Filters */}
      <div className="flex flex-col sm:flex-row gap-3 items-center justify-between bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 p-3 rounded-xl">
        <div className="relative w-full sm:w-80">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" strokeWidth={1.5} />
          <input
            type="text"
            placeholder="অর্ডার #, কাস্টমার নাম বা মোবাইল..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] pl-9 pr-3 py-2 text-xs text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 focus:outline-none focus:border-[#c2410c] min-h-[38px]"
          />
        </div>

        {/* Tab Filters */}
        <div className="flex items-center gap-1 overflow-x-auto w-full sm:w-auto no-scrollbar">
          {tabsConfig.map((tab) => {
            const isActive = activeTab === tab.id;
            const count = tabCounts[tab.id];
            return (
              <button
                key={tab.id}
                onClick={() => {
                  setActiveTab(tab.id);
                  setSearchParams((prev) => {
                    const next = new URLSearchParams(prev);
                    if (tab.id === 'all') {
                      next.delete('status');
                    } else {
                      next.set('status', tab.id);
                    }
                    return next;
                  });
                }}
                className={`px-3 py-1.5 rounded-[8px] font-medium text-xs whitespace-nowrap transition-colors cursor-pointer flex items-center gap-1.5 min-h-[34px] ${
                  isActive
                    ? 'bg-[#c2410c] text-white font-semibold'
                    : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                }`}
              >
                <span>{tab.label}</span>
                <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono tabular-nums ${
                  isActive ? 'bg-black/20 text-white' : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300'
                }`}>
                  {toBengaliNumber(count)}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* MOBILE LIST CARDS (< 768px) */}
      <div className="block md:hidden space-y-3.5">
        {loading ? (
          Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-44 bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl" />
          ))
        ) : filteredOrders.length === 0 ? (
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-8 text-center space-y-3">
            <div className="w-12 h-12 rounded-[10px] bg-zinc-100 dark:bg-zinc-900 text-zinc-400 flex items-center justify-center mx-auto">
              <Package className="w-6 h-6" strokeWidth={1.5} />
            </div>
            <div>
              <h3 className="font-semibold text-zinc-900 dark:text-zinc-100 text-sm">কোনো অর্ডার পাওয়া যায়নি</h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">নির্বাচিত ফিল্টারে বর্তমানে কোনো অর্ডার ডাটা নেই</p>
            </div>
          </div>
        ) : (
          filteredOrders.map((order) => {
            const items = order.order_items || [];
            const reseller = profilesMap[order.user_id];
            const parsedAddr = parseOrderAddressAndNotes(order.delivery_address, order.notes, order.delivery_district, order.delivery_area);
            const isAdvancePaid = isOrderAdvanceDeliveryPaid(order);
            const isFullPaid = (order.payment_status || '').toLowerCase() === 'paid';
            const productSubtotal = Number(order.product_subtotal) || items.reduce((s: number, it: any) => s + ((Number(it.unit_price) || 0) * (Number(it.quantity) || 1)), 0);
            const deliveryCharge = Number(order.delivery_charge) || 0;
            const resellerProfit = Number(order.profit ?? order.reseller_profit) || items.reduce((s: number, it: any) => s + (Number(it.profit) || 0), 0);
            const codCollection = isFullPaid ? 0 : (Number(order.total_amount) || (productSubtotal + (isAdvancePaid ? 0 : deliveryCharge)));

            return (
              <div key={order.id} className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between border-b border-zinc-100 dark:border-zinc-800 pb-2.5">
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono font-bold text-zinc-900 dark:text-zinc-100 text-sm">#{order.order_number}</span>
                    <button
                      onClick={() => copyToClipboard(order.order_number, `m-num-${order.id}`)}
                      className="text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 p-0.5 cursor-pointer"
                    >
                      {copiedId === `m-num-${order.id}` ? <Check className="w-3.5 h-3.5 text-emerald-600" strokeWidth={1.5} /> : <Copy className="w-3.5 h-3.5" strokeWidth={1.5} />}
                    </button>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    {renderStatusBadge(order.order_status)}
                    {(order.payment_status || '').toLowerCase() === 'verification pending' && (
                      <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-blue-50 dark:bg-blue-950/40 text-[#104b98] dark:text-blue-400 border border-blue-200 dark:border-blue-900/60">
                        পেমেন্ট যাচাই অপেক্ষমাণ
                      </span>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <span className="text-[11px] text-zinc-400 block">কাস্টমার</span>
                    <span className="font-semibold text-zinc-900 dark:text-zinc-100 truncate block">{order.customer_name || 'N/A'}</span>
                    <a href={`tel:${order.customer_phone}`} className="text-[#c2410c] dark:text-orange-400 font-mono text-[11px] font-semibold block mt-0.5">
                      {order.customer_phone}
                    </a>
                  </div>
                  <div>
                    <span className="text-[11px] text-zinc-400 block">রিসেলার</span>
                    <span className="font-medium text-zinc-800 dark:text-zinc-200 truncate block">
                      {reseller?.business_name || reseller?.personal_name || 'N/A'}
                    </span>
                  </div>
                </div>

                {/* Items preview */}
                <div className="space-y-1.5 bg-zinc-50 dark:bg-zinc-900 p-2.5 rounded-[10px] border border-zinc-200 dark:border-zinc-800">
                  {items.map((item: any, idx: number) => {
                    const joinedProd = Array.isArray(item?.products) ? item.products[0] : item?.products;
                    const variant = parseItemVariantDetails(item?.category_name, item?.subcategory_name, joinedProd);
                    return (
                      <div key={item.id || idx} className="flex items-center gap-2 text-xs">
                        <div className="w-8 h-8 rounded-[6px] bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 overflow-hidden shrink-0 flex items-center justify-center">
                          {(item?.product_image || joinedProd?.image_url) ? (
                            <img src={getThumbnailProductImageUrl(item?.product_image || joinedProd?.image_url, 120)} alt="" width={32} height={32} loading="lazy" decoding="async" className="w-full h-full object-cover" />
                          ) : (
                            <Package className="w-4 h-4 text-zinc-400" strokeWidth={1.5} />
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <span className="font-medium text-zinc-900 dark:text-zinc-100 truncate block">{item?.product_name || joinedProd?.name}</span>
                          <div className="flex items-center gap-1 text-[10px] text-zinc-500 dark:text-zinc-400">
                            <span>x{item?.quantity || 1}</span>
                            {variant.size && <span className="bg-zinc-200/70 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 px-1 rounded">S:{variant.size}</span>}
                            {variant.color && <span className="bg-zinc-200/70 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 px-1 rounded">C:{variant.color}</span>}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Financials Breakdown 2-Column */}
                <div className="grid grid-cols-2 gap-2 text-xs bg-zinc-50 dark:bg-zinc-900 p-2.5 rounded-[10px] border border-zinc-200 dark:border-zinc-800 tabular-nums">
                  <div>
                    <span className="text-[11px] text-zinc-500 dark:text-zinc-400 block">ক্যাশ কালেকশন (COD)</span>
                    <span className="font-mono font-bold text-rose-600 dark:text-rose-400 text-sm">৳{toBengaliNumber(codCollection)}</span>
                  </div>
                  <div>
                    <span className="text-[11px] text-zinc-500 dark:text-zinc-400 block">রিসেলার প্রফিট</span>
                    <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 text-sm">+৳{toBengaliNumber(resellerProfit)}</span>
                  </div>
                </div>

                {/* Action buttons */}
                <div className="flex items-center gap-2 pt-1">
                  <select
                    value={order.order_status || 'Pending'}
                    onChange={(e) => handleOpenStatusModal(order, e.target.value)}
                    className="flex-1 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-2.5 py-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-200 min-h-[36px]"
                  >
                    <option value="Pending">পেন্ডিং</option>
                    <option value="Processing">প্রসেসিং</option>
                    <option value="Shipped">শিপড</option>
                    <option value="Delivered">কমপ্লিট</option>
                    <option value="Cancelled">ক্যানসেল</option>
                    <option value="Returned">রিটার্ন</option>
                  </select>

                  <button
                    onClick={() => {
                      setSelectedOrder(order);
                      setIsModalOpen(true);
                      setSearchParams((prev) => {
                        const next = new URLSearchParams(prev);
                        next.set('order', order.order_number || order.id);
                        return next;
                      });
                    }}
                    className="px-3 py-1.5 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-zinc-800 dark:text-zinc-200 rounded-[10px] text-xs font-semibold flex items-center gap-1 shrink-0 min-h-[36px] cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5 text-[#c2410c]" strokeWidth={1.5} />
                    <span>বিস্তারিত</span>
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* LAPTOP COMPACT TABLE (>= 768px) */}
      <div className="hidden md:block bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[900px]">
            <thead>
              <tr className="bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider">
                <th className="py-3 px-4">ORDER DETAILS</th>
                <th className="py-3 px-4">ITEMS &amp; VARIANTS</th>
                <th className="py-3 px-4">CUSTOMER &amp; ADDRESS</th>
                <th className="py-3 px-4 text-right">FINANCIALS</th>
                <th className="py-3 px-4">STATUS / ACTION</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800 text-xs">
              {loading ? (
                Array.from({ length: 6 }).map((_, idx) => (
                  <tr key={`skel-row-${idx}`}>
                    <td className="py-4 px-4"><div className="h-4 w-24 bg-zinc-100 dark:bg-zinc-900 rounded" /></td>
                    <td className="py-4 px-4"><div className="h-4 w-32 bg-zinc-100 dark:bg-zinc-900 rounded" /></td>
                    <td className="py-4 px-4"><div className="h-4 w-36 bg-zinc-100 dark:bg-zinc-900 rounded" /></td>
                    <td className="py-4 px-4"><div className="h-4 w-20 bg-zinc-100 dark:bg-zinc-900 rounded ml-auto" /></td>
                    <td className="py-4 px-4"><div className="h-8 w-24 bg-zinc-100 dark:bg-zinc-900 rounded" /></td>
                  </tr>
                ))
              ) : filteredOrders.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-16 text-center">
                    <div className="w-12 h-12 rounded-[10px] bg-zinc-100 dark:bg-zinc-900 text-zinc-400 flex items-center justify-center mx-auto mb-2">
                      <Package className="w-6 h-6" strokeWidth={1.5} />
                    </div>
                    <p className="font-semibold text-zinc-800 dark:text-zinc-200 text-xs">কোনো অর্ডার পাওয়া যায়নি</p>
                  </td>
                </tr>
              ) : (
                filteredOrders.map((order) => {
                  const items = order.order_items || [];
                  const reseller = profilesMap[order.user_id];
                  const parsedAddr = parseOrderAddressAndNotes(order.delivery_address, order.notes, order.delivery_district, order.delivery_area);
                  const isAdvancePaid = isOrderAdvanceDeliveryPaid(order);
                  const isFullPaid = (order.payment_status || '').toLowerCase() === 'paid';
                  const productSubtotal = Number(order.product_subtotal) || items.reduce((s: number, it: any) => s + ((Number(it.unit_price) || 0) * (Number(it.quantity) || 1)), 0);
                  const deliveryCharge = Number(order.delivery_charge) || 0;
                  const resellerProfit = Number(order.profit ?? order.reseller_profit) || items.reduce((s: number, it: any) => s + (Number(it.profit) || 0), 0);
                  const codCollection = isFullPaid ? 0 : (Number(order.total_amount) || (productSubtotal + (isAdvancePaid ? 0 : deliveryCharge)));

                  return (
                    <tr key={order.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-900/40 transition-colors">
                      <td className="py-3 px-4 align-top">
                        <div className="flex items-center gap-1.5 font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                          <span>#{order.order_number}</span>
                          <button
                            onClick={() => copyToClipboard(order.order_number, `d-num-${order.id}`)}
                            className="text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 cursor-pointer"
                          >
                            {copiedId === `d-num-${order.id}` ? <Check className="w-3 h-3 text-emerald-600" strokeWidth={1.5} /> : <Copy className="w-3 h-3" strokeWidth={1.5} />}
                          </button>
                        </div>
                        <div className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono mt-0.5 tabular-nums">
                          {new Date(order.created_at).toLocaleDateString('bn-BD', { day: '2-digit', month: 'short' })}
                        </div>
                        <div className="text-[11px] text-zinc-600 dark:text-zinc-400 font-medium mt-1">
                          রিসেলার: {reseller?.business_name || reseller?.personal_name || 'N/A'}
                        </div>
                      </td>

                      <td className="py-3 px-4 align-top min-w-[200px]">
                        <div className="space-y-1.5">
                          {items.map((item: any, idx: number) => {
                            const joinedProd = Array.isArray(item?.products) ? item.products[0] : item?.products;
                            const variant = parseItemVariantDetails(item?.category_name, item?.subcategory_name, joinedProd);
                            return (
                              <div key={item.id || idx} className="flex items-center gap-2">
                                <div className="w-7 h-7 rounded-[6px] bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 overflow-hidden shrink-0 flex items-center justify-center">
                                  {(item?.product_image || joinedProd?.image_url) ? (
                                    <img src={getThumbnailProductImageUrl(item?.product_image || joinedProd?.image_url, 120)} alt="" width={28} height={28} loading="lazy" decoding="async" className="w-full h-full object-cover" />
                                  ) : (
                                    <Package className="w-3.5 h-3.5 text-zinc-400" strokeWidth={1.5} />
                                  )}
                                </div>
                                <div className="min-w-0 flex-1">
                                  <div className="font-semibold text-zinc-900 dark:text-zinc-100 truncate max-w-[160px]">
                                    {item?.product_name || joinedProd?.name}
                                  </div>
                                  <div className="flex items-center gap-1 text-[10px] text-zinc-500 dark:text-zinc-400">
                                    <span>x{item?.quantity || 1}</span>
                                    {variant.size && <span className="bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 px-1 rounded">S:{variant.size}</span>}
                                    {variant.color && <span className="bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 px-1 rounded">C:{variant.color}</span>}
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </td>

                      <td className="py-3 px-4 align-top">
                        <div className="font-semibold text-zinc-900 dark:text-zinc-100">{order.customer_name || 'N/A'}</div>
                        <a href={`tel:${order.customer_phone}`} className="text-[#c2410c] dark:text-orange-400 font-mono text-[11px] font-semibold block">
                          {order.customer_phone}
                        </a>
                        <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate max-w-[200px] mt-0.5">
                          {parsedAddr.cleanAddress || order.delivery_address || 'N/A'}
                        </div>
                      </td>

                      <td className="py-3 px-4 align-top text-right font-mono tabular-nums">
                        <div className="text-zinc-900 dark:text-zinc-100 font-bold">COD: ৳{toBengaliNumber(codCollection)}</div>
                        <div className="text-emerald-600 dark:text-emerald-400 text-[11px] font-semibold">+৳{toBengaliNumber(resellerProfit)} profit</div>
                        <div className="text-zinc-400 dark:text-zinc-500 text-[10px]">charge: ৳{toBengaliNumber(deliveryCharge)}</div>
                      </td>

                      <td className="py-3 px-4 align-top">
                        <div className="space-y-1.5">
                          {renderStatusBadge(order.order_status)}
                          {(order.payment_status || '').toLowerCase() === 'verification pending' && (
                            <span className="inline-block px-2 py-0.5 rounded-md text-[10px] font-semibold bg-blue-50 dark:bg-blue-950/40 text-[#104b98] dark:text-blue-400 border border-blue-200 dark:border-blue-900/60">
                              পেমেন্ট যাচাই অপেক্ষমাণ
                            </span>
                          )}

                          <select
                            value={order.order_status || 'Pending'}
                            onChange={(e) => handleOpenStatusModal(order, e.target.value)}
                            className="w-full bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[8px] px-2 py-1 text-xs font-semibold text-zinc-800 dark:text-zinc-200 cursor-pointer"
                          >
                            <option value="Pending">পেন্ডিং</option>
                            <option value="Processing">প্রসেসিং</option>
                            <option value="Shipped">শিপড</option>
                            <option value="Delivered">কমপ্লিট</option>
                            <option value="Cancelled">ক্যানসেল</option>
                            <option value="Returned">রিটার্ন</option>
                          </select>

                          <button
                            onClick={() => {
                              setSelectedOrder(order);
                              setIsModalOpen(true);
                              setSearchParams((prev) => {
                                const next = new URLSearchParams(prev);
                                next.set('order', order.order_number || order.id);
                                return next;
                              });
                            }}
                            className="w-full px-2.5 py-1 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200 rounded-[8px] text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer"
                          >
                            <Eye className="w-3 h-3 text-[#c2410c]" strokeWidth={1.5} />
                            <span>বিস্তারিত</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Load More Pagination */}
      {hasMore && !loading && (
        <div className="flex justify-center pt-2">
          <button
            type="button"
            onClick={() => fetchOrders(page + 1, true)}
            disabled={loadingMore}
            className="px-5 py-2.5 bg-white dark:bg-[#111113] hover:bg-zinc-50 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200 rounded-[10px] text-xs font-semibold transition-colors flex items-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {loadingMore ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#c2410c]" strokeWidth={1.5} />
                <span>আরও অর্ডার লোড হচ্ছে...</span>
              </>
            ) : (
              <span>আরও {toBengaliNumber(ORDERS_PAGE_SIZE)}টি অর্ডার লোড করুন</span>
            )}
          </button>
        </div>
      )}

      {/* Quick Status & Instruction Note Modal */}
      {statusModalState.isOpen && statusModalState.order && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/50 p-4">
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl shadow-sm w-full max-w-lg p-5 relative text-left">
            <button
              type="button"
              onClick={() => setStatusModalState({ isOpen: false, order: null, targetStatus: 'Pending', adminNote: '', isSaving: false, modalError: '' })}
              className="absolute right-4 top-4 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 p-1 cursor-pointer"
            >
              <X className="w-5 h-5" strokeWidth={1.5} />
            </button>

            <div className="flex items-center gap-3 mb-4">
              <div className="w-9 h-9 rounded-[8px] bg-orange-50 dark:bg-orange-950/40 text-[#c2410c] dark:text-orange-400 border border-orange-200 dark:border-orange-900/60 flex items-center justify-center shrink-0">
                <Settings className="w-4 h-4" strokeWidth={1.5} />
              </div>
              <div>
                <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">অর্ডার স্ট্যাটাস ও নোট আপডেট</h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 font-mono">
                  অর্ডার নং: #{statusModalState.order.order_number}
                </p>
              </div>
            </div>

            {statusModalState.modalError && (
              <div className="mb-3 p-3 rounded-[10px] bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-400 text-xs font-semibold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                <span>{statusModalState.modalError}</span>
              </div>
            )}

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  টার্গেট স্ট্যাটাস:
                </label>
                <select
                  value={statusModalState.targetStatus}
                  onChange={(e) => setStatusModalState(prev => ({ ...prev, targetStatus: e.target.value }))}
                  className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 py-2 text-xs font-semibold text-zinc-800 dark:text-zinc-200 focus:outline-none focus:border-[#c2410c]"
                >
                  <option value="Pending">পেন্ডিং (Pending)</option>
                  <option value="Processing">প্রসেসিং (Processing)</option>
                  <option value="Shipped">শিপড (Shipped)</option>
                  <option value="Delivered">কমপ্লিট (Delivered)</option>
                  <option value="Cancelled">ক্যানসেল (Cancelled)</option>
                  <option value="Returned">রিটার্ন (Returned)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  অ্যাডমিন নোট / ট্র্যাকিং নির্দেশিকা:
                </label>
                <textarea
                  rows={3}
                  placeholder="যেমন: Steadfast Tracking ID: SF123456"
                  value={statusModalState.adminNote}
                  onChange={(e) => setStatusModalState(prev => ({ ...prev, adminNote: e.target.value }))}
                  className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] p-3 text-xs text-zinc-800 dark:text-zinc-200 placeholder-zinc-400 focus:outline-none focus:border-[#c2410c]"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setStatusModalState({ isOpen: false, order: null, targetStatus: 'Pending', adminNote: '', isSaving: false, modalError: '' })}
                  className="px-4 py-2 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 rounded-[10px] text-xs font-semibold cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="button"
                  onClick={handleSaveStatusModal}
                  disabled={statusModalState.isSaving}
                  className="px-4 py-2 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] text-xs font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {statusModalState.isSaving ? 'সংরক্ষণ হচ্ছে...' : 'সেভ করুন'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal View for full order details */}
      {isModalOpen && selectedOrder && (
        <OrderDetailsModal
          order={selectedOrder}
          onClose={() => {
            setIsModalOpen(false);
            setSelectedOrder(null);
            setSearchParams((prev) => {
              if (!prev.has('order')) return prev;
              const next = new URLSearchParams(prev);
              next.delete('order');
              return next;
            });
          }}
          onStatusUpdated={() => fetchOrders(0, false)}
        />
      )}
    </div>
  );
}
