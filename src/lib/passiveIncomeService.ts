import { supabase } from './supabase';
import { walletLedgerService, invalidateWalletLedgerCache } from './walletLedgerService';
import {
  getBatchedVideoSettingRow,
  upsertVideoSettingInBatchCache,
} from './videoSettingsBatchService';

export interface PassiveTransaction {
  id: string;
  user_id: string;
  amount: number;
  type: 'commission' | 'withdrawal';
  status: 'pending' | 'completed' | 'failed';
  reference_id?: string;
  created_at: string;
}

export interface PassiveStats {
  balance: number;
  totalEarned: number;
  totalWithdrawn: number;
  pendingCommission: number;
  teamDeliveredOrders: number;
  referralCount: number;
}

export interface PassiveIncomeSettings {
  enabled: boolean;
  required_orders: number;
  commission_per_product: number;
  min_withdraw_amount: number;
  max_withdraw_amount: number;
  notice_text: string;
  updated_at?: string;
}

export const DEFAULT_PASSIVE_INCOME_SETTINGS: PassiveIncomeSettings = {
  enabled: true,
  required_orders: 7,
  commission_per_product: 1,
  min_withdraw_amount: 100,
  max_withdraw_amount: 50000,
  notice_text:
    '৭টি অর্ডার সম্পূর্ণ ডেলিভারি হলেই আপনার নিজস্ব সেলার কোড আনলক হবে এবং প্রতিটি ডেলিভারি প্রোডাক্টে ১ টাকা কমিশন পাবেন।',
};

const SETTINGS_ROW_ID = 'passive_income_settings';
const SETTINGS_CACHE_KEY = 'bexo_passive_income_settings_cache';

export interface AdminPassiveOverview {
  totalReferrers: number;
  totalReferredUsers: number;
  totalCommissionPaid: number;
  totalWithdrawn: number;
  referrers: {
    id: string;
    name: string;
    email: string;
    mobile_number: string;
    referral_code: string;
    order_count: number;
    referred_count: number;
    total_commission: number;
    passive_balance: number;
  }[];
  recentCommissions: {
    id: string;
    user_id: string;
    user_name: string;
    amount: number;
    title: string;
    details: string;
    status: string;
    created_at: string;
  }[];
}

export const passiveIncomeService = {
  async getSettings(): Promise<PassiveIncomeSettings> {
    try {
      const data = await getBatchedVideoSettingRow(SETTINGS_ROW_ID);

      if (data?.premium_group_url) {
        const parsed = JSON.parse(data.premium_group_url);
        const merged: PassiveIncomeSettings = {
          enabled: parsed.enabled !== false,
          required_orders: Math.max(1, Number(parsed.required_orders) || 7),
          commission_per_product: Math.max(0, Number(parsed.commission_per_product ?? 1)),
          min_withdraw_amount: Math.max(10, Number(parsed.min_withdraw_amount) || 100),
          max_withdraw_amount: Math.max(100, Number(parsed.max_withdraw_amount) || 50000),
          notice_text: String(parsed.notice_text || DEFAULT_PASSIVE_INCOME_SETTINGS.notice_text),
          updated_at: data.updated_at,
        };
        if (typeof localStorage !== 'undefined') {
          try {
            localStorage.setItem(SETTINGS_CACHE_KEY, JSON.stringify(merged));
          } catch {}
        }
        return merged;
      }
    } catch (err) {
      console.warn('Error fetching passive income settings:', err);
    }

    if (typeof localStorage !== 'undefined') {
      try {
        const cached = localStorage.getItem(SETTINGS_CACHE_KEY);
        if (cached) return { ...DEFAULT_PASSIVE_INCOME_SETTINGS, ...JSON.parse(cached) };
      } catch {}
    }

    return DEFAULT_PASSIVE_INCOME_SETTINGS;
  },

  async saveSettings(newSettings: Partial<PassiveIncomeSettings>): Promise<PassiveIncomeSettings> {
    const current = await this.getSettings();
    const updated: PassiveIncomeSettings = {
      ...current,
      ...newSettings,
      required_orders: Math.max(1, Number(newSettings.required_orders ?? current.required_orders) || 7),
      commission_per_product: Math.max(0, Number(newSettings.commission_per_product ?? current.commission_per_product)),
      min_withdraw_amount: Math.max(10, Number(newSettings.min_withdraw_amount ?? current.min_withdraw_amount) || 100),
      max_withdraw_amount: Math.max(100, Number(newSettings.max_withdraw_amount ?? current.max_withdraw_amount) || 50000),
      updated_at: new Date().toISOString(),
    };

    const payload = JSON.stringify(updated);
    const { error } = await supabase.from('video_settings').upsert({
      id: SETTINGS_ROW_ID,
      youtube_url: 'passive_income_config',
      premium_group_url: payload,
      premium_price: updated.commission_per_product,
      updated_at: updated.updated_at,
    });

    if (error) {
      throw new Error(error.message || 'প্যাসিভ ইনকাম সেটিংস সংরক্ষণ করা যায়নি।');
    }

    await upsertVideoSettingInBatchCache({
      id: SETTINGS_ROW_ID,
      youtube_url: 'passive_income_config',
      premium_group_url: payload,
      premium_price: updated.commission_per_product,
      updated_at: updated.updated_at || new Date().toISOString(),
    });

    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(SETTINGS_CACHE_KEY, JSON.stringify(updated));
      } catch {}
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('bexo_passive_settings_updated', { detail: updated }));
    }

    return updated;
  },

  async getStats(userId: string): Promise<PassiveStats> {
    const { data: passiveRows } = await supabase
      .from('wallet_transactions')
      .select('id, user_id, amount, reference_type, status, reference_id, created_at')
      .eq('user_id', userId)
      .in('reference_type', ['passive_commission', 'passive_withdrawal'])
      .order('created_at', { ascending: false })
      .limit(100);

    const passiveTransactions = (passiveRows || []).map((t: any) => ({
      ...t,
      amount: Number(t.amount) || 0,
    }));

    const stats = passiveTransactions.reduce(
      (acc, trx) => {
        const status = (trx.status || 'completed').toLowerCase();
        if (trx.reference_type === 'passive_commission') {
          if (status === 'completed' || status === 'approved') {
            acc.totalEarned += trx.amount;
            acc.teamDeliveredOrders += 1;
          } else if (status === 'pending' || status === 'processing') {
            acc.pendingCommission += trx.amount;
          }
        } else if (trx.reference_type === 'passive_withdrawal') {
          if (status === 'completed' || status === 'approved') {
            acc.totalWithdrawn += trx.amount;
          } else if (status === 'pending' || status === 'processing') {
            acc.pendingCommission += trx.amount;
          }
        }
        return acc;
      },
      {
        balance: 0,
        totalEarned: 0,
        totalWithdrawn: 0,
        pendingCommission: 0,
        teamDeliveredOrders: 0,
        referralCount: 0,
      }
    );

    stats.balance = await walletLedgerService.getPassiveBalance(userId);

    // Fetch exact referral count securely via RPC (without exposing other users' profiles rows)
    try {
      const { data: rpcCount, error: rpcErr } = await supabase.rpc('get_my_referral_count');
      if (!rpcErr && typeof rpcCount === 'number') {
        stats.referralCount = rpcCount;
      }
    } catch {
      // Fallback ignored under strict RLS
    }

    return stats;
  },

  async getLiveDeliveredOrderCount(userId: string, profileOrderCount = 0): Promise<number> {
    if (!userId) return profileOrderCount;
    try {
      const { data, error } = await supabase
        .from('orders')
        .select('id, order_status, delivery_status')
        .eq('user_id', userId);

      if (error || !data) return profileOrderCount;

      const deliveredFromOrders = data.filter((o: any) => {
        const os = String(o.order_status || '').toLowerCase().trim();
        const ds = String(o.delivery_status || '').toLowerCase().trim();
        return os === 'delivered' || ds === 'delivered';
      }).length;

      return Math.max(profileOrderCount, deliveredFromOrders);
    } catch {
      return profileOrderCount;
    }
  },

  async getUserReferralCode(userId: string): Promise<string | null> {
    const { data, error } = await supabase
      .from('profiles')
      .select('referral_code')
      .eq('id', userId)
      .maybeSingle();

    if (error || !data) return null;
    return data.referral_code || null;
  },

  async ensureReferralCode(userId: string, orderCount: number, requiredOrders = 7): Promise<string | null> {
    if (!userId || orderCount < requiredOrders) return null;

    const existing = await this.getUserReferralCode(userId);
    if (existing) return existing;

    // Generate/claim seller referral code securely on the server after verifying delivered orders
    try {
      const { data: claimedCode, error: rpcErr } = await supabase.rpc('claim_seller_referral_code');
      if (!rpcErr && claimedCode) {
        return String(claimedCode);
      }
    } catch (e) {
      console.warn('claim_seller_referral_code RPC note:', e);
    }

    return null;
  },

  async getTransactions(userId: string): Promise<PassiveTransaction[]> {
    const { data: passiveRows } = await supabase
      .from('wallet_transactions')
      .select('id, user_id, amount, reference_type, status, reference_id, created_at')
      .eq('user_id', userId)
      .in('reference_type', ['passive_commission', 'passive_withdrawal'])
      .order('created_at', { ascending: false })
      .limit(100);

    return (passiveRows || []).map((t: any) => ({
      id: t.id,
      user_id: t.user_id,
      amount: Number(t.amount) || 0,
      type: t.reference_type === 'passive_commission' ? 'commission' : 'withdrawal',
      status: (t.status as any) || 'completed',
      reference_id: t.reference_id,
      created_at: t.created_at,
    }));
  },

  async requestWithdrawal(userId: string, amount: number, method: string, accountInfo: string) {
    const withdrawalId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
            const r = (Math.random() * 16) | 0;
            const v = c === 'x' ? r : (r & 0x3) | 0x8;
            return v.toString(16);
          });

    const { data, error } = await supabase.rpc('submit_withdrawal_secure', {
      p_id: withdrawalId,
      p_amount: amount,
      p_method: method,
      p_account_number: accountInfo,
      p_account_type: 'Passive Income',
      p_bank_name: null,
      p_account_holder: null,
      p_is_passive: true,
    });

    if (error) {
      const code = String((error as any).code || '').toUpperCase();
      const msg = String(error.message || '').toLowerCase();
      if (
        code === 'PGRST202' ||
        code === '42883' ||
        msg.includes('could not find the function') ||
        (msg.includes('function') && msg.includes('does not exist'))
      ) {
        throw new Error(
          'উত্তোলন সেবাটি এখনো ডাটাবেসে সক্রিয় হয়নি। অনুগ্রহ করে অ্যাডমিনকে Supabase SQL রিপেয়ার স্ক্রিপ্ট রান করতে বলুন।'
        );
      }
      throw new Error(error.message || 'প্যাসিভ উইথড্র রিকোয়েস্ট পাঠানো যায়নি।');
    }

    invalidateWalletLedgerCache(userId);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('bexo_wallet_updated', { detail: { userId } }));
    }

    return {
      id: (data as any)?.withdrawal_id || withdrawalId,
      user_id: userId,
      amount,
    };
  },

  async processOrderCommissions(order: any) {
    const orderStatus = String(order?.order_status || '').toLowerCase().trim();
    const deliveryStatus = String(order?.delivery_status || '').toLowerCase().trim();
    if (!order || (orderStatus !== 'delivered' && deliveryStatus !== 'delivered')) return;

    const settings = await this.getSettings();
    if (!settings.enabled) return;

    const sellerId = order.user_id;
    if (!sellerId) return;

    // 1. Fetch seller's profile (Admin context)
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('id, referred_by_code, order_count, referral_code')
      .eq('id', sellerId)
      .maybeSingle();

    if (profileError || !profile) return;

    // Count actual delivered orders accurately from orders table
    const deliveredCount = await this.getLiveDeliveredOrderCount(sellerId, 0);
    const updatePayload: Record<string, any> = { order_count: deliveredCount };

    if (!profile.referral_code && deliveredCount >= settings.required_orders) {
      const codeSeed =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase()
          : Math.random().toString(36).substring(2, 8).toUpperCase();
      updatePayload.referral_code = `BX${codeSeed}`;
      updatePayload.is_seller = true;
    }

    const { error: profileUpdateErr } = await supabase
      .from('profiles')
      .update(updatePayload)
      .eq('id', sellerId);
    if (profileUpdateErr) {
      console.warn('Failed updating seller order_count/referral_code:', profileUpdateErr.message);
    }

    // 2. Award commission to the referrer based on dynamic commission_per_product (idempotent!)
    if (profile.referred_by_code && settings.commission_per_product > 0) {
      const { data: referrer, error: referrerError } = await supabase
        .from('profiles')
        .select('id')
        .eq('referral_code', profile.referred_by_code)
        .maybeSingle();

      if (!referrerError && referrer && referrer.id !== sellerId) {
        const orderRef = String(order.id || order.order_number || '');
        if (!orderRef) return;

        // Idempotency guard: never credit twice for the same order
        const { data: existingComm } = await supabase
          .from('wallet_transactions')
          .select('id')
          .eq('user_id', referrer.id)
          .eq('reference_type', 'passive_commission')
          .eq('reference_id', orderRef)
          .limit(1);

        if (existingComm && existingComm.length > 0) {
          return;
        }

        let items = order.order_items || order.items || [];
        if (!Array.isArray(items) || items.length === 0) {
          const { data: fetchedItems } = await supabase
            .from('order_items')
            .select('quantity')
            .eq('order_id', order.id);
          items = fetchedItems || [];
        }

        const productCount = Math.max(
          1,
          items.reduce((sum: number, item: any) => sum + (Number(item.quantity) || 1), 0)
        );
        const commissionAmount = Number((productCount * settings.commission_per_product).toFixed(2));

        if (commissionAmount > 0) {
          await walletLedgerService.createTransaction({
            userId: referrer.id,
            amount: commissionAmount,
            trxType: 'credit',
            title: `প্যাসিভ কমিশন - অর্ডার #${order.order_number || order.id}`,
            details: `সেলার আইডি: ${sellerId.slice(0, 8)}..., প্রোডাক্ট সংখ্যা: ${productCount} (৳${settings.commission_per_product}/পণ্য)`,
            referenceId: orderRef,
            referenceType: 'passive_commission',
            status: 'completed',
          });
        }
      }
    }
  },

  async getAdminOverview(): Promise<AdminPassiveOverview> {
    const [{ data: allProfiles }, { data: passiveTrx }] = await Promise.all([
      supabase
        .from('profiles')
        .select('id, personal_name, business_name, email, mobile_number, referral_code, referred_by_code, order_count'),
      supabase
        .from('wallet_transactions')
        .select('id, user_id, amount, reference_type, title, details, status, created_at')
        .in('reference_type', ['passive_commission', 'passive_withdrawal'])
        .order('created_at', { ascending: false })
        .limit(200),
    ]);

    const profilesList = allProfiles || [];
    const trxList = passiveTrx || [];

    const profileMap = new Map<string, any>();
    const referredCountByCode = new Map<string, number>();

    for (const p of profilesList) {
      profileMap.set(p.id, p);
      if (p.referred_by_code) {
        const key = String(p.referred_by_code).toUpperCase().trim();
        referredCountByCode.set(key, (referredCountByCode.get(key) || 0) + 1);
      }
    }

    let totalCommissionPaid = 0;
    let totalWithdrawn = 0;
    const userCommissionMap = new Map<string, number>();
    const userWithdrawnMap = new Map<string, number>();

    for (const t of trxList) {
      const amt = Number(t.amount) || 0;
      const status = String(t.status || 'completed').toLowerCase();
      if (t.reference_type === 'passive_commission' && (status === 'completed' || status === 'approved')) {
        totalCommissionPaid += amt;
        userCommissionMap.set(t.user_id, (userCommissionMap.get(t.user_id) || 0) + amt);
      } else if (
        t.reference_type === 'passive_withdrawal' &&
        (status === 'completed' || status === 'approved' || status === 'pending' || status === 'processing')
      ) {
        totalWithdrawn += amt;
        userWithdrawnMap.set(t.user_id, (userWithdrawnMap.get(t.user_id) || 0) + amt);
      }
    }

    const referrers = profilesList
      .filter((p: any) => p.referral_code)
      .map((p: any) => {
        const code = String(p.referral_code).toUpperCase().trim();
        const earned = userCommissionMap.get(p.id) || 0;
        const withdrawn = userWithdrawnMap.get(p.id) || 0;
        return {
          id: p.id,
          name: p.personal_name || p.business_name || p.email || 'Reseller',
          email: p.email || '',
          mobile_number: p.mobile_number || '',
          referral_code: code,
          order_count: Number(p.order_count) || 0,
          referred_count: referredCountByCode.get(code) || 0,
          total_commission: earned,
          passive_balance: Math.max(0, earned - withdrawn),
        };
      })
      .sort((a, b) => b.total_commission - a.total_commission || b.referred_count - a.referred_count);

    const recentCommissions = trxList
      .filter((t: any) => t.reference_type === 'passive_commission')
      .slice(0, 50)
      .map((t: any) => {
        const p = profileMap.get(t.user_id);
        return {
          id: t.id,
          user_id: t.user_id,
          user_name: p?.personal_name || p?.business_name || p?.email || 'Reseller',
          amount: Number(t.amount) || 0,
          title: t.title || 'প্যাসিভ কমিশন',
          details: t.details || '',
          status: t.status || 'completed',
          created_at: t.created_at,
        };
      });

    return {
      totalReferrers: referrers.length,
      totalReferredUsers: profilesList.filter((p: any) => Boolean(p.referred_by_code)).length,
      totalCommissionPaid,
      totalWithdrawn,
      referrers,
      recentCommissions,
    };
  },
};
