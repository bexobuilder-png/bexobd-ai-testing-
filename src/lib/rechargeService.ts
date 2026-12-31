import { supabase } from './supabase';
import { walletLedgerService } from './walletLedgerService';

export type OperatorName = 'Grameenphone' | 'Robi' | 'Banglalink' | 'Airtel' | 'Teletalk';
export type SimType = 'Prepaid' | 'Postpaid' | 'Skitto';
export type PaymentSource = 'WALLET' | 'BKASH' | 'NAGAD' | 'ROCKET';
export type RequestStatus = 'pending' | 'approved' | 'rejected';

export interface MobileRechargeRequest {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  recipientNumber: string;
  operator: OperatorName;
  simType: SimType;
  amount: number;
  commission: number;
  cashback: number;
  paymentSource: PaymentSource;
  senderNumber: string;
  trxId: string;
  status: RequestStatus;
  createdAt: string;
  approvedAt?: string;
  adminNote?: string;
}

export interface WifiBillRequest {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  ispName: string;
  customerId: string;
  customerPhone: string;
  billMonth: string;
  amount: number;
  paymentSource: PaymentSource;
  senderNumber: string;
  trxId: string;
  notes?: string;
  status: RequestStatus;
  createdAt: string;
  approvedAt?: string;
  adminNote?: string;
}

export interface RechargeStats {
  walletBalance: number;
  totalRechargeAmount: number;
  totalWifiBillAmount: number;
  totalCommission: number;
  totalRechargeCount: number;
  totalWifiBillCount: number;
}

/**
 * Standard operator detection helper from 11-digit Bangladeshi number
 */
export function detectOperator(phone: string): OperatorName | null {
  const clean = phone.replace(/[^0-9]/g, '');
  if (clean.length < 3) return null;
  
  const prefix = clean.substring(0, 3);
  if (prefix === '017' || prefix === '013') return 'Grameenphone';
  if (prefix === '018') return 'Robi';
  if (prefix === '019' || prefix === '014') return 'Banglalink';
  if (prefix === '016') return 'Airtel';
  if (prefix === '015') return 'Teletalk';
  
  return null;
}

/**
 * Calculate reseller commission on mobile recharge (e.g. 2.7% = ৳ 2.70 per ৳ 100)
 */
export function calculateRechargeCommission(amount: number): number {
  if (!amount || amount <= 0) return 0;
  return Number((amount * 0.027).toFixed(2));
}

const MISSING_TABLE_RETRY_MS = 2 * 60 * 1000;
let mobileRechargesRetryAfter = 0;
let wifiBillsRetryAfter = 0;

function isMissingTableError(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || '').toUpperCase();
  const msg = String(err.message || err.details || '').toLowerCase();
  return (
    code === 'PGRST205' ||
    code === '42P01' ||
    msg.includes('could not find the table') ||
    (msg.includes('relation') && msg.includes('does not exist'))
  );
}

function isMissingRpcError(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || '').toUpperCase();
  const msg = String(err.message || err.details || '').toLowerCase();
  return (
    code === 'PGRST202' ||
    code === '42883' ||
    msg.includes('could not find the function') ||
    (msg.includes('function') && msg.includes('does not exist'))
  );
}

export function formatRechargeError(err: any, fallback: string): string {
  if (isMissingRpcError(err)) {
    return 'এই মুহূর্তে ওয়ালেট রিচার্জ সেবাটি সাময়িকভাবে বন্ধ আছে। অনুগ্রহ করে বিকাশ/নগদ ম্যানুয়াল পেমেন্ট ব্যবহার করুন অথবা কিছুক্ষণ পর চেষ্টা করুন।';
  }
  if (isMissingTableError(err)) {
    return 'এই মুহূর্তে সেবাটি সাময়িকভাবে বন্ধ আছে। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।';
  }
  const msg = String(err?.message || '').trim();
  if (!msg) return fallback;
  if (msg.toLowerCase().includes('failed to fetch') || msg.toLowerCase().includes('networkerror')) {
    return 'ইন্টারনেট সংযোগে সমস্যা হয়েছে। অনুগ্রহ করে পুনরায় চেষ্টা করুন।';
  }
  return msg;
}

// -------------------------------------------------------------
// MOBILE RECHARGE OPERATIONS
// -------------------------------------------------------------

export async function submitMobileRecharge(data: {
  userId: string;
  userName: string;
  userEmail?: string;
  resellerPhone?: string;
  recipientNumber: string;
  operator: OperatorName;
  simType: SimType;
  amount: number;
  paymentSource: PaymentSource;
  senderNumber?: string;
  trxId?: string;
}): Promise<MobileRechargeRequest> {
  const commission = calculateRechargeCommission(data.amount);
  const cashback = 0;
  const requestId = `rech_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const now = new Date().toISOString();
  const generatedTrxId = data.trxId?.trim() || `TRX-${Date.now().toString().slice(-8)}`;
  const userContact = `${data.userEmail || ''} ${data.resellerPhone ? `[ফোন: ${data.resellerPhone}]` : ''}`.trim();

  // If paid from wallet, execute atomically via server-side SECURITY DEFINER RPC
  if (data.paymentSource === 'WALLET') {
    const { error: rpcErr } = await supabase.rpc('submit_mobile_recharge_wallet_secure', {
      p_id: requestId,
      p_recipient_number: data.recipientNumber,
      p_operator: data.operator,
      p_sim_type: data.simType,
      p_amount: data.amount,
      p_commission: commission,
      p_user_name: data.userName || 'Reseller',
      p_user_email: userContact,
      p_trx_id: generatedTrxId
    });

    if (rpcErr) {
      throw new Error(formatRechargeError(rpcErr, 'মোবাইল রিচার্জ সম্পন্ন করা সম্ভব হয়নি।'));
    }

    window.dispatchEvent(new CustomEvent('bexo_recharge_created', { detail: { requestId } }));
    window.dispatchEvent(new CustomEvent('bexo_wallet_updated', { detail: { userId: data.userId } }));

    return {
      id: requestId,
      userId: data.userId,
      userName: data.userName,
      userEmail: userContact,
      recipientNumber: data.recipientNumber,
      operator: data.operator,
      simType: data.simType,
      amount: data.amount,
      commission,
      cashback,
      paymentSource: data.paymentSource,
      senderNumber: data.senderNumber || data.recipientNumber,
      trxId: generatedTrxId,
      status: 'pending',
      createdAt: now
    };
  }

  // External MFS payment path (pending admin verification)
  if (Date.now() >= mobileRechargesRetryAfter) {
    try {
      const { error: directErr } = await supabase.from('mobile_recharges').insert({
        id: requestId,
        user_id: data.userId,
        user_name: data.userName || 'Reseller',
        user_email: userContact,
        recipient_number: data.recipientNumber,
        operator: data.operator,
        sim_type: data.simType,
        amount: data.amount,
        commission,
        cashback,
        payment_source: data.paymentSource,
        sender_number: data.senderNumber || data.recipientNumber,
        trx_id: generatedTrxId,
        status: 'pending',
        created_at: now
      });
      if (directErr && isMissingTableError(directErr)) {
        mobileRechargesRetryAfter = Date.now() + MISSING_TABLE_RETRY_MS;
      }
    } catch (directErr) {
      console.warn('mobile_recharges direct table insert note:', directErr);
    }
  }

  const encodedMethod = `RECHARGE|${data.operator}|${data.simType}|${commission}|${cashback}`;
  const { error } = await supabase.from('premium_video_requests').insert({
    id: requestId,
    user_id: data.userId,
    user_name: data.userName || 'Reseller',
    user_email: userContact,
    user_phone: data.recipientNumber,
    payment_method: encodedMethod,
    payment_number: data.paymentSource,
    sender_number: data.senderNumber || data.recipientNumber,
    trx_id: generatedTrxId,
    amount: data.amount,
    status: 'pending',
    created_at: now
  });

  if (error) {
    console.error('Mobile recharge submission error in premium_video_requests:', error);
    throw new Error('মোবাইল রিচার্জ রিকোয়েস্ট ডাটাবেসে সেভ করা সম্ভব হয়নি। অনুগ্রহ করে পুনরায় চেষ্টা করুন।');
  }

  // Emit event so other tabs and components refresh immediately
  window.dispatchEvent(new CustomEvent('bexo_recharge_created', { detail: { requestId } }));

  return {
    id: requestId,
    userId: data.userId,
    userName: data.userName,
    userEmail: userContact,
    recipientNumber: data.recipientNumber,
    operator: data.operator,
    simType: data.simType,
    amount: data.amount,
    commission,
    cashback,
    paymentSource: data.paymentSource,
    senderNumber: data.senderNumber || data.recipientNumber,
    trxId: generatedTrxId,
    status: 'pending',
    createdAt: now
  };
}

export async function getUserMobileRecharges(userId: string): Promise<MobileRechargeRequest[]> {
  if (!userId) return [];

  const itemsMap = new Map<string, MobileRechargeRequest>();

  // 1. Try querying dedicated mobile_recharges table
  if (Date.now() >= mobileRechargesRetryAfter) {
    try {
      const { data, error } = await supabase
        .from('mobile_recharges')
        .select('id, user_id, user_name, user_email, recipient_number, operator, sim_type, amount, commission, cashback, payment_source, sender_number, trx_id, status, admin_note, created_at, approved_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(50);

      if (error && isMissingTableError(error)) {
        mobileRechargesRetryAfter = Date.now() + MISSING_TABLE_RETRY_MS;
      } else if (!error && Array.isArray(data)) {
        data.forEach(row => {
          itemsMap.set(row.id, parseDirectMobileRechargeRow(row));
        });
      }
    } catch (err) {
      console.log('mobile_recharges query note:', err);
    }
  }

  // 2. Query premium_video_requests table
  try {
    const { data, error } = await supabase
      .from('premium_video_requests')
      .select('id, user_id, user_name, user_email, user_phone, payment_method, payment_number, sender_number, trx_id, amount, status, admin_note, created_at, approved_at')
      .eq('user_id', userId)
      .like('payment_method', 'RECHARGE|%')
      .order('created_at', { ascending: false })
      .limit(50);

    if (!error && Array.isArray(data)) {
      data.forEach(row => {
        if (!itemsMap.has(row.id)) {
          itemsMap.set(row.id, parseMobileRechargeRow(row));
        }
      });
    }
  } catch (err) {
    console.error('Error fetching user recharges from fallback:', err);
  }

  return Array.from(itemsMap.values()).sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

export async function getAllMobileRecharges(): Promise<MobileRechargeRequest[]> {
  const itemsMap = new Map<string, MobileRechargeRequest>();

  // 1. Try querying dedicated mobile_recharges table
  if (Date.now() >= mobileRechargesRetryAfter) {
    try {
      const { data, error } = await supabase
        .from('mobile_recharges')
        .select('id, user_id, user_name, user_email, recipient_number, operator, sim_type, amount, commission, cashback, payment_source, sender_number, trx_id, status, admin_note, created_at, approved_at')
        .order('created_at', { ascending: false })
        .limit(100);

      if (error && isMissingTableError(error)) {
        mobileRechargesRetryAfter = Date.now() + MISSING_TABLE_RETRY_MS;
      } else if (!error && Array.isArray(data)) {
        data.forEach(row => {
          itemsMap.set(row.id, parseDirectMobileRechargeRow(row));
        });
      }
    } catch (err) {
      console.log('mobile_recharges admin query note:', err);
    }
  }

  // 2. Query premium_video_requests table
  try {
    const { data, error } = await supabase
      .from('premium_video_requests')
      .select('id, user_id, user_name, user_email, user_phone, payment_method, payment_number, sender_number, trx_id, amount, status, admin_note, created_at, approved_at')
      .like('payment_method', 'RECHARGE|%')
      .order('created_at', { ascending: false })
      .limit(100);

    if (!error && Array.isArray(data)) {
      data.forEach(row => {
        if (!itemsMap.has(row.id)) {
          itemsMap.set(row.id, parseMobileRechargeRow(row));
        }
      });
    }
  } catch (err) {
    console.error('Error fetching all recharges:', err);
  }

  return Array.from(itemsMap.values()).sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

// -------------------------------------------------------------
// WIFI BILL OPERATIONS
// -------------------------------------------------------------

export async function submitWifiBill(data: {
  userId: string;
  userName: string;
  userEmail?: string;
  resellerPhone?: string;
  ispName: string;
  customerId: string;
  customerPhone: string;
  billMonth: string;
  amount: number;
  paymentSource: PaymentSource;
  senderNumber?: string;
  trxId?: string;
  notes?: string;
}): Promise<WifiBillRequest> {
  const requestId = `wifi_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const now = new Date().toISOString();
  const generatedTrxId = data.trxId?.trim() || `TRX-${Date.now().toString().slice(-8)}`;
  const userContact = `${data.userEmail || ''} ${data.resellerPhone ? `[ফোন: ${data.resellerPhone}]` : ''}`.trim();

  // If paid from wallet, execute atomically via server-side SECURITY DEFINER RPC
  if (data.paymentSource === 'WALLET') {
    const { error: rpcErr } = await supabase.rpc('submit_wifi_bill_wallet_secure', {
      p_id: requestId,
      p_isp_name: data.ispName,
      p_customer_id: data.customerId,
      p_customer_phone: data.customerPhone,
      p_bill_month: data.billMonth,
      p_amount: data.amount,
      p_notes: data.notes || '',
      p_user_name: data.userName || 'Reseller',
      p_user_email: userContact,
      p_trx_id: generatedTrxId
    });

    if (rpcErr) {
      throw new Error(formatRechargeError(rpcErr, 'ওয়াইফাই বিল সম্পন্ন করা সম্ভব হয়নি।'));
    }

    window.dispatchEvent(new CustomEvent('bexo_recharge_created', { detail: { requestId } }));
    window.dispatchEvent(new CustomEvent('bexo_wallet_updated', { detail: { userId: data.userId } }));

    return {
      id: requestId,
      userId: data.userId,
      userName: data.userName,
      userEmail: userContact,
      ispName: data.ispName,
      customerId: data.customerId,
      customerPhone: data.customerPhone,
      billMonth: data.billMonth,
      amount: data.amount,
      paymentSource: data.paymentSource,
      senderNumber: data.senderNumber || data.customerPhone,
      trxId: generatedTrxId,
      notes: data.notes,
      status: 'pending',
      createdAt: now
    };
  }

  // External MFS payment path (pending admin verification)
  // 1. Try inserting to dedicated wifi_bills table
  if (Date.now() >= wifiBillsRetryAfter) {
    try {
      const { error: directErr } = await supabase.from('wifi_bills').insert({
        id: requestId,
        user_id: data.userId,
        user_name: data.userName || 'Reseller',
        user_email: userContact,
        isp_name: data.ispName,
        customer_id: data.customerId,
        customer_phone: data.customerPhone,
        bill_month: data.billMonth,
        amount: data.amount,
        payment_source: data.paymentSource,
        sender_number: data.senderNumber || data.customerPhone,
        trx_id: generatedTrxId,
        notes: data.notes || '',
        status: 'pending',
        created_at: now
      });
      if (directErr && isMissingTableError(directErr)) {
        wifiBillsRetryAfter = Date.now() + MISSING_TABLE_RETRY_MS;
      }
    } catch (directErr) {
      console.warn('wifi_bills direct table insert note:', directErr);
    }
  }

  // 2. Always also insert to premium_video_requests table
  const sanitizedNotes = (data.notes || '').replace(/\|/g, '-');
  const encodedMethod = `WIFI_BILL|${data.ispName}|${data.customerId}|${data.billMonth}|${sanitizedNotes}`;
  const { error } = await supabase.from('premium_video_requests').insert({
    id: requestId,
    user_id: data.userId,
    user_name: data.userName || 'Reseller',
    user_email: userContact,
    user_phone: data.customerPhone,
    payment_method: encodedMethod,
    payment_number: data.paymentSource,
    sender_number: data.senderNumber || data.customerPhone,
    trx_id: generatedTrxId,
    amount: data.amount,
    status: 'pending',
    created_at: now
  });

  if (error) {
    console.error('WiFi bill submission error:', error);
    throw new Error('ওয়াইফাই বিল রিকোয়েস্ট ডাটাবেসে সেভ করা সম্ভব হয়নি। অনুগ্রহ করে পুনরায় চেষ্টা করুন।');
  }

  // Emit event so views sync immediately
  window.dispatchEvent(new CustomEvent('bexo_recharge_created', { detail: { requestId } }));

  return {
    id: requestId,
    userId: data.userId,
    userName: data.userName,
    userEmail: userContact,
    ispName: data.ispName,
    customerId: data.customerId,
    customerPhone: data.customerPhone,
    billMonth: data.billMonth,
    amount: data.amount,
    paymentSource: data.paymentSource,
    senderNumber: data.senderNumber || data.customerPhone,
    trxId: generatedTrxId,
    notes: data.notes,
    status: 'pending',
    createdAt: now
  };
}

export async function getUserWifiBills(userId: string): Promise<WifiBillRequest[]> {
  if (!userId) return [];

  const itemsMap = new Map<string, WifiBillRequest>();

  // 1. Try querying dedicated wifi_bills table
  if (Date.now() >= wifiBillsRetryAfter) {
    try {
      const { data, error } = await supabase
        .from('wifi_bills')
        .select('id, user_id, user_name, user_email, isp_name, customer_id, customer_phone, bill_month, amount, payment_source, sender_number, trx_id, notes, status, admin_note, created_at, approved_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(50);

      if (error && isMissingTableError(error)) {
        wifiBillsRetryAfter = Date.now() + MISSING_TABLE_RETRY_MS;
      } else if (!error && Array.isArray(data)) {
        data.forEach(row => {
          itemsMap.set(row.id, parseDirectWifiBillRow(row));
        });
      }
    } catch (err) {
      console.log('wifi_bills user query note:', err);
    }
  }

  // 2. Query premium_video_requests table
  try {
    const { data, error } = await supabase
      .from('premium_video_requests')
      .select('id, user_id, user_name, user_email, user_phone, payment_method, payment_number, sender_number, trx_id, amount, status, admin_note, created_at, approved_at')
      .eq('user_id', userId)
      .like('payment_method', 'WIFI_BILL|%')
      .order('created_at', { ascending: false })
      .limit(50);

    if (!error && Array.isArray(data)) {
      data.forEach(row => {
        if (!itemsMap.has(row.id)) {
          itemsMap.set(row.id, parseWifiBillRow(row));
        }
      });
    }
  } catch (err) {
    console.error('Error fetching user wifi bills from fallback:', err);
  }

  return Array.from(itemsMap.values()).sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

export async function getAllWifiBills(): Promise<WifiBillRequest[]> {
  const itemsMap = new Map<string, WifiBillRequest>();

  // 1. Try querying dedicated wifi_bills table
  if (Date.now() >= wifiBillsRetryAfter) {
    try {
      const { data, error } = await supabase
        .from('wifi_bills')
        .select('id, user_id, user_name, user_email, isp_name, customer_id, customer_phone, bill_month, amount, payment_source, sender_number, trx_id, notes, status, admin_note, created_at, approved_at')
        .order('created_at', { ascending: false })
        .limit(100);

      if (error && isMissingTableError(error)) {
        wifiBillsRetryAfter = Date.now() + MISSING_TABLE_RETRY_MS;
      } else if (!error && Array.isArray(data)) {
        data.forEach(row => {
          itemsMap.set(row.id, parseDirectWifiBillRow(row));
        });
      }
    } catch (err) {
      console.log('wifi_bills admin query note:', err);
    }
  }

  // 2. Query premium_video_requests table
  try {
    const { data, error } = await supabase
      .from('premium_video_requests')
      .select('id, user_id, user_name, user_email, user_phone, payment_method, payment_number, sender_number, trx_id, amount, status, admin_note, created_at, approved_at')
      .like('payment_method', 'WIFI_BILL|%')
      .order('created_at', { ascending: false })
      .limit(100);

    if (!error && Array.isArray(data)) {
      data.forEach(row => {
        if (!itemsMap.has(row.id)) {
          itemsMap.set(row.id, parseWifiBillRow(row));
        }
      });
    }
  } catch (err) {
    console.error('Error fetching all wifi bills:', err);
  }

  return Array.from(itemsMap.values()).sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

// -------------------------------------------------------------
// ADMIN STATUS UPDATE & AUTOMATIC WALLET REFUND ON REJECT
// -------------------------------------------------------------

export async function updateRequestStatus(
  requestId: string,
  newStatus: RequestStatus,
  adminNote?: string,
  operatorTrxId?: string
): Promise<void> {
  const now = new Date().toISOString();
  const noteToSave = [
    adminNote?.trim(),
    operatorTrxId ? `অপারেটর TrxID: ${operatorTrxId.trim()}` : ''
  ].filter(Boolean).join(' | ');

  let existingUserPhone = '';
  let existingUserId = '';
  let existingAmount = 0;
  let existingPaymentSource = '';
  let isRecharge = false;
  let rechargeOperator = '';
  let commission = 0;
  let previousStatus = 'pending';

  // 1. Inspect direct mobile_recharges table
  let rec: any = null;
  if (Date.now() >= mobileRechargesRetryAfter) {
    const { data: recData, error: recErr } = await supabase
      .from('mobile_recharges')
      .select('id, user_id, recipient_number, amount, payment_source, operator, commission, status')
      .eq('id', requestId)
      .maybeSingle();
    if (recErr && isMissingTableError(recErr)) {
      mobileRechargesRetryAfter = Date.now() + MISSING_TABLE_RETRY_MS;
    } else if (!recErr && recData) {
      rec = recData;
      existingUserId = rec.user_id;
      existingUserPhone = rec.recipient_number;
      existingAmount = Number(rec.amount) || 0;
      existingPaymentSource = (rec.payment_source || '').trim().toUpperCase();
      isRecharge = true;
      rechargeOperator = rec.operator || '';
      commission = Number(rec.commission) || calculateRechargeCommission(existingAmount);
      previousStatus = (rec.status || 'pending').toLowerCase();
    }
  }

  // 2. Inspect direct wifi_bills table
  let wif: any = null;
  if (!existingUserId && Date.now() >= wifiBillsRetryAfter) {
    const { data: wifData, error: wifErr } = await supabase
      .from('wifi_bills')
      .select('id, user_id, customer_phone, amount, payment_source, status')
      .eq('id', requestId)
      .maybeSingle();
    if (wifErr && isMissingTableError(wifErr)) {
      wifiBillsRetryAfter = Date.now() + MISSING_TABLE_RETRY_MS;
    } else if (!wifErr && wifData) {
      wif = wifData;
      existingUserId = wif.user_id;
      existingUserPhone = wif.customer_phone;
      existingAmount = Number(wif.amount) || 0;
      existingPaymentSource = (wif.payment_source || '').trim().toUpperCase();
      isRecharge = false;
      previousStatus = (wif.status || 'pending').toLowerCase();
    }
  }

  // 3. Inspect premium_video_requests table
  const { data: pvr } = await supabase
    .from('premium_video_requests')
    .select('id, user_id, user_phone, amount, payment_number, payment_method, status')
    .eq('id', requestId)
    .maybeSingle();
  if (pvr) {
    if (!existingUserId) existingUserId = pvr.user_id;
    if (!existingUserPhone) existingUserPhone = pvr.user_phone;
    if (!existingAmount) existingAmount = Number(pvr.amount) || 0;
    if (!existingPaymentSource) existingPaymentSource = (pvr.payment_number || '').trim().toUpperCase();
    if (!rec && !wif && pvr.status) previousStatus = pvr.status.toLowerCase();
    if ((pvr.payment_method || '').startsWith('RECHARGE|')) {
      isRecharge = true;
      const parts = pvr.payment_method.split('|');
      rechargeOperator = parts[1] || rechargeOperator;
      commission = Number(parts[3]) || calculateRechargeCommission(existingAmount);
    }
  }

  if (!existingUserId) {
    throw new Error('রিকোয়েস্টটি সার্ভারে পাওয়া যায়নি।');
  }

  if (!existingPaymentSource) {
    existingPaymentSource = 'WALLET';
  }

  if (previousStatus === newStatus) {
    throw new Error('অনুরোধটি ইতোমধ্যেই এই অবস্থায় রয়েছে।');
  }

  if (
    (previousStatus === 'approved' && newStatus === 'rejected') ||
    (previousStatus === 'rejected' && newStatus === 'approved')
  ) {
    throw new Error('ইতোমধ্যে অনুমোদিত বা বাতিলকৃত অনুরোধ পরিবর্তন করা যাবে না।');
  }

  // Update in mobile_recharges table if exists
  if (rec) {
    const { error: recUpdateErr } = await supabase
      .from('mobile_recharges')
      .update({
        status: newStatus,
        approved_at: newStatus === 'approved' ? now : null,
        admin_note: noteToSave,
      })
      .eq('id', requestId)
      .eq('status', previousStatus);
    if (recUpdateErr) {
      throw new Error(formatRechargeError(recUpdateErr, 'রিচার্জ স্ট্যাটাস আপডেট করা যায়নি।'));
    }
  }

  // Update in wifi_bills table only if that row actually exists
  if (wif) {
    const { error: wifUpdateErr } = await supabase
      .from('wifi_bills')
      .update({
        status: newStatus,
        approved_at: newStatus === 'approved' ? now : null,
        admin_note: noteToSave,
      })
      .eq('id', requestId)
      .eq('status', previousStatus);
    if (wifUpdateErr) {
      throw new Error(formatRechargeError(wifUpdateErr, 'ওয়াইফাই বিল স্ট্যাটাস আপডেট করা যায়নি।'));
    }
  }

  // Update in premium_video_requests table if present
  if (pvr) {
    const { error: pvrUpdateErr } = await supabase
      .from('premium_video_requests')
      .update({
        status: newStatus,
        approved_at: newStatus === 'approved' ? now : null,
        admin_note: noteToSave,
      })
      .eq('id', requestId)
      .eq('status', previousStatus);
    if (pvrUpdateErr) {
      throw new Error(pvrUpdateErr.message || 'রিকোয়েস্ট স্ট্যাটাস আপডেট করা যায়নি।');
    }
  }

  // Update transaction status in wallet ledger
  await walletLedgerService.updateStatusByReferenceId(
    requestId,
    newStatus === 'approved' ? 'completed' : 'rejected',
    noteToSave
  );

  // If status is changed to REJECTED, and payment was strictly made from WALLET:
  if (newStatus === 'rejected' && previousStatus !== 'rejected' && existingPaymentSource === 'WALLET' && existingUserId && existingAmount > 0) {
    const refundRef = `refund_${requestId}`;
    const { data: existingRefund } = await supabase
      .from('wallet_transactions')
      .select('id')
      .eq('user_id', existingUserId)
      .eq('reference_id', refundRef)
      .limit(1);

    if (!existingRefund || existingRefund.length === 0) {
      const title = isRecharge
        ? `রিফান্ড (বাতিলকৃত রিচার্জ): ${existingUserPhone}`
        : `রিফান্ড (বাতিলকৃত ওয়াইফাই বিল): ${existingUserPhone}`;

      await walletLedgerService.createTransaction({
        userId: existingUserId,
        trxType: 'credit',
        amount: existingAmount,
        title,
        details: `অ্যাডমিন কর্তৃক বাতিল: ${adminNote || 'অনুরোধ প্রত্যাখ্যান করা হয়েছে'}`,
        referenceId: refundRef,
        referenceType: 'admin_adjustment',
        status: 'completed'
      });
    }
  }

  // If status is changed to APPROVED for mobile recharge:
  // Add reseller commission to wallet idempotently!
  if (newStatus === 'approved' && previousStatus !== 'approved' && isRecharge && existingUserId && commission > 0) {
    const commRef = `comm_${requestId}`;
    const { data: existingComm } = await supabase
      .from('wallet_transactions')
      .select('id')
      .eq('user_id', existingUserId)
      .eq('reference_id', commRef)
      .limit(1);

    if (!existingComm || existingComm.length === 0) {
      await walletLedgerService.createTransaction({
        userId: existingUserId,
        trxType: 'credit',
        amount: commission,
        title: `রিচার্জ কমিশন: ${existingUserPhone} (${rechargeOperator})`,
        details: `সফল মোবাইল রিচার্জের কমিশন - ট্রানজেকশন ID: ${requestId} ${operatorTrxId ? `(অপারেটর Trx: ${operatorTrxId})` : ''}`,
        referenceId: commRef,
        referenceType: 'admin_adjustment',
        status: 'completed'
      });
    }
  }

  // Dispatch events so user and admin views refresh in real-time
  window.dispatchEvent(new CustomEvent('bexo_recharge_status_updated', { detail: { requestId, newStatus } }));
}

// -------------------------------------------------------------
// USER STATS AGGREGATION (DIRECT FROM SUPABASE)
// -------------------------------------------------------------

export async function getUserRechargeStats(userId: string): Promise<RechargeStats> {
  const [balance, recharges, wifiBills] = await Promise.all([
    walletLedgerService.getUserBalance(userId),
    getUserMobileRecharges(userId),
    getUserWifiBills(userId)
  ]);

  const totalRechargeAmount = recharges
    .filter(r => r.status === 'approved' || r.status === 'pending')
    .reduce((sum, r) => sum + r.amount, 0);

  const totalWifiBillAmount = wifiBills
    .filter(w => w.status === 'approved' || w.status === 'pending')
    .reduce((sum, w) => sum + w.amount, 0);

  const totalCommission = recharges
    .filter(r => r.status === 'approved')
    .reduce((sum, r) => sum + r.commission, 0);

  return {
    walletBalance: balance,
    totalRechargeAmount,
    totalWifiBillAmount,
    totalCommission,
    totalRechargeCount: recharges.length,
    totalWifiBillCount: wifiBills.length
  };
}

// -------------------------------------------------------------
// ROW PARSERS
// -------------------------------------------------------------

function parseMobileRechargeRow(row: any): MobileRechargeRequest {
  const parts = (row.payment_method || '').split('|');
  const operator = (parts[1] || 'Grameenphone') as OperatorName;
  const simType = (parts[2] || 'Prepaid') as SimType;
  const commission = Number(parts[3]) || calculateRechargeCommission(Number(row.amount) || 0);
  const cashback = Number(parts[4]) || 0;

  return {
    id: row.id,
    userId: row.user_id,
    userName: row.user_name || 'Reseller',
    userEmail: row.user_email || '',
    recipientNumber: row.user_phone,
    operator,
    simType,
    amount: Number(row.amount) || 0,
    commission,
    cashback,
    paymentSource: (row.payment_number || 'WALLET') as PaymentSource,
    senderNumber: row.sender_number || row.user_phone,
    trxId: row.trx_id || '',
    status: row.status as RequestStatus,
    createdAt: row.created_at,
    approvedAt: row.approved_at,
    adminNote: row.admin_note
  };
}

function parseWifiBillRow(row: any): WifiBillRequest {
  const parts = (row.payment_method || '').split('|');
  const ispName = parts[1] || 'WiFi Provider';
  const customerId = parts[2] || 'N/A';
  const billMonth = parts[3] || 'চলতি মাস';
  const notes = parts[4] || '';

  return {
    id: row.id,
    userId: row.user_id,
    userName: row.user_name || 'Reseller',
    userEmail: row.user_email || '',
    ispName,
    customerId,
    customerPhone: row.user_phone,
    billMonth,
    amount: Number(row.amount) || 0,
    paymentSource: (row.payment_number || 'WALLET') as PaymentSource,
    senderNumber: row.sender_number || row.user_phone,
    trxId: row.trx_id || '',
    notes,
    status: row.status as RequestStatus,
    createdAt: row.created_at,
    approvedAt: row.approved_at,
    adminNote: row.admin_note
  };
}

function parseDirectMobileRechargeRow(row: any): MobileRechargeRequest {
  return {
    id: row.id,
    userId: row.user_id,
    userName: row.user_name || 'Reseller',
    userEmail: row.user_email || '',
    recipientNumber: row.recipient_number,
    operator: row.operator as OperatorName,
    simType: (row.sim_type || 'Prepaid') as SimType,
    amount: Number(row.amount) || 0,
    commission: Number(row.commission) || calculateRechargeCommission(Number(row.amount) || 0),
    cashback: Number(row.cashback) || 0,
    paymentSource: (row.payment_source || 'WALLET') as PaymentSource,
    senderNumber: row.sender_number || row.recipient_number,
    trxId: row.trx_id || '',
    status: row.status as RequestStatus,
    createdAt: row.created_at,
    approvedAt: row.approved_at,
    adminNote: row.admin_note
  };
}

function parseDirectWifiBillRow(row: any): WifiBillRequest {
  return {
    id: row.id,
    userId: row.user_id,
    userName: row.user_name || 'Reseller',
    userEmail: row.user_email || '',
    ispName: row.isp_name || 'WiFi Provider',
    customerId: row.customer_id || 'N/A',
    customerPhone: row.customer_phone,
    billMonth: row.bill_month || 'চলতি মাস',
    amount: Number(row.amount) || 0,
    paymentSource: (row.payment_source || 'WALLET') as PaymentSource,
    senderNumber: row.sender_number || row.customer_phone,
    trxId: row.trx_id || '',
    notes: row.notes || '',
    status: row.status as RequestStatus,
    createdAt: row.created_at,
    approvedAt: row.approved_at,
    adminNote: row.admin_note
  };
}
