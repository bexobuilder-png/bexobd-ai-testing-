import { supabase } from './supabase';
import { queryClient, QUERY_KEYS, WALLET_HISTORY_STALE_TIME_MS } from './queryClient';
import type { WalletCursor } from './walletLedgerService';

export interface AddBalanceRequest {
  id: string;
  userId: string;
  userName: string;
  userEmail?: string;
  userPhone: string;
  userProfileId: string;
  paymentMethod: 'bKash' | 'Nagad' | 'Rocket' | string;
  paymentNumber: string;
  senderNumber: string;
  trxId: string;
  reference: string;
  amount: number;
  status: 'pending' | 'approved' | 'rejected';
  adminNote?: string;
  createdAt: string;
  approvedAt?: string;
}

export interface AddBalancePageResult {
  requests: AddBalanceRequest[];
  hasMore: boolean;
  nextCursor: WalletCursor | null;
}

const ADD_BALANCE_PAGE_SIZE = 50;
const ADD_BALANCE_CACHE_TTL_MS = Math.max(60_000, WALLET_HISTORY_STALE_TIME_MS);
const addBalancePage1Cache = new Map<string, { data: AddBalancePageResult; expiresAt: number }>();

export function invalidateAddBalanceCache(userId?: string): void {
  if (userId) {
    addBalancePage1Cache.delete(userId);
    void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.addBalanceFirstPage(userId) });
  } else {
    addBalancePage1Cache.clear();
    void queryClient.invalidateQueries({ queryKey: ['dashboard', 'add_balance_page1'] });
  }
}

export function getProfileShortId(userId: string): string {
  if (!userId) return '0000';
  const clean = userId.replace(/-/g, '').toUpperCase();
  return clean.slice(0, 6);
}

function broadcastUpdate(userId?: string) {
  invalidateAddBalanceCache(userId);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('bexo_add_balance_updated'));
  }
}

if (typeof window !== 'undefined') {
  const clearCache = () => invalidateAddBalanceCache();
  window.addEventListener('bexo_wallet_updated', clearCache);
  window.addEventListener('bexo_add_balance_updated', clearCache);
}

/**
 * Submit a new Add Balance Request directly to Supabase server
 */
export async function submitAddBalanceRequest(payload: {
  userId: string;
  userName: string;
  userEmail?: string;
  userPhone: string;
  userProfileId?: string;
  paymentMethod: 'bKash' | 'Nagad' | string;
  paymentNumber: string;
  senderNumber: string;
  trxId: string;
  reference?: string;
  amount: number;
}): Promise<AddBalanceRequest> {
  if (!payload.userId) {
    throw new Error('ব্যালেন্স রিকোয়েস্ট পাঠাতে অনুগ্রহ করে লগইন করুন।');
  }

  const profileId = payload.userProfileId || getProfileShortId(payload.userId);
  const reference = payload.reference?.trim() || profileId;
  const cleanTrxId = payload.trxId.trim().toUpperCase();
  const cleanSenderNumber = payload.senderNumber.trim();
  const now = new Date().toISOString();

  const newRequest: AddBalanceRequest = {
    id: `AB-${Date.now().toString().slice(-6)}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`,
    userId: payload.userId,
    userName: payload.userName || 'Reseller',
    userEmail: payload.userEmail || '',
    userPhone: cleanSenderNumber || payload.userPhone || '',
    userProfileId: profileId,
    paymentMethod: payload.paymentMethod,
    paymentNumber: payload.paymentNumber,
    senderNumber: cleanSenderNumber,
    trxId: cleanTrxId,
    reference: reference,
    amount: Math.max(1, Number(payload.amount) || 0),
    status: 'pending',
    createdAt: now
  };

  const encodedMethod = `ADD_BALANCE|${newRequest.paymentMethod}|${newRequest.userProfileId}|${newRequest.reference}`;
  const { error } = await supabase.from('premium_video_requests').insert({
    id: newRequest.id,
    user_id: newRequest.userId,
    user_name: newRequest.userName,
    user_phone: newRequest.senderNumber || newRequest.userPhone,
    user_email: newRequest.userEmail || '',
    payment_method: encodedMethod,
    payment_number: newRequest.paymentNumber,
    sender_number: newRequest.senderNumber,
    trx_id: newRequest.trxId,
    amount: newRequest.amount,
    status: 'pending',
    created_at: now
  });

  if (error) {
    console.error('Supabase add balance request insert error:', error);
    throw new Error(error.message || 'সার্ভারে রিকোয়েস্ট জমা দিতে সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।');
  }

  broadcastUpdate(newRequest.userId);
  return newRequest;
}

/**
 * Fetch a paginated slice of Add Balance Requests (50/page) using (created_at, id) keyset cursor.
 * First page is cached >= 60s in memory and React Query.
 */
export async function getUserAddBalanceRequestsPage(
  userId: string,
  options?: { limit?: number; cursor?: WalletCursor | null; forceRefresh?: boolean }
): Promise<AddBalancePageResult> {
  if (!userId) return { requests: [], hasMore: false, nextCursor: null };

  const safeLimit = Math.min(50, Math.max(10, options?.limit ?? ADD_BALANCE_PAGE_SIZE));
  const cursor = options?.cursor ?? null;
  const forceRefresh = Boolean(options?.forceRefresh);
  const isFirstPage = !cursor && safeLimit === ADD_BALANCE_PAGE_SIZE;

  const runFetch = async (): Promise<AddBalancePageResult> => {
    try {
      let query = supabase
        .from('premium_video_requests')
        .select('id, user_id, user_name, user_email, user_phone, payment_method, payment_number, sender_number, trx_id, amount, status, admin_note, created_at, approved_at')
        .eq('user_id', userId)
        .like('payment_method', 'ADD_BALANCE|%')
        .order('created_at', { ascending: false })
        .order('id', { ascending: false });

      if (cursor?.created_at && cursor?.id) {
        const cAt = String(cursor.created_at).replace(/[,()]/g, '').trim();
        const cId = String(cursor.id).replace(/[,()]/g, '').trim();
        if (cAt && cId) {
          query = query.or(`created_at.lt.${cAt},and(created_at.eq.${cAt},id.lt.${cId})`);
        }
      }

      const { data, error } = await query.limit(safeLimit + 1);
      if (error) {
        console.error('Error fetching remote user add balance requests:', error);
        return { requests: [], hasMore: false, nextCursor: null };
      }

      const raw = data || [];
      const hasMore = raw.length > safeLimit;
      const pageRows = hasMore ? raw.slice(0, safeLimit) : raw;
      const lastRow = pageRows.length > 0 ? pageRows[pageRows.length - 1] : null;
      const nextCursor: WalletCursor | null =
        hasMore && lastRow?.created_at && lastRow?.id
          ? { created_at: String(lastRow.created_at), id: String(lastRow.id) }
          : null;

      return {
        requests: pageRows.map((row) => parseSupabaseRow(row)),
        hasMore,
        nextCursor,
      };
    } catch (err) {
      console.error('Error fetching remote user add balance requests:', err);
      return { requests: [], hasMore: false, nextCursor: null };
    }
  };

  if (isFirstPage) {
    if (forceRefresh) {
      addBalancePage1Cache.delete(userId);
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.addBalanceFirstPage(userId) });
    } else {
      const cached = addBalancePage1Cache.get(userId);
      if (cached && cached.expiresAt > Date.now()) {
        return cached.data;
      }
    }

    const res = await queryClient.fetchQuery({
      queryKey: QUERY_KEYS.addBalanceFirstPage(userId),
      staleTime: ADD_BALANCE_CACHE_TTL_MS,
      gcTime: ADD_BALANCE_CACHE_TTL_MS * 5,
      queryFn: runFetch,
    });
    addBalancePage1Cache.set(userId, {
      data: res,
      expiresAt: Date.now() + ADD_BALANCE_CACHE_TTL_MS,
    });
    return res;
  }

  return runFetch();
}

/**
 * Fetch latest Add Balance Requests (first page of 50) for a specific User.
 */
export async function getUserAddBalanceRequests(userId: string): Promise<AddBalanceRequest[]> {
  if (!userId) return [];
  const { requests } = await getUserAddBalanceRequestsPage(userId, { limit: ADD_BALANCE_PAGE_SIZE });
  return requests;
}

/**
 * Fetch all Add Balance Requests for Admin directly from Supabase server
 */
export async function getAllAddBalanceRequests(): Promise<AddBalanceRequest[]> {
  try {
    const { data, error } = await supabase
      .from('premium_video_requests')
      .select('id, user_id, user_name, user_email, user_phone, payment_method, payment_number, sender_number, trx_id, amount, status, admin_note, created_at, approved_at')
      .like('payment_method', 'ADD_BALANCE|%')
      .order('created_at', { ascending: false })
      .limit(100);

    if (error) {
      console.error('Error fetching remote admin add balance requests:', error);
      return [];
    }

    return (data || []).map(row => parseSupabaseRow(row));
  } catch (err) {
    console.error('Error fetching remote admin add balance requests:', err);
    return [];
  }
}

/**
 * Approve an Add Balance Request (Admin Action)
 * This immediately credits the user's unified wallet balance on the Supabase server!
 */
export async function approveAddBalanceRequest(
  requestId: string,
  adminNote?: string
): Promise<{ success: boolean; request: AddBalanceRequest; newBalance: number }> {
  const { data: row, error: fetchErr } = await supabase
    .from('premium_video_requests')
    .select('id, user_id, user_name, user_email, user_phone, payment_method, payment_number, sender_number, trx_id, amount, status, admin_note, created_at, approved_at')
    .eq('id', requestId)
    .maybeSingle();

  if (fetchErr || !row) {
    throw new Error('রিকোয়েস্টটি সার্ভারে পাওয়া যায়নি!');
  }

  const target = parseSupabaseRow(row);
  if (target.status === 'approved') {
    throw new Error('এই রিকোয়েস্টটি ইতোমধ্যে অনুমোদিত হয়েছে!');
  }

  const now = new Date().toISOString();
  const finalNote = adminNote?.trim() || 'Admin Approved & Balance Credited';

  const { data: rpcRes, error: rpcErr } = await supabase.rpc('admin_approve_add_balance', {
    p_request_id: requestId,
    p_admin_note: finalNote,
  });

  if (rpcErr) {
    throw new Error(rpcErr.message || 'ব্যালেন্স অনুমোদন করতে সমস্যা হয়েছে।');
  }

  const newBalance = Number((rpcRes as any)?.new_balance ?? 0);

  target.status = 'approved';
  target.approvedAt = now;
  target.adminNote = finalNote;

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('bexo_wallet_updated', { detail: { userId: target.userId, newBalance } }));
    window.dispatchEvent(new CustomEvent('bexo_add_balance_updated', { detail: { requestId: target.id } }));
  }

  return { success: true, request: target, newBalance };
}

/**
 * Reject an Add Balance Request (Admin Action)
 */
export async function rejectAddBalanceRequest(
  requestId: string,
  reason: string
): Promise<{ success: boolean; request: AddBalanceRequest }> {
  const { data: row, error: fetchErr } = await supabase
    .from('premium_video_requests')
    .select('id, user_id, user_name, user_email, user_phone, payment_method, payment_number, sender_number, trx_id, amount, status, admin_note, created_at, approved_at')
    .eq('id', requestId)
    .maybeSingle();

  if (fetchErr || !row) {
    throw new Error('রিকোয়েস্টটি সার্ভারে পাওয়া যায়নি!');
  }

  const currentStatus = String(row.status || 'pending').toLowerCase();
  if (currentStatus !== 'pending') {
    throw new Error(`এই রিকোয়েস্টটি ইতোমধ্যেই ${row.status} অবস্থায় রয়েছে!`);
  }

  const target = parseSupabaseRow(row);
  target.status = 'rejected';
  target.adminNote = reason?.trim() || 'অ্যাডমিন কর্তৃক বাতিল করা হয়েছে।';

  const { data: updatedRow, error: updateErr } = await supabase
    .from('premium_video_requests')
    .update({
      status: 'rejected',
      admin_note: target.adminNote
    })
    .eq('id', target.id)
    .eq('status', 'pending')
    .select('id')
    .maybeSingle();

  if (updateErr) {
    console.error('Error rejecting add balance request:', updateErr);
    throw new Error(updateErr.message || 'রিকোয়েস্ট বাতিল করতে সমস্যা হয়েছে।');
  }

  if (!updatedRow) {
    throw new Error('রিকোয়েস্টটির স্ট্যাটাস ইতোমধ্যেই পরিবর্তিত হয়েছে।');
  }

  broadcastUpdate();
  return { success: true, request: target };
}

// -------------------------------------------------------------
// HELPER: PARSE SUPABASE ROW
// -------------------------------------------------------------
function parseSupabaseRow(row: any): AddBalanceRequest {
  const parts = (row.payment_method || '').split('|');
  const paymentMethod = parts[1] || 'bKash';
  const profileId = parts[2] || getProfileShortId(row.user_id);
  const reference = parts[3] || profileId;

  return {
    id: row.id,
    userId: row.user_id,
    userName: row.user_name || 'Reseller',
    userEmail: row.user_email || '',
    userPhone: row.sender_number || row.user_phone || '',
    userProfileId: profileId,
    paymentMethod,
    paymentNumber: row.payment_number || '',
    senderNumber: row.sender_number || row.user_phone || '',
    trxId: row.trx_id || '',
    reference,
    amount: Number(row.amount) || 0,
    status: row.status || 'pending',
    adminNote: row.admin_note,
    createdAt: row.created_at || new Date().toISOString(),
    approvedAt: row.approved_at
  };
}
