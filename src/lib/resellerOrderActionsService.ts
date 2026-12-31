import { supabase } from './supabase';
import { invalidateWalletLedgerCache } from './walletLedgerService';
import { normalizeOrderStatus } from './realtimeCache';

export interface ResellerOrderLike {
  id: string;
  userId?: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  cleanAddress?: string;
  district?: string;
  thana?: string;
  productSubtotal?: number;
  wholesaleSubtotal?: number;
  totalAmount?: number;
  sellingPrice?: number;
  quantity?: number;
  deliveryCharge?: number;
  resellerProfit?: number;
  status?: string;
  rawOrderStatus?: string;
  rawDeliveryStatus?: string;
  paymentStatus?: string;
  advancePaid?: boolean;
  notes?: string;
  adminNote?: string;
  trackingUrl?: string;
  courierNote?: string;
  timeline?: any[];
}

export interface UpdateResellerOrderInput {
  order: ResellerOrderLike;
  userId: string;
  customerName: string;
  customerPhone: string;
  deliveryAddress: string;
  codAmount: number;
}

export interface UpdateResellerOrderResult {
  customerName: string;
  customerPhone: string;
  deliveryAddress: string;
  totalAmount: number;
}

export interface CancelResellerOrderResult {
  refundedAmount: number;
  paymentStatus: string;
}

const ALLOWED_RAW_ORDER_STATUSES = new Set(['', 'pending', 'processing']);
const ALLOWED_RAW_DELIVERY_STATUSES = new Set(['', 'not processed', 'pending', 'processing']);
const BLOCKED_STATUS_TOKENS = [
  'confirm',
  'accept',
  'approv',
  'ship',
  'transit',
  'deliver',
  'complet',
  'return',
  'cancel',
  'pickup',
  'booked',
  'pack',
  'hold',
];

function containsBlockedStatusToken(raw?: string | null): boolean {
  const s = String(raw || '').toLowerCase().trim();
  if (!s) return false;
  return BLOCKED_STATUS_TOKENS.some((token) => s.includes(token));
}

/**
 * Strict status gate:
 * Allows Edit / Cancel ONLY when raw order_status AND raw delivery_status are strictly
 * at Pending or Processing (and delivery_status is Not Processed / Pending / Processing),
 * AND neither raw field has moved to Confirmed, Accepted, Shipped, In Transit, Delivered,
 * Completed, Returned, Cancelled, or any later state.
 */
export function isRawOrderModifiable(
  rawOrderStatus?: string | null,
  rawDeliveryStatus?: string | null,
  normalizedStatus?: string | null
): boolean {
  const os = String(rawOrderStatus || '').toLowerCase().trim();
  const ds = String(rawDeliveryStatus || '').toLowerCase().trim();
  const norm = String(normalizedStatus || '').toLowerCase().trim();

  if (containsBlockedStatusToken(os) || containsBlockedStatusToken(ds)) {
    return false;
  }

  if (rawOrderStatus !== undefined || rawDeliveryStatus !== undefined) {
    if (!ALLOWED_RAW_ORDER_STATUSES.has(os)) return false;
    if (!ALLOWED_RAW_DELIVERY_STATUSES.has(ds)) return false;
  }

  if (norm && norm !== 'pending' && norm !== 'processing') {
    return false;
  }

  return true;
}

export function canResellerModifyOrder(order?: Partial<ResellerOrderLike> | null): boolean {
  if (!order) return false;
  return isRawOrderModifiable(order.rawOrderStatus, order.rawDeliveryStatus, order.status);
}

/**
 * Validates and normalizes Bangladeshi mobile number to 11 digits (01[3-9]XXXXXXXX).
 */
export function normalizeBangladeshiPhone(rawPhone: string): string | null {
  const stripped = String(rawPhone || '').replace(/[\s\-()]/g, '').trim();
  if (/^\+?8801[3-9]\d{8}$/.test(stripped)) {
    return stripped.replace(/^\+?88/, '');
  }
  if (/^01[3-9]\d{8}$/.test(stripped)) {
    return stripped;
  }
  return null;
}

export function isOrderFullPaid(order?: Partial<ResellerOrderLike> | null): boolean {
  const ps = String(order?.paymentStatus || '').toLowerCase().trim();
  return ps === 'paid' || ps === 'full paid' || ps === 'fully paid' || ps === 'product paid';
}

export function computeOrderPaidAmount(order?: Partial<ResellerOrderLike> | null): number {
  if (!order) return 0;
  const ps = String(order.paymentStatus || '').toLowerCase().trim();
  if (ps === 'refunded' || ps === 'failed' || ps === 'verification pending') {
    return 0;
  }

  const subtotal =
    Math.max(0, Number(order.productSubtotal) || 0) ||
    Math.max(0, (Number(order.sellingPrice) || 0) * Math.max(1, Number(order.quantity) || 1));
  const delivery = Math.max(0, Number(order.deliveryCharge) || 0);

  if (ps === 'paid' || ps === 'full paid' || ps === 'fully paid') {
    return subtotal + delivery;
  }
  if (ps === 'product paid') {
    return subtotal;
  }
  if (order.advancePaid || ps === 'delivery charge paid' || ps.includes('delivery charge paid')) {
    return delivery;
  }
  return 0;
}

export function computeOrderCodAmount(order?: Partial<ResellerOrderLike> | null): number {
  if (!order) return 0;
  if (isOrderFullPaid(order)) {
    return Math.max(0, Number(order.totalAmount) || 0);
  }
  const explicitTotal = Number(order.totalAmount);
  if (Number.isFinite(explicitTotal) && explicitTotal > 0) {
    return explicitTotal;
  }
  const subtotal =
    Math.max(0, Number(order.productSubtotal) || 0) ||
    Math.max(0, (Number(order.sellingPrice) || 0) * Math.max(1, Number(order.quantity) || 1));
  const delivery = Math.max(0, Number(order.deliveryCharge) || 0);
  const advPaid =
    Boolean(order.advancePaid) ||
    String(order.paymentStatus || '').toLowerCase().includes('delivery charge paid');
  return Math.max(0, subtotal + (advPaid ? 0 : delivery));
}

export function getMinimumAllowedCod(order?: Partial<ResellerOrderLike> | null): number {
  if (!order) return 0;
  if (isOrderFullPaid(order)) return 0;

  const wholesale = Math.max(0, Number(order.wholesaleSubtotal) || 0);
  const delivery = Math.max(0, Number(order.deliveryCharge) || 0);
  const advPaid =
    Boolean(order.advancePaid) ||
    String(order.paymentStatus || '').toLowerCase().includes('delivery charge paid');
  const unpaidDelivery = advPaid ? 0 : delivery;

  if (wholesale > 0) {
    return wholesale + unpaidDelivery;
  }
  return unpaidDelivery;
}

export function formatFullCustomerAddress(order?: Partial<ResellerOrderLike> | null): string {
  if (!order) return '';
  const rawAddr = String(order.cleanAddress || order.customerAddress || '').trim();
  const district = String(order.district || '').trim();
  const thana = String(order.thana || '').trim();

  const segments: string[] = [];
  if (district && !rawAddr.toLowerCase().startsWith(district.toLowerCase())) {
    segments.push(district);
  }
  if (
    thana &&
    thana.toLowerCase() !== district.toLowerCase() &&
    !rawAddr.toLowerCase().includes(thana.toLowerCase())
  ) {
    segments.push(thana);
  }
  if (rawAddr) {
    segments.push(rawAddr);
  }
  return segments.join(' > ') || '-';
}

/**
 * Checks if order has an external / un-refundable payment state where self-cancel must be blocked.
 */
export async function checkOrderCancellationEligibility(
  orderId: string,
  userId: string
): Promise<{
  allowed: boolean;
  reason?: string;
  liveOrderStatus?: string;
  liveDeliveryStatus?: string;
}> {
  const { data: liveRow, error } = await supabase
    .from('orders')
    .select('id, user_id, order_number, order_status, delivery_status, payment_status, advance_delivery_charge')
    .eq('id', orderId)
    .eq('user_id', userId)
    .maybeSingle();

  if (error || !liveRow) {
    return {
      allowed: false,
      reason: 'অর্ডারটি খুঁজে পাওয়া যায়নি অথবা আপনার অনুমতি নেই।',
    };
  }

  const normStatus = normalizeOrderStatus(liveRow.order_status, liveRow.delivery_status);
  if (!isRawOrderModifiable(liveRow.order_status, liveRow.delivery_status, normStatus)) {
    return {
      allowed: false,
      liveOrderStatus: liveRow.order_status,
      liveDeliveryStatus: liveRow.delivery_status,
      reason: 'অর্ডারটি ইতিমধ্যে পরবর্তী ধাপে নেওয়া হয়েছে, তাই এখন আর এডিট বা ক্যানসেল করা যাবে না।',
    };
  }

  const ps = String(liveRow.payment_status || '').toLowerCase().trim();
  if (ps === 'verification pending' || ps === 'paid' || ps === 'full paid' || ps === 'fully paid' || ps === 'product paid') {
    return {
      allowed: false,
      liveOrderStatus: liveRow.order_status,
      liveDeliveryStatus: liveRow.delivery_status,
      reason:
        'এই অর্ডারটিতে অগ্রিম/সম্পূর্ণ পেমেন্ট যুক্ত রয়েছে। নিরাপদে রিফান্ড ও বাতিলের জন্য অনুগ্রহ করে এডমিন বা সাপোর্টে যোগাযোগ করুন।',
    };
  }

  return {
    allowed: true,
    liveOrderStatus: liveRow.order_status,
    liveDeliveryStatus: liveRow.delivery_status,
  };
}

export async function updateResellerOrderDetails(
  input: UpdateResellerOrderInput
): Promise<UpdateResellerOrderResult> {
  const { order, userId, customerName, customerPhone, deliveryAddress, codAmount } = input;

  if (!userId) {
    throw new Error('অনুগ্রহ করে আগে লগইন করুন।');
  }
  if (!canResellerModifyOrder(order)) {
    throw new Error('অর্ডারটি ইতিমধ্যে পরবর্তী ধাপে নেওয়া হয়েছে, তাই এখন আর এডিট করা যাবে না।');
  }

  const cleanName = customerName.trim();
  if (cleanName.length < 2) {
    throw new Error('অনুগ্রহ করে কাস্টমারের সঠিক নাম লিখুন।');
  }

  const normalizedPhone = normalizeBangladeshiPhone(customerPhone);
  if (!normalizedPhone) {
    throw new Error('অনুগ্রহ করে সঠিক ১১ ডিজিটের বাংলাদেশি মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।');
  }

  const cleanAddress = deliveryAddress.trim();
  if (cleanAddress.length < 4) {
    throw new Error('অনুগ্রহ করে কাস্টমারের সম্পূর্ণ ডেলিভারি ঠিকানা লিখুন।');
  }

  if (!Number.isFinite(codAmount) || codAmount < 0) {
    throw new Error('অনুগ্রহ করে সঠিক COD টাকার পরিমাণ লিখুন।');
  }

  const roundedCod = Math.round(codAmount);
  const fullPaid = isOrderFullPaid(order);
  const minCod = getMinimumAllowedCod(order);

  if (fullPaid && roundedCod !== 0) {
    throw new Error('সম্পূর্ণ পেইড অর্ডারের COD পরিমাণ ০ টাকা হতে হবে।');
  }
  if (!fullPaid && roundedCod < minCod) {
    throw new Error(`COD টাকার পরিমাণ ন্যূনতম ৳${minCod} এর কম হতে পারবে না।`);
  }

  // Re-check live DB owner & status before calling RPC so stale tabs never appear editable
  const { data: liveRow, error: fetchErr } = await supabase
    .from('orders')
    .select('id, user_id, order_status, delivery_status')
    .eq('id', order.id)
    .eq('user_id', userId)
    .maybeSingle();

  if (fetchErr || !liveRow) {
    throw new Error('অর্ডারটি খুঁজে পাওয়া যায়নি অথবা আপনার এডিট করার অনুমতি নেই।');
  }

  const liveNorm = normalizeOrderStatus(liveRow.order_status, liveRow.delivery_status);
  if (!isRawOrderModifiable(liveRow.order_status, liveRow.delivery_status, liveNorm)) {
    throw new Error('অর্ডারটি ইতিমধ্যে অ্যাডমিন কর্তৃক পরবর্তী ধাপে নেওয়া হয়েছে, তাই এখন আর এডিট করা যাবে না।');
  }

  const { data: rpcRes, error: rpcErr } = await supabase.rpc('update_reseller_order_details_secure', {
    p_order_id: order.id,
    p_customer_name: cleanName,
    p_customer_phone: normalizedPhone,
    p_delivery_address: cleanAddress,
    p_cod_amount: roundedCod,
  });

  if (rpcErr) {
    if (/Could not find the function|schema cache/i.test(String(rpcErr.message || ''))) {
      throw new Error(
        'অর্ডার এডিট করার ডাটাবেজ ফাংশন (update_reseller_order_details_secure) এখনও যুক্ত করা হয়নি। অনুগ্রহ করে SQL মাইগ্রেশনটি চালান।'
      );
    }
    throw new Error(rpcErr.message || 'অর্ডার তথ্য আপডেট করতে সমস্যা হয়েছে।');
  }

  return {
    customerName: String((rpcRes as any)?.customer_name || cleanName),
    customerPhone: String((rpcRes as any)?.customer_phone || normalizedPhone),
    deliveryAddress: String((rpcRes as any)?.delivery_address || cleanAddress),
    totalAmount: Number((rpcRes as any)?.total_amount ?? roundedCod),
  };
}

export async function cancelResellerOrder(params: {
  order: ResellerOrderLike;
  userId: string;
  reason: string;
  refundType: 'faulty' | 'no_reason';
}): Promise<CancelResellerOrderResult> {
  const { order, userId, reason, refundType } = params;

  if (!userId) {
    throw new Error('অনুগ্রহ করে আগে লগইন করুন।');
  }

  const check = await checkOrderCancellationEligibility(order.id, userId);
  if (!check.allowed) {
    throw new Error(check.reason || 'এই অর্ডারটি এখান থেকে বাতিল করা যাবে না।');
  }

  // Prefer strict owner+status gated RPC
  let { data: cancelRes, error: cancelRpcErr } = await supabase.rpc('reseller_cancel_order_secure', {
    p_order_id: order.id,
    p_reason: reason,
    p_refund_type: refundType,
  });

  // Fallback to existing cancel_order_secure if the new migration has not yet been applied in Supabase
  if (cancelRpcErr && /reseller_cancel_order_secure|Could not find the function/i.test(String(cancelRpcErr.message || ''))) {
    // Safety gate before falling back: block any order with external/advance paid without safe verification
    const { data: paidCheckRow } = await supabase
      .from('orders')
      .select('payment_status, advance_delivery_charge, order_number')
      .eq('id', order.id)
      .eq('user_id', userId)
      .maybeSingle();

    const ps = String(paidCheckRow?.payment_status || '').toLowerCase().trim();
    const markedPaid = Boolean(paidCheckRow?.advance_delivery_charge) || ps.includes('delivery charge paid');
    if (markedPaid) {
      const { data: advDebits } = await supabase
        .from('wallet_transactions')
        .select('id, amount')
        .eq('user_id', userId)
        .eq('trx_type', 'debit')
        .eq('reference_type', 'order_advance')
        .eq('reference_id', String(paidCheckRow?.order_number || order.orderNumber))
        .in('status', ['completed', 'approved'])
        .limit(1);

      if (!advDebits || advDebits.length === 0) {
        throw new Error(
          'এই অর্ডারটিতে পেমেন্ট যুক্ত থাকায় স্বয়ংক্রিয় রিফান্ড ছাড়া ক্যানসেল করা যাবে না। অনুগ্রহ করে এডমিন বা সাপোর্টে যোগাযোগ করুন।'
        );
      }
    }

    const legacyRes = await supabase.rpc('cancel_order_secure', {
      p_order_id: order.id,
      p_reason: reason,
      p_refund_type: refundType,
    });
    cancelRes = legacyRes.data;
    cancelRpcErr = legacyRes.error;
  }

  if (cancelRpcErr) {
    throw new Error(cancelRpcErr.message || 'অর্ডারটি ক্যানসেল করতে সমস্যা হয়েছে।');
  }

  invalidateWalletLedgerCache(userId);

  return {
    refundedAmount: Number((cancelRes as any)?.refunded_amount || 0),
    paymentStatus: String((cancelRes as any)?.payment_status || order.paymentStatus || 'Pending'),
  };
}
