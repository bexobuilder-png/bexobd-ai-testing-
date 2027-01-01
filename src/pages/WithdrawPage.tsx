import { useState, useEffect, useMemo, type FormEvent } from 'react';
import {
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Plus,
  ArrowLeft,
  ChevronRight,
  Wallet,
  Info,
  Send,
  Home,
  Smartphone,
  Clock,
  FileText,
  Hash,
  Calendar,
  Coins,
  ShieldCheck
} from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import DashboardLayout from '../components/dashboard/DashboardLayout';
import SharedMethodEmblem from '../components/payout/MethodEmblem';
import WithdrawStepper from '../components/withdraw/WithdrawStepper';
import WithdrawSecurityStep from '../components/withdraw/WithdrawSecurityStep';
import HoldToConfirmOverlay from '../components/withdraw/HoldToConfirmOverlay';
import WithdrawalHistoryView, {
  type PayoutHistoryItem
} from '../components/withdraw/WithdrawalHistoryView';
import { useAuth } from '../contexts/AuthContext';
import {
  walletLedgerService,
  generateUUID,
  invalidateWalletLedgerCache,
  type WalletCursor,
  type WithdrawalRecord
} from '../lib/walletLedgerService';
import { payoutAccountService, type PayoutAccount } from '../lib/payoutAccountService';
import {
  getGlobalAddAccountSettings,
  DEFAULT_GLOBAL_ADD_ACCOUNT_SETTINGS,
  findMethodOption,
  type GlobalAddAccountSettings,
  type AddAccountMethodOption
} from '../lib/addAccountOptionsService';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { toBengaliNumber } from '../data/categoryCatalog';
import {
  getGlobalPaymentSettings,
  GlobalPaymentSettings,
  DEFAULT_GLOBAL_PAYMENT_SETTINGS
} from '../lib/videoPaymentService';
import BiometricChallengeModal from '../components/biometric/BiometricChallengeModal';
import { biometricAuthService, isPasskeyGateRequired } from '../lib/biometricAuthService';
import type { PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/browser';
import {
  getSiteSocialSettings,
  DEFAULT_SITE_SETTINGS,
  getWithdrawalPolicySummary,
  type SiteSocialSettings
} from '../lib/siteSettingsService';
import { GlassButton } from '@/components/liquid-glass';

function normalizeWithdrawalStatus(rawStatus: unknown): PayoutHistoryItem['status'] {
  const s = String(rawStatus || 'pending').trim().toLowerCase();
  if (s === 'completed' || s === 'approved' || s === 'paid' || s === 'success') return 'completed';
  if (s === 'processing') return 'processing';
  if (s === 'rejected' || s === 'failed' || s === 'cancelled') return 'rejected';
  return 'pending';
}

function mapWithdrawalRecordToHistoryItem(w: WithdrawalRecord, defaultFee = 5): PayoutHistoryItem {
  const isPassive = Boolean(
    w.is_passive ||
      String(w.payment_method || '').toLowerCase().includes('passive') ||
      String(w.account_type || '').toLowerCase().includes('passive')
  );
  const rawFee = Number((w as any).fee ?? (w as any).charge);
  const resolvedFee = Number.isFinite(rawFee) && rawFee > 0 ? rawFee : (isPassive ? 0 : defaultFee);
  return {
    id: w.id,
    requestRef: `BXD-${w.id?.slice?.(0, 8)?.toUpperCase() || 'REQ'}`,
    amount: Number(w.amount) || 0,
    charge: resolvedFee,
    method: String(w.payment_method || 'bKash').replace(/\s*\(Passive\)\s*/i, ''),
    accountNumber: w.account_number || '',
    accountType: w.account_type || 'Personal',
    bankName: w.bank_name || '',
    accountHolder: w.account_holder || '',
    adminNote: w.admin_note || '',
    status: normalizeWithdrawalStatus(w.status),
    date: new Date(w.created_at).toLocaleString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    }),
    rawCreatedAt: w.created_at || new Date().toISOString(),
    trxId: String(w.trx_id || '').trim(),
    isPassive
  };
}

interface ReceiptSummary {
  withdrawalId: string;
  trxId: string;
  amount: number;
  fee: number;
  method: string;
  accountNumber: string;
  accountHolder?: string;
  bankName?: string;
  timestamp: string;
  remainingBalance: number;
}

type ScreenStep = 1 | 2 | 3 | 4 | 5 | 6 | 7;

interface MethodMeta {
  key: string;
  title: string;
  shortName: string;
  headerTitle: string;
  subtitle: string;
  accountListHeader: string;
  headerToneBg: string;
  headerToneText: string;
  iconKey?: string;
  logoUrl?: string;
  brandColor?: string;
  minWithdraw?: number;
  maxWithdraw?: number;
  chargeNote?: string;
}

const STATIC_TONES: Record<
  string,
  {
    bg: string;
    text: string;
    title?: string;
    shortName?: string;
    headerTitle?: string;
    accountListHeader?: string;
  }
> = {
  bank: {
    bg: 'bg-[#eef5ff] dark:bg-blue-950/50',
    text: 'text-[#0052cc] dark:text-blue-300',
    title: 'ব্যাংক ট্রান্সফার',
    shortName: 'ব্যাংক',
    headerTitle: 'ব্যাংক ট্রান্সফার উত্তোলন',
    accountListHeader: 'আপনার ব্যাংক অ্যাকাউন্টসমূহ'
  },
  bkash: {
    bg: 'bg-[#fdf0f5] dark:bg-pink-950/40',
    text: 'text-[#c2185b] dark:text-pink-300',
    title: 'বিকাশ',
    shortName: 'বিকাশ (bKash)',
    headerTitle: 'বিকাশে টাকা উত্তোলন',
    accountListHeader: 'আপনার বিকাশ অ্যাকাউন্টসমূহ'
  },
  nagad: {
    bg: 'bg-[#fff3eb] dark:bg-orange-950/40',
    text: 'text-[#d84315] dark:text-orange-300',
    title: 'নগদ',
    shortName: 'নগদ (Nagad)',
    headerTitle: 'নগদে টাকা উত্তোলন',
    accountListHeader: 'আপনার নগদ অ্যাকাউন্টসমূহ'
  },
  upay: {
    bg: 'bg-[#eef7ff] dark:bg-sky-950/40',
    text: 'text-[#0066b3] dark:text-sky-300',
    title: 'উপায়',
    shortName: 'উপায় (Upay)',
    headerTitle: 'উপায়ে টাকা উত্তোলন',
    accountListHeader: 'আপনার উপায় অ্যাকাউন্টসমূহ'
  },
  mcash: {
    bg: 'bg-[#f5effc] dark:bg-purple-950/40',
    text: 'text-[#6a1b9a] dark:text-purple-300',
    title: 'এমক্যাশ',
    shortName: 'এমক্যাশ (mCash)',
    headerTitle: 'এমক্যাশে টাকা উত্তোলন',
    accountListHeader: 'আপনার এমক্যাশ অ্যাকাউন্টসমূহ'
  },
  cellfin: {
    bg: 'bg-[#ecfdf5] dark:bg-emerald-950/40',
    text: 'text-[#047857] dark:text-emerald-300',
    title: 'সেলফিন',
    shortName: 'সেলফিন (CellFin)',
    headerTitle: 'সেলফিনে টাকা উত্তোলন',
    accountListHeader: 'আপনার সেলফিন অ্যাকাউন্টসমূহ'
  },
  rocket: {
    bg: 'bg-[#f5effc] dark:bg-purple-950/40',
    text: 'text-[#8c3494] dark:text-purple-300',
    title: 'রকেট',
    shortName: 'রকেট (Rocket)',
    headerTitle: 'রকেটে টাকা উত্তোলন',
    accountListHeader: 'আপনার রকেট অ্যাকাউন্টসমূহ'
  }
};

function buildMethodMetaFromOption(opt: AddAccountMethodOption): MethodMeta {
  const lower = opt.key.toLowerCase();
  const tone = STATIC_TONES[lower];
  return {
    key: opt.key,
    title: opt.name_bn || tone?.title || opt.name_en || opt.key,
    shortName:
      opt.name_bn && opt.name_en && opt.name_bn !== opt.name_en
        ? `${opt.name_bn} (${opt.name_en})`
        : opt.name_bn || opt.key,
    headerTitle: tone?.headerTitle || `${opt.name_bn || opt.key} টাকা উত্তোলন`,
    subtitle: opt.subtitle || `${opt.name_bn || opt.key} নাম্বারে`,
    accountListHeader: tone?.accountListHeader || `আপনার ${opt.name_bn || opt.key} অ্যাকাউন্টসমূহ`,
    headerToneBg: tone?.bg || 'bg-[#eef5ff] dark:bg-blue-950/50',
    headerToneText: tone?.text || 'text-[#0052cc] dark:text-blue-300',
    iconKey: opt.icon_key,
    logoUrl: opt.logo_url,
    brandColor: opt.brand_color,
    minWithdraw: opt.min_withdraw_amount,
    maxWithdraw: opt.max_withdraw_amount,
    chargeNote: opt.charge_note
  };
}

function getMethodMeta(key: string, methods: AddAccountMethodOption[] = []): MethodMeta {
  const opt = findMethodOption(methods, key);
  if (opt) return buildMethodMetaFromOption(opt);
  const lower = (key || '').toLowerCase();
  const tone = STATIC_TONES[lower];
  if (tone) {
    return {
      key,
      title: tone.title || key,
      shortName: tone.shortName || key,
      headerTitle: tone.headerTitle || `${key} টাকা উত্তোলন`,
      subtitle: `${tone.title || key} নাম্বারে`,
      accountListHeader: tone.accountListHeader || `আপনার ${key} অ্যাকাউন্টসমূহ`,
      headerToneBg: tone.bg,
      headerToneText: tone.text,
      iconKey: lower
    };
  }
  return {
    key,
    title: key,
    shortName: key,
    headerTitle: `${key} টাকা উত্তোলন`,
    subtitle: `${key} নাম্বারে`,
    accountListHeader: `আপনার ${key} অ্যাকাউন্টসমূহ`,
    headerToneBg: 'bg-[#eef5ff] dark:bg-blue-950/50',
    headerToneText: 'text-[#0052cc] dark:text-blue-300'
  };
}

// Deterministic SHA-256 fallback for contexts without SubtleCrypto
function fallbackSha256Hex(ascii: string): string {
  const rightRotate = (value: number, amount: number) =>
    (value >>> amount) | (value << (32 - amount));
  const mathPow = Math.pow;
  const maxWord = mathPow(2, 32);
  let result = '';
  const words: number[] = [];
  const asciiBitLength = ascii.length * 8;
  const hash: number[] = [];
  const k: number[] = [];
  let primeCounter = 0;

  const isComposite: Record<number, boolean> = {};
  for (let candidate = 2; primeCounter < 64; candidate++) {
    if (!isComposite[candidate]) {
      for (let i = 0; i < 313; i += candidate) {
        isComposite[i] = true;
      }
      hash[primeCounter] = (mathPow(candidate, 0.5) * maxWord) | 0;
      k[primeCounter++] = (mathPow(candidate, 1 / 3) * maxWord) | 0;
    }
  }

  ascii += '\x80';
  while ((ascii.length % 64) - 56) ascii += '\x00';
  for (let i = 0; i < ascii.length; i++) {
    const j = ascii.charCodeAt(i);
    words[i >> 2] |= j << (((3 - i) % 4) * 8);
  }
  words[words.length] = (asciiBitLength / maxWord) | 0;
  words[words.length] = asciiBitLength;

  for (let j = 0; j < words.length; ) {
    const w = words.slice(j, (j += 16));
    const oldHash = hash.slice(0);
    for (let i = 0; i < 64; i++) {
      const w15 = w[i - 15];
      const w2 = w[i - 2];
      const a = hash[0];
      const e = hash[4];
      const temp1 =
        hash[7] +
        (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25)) +
        ((e & hash[5]) ^ (~e & hash[6])) +
        k[i] +
        (w[i] =
          i < 16
            ? w[i]
            : (w[i - 16] +
                (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3)) +
                w[i - 7] +
                (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))) |
              0);
      const temp2 =
        (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22)) +
        ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));

      hash.unshift((temp1 + temp2) | 0);
      hash.pop();
      hash[4] = (hash[4] + temp1) | 0;
    }
    for (let i = 0; i < 8; i++) {
      hash[i] = (hash[i] + oldHash[i]) | 0;
    }
  }

  for (let i = 0; i < 8; i++) {
    for (let j = 3; j + 1; j--) {
      const b = (hash[i] >> (j * 8)) & 255;
      result += (b < 16 ? '0' : '') + b.toString(16);
    }
  }
  return result;
}

async function hashWithdrawPin(userId: string, pin: string): Promise<string> {
  const input = `bexobd-wth-pin:${userId}:${pin.trim()}`;
  if (typeof window !== 'undefined' && window.crypto?.subtle) {
    try {
      const bytes = new TextEncoder().encode(input);
      const digest = await window.crypto.subtle.digest('SHA-256', bytes);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    } catch {
      // fallback below
    }
  }
  return fallbackSha256Hex(input);
}

export default function WithdrawPage() {
  const { profile, user, passkeySnapshot, refreshProfile } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const hasActivePasskeys = isPasskeyGateRequired(passkeySnapshot);

  const [availableBalance, setAvailableBalance] = useState<number>(0);
  const [payoutList, setPayoutList] = useState<PayoutHistoryItem[]>([]);
  const [payoutCursor, setPayoutCursor] = useState<WalletCursor | null>(null);
  const [hasMorePayouts, setHasMorePayouts] = useState(false);
  const [loadingMorePayouts, setLoadingMorePayouts] = useState(false);
  const [historyFilter, setHistoryFilter] = useState<'all' | 'pending' | 'processing' | 'completed' | 'rejected'>('all');
  const [loadingBalance, setLoadingBalance] = useState(true);
  const [showBalance, setShowBalance] = useState(true);

  const [settings, setSettings] = useState<GlobalPaymentSettings>(DEFAULT_GLOBAL_PAYMENT_SETTINGS);
  const [addAccountSettings, setAddAccountSettings] = useState<GlobalAddAccountSettings>(
    DEFAULT_GLOBAL_ADD_ACCOUNT_SETTINGS
  );
  const [siteSettings, setSiteSettings] = useState<SiteSocialSettings>(DEFAULT_SITE_SETTINGS);
  const [savedAccounts, setSavedAccounts] = useState<PayoutAccount[]>([]);
  const [loadingAccounts, setLoadingAccounts] = useState(true);

  // Flow steps 1..7
  const [screen, setScreen] = useState<ScreenStep>(() =>
    location.hash === '#history' || location.search.includes('history') ? 7 : 1
  );
  const [selectedMethod, setSelectedMethod] = useState<string>('');
  const [selectedAccountId, setSelectedAccountId] = useState<string>('');
  const [amount, setAmount] = useState<string>('');

  // Security & Passkey
  const [localPinHash, setLocalPinHash] = useState<string>('');
  const [pinVerified, setPinVerified] = useState(false);
  const [isBiometricAvailable, setIsBiometricAvailable] = useState(false);
  const [withdrawalAuthId, setWithdrawalAuthId] = useState<string | null>(null);
  const [prefetchedAuthOptions, setPrefetchedAuthOptions] =
    useState<PublicKeyCredentialRequestOptionsJSON | null>(null);
  const [loadingAuthOptions, setLoadingAuthOptions] = useState(false);
  const [passkeyVerifying, setPasskeyVerifying] = useState(false);
  const [showBiometricModal, setShowBiometricModal] = useState(false);

  // Submission & Receipt
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [receipt, setReceipt] = useState<ReceiptSummary | null>(null);

  const userId = profile?.id || user?.id || '';
  const userEmail = user?.email || profile?.email || '';
  const storedPinHash =
    localPinHash ||
    (typeof user?.user_metadata?.withdraw_pin_hash === 'string'
      ? user.user_metadata.withdraw_pin_hash
      : '');

  const loadData = async (forceRefresh = false) => {
    try {
      setLoadingBalance(true);
      const [globalCfg, addAccCfg, bioAvail, siteCfg] = await Promise.all([
        getGlobalPaymentSettings().catch(() => DEFAULT_GLOBAL_PAYMENT_SETTINGS),
        getGlobalAddAccountSettings().catch(() => DEFAULT_GLOBAL_ADD_ACCOUNT_SETTINGS),
        biometricAuthService.isBiometricAvailable().catch(() => false),
        getSiteSocialSettings().catch(() => DEFAULT_SITE_SETTINGS)
      ]);
      setSettings(globalCfg);
      setAddAccountSettings(addAccCfg);
      setIsBiometricAvailable(bioAvail);
      setSiteSettings(siteCfg);

      if (!userId) {
        setLoadingBalance(false);
        setLoadingAccounts(false);
        return;
      }

      const bal = await walletLedgerService.getUserBalance(userId);
      setAvailableBalance(bal);

      setLoadingAccounts(true);
      const accounts = await payoutAccountService.getAccounts(userId);
      setSavedAccounts(accounts);
      setLoadingAccounts(false);

      let customPayouts: PayoutHistoryItem[] = [];
      let nextPayoutCursor: WalletCursor | null = null;
      let morePayouts = false;
      let withdrawalsTableSucceeded = false;

      const resolvedPolicy = getWithdrawalPolicySummary(siteCfg);
      const resolvedLoadFee = Number.isFinite(resolvedPolicy.feeNum) ? resolvedPolicy.feeNum : 5;

      try {
        const res = await walletLedgerService.getUserWithdrawalsPage(userId, {
          limit: 50,
          cursor: null,
          forceRefresh
        });
        withdrawalsTableSucceeded = true;
        customPayouts = res.withdrawals.map((w) => mapWithdrawalRecordToHistoryItem(w, resolvedLoadFee));
        nextPayoutCursor = res.nextCursor;
        morePayouts = res.hasMore;
      } catch (e) {
        console.warn('Supabase withdrawals table query note:', e);
      }

      if (withdrawalsTableSucceeded) {
        setPayoutList(customPayouts);
        setPayoutCursor(nextPayoutCursor);
        setHasMorePayouts(morePayouts);
      } else {
        const trxs = await walletLedgerService.getUserTransactions(userId);
        const withdrawals = trxs.filter(
          (t) => t.reference_type === 'withdrawal' || t.title.includes('উত্তোলন')
        );
        setPayoutList(
          withdrawals.map((w) => ({
            id: w.id,
            requestRef: `TRX-${w.id.slice(0, 8).toUpperCase()}`,
            amount: Math.abs(w.amount),
            charge: resolvedLoadFee,
            method: w.title.includes('Nagad')
              ? 'Nagad'
              : w.title.includes('Rocket')
              ? 'Rocket'
              : w.title.includes('Upay')
              ? 'Upay'
              : w.title.includes('mCash')
              ? 'mCash'
              : w.title.includes('CellFin')
              ? 'CellFin'
              : w.title.includes('Bank')
              ? 'Bank'
              : 'bKash',
            accountNumber: w.details?.replace('অ্যাকাউন্ট: ', '') || '',
            accountType: 'Personal',
            status: normalizeWithdrawalStatus(w.status || 'completed'),
            date: new Date(w.created_at).toLocaleString('en-GB', {
              day: '2-digit',
              month: 'short',
              year: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
              hour12: true
            }),
            rawCreatedAt: w.created_at || new Date().toISOString(),
            trxId: ''
          }))
        );
        setPayoutCursor(null);
        setHasMorePayouts(false);
      }
    } catch (err) {
      console.error('Failed to load withdraw data:', err);
    } finally {
      setLoadingBalance(false);
      setLoadingAccounts(false);
    }
  };

  const handleLoadMorePayouts = async () => {
    if (!userId || !payoutCursor || loadingMorePayouts) return;
    setLoadingMorePayouts(true);
    try {
      const res = await walletLedgerService.getUserWithdrawalsPage(userId, {
        limit: 50,
        cursor: payoutCursor
      });
      const mapped = res.withdrawals.map((w) => mapWithdrawalRecordToHistoryItem(w, withdrawFeeNum));
      setPayoutList((prev) => {
        const seen = new Set(prev.map((item) => item.id));
        const extra = mapped.filter((item) => !seen.has(item.id));
        return extra.length > 0 ? [...prev, ...extra] : prev;
      });
      setPayoutCursor(res.nextCursor);
      setHasMorePayouts(res.hasMore);
    } catch (err) {
      console.error('Failed to load more withdrawals:', err);
    } finally {
      setLoadingMorePayouts(false);
    }
  };

  useEffect(() => {
    loadData();
    const handleWalletUpdated = () => {
      if (userId) invalidateWalletLedgerCache(userId);
      void loadData(true);
    };
    const handleAccountsUpdated = () => {
      void loadData();
    };
    const handlePaymentUpdated = () => {
      void loadData();
    };
    const handleAddAccOptionsUpdated = () => {
      void getGlobalAddAccountSettings(true).then(setAddAccountSettings).catch(() => {});
    };

    window.addEventListener('bexo_wallet_updated', handleWalletUpdated);
    window.addEventListener('bexo_orders_updated', handleWalletUpdated);
    window.addEventListener('bexo_accounts_updated', handleAccountsUpdated);
    window.addEventListener('bexo_payment_settings_updated', handlePaymentUpdated);
    window.addEventListener('bexo_video_payment_updated', handlePaymentUpdated);
    window.addEventListener('bexo_add_account_options_updated', handleAddAccOptionsUpdated);
    const handleSiteSettingsUpdated = () => {
      void getSiteSocialSettings().then(setSiteSettings).catch(() => {});
    };
    window.addEventListener('bexo_site_settings_updated', handleSiteSettingsUpdated);

    let realtimeChannel: ReturnType<typeof supabase.channel> | null = null;
    if (userId && isSupabaseConfigured()) {
      realtimeChannel = supabase
        .channel(`user_withdrawals_${userId}`)
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'withdrawals',
            filter: `user_id=eq.${userId}`
          },
          () => {
            invalidateWalletLedgerCache(userId);
            void loadData(true);
          }
        )
        .subscribe();
    }

    return () => {
      window.removeEventListener('bexo_wallet_updated', handleWalletUpdated);
      window.removeEventListener('bexo_orders_updated', handleWalletUpdated);
      window.removeEventListener('bexo_accounts_updated', handleAccountsUpdated);
      window.removeEventListener('bexo_payment_settings_updated', handlePaymentUpdated);
      window.removeEventListener('bexo_video_payment_updated', handlePaymentUpdated);
      window.removeEventListener('bexo_add_account_options_updated', handleAddAccOptionsUpdated);
      window.removeEventListener('bexo_site_settings_updated', handleSiteSettingsUpdated);
      if (realtimeChannel) {
        void supabase.removeChannel(realtimeChannel);
      }
    };
  }, [profile?.id, user?.id, userId]);

  // Preserve #history / ?history route link from Sidebar & sync back to Withdraw Home
  useEffect(() => {
    if (location.hash === '#history' || location.search.includes('history')) {
      setScreen(7);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      setScreen((prev) => (prev === 7 ? 1 : prev));
    }
  }, [location.hash, location.search]);

  useEffect(() => {
    const handleSidebarNav = (e: Event) => {
      const href = (e as CustomEvent)?.detail?.href as string | undefined;
      if (!href) return;
      if (href === '/dashboard/withdraw#history') {
        setScreen(7);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else if (href === '/dashboard/withdraw') {
        setErrorMsg('');
        setScreen(1);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    };
    window.addEventListener('bexo_sidebar_nav', handleSidebarNav);
    return () => window.removeEventListener('bexo_sidebar_nav', handleSidebarNav);
  }, []);

  // Methods controlled globally from Admin Panel -> অ্যাড অ্যাকাউন্ট অপশন
  const displayedMethods = useMemo(() => {
    return addAccountSettings.methods
      .filter((m) => m.is_enabled && m.show_in_withdraw)
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((m) => buildMethodMetaFromOption(m));
  }, [addAccountSettings]);

  const accountCountsByMethod = useMemo(() => {
    const map = new Map<string, number>();
    savedAccounts.forEach((acc) => {
      const k = (acc.account_type || '').toLowerCase();
      map.set(k, (map.get(k) || 0) + 1);
    });
    return map;
  }, [savedAccounts]);

  const accountsForSelectedMethod = useMemo(
    () =>
      savedAccounts.filter(
        (a) => a.account_type.toLowerCase() === selectedMethod.toLowerCase()
      ),
    [savedAccounts, selectedMethod]
  );

  const selectedAccount = useMemo(
    () => savedAccounts.find((a) => a.id === selectedAccountId) || null,
    [savedAccounts, selectedAccountId]
  );

  const numericAmount = Number(amount) || 0;
  const activeMethodMeta = useMemo(
    () => getMethodMeta(selectedMethod || displayedMethods[0]?.key || 'bKash', addAccountSettings.methods),
    [selectedMethod, displayedMethods, addAccountSettings.methods]
  );

  const withdrawPolicy = useMemo(() => getWithdrawalPolicySummary(siteSettings), [siteSettings]);
  const withdrawFeeNum = Number.isFinite(withdrawPolicy.feeNum)
    ? withdrawPolicy.feeNum
    : Number.isFinite(Number(settings.withdraw.fee_amount))
    ? Number(settings.withdraw.fee_amount)
    : 5;
  const globalMinWithdraw = Number.isFinite(withdrawPolicy.minAmountNum)
    ? withdrawPolicy.minAmountNum
    : Number.isFinite(Number(settings.withdraw.min_amount))
    ? Number(settings.withdraw.min_amount)
    : 50;
  const methodMinWithdraw =
    activeMethodMeta.minWithdraw !== undefined && Number.isFinite(Number(activeMethodMeta.minWithdraw))
      ? Number(activeMethodMeta.minWithdraw)
      : 0;
  const minWithdrawLimit = Math.max(globalMinWithdraw, methodMinWithdraw);
  const maxWithdrawLimit = activeMethodMeta.maxWithdraw;

  // Step 1 -> Step 2
  const handleSelectMethod = (methodKey: string) => {
    setErrorMsg('');
    setSelectedMethod(methodKey);
    const matching = savedAccounts.filter(
      (a) => a.account_type.toLowerCase() === methodKey.toLowerCase()
    );
    const defaultAcc = matching.find((a) => a.is_default) || matching[0];
    setSelectedAccountId(defaultAcc?.id || '');
    setScreen(2);
  };

  // Step 2 -> Step 3
  const handleNextFromAccounts = () => {
    setErrorMsg('');
    if (!selectedAccount) {
      setErrorMsg('অনুগ্রহ করে একটি অ্যাকাউন্ট নির্বাচন করুন।');
      return;
    }
    setScreen(3);
  };

  // Step 3 -> Step 4 (Security Verify)
  const handleNextFromAmount = (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!selectedAccount) {
      setScreen(2);
      return;
    }
    if (!numericAmount || numericAmount < minWithdrawLimit) {
      setErrorMsg(`সর্বনিম্ন উত্তোলন ৳${toBengaliNumber(minWithdrawLimit)} টাকা।`);
      return;
    }
    if (maxWithdrawLimit && numericAmount > maxWithdrawLimit) {
      setErrorMsg(
        `এই মাধ্যমে সর্বোচ্চ ৳${toBengaliNumber(maxWithdrawLimit)} টাকা উত্তোলন করা যাবে।`
      );
      return;
    }
    if (numericAmount > availableBalance) {
      setErrorMsg(
        `আপনার অ্যাকাউন্টে পর্যাপ্ত ব্যালেন্স নেই। বর্তমান ব্যালেন্স ৳${availableBalance.toLocaleString('en-US')}`
      );
      return;
    }
    setPinVerified(false);
    setWithdrawalAuthId(null);
    setPrefetchedAuthOptions(null);
    setScreen(4);
  };

  // Prefetch server WebAuthn challenge as soon as user enters screen 4
  useEffect(() => {
    let active = true;
    if (
      screen !== 4 ||
      !hasActivePasskeys ||
      !selectedAccount?.id ||
      !numericAmount ||
      numericAmount <= 0
    ) {
      return;
    }
    setLoadingAuthOptions(true);
    biometricAuthService
      .fetchAuthenticationOptions('withdrawal', {
        payoutAccountId: selectedAccount.id,
        amount: numericAmount,
        method: selectedAccount.account_type,
      })
      .then((opts) => {
        if (active) setPrefetchedAuthOptions(opts);
      })
      .catch((err: any) => {
        if (active) {
          setPrefetchedAuthOptions(null);
          setErrorMsg(err?.message || 'পাসকি চ্যালেঞ্জ লোড করা যায়নি।');
        }
      })
      .finally(() => {
        if (active) setLoadingAuthOptions(false);
      });

    return () => {
      active = false;
    };
  }, [screen, hasActivePasskeys, selectedAccount?.id, selectedAccount?.account_type, numericAmount]);

  const handlePasskeyTapInSecurityStep = async () => {
    if (!selectedAccount?.id || passkeyVerifying) return;
    if (!prefetchedAuthOptions) {
      setShowBiometricModal(true);
      return;
    }
    setPasskeyVerifying(true);
    setErrorMsg('');
    try {
      const ctx = {
        payoutAccountId: selectedAccount.id,
        amount: numericAmount,
        method: selectedAccount.account_type,
      };
      const res = await biometricAuthService.authenticateWithOptions(
        prefetchedAuthOptions,
        'withdrawal',
        ctx
      );
      if (!res?.authorizationId) {
        throw new Error('সার্ভার থেকে উত্তোলন অনুমোদন পাওয়া যায়নি।');
      }
      setWithdrawalAuthId(res.authorizationId);
      setPrefetchedAuthOptions(null);
      setErrorMsg('');
      setScreen(5);
    } catch (err: any) {
      setErrorMsg(err?.message || 'পাসকি যাচাই সম্পন্ন করা যায়নি।');
      setPrefetchedAuthOptions(null);
      if (selectedAccount?.id && numericAmount > 0) {
        setLoadingAuthOptions(true);
        void biometricAuthService
          .fetchAuthenticationOptions('withdrawal', {
            payoutAccountId: selectedAccount.id,
            amount: numericAmount,
            method: selectedAccount.account_type,
          })
          .then(setPrefetchedAuthOptions)
          .catch(() => {})
          .finally(() => setLoadingAuthOptions(false));
      }
    } finally {
      setPasskeyVerifying(false);
    }
  };

  const handleBiometricPassed = (authorizationId: string) => {
    setShowBiometricModal(false);
    setWithdrawalAuthId(authorizationId);
    setPrefetchedAuthOptions(null);
    setErrorMsg('');
    setScreen(5);
  };

  // Step 5 Hold Completion -> Execute Atomic Real Withdrawal in Supabase via RPC
  const executeWithdrawal = async () => {
    if (!selectedAccount || !userId || isSubmitting) return;
    if (hasActivePasskeys && !withdrawalAuthId) {
      setErrorMsg('পাসকি অনুমোদন প্রয়োজন। অনুগ্রহ করে পুনরায় যাচাই করুন।');
      setScreen(4);
      return;
    }
    if (!hasActivePasskeys && !pinVerified) return;

    setErrorMsg('');
    setIsSubmitting(true);
    const activeAuthorizationId = withdrawalAuthId;

    try {
      if (numericAmount < minWithdrawLimit) {
        throw new Error(`সর্বনিম্ন উত্তোলন ৳${toBengaliNumber(minWithdrawLimit)} টাকা।`);
      }
      if (maxWithdrawLimit && numericAmount > maxWithdrawLimit) {
        throw new Error(
          `এই মাধ্যমে সর্বোচ্চ ৳${toBengaliNumber(maxWithdrawLimit)} টাকা উত্তোলন করা যাবে।`
        );
      }

      if (numericAmount > availableBalance) {
        throw new Error(
          `আপনার অ্যাকাউন্টে পর্যাপ্ত ব্যালেন্স নেই। বর্তমান ব্যালেন্স ৳${availableBalance.toLocaleString('en-US')}`
        );
      }

      const withdrawalId = generateUUID();
      const accountTypeLabel =
        selectedAccount.account_subtype ||
        (selectedAccount.account_type.toLowerCase() === 'bank' ? 'Bank Account' : 'Personal');

      const { data: rpcData, error: rpcErr } = hasActivePasskeys
        ? await supabase.rpc('submit_withdrawal_v2', {
            p_id: withdrawalId,
            p_amount: numericAmount,
            p_method: selectedAccount.account_type,
            p_account_id: selectedAccount.id,
            p_account_number: selectedAccount.account_number,
            p_account_type: accountTypeLabel,
            p_bank_name: selectedAccount.bank_name || null,
            p_account_holder: selectedAccount.account_holder || null,
            p_is_passive: false,
            p_authorization_id: activeAuthorizationId
          })
        : await supabase.rpc('submit_withdrawal_secure', {
            p_id: withdrawalId,
            p_amount: numericAmount,
            p_method: selectedAccount.account_type,
            p_account_number: selectedAccount.account_number,
            p_account_type: accountTypeLabel,
            p_bank_name: selectedAccount.bank_name || null,
            p_account_holder: selectedAccount.account_holder || null,
            p_is_passive: false
          });

      // Consume one-time authorization token in client memory so it can never be replayed
      setWithdrawalAuthId(null);
      setPrefetchedAuthOptions(null);

      if (rpcErr) {
        const code = String((rpcErr as any).code || '').toUpperCase();
        const msg = String(rpcErr.message || '').toLowerCase();
        if (
          code === 'PGRST202' ||
          code === '42883' ||
          msg.includes('could not find the function') ||
          (msg.includes('function') && msg.includes('does not exist'))
        ) {
          throw new Error(
            'টাকা উত্তোলন সেবাটি এখনো ডাটাবেসে সক্রিয় হয়নি। অনুগ্রহ করে অ্যাডমিনকে Supabase SQL রিপেয়ার স্ক্রিপ্ট রান করতে বলুন।'
          );
        }
        throw new Error(rpcErr.message || 'উত্তোলন রিকোয়েস্ট সংরক্ষণ করা যায়নি।');
      }

      const updatedBalance = Number((rpcData as any)?.new_balance ?? 0);
      setAvailableBalance(updatedBalance);
      setReceipt({
        withdrawalId,
        trxId: `TXN${withdrawalId.replace(/-/g, '').slice(0, 12).toUpperCase()}`,
        amount: numericAmount,
        fee: withdrawFeeNum,
        method: selectedAccount.account_type,
        accountNumber: selectedAccount.account_number,
        accountHolder: selectedAccount.account_holder,
        bankName: selectedAccount.bank_name,
        timestamp: new Date().toLocaleString('en-GB', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          hour12: true
        }),
        remainingBalance: updatedBalance
      });

      setScreen(6);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      window.dispatchEvent(new CustomEvent('bexo_wallet_updated', { detail: { userId } }));

      try {
        invalidateWalletLedgerCache(userId);
        await loadData(true);
      } catch (refreshErr) {
        console.warn('Post-withdrawal refresh warning:', refreshErr);
      }
    } catch (err: any) {
      console.error('Withdrawal error:', err);
      const rawMsg = String(err?.message || '');
      if (rawMsg.toLowerCase().includes('failed to fetch') || rawMsg.toLowerCase().includes('networkerror')) {
        setErrorMsg('ইন্টারনেট সংযোগে সমস্যা হয়েছে। অনুগ্রহ করে পুনরায় চেষ্টা করুন।');
      } else {
        setErrorMsg(rawMsg || 'উত্তোলন আবেদন প্রক্রিয়াকরণে সমস্যা হয়েছে।');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const resetToHomeScreen = () => {
    setPinVerified(false);
    setWithdrawalAuthId(null);
    setPrefetchedAuthOptions(null);
    setAmount('');
    setErrorMsg('');
    setScreen(1);
    if (location.hash === '#history' || location.search.includes('history')) {
      navigate('/dashboard/withdraw', { replace: true });
    }
  };

  return (
    <DashboardLayout>
      <div className={`w-full ${screen === 7 ? 'max-w-[680px]' : 'max-w-[540px]'} mx-auto py-2 sm:py-4`}>
        {/* Global Error Banner */}
        {errorMsg && (
          <div className="mb-3 p-3.5 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl flex items-center justify-between gap-2 text-rose-800 dark:text-rose-200 text-xs sm:text-sm">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-[#e51b23] shrink-0" />
              <span>{errorMsg}</span>
            </div>
            <GlassButton
              type="button"
              onClick={() => setErrorMsg('')}
              className="text-xs font-semibold text-[#e51b23] hover:underline cursor-pointer shrink-0"
             tint={0.5}>
              বন্ধ
            </GlassButton>
          </div>
        )}

        {/* ================================================================ */}
        {/* SCREEN 1: টাকা উত্তোলন — ব্যালেন্স ও পেমেন্ট মাধ্যম নির্বাচন    */}
        {/* ================================================================ */}
        {screen === 1 && (
          <div className="bg-white dark:bg-[#111113] rounded-2xl border border-zinc-200 dark:border-zinc-800 p-4 sm:p-6 space-y-5">
            {/* Heading */}
            <div className="flex items-start justify-between gap-3">
              <div>
                <h1 className="text-lg sm:text-xl font-semibold text-zinc-900 dark:text-zinc-50 tracking-tight">
                  {settings.withdraw.title || 'টাকা উত্তোলন করুন'}
                </h1>
                <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-0.5">
                  {settings.withdraw.subtitle1 || 'আপনার সুবিধামত পেমেন্ট মাধ্যম নির্বাচন করুন'}
                </p>
              </div>
              <GlassButton
                type="button"
                onClick={() => void loadData(true)}
                disabled={loadingBalance}
                className="p-2 rounded-[10px] border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-600 dark:text-zinc-300 cursor-pointer shrink-0 transition-colors"
                title="রিফ্রেশ করুন"
               material="tinted" tint={0.5}>
                <RefreshCw className={`w-4 h-4 ${loadingBalance ? 'animate-spin text-[#c2410c]' : ''}`} strokeWidth={1.5} />
              </GlassButton>
            </div>

            {/* Wallet Balance Card */}
            <div className="rounded-xl bg-zinc-900 dark:bg-zinc-900 border border-zinc-800 p-4 text-white flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-[10px] bg-[#c2410c] flex items-center justify-center shrink-0">
                  <Wallet className="w-5 h-5 text-white" strokeWidth={1.5} />
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] text-zinc-400 font-medium">উত্তোলনযোগ্য ব্যালেন্স</p>
                  <p className="text-xl sm:text-2xl font-semibold tracking-tight tabular-nums truncate">
                    {loadingBalance
                      ? '...'
                      : showBalance
                      ? `৳ ${availableBalance.toLocaleString('en-US', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2
                        })}`
                      : '৳ ••••••'}
                  </p>
                </div>
              </div>
              <GlassButton
                type="button"
                onClick={() => setShowBalance((prev) => !prev)}
                className="px-3 py-1.5 rounded-[8px] bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-[11px] font-semibold text-white whitespace-nowrap transition-colors cursor-pointer shrink-0"
               material="tinted" tint={0.5}>
                {showBalance ? 'লুকান' : 'দেখুন'}
              </GlassButton>
            </div>

            {/* Payment Method Section */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                  পেমেন্ট মাধ্যম নির্বাচন করুন
                </h2>
                <Link
                  to="/dashboard/withdraw#history"
                  className="text-xs font-semibold text-[#c2410c] dark:text-orange-400 hover:underline"
                >
                  উত্তোলনের হিস্টরি →
                </Link>
              </div>

              {displayedMethods.length === 0 ? (
                <div className="p-6 text-center rounded-xl border border-dashed border-zinc-200 dark:border-zinc-800 text-xs text-zinc-500">
                  বর্তমানে কোনো উত্তোলন মাধ্যম সক্রিয় নেই।
                </div>
              ) : (
                <div
                  role="radiogroup"
                  aria-label="পেমেন্ট মাধ্যম নির্বাচন"
                  className="grid grid-cols-2 gap-3"
                >
                  {displayedMethods.map((method) => {
                    const count = accountCountsByMethod.get(method.key.toLowerCase()) || 0;
                    const isSelected = selectedMethod.toLowerCase() === method.key.toLowerCase();
                    return (
                      <GlassButton
                        key={method.key}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        onClick={() => handleSelectMethod(method.key)}
                        className={`group p-3.5 rounded-xl border text-left flex items-center justify-between gap-2.5 transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-orange-50/70 dark:bg-orange-950/25 border-[#c2410c] text-zinc-900 dark:text-zinc-50'
                            : 'bg-zinc-50 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700 hover:bg-white dark:hover:bg-zinc-900/80'
                        }`}
                       material="tinted" tint={0.5}>
                        <div className="flex items-center gap-2.5 min-w-0">
                          <SharedMethodEmblem
                            method={method.key}
                            iconKey={method.iconKey}
                            logoUrl={method.logoUrl}
                            brandColor={method.brandColor}
                            size="md"
                          />
                          <div className="min-w-0">
                            <div className="font-semibold text-sm text-zinc-900 dark:text-zinc-50 truncate">
                              {method.title}
                            </div>
                            <div className="text-[11px] truncate mt-0.5 tabular-nums">
                              {count > 0 ? (
                                <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                                  {toBengaliNumber(count)}টি যুক্ত
                                </span>
                              ) : (
                                <span className="text-zinc-500 dark:text-zinc-400">
                                  {method.subtitle}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                        <ChevronRight
                          className={`w-4 h-4 shrink-0 ${
                            isSelected ? 'text-[#c2410c]' : 'text-zinc-400 group-hover:text-zinc-700 dark:group-hover:text-zinc-200'
                          }`}
                          strokeWidth={1.5}
                        />
                      </GlassButton>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Bottom Info Notice */}
            <div className="rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-3.5 flex items-start gap-2.5">
              <div className="w-5 h-5 rounded-md bg-[#104b98] text-white flex items-center justify-center shrink-0 mt-0.5">
                <Info className="w-3.5 h-3.5" strokeWidth={1.5} />
              </div>
              <div className="text-xs leading-relaxed">
                <p className="font-semibold text-zinc-900 dark:text-zinc-100">
                  দ্রুত এবং নিরাপদে টাকা উত্তোলন করুন
                </p>
                <p className="text-zinc-600 dark:text-zinc-300 mt-0.5">
                  {(() => {
                    const policy = getWithdrawalPolicySummary(siteSettings);
                    const parts = [
                      policy.minAmount ? `ন্যূনতম উত্তোলন: ${policy.minAmount}` : '',
                      policy.feeText ? `উত্তোলন ফি: ${policy.feeText}` : '',
                      policy.payoutTime ? `পেআউট সময়: ${policy.payoutTime}` : '',
                    ].filter(Boolean);
                    return (
                      parts.join(' · ') ||
                      settings.withdraw.notice_text ||
                      'আপনার সুবিধামত মাধ্যম নির্বাচন করুন এবং সঠিক পিন দিয়ে নিরাপদে উত্তোলন সম্পন্ন করুন।'
                    );
                  })()}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* ================================================================ */}
        {/* SCREEN 2: একাউন্ট নির্বাচন                                       */}
        {/* ================================================================ */}
        {screen === 2 && (
          <div className="bg-white dark:bg-[#111113] rounded-2xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
            <div className="px-4 py-3.5 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <GlassButton
                  type="button"
                  onClick={() => setScreen(1)}
                  className="p-1.5 -ml-1 rounded-[10px] hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 cursor-pointer shrink-0"
                  aria-label="পেছনে যান"
                 tint={0.5}>
                  <ArrowLeft className="w-5 h-5" strokeWidth={1.5} />
                </GlassButton>
                <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-50 truncate">
                  {activeMethodMeta.headerTitle}
                </h2>
              </div>
              <GlassButton
                type="button"
                onClick={() => setScreen(1)}
                className="text-xs font-semibold text-[#c2410c] dark:text-orange-400 hover:underline shrink-0 cursor-pointer"
               tint={0.5}>
                সকল মাধ্যম
              </GlassButton>
            </div>

            <WithdrawStepper currentStage={1} />

            <div className="p-4 sm:p-5 space-y-4">
              <div className="flex items-center gap-3">
                <SharedMethodEmblem
                  method={activeMethodMeta.key}
                  iconKey={activeMethodMeta.iconKey}
                  logoUrl={activeMethodMeta.logoUrl}
                  brandColor={activeMethodMeta.brandColor}
                  size="md"
                />
                <div>
                  <div className="text-base font-semibold text-zinc-900 dark:text-zinc-50">
                    {activeMethodMeta.title}
                  </div>
                  <div className="text-xs text-zinc-500 dark:text-zinc-400">
                    টাকা গ্রহণের জন্য আপনার অ্যাকাউন্ট নির্বাচন করুন
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
                <div
                  className={`px-3.5 py-2.5 text-xs font-semibold border-b border-zinc-200 dark:border-zinc-800 ${activeMethodMeta.headerToneBg} ${activeMethodMeta.headerToneText}`}
                >
                  {activeMethodMeta.accountListHeader}
                </div>

                {loadingAccounts ? (
                  <div className="p-4 space-y-2.5">
                    {[1, 2].map((i) => (
                      <div
                        key={i}
                        className="h-14 rounded-xl bg-zinc-100 dark:bg-zinc-900"
                      />
                    ))}
                  </div>
                ) : accountsForSelectedMethod.length === 0 ? (
                  <div className="p-6 text-center space-y-3">
                    <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-300">
                      এখনো কোনো <strong>{activeMethodMeta.title}</strong> একাউন্ট যুক্ত করা হয়নি।
                    </p>
                    <Link
                      to={`/dashboard/ad-account?method=${encodeURIComponent(activeMethodMeta.key)}`}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white text-xs font-semibold transition-colors"
                    >
                      <Plus className="w-4 h-4" strokeWidth={1.5} />
                      <span>অ্যাড একাউন্টে যুক্ত করুন</span>
                    </Link>
                  </div>
                ) : (
                  <div role="radiogroup" aria-label="উত্তোলনের অ্যাকাউন্ট নির্বাচন" className="p-2.5 space-y-2.5">
                    {accountsForSelectedMethod.map((acc, idx) => {
                      const isChecked = acc.id === selectedAccountId;
                      return (
                        <GlassButton
                          key={acc.id}
                          type="button"
                          role="radio"
                          aria-checked={isChecked}
                          onClick={() => {
                            setSelectedAccountId((prev) => (prev === (acc.id || '') ? '' : (acc.id || '')));
                            setErrorMsg('');
                          }}
                          className={`w-full text-left p-3 rounded-xl border flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                            isChecked
                              ? 'bg-orange-50/70 dark:bg-orange-950/25 border-[#c2410c] text-zinc-900 dark:text-zinc-50'
                              : 'bg-zinc-50 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
                          }`}
                         material="tinted" tint={0.5}>
                          <div className="flex items-center gap-3 min-w-0">
                            <span
                              className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                                isChecked
                                  ? 'border-[#c2410c] bg-[#c2410c]'
                                  : 'border-zinc-300 dark:border-zinc-600'
                              }`}
                            >
                              {isChecked && (
                                <span className="w-1.5 h-1.5 rounded-full bg-white" />
                              )}
                            </span>
                            <div
                              className={`w-8 h-8 rounded-[8px] flex items-center justify-center shrink-0 transition-colors ${
                                isChecked
                                  ? 'bg-[#c2410c] text-white'
                                  : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300'
                              }`}
                            >
                              <Smartphone className="w-4 h-4" strokeWidth={1.5} />
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="font-semibold text-sm text-zinc-900 dark:text-zinc-50 font-mono tabular-nums truncate">
                                  {acc.account_number}
                                </span>
                                {(acc.is_default || idx === 0) && (
                                  <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">
                                    · প্রাইমারি
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                                {[acc.account_holder, acc.bank_name, acc.account_subtype]
                                  .filter(Boolean)
                                  .join(' · ') || `${activeMethodMeta.title} অ্যাকাউন্ট`}
                              </div>
                            </div>
                          </div>
                          <ChevronRight className={`w-4 h-4 shrink-0 ${isChecked ? 'text-[#c2410c]' : 'text-zinc-400'}`} strokeWidth={1.5} />
                        </GlassButton>
                      );
                    })}
                  </div>
                )}
              </div>

              <GlassButton
                type="button"
                disabled={!selectedAccount}
                onClick={handleNextFromAccounts}
                className="w-full py-3 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold text-sm transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
               material="tinted" tint={0.5}>
                পরবর্তী ধাপ
              </GlassButton>

              <div className="flex items-center justify-between pt-1">
                <GlassButton
                  type="button"
                  onClick={() => setScreen(1)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200 cursor-pointer"
                 tint={0.5}>
                  <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>পূর্ববর্তী ধাপ</span>
                </GlassButton>
                <Link
                  to={`/dashboard/ad-account?method=${encodeURIComponent(activeMethodMeta.key)}`}
                  className="text-xs font-semibold text-[#c2410c] dark:text-orange-400 hover:underline"
                >
                  + নতুন একাউন্ট যুক্ত করুন
                </Link>
              </div>
            </div>
          </div>
        )}

        {/* ================================================================ */}
        {/* SCREEN 3: উত্তোলনের পরিমাণ                                       */}
        {/* ================================================================ */}
        {screen === 3 && selectedAccount && (
          <div className="bg-white dark:bg-[#111113] rounded-2xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
            <div className="px-4 py-3.5 border-b border-zinc-200 dark:border-zinc-800 flex items-center gap-2.5">
              <GlassButton
                type="button"
                onClick={() => setScreen(2)}
                className="p-1.5 -ml-1 rounded-[10px] hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 cursor-pointer"
                aria-label="পেছনে যান"
               tint={0.5}>
                <ArrowLeft className="w-5 h-5" strokeWidth={1.5} />
              </GlassButton>
              <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-50">
                {activeMethodMeta.headerTitle}
              </h2>
            </div>

            <WithdrawStepper currentStage={2} />

            <form onSubmit={handleNextFromAmount} className="p-4 sm:p-5 space-y-4">
              {/* Selected Account Preview */}
              <GlassButton
                type="button"
                onClick={() => setScreen(2)}
                className="w-full text-left p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 flex items-center justify-between gap-2 cursor-pointer hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
               material="tinted" tint={0.5}>
                <div className="flex items-center gap-3 min-w-0">
                  <SharedMethodEmblem
                    method={activeMethodMeta.key}
                    iconKey={activeMethodMeta.iconKey}
                    logoUrl={activeMethodMeta.logoUrl}
                    brandColor={activeMethodMeta.brandColor}
                    size="sm"
                  />
                  <div className="min-w-0">
                    <div className="font-semibold text-sm text-zinc-900 dark:text-zinc-50 font-mono tabular-nums truncate">
                      {selectedAccount.account_number}
                    </div>
                    <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                      {selectedAccount.account_holder ||
                        selectedAccount.bank_name ||
                        activeMethodMeta.shortName}
                    </div>
                  </div>
                </div>
                <span className="text-xs font-semibold text-[#c2410c] dark:text-orange-400 shrink-0">
                  পরিবর্তন →
                </span>
              </GlassButton>

              {/* Amount Input */}
              <div className="space-y-2">
                <label
                  htmlFor="withdraw-amount-box"
                  className="block text-sm font-semibold text-zinc-800 dark:text-zinc-200"
                >
                  উত্তোলনের পরিমাণ লিখুন
                </label>

                <div className="flex items-center rounded-[10px] border border-zinc-200 dark:border-zinc-800 overflow-hidden bg-zinc-50 dark:bg-zinc-900 focus-within:border-[#c2410c] focus-within:bg-white dark:focus-within:bg-zinc-950">
                  <span className="px-4 py-3 bg-zinc-100 dark:bg-zinc-900 border-r border-zinc-200 dark:border-zinc-800 text-lg font-semibold text-[#c2410c] dark:text-orange-400">
                    ৳
                  </span>
                  <input
                    id="withdraw-amount-box"
                    type="number"
                    inputMode="numeric"
                    min={minWithdrawLimit}
                    max={availableBalance > 0 ? availableBalance : undefined}
                    step="1"
                    required
                    autoFocus
                    placeholder="উদাহরণ: 500"
                    value={amount}
                    onChange={(e) => {
                      setAmount(e.target.value);
                      setErrorMsg('');
                    }}
                    className="w-full px-3.5 py-3 bg-transparent text-lg font-semibold text-zinc-900 dark:text-zinc-50 tabular-nums focus:outline-none"
                  />
                </div>

                {/* 4 Quick Amount Chips */}
                <div className="grid grid-cols-4 gap-2 pt-1">
                  {[500, 1000, 2000, 5000].map((preset) => {
                    const isPresetActive = numericAmount === preset;
                    const disabled =
                      preset > availableBalance ||
                      preset < minWithdrawLimit ||
                      (Boolean(maxWithdrawLimit) && preset > (maxWithdrawLimit || 0));
                    return (
                      <GlassButton
                        key={preset}
                        type="button"
                        disabled={disabled}
                        onClick={() => {
                          setAmount(String(preset));
                          setErrorMsg('');
                        }}
                        className={`py-2 px-1.5 rounded-[8px] text-xs font-semibold tabular-nums border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                          isPresetActive
                            ? 'bg-[#c2410c] text-white border-[#c2410c]'
                            : 'bg-zinc-50 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                        }`}
                       material="tinted" tint={0.5}>
                        ৳{preset.toLocaleString('en-US')}
                      </GlassButton>
                    );
                  })}
                </div>

                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums leading-relaxed">
                  সর্বনিম্ন উত্তোলন ৳{toBengaliNumber(minWithdrawLimit)} · সার্ভিস চার্জ (ফি): ৳{toBengaliNumber(withdrawFeeNum)}
                  {maxWithdrawLimit ? ` · সর্বোচ্চ ৳${toBengaliNumber(maxWithdrawLimit)}` : ''} ·
                  বর্তমান ব্যালেন্স ৳{availableBalance.toLocaleString('en-US')}
                </p>
                {numericAmount >= minWithdrawLimit && (
                  <p className="text-[11px] font-semibold text-[#c2410c] dark:text-orange-400 tabular-nums">
                    সার্ভিস চার্জ ৳{toBengaliNumber(withdrawFeeNum)} বাদে প্রাপ্য: ৳{Math.max(0, numericAmount - withdrawFeeNum).toLocaleString('en-US')}
                  </p>
                )}
              </div>

              <div className="space-y-2.5 pt-1">
                <GlassButton
                  type="submit"
                  disabled={
                    !numericAmount ||
                    numericAmount < minWithdrawLimit ||
                    (Boolean(maxWithdrawLimit) && numericAmount > (maxWithdrawLimit || 0)) ||
                    numericAmount > availableBalance
                  }
                  className="w-full py-3 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold text-sm transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed inline-flex items-center justify-center gap-2"
                 material="tinted" tint={0.5}>
                  <Send className="w-4 h-4" strokeWidth={1.5} />
                  <span>পরবর্তী ধাপ (নিরাপত্তা যাচাই)</span>
                </GlassButton>

                <GlassButton
                  type="button"
                  onClick={() => setScreen(2)}
                  className="w-full py-2.5 rounded-[10px] border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 font-semibold text-xs sm:text-sm transition-colors cursor-pointer"
                 tint={0.5}>
                  অন্য একাউন্ট পরিবর্তন করুন
                </GlassButton>
              </div>
            </form>
          </div>
        )}

        {/* ================================================================ */}
        {/* SCREEN 4: নিরাপত্তা যাচাই করুন (PIN Setup, Verify + Gmail OTP)    */}
        {/* ================================================================ */}
        {screen === 4 && selectedAccount && (
          <div className="bg-white dark:bg-[#111113] rounded-2xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
            <div className="px-4 py-3.5 border-b border-zinc-200 dark:border-zinc-800 flex items-center gap-2.5">
              <GlassButton
                type="button"
                onClick={() => {
                  setErrorMsg('');
                  setScreen(3);
                }}
                className="p-1.5 -ml-1 rounded-[10px] hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 cursor-pointer"
                aria-label="পেছনে যান"
               tint={0.5}>
                <ArrowLeft className="w-5 h-5" strokeWidth={1.5} />
              </GlassButton>
              <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-50">
                {activeMethodMeta.headerTitle}
              </h2>
            </div>

            <WithdrawStepper currentStage={3} />

            <WithdrawSecurityStep
              userId={userId}
              userEmail={userEmail}
              storedPinHash={storedPinHash}
              selectedAccount={selectedAccount}
              methodMeta={{
                key: activeMethodMeta.key,
                title: activeMethodMeta.title,
                shortName: activeMethodMeta.shortName,
                iconKey: activeMethodMeta.iconKey,
                logoUrl: activeMethodMeta.logoUrl,
                brandColor: activeMethodMeta.brandColor
              }}
              amount={numericAmount}
              hasActivePasskeys={hasActivePasskeys}
              passkeyBusy={passkeyVerifying}
              passkeyOptionsReady={Boolean(prefetchedAuthOptions) && !loadingAuthOptions}
              isBiometricAvailable={isBiometricAvailable}
              hashPin={hashWithdrawPin}
              onSuccess={() => {
                if (hasActivePasskeys) return;
                setPinVerified(true);
                setErrorMsg('');
                setScreen(5);
              }}
              onPinUpdated={(newHash) => {
                setLocalPinHash(newHash);
                void refreshProfile();
              }}
              onOpenBiometric={() => void handlePasskeyTapInSecurityStep()}
              onBack={() => {
                setErrorMsg('');
                setWithdrawalAuthId(null);
                setPrefetchedAuthOptions(null);
                setScreen(3);
              }}
              onError={(msg) => setErrorMsg(msg)}
            />
          </div>
        )}

        {/* ================================================================ */}
        {/* SCREEN 5: পেমেন্ট নিশ্চিত করুন & সেন্ড মানি করতে ট্যাপ করে ধরে রাখুন */}
        {/* ================================================================ */}
        {screen === 5 && selectedAccount && (
          <div className="bg-white dark:bg-[#111113] rounded-2xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
            <div className="px-4 py-3.5 border-b border-zinc-200 dark:border-zinc-800 flex items-center gap-2.5">
              <GlassButton
                type="button"
                disabled={isSubmitting}
                onClick={() => {
                  setWithdrawalAuthId(null);
                  setPinVerified(false);
                  setScreen(4);
                }}
                className="p-1.5 -ml-1 rounded-[10px] hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 cursor-pointer"
                aria-label="পেছনে যান"
               tint={0.5}>
                <ArrowLeft className="w-5 h-5" strokeWidth={1.5} />
              </GlassButton>
              <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-50">
                {activeMethodMeta.headerTitle}
              </h2>
            </div>

            <WithdrawStepper currentStage={3} />

            <div className="p-4 sm:p-6 space-y-5">
              {/* Top Confirm Header */}
              <div className="flex items-center justify-center gap-3 text-left sm:justify-start">
                <div className="w-11 h-11 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-6 h-6" strokeWidth={1.5} />
                </div>
                <div>
                  <h3 className="text-base sm:text-lg font-semibold text-emerald-700 dark:text-emerald-400">
                    পেমেন্ট নিশ্চিত করুন
                  </h3>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    নিচের তথ্যগুলো যাচাই করে নিচের বাটনে চেপে ধরে রাখুন
                  </p>
                </div>
              </div>

              {/* Recipient Account Header Row */}
              <div className="p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 flex items-center gap-3">
                <SharedMethodEmblem
                  method={activeMethodMeta.key}
                  iconKey={activeMethodMeta.iconKey}
                  logoUrl={activeMethodMeta.logoUrl}
                  brandColor={activeMethodMeta.brandColor}
                  size="md"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-base font-semibold text-zinc-900 dark:text-zinc-50 font-mono tabular-nums truncate">
                    {selectedAccount.account_number}
                  </div>
                  <div className="text-xs text-zinc-600 dark:text-zinc-300 truncate">
                    {activeMethodMeta.title} ·{' '}
                    {selectedAccount.account_holder ||
                      selectedAccount.bank_name ||
                      selectedAccount.account_subtype ||
                      'পার্সোনাল'}
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">
                  <ShieldCheck className="w-3.5 h-3.5" strokeWidth={1.5} /> যাচাইকৃত
                </span>
              </div>

              {/* Structured Summary Grid */}
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                    <Coins className="w-3.5 h-3.5 text-[#c2410c]" strokeWidth={1.5} />
                    <span>উত্তোলনের পরিমাণ</span>
                  </div>
                  <div className="text-lg font-semibold text-[#c2410c] dark:text-orange-400 mt-1 tabular-nums">
                    ৳ {numericAmount.toLocaleString('en-US')}
                  </div>
                </div>

                <div className="p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                    <ShieldCheck className="w-3.5 h-3.5 text-zinc-500" strokeWidth={1.5} />
                    <span>সার্ভিস চার্জ (ফি)</span>
                  </div>
                  <div className="text-lg font-semibold text-zinc-900 dark:text-zinc-50 mt-1 tabular-nums">
                    ৳ {withdrawFeeNum.toFixed(2)}
                  </div>
                </div>
              </div>

              {/* Total Row */}
              <div className="p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-zinc-800 dark:text-zinc-200">
                    <Wallet className="w-4 h-4 text-[#c2410c]" strokeWidth={1.5} />
                    <span>মোট উত্তোলন পরিমাণ</span>
                  </div>
                  <span className="text-lg font-semibold text-zinc-900 dark:text-zinc-50 tabular-nums">
                    ৳ {numericAmount.toLocaleString('en-US')}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400 pt-1.5 border-t border-zinc-200 dark:border-zinc-800">
                  <span>ফি (৳{toBengaliNumber(withdrawFeeNum)}) বাদে প্রাপ্য টাকা</span>
                  <span className="tabular-nums">৳ {Math.max(0, numericAmount - withdrawFeeNum).toLocaleString('en-US')}</span>
                </div>
              </div>

              {/* Transaction Description Strip */}
              <div className="p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 flex items-start gap-2.5">
                <div className="w-8 h-8 rounded-[8px] bg-[#104b98] text-white flex items-center justify-center shrink-0">
                  <FileText className="w-4 h-4" strokeWidth={1.5} />
                </div>
                <div className="text-xs leading-relaxed">
                  <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                    লেনদেনের বিবরণ
                  </div>
                  <div className="text-zinc-600 dark:text-zinc-300 mt-0.5">
                    আপনার টাকা <strong>{activeMethodMeta.title}</strong> নম্বরে পাঠানো হবে নির্ধারিত সময়ে।
                  </div>
                </div>
              </div>

              {/* Animated Press-and-Hold Confirmation Button + Modal */}
              <HoldToConfirmOverlay
                disabled={hasActivePasskeys ? !withdrawalAuthId : !pinVerified}
                isSubmitting={isSubmitting}
                holdDurationMs={2000}
                onCancelHint={(hint) => setErrorMsg(hint)}
                onComplete={executeWithdrawal}
              />

              {/* Divider + Back Action */}
              <div className="space-y-3 pt-1">
                <div className="flex items-center gap-3 text-[11px] text-zinc-400">
                  <span className="flex-1 h-px bg-zinc-200 dark:bg-zinc-800" />
                  <span>অথবা</span>
                  <span className="flex-1 h-px bg-zinc-200 dark:bg-zinc-800" />
                </div>

                <GlassButton
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => {
                    setWithdrawalAuthId(null);
                    setPinVerified(false);
                    setScreen(4);
                  }}
                  className="w-full py-2.5 rounded-[10px] border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                 tint={0.5}>
                  <ArrowLeft className="w-4 h-4" strokeWidth={1.5} />
                  <span>পূর্ববর্তী ধাপে ফিরে যান</span>
                </GlassButton>
              </div>
            </div>
          </div>
        )}

        {/* ================================================================ */}
        {/* SCREEN 6: উত্তোলনের অনুরোধ সফল (Success Receipt)               */}
        {/* ================================================================ */}
        {screen === 6 && receipt && (
          <div className="bg-white dark:bg-[#111113] rounded-2xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
            <div className="px-4 py-3.5 border-b border-zinc-200 dark:border-zinc-800 flex items-center gap-2.5">
              <GlassButton
                type="button"
                onClick={resetToHomeScreen}
                className="p-1.5 -ml-1 rounded-[10px] hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 cursor-pointer"
                aria-label="পেছনে যান"
               tint={0.5}>
                <ArrowLeft className="w-5 h-5" strokeWidth={1.5} />
              </GlassButton>
              <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-50">
                উত্তোলনের রসিদ
              </h2>
            </div>

            <div className="p-5 sm:p-6 text-center space-y-5">
              {/* Emerald Check */}
              <div className="w-16 h-16 mx-auto rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                <CheckCircle2 className="w-8 h-8" strokeWidth={1.5} />
              </div>

              <div className="space-y-2">
                <div className="inline-block px-4 py-1.5 rounded-md bg-emerald-600 text-white text-sm sm:text-base font-semibold">
                  উত্তোলনের অনুরোধ সফল
                </div>
                <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-300 max-w-sm mx-auto leading-relaxed">
                  আপনার উত্তোলনের অনুরোধ সফলভাবে জমা হয়েছে। কিছুক্ষণের মধ্যে টাকা{' '}
                  <strong>{getMethodMeta(receipt.method, addAccountSettings.methods).title}</strong>-এ পৌঁছে যাবে।
                </p>
              </div>

              {/* Structured Receipt Details */}
              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden text-left">
                <div className="px-4 py-2.5 bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 flex items-center gap-2 text-xs sm:text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  <FileText className="w-4 h-4 shrink-0 text-[#c2410c]" strokeWidth={1.5} />
                  <span>লেনদেনের বিস্তারিত</span>
                </div>

                <div className="p-4 divide-y divide-zinc-200 dark:divide-zinc-800 text-xs sm:text-sm bg-white dark:bg-[#111113]">
                  <div className="py-2.5 first:pt-0 flex items-center justify-between gap-2">
                    <span className="text-zinc-500 dark:text-zinc-400 flex items-center gap-1.5">
                      <Hash className="w-3.5 h-3.5 text-zinc-400" strokeWidth={1.5} />
                      <span>ট্রানজেকশন আইডি:</span>
                    </span>
                    <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                      {receipt.trxId}
                    </span>
                  </div>

                  <div className="py-2.5 flex items-center justify-between gap-2">
                    <span className="text-zinc-500 dark:text-zinc-400 flex items-center gap-1.5">
                      <Coins className="w-3.5 h-3.5 text-[#c2410c]" strokeWidth={1.5} />
                      <span>উত্তোলনের পরিমাণ:</span>
                    </span>
                    <span className="font-semibold text-[#c2410c] dark:text-orange-400 tabular-nums text-base">
                      ৳ {receipt.amount.toLocaleString('en-US')}
                    </span>
                  </div>

                  <div className="py-2.5 flex items-center justify-between gap-2">
                    <span className="text-zinc-500 dark:text-zinc-400 flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-zinc-400" strokeWidth={1.5} />
                      <span>সার্ভিস চার্জ (ফি):</span>
                    </span>
                    <span className="font-semibold text-zinc-800 dark:text-zinc-200 tabular-nums">
                      ৳ {receipt.fee.toFixed(2)} (প্রাপ্য: ৳ {Math.max(0, receipt.amount - receipt.fee).toLocaleString('en-US')})
                    </span>
                  </div>

                  <div className="py-2.5 flex items-center justify-between gap-2">
                    <span className="text-zinc-500 dark:text-zinc-400 flex items-center gap-1.5">
                      <Smartphone className="w-3.5 h-3.5 text-zinc-400" strokeWidth={1.5} />
                      <span>
                        {getMethodMeta(receipt.method, addAccountSettings.methods).title} নম্বর:
                      </span>
                    </span>
                    <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-50 tabular-nums">
                      {receipt.accountNumber}
                    </span>
                  </div>

                  <div className="py-2.5 flex items-center justify-between gap-2">
                    <span className="text-zinc-500 dark:text-zinc-400 flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-zinc-400" strokeWidth={1.5} />
                      <span>অনুরোধের সময়:</span>
                    </span>
                    <span className="font-medium text-zinc-700 dark:text-zinc-300 tabular-nums">
                      {receipt.timestamp}
                    </span>
                  </div>

                  <div className="py-2.5 last:pb-0 flex items-center justify-between gap-2">
                    <span className="text-zinc-500 dark:text-zinc-400 flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" strokeWidth={1.5} />
                      <span>স্ট্যাটাস:</span>
                    </span>
                    <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                      অনুরোধ গৃহীত হয়েছে
                    </span>
                  </div>
                </div>
              </div>

              {/* Processing Time Notice */}
              <div className="rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-3 text-left flex items-start gap-2.5 text-xs text-zinc-700 dark:text-zinc-200">
                <div className="w-5 h-5 rounded-md bg-[#104b98] text-white flex items-center justify-center shrink-0 mt-0.5">
                  <Info className="w-3.5 h-3.5" strokeWidth={1.5} />
                </div>
                <span className="leading-relaxed">
                  {settings.withdraw.notice_text ||
                    'টাকা পৌঁছাতে সাধারণত কয়েক মিনিট থেকে সর্বোচ্চ ১ ঘণ্টা পর্যন্ত সময় লাগতে পারে।'}
                </span>
              </div>

              {/* Actions */}
              <div className="space-y-2.5">
                <Link
                  to="/dashboard"
                  className="w-full py-3 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold text-sm transition-colors flex items-center justify-center gap-2"
                >
                  <Home className="w-4 h-4" strokeWidth={1.5} />
                  <span>ড্যাশবোর্ডে ফিরে যান</span>
                </Link>

                <Link
                  to="/dashboard/withdraw#history"
                  className="w-full py-2.5 rounded-[10px] border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-800 dark:text-zinc-200 font-semibold text-xs sm:text-sm hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors flex items-center justify-center gap-1.5"
                >
                  <Clock className="w-4 h-4" strokeWidth={1.5} />
                  <span>উত্তোলনের হিস্টরি দেখুন</span>
                </Link>

                <GlassButton
                  type="button"
                  onClick={resetToHomeScreen}
                  className="w-full py-2 text-xs font-semibold text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200 transition-colors cursor-pointer"
                 tint={0.5}>
                  আরেকটি উত্তোলন করুন
                </GlassButton>
              </div>

              <p className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 pt-1">
                ধন্যবাদ, Bexo BD ব্যবহার করার জন্য।
              </p>
            </div>
          </div>
        )}

        {/* ================================================================ */}
        {/* SCREEN 7: উত্তোলনের ইতিহাস (/dashboard/withdraw#history)        */}
        {/* ================================================================ */}
        {screen === 7 && (
          <WithdrawalHistoryView
            payoutList={payoutList}
            loading={loadingBalance}
            availableBalance={availableBalance}
            showBalance={showBalance}
            onToggleBalance={() => setShowBalance((prev) => !prev)}
            onRefresh={() => loadData(true)}
            onNewWithdraw={resetToHomeScreen}
            hasMore={hasMorePayouts}
            loadingMore={loadingMorePayouts}
            onLoadMore={handleLoadMorePayouts}
            receipt={receipt}
            historyFilter={historyFilter}
            onFilterChange={setHistoryFilter}
            getMethodTitle={(methodKey) =>
              getMethodMeta(methodKey, addAccountSettings.methods).shortName
            }
            getMethodMeta={(methodKey) =>
              getMethodMeta(methodKey, addAccountSettings.methods)
            }
          />
        )}
      </div>

      {/* Server-Verified Passkey Challenge Modal */}
      {userId && selectedAccount?.id && (
        <BiometricChallengeModal
          isOpen={showBiometricModal}
          onClose={() => setShowBiometricModal(false)}
          payoutAccountId={selectedAccount.id}
          amount={numericAmount || 0}
          accountType={selectedAccount.account_type}
          accountNumber={selectedAccount.account_number}
          prefetchedOptions={prefetchedAuthOptions}
          onVerified={handleBiometricPassed}
        />
      )}
    </DashboardLayout>
  );
}
