import React, { useState, useEffect } from 'react';
import {
  FileText,
  Copy,
  Check,
  Calendar,
  Wallet,
  Pencil,
  Trash2,
  MapPin,
  Phone,
  User,
  Truck,
  X,
  AlertTriangle,
  Loader2,
  ShieldAlert,
} from 'lucide-react';
import {
  canResellerModifyOrder,
  computeOrderCodAmount,
  computeOrderPaidAmount,
  formatFullCustomerAddress,
  getMinimumAllowedCod,
  isOrderFullPaid,
  normalizeBangladeshiPhone,
  updateResellerOrderDetails,
  type ResellerOrderLike,
} from '../../lib/resellerOrderActionsService';
import { GlassButton } from '@/components/liquid-glass';

interface UserOrderInvoiceSectionProps {
  order: ResellerOrderLike & {
    createdAt?: string;
    rawCreatedAt?: string;
    paymentMethod?: string;
  };
  userId: string;
  shopName: string;
  shopAddress: string;
  onOrderEdited: (updated: {
    customerName: string;
    customerPhone: string;
    deliveryAddress: string;
    totalAmount: number;
  }) => Promise<void> | void;
  onRequestCancel: (order: any) => void;
  onStatusConflictRefresh: () => Promise<void> | void;
  onNotify: (message: string, isError?: boolean) => void;
}

function formatInvoiceDateTimeDisplay(isoOrText?: string | null): string {
  if (!isoOrText) return '-';
  const d = new Date(isoOrText);
  if (Number.isNaN(d.getTime())) return String(isoOrText);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hours = String(d.getHours()).padStart(2, '0');
  const mins = String(d.getMinutes()).padStart(2, '0');
  const secs = String(d.getSeconds()).padStart(2, '0');
  return `${year}-${month}-${day} ${hours}:${mins}:${secs}`;
}

function getHeaderStatusDisplay(order: ResellerOrderLike): {
  label: string;
  labelBn: string;
  pillClass: string;
} {
  const rawOs = String(order.rawOrderStatus || '').toUpperCase().trim();
  const rawDs = String(order.rawDeliveryStatus || '').toUpperCase().trim();
  const norm = String(order.status || 'pending').toLowerCase().trim();

  if (norm === 'cancelled' || rawOs.includes('CANCEL') || rawDs.includes('CANCEL')) {
    return {
      label: 'CANCELLED',
      labelBn: 'ক্যানসেল',
      pillClass:
        'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800',
    };
  }
  if (norm === 'returned' || rawOs.includes('RETURN') || rawDs.includes('RETURN')) {
    return {
      label: 'RETURNED',
      labelBn: 'রিটার্ন',
      pillClass:
        'bg-purple-50 dark:bg-purple-950/50 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800',
    };
  }
  if (norm === 'delivered' || rawOs.includes('DELIVER') || rawDs.includes('DELIVER') || rawOs.includes('COMPLETE')) {
    return {
      label: 'DELIVERED',
      labelBn: 'ডেলিভারড',
      pillClass:
        'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
    };
  }
  if (norm === 'shipped' || rawOs.includes('SHIP') || rawDs.includes('SHIP') || rawOs.includes('TRANSIT')) {
    return {
      label: 'SHIPPED',
      labelBn: 'শিপড',
      pillClass:
        'bg-cyan-50 dark:bg-cyan-950/50 text-cyan-700 dark:text-cyan-300 border-cyan-200 dark:border-cyan-800',
    };
  }
  if (rawOs.includes('CONFIRM') || rawDs.includes('CONFIRM') || rawOs.includes('ACCEPT') || rawDs.includes('ACCEPT')) {
    return {
      label: rawOs || 'CONFIRMED',
      labelBn: 'কনফার্মড',
      pillClass:
        'bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800',
    };
  }
  if (norm === 'processing' || rawOs === 'PROCESSING' || rawDs === 'PROCESSING') {
    return {
      label: 'PROCESSING',
      labelBn: 'প্রসেসিং',
      pillClass:
        'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
    };
  }
  return {
    label: 'PENDING',
    labelBn: 'পেন্ডিং',
    pillClass:
      'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800',
  };
}

export default function UserOrderInvoiceSection({
  order,
  userId,
  shopName,
  shopAddress,
  onOrderEdited,
  onRequestCancel,
  onStatusConflictRefresh,
  onNotify,
}: UserOrderInvoiceSectionProps) {
  const [copiedId, setCopiedId] = useState(false);

  // Edit modal state
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editAddress, setEditAddress] = useState('');
  const [editCod, setEditCod] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  const isModifiable = canResellerModifyOrder(order);
  const paidAmount = computeOrderPaidAmount(order);
  const codAmount = computeOrderCodAmount(order);
  const minCod = getMinimumAllowedCod(order);
  const fullPaid = isOrderFullPaid(order);
  const fullCustomerAddress = formatFullCustomerAddress(order);
  const formattedDateTime = formatInvoiceDateTimeDisplay(order.rawCreatedAt || order.createdAt);
  const statusMeta = getHeaderStatusDisplay(order);

  const resolvedShopName = (shopName || '').trim() || 'অনলাইন শপ';
  const resolvedShopAddress = (shopAddress || '').trim() || 'ঠিকানা যুক্ত করা হয়নি';

  // Close edit modal immediately if real-time order update moves status past Processing
  useEffect(() => {
    if (!isModifiable && isEditOpen) {
      setIsEditOpen(false);
    }
  }, [isModifiable, isEditOpen]);

  const handleCopyOrderId = () => {
    if (!order.orderNumber) return;
    navigator.clipboard.writeText(order.orderNumber);
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 1800);
  };

  const openEditModal = () => {
    if (!canResellerModifyOrder(order)) {
      onNotify('অর্ডারটি ইতিমধ্যে পরবর্তী ধাপে নেওয়া হয়েছে, তাই এখন আর এডিট করা যাবে না।', true);
      return;
    }
    setEditName(order.customerName || '');
    setEditPhone(order.customerPhone || '');
    setEditAddress(order.cleanAddress || order.customerAddress || '');
    setEditCod(String(codAmount));
    setEditError(null);
    setIsEditOpen(true);
  };

  const handleSubmitEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    setEditError(null);

    if (!canResellerModifyOrder(order)) {
      const msg = 'অর্ডারটি ইতিমধ্যে পরবর্তী ধাপে নেওয়া হয়েছে, তাই এখন আর এডিট করা যাবে না।';
      setEditError(msg);
      setIsEditOpen(false);
      onNotify(msg, true);
      await onStatusConflictRefresh();
      return;
    }

    const cleanName = editName.trim();
    if (cleanName.length < 2) {
      setEditError('অনুগ্রহ করে কাস্টমারের সঠিক নাম লিখুন।');
      return;
    }

    const normalizedPhone = normalizeBangladeshiPhone(editPhone);
    if (!normalizedPhone) {
      setEditError('অনুগ্রহ করে সঠিক ১১ ডিজিটের বাংলাদেশি মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।');
      return;
    }

    const cleanAddress = editAddress.trim();
    if (cleanAddress.length < 4) {
      setEditError('অনুগ্রহ করে কাস্টমারের সম্পূর্ণ ডেলিভারি ঠিকানা লিখুন।');
      return;
    }

    const parsedCod = Number(editCod);
    if (!Number.isFinite(parsedCod) || parsedCod < 0) {
      setEditError('অনুগ্রহ করে সঠিক COD টাকার পরিমাণ লিখুন।');
      return;
    }
    if (fullPaid && Math.round(parsedCod) !== 0) {
      setEditError('সম্পূর্ণ পেইড অর্ডারের COD পরিমাণ ০ টাকা হতে হবে।');
      return;
    }
    if (!fullPaid && Math.round(parsedCod) < minCod) {
      setEditError(`COD টাকার পরিমাণ ন্যূনতম ৳${minCod} এর কম হতে পারবে না।`);
      return;
    }

    setIsSavingEdit(true);
    try {
      const result = await updateResellerOrderDetails({
        order,
        userId,
        customerName: cleanName,
        customerPhone: normalizedPhone,
        deliveryAddress: cleanAddress,
        codAmount: parsedCod,
      });

      await onOrderEdited(result);
      setIsEditOpen(false);
      onNotify('অর্ডারের তথ্য সফলভাবে আপডেট করা হয়েছে!');
    } catch (err: any) {
      const msg = err?.message || 'অর্ডারের তথ্য আপডেট করতে সমস্যা হয়েছে।';
      setEditError(msg);
      if (/পরবর্তী ধাপে|অ্যাডমিন|নেওয়া হয়েছে/i.test(msg)) {
        await onStatusConflictRefresh();
      }
    } finally {
      setIsSavingEdit(false);
    }
  };

  return (
    <div className="no-print print:hidden space-y-4 max-w-2xl mx-auto">
      {/* ================= 1. TOP ORDER HEADER SUMMARY CARD ================= */}
      <div className="relative overflow-hidden bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-xs">
        <div className="h-1 w-full bg-gradient-to-r from-violet-500 via-purple-500 to-orange-400" />
        <div className="p-4 sm:p-5 space-y-3.5">
          <div className="flex items-start gap-3.5">
            {/* Left Orange Document Badge */}
            <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-[#f97316] text-white flex items-center justify-center shrink-0 shadow-xs">
              <FileText className="w-5 h-5 sm:w-6 sm:h-6" strokeWidth={1.8} />
            </div>

            {/* Right ID + Timestamp + Status */}
            <div className="flex-1 min-w-0 space-y-1.5">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-sm sm:text-base font-bold text-zinc-900 dark:text-white tracking-tight font-mono tabular-nums">
                  ORDER ID: {order.orderNumber}
                </span>
                <GlassButton
                  type="button"
                  onClick={handleCopyOrderId}
                  className="inline-flex items-center justify-center p-1 rounded-md text-violet-600 dark:text-violet-400 hover:bg-violet-50 dark:hover:bg-violet-950/50 transition-colors cursor-pointer"
                  title="অর্ডার আইডি কপি করুন"
                  aria-label="অর্ডার আইডি কপি করুন"
                 tint={0.5}>
                  {copiedId ? (
                    <Check className="w-4 h-4 text-emerald-600" strokeWidth={2} />
                  ) : (
                    <Copy className="w-4 h-4" strokeWidth={1.8} />
                  )}
                </GlassButton>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-600 dark:text-zinc-400">
                <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                  <Calendar className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400 shrink-0" strokeWidth={1.8} />
                  <span>{formattedDateTime}</span>
                </span>
                <span className="text-zinc-300 dark:text-zinc-700">|</span>
                <span
                  className={`inline-flex items-center px-2.5 py-0.5 rounded-md border text-[11px] font-bold tracking-wide uppercase ${statusMeta.pillClass}`}
                >
                  {statusMeta.label}
                </span>
              </div>
            </div>
          </div>

          {/* Bottom Action Row: PAID chip + Strict Pending/Processing-only Edit & Cancel */}
          <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 pt-1">
            <div className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#f97316] text-white text-xs sm:text-sm font-bold tabular-nums shadow-xs">
              <Wallet className="w-4 h-4 shrink-0" strokeWidth={1.8} />
              <span>PAID: {paidAmount}</span>
            </div>

            {isModifiable && (
              <>
                <GlassButton
                  type="button"
                  onClick={openEditModal}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-violet-500 dark:border-violet-600 bg-white dark:bg-zinc-900 text-violet-700 dark:text-violet-300 hover:bg-violet-50 dark:hover:bg-violet-950/40 text-xs sm:text-sm font-bold transition-colors cursor-pointer"
                 material="tinted" tint={0.5}>
                  <Pencil className="w-3.5 h-3.5" strokeWidth={1.8} />
                  <span>এডিট করুন</span>
                </GlassButton>

                <GlassButton
                  type="button"
                  onClick={() => onRequestCancel(order)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-rose-300 dark:border-rose-700 bg-white dark:bg-zinc-900 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs sm:text-sm font-bold transition-colors cursor-pointer"
                 material="tinted" tint={0.5}>
                  <Trash2 className="w-3.5 h-3.5" strokeWidth={1.8} />
                  <span>ক্যানসেল করুন</span>
                </GlassButton>
              </>
            )}
          </div>
        </div>
      </div>

      {/* ================= 2. CLEAN INVOICE CARD (VISIBLE FOR ALL STATUSES) ================= */}
      <div className="relative overflow-hidden bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-xs text-left">
        {/* Decorative Corner Pastels */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-6 -left-6 w-44 h-28 rounded-br-[90px] bg-violet-100/80 dark:bg-violet-950/35"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-6 -right-6 w-44 h-28 rounded-bl-[90px] bg-orange-100/85 dark:bg-orange-950/30"
        />

        <div className="relative z-10 px-5 pt-7 pb-6 sm:px-7">
          {/* Centered INVOICE Pill Header with Flank Lines */}
          <div className="flex items-center justify-center gap-4 mb-5">
            <span className="h-[2px] w-7 bg-violet-600 dark:bg-violet-400 rounded-full" />
            <span className="inline-flex items-center justify-center px-7 py-2 rounded-xl bg-violet-600 text-white text-sm sm:text-base font-bold tracking-widest uppercase shadow-xs">
              INVOICE
            </span>
            <span className="h-[2px] w-7 bg-violet-600 dark:bg-violet-400 rounded-full" />
          </div>

          {/* Shop Name & Shop Address from Reseller Profile */}
          <div className="text-center space-y-1.5 mb-5">
            <h3 className="text-lg sm:text-xl font-bold text-zinc-900 dark:text-white tracking-tight">
              {resolvedShopName}
            </h3>
            <p className="inline-flex items-center justify-center gap-1.5 text-xs sm:text-sm text-zinc-600 dark:text-zinc-300 font-medium">
              <MapPin className="w-4 h-4 text-violet-600 dark:text-violet-400 shrink-0" strokeWidth={1.8} />
              <span>{resolvedShopAddress}</span>
            </p>
          </div>

          <div className="border-t border-zinc-100 dark:border-zinc-800 pt-5 space-y-3.5 text-xs sm:text-sm">
            {/* Row 1: OrderID */}
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-lg bg-violet-50 dark:bg-violet-950/60 text-violet-600 dark:text-violet-400 flex items-center justify-center shrink-0">
                <FileText className="w-4 h-4" strokeWidth={1.8} />
              </div>
              <div className="flex items-start gap-2 pt-1 min-w-0 flex-1">
                <span className="w-[70px] shrink-0 text-zinc-600 dark:text-zinc-400 font-medium">OrderID</span>
                <span className="text-zinc-500 font-semibold">:</span>
                <span className="font-bold text-zinc-900 dark:text-white font-mono tabular-nums break-all">
                  {order.orderNumber}
                </span>
              </div>
            </div>

            {/* Row 2: Mobile */}
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-lg bg-violet-50 dark:bg-violet-950/60 text-violet-600 dark:text-violet-400 flex items-center justify-center shrink-0">
                <Phone className="w-4 h-4" strokeWidth={1.8} />
              </div>
              <div className="flex items-start gap-2 pt-1 min-w-0 flex-1">
                <span className="w-[70px] shrink-0 text-zinc-600 dark:text-zinc-400 font-medium">Mobile</span>
                <span className="text-zinc-500 font-semibold">:</span>
                <span className="font-medium text-zinc-900 dark:text-zinc-100 font-mono tabular-nums">
                  {order.customerPhone || '-'}
                </span>
              </div>
            </div>

            {/* Row 3: Name */}
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-lg bg-violet-50 dark:bg-violet-950/60 text-violet-600 dark:text-violet-400 flex items-center justify-center shrink-0">
                <User className="w-4 h-4" strokeWidth={1.8} />
              </div>
              <div className="flex items-start gap-2 pt-1 min-w-0 flex-1">
                <span className="w-[70px] shrink-0 text-zinc-600 dark:text-zinc-400 font-medium">Name</span>
                <span className="text-zinc-500 font-semibold">:</span>
                <span className="font-medium text-zinc-900 dark:text-zinc-100 break-words">
                  {order.customerName || '-'}
                </span>
              </div>
            </div>

            {/* Row 4: Address */}
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-lg bg-violet-50 dark:bg-violet-950/60 text-violet-600 dark:text-violet-400 flex items-center justify-center shrink-0">
                <MapPin className="w-4 h-4" strokeWidth={1.8} />
              </div>
              <div className="flex items-start gap-2 pt-1 min-w-0 flex-1">
                <span className="w-[70px] shrink-0 text-zinc-600 dark:text-zinc-400 font-medium">Address</span>
                <span className="text-zinc-500 font-semibold">:</span>
                <span className="font-medium text-zinc-800 dark:text-zinc-200 leading-relaxed break-words">
                  {fullCustomerAddress}
                </span>
              </div>
            </div>

            {/* Row 5: COD TK */}
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-violet-50 dark:bg-violet-950/60 text-violet-600 dark:text-violet-400 flex items-center justify-center shrink-0">
                <Truck className="w-4 h-4" strokeWidth={1.8} />
              </div>
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <span className="w-[70px] shrink-0 text-zinc-600 dark:text-zinc-400 font-medium">COD TK</span>
                <span className="text-zinc-500 font-semibold">:</span>
                <span className="inline-flex items-center px-3.5 py-0.5 rounded-lg bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-300 font-bold text-sm tabular-nums">
                  {codAmount}
                </span>
              </div>
            </div>
          </div>

          {/* Compact Footer Meta: Paid Amount · Status · Date */}
          <div className="mt-5 pt-3.5 border-t border-zinc-100 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2 text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400">
            <span className="tabular-nums">
              পেইড: <strong className="text-zinc-800 dark:text-zinc-200">৳{paidAmount}</strong>
            </span>
            <span>
              স্ট্যাটাস: <strong className="text-zinc-800 dark:text-zinc-200">{statusMeta.labelBn}</strong>
            </span>
            <span className="font-mono tabular-nums">তারিখ: {formattedDateTime}</span>
          </div>
        </div>
      </div>

      {/* ================= 3. OWNER-ONLY EDIT ORDER MODAL ================= */}
      {isEditOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 animate-in fade-in duration-150">
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-lg w-full max-w-md p-5 sm:p-6 relative text-left">
            <GlassButton
              type="button"
              onClick={() => setIsEditOpen(false)}
              disabled={isSavingEdit}
              className="absolute right-3.5 top-3.5 p-1.5 rounded-lg text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
              aria-label="বন্ধ করুন"
             tint={0.5}>
              <X className="w-5 h-5" strokeWidth={1.6} />
            </GlassButton>

            <div className="flex items-start gap-3 mb-4">
              <div className="w-10 h-10 rounded-xl bg-violet-100 dark:bg-violet-950/60 text-violet-700 dark:text-violet-300 flex items-center justify-center shrink-0">
                <Pencil className="w-5 h-5" strokeWidth={1.8} />
              </div>
              <div>
                <h3 className="text-base font-bold text-zinc-900 dark:text-white">
                  অর্ডারের তথ্য এডিট করুন
                </h3>
                <p className="text-xs text-zinc-500 font-mono">
                  Order ID: #{order.orderNumber}
                </p>
              </div>
            </div>

            {editError && (
              <div className="mb-4 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.8} />
                <span>{editError}</span>
              </div>
            )}

            <form onSubmit={handleSubmitEdit} className="space-y-3.5 text-xs sm:text-sm">
              <div>
                <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1">
                  কাস্টমারের নাম *
                </label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  placeholder="কাস্টমারের পূর্ণ নাম লিখুন"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-zinc-900 dark:text-white focus:outline-hidden focus:border-violet-600"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1">
                  কাস্টমারের মোবাইল নম্বর *
                </label>
                <input
                  type="tel"
                  required
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  placeholder="01XXXXXXXXX"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-zinc-900 dark:text-white font-mono tabular-nums focus:outline-hidden focus:border-violet-600"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1">
                  সম্পূর্ণ ডেলিভারি ঠিকানা *
                </label>
                {(order.district || order.thana) && (
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                    এলাকা: {[order.district, order.thana].filter(Boolean).join(' > ')}
                  </p>
                )}
                <textarea
                  rows={2}
                  required
                  value={editAddress}
                  onChange={(e) => setEditAddress(e.target.value)}
                  placeholder="বাসা/রোড/এলাকার সম্পূর্ণ ঠিকানা লিখুন"
                  className="w-full px-3.5 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-zinc-900 dark:text-white focus:outline-hidden focus:border-violet-600 resize-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1">
                  COD টাকার পরিমাণ (TK) *
                </label>
                <input
                  type="number"
                  min={minCod}
                  step="1"
                  required
                  disabled={fullPaid}
                  value={editCod}
                  onChange={(e) => setEditCod(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-zinc-900 dark:text-white font-mono font-bold tabular-nums focus:outline-hidden focus:border-violet-600 disabled:opacity-60"
                />
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">
                  {fullPaid
                    ? 'এই অর্ডারটি সম্পূর্ণ পেইড, তাই COD পরিমাণ ০ টাকা থাকবে।'
                    : minCod > 0
                    ? `ন্যূনতম প্রযোজ্য COD: ৳${minCod} (পাইকারি মূল্য ও বকেয়া চার্জ অনুযায়ী)`
                    : 'সঠিক COD পরিমাণ লিখুন।'}
                </p>
              </div>

              <div className="p-2.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-800/60 text-[11px] text-amber-900 dark:text-amber-200 flex items-start gap-2">
                <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600" strokeWidth={1.8} />
                <span>অর্ডারটি প্রসেসিং ধাপ পেরিয়ে গেলে আর এডিট বা ক্যানসেল করা যাবে না।</span>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-zinc-100 dark:border-zinc-800">
                <GlassButton
                  type="button"
                  onClick={() => setIsEditOpen(false)}
                  disabled={isSavingEdit}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 cursor-pointer"
                 material="tinted" tint={0.5}>
                  বাতিল
                </GlassButton>
                <GlassButton
                  type="submit"
                  disabled={isSavingEdit}
                  className="px-5 py-2 rounded-xl text-xs font-bold bg-violet-600 hover:bg-violet-700 text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                 material="tinted" tint={0.5}>
                  {isSavingEdit ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={2} />
                      <span>সেভ হচ্ছে...</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-3.5 h-3.5" strokeWidth={2} />
                      <span>আপডেট সেভ করুন</span>
                    </>
                  )}
                </GlassButton>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
