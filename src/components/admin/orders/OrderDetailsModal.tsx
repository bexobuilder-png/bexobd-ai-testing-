import React, { useState, useEffect } from 'react';
import { supabase } from '../../../lib/supabase';
import { getThumbnailProductImageUrl } from '../../../lib/imageOptimizer';
import { walletLedgerService } from '../../../lib/walletLedgerService';
import { toBengaliNumber } from '../../../data/categoryCatalog';
import {
  parseOrderAddressAndNotes,
  parseOrderMetadata,
  serializeOrderNotes,
  formatBexoBDTimelineDate,
  formatOrderAddressWithNotes,
  parseItemVariantDetails,
  isOrderAdvanceDeliveryPaid,
  type OrderTimelineEvent
} from '../../../lib/orderCreationService';
import { 
  X, 
  MapPin, 
  User, 
  CreditCard, 
  Package, 
  RefreshCw,
  CheckCircle,
  CheckCircle2,
  Clock,
  Truck,
  AlertCircle,
  FileText,
  MessageSquare,
  Receipt,
  RotateCcw,
  PlusCircle,
  Phone,
  Mail,
  Store,
  Calculator,
  Send,
  ArrowUpRight,
  Trash2,
  Link,
  ExternalLink
} from 'lucide-react';
import { managerService } from '../../../lib/managerService';
import { GlassButton } from '@/components/liquid-glass';

interface OrderDetailsModalProps {
  order: any;
  reseller?: any;
  onClose: () => void;
  onStatusUpdated?: () => void;
  onRefresh?: () => void;
}

export default function OrderDetailsModal({ order, reseller: initialReseller, onClose, onStatusUpdated, onRefresh }: OrderDetailsModalProps) {
  const handleSuccessCallback = () => {
    if (onStatusUpdated) onStatusUpdated();
    if (onRefresh) onRefresh();
  };

  const parsedInitialMeta = parseOrderMetadata(order.delivery_address, order.notes, order);
  const parsedInitialAddr = {
    cleanAddress: parsedInitialMeta.cleanAddress,
    customerComment: parsedInitialMeta.customerComment,
    adminNote: parsedInitialMeta.adminNote
  };

  const [orderItems, setOrderItems] = useState<any[]>(Array.isArray(order.order_items) ? order.order_items : []);
  const [resellerProfile, setResellerProfile] = useState<any>(initialReseller || null);
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState(false);
  const [error, setError] = useState('');
  
  const [orderStatus, setOrderStatus] = useState(order.order_status || 'Pending');
  const [paymentStatus, setPaymentStatus] = useState(order.payment_status || 'Pending');
  const [deliveryStatus, setDeliveryStatus] = useState(order.delivery_status || 'Not Processed');
  const [adminNote, setAdminNote] = useState(parsedInitialMeta.adminNote || '');
  const [trackingUrl, setTrackingUrl] = useState(parsedInitialMeta.trackingUrl || '');
  const [courierNote, setCourierNote] = useState(parsedInitialMeta.courierNote || '');
  const [timeline, setTimeline] = useState<OrderTimelineEvent[]>(parsedInitialMeta.timeline || []);
  const [newInstructionText, setNewInstructionText] = useState('');
  const [instructionAuthor, setInstructionAuthor] = useState<'Admin' | 'Courier' | 'Seller'>('Admin');

  const handleAddInstruction = (text?: string, author?: 'Admin' | 'Courier' | 'Seller') => {
    const content = (text || newInstructionText).trim();
    if (!content) return;
    const auth = author || instructionAuthor;
    const newEvent: OrderTimelineEvent = {
      id: `tl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      time: formatBexoBDTimelineDate(new Date()),
      rawTime: new Date().toISOString(),
      author: auth,
      text: content
    };
    setTimeline(prev => [newEvent, ...prev]);
    setNewInstructionText('');
    if (auth === 'Admin') {
      setAdminNote(content);
    }
  };

  const handleRemoveInstruction = (id: string) => {
    setTimeline(prev => prev.filter(item => item.id !== id));
  };

  const [pendingPaymentReq, setPendingPaymentReq] = useState<any | null>(null);
  const [verifyingPayment, setVerifyingPayment] = useState(false);

  const getInitialUnifiedStatus = () => {
    const os = (order.order_status || '').toLowerCase();
    const ds = (order.delivery_status || '').toLowerCase();
    if (os.includes('cancel') || ds.includes('cancel')) return 'Cancelled';
    if (os.includes('return') || ds.includes('return')) return 'Returned';
    if (os.includes('deliver') || ds.includes('deliver') || os.includes('complete') || ds.includes('complete')) return 'Delivered';
    if (os.includes('process') || ds.includes('process') || os.includes('confirm') || ds.includes('confirm') || os.includes('ship') || ds.includes('ship')) return 'Processing';
    return 'Pending';
  };

  const [unifiedStatus, setUnifiedStatus] = useState<string>(getInitialUnifiedStatus());
  const [isSentToManager, setIsSentToManager] = useState<boolean>(() => {
    return managerService.isOrderSentToManager(order);
  });
  const [managerSentLoading, setManagerSentLoading] = useState(false);

  const handleUnifiedStatusChange = (val: string) => {
    setUnifiedStatus(val);
    if (val === 'Delivered') {
      setOrderStatus('Delivered');
      setDeliveryStatus('Delivered');
      setPaymentStatus('Paid');
    } else if (val === 'Processing') {
      setOrderStatus('Processing');
      setDeliveryStatus('Processing');
    } else if (val === 'Cancelled') {
      setOrderStatus('Cancelled');
      setDeliveryStatus('Cancelled');
    } else if (val === 'Returned') {
      setOrderStatus('Returned');
      setDeliveryStatus('Returned');
    } else {
      setOrderStatus('Pending');
      setDeliveryStatus('Pending');
      setPaymentStatus(isOrderAdvanceDeliveryPaid(order) ? 'Delivery Charge Paid' : 'Pending');
    }
  };

  const parseCourierDetails = () => {
    let initialCourier = 'Steadfast';
    let initialTrackingId = '';
    const note = parsedInitialMeta.courierNote || '';
    const track = parsedInitialMeta.trackingUrl || '';

    if (track.includes('steadfast') || note.toLowerCase().includes('steadfast')) {
      initialCourier = 'Steadfast';
      const match = track.match(/\/t\/([A-Za-z0-9_-]+)/);
      if (match) initialTrackingId = match[1];
    } else if (track.includes('pathao') || note.toLowerCase().includes('pathao')) {
      initialCourier = 'Pathao';
      const match = track.match(/consignment_id=([A-Za-z0-9_-]+)/);
      if (match) initialTrackingId = match[1];
    } else if (track.includes('redx') || note.toLowerCase().includes('redx')) {
      initialCourier = 'RedX';
      const match = track.match(/trackingId=([A-Za-z0-9_-]+)/);
      if (match) initialTrackingId = match[1];
    } else if (track.includes('paperfly') || note.toLowerCase().includes('paperfly')) {
      initialCourier = 'Paperfly';
      const match = track.match(/\/tracking\/([A-Za-z0-9_-]+)/);
      if (match) initialTrackingId = match[1];
    } else if (track.includes('ecourier') || note.toLowerCase().includes('ecourier')) {
      initialCourier = 'eCourier';
      const match = track.match(/ref=([A-Za-z0-9_-]+)/);
      if (match) initialTrackingId = match[1];
    }

    return { initialCourier, initialTrackingId };
  };

  const initialCourierData = parseCourierDetails();
  const [selectedCourier, setSelectedCourier] = useState<string>(initialCourierData.initialCourier);
  const [trackingId, setTrackingId] = useState<string>(initialCourierData.initialTrackingId);

  const generateTrackingUrl = (courierName: string, id: string) => {
    const clean = id.trim();
    if (!clean) return '';
    switch (courierName) {
      case 'Steadfast':
        return `https://steadfast.com.bd/t/${clean}`;
      case 'Pathao':
        return `https://merchant.pathao.com/tracking?consignment_id=${clean}`;
      case 'RedX':
        return `https://redx.com.bd/track-order?trackingId=${clean}`;
      case 'Paperfly':
        return `https://paperfly.com.bd/tracking/${clean}`;
      case 'eCourier':
        return `https://ecourier.com.bd/tracking?ref=${clean}`;
      default:
        return trackingUrl;
    }
  };

  const dbProfit = Number(order.reseller_profit ?? order.profit) || 0;
  const [deliveryProfit, setDeliveryProfit] = useState<number>(dbProfit);
  const [returnOption, setReturnOption] = useState<'refund' | 'charge_deducted'>('refund');
  const [refundAmount, setRefundAmount] = useState<number>(Number(order.delivery_charge) || 0);
  const [ledgerMessage, setLedgerMessage] = useState('');

  useEffect(() => {
    fetchOrderDetailsFromDb();
  }, [order.id, order.user_id]);

  const fetchOrderDetailsFromDb = async () => {
    try {
      setLoading(true);
      const { data, error: fetchError } = await supabase
        .from('order_items')
        .select(`
          id, order_id, product_id, product_name, product_image, category_name, subcategory_name, quantity, unit_price, selling_price, subtotal, wholesale_price, profit,
          products (id, name, image_url, code, sizes, colors, regular_price)
        `)
        .eq('order_id', order.id);

      if (fetchError) throw fetchError;
      if (data && data.length > 0) {
        setOrderItems(data);
        if (!dbProfit) {
          const sumProfit = data.reduce((s: number, it: any) => s + (Number(it.profit) || 0), 0);
          if (sumProfit > 0) setDeliveryProfit(sumProfit);
        }
      }

      if (!resellerProfile && order.user_id) {
        const { data: profData } = await supabase
          .from('profiles')
          .select('id, personal_name, business_name, mobile_number, whatsapp_number, email')
          .eq('id', order.user_id)
          .maybeSingle();
        if (profData) {
          setResellerProfile(profData);
        }
      }

      if (order.order_number) {
        const { data: payReqs } = await supabase
          .from('premium_video_requests')
          .select('id, user_id, payment_method, amount, sender_number, trx_id, status, created_at')
          .like('payment_method', `ORDER_PAY|${order.order_number}|%`)
          .eq('status', 'pending')
          .order('created_at', { ascending: false })
          .limit(1);
        setPendingPaymentReq(payReqs && payReqs.length > 0 ? payReqs[0] : null);
      }
    } catch (err: any) {
      console.error('Error fetching order items:', err);
      if (err.code !== 'PGRST205' && err.code !== '42P01') {
        setError('অর্ডার আইটেম লোড করতে সমস্যা হয়েছে');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyExternalPayment = async (approve: boolean) => {
    if (!pendingPaymentReq || verifyingPayment) return;
    setVerifyingPayment(true);
    setError('');
    try {
      const { error: rpcErr } = await supabase.rpc('admin_verify_order_external_payment', {
        p_request_id: pendingPaymentReq.id,
        p_approve: approve,
        p_admin_note: approve ? 'Verified by Admin' : 'Invalid TrxID / Payment Rejected'
      });
      if (rpcErr) throw rpcErr;

      const parts = String(pendingPaymentReq.payment_method || '').split('|');
      const payType = parts[2] || 'delivery_charge';
      if (approve) {
        const nextPayStatus = payType === 'delivery_charge' ? 'Delivery Charge Paid' : 'Paid';
        setPaymentStatus(nextPayStatus);
        if ((orderStatus || '').toLowerCase() === 'pending') {
          setOrderStatus('Processing');
          setDeliveryStatus('Processing');
          setUnifiedStatus('Processing');
        }
        setLedgerMessage(`✓ পেমেন্ট (TrxID: ${pendingPaymentReq.trx_id}) অ্যাপ্রুভ করা হয়েছে এবং অর্ডার স্ট্যাটাস আপডেট হয়েছে!`);
      } else {
        setPaymentStatus('Pending');
        setLedgerMessage(`পেমেন্ট রিকোয়েস্ট (TrxID: ${pendingPaymentReq.trx_id}) বাতিল করা হয়েছে।`);
      }

      setPendingPaymentReq(null);
      window.dispatchEvent(new Event('bexo_orders_updated'));
      handleSuccessCallback();
    } catch (err: any) {
      setError(err?.message || 'পেমেন্ট যাচাই করতে সমস্যা হয়েছে');
    } finally {
      setVerifyingPayment(false);
    }
  };

  const handleUpdateStatus = async () => {
    try {
      setUpdating(true);
      setError('');

      const updatedDeliveryAddress = formatOrderAddressWithNotes(
        parsedInitialMeta.cleanAddress || order.delivery_address,
        parsedInitialMeta.customerComment,
        adminNote
      );

      const finalTrackingUrl = trackingUrl.trim() || generateTrackingUrl(selectedCourier, trackingId);
      const combinedCourierNote = [
        selectedCourier ? `[কুরিয়ার: ${selectedCourier}]` : '',
        trackingId.trim() ? `[কনসাইনমেন্ট আইডি: ${trackingId.trim()}]` : '',
        courierNote.trim()
      ].filter(Boolean).join(' ');

      let currentTimeline = [...timeline];
      if (orderStatus !== order.order_status) {
        currentTimeline.unshift({
          id: `tl-status-${Date.now()}`,
          time: formatBexoBDTimelineDate(new Date()),
          rawTime: new Date().toISOString(),
          author: 'Admin',
          text: `স্ট্যাটাস পরিবর্তন: ${order.order_status || 'Pending'} → ${orderStatus} ${selectedCourier && trackingId ? `(${selectedCourier} #${trackingId})` : ''}`
        });
      }

      const serializedNotes = serializeOrderNotes({
        customerComment: parsedInitialMeta.customerComment,
        adminNote: adminNote.trim(),
        trackingUrl: finalTrackingUrl,
        courierNote: combinedCourierNote || courierNote.trim(),
        timeline: currentTimeline
      });

      const updatePayload: Record<string, any> = {
        order_status: orderStatus,
        payment_status: paymentStatus,
        delivery_status: deliveryStatus,
        delivery_address: updatedDeliveryAddress,
        notes: serializedNotes || null
      };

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
      
      if ((orderStatus === 'Delivered' || deliveryStatus === 'Delivered') && order.order_status !== 'Delivered') {
        const trx = await walletLedgerService.recordOrderDelivery(order, deliveryProfit);
        if (trx) {
          setLedgerMessage(`✓ রিসেলারের ব্যালেন্সে ৳${trx.amount} প্রফিট ক্রেডিট সফল হয়েছে!`);
          try {
            const { passiveIncomeService } = await import('../../../lib/passiveIncomeService');
            await passiveIncomeService.processOrderCommissions({ ...order, order_status: 'Delivered' });
          } catch (piErr) {
            console.error('Passive Income processing failed:', piErr);
          }
        }
      } else if ((orderStatus === 'Returned' || deliveryStatus === 'Returned') && order.order_status !== 'Returned') {
        if (returnOption === 'refund') {
          const trx = await walletLedgerService.recordOrderReturnRefund(order, refundAmount);
          if (trx) {
            setLedgerMessage(`✓ রিসেলারের ব্যালেন্সে ডেলিভারি চার্জ রিফান্ড ৳${refundAmount} সফলভাবে যোগ হয়েছে!`);
          }
        } else {
          await walletLedgerService.recordOrderReturnCharge(order, 0);
          setLedgerMessage(`✓ রিসেলারের স্টেটমেন্টে রিটার্ন (চার্জ কর্তন) রেকর্ড করা হয়েছে!`);
        }
      }

      window.dispatchEvent(new Event('bexo_order_placed'));
      window.dispatchEvent(new Event('bexo_orders_updated'));
      window.dispatchEvent(new Event('bexo_wallet_updated'));
      handleSuccessCallback();
      onClose();
    } catch (err: any) {
      console.error('Error updating order:', err);
      setError(err.message || 'Failed to update order status');
    } finally {
      setUpdating(false);
    }
  };

  const isAdvancePaid = isOrderAdvanceDeliveryPaid({
    ...order,
    payment_status: paymentStatus
  });
  const isFullPaid = (paymentStatus || '').toLowerCase() === 'paid';

  const totalItemsCount = Number(order.total_items) || orderItems.reduce((s, it) => s + (Number(it.quantity) || 1), 0) || 1;
  const productSubtotal = Number(order.product_subtotal) || orderItems.reduce((s, it) => s + ((Number(it.unit_price || it.selling_price) || 0) * (Number(it.quantity) || 1)), 0);
  const deliveryCharge = Number(order.delivery_charge) || 0;
  const resellerProfitTotal = Number(order.profit ?? order.reseller_profit) || orderItems.reduce((s, it) => s + (Number(it.profit) || 0), 0);
  const wholesaleSubtotal = Number(order.wholesale_subtotal) || orderItems.reduce((s, it) => s + ((Number(it.wholesale_price) || 0) * (Number(it.quantity) || 1)), 0) || Math.max(0, productSubtotal - resellerProfitTotal);
  const codCollectionAmount = isFullPaid ? 0 : (isAdvancePaid ? productSubtotal : (productSubtotal + deliveryCharge));

  const customerComment = parsedInitialAddr.customerComment;
  const cleanAddress = parsedInitialAddr.cleanAddress || order.delivery_address || 'N/A';

  return (
    <div className="fixed inset-0 bg-zinc-950/50 z-[100] flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 w-full max-w-4xl rounded-xl shadow-sm overflow-hidden flex flex-col max-h-[92vh]">

        {/* Header */}
        <div className="flex items-center justify-between p-5 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 shrink-0">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-base sm:text-lg font-bold text-zinc-900 dark:text-zinc-100">অর্ডার ও প্রোডাক্টের বিস্তারিত তথ্য</h2>
              {isFullPaid ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/60">
                  <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>সম্পূর্ণ পেইড (Full Paid)</span>
                </span>
              ) : isAdvancePaid ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/60">
                  <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>ডেলিভারি চার্জ অগ্রিম পরিশোধিত (৳{toBengaliNumber(deliveryCharge)})</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-semibold bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-900/60">
                  <Clock className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>ডেলিভারি চার্জ অগ্রিম দেয়নি (COD-তে যুক্ত)</span>
                </span>
              )}
            </div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 font-mono tabular-nums">
              অর্ডার নং: #{order.order_number} · তারিখ: {new Date(order.created_at || Date.now()).toLocaleString('bn-BD')}
            </p>
          </div>
          <GlassButton
            onClick={onClose}
            className="p-2 hover:bg-zinc-200 dark:hover:bg-zinc-800 rounded-[8px] transition-colors text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200 cursor-pointer"
           tint={0.5}>
            <X className="w-5 h-5" strokeWidth={1.5} />
          </GlassButton>
        </div>

        {/* Content */}
        <div className="p-5 overflow-y-auto flex-1 space-y-5">

          {error && (
            <div className="p-3.5 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 rounded-xl flex items-start gap-3">
              <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" strokeWidth={1.5} />
              <div>
                <h3 className="text-rose-700 dark:text-rose-300 font-semibold text-xs">ত্রুটি</h3>
                <p className="text-rose-600 dark:text-rose-400 text-xs mt-0.5">{error}</p>
              </div>
            </div>
          )}

          {ledgerMessage && (
            <div className="p-3.5 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60 rounded-xl text-emerald-800 dark:text-emerald-300 text-xs font-semibold">
              {ledgerMessage}
            </div>
          )}

          {pendingPaymentReq && (
            <div className="p-4 bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/60 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1 text-xs">
                <div className="font-semibold text-[#104b98] dark:text-blue-300 flex items-center gap-1.5">
                  <CreditCard className="w-4 h-4" strokeWidth={1.5} />
                  <span>অর্ডার অনলাইন পেমেন্ট যাচাইকরণ অপেক্ষমাণ</span>
                </div>
                <p className="text-zinc-700 dark:text-zinc-300 tabular-nums">
                  মাধ্যম: <strong>{String(pendingPaymentReq.payment_method || '').split('|')[3] || 'MFS'}</strong> ·
                  পরিমাণ: <strong>৳{toBengaliNumber(Number(pendingPaymentReq.amount) || 0)}</strong> ·
                  প্রেরক: <span className="font-mono font-semibold">{pendingPaymentReq.sender_number || 'N/A'}</span> ·
                  TrxID: <span className="font-mono font-semibold">{pendingPaymentReq.trx_id || 'N/A'}</span>
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <GlassButton
                  type="button"
                  disabled={verifyingPayment}
                  onClick={() => handleVerifyExternalPayment(true)}
                  className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-[10px] text-xs font-semibold cursor-pointer disabled:opacity-50"
                 material="tinted" tint={0.5}>
                  {verifyingPayment ? 'প্রসেসিং...' : 'পেমেন্ট অ্যাপ্রুভ করুন'}
                </GlassButton>
                <GlassButton
                  type="button"
                  disabled={verifyingPayment}
                  onClick={() => handleVerifyExternalPayment(false)}
                  className="px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-[10px] text-xs font-semibold cursor-pointer disabled:opacity-50"
                 material="tinted" tint={0.5}>
                  বাতিল করুন
                </GlassButton>
              </div>
            </div>
          )}

          {/* 1. Advance Delivery Charge & Comments Banner */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className={`p-4 rounded-xl border ${
              isAdvancePaid
                ? 'bg-emerald-50/70 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-900/60'
                : 'bg-amber-50/70 dark:bg-amber-950/20 border-amber-200 dark:border-amber-900/60'
            }`}>
              <div className="text-xs font-semibold uppercase tracking-wider text-zinc-600 dark:text-zinc-400 mb-1 flex items-center gap-1.5">
                <Truck className="w-4 h-4 text-[#c2410c]" strokeWidth={1.5} />
                <span>ডেলিভারি চার্জ অগ্রিম পেমেন্ট স্ট্যাটাস</span>
              </div>
              {isAdvancePaid ? (
                <div className="space-y-1">
                  <div className="text-sm font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                    <span>হ্যাঁ — ডেলিভারি চার্জ অগ্রিম পরিশোধিত (৳{toBengaliNumber(deliveryCharge)})</span>
                  </div>
                  <p className="text-xs text-zinc-600 dark:text-zinc-400">
                    কাস্টমারের কাছ থেকে ডেলিভারির সময় শুধু প্রোডাক্টের মূল্য (৳{toBengaliNumber(codCollectionAmount)}) নেওয়া হবে।
                  </p>
                </div>
              ) : (
                <div className="space-y-1">
                  <div className="text-sm font-semibold text-amber-900 dark:text-amber-300 flex items-center gap-1.5">
                    <Clock className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                    <span>না — ডেলিভারি চার্জ অগ্রিম দেওয়া হয়নি</span>
                  </div>
                  <p className="text-xs text-zinc-600 dark:text-zinc-400">
                    কাস্টমারের কাছ থেকে প্রোডাক্টের দাম ও ডেলিভারি চার্জ একসাথে ক্যাশ অন ডেলিভারিতে (মোট ৳{toBengaliNumber(codCollectionAmount)}) আদায় করতে হবে।
                  </p>
                </div>
              )}
            </div>

            <div className="p-4 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex flex-col justify-between">
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-zinc-700 dark:text-zinc-300 mb-1.5 flex items-center gap-1.5">
                  <MessageSquare className="w-4 h-4 text-amber-600" strokeWidth={1.5} />
                  <span>কমেন্টস / নির্দেশনা</span>
                </div>
                {customerComment ? (
                  <div className="p-3 rounded-[10px] bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 text-xs font-medium text-amber-900 dark:text-amber-300 leading-relaxed">
                    {customerComment}
                  </div>
                ) : (
                  <div className="p-3 rounded-[10px] bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-500 dark:text-zinc-400">
                    কোনো অতিরিক্ত বিশেষ নির্দেশাবলী উল্লেখ করা হয়নি।
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* 2. Customer, Delivery & Reseller Info Grid */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 space-y-3">
              <h3 className="text-xs font-semibold text-zinc-800 dark:text-zinc-200 uppercase tracking-wider flex items-center gap-2 border-b border-zinc-200 dark:border-zinc-800 pb-2.5">
                <User className="w-4 h-4 text-[#c2410c]" strokeWidth={1.5} />
                <span>কাস্টমারের তথ্য</span>
              </h3>
              <div className="space-y-2 text-xs">
                <div>
                  <div className="text-zinc-400 mb-0.5">কাস্টমারের নাম:</div>
                  <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{order.customer_name || 'N/A'}</div>
                </div>
                <div>
                  <div className="text-zinc-400 mb-0.5">মোবাইল নম্বর:</div>
                  <div className="text-sm font-semibold text-[#c2410c] dark:text-orange-400 font-mono flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5" strokeWidth={1.5} />
                    <a href={`tel:${order.customer_phone}`} className="hover:underline">{order.customer_phone || 'N/A'}</a>
                  </div>
                </div>
                {order.customer_email && (
                  <div>
                    <div className="text-zinc-400 mb-0.5">ইমেইল ঠিকানা:</div>
                    <div className="text-xs font-semibold text-[#104b98] dark:text-blue-400 font-mono flex items-center gap-1.5">
                      <Mail className="w-3.5 h-3.5" strokeWidth={1.5} />
                      <a href={`mailto:${order.customer_email}`} className="hover:underline">{order.customer_email}</a>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 space-y-3">
              <h3 className="text-xs font-semibold text-zinc-800 dark:text-zinc-200 uppercase tracking-wider flex items-center gap-2 border-b border-zinc-200 dark:border-zinc-800 pb-2.5">
                <MapPin className="w-4 h-4 text-emerald-600" strokeWidth={1.5} />
                <span>ডেলিভারি ঠিকানা</span>
              </h3>
              <div className="space-y-2 text-xs">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <div className="text-zinc-400 mb-0.5">জেলা:</div>
                    <div className="font-semibold text-zinc-900 dark:text-zinc-100">{order.delivery_district || 'N/A'}</div>
                  </div>
                  <div>
                    <div className="text-zinc-400 mb-0.5">থানা / এরিয়া:</div>
                    <div className="font-semibold text-zinc-900 dark:text-zinc-100">{order.delivery_area || 'N/A'}</div>
                  </div>
                </div>
                <div>
                  <div className="text-zinc-400 mb-0.5">সম্পূর্ণ ঠিকানা:</div>
                  <div className="text-zinc-700 dark:text-zinc-300 font-medium leading-relaxed bg-white dark:bg-zinc-950 p-2.5 rounded-[10px] border border-zinc-200 dark:border-zinc-800">
                    {cleanAddress}
                  </div>
                </div>
              </div>
            </div>

            <div className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 space-y-3">
              <h3 className="text-xs font-semibold text-zinc-800 dark:text-zinc-200 uppercase tracking-wider flex items-center gap-2 border-b border-zinc-200 dark:border-zinc-800 pb-2.5">
                <Store className="w-4 h-4 text-[#104b98]" strokeWidth={1.5} />
                <span>রিসেলার / শপ তথ্য</span>
              </h3>
              <div className="space-y-2 text-xs">
                <div>
                  <div className="text-zinc-400 mb-0.5">শপ / বিজনেস নাম:</div>
                  <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{resellerProfile?.business_name || 'রিসেলার শপ'}</div>
                </div>
                <div>
                  <div className="text-zinc-400 mb-0.5">রিসেলারের নাম:</div>
                  <div className="text-zinc-800 dark:text-zinc-200 font-medium">{resellerProfile?.personal_name || 'N/A'}</div>
                </div>
              </div>
            </div>
          </div>

          {/* 3. Products List */}
          <div className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800 pb-3">
              <h3 className="text-xs font-semibold text-zinc-800 dark:text-zinc-200 uppercase tracking-wider flex items-center gap-2">
                <Package className="w-4 h-4 text-[#c2410c]" strokeWidth={1.5} />
                <span>প্রোডাক্টের ডিটেইলস</span>
              </h3>
              <span className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 tabular-nums">
                মোট আইটেম: {toBengaliNumber(totalItemsCount)} টি
              </span>
            </div>

            {loading ? (
              <div className="py-8 text-center text-zinc-400 text-xs flex items-center justify-center gap-2">
                <RefreshCw className="w-4 h-4 animate-spin" strokeWidth={1.5} /> ডাটাবেজ থেকে লোড হচ্ছে...
              </div>
            ) : orderItems.length === 0 ? (
              <div className="p-4 bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-center text-zinc-400 text-xs">
                আইটেম লোড করা যায়নি।
              </div>
            ) : (
              <div className="space-y-2.5">
                {orderItems.map((item, idx) => {
                  const joinedProd = Array.isArray(item.products) ? item.products[0] : item.products;
                  const variant = parseItemVariantDetails(item.category_name, item.subcategory_name, joinedProd);
                  const qty = Number(item.quantity) || 1;
                  const unitSelling = Number(item.unit_price || item.selling_price || joinedProd?.regular_price) || 0;
                  const itemSubtotal = Number(item.subtotal) || (unitSelling * qty);

                  return (
                    <div key={item.id || idx} className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-3 bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl">
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="w-14 h-14 bg-zinc-100 dark:bg-zinc-900 rounded-[8px] overflow-hidden shrink-0 border border-zinc-200 dark:border-zinc-800">
                          {(item.product_image || joinedProd?.image_url) ? (
                            <img src={getThumbnailProductImageUrl(item.product_image || joinedProd?.image_url, 160)} alt="" width={56} height={56} loading="lazy" decoding="async" className="w-full h-full object-cover" />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-zinc-400">
                              <Package className="w-6 h-6" strokeWidth={1.5} />
                            </div>
                          )}
                        </div>
                        <div className="space-y-1 min-w-0">
                          <h4 className="font-semibold text-zinc-900 dark:text-zinc-100 text-xs">{item.product_name || joinedProd?.name}</h4>
                          <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                            {variant.code && <span className="px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 font-mono">#{variant.code}</span>}
                            {variant.size && <span className="px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 font-semibold">সাইজ: {variant.size}</span>}
                            {variant.color && <span className="px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 font-semibold">কালার: {variant.color}</span>}
                          </div>
                        </div>
                      </div>

                      <div className="sm:text-right shrink-0 bg-zinc-50 dark:bg-zinc-900 p-2.5 rounded-[8px] border border-zinc-200 dark:border-zinc-800 text-xs tabular-nums">
                        <div className="text-zinc-800 dark:text-zinc-200 font-semibold">
                          বিক্রয় দর: ৳{toBengaliNumber(unitSelling)} × {toBengaliNumber(qty)} = ৳{toBengaliNumber(itemSubtotal)}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 4. Financial Calculations */}
          <div className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-4">
            <h3 className="text-xs font-semibold text-zinc-800 dark:text-zinc-200 uppercase tracking-wider flex items-center gap-2 mb-3.5 border-b border-zinc-200 dark:border-zinc-800 pb-2.5">
              <CreditCard className="w-4 h-4 text-[#104b98]" strokeWidth={1.5} />
              <span>অর্ডারের হিসাব-নিকাশ</span>
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs tabular-nums">
              <div className="space-y-2 bg-white dark:bg-zinc-950 p-4 rounded-[10px] border border-zinc-200 dark:border-zinc-800">
                <div className="flex justify-between text-zinc-500 dark:text-zinc-400">
                  <span>সর্বমোট পাইকারি মূল্য:</span>
                  <span className="font-semibold text-zinc-800 dark:text-zinc-200 font-mono">৳{toBengaliNumber(wholesaleSubtotal)}</span>
                </div>
                <div className="flex justify-between text-zinc-500 dark:text-zinc-400">
                  <span>সর্বমোট বিক্রয় মূল্য:</span>
                  <span className="font-semibold text-zinc-800 dark:text-zinc-200 font-mono">৳{toBengaliNumber(productSubtotal)}</span>
                </div>
                <div className="flex justify-between text-emerald-700 dark:text-emerald-400 font-semibold pt-2 border-t border-zinc-200 dark:border-zinc-800">
                  <span>রিসেলারের প্রফিট:</span>
                  <span className="font-mono text-sm">+৳{toBengaliNumber(resellerProfitTotal)}</span>
                </div>
              </div>

              <div className="space-y-2 bg-white dark:bg-zinc-950 p-4 rounded-[10px] border border-zinc-200 dark:border-zinc-800">
                <div className="flex justify-between text-zinc-500 dark:text-zinc-400">
                  <span>কুরিয়ার চার্জ:</span>
                  <span className="font-semibold font-mono text-zinc-800 dark:text-zinc-200">৳{toBengaliNumber(deliveryCharge)}</span>
                </div>
                <div className="flex justify-between text-zinc-900 dark:text-zinc-100 font-semibold pt-2 border-t border-zinc-200 dark:border-zinc-800">
                  <span>ক্যাশ কালেকশন (COD):</span>
                  <span className="font-bold text-[#c2410c] dark:text-orange-400 text-base font-mono">
                    ৳{toBengaliNumber(codCollectionAmount)}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* 5. Courier & Live Tracking Management */}
          <div className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800 pb-3">
              <h3 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 uppercase tracking-wider flex items-center gap-2">
                <Truck className="w-4 h-4 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />
                <span>কুরিয়ার ও লাইভ ট্র্যাকিং কনফিগারেশন</span>
              </h3>
              {trackingUrl && (
                <a
                  href={trackingUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white dark:bg-[#111113] hover:bg-zinc-100 dark:hover:bg-zinc-800 text-[#c2410c] dark:text-orange-400 border border-zinc-200 dark:border-zinc-700 rounded-[8px] text-xs font-medium transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>ট্র্যাকিং পেজ টেস্ট করুন</span>
                </a>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                  কুরিয়ার সার্ভিস
                </label>
                <select
                  value={selectedCourier}
                  onChange={(e) => {
                    const c = e.target.value;
                    setSelectedCourier(c);
                    if (trackingId) {
                      setTrackingUrl(generateTrackingUrl(c, trackingId));
                    }
                  }}
                  className="w-full h-9 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-xs font-medium text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                >
                  <option value="Steadfast">Steadfast Courier (স্টেডফাস্ট)</option>
                  <option value="Pathao">Pathao Courier (পাঠাও)</option>
                  <option value="RedX">RedX (রেডএক্স)</option>
                  <option value="Paperfly">Paperfly (পেপারফ্লাই)</option>
                  <option value="eCourier">eCourier (ই-কুরিয়ার)</option>
                  <option value="Sundarban">Sundarban Courier (সুন্দরবন)</option>
                  <option value="SA Paribahan">SA Paribahan (এস এ পরিবহন)</option>
                  <option value="Other">অন্যান্য (Other)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                  কনসাইনমেন্ট / ট্র্যাকিং কোড
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="যেমন: SF28394821"
                    value={trackingId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setTrackingId(id);
                      if (id) {
                        setTrackingUrl(generateTrackingUrl(selectedCourier, id));
                      }
                    }}
                    className="flex-1 h-9 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-xs font-mono text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                  />
                  <GlassButton
                    type="button"
                    onClick={() => {
                      if (trackingId) {
                        setTrackingUrl(generateTrackingUrl(selectedCourier, trackingId));
                      }
                    }}
                    className="h-9 px-3 bg-white dark:bg-[#111113] hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 rounded-[10px] text-xs font-medium whitespace-nowrap cursor-pointer transition-colors"
                    title="ট্র্যাকিং লিংক তৈরি"
                   material="tinted" tint={0.5}>
                    লিংক বানান
                  </GlassButton>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                  ট্র্যাকিং URL (গ্রাহক ও রিসেলার দেখবে)
                </label>
                <input
                  type="url"
                  placeholder="https://steadfast.com.bd/t/..."
                  value={trackingUrl}
                  onChange={(e) => setTrackingUrl(e.target.value)}
                  className="w-full h-9 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-xs font-mono text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                কুরিয়ার ডেলিভারি নোট / রাইডারদের জন্য নির্দেশনা
              </label>
              <input
                type="text"
                placeholder="যেমন: জরুরি ডেলিভারি, পার্সেল ডেলিভারির পূর্বে কাস্টমারকে কল দিন..."
                value={courierNote}
                onChange={(e) => setCourierNote(e.target.value)}
                className="w-full h-9 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
              />
            </div>
          </div>

          {/* 6. Timeline & Order History */}
          <div className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800 pb-3">
              <h3 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 uppercase tracking-wider flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#104b98] dark:text-blue-400" strokeWidth={1.5} />
                <span>টাইমলাইন ও লাইভ নির্দেশনা (Order Timeline)</span>
              </h3>
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400 font-medium tabular-nums">
                মোট আপডেট: {toBengaliNumber(timeline.length)} টি
              </span>
            </div>

            {/* Quick Add Timeline Event */}
            <div className="flex flex-col sm:flex-row gap-2">
              <select
                value={instructionAuthor}
                onChange={(e) => setInstructionAuthor(e.target.value as any)}
                className="h-9 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-xs font-medium text-zinc-800 dark:text-zinc-200 focus:outline-none focus:border-[#c2410c] shrink-0"
              >
                <option value="Admin">অ্যাডমিন নোট (Admin)</option>
                <option value="Courier">কুরিয়ার আপডেট (Courier)</option>
                <option value="Seller">সেলার নোট (Seller)</option>
              </select>
              <input
                type="text"
                placeholder="টাইমলাইনে নতুন তথ্য যোগ করুন (যেমন: কুরিয়ারে পার্সেল জমা দেওয়া হয়েছে)..."
                value={newInstructionText}
                onChange={(e) => setNewInstructionText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddInstruction();
                  }
                }}
                className="flex-1 h-9 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
              />
              <GlassButton
                type="button"
                onClick={() => handleAddInstruction()}
                className="h-9 px-4 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer shrink-0"
               material="tinted" tint={0.5}>
                <Send className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span>যোগ করুন</span>
              </GlassButton>
            </div>

            {/* Timeline Events List */}
            {timeline.length > 0 ? (
              <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                {timeline.map((evt) => (
                  <div
                    key={evt.id}
                    className="flex items-start justify-between gap-3 p-3 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className={`px-2 py-0.5 rounded-md text-[10px] font-semibold ${
                          evt.author === 'Admin'
                            ? 'bg-orange-50 dark:bg-orange-950/50 text-[#c2410c] dark:text-orange-400 border border-orange-200/80 dark:border-orange-900/60'
                            : evt.author === 'Courier'
                            ? 'bg-blue-50 dark:bg-blue-950/50 text-[#104b98] dark:text-blue-400 border border-blue-200/80 dark:border-blue-900/60'
                            : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 border border-emerald-200/80 dark:border-emerald-900/60'
                        }`}>
                          {evt.author}
                        </span>
                        <span className="text-[10px] text-zinc-400 dark:text-zinc-500 font-mono tabular-nums">{evt.time}</span>
                      </div>
                      <p className="text-zinc-800 dark:text-zinc-200 font-medium">{evt.text}</p>
                    </div>
                    <GlassButton
                      type="button"
                      onClick={() => handleRemoveInstruction(evt.id)}
                      className="p-1 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 rounded-[8px] transition-colors cursor-pointer"
                      title="মুছে ফেলুন"
                     tint={0.5}>
                      <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                    </GlassButton>
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-3 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-center text-zinc-400 dark:text-zinc-500 text-xs">
                এখনো কোনো টাইমলাইন এন্ট্রি যুক্ত করা হয়নি।
              </div>
            )}
          </div>

          {/* 7. Status Control & Save */}
          <div className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 sm:p-5 space-y-4">
            <h3 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 uppercase tracking-wider flex items-center gap-2">
              <RefreshCw className="w-4 h-4 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />
              <span>স্ট্যাটাস পরিবর্তন ও অর্ডার সেটেলমেন্ট</span>
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                  স্ট্যাটাস নির্বাচন
                </label>
                <select
                  value={unifiedStatus}
                  onChange={(e) => handleUnifiedStatusChange(e.target.value)}
                  className="w-full h-9 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-xs font-medium text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                >
                  <option value="Pending">পেন্ডিং (Pending)</option>
                  <option value="Processing">প্রসেসিং (Processing)</option>
                  <option value="Delivered">কমপ্লিট (Delivered)</option>
                  <option value="Cancelled">ক্যানসেল (Cancelled)</option>
                  <option value="Returned">রিটার্ন (Returned)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                  অভ্যন্তরীণ অ্যাডমিন নোট
                </label>
                <input
                  type="text"
                  placeholder="যেমন: বিশেষ নির্দেশিকা বা ইনভয়েস নোট..."
                  value={adminNote}
                  onChange={(e) => setAdminNote(e.target.value)}
                  className="w-full h-9 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                />
              </div>
            </div>

            {/* Conditional Helpers for Delivered & Returned */}
            {unifiedStatus === 'Delivered' && (
              <div className="p-3.5 bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60 rounded-[10px] text-xs space-y-1">
                <div className="font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" strokeWidth={1.5} />
                  <span>রিসেলার প্রফিট অটো ক্রেডিট:</span>
                </div>
                <p className="text-emerald-700 dark:text-emerald-400 tabular-nums">
                  সেভ বাটনে চাপ দিলে রিসেলারের ওয়ালেটে ৳{toBengaliNumber(deliveryProfit)} টাকা স্বয়ংক্রিয়ভাবে জমা হবে এবং অর্ডার ডেলিভার্ড হিস্ট্রিতে রেকর্ড হবে।
                </p>
              </div>
            )}

            {unifiedStatus === 'Returned' && (
              <div className="p-3.5 bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 rounded-[10px] text-xs space-y-2">
                <div className="font-semibold text-rose-800 dark:text-rose-300 flex items-center gap-1.5">
                  <RotateCcw className="w-4 h-4" strokeWidth={1.5} />
                  <span>অর্ডার রিটার্ন নীতি ও চার্জ হ্যান্ডলিং:</span>
                </div>
                <div className="flex flex-wrap gap-4 pt-1">
                  <label className="flex items-center gap-2 cursor-pointer font-medium text-zinc-800 dark:text-zinc-200 tabular-nums">
                    <input
                      type="radio"
                      name="returnOption"
                      checked={returnOption === 'refund'}
                      onChange={() => setReturnOption('refund')}
                      className="accent-[#c2410c]"
                    />
                    <span>ডেলিভারি চার্জ রিসেলারকে রিফান্ড করুন (৳{toBengaliNumber(refundAmount)})</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer font-medium text-zinc-800 dark:text-zinc-200">
                    <input
                      type="radio"
                      name="returnOption"
                      checked={returnOption === 'charge_deducted'}
                      onChange={() => setReturnOption('charge_deducted')}
                      className="accent-[#c2410c]"
                    />
                    <span>ডেলিভারি চার্জ কর্তন রাখুন (নো রিফান্ড)</span>
                  </label>
                </div>
              </div>
            )}

            <div className="pt-3 flex justify-end gap-2 border-t border-zinc-200 dark:border-zinc-800">
              <GlassButton
                type="button"
                onClick={onClose}
                className="h-9 px-4 bg-white dark:bg-[#111113] hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 rounded-[10px] text-xs font-medium transition-colors cursor-pointer"
               material="tinted" tint={0.5}>
                বন্ধ করুন
              </GlassButton>
              <GlassButton
                type="button"
                onClick={handleUpdateStatus}
                disabled={updating}
                className="h-9 px-5 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] text-xs font-medium transition-colors disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
               material="tinted" tint={0.5}>
                {updating ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
                    <span>আপডেট হচ্ছে...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle className="w-3.5 h-3.5" strokeWidth={1.5} />
                    <span>সেভ ও আপডেট করুন</span>
                  </>
                )}
              </GlassButton>
            </div>
          </div>

        </div>
      </div>
    </div>
  );
}
