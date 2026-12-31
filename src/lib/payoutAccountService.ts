import { supabase } from './supabase';
import { generateUUID } from './walletLedgerService';
import { notifyChangeEvent } from './changeNotificationService';

export interface PayoutAccount {
  id?: string;
  user_id?: string;
  account_type: string;
  account_number: string;
  bank_name?: string;
  account_holder?: string;
  branch_name?: string;
  account_subtype?: string; // e.g. 'পার্সোনাল' | 'এজেন্ট' | 'মার্চেন্ট' | 'সেভিংস'
  is_agent?: boolean;
  routing_number?: string;
  extra_field_label?: string;
  extra_field_value?: string;
  is_default?: boolean;
  status?: 'active' | 'inactive';
  biometric_credential_id?: string;
  biometric_verified?: boolean;
  verified_at?: string;
  created_at?: string;
}

const META_PREFIX = '__BEXO_ACC_META__';
const META_SUFFIX = '__END_META__';

interface EncodedAccMeta {
  account_subtype?: string;
  is_agent?: boolean;
  routing_number?: string;
  extra_field_label?: string;
  extra_field_value?: string;
}

function encodeBranchWithMeta(branchName: string | undefined, meta: EncodedAccMeta): string | undefined {
  const cleanBranch = (branchName || '').replace(/__BEXO_ACC_META__\{.*?\}__END_META__/gs, '').trim();
  const cleanMeta: EncodedAccMeta = {};
  if (meta.account_subtype) cleanMeta.account_subtype = meta.account_subtype;
  if (meta.is_agent) cleanMeta.is_agent = true;
  if (meta.routing_number) cleanMeta.routing_number = meta.routing_number;
  if (meta.extra_field_label) cleanMeta.extra_field_label = meta.extra_field_label;
  if (meta.extra_field_value) cleanMeta.extra_field_value = meta.extra_field_value;

  if (Object.keys(cleanMeta).length === 0) {
    return cleanBranch || undefined;
  }
  const encoded = `${META_PREFIX}${JSON.stringify(cleanMeta)}${META_SUFFIX}`;
  return cleanBranch ? `${cleanBranch} ${encoded}` : encoded;
}

function decodePayoutRow(raw: any): PayoutAccount {
  let branchName = raw?.branch_name || '';
  let meta: EncodedAccMeta = {};

  if (typeof branchName === 'string' && branchName.includes(META_PREFIX)) {
    const match = branchName.match(/__BEXO_ACC_META__(\{.*?\})__END_META__/s);
    if (match) {
      try {
        meta = JSON.parse(match[1]);
        branchName = branchName.replace(match[0], '').trim();
      } catch {
        // ignore parse failure
      }
    }
  }

  return {
    id: raw.id,
    user_id: raw.user_id,
    account_type: raw.account_type,
    account_number: raw.account_number,
    bank_name: raw.bank_name || undefined,
    account_holder: raw.account_holder || undefined,
    branch_name: branchName || undefined,
    account_subtype: raw.account_subtype || meta.account_subtype || undefined,
    is_agent: raw.is_agent ?? meta.is_agent ?? false,
    routing_number: raw.routing_number || meta.routing_number || undefined,
    extra_field_label: meta.extra_field_label || undefined,
    extra_field_value: meta.extra_field_value || undefined,
    is_default: Boolean(raw.is_default),
    status: raw.status || 'active',
    biometric_credential_id: raw.biometric_credential_id || undefined,
    biometric_verified: Boolean(raw.biometric_verified && raw.biometric_credential_id),
    verified_at: raw.verified_at,
    created_at: raw.created_at
  };
}

function broadcastAccountsUpdated() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('bexo_accounts_updated'));
  }
}

export const payoutAccountService = {
  async getAccounts(userId: string): Promise<PayoutAccount[]> {
    if (!userId) return [];
    try {
      const PAYOUT_COLS_CORE = 'id, user_id, account_type, account_number, bank_name, account_holder, branch_name, is_default, created_at';
      const PAYOUT_COLS_FULL = `${PAYOUT_COLS_CORE}, biometric_credential_id, biometric_verified, verified_at`;

      let { data, error } = await supabase
        .from('payout_accounts')
        .select(PAYOUT_COLS_FULL)
        .eq('user_id', userId)
        .neq('account_type', 'FAVORITE_PRODUCT')
        .order('is_default', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(50);

      if (error) {
        const fallback = await supabase
          .from('payout_accounts')
          .select(PAYOUT_COLS_CORE)
          .eq('user_id', userId)
          .neq('account_type', 'FAVORITE_PRODUCT')
          .order('is_default', { ascending: false })
          .order('created_at', { ascending: false })
          .limit(50);
        data = fallback.data as any;
        error = fallback.error;
      }

      if (error) throw error;
      return (data || [])
        .filter((acc: any) => acc.account_type !== 'FAVORITE_PRODUCT')
        .map(decodePayoutRow);
    } catch (e) {
      console.error('Failed to fetch payout accounts:', e);
      return [];
    }
  },

  async addAccount(
    userId: string,
    account: Omit<PayoutAccount, 'id' | 'created_at' | 'user_id'>
  ): Promise<PayoutAccount | null> {
    if (!userId) {
      throw new Error('অ্যাকাউন্ট যুক্ত করতে লগইন করা আবশ্যক।');
    }
    try {
      if (account.is_default) {
        await supabase
          .from('payout_accounts')
          .update({ is_default: false })
          .eq('user_id', userId)
          .neq('account_type', 'FAVORITE_PRODUCT');
      }

      const encodedBranch = encodeBranchWithMeta(account.branch_name, {
        account_subtype: account.account_subtype,
        is_agent: account.is_agent,
        routing_number: account.routing_number,
        extra_field_label: account.extra_field_label,
        extra_field_value: account.extra_field_value
      });

      const newId = generateUUID();
      const insertPayload: Record<string, any> = {
        id: newId,
        user_id: userId,
        account_type: account.account_type,
        account_number: account.account_number,
        bank_name: account.bank_name || null,
        account_holder: account.account_holder || null,
        branch_name: encodedBranch || null,
        is_default: Boolean(account.is_default),
        biometric_credential_id: account.biometric_credential_id || null,
        biometric_verified: Boolean(account.biometric_verified),
        verified_at: account.verified_at || null
      };

      const PAYOUT_RET_COLS = 'id, user_id, account_type, account_number, bank_name, account_holder, branch_name, is_default, created_at';
      const { data, error } = await supabase
        .from('payout_accounts')
        .insert([insertPayload])
        .select(`${PAYOUT_RET_COLS}, biometric_credential_id, biometric_verified, verified_at`)
        .single();

      if (error) {
        const errStr = (error.message || JSON.stringify(error)).toLowerCase();
        if (
          errStr.includes('biometric') ||
          errStr.includes('column') ||
          errStr.includes('schema cache') ||
          errStr.includes('verified_at') ||
          error.code === '42703' ||
          error.code === 'PGRST204'
        ) {
          const { biometric_credential_id, biometric_verified, verified_at, ...standardAccount } = insertPayload;
          const { data: fallbackData, error: fallbackError } = await supabase
            .from('payout_accounts')
            .insert([standardAccount])
            .select(PAYOUT_RET_COLS)
            .single();

          if (fallbackError) throw fallbackError;
          broadcastAccountsUpdated();
          void notifyChangeEvent({
            eventType: 'payout_account_changed',
            metadata: {
              action: 'added',
              method: account.account_type,
              accountNumber: account.account_number,
            },
          });
          return decodePayoutRow({
            ...fallbackData,
            biometric_credential_id,
            biometric_verified,
            verified_at
          });
        }
        throw error;
      }

      broadcastAccountsUpdated();
      void notifyChangeEvent({
        eventType: 'payout_account_changed',
        metadata: {
          action: 'added',
          method: account.account_type,
          accountNumber: account.account_number,
        },
      });
      return decodePayoutRow(data);
    } catch (e) {
      console.error('Failed to add payout account:', e);
      throw e;
    }
  },

  async updateAccount(
    userId: string,
    accountId: string,
    updates: Partial<Omit<PayoutAccount, 'id' | 'created_at' | 'user_id'>>
  ): Promise<PayoutAccount | null> {
    if (!userId || !accountId) {
      throw new Error('অ্যাকাউন্ট আপডেট করতে অনুগ্রহ করে লগইন করুন।');
    }

    try {
      if (updates.is_default) {
        await supabase
          .from('payout_accounts')
          .update({ is_default: false })
          .eq('user_id', userId)
          .neq('account_type', 'FAVORITE_PRODUCT');
      }

      const encodedBranch = encodeBranchWithMeta(updates.branch_name, {
        account_subtype: updates.account_subtype,
        is_agent: updates.is_agent,
        routing_number: updates.routing_number,
        extra_field_label: updates.extra_field_label,
        extra_field_value: updates.extra_field_value
      });

      const updatePayload: Record<string, any> = {
        account_number: updates.account_number,
        account_holder: updates.account_holder ?? null,
        bank_name: updates.bank_name ?? null,
        branch_name: encodedBranch ?? null
      };

      if (updates.account_type !== undefined) {
        updatePayload.account_type = updates.account_type;
      }
      if (updates.is_default !== undefined) {
        updatePayload.is_default = Boolean(updates.is_default);
      }

      const { data, error } = await supabase
        .from('payout_accounts')
        .update(updatePayload)
        .eq('id', accountId)
        .eq('user_id', userId)
        .select('id, user_id, account_type, account_number, bank_name, account_holder, branch_name, is_default, created_at')
        .single();

      if (error) throw error;
      broadcastAccountsUpdated();
      const updatedDecoded = decodePayoutRow(data);
      void notifyChangeEvent({
        eventType: 'payout_account_changed',
        metadata: {
          action: 'updated',
          method: updatedDecoded.account_type,
          accountNumber: updatedDecoded.account_number,
        },
      });
      return updatedDecoded;
    } catch (e) {
      console.error('Failed to update payout account:', e);
      throw e;
    }
  },

  async setDefaultAccount(userId: string, accountId: string): Promise<boolean> {
    if (!userId || !accountId) return false;
    try {
      await supabase
        .from('payout_accounts')
        .update({ is_default: false })
        .eq('user_id', userId)
        .neq('account_type', 'FAVORITE_PRODUCT');

      const { error } = await supabase
        .from('payout_accounts')
        .update({ is_default: true })
        .eq('id', accountId)
        .eq('user_id', userId);

      if (error) throw error;
      broadcastAccountsUpdated();
      void notifyChangeEvent({
        eventType: 'payout_account_changed',
        metadata: {
          action: 'default_changed',
        },
      });
      return true;
    } catch (e) {
      console.error('Failed to set default account:', e);
      return false;
    }
  },

  async deleteAccount(userId: string, accountId: string): Promise<boolean> {
    try {
      const { data: existingRow } = await supabase
        .from('payout_accounts')
        .select('account_type, account_number')
        .eq('id', accountId)
        .eq('user_id', userId)
        .maybeSingle();

      const { error } = await supabase
        .from('payout_accounts')
        .delete()
        .eq('id', accountId)
        .eq('user_id', userId);

      if (error) throw error;
      broadcastAccountsUpdated();
      void notifyChangeEvent({
        eventType: 'payout_account_changed',
        metadata: {
          action: 'removed',
          method: existingRow?.account_type || undefined,
          accountNumber: existingRow?.account_number || undefined,
        },
      });
      return true;
    } catch (e) {
      console.error('Failed to delete payout account:', e);
      throw e;
    }
  }
};
