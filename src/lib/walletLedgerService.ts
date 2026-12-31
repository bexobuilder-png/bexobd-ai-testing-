import { supabase } from './supabase';
import { queryClient, QUERY_KEYS, WALLET_HISTORY_STALE_TIME_MS } from './queryClient';
import { getCachedSiteSocialSettings } from './siteSettingsService';

export interface WalletTransaction {
  id: string;
  user_id: string;
  trx_type: 'credit' | 'debit';
  amount: number;
  running_balance: number;
  title: string;
  details?: string;
  reference_id?: string;
  reference_type?: 'withdrawal' | 'order_delivery' | 'order_advance' | 'order_return_refund' | 'order_return_charge' | 'withdrawal_refund' | 'admin_adjustment' | 'passive_commission' | 'passive_withdrawal';
  status?: string;
  created_at: string;
}

export interface WalletCursor {
  created_at: string;
  id: string;
}

export interface WithdrawalRecord {
  id: string;
  user_id: string;
  amount: number;
  payment_method: string;
  account_number: string;
  account_type: string;
  bank_name: string;
  account_holder: string;
  status: string;
  admin_note: string;
  trx_id: string;
  is_passive: boolean;
  created_at: string;
}

export interface WithdrawalsPageResult {
  withdrawals: WithdrawalRecord[];
  hasMore: boolean;
  nextCursor: WalletCursor | null;
}

/**
 * Generates a valid RFC4122 v4 UUID (36 characters) for PostgreSQL UUID primary keys
 */
export function generateUUID(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

const WALLET_CACHE_TTL_MS = Math.max(60_000, WALLET_HISTORY_STALE_TIME_MS);
const DEFAULT_WALLET_PAGE_SIZE = 50;

const trxPage1InFlight = new Map<string, Promise<WalletTransactionsPageResult>>();
const trxPage1ShortCache = new Map<string, { data: WalletTransactionsPageResult; expiresAt: number }>();
const withdrawalsPage1ShortCache = new Map<string, { data: WithdrawalsPageResult; expiresAt: number }>();
const balanceInFlight = new Map<string, Promise<number>>();
const balanceShortCache = new Map<string, { value: number; expiresAt: number }>();
let balanceRpcUnavailable = false;

export interface WalletTransactionsPageResult {
  transactions: WalletTransaction[];
  hasMore: boolean;
  nextCursor: WalletCursor | null;
  nextOffset: number;
}

function sanitizeCursorValue(raw: string): string {
  return String(raw || '').replace(/[,()]/g, '').trim();
}

export function invalidateWalletLedgerCache(userId?: string): void {
  if (userId) {
    for (const key of Array.from(trxPage1ShortCache.keys())) {
      if (key.startsWith(`${userId}:`)) {
        trxPage1ShortCache.delete(key);
      }
    }
    withdrawalsPage1ShortCache.delete(userId);
    balanceShortCache.delete(userId);
    void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.walletBalance(userId) });
    void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.walletTransactionsFirstPage(userId, false) });
    void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.walletTransactionsFirstPage(userId, true) });
    void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.withdrawalsFirstPage(userId) });
  } else {
    trxPage1ShortCache.clear();
    withdrawalsPage1ShortCache.clear();
    balanceShortCache.clear();
    void queryClient.invalidateQueries({ queryKey: ['dashboard', 'wallet_balance'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard', 'wallet_transactions_page1'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard', 'withdrawals_page1'] });
  }
}

if (typeof window !== 'undefined') {
  const clearAll = () => {
    invalidateWalletLedgerCache();
  };
  window.addEventListener('bexo_wallet_updated', clearAll);
  window.addEventListener('bexo_add_balance_updated', clearAll);
  window.addEventListener('bexo_orders_updated', clearAll);
}

async function fetchWalletTransactionsPageUncached(
  userId: string,
  safeLimit: number,
  cursor: WalletCursor | null,
  safeOffset: number,
  includePassive: boolean
): Promise<WalletTransactionsPageResult> {
  let query = supabase
    .from('wallet_transactions')
    .select('id, user_id, trx_type, amount, running_balance, title, details, reference_id, reference_type, status, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false });

  if (cursor?.created_at && cursor?.id) {
    const cAt = sanitizeCursorValue(cursor.created_at);
    const cId = sanitizeCursorValue(cursor.id);
    if (cAt && cId) {
      query = query.or(`created_at.lt.${cAt},and(created_at.eq.${cAt},id.lt.${cId})`);
    }
    query = query.limit(safeLimit + 1);
  } else if (safeOffset > 0) {
    query = query.range(safeOffset, safeOffset + safeLimit);
  } else {
    query = query.limit(safeLimit + 1);
  }

  const { data: rows, error: trxErr } = await query;

  if (trxErr) {
    console.error('Supabase wallet_transactions query error:', trxErr);
    return { transactions: [], hasMore: false, nextCursor: null, nextOffset: safeOffset };
  }

  const rawRows = rows || [];
  const hasMore = rawRows.length > safeLimit;
  const pageRows = hasMore ? rawRows.slice(0, safeLimit) : rawRows;
  const lastRawRow = pageRows.length > 0 ? pageRows[pageRows.length - 1] : null;
  const nextCursor: WalletCursor | null =
    hasMore && lastRawRow?.created_at && lastRawRow?.id
      ? { created_at: String(lastRawRow.created_at), id: String(lastRawRow.id) }
      : null;

  let transactions: WalletTransaction[] = pageRows.map((t: any) => ({
    id: t.id,
    user_id: t.user_id,
    trx_type: t.trx_type as 'credit' | 'debit',
    amount: Number(t.amount) || 0,
    running_balance: Number(t.running_balance) || 0,
    title: t.title,
    details: t.details || '',
    reference_id: t.reference_id || '',
    reference_type: t.reference_type,
    status: t.status || 'completed',
    created_at: t.created_at
  }));

  // Only merge latest pending Add Balance / Withdrawal statuses on page 1 (capped <= 20 each so total first-load rows <= 100)
  const isFirstPage = !cursor && safeOffset === 0;
  if (isFirstPage) {
    const extraTransactions: WalletTransaction[] = [];
    const latestBal = transactions.length > 0 ? Number(transactions[0].running_balance) || 0 : 0;

    try {
      const [addBalRes, wthRes] = await Promise.all([
        supabase
          .from('premium_video_requests')
          .select('id, user_id, user_phone, payment_method, sender_number, trx_id, amount, status, admin_note, created_at')
          .eq('user_id', userId)
          .like('payment_method', 'ADD_BALANCE|%')
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .limit(20),
        supabase
          .from('withdrawals')
          .select('id, user_id, amount, payment_method, account_number, status, created_at')
          .eq('user_id', userId)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .limit(20),
      ]);

      if (Array.isArray(addBalRes.data)) {
        for (const row of addBalRes.data) {
          const parts = (row.payment_method || '').split('|');
          const method = parts[1] || 'bKash';
          const profileId = parts[2] || '';
          const reference = parts[3] || profileId;
          const reqStatus = (row.status || 'pending').toLowerCase();
          const amt = Number(row.amount) || 0;
          const refTrxId = row.trx_id || row.id;

          const matchedTrx = transactions.find(
            (t) => t.id === row.id || t.reference_id === refTrxId || t.reference_id === row.id
          );

          if (matchedTrx) {
            if (reqStatus === 'approved') matchedTrx.status = 'completed';
            else if (reqStatus === 'rejected') matchedTrx.status = 'rejected';
            else if (reqStatus === 'pending') matchedTrx.status = 'pending';
          } else if (reqStatus === 'pending' || reqStatus === 'rejected') {
            extraTransactions.push({
              id: row.id || `AB-REQ-${Date.now()}`,
              user_id: userId,
              trx_type: 'credit',
              amount: amt,
              running_balance: latestBal,
              title:
                reqStatus === 'pending'
                  ? `অ্যাড টু ${method} (${amt} টাকা - পেন্ডিং)`
                  : `অ্যাড টু ${method} (ডিপোজিট বাতিল)`,
              details: `পেমেন্ট মাধ্যম: ${method} | সেন্ডার: ${row.sender_number || row.user_phone} | TrxID: ${row.trx_id} | রেফারেন্স: ${reference} ${row.admin_note ? `| নোট: ${row.admin_note}` : ''}`,
              reference_id: row.trx_id || row.id,
              reference_type: 'admin_adjustment',
              status: reqStatus === 'pending' ? 'pending' : 'rejected',
              created_at: row.created_at || new Date().toISOString()
            });
          }
        }
      }

      if (Array.isArray(wthRes.data)) {
        for (const w of wthRes.data) {
          const wStatus = (w.status || 'pending').toLowerCase();
          const wAmt = Number(w.amount) || 0;
          const wMethod = w.payment_method || 'bKash';
          const wAccount = w.account_number || '';
          const refId = w.id;

          const matchedTrx = transactions.find(
            (t) => t.id === w.id || (t.reference_id && t.reference_id === refId)
          );

          if (matchedTrx) {
            if (wStatus === 'completed' || wStatus === 'approved') matchedTrx.status = 'completed';
            else if (wStatus === 'rejected') matchedTrx.status = 'rejected';
            else if (wStatus === 'pending' || wStatus === 'processing') matchedTrx.status = 'pending';
          } else if (wStatus === 'pending' || wStatus === 'processing') {
            extraTransactions.push({
              id: w.id || `WTH-${Date.now()}`,
              user_id: userId,
              trx_type: 'debit',
              amount: wAmt,
              running_balance: latestBal,
              title: `${wMethod} - টাকা উত্তোলন রিকোয়েস্ট (${wAmt} টাকা - পেন্ডিং)`,
              details: `অ্যাকাউন্ট: ${wAccount} | পেমেন্ট মেথড: ${wMethod} | স্ট্যাটাস: পেন্ডিং প্রসেসিং`,
              reference_id: w.id,
              reference_type: 'withdrawal',
              status: 'pending',
              created_at: w.created_at || new Date().toISOString()
            });
          }
        }
      }
    } catch (e) {
      console.warn('Note fetching pending ledger requests:', e);
    }

    if (extraTransactions.length > 0) {
      transactions = [...extraTransactions, ...transactions];
      transactions.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    }
  }

  if (!includePassive) {
    transactions = transactions.filter(
      (t) => t.reference_type !== 'passive_commission' && t.reference_type !== 'passive_withdrawal'
    );
  }

  return {
    transactions,
    hasMore,
    nextCursor,
    nextOffset: safeOffset + pageRows.length
  };
}

export const walletLedgerService = {
  /**
   * Fetch a single descending page of wallet transactions (default 50 rows, cursor on (created_at, id)).
   * Page 1 is cached for >= 60s in both in-memory cache and React Query.
   */
  async getUserTransactionsPage(
    userId: string,
    options?: {
      limit?: number;
      cursor?: WalletCursor | null;
      offset?: number;
      includePassive?: boolean;
      forceRefresh?: boolean;
    }
  ): Promise<WalletTransactionsPageResult> {
    if (!userId) return { transactions: [], hasMore: false, nextCursor: null, nextOffset: 0 };

    const safeLimit = Math.min(50, Math.max(10, options?.limit ?? DEFAULT_WALLET_PAGE_SIZE));
    const cursor = options?.cursor ?? null;
    const safeOffset = Math.max(0, options?.offset ?? 0);
    const includePassive = Boolean(options?.includePassive);
    const forceRefresh = Boolean(options?.forceRefresh);
    const isFirstPage = !cursor && safeOffset === 0 && safeLimit === DEFAULT_WALLET_PAGE_SIZE;

    try {
      if (isFirstPage) {
        const memKey = `${userId}:${includePassive ? '1' : '0'}:${safeLimit}`;
        if (forceRefresh) {
          trxPage1ShortCache.delete(memKey);
          void queryClient.invalidateQueries({
            queryKey: QUERY_KEYS.walletTransactionsFirstPage(userId, includePassive),
          });
        } else {
          const memCached = trxPage1ShortCache.get(memKey);
          if (memCached && memCached.expiresAt > Date.now()) {
            return memCached.data;
          }
        }

        const existingPromise = trxPage1InFlight.get(memKey);
        if (existingPromise) {
          return existingPromise;
        }

        const p = (async (): Promise<WalletTransactionsPageResult> => {
          try {
            const result = await queryClient.fetchQuery({
              queryKey: QUERY_KEYS.walletTransactionsFirstPage(userId, includePassive),
              staleTime: WALLET_CACHE_TTL_MS,
              gcTime: WALLET_CACHE_TTL_MS * 5,
              queryFn: () =>
                fetchWalletTransactionsPageUncached(userId, safeLimit, null, 0, includePassive),
            });
            trxPage1ShortCache.set(memKey, {
              data: result,
              expiresAt: Date.now() + WALLET_CACHE_TTL_MS,
            });
            return result;
          } finally {
            trxPage1InFlight.delete(memKey);
          }
        })();

        trxPage1InFlight.set(memKey, p);
        return p;
      }

      return await fetchWalletTransactionsPageUncached(
        userId,
        safeLimit,
        cursor,
        safeOffset,
        includePassive
      );
    } catch (err) {
      console.error('Supabase wallet_transactions page fetch exception:', err);
      return { transactions: [], hasMore: false, nextCursor: null, nextOffset: safeOffset };
    }
  },

  /**
   * Fetch a single descending page of withdrawals (50 per page, cursor on (created_at, id)).
   * Page 1 is cached for >= 60s in both in-memory cache and React Query.
   */
  async getUserWithdrawalsPage(
    userId: string,
    options?: {
      limit?: number;
      cursor?: WalletCursor | null;
      forceRefresh?: boolean;
    }
  ): Promise<WithdrawalsPageResult> {
    if (!userId) return { withdrawals: [], hasMore: false, nextCursor: null };

    const safeLimit = Math.min(50, Math.max(10, options?.limit ?? DEFAULT_WALLET_PAGE_SIZE));
    const cursor = options?.cursor ?? null;
    const forceRefresh = Boolean(options?.forceRefresh);
    const isFirstPage = !cursor && safeLimit === DEFAULT_WALLET_PAGE_SIZE;

    const runQuery = async (): Promise<WithdrawalsPageResult> => {
      const buildBase = (cols: string) => {
        let q = supabase
          .from('withdrawals')
          .select(cols)
          .eq('user_id', userId)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false });

        if (cursor?.created_at && cursor?.id) {
          const cAt = sanitizeCursorValue(cursor.created_at);
          const cId = sanitizeCursorValue(cursor.id);
          if (cAt && cId) {
            q = q.or(`created_at.lt.${cAt},and(created_at.eq.${cAt},id.lt.${cId})`);
          }
        }
        return q.limit(safeLimit + 1);
      };

      let { data, error } = await buildBase(
        'id, user_id, amount, payment_method, account_number, account_type, bank_name, account_holder, status, admin_note, trx_id, is_passive, created_at'
      );

      if (
        error &&
        (error.code === '42703' ||
          error.code === 'PGRST204' ||
          (error.message || '').includes('is_passive'))
      ) {
        const fallback = await buildBase(
          'id, user_id, amount, payment_method, account_number, account_type, bank_name, account_holder, status, admin_note, trx_id, created_at'
        );
        data = fallback.data as any;
        error = fallback.error;
      }

      if (error) {
        throw error;
      }

      const raw = data || [];
      const hasMore = raw.length > safeLimit;
      const pageRows = hasMore ? raw.slice(0, safeLimit) : raw;
      const lastRow: any = pageRows.length > 0 ? pageRows[pageRows.length - 1] : null;
      const nextCursor: WalletCursor | null =
        hasMore && lastRow?.created_at && lastRow?.id
          ? { created_at: String(lastRow.created_at), id: String(lastRow.id) }
          : null;

      return {
        withdrawals: pageRows.map((w: any) => ({
          id: w.id,
          user_id: w.user_id,
          amount: Number(w.amount) || 0,
          payment_method: w.payment_method || 'bKash',
          account_number: w.account_number || '',
          account_type: w.account_type || 'Personal',
          bank_name: w.bank_name || '',
          account_holder: w.account_holder || '',
          status: w.status || 'Pending',
          admin_note: w.admin_note || '',
          trx_id: w.trx_id || '',
          is_passive: Boolean(w.is_passive),
          created_at: w.created_at || new Date().toISOString(),
        })),
        hasMore,
        nextCursor,
      };
    };

    if (isFirstPage) {
      if (forceRefresh) {
        withdrawalsPage1ShortCache.delete(userId);
        void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.withdrawalsFirstPage(userId) });
      } else {
        const mem = withdrawalsPage1ShortCache.get(userId);
        if (mem && mem.expiresAt > Date.now()) {
          return mem.data;
        }
      }

      const res = await queryClient.fetchQuery({
        queryKey: QUERY_KEYS.withdrawalsFirstPage(userId),
        staleTime: WALLET_CACHE_TTL_MS,
        gcTime: WALLET_CACHE_TTL_MS * 5,
        queryFn: runQuery,
      });
      withdrawalsPage1ShortCache.set(userId, {
        data: res,
        expiresAt: Date.now() + WALLET_CACHE_TTL_MS,
      });
      return res;
    }

    return runQuery();
  },

  /**
   * Get recent transactions for a specific user (latest page of 50 rows, cached >= 60s).
   */
  async getUserTransactions(
    userId: string,
    includePassive = false,
    limit = DEFAULT_WALLET_PAGE_SIZE
  ): Promise<WalletTransaction[]> {
    if (!userId) return [];
    const safeLimit = Math.min(50, Math.max(10, limit));
    const { transactions } = await this.getUserTransactionsPage(userId, {
      limit: safeLimit,
      cursor: null,
      includePassive,
    });
    return transactions;
  },

  /**
   * Get the current withdrawable balance for a user
   */
  async getUserBalance(userId: string): Promise<number> {
    if (!userId) return 0;

    const cachedBal = balanceShortCache.get(userId);
    if (cachedBal && cachedBal.expiresAt > Date.now()) {
      return cachedBal.value;
    }

    const existing = balanceInFlight.get(userId);
    if (existing) {
      return existing;
    }

    const fetchBalancePromise = (async (): Promise<number> => {
      try {
        if (!balanceRpcUnavailable) {
          const { data: profileRow, error: profileErr } = await supabase.from('profiles').select('wallet_balance').eq('id', userId).maybeSingle(); if (!profileErr && profileRow) { const profileBal = Math.max(0, Number((profileRow as any).wallet_balance) || 0); balanceShortCache.set(userId, { value: profileBal, expiresAt: Date.now() + WALLET_CACHE_TTL_MS }); return profileBal; } const { data: { session } } = await supabase.auth.getSession(); const { data: rpcBal, error: rpcErr } = (session?.user?.id === userId ? await supabase.rpc('get_my_wallet_balance') : { data: null, error: null }) as any; // get_my_wallet_balance uses auth.uid(), so only use it for the signed-in user, never for an admin viewing another user
          if (!rpcErr && rpcBal !== null && rpcBal !== undefined) {
            const numericBal = Math.max(0, Number(rpcBal) || 0);
            balanceShortCache.set(userId, { value: numericBal, expiresAt: Date.now() + WALLET_CACHE_TTL_MS });
            return numericBal;
          }
          if (
            rpcErr &&
            (rpcErr.code === '42883' ||
              rpcErr.code === 'PGRST202' ||
              /does not exist|could not find the function/i.test(String(rpcErr.message || '')))
          ) {
            balanceRpcUnavailable = true;
          }
        }

        // Targeted latest-row fallback (never downloads full transaction history)
        const { data: latestRows } = await supabase
          .from('wallet_transactions')
          .select('running_balance, reference_type')
          .eq('user_id', userId)
          .order('created_at', { ascending: false })
          .limit(10);

        const latestMainRow = (latestRows || []).find(
          (r: any) => r.reference_type !== 'passive_commission' && r.reference_type !== 'passive_withdrawal'
        );
        const bal = latestMainRow ? Math.max(0, Number(latestMainRow.running_balance) || 0) : 0;
        balanceShortCache.set(userId, { value: bal, expiresAt: Date.now() + WALLET_CACHE_TTL_MS });
        return bal;
      } finally {
        balanceInFlight.delete(userId);
      }
    })();

    balanceInFlight.set(userId, fetchBalancePromise);
    return fetchBalancePromise;
  },

  /**
   * Create a new transaction in Supabase wallet_transactions
   */
  async createTransaction(payload: {
    userId: string;
    trxType: 'credit' | 'debit';
    amount: number;
    title: string;
    details?: string;
    referenceId?: string;
    referenceType?: 'withdrawal' | 'order_delivery' | 'order_advance' | 'order_return_refund' | 'order_return_charge' | 'withdrawal_refund' | 'admin_adjustment' | 'passive_commission' | 'passive_withdrawal';
    status?: string;
    customDate?: string;
    idempotencyKey?: string;
  }): Promise<WalletTransaction> {
    const {
      userId,
      trxType,
      amount,
      title,
      details,
      referenceId,
      referenceType,
      status,
      customDate,
      idempotencyKey,
    } = payload;

    if (!userId) {
      throw new Error('ইউজার আইডি পাওয়া যায়নি (User ID is required)।');
    }

    const cleanAmount = Math.abs(Number(amount) || 0);
    if (cleanAmount <= 0) {
      throw new Error('টাকার পরিমাণ ০ এর বেশি হতে হবে।');
    }

    const effectiveIdemKey = (idempotencyKey || generateUUID()).trim();
    const { data, error: rpcErr } = await supabase.rpc('create_wallet_transaction_atomic', {
      p_user_id: userId,
      p_trx_type: trxType,
      p_amount: cleanAmount,
      p_title: title,
      p_details: details || '',
      p_reference_id: referenceId || '',
      p_reference_type: referenceType || 'admin_adjustment',
      p_status: status || 'completed',
      p_idempotency_key: effectiveIdemKey,
      p_created_at: customDate || null,
    });

    if (rpcErr || !data) {
      console.error('Supabase atomic wallet transaction error:', rpcErr);
      throw new Error(rpcErr?.message || 'ওয়ালেট লেনদেন সংরক্ষণ করতে সমস্যা হয়েছে।');
    }

    const row = data as Record<string, any>;
    const newBalance = Number(row.running_balance) || 0;
    const newTrx: WalletTransaction = {
      id: String(row.id || effectiveIdemKey),
      user_id: String(row.user_id || userId),
      trx_type: (row.trx_type === 'debit' ? 'debit' : 'credit'),
      amount: Number(row.amount) || cleanAmount,
      running_balance: newBalance,
      title: String(row.title ?? title),
      details: String(row.details ?? details ?? ''),
      reference_id: String(row.reference_id ?? referenceId ?? ''),
      reference_type: row.reference_type || referenceType || 'admin_adjustment',
      status: String(row.status ?? status ?? 'completed'),
      created_at: String(row.created_at || customDate || new Date().toISOString()),
    };

    invalidateWalletLedgerCache(userId);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('bexo_wallet_updated', { detail: { userId, transaction: newTrx, newBalance } }));
    }

    return newTrx;
  },

  /**
   * Check how many orders of this reseller have been completely delivered
   * AND had their profit credited to the reseller's wallet balance on the server
   */
  async getCompletedDeliveredOrdersCount(userId: string): Promise<number> {
    if (!userId) return 0;

    try {
      const [ordersCountRes, trxCountRes] = await Promise.all([
        supabase
          .from('orders')
          .select('id', { count: 'exact', head: true })
          .eq('user_id', userId)
          .or('order_status.ilike.delivered,delivery_status.ilike.delivered'),
        supabase
          .from('wallet_transactions')
          .select('id', { count: 'exact', head: true })
          .eq('user_id', userId)
          .eq('reference_type', 'order_delivery'),
      ]);

      return Math.min(ordersCountRes.count || 0, trxCountRes.count || 0);
    } catch (err) {
      console.error('Error checking completed delivered orders count:', err);
      return 0;
    }
  },

  /**
   * Deduct advance delivery charge from reseller's wallet balance atomically via server-side RPC
   */
  async recordOrderAdvanceCharge(payload: {
    userId: string;
    amount: number;
    orderNumber: string;
    customerName: string;
    paymentType?: 'delivery_charge' | 'full_payment';
  }): Promise<WalletTransaction> {
    const { userId, amount, orderNumber, customerName, paymentType = 'delivery_charge' } = payload;
    const chargeAmount = Math.max(0, Number(amount) || 0);

    const { data, error } = await supabase.rpc('pay_order_advance_wallet_secure', {
      p_order_number: orderNumber,
      p_amount: chargeAmount,
      p_payment_type: paymentType,
    });

    if (error) {
      throw new Error(error.message || 'অগ্রিম ডেলিভারি চার্জ পেমেন্ট সম্পন্ন করা যায়নি।');
    }

    invalidateWalletLedgerCache(userId);
    const res: any = data || {};
    const newBal = Number(res.new_balance ?? 0);

    return {
      id: res.transaction_id || generateUUID(),
      user_id: userId,
      trx_type: 'debit',
      amount: chargeAmount,
      running_balance: newBal,
      title: `${customerName || 'গ্রাহক'} - অর্ডারের অগ্রিম ডেলিভারি চার্জ কর্তন (${chargeAmount} টাকা)`,
      details: `অর্ডার #${orderNumber} এর অগ্রিম ডেলিভারি চার্জ ওয়ালেট থেকে পরিশোধিত`,
      reference_id: orderNumber,
      reference_type: 'order_advance',
      status: 'completed',
      created_at: new Date().toISOString()
    };
  },

  /**
   * Record Order Delivery profit into the reseller's balance
   */
  async recordOrderDelivery(order: any, profitAmount?: number): Promise<WalletTransaction | null> {
    if (!order) return null;
    const userId = order.user_id;
    if (!userId) return null;

    // Check if delivery profit is already recorded for this order (targeted 1-row lookup)
    const refCandidates = Array.from(new Set([order.id, order.order_number].filter(Boolean).map(String)));
    if (refCandidates.length > 0) {
      const { data: existingRow } = await supabase
        .from('wallet_transactions')
        .select('id')
        .eq('user_id', userId)
        .eq('reference_type', 'order_delivery')
        .in('reference_id', refCandidates)
        .limit(1)
        .maybeSingle();

      if (existingRow?.id) {
        return null;
      }
    }

    const profit = profitAmount !== undefined
      ? profitAmount
      : Number(order.reseller_profit ?? order.profit ?? 0);

    const advancePaid = Boolean(order.advance_delivery_charge || order.advance_paid || order.payment_status === 'Delivery Charge Paid');
    const parsedDeliveryCharge = Number(order.delivery_charge);
    const deliveryCharge =
      order.delivery_charge !== null &&
      order.delivery_charge !== undefined &&
      order.delivery_charge !== '' &&
      Number.isFinite(parsedDeliveryCharge)
        ? parsedDeliveryCharge
        : getCachedSiteSocialSettings().delivery_outside;

    const title = advancePaid
      ? `${order.customer_name || 'গ্রাহক'} - ডেলিভারি হয়েছে, অর্ডার প্রফিট ${profit} টাকা। অগ্রিম পেমেন্ট ${deliveryCharge} টাকা যোগ।`
      : `${order.customer_name || 'গ্রাহক'} - ডেলিভারি হয়েছে, অর্ডার প্রফিট ${profit} টাকা।`;

    const totalCredit = advancePaid ? profit + deliveryCharge : profit;

    return await this.createTransaction({
      userId,
      trxType: 'credit',
      amount: totalCredit,
      title,
      details: `অর্ডার #${order.order_number} সফলভাবে ডেলিভারি সম্পন্ন`,
      referenceId: order.order_number || order.id,
      referenceType: 'order_delivery',
      idempotencyKey: `order_delivery_${order.order_number || order.id}`
    });
  },

  /**
   * Record Order Return with Delivery Charge Refund
   */
  async recordOrderReturnRefund(order: any, refundAmount?: number): Promise<WalletTransaction | null> {
    if (!order) return null;
    const userId = order.user_id;
    if (!userId) return null;

    const parsedOrderCharge = Number(order.delivery_charge);
    const effectiveRefund =
      refundAmount !== undefined && Number.isFinite(refundAmount)
        ? refundAmount
        : order.delivery_charge !== null &&
            order.delivery_charge !== undefined &&
            order.delivery_charge !== '' &&
            Number.isFinite(parsedOrderCharge)
          ? parsedOrderCharge
          : getCachedSiteSocialSettings().delivery_outside;

    const title = `${order.customer_name || 'গ্রাহক'} - রিটার্ন, অগ্রিম পেমেন্ট ফেরত দেয়া হয়েছে।`;

    return await this.createTransaction({
      userId,
      trxType: 'credit',
      amount: effectiveRefund,
      title,
      details: `অর্ডার #${order.order_number} রিটার্ন ও ডেলিভারি চার্জ রিফান্ড`,
      referenceId: order.order_number || order.id,
      referenceType: 'order_return_refund',
      idempotencyKey: `order_return_refund_${order.order_number || order.id}`
    });
  },

  /**
   * Record Order Return with Charge Deducted (0 or charge amount)
   */
  async recordOrderReturnCharge(order: any, chargeAmount: number = 0): Promise<WalletTransaction | null> {
    if (!order) return null;
    const userId = order.user_id;
    if (!userId) return null;

    const title = `${order.customer_name || 'গ্রাহক'} - রিটার্ন, চার্জ কর্তন হয়েছে।`;

    return await this.createTransaction({
      userId,
      trxType: 'debit',
      amount: chargeAmount,
      title,
      details: `অর্ডার #${order.order_number} রিটার্ন (চার্জ কর্তন)`,
      referenceId: order.order_number || order.id,
      referenceType: 'order_return_charge',
      idempotencyKey: `order_return_charge_${order.order_number || order.id}`
    });
  },

  /**
   * Record a Withdrawal request
   */
  async recordWithdrawal(payload: {
    userId: string;
    amount: number;
    method: string;
    accountNumber: string;
    referenceId?: string;
    status?: string;
  }): Promise<WalletTransaction> {
    const { userId, amount, method, accountNumber, referenceId, status } = payload;
    const title = `${method} - টাকা উত্তোলন`;

    return await this.createTransaction({
      userId,
      trxType: 'debit',
      amount,
      title,
      details: `অ্যাকাউন্ট: ${accountNumber}`,
      referenceId,
      referenceType: 'withdrawal',
      status: status || 'pending'
    });
  },

  /**
   * Record a Withdrawal Refund when a payout fails or is rejected
   */
  async recordWithdrawalRefund(payload: {
    userId: string;
    amount: number;
    reason?: string;
    isPassive?: boolean;
    referenceId?: string;
  }): Promise<WalletTransaction> {
    const { userId, amount, reason, isPassive, referenceId } = payload;
    const title = `${amount} টাকার পেমেন্ট ফেইল্ড হয়েছে, অ্যামাউন্ট টি আপনার ব্যালেন্সে যোগ করা হয়েছে।`;

    return await this.createTransaction({
      userId,
      trxType: 'credit',
      amount,
      title,
      details: reason || 'পেমেন্ট গেটওয়ে ইস্যু বা অ্যাডমিন রিজেকশন',
      referenceId,
      referenceType: isPassive ? 'passive_withdrawal' : 'withdrawal_refund'
    });
  },

  /**
   * Update the status and details of transactions matching a reference ID
   * (Used when Admin approves or rejects Mobile Recharge / WiFi Bill)
   */
  async updateStatusByReferenceId(referenceId: string, newStatus: string, additionalDetails?: string): Promise<void> {
    if (!referenceId) return;

    // 1. Update in Supabase
    try {
      const updatePayload: any = { status: newStatus };
      if (additionalDetails) {
        updatePayload.details = additionalDetails;
      }
      const { error } = await supabase
        .from('wallet_transactions')
        .update(updatePayload)
        .eq('reference_id', referenceId);

      if (error) {
        console.warn('Supabase wallet_transactions status update note:', error);
      }
    } catch (err) {
      console.warn('Error updating status in Supabase:', err);
    }

    // 2. Emit notification event
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('bexo_wallet_updated', { detail: { referenceId, newStatus } }));
    }
  },

  /**
   * Clear all transactions for a user
   */
  async clearAllTransactions(userId: string): Promise<void> {
    if (!userId) return;
    try {
      await supabase.from('wallet_transactions').delete().eq('user_id', userId);
    } catch (e) {
      console.error(e);
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('bexo_wallet_updated', { detail: { userId } }));
    }
  },

  /**
   * Get the current passive income balance for a user
   */
  async getPassiveBalance(userId: string): Promise<number> {
    if (!userId) return 0;
    const { data } = await supabase
      .from('wallet_transactions')
      .select('running_balance')
      .eq('user_id', userId)
      .in('reference_type', ['passive_commission', 'passive_withdrawal'])
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    
    return Number(data?.running_balance) || 0;
  }
};
