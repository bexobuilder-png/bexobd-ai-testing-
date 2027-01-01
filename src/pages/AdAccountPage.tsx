import { useState, useEffect, useMemo, type FormEvent } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Plus,
  Pencil,
  Trash2,
  ShieldCheck,
  Info,
  ChevronRight,
  Star,
  HandCoins,
  Landmark,
  Check,
  Home
} from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import DashboardLayout from '../components/dashboard/DashboardLayout';
import { useAuth } from '../contexts/AuthContext';
import { payoutAccountService, type PayoutAccount } from '../lib/payoutAccountService';
import {
  getGlobalAddAccountSettings,
  DEFAULT_GLOBAL_ADD_ACCOUNT_SETTINGS,
  findMethodOption,
  type GlobalAddAccountSettings,
  type AddAccountMethodOption
} from '../lib/addAccountOptionsService';
import MethodEmblem from '../components/payout/MethodEmblem';
import { biometricAuthService, isPasskeyGateRequired } from '../lib/biometricAuthService';
import { toBengaliNumber } from '../data/categoryCatalog';
import { GlassButton } from '@/components/liquid-glass';

type PageStep = 'select_method' | 'method_accounts' | 'add_form' | 'add_success' | 'edit_form';

interface FormState {
  accountNumber: string;
  accountHolder: string;
  accountSubtype: string;
  isAgent: boolean;
  bankName: string;
  branchName: string;
  routingNumber: string;
  extraFieldValue: string;
  isDefault: boolean;
}

const EMPTY_FORM: FormState = {
  accountNumber: '',
  accountHolder: '',
  accountSubtype: '',
  isAgent: false,
  bankName: '',
  branchName: '',
  routingNumber: '',
  extraFieldValue: '',
  isDefault: false
};

export default function AdAccountPage() {
  const { profile, user } = useAuth();
  const [searchParams] = useSearchParams();
  const userId = profile?.id || user?.id || '';

  const [settings, setSettings] = useState<GlobalAddAccountSettings>(DEFAULT_GLOBAL_ADD_ACCOUNT_SETTINGS);
  const [accounts, setAccounts] = useState<PayoutAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [step, setStep] = useState<PageStep>('select_method');
  const [selectedMethodKey, setSelectedMethodKey] = useState<string>('');
  const [editingAccount, setEditingAccount] = useState<PayoutAccount | null>(null);
  const [lastAddedAccount, setLastAddedAccount] = useState<PayoutAccount | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);

  const [successMessage, setSuccessMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  const [deleteTarget, setDeleteTarget] = useState<PayoutAccount | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadAllData = async (forceOptionsRefresh = false) => {
    try {
      setLoading(true);
      const [globalConfig, accountList] = await Promise.all([
        getGlobalAddAccountSettings(forceOptionsRefresh),
        userId ? payoutAccountService.getAccounts(userId) : Promise.resolve([])
      ]);
      setSettings(globalConfig);
      setAccounts(accountList);
    } catch (err) {
      console.error('Error loading Add Account data:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAllData();

    const handleAccountsUpdated = () => {
      if (userId) {
        payoutAccountService.getAccounts(userId).then(setAccounts).catch(() => {});
      }
    };
    const handleOptionsUpdated = () => {
      getGlobalAddAccountSettings(true).then(setSettings).catch(() => {});
    };

    window.addEventListener('bexo_accounts_updated', handleAccountsUpdated);
    window.addEventListener('bexo_add_account_options_updated', handleOptionsUpdated);
    return () => {
      window.removeEventListener('bexo_accounts_updated', handleAccountsUpdated);
      window.removeEventListener('bexo_add_account_options_updated', handleOptionsUpdated);
    };
  }, [userId]);

  const enabledAddMethods = useMemo(
    () =>
      settings.methods
        .filter(m => m.is_enabled && m.allow_add_account)
        .sort((a, b) => a.sort_order - b.sort_order),
    [settings.methods]
  );

  const selectedMethod: AddAccountMethodOption | undefined = useMemo(
    () => findMethodOption(settings.methods, selectedMethodKey),
    [settings.methods, selectedMethodKey]
  );

  // Support deep linking via ?method=bKash
  useEffect(() => {
    const methodParam = searchParams.get('method');
    if (methodParam && !loading && enabledAddMethods.length > 0 && !selectedMethodKey) {
      const found = findMethodOption(enabledAddMethods, methodParam);
      if (found) {
        openMethodFlow(found, accounts);
      }
    }
  }, [searchParams, loading, enabledAddMethods]);

  const accountsByMethod = useMemo(() => {
    const map = new Map<string, PayoutAccount[]>();
    accounts.forEach(acc => {
      const k = (acc.account_type || '').toLowerCase();
      const arr = map.get(k) || [];
      arr.push(acc);
      map.set(k, arr);
    });
    return map;
  }, [accounts]);

  const methodAccounts = useMemo(() => {
    if (!selectedMethod) return [];
    return accounts.filter(
      a =>
        a.account_type.toLowerCase() === selectedMethod.key.toLowerCase() ||
        a.account_type.toLowerCase() === selectedMethod.name_en.toLowerCase()
    );
  }, [accounts, selectedMethod]);

  const initFormForMethod = (method: AddAccountMethodOption, existingCount = 0) => {
    setForm({
      accountNumber: '',
      accountHolder: profile?.personal_name || '',
      accountSubtype: method.sub_types[0] || '',
      isAgent: false,
      bankName: '',
      branchName: '',
      routingNumber: '',
      extraFieldValue: '',
      isDefault: existingCount === 0 && accounts.length === 0
    });
  };

  const openMethodFlow = (method: AddAccountMethodOption, currentAccounts = accounts) => {
    setErrorMessage('');
    setSuccessMessage('');
    setSelectedMethodKey(method.key);
    const matching = currentAccounts.filter(
      a =>
        a.account_type.toLowerCase() === method.key.toLowerCase() ||
        a.account_type.toLowerCase() === method.name_en.toLowerCase()
    );
    if (matching.length > 0) {
      setStep('method_accounts');
    } else {
      initFormForMethod(method, 0);
      setStep('add_form');
    }
  };

  const openAddMoreForMethod = (method: AddAccountMethodOption) => {
    setErrorMessage('');
    setSuccessMessage('');
    if (method.max_accounts_per_user > 0 && methodAccounts.length >= method.max_accounts_per_user) {
      setErrorMessage(
        `${method.name_bn} মাধ্যমে সর্বোচ্চ ${toBengaliNumber(method.max_accounts_per_user)}টি অ্যাকাউন্ট যুক্ত করা যাবে।`
      );
      return;
    }
    initFormForMethod(method, methodAccounts.length);
    setStep('add_form');
  };

  const openEditAccount = (acc: PayoutAccount, method?: AddAccountMethodOption) => {
    setErrorMessage('');
    setSuccessMessage('');
    if (method) setSelectedMethodKey(method.key);
    setEditingAccount(acc);
    setForm({
      accountNumber: acc.account_number || '',
      accountHolder: acc.account_holder || '',
      accountSubtype: acc.account_subtype || method?.sub_types?.[0] || '',
      isAgent: Boolean(acc.is_agent),
      bankName: acc.bank_name || '',
      branchName: acc.branch_name || '',
      routingNumber: acc.routing_number || '',
      extraFieldValue: acc.extra_field_value || '',
      isDefault: Boolean(acc.is_default)
    });
    setStep('edit_form');
  };

  const validateForm = (method: AddAccountMethodOption, excludeId?: string): string | null => {
    const cleanNum = form.accountNumber.trim();
    if (!cleanNum) {
      return `অনুগ্রহ করে ${method.name_bn} অ্যাকাউন্ট নম্বর লিখুন।`;
    }

    if (method.digits_only) {
      const digitsOnly = cleanNum.replace(/\s+/g, '');
      if (!/^\d+$/.test(digitsOnly)) {
        return `${method.name_bn} নম্বরে শুধুমাত্র ইংরেজি সংখ্যা (0-9) ব্যবহার করুন।`;
      }
      if (digitsOnly.length < method.min_digits || digitsOnly.length > method.max_digits) {
        return method.min_digits === method.max_digits
          ? `${method.name_bn} নম্বরটি অবশ্যই ${toBengaliNumber(method.min_digits)} সংখ্যার হতে হবে।`
          : `${method.name_bn} নম্বরটি ${toBengaliNumber(method.min_digits)} থেকে ${toBengaliNumber(method.max_digits)} সংখ্যার মধ্যে হতে হবে।`;
      }
    } else if (cleanNum.length < method.min_digits || cleanNum.length > method.max_digits) {
      return `অ্যাকাউন্ট নম্বরটি কমপক্ষে ${toBengaliNumber(method.min_digits)} এবং সর্বোচ্চ ${toBengaliNumber(method.max_digits)} অক্ষরের হতে হবে।`;
    }

    if (!form.accountHolder.trim()) {
      return 'অনুগ্রহ করে অ্যাকাউন্ট হোল্ডারের নাম লিখুন।';
    }

    if (method.require_bank_fields && !form.bankName.trim()) {
      return 'অনুগ্রহ করে ব্যাংকের নাম লিখুন।';
    }

    if (method.extra_field_label && method.extra_field_required && !form.extraFieldValue.trim()) {
      return `অনুগ্রহ করে "${method.extra_field_label}" তথ্যটি প্রদান করুন।`;
    }

    // Prevent exact duplicate number under same method
    const normalizedInput = cleanNum.replace(/\s+/g, '').toLowerCase();
    const duplicate = accounts.find(
      a =>
        a.id !== excludeId &&
        a.account_type.toLowerCase() === method.key.toLowerCase() &&
        a.account_number.replace(/\s+/g, '').toLowerCase() === normalizedInput
    );
    if (duplicate) {
      return `এই নম্বরটি (${cleanNum}) ইতোমধ্যে আপনার ${method.name_bn} তালিকায় যুক্ত রয়েছে।`;
    }

    return null;
  };

  const executeAddSave = async () => {
    if (!userId || !selectedMethod) return;
    setSaving(true);
    setErrorMessage('');

    try {
      const cleanNumber = form.accountNumber.trim().replace(/\s+/g, '');
      const saved = await payoutAccountService.addAccount(userId, {
        account_type: selectedMethod.key,
        account_number: cleanNumber,
        account_holder: form.accountHolder.trim(),
        account_subtype: form.accountSubtype || undefined,
        is_agent: form.isAgent,
        bank_name: selectedMethod.require_bank_fields ? form.bankName.trim() : undefined,
        branch_name: selectedMethod.require_bank_fields ? form.branchName.trim() : undefined,
        routing_number: selectedMethod.require_bank_fields ? form.routingNumber.trim() : undefined,
        extra_field_label: selectedMethod.extra_field_label || undefined,
        extra_field_value: form.extraFieldValue.trim() || undefined,
        is_default: form.isDefault
      });

      const refreshed = await payoutAccountService.getAccounts(userId);
      setAccounts(refreshed);
      setLastAddedAccount(
        saved || {
          account_type: selectedMethod.key,
          account_number: cleanNumber,
          account_holder: form.accountHolder.trim(),
          account_subtype: form.accountSubtype,
          is_agent: form.isAgent,
          bank_name: form.bankName.trim(),
          branch_name: form.branchName.trim()
        }
      );
      setStep('add_success');
    } catch (err: any) {
      console.error('Failed to save account:', err);
      setErrorMessage(err?.message || 'অ্যাকাউন্ট সংরক্ষণ করতে সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।');
    } finally {
      setSaving(false);
    }
  };

  const handleAddSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    setSuccessMessage('');

    if (!userId) {
      setErrorMessage('অ্যাকাউন্ট সংরক্ষণ করতে অনুগ্রহ করে লগইন করুন।');
      return;
    }
    if (!selectedMethod) return;

    if (
      selectedMethod.max_accounts_per_user > 0 &&
      methodAccounts.length >= selectedMethod.max_accounts_per_user
    ) {
      setErrorMessage(
        `${selectedMethod.name_bn} মাধ্যমে সর্বোচ্চ ${toBengaliNumber(selectedMethod.max_accounts_per_user)}টি অ্যাকাউন্ট যুক্ত করা যাবে।`
      );
      return;
    }

    const validationError = validateForm(selectedMethod);
    if (validationError) {
      setErrorMessage(validationError);
      return;
    }

    if (settings.require_biometric_on_add) {
      const isAvail = await biometricAuthService.isBiometricAvailable().catch(() => false);
      if (isAvail) {
        const status = await biometricAuthService.getStatus().catch(() => null);
        if (isPasskeyGateRequired(status)) {
          try {
            setSaving(true);
            await biometricAuthService.authenticatePasskey('security_toggle');
            await executeAddSave();
          } catch (err: any) {
            setErrorMessage(err?.message || 'পাসকি যাচাইকরণ ব্যর্থ হয়েছে।');
            setSaving(false);
          }
          return;
        }
      }
    }

    await executeAddSave();
  };

  const handleUpdateSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!userId || !editingAccount?.id || !selectedMethod) return;
    setErrorMessage('');

    const validationError = validateForm(selectedMethod, editingAccount.id);
    if (validationError) {
      setErrorMessage(validationError);
      return;
    }

    try {
      setSaving(true);
      const cleanNumber = form.accountNumber.trim().replace(/\s+/g, '');
      await payoutAccountService.updateAccount(userId, editingAccount.id, {
        account_type: selectedMethod.key,
        account_number: cleanNumber,
        account_holder: form.accountHolder.trim(),
        account_subtype: form.accountSubtype || undefined,
        is_agent: form.isAgent,
        bank_name: selectedMethod.require_bank_fields ? form.bankName.trim() : undefined,
        branch_name: selectedMethod.require_bank_fields ? form.branchName.trim() : undefined,
        routing_number: selectedMethod.require_bank_fields ? form.routingNumber.trim() : undefined,
        extra_field_label: selectedMethod.extra_field_label || undefined,
        extra_field_value: form.extraFieldValue.trim() || undefined,
        is_default: form.isDefault
      });

      const refreshed = await payoutAccountService.getAccounts(userId);
      setAccounts(refreshed);
      setEditingAccount(null);
      setSuccessMessage(`✓ ${selectedMethod.name_bn} অ্যাকাউন্ট (${cleanNumber}) সফলভাবে আপডেট করা হয়েছে।`);
      setStep('method_accounts');
    } catch (err: any) {
      console.error('Update account error:', err);
      setErrorMessage(err?.message || 'অ্যাকাউন্ট আপডেট করতে সমস্যা হয়েছে।');
    } finally {
      setSaving(false);
    }
  };

  const handleSetDefault = async (acc: PayoutAccount) => {
    if (!userId || !acc.id) return;
    try {
      const ok = await payoutAccountService.setDefaultAccount(userId, acc.id);
      if (ok) {
        const refreshed = await payoutAccountService.getAccounts(userId);
        setAccounts(refreshed);
        setSuccessMessage(`✓ ${acc.account_number} প্রাইমারি অ্যাকাউন্ট হিসেবে সেট করা হয়েছে।`);
      }
    } catch {
      setErrorMessage('প্রাইমারি অ্যাকাউন্ট সেট করতে সমস্যা হয়েছে।');
    }
  };

  const confirmDelete = async () => {
    if (!userId || !deleteTarget?.id) return;
    setDeleting(true);
    setErrorMessage('');
    try {
      await payoutAccountService.deleteAccount(userId, deleteTarget.id);
      const refreshed = await payoutAccountService.getAccounts(userId);
      setAccounts(refreshed);
      setSuccessMessage(`✓ ${deleteTarget.account_number} অ্যাকাউন্টটি তালিকা থেকে মুছে ফেলা হয়েছে।`);
      setDeleteTarget(null);
    } catch (err: any) {
      setErrorMessage(err?.message || 'অ্যাকাউন্ট মুছে ফেলতে সমস্যা হয়েছে।');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <DashboardLayout>
      <div className="w-full max-w-[1040px] mx-auto space-y-4 py-1 sm:py-3">
        {/* Global Status Alerts */}
        {successMessage && (
          <div className="p-3.5 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl flex items-center justify-between gap-2 text-emerald-800 dark:text-emerald-200 text-xs sm:text-sm">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{successMessage}</span>
            </div>
            <GlassButton
              type="button"
              onClick={() => setSuccessMessage('')}
              className="text-xs font-bold text-emerald-700 dark:text-emerald-300 hover:underline cursor-pointer shrink-0"
             tint={0.5}>
              বন্ধ
            </GlassButton>
          </div>
        )}

        {errorMessage && (
          <div className="p-3.5 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl flex items-center justify-between gap-2 text-rose-800 dark:text-rose-200 text-xs sm:text-sm">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-[#e51b23] shrink-0" />
              <span>{errorMessage}</span>
            </div>
            <GlassButton
              type="button"
              onClick={() => setErrorMessage('')}
              className="text-xs font-bold text-[#e51b23] hover:underline cursor-pointer shrink-0"
             tint={0.5}>
              বন্ধ
            </GlassButton>
          </div>
        )}

        {/* ================================================================ */}
        {/* STEP 1: পেমেন্ট মাধ্যম নির্বাচন করুন (Method Selection Hub)      */}
        {/* ================================================================ */}
        {step === 'select_method' && (
          <div className="space-y-5">
            {/* Main Method Selection Card */}
            <div className="bg-white dark:bg-[#111113] rounded-2xl border border-zinc-200 dark:border-zinc-800 p-4 sm:p-6 space-y-5">
              {/* Header */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="w-1 h-5 rounded-full bg-[#c2410c]" />
                    <h1 className="text-lg sm:text-xl font-bold text-zinc-900 dark:text-zinc-50">
                      {settings.page_title || 'অ্যাড একাউন্ট'}
                    </h1>
                  </div>
                  <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-1 pl-3">
                    {settings.page_subtitle}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <GlassButton
                    type="button"
                    onClick={() => loadAllData(true)}
                    disabled={loading}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[10px] border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-semibold text-zinc-700 dark:text-zinc-200 transition-colors cursor-pointer"
                   material="tinted" tint={0.5}>
                    <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-[#c2410c]' : ''}`} strokeWidth={1.5} />
                    <span>রিফ্রেশ</span>
                  </GlassButton>
                  {accounts.length > 0 && (
                    <Link
                      to="/dashboard/withdraw"
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white text-xs font-semibold transition-colors"
                    >
                      <HandCoins className="w-3.5 h-3.5" strokeWidth={1.5} />
                      <span>টাকা উত্তোলন</span>
                    </Link>
                  )}
                </div>
              </div>

              {/* Notice Banner */}
              {settings.global_notice && (
                <div className="rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-3.5 flex items-start gap-2.5">
                  <div className="w-5 h-5 rounded-md bg-[#104b98] text-white flex items-center justify-center shrink-0 mt-0.5">
                    <Info className="w-3.5 h-3.5" strokeWidth={1.5} />
                  </div>
                  <p className="text-xs sm:text-[13px] text-zinc-700 dark:text-zinc-200 leading-relaxed">
                    {settings.global_notice}
                  </p>
                </div>
              )}

              {/* Method Selection Grid */}
              {loading ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                  {[1, 2, 3, 4, 5, 6].map(i => (
                    <div
                      key={i}
                      className="h-24 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                    />
                  ))}
                </div>
              ) : enabledAddMethods.length === 0 ? (
                <div className="py-10 text-center border border-dashed border-zinc-200 dark:border-zinc-800 rounded-xl space-y-2">
                  <Landmark className="w-8 h-8 text-zinc-400 mx-auto" strokeWidth={1.5} />
                  <p className="text-sm font-bold text-zinc-700 dark:text-zinc-200">
                    বর্তমানে কোনো অ্যাকাউন্ট যোগ করার মাধ্যম সক্রিয় নেই
                  </p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    অ্যাডমিন প্যানেলের "অ্যাড অ্যাকাউন্ট অপশন" থেকে মাধ্যম চালু করুন।
                  </p>
                </div>
              ) : (
                <div
                  role="radiogroup"
                  aria-label="পেমেন্ট মাধ্যম নির্বাচন"
                  className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3"
                >
                  {enabledAddMethods.map(method => {
                    const count = (accountsByMethod.get(method.key.toLowerCase()) || []).length;
                    const isActiveMethod = selectedMethod?.key.toLowerCase() === method.key.toLowerCase();
                    return (
                      <GlassButton
                        key={method.id}
                        type="button"
                        role="radio"
                        aria-checked={isActiveMethod}
                        onClick={() => openMethodFlow(method)}
                        className={`group p-3.5 rounded-xl border text-left flex items-center justify-between gap-2.5 transition-colors cursor-pointer ${
                          isActiveMethod
                            ? 'bg-orange-50/70 dark:bg-orange-950/25 border-[#c2410c] text-zinc-900 dark:text-zinc-50'
                            : 'bg-zinc-50 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700 hover:bg-white dark:hover:bg-zinc-900/80'
                        }`}
                       material="tinted" tint={0.5}>
                        <div className="flex items-center gap-3 min-w-0">
                          <MethodEmblem
                            method={method.key}
                            iconKey={method.icon_key}
                            logoUrl={method.logo_url}
                            brandColor={method.brand_color}
                            size="md"
                          />
                          <div className="min-w-0">
                            <div className="font-bold text-sm text-zinc-900 dark:text-zinc-50 truncate">
                              {method.name_bn}
                            </div>
                            <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5 tabular-nums">
                              {count > 0 ? (
                                <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                                  {toBengaliNumber(count)}টি অ্যাকাউন্ট যুক্ত
                                </span>
                              ) : (
                                <span>{method.name_en}</span>
                              )}
                            </div>
                          </div>
                        </div>
                        <ChevronRight
                          className={`w-4 h-4 shrink-0 transition-transform ${
                            isActiveMethod
                              ? 'text-[#c2410c] translate-x-0.5'
                              : 'text-zinc-400 group-hover:text-zinc-700 dark:group-hover:text-zinc-200 group-hover:translate-x-0.5'
                          }`}
                          strokeWidth={1.5}
                        />
                      </GlassButton>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Overview of Saved Accounts Across All Methods */}
            <div className="bg-white dark:bg-[#111113] rounded-2xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
              <div className="px-4 sm:px-6 py-3.5 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="w-1 h-4 rounded-full bg-[#104b98]" />
                  <h2 className="text-sm sm:text-base font-bold text-zinc-900 dark:text-zinc-50">
                    সংরক্ষিত অ্যাকাউন্ট সমূহ
                  </h2>
                  <span className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
                    ({toBengaliNumber(accounts.length)})
                  </span>
                </div>
              </div>

              {loading ? (
                <div className="p-4 space-y-2.5">
                  {[1, 2].map(i => (
                    <div key={i} className="h-14 rounded-xl bg-zinc-100 dark:bg-zinc-900" />
                  ))}
                </div>
              ) : accounts.length === 0 ? (
                <div className="p-8 text-center space-y-2">
                  <p className="text-sm font-semibold text-zinc-700 dark:text-zinc-200">
                    এখনো কোনো অ্যাকাউন্ট যুক্ত করা হয়নি
                  </p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    উপরের তালিকা থেকে বিকাশ, নগদ, রকেট বা ব্যাংক অপশনে ক্লিক করে অ্যাকাউন্ট যুক্ত করুন।
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
                  {accounts.map(acc => {
                    const meta = findMethodOption(settings.methods, acc.account_type);
                    return (
                      <div
                        key={acc.id}
                        className="px-4 sm:px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-zinc-50 dark:hover:bg-zinc-900/50 transition-colors"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <MethodEmblem
                            method={acc.account_type}
                            iconKey={meta?.icon_key}
                            logoUrl={meta?.logo_url}
                            brandColor={meta?.brand_color}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              <span className="font-mono font-bold text-sm text-zinc-900 dark:text-zinc-50 tabular-nums">
                                {acc.account_number}
                              </span>
                              <span className="text-xs font-semibold text-[#104b98] dark:text-sky-400">
                                {meta?.name_bn || acc.account_type}
                              </span>
                              {acc.is_default && (
                                <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                                  · প্রাইমারি
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                              {[
                                acc.account_holder,
                                acc.bank_name,
                                acc.account_subtype,
                                acc.is_agent ? 'এজেন্ট' : ''
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                          {meta && (
                            <GlassButton
                              type="button"
                              onClick={() => {
                                setSelectedMethodKey(meta.key);
                                setStep('method_accounts');
                              }}
                              className="px-3 py-1.5 rounded-[8px] border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-semibold text-zinc-700 dark:text-zinc-200 cursor-pointer"
                             tint={0.5}>
                              ম্যানেজ
                            </GlassButton>
                          )}
                          {settings.allow_edit_account && (
                            <GlassButton
                              type="button"
                              onClick={() => openEditAccount(acc, meta)}
                              className="p-2 rounded-[8px] border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:text-[#c2410c] hover:border-[#c2410c]/40 cursor-pointer"
                              title="সম্পাদনা করুন"
                             tint={0.5}>
                              <Pencil className="w-3.5 h-3.5" strokeWidth={1.5} />
                            </GlassButton>
                          )}
                          {settings.allow_delete_account && (
                            <GlassButton
                              type="button"
                              onClick={() => setDeleteTarget(acc)}
                              className="p-2 rounded-[8px] border border-zinc-200 dark:border-zinc-700 text-zinc-500 hover:text-[#e51b23] hover:border-rose-300 cursor-pointer"
                              title="মুছে ফেলুন"
                             tint={0.5}>
                              <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                            </GlassButton>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ================================================================ */}
        {/* STEP 2: নির্বাচিত মাধ্যমের অ্যাকাউন্ট ফর্ম (Add Account Form)    */}
        {/* ================================================================ */}
        {step === 'add_form' && selectedMethod && (
          <div className="max-w-[560px] mx-auto bg-white dark:bg-[#111113] rounded-2xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
            {/* Subpage Header */}
            <div className="px-4 py-3.5 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <GlassButton
                  type="button"
                  onClick={() => {
                    setErrorMessage('');
                    setStep(methodAccounts.length > 0 ? 'method_accounts' : 'select_method');
                  }}
                  className="p-1.5 -ml-1 rounded-[8px] hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 cursor-pointer shrink-0"
                  aria-label="পেছনে যান"
                 tint={0.5}>
                  <ArrowLeft className="w-5 h-5" strokeWidth={1.5} />
                </GlassButton>
                <h2 className="text-base font-bold text-zinc-900 dark:text-white truncate">
                  {selectedMethod.name_bn} অ্যাকাউন্ট যোগ করুন
                </h2>
              </div>
              <GlassButton
                type="button"
                onClick={() => setStep('select_method')}
                className="text-xs font-semibold text-[#104b98] dark:text-sky-400 hover:underline shrink-0 cursor-pointer"
               tint={0.5}>
                সকল মাধ্যম
              </GlassButton>
            </div>

            <form onSubmit={handleAddSubmit} className="p-4 sm:p-6 space-y-4">
              {/* Brand Identity Header */}
              <div className="flex flex-col items-center text-center space-y-1.5 pb-1">
                <MethodEmblem
                  method={selectedMethod.key}
                  iconKey={selectedMethod.icon_key}
                  logoUrl={selectedMethod.logo_url}
                  brandColor={selectedMethod.brand_color}
                  size="xl"
                />
                <div className="text-lg font-bold text-zinc-900 dark:text-white">
                  {selectedMethod.name_bn}
                </div>
                {selectedMethod.tagline && (
                  <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                    {selectedMethod.tagline}
                  </div>
                )}
              </div>

              {/* Instruction Info Box */}
              <div className="rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-3 flex items-start gap-2.5">
                <div className="w-5 h-5 rounded-md bg-[#104b98] text-white flex items-center justify-center shrink-0 mt-0.5">
                  <Info className="w-3.5 h-3.5" strokeWidth={1.5} />
                </div>
                <p className="text-xs text-zinc-700 dark:text-zinc-200 leading-relaxed">
                  {selectedMethod.instruction_title}
                </p>
              </div>

              {/* Bank Name + Quick Suggestions (if Bank method) */}
              {selectedMethod.require_bank_fields && (
                <div className="space-y-2">
                  <label className="block text-xs font-bold text-zinc-800 dark:text-zinc-200">
                    ব্যাংকের নাম <span className="text-[#e51b23]">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="যেমন: Islami Bank Bangladesh PLC"
                    value={form.bankName}
                    onChange={e => setForm(f => ({ ...f, bankName: e.target.value }))}
                    className="w-full px-3.5 py-2.5 rounded-[10px] border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm text-zinc-900 dark:text-white focus:outline-none focus:border-[#c2410c] focus:ring-2 focus:ring-[#c2410c]/15"
                  />
                  {selectedMethod.bank_list && selectedMethod.bank_list.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {selectedMethod.bank_list.slice(0, 6).map(b => (
                        <GlassButton
                          key={b}
                          type="button"
                          onClick={() => setForm(f => ({ ...f, bankName: b }))}
                          className={`px-2.5 py-1 rounded-[8px] text-[11px] font-medium border transition-colors cursor-pointer ${
                            form.bankName === b
                              ? 'bg-[#c2410c] text-white border-[#c2410c]'
                              : 'bg-zinc-50 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700 hover:border-[#c2410c]/50'
                          }`}
                         material="tinted" tint={0.5}>
                          {b}
                        </GlassButton>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Account Number */}
              <div>
                <label className="block text-xs font-bold text-zinc-800 dark:text-zinc-200 mb-1.5">
                  {selectedMethod.number_label} <span className="text-[#e51b23]">*</span>
                </label>
                <input
                  type="text"
                  inputMode={selectedMethod.digits_only ? 'numeric' : 'text'}
                  required
                  placeholder={selectedMethod.number_placeholder}
                  value={form.accountNumber}
                  onChange={e => {
                    const val = selectedMethod.digits_only
                      ? e.target.value.replace(/[^\d]/g, '')
                      : e.target.value;
                    setForm(f => ({ ...f, accountNumber: val }));
                    setErrorMessage('');
                  }}
                  maxLength={selectedMethod.max_digits + 2}
                  className="w-full px-3.5 py-3 rounded-[10px] border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm font-mono font-bold tabular-nums text-zinc-900 dark:text-white focus:outline-none focus:border-[#c2410c] focus:ring-2 focus:ring-[#c2410c]/15"
                />
              </div>

              {/* Account Holder Name */}
              <div>
                <label className="block text-xs font-bold text-zinc-800 dark:text-zinc-200 mb-1.5">
                  {selectedMethod.holder_label} <span className="text-[#e51b23]">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder={selectedMethod.holder_placeholder}
                  value={form.accountHolder}
                  onChange={e => setForm(f => ({ ...f, accountHolder: e.target.value }))}
                  className="w-full px-3.5 py-2.5 rounded-[10px] border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm text-zinc-900 dark:text-white focus:outline-none focus:border-[#c2410c] focus:ring-2 focus:ring-[#c2410c]/15"
                />
              </div>

              {/* Branch & Routing (Bank only) */}
              {selectedMethod.require_bank_fields && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-zinc-800 dark:text-zinc-200 mb-1.5">
                      ব্রাঞ্চ / শাখা
                    </label>
                    <input
                      type="text"
                      placeholder="যেমন: মতিঝিল শাখা, ঢাকা"
                      value={form.branchName}
                      onChange={e => setForm(f => ({ ...f, branchName: e.target.value }))}
                      className="w-full px-3.5 py-2.5 rounded-[10px] border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm text-zinc-900 dark:text-white focus:outline-none focus:border-[#c2410c]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-zinc-800 dark:text-zinc-200 mb-1.5">
                      রাউটিং নম্বর (ঐচ্ছিক)
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      placeholder="যেমন: 125274368"
                      value={form.routingNumber}
                      onChange={e => setForm(f => ({ ...f, routingNumber: e.target.value }))}
                      className="w-full px-3.5 py-2.5 rounded-[10px] border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm font-mono tabular-nums text-zinc-900 dark:text-white focus:outline-none focus:border-[#c2410c]"
                    />
                  </div>
                </div>
              )}

              {/* Account Sub-type (Personal / Agent / Merchant / Savings) */}
              {selectedMethod.sub_types.length > 0 && (
                <div>
                  <label className="block text-xs font-bold text-zinc-800 dark:text-zinc-200 mb-1.5">
                    অ্যাকাউন্ট টাইপ নির্বাচন করুন
                  </label>
                  <select
                    value={form.accountSubtype}
                    onChange={e => setForm(f => ({ ...f, accountSubtype: e.target.value }))}
                    className="w-full px-3.5 py-2.5 rounded-[10px] border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm font-semibold text-zinc-900 dark:text-white focus:outline-none focus:border-[#c2410c] cursor-pointer"
                  >
                    {selectedMethod.sub_types.map(st => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Optional Custom Extra Field (configured from Admin) */}
              {selectedMethod.extra_field_label && (
                <div>
                  <label className="block text-xs font-bold text-zinc-800 dark:text-zinc-200 mb-1.5">
                    {selectedMethod.extra_field_label}{' '}
                    {selectedMethod.extra_field_required && <span className="text-[#e51b23]">*</span>}
                  </label>
                  <input
                    type="text"
                    required={Boolean(selectedMethod.extra_field_required)}
                    placeholder={selectedMethod.extra_field_placeholder || ''}
                    value={form.extraFieldValue}
                    onChange={e => setForm(f => ({ ...f, extraFieldValue: e.target.value }))}
                    className="w-full px-3.5 py-2.5 rounded-[10px] border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm text-zinc-900 dark:text-white focus:outline-none focus:border-[#c2410c]"
                  />
                </div>
              )}

              {/* Agent & Default Checkboxes */}
              <div className="space-y-2 pt-1">
                {selectedMethod.show_agent_checkbox && (
                  <label className="flex items-center gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={form.isAgent}
                      onChange={e => setForm(f => ({ ...f, isAgent: e.target.checked }))}
                      className="w-4 h-4 rounded border-zinc-300 text-[#c2410c] focus:ring-[#c2410c]"
                    />
                    <span className="text-xs sm:text-sm font-medium text-zinc-700 dark:text-zinc-200">
                      {selectedMethod.agent_checkbox_label || 'এজেন্ট (পার্সোনাল এজেন্ট)'}
                    </span>
                  </label>
                )}

                <label className="flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={form.isDefault}
                    onChange={e => setForm(f => ({ ...f, isDefault: e.target.checked }))}
                    className="w-4 h-4 rounded border-zinc-300 text-[#c2410c] focus:ring-[#c2410c]"
                  />
                  <span className="text-xs sm:text-sm font-medium text-zinc-700 dark:text-zinc-200">
                    প্রাইমারি / ডিফল্ট অ্যাকাউন্ট হিসেবে সেট করুন
                  </span>
                </label>
              </div>

              {/* Submit Button */}
              <GlassButton
                type="submit"
                disabled={saving}
                className="w-full py-3 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] disabled:opacity-50 text-white font-semibold text-sm transition-colors cursor-pointer flex items-center justify-center gap-2"
               material="tinted" tint={0.5}>
                {saving ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" strokeWidth={1.5} />
                    <span>সংরক্ষণ হচ্ছে...</span>
                  </>
                ) : (
                  <>
                    <Check className="w-4 h-4" strokeWidth={1.5} />
                    <span>যাচাই ও সংরক্ষণ করুন</span>
                  </>
                )}
              </GlassButton>

              {/* Bottom Verification Note */}
              <div className="rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-3 flex items-center gap-2.5">
                <ShieldCheck className="w-5 h-5 text-[#104b98] dark:text-sky-400 shrink-0" strokeWidth={1.5} />
                <p className="text-xs text-zinc-600 dark:text-zinc-300">
                  {selectedMethod.instruction_note}
                </p>
              </div>
            </form>
          </div>
        )}

        {/* ================================================================ */}
        {/* STEP 3: অ্যাকাউন্ট যোগ সফল                                       */}
        {/* ================================================================ */}
        {step === 'add_success' && selectedMethod && lastAddedAccount && (
          <div className="max-w-[520px] mx-auto bg-white dark:bg-[#111113] rounded-2xl border border-zinc-200 dark:border-zinc-800 p-5 sm:p-7 space-y-5 text-center">
            <div className="w-16 h-16 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-8 h-8 text-emerald-600 dark:text-emerald-400" strokeWidth={1.5} />
            </div>

            <div className="space-y-1.5">
              <div className="inline-block px-4 py-1.5 rounded-md bg-emerald-600 text-white text-sm font-bold">
                {selectedMethod.name_bn} অ্যাকাউন্ট যোগ সফল
              </div>
              <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-300 pt-1">
                আপনার {selectedMethod.name_bn} নম্বরটি সফলভাবে আপনার অ্যাকাউন্ট তালিকায় যোগ করা হয়েছে।
              </p>
            </div>

            {/* Summary Details Card */}
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 p-4 text-left space-y-3">
              <div className="flex items-center gap-3 pb-3 border-b border-zinc-200 dark:border-zinc-800">
                <MethodEmblem
                  method={selectedMethod.key}
                  iconKey={selectedMethod.icon_key}
                  logoUrl={selectedMethod.logo_url}
                  brandColor={selectedMethod.brand_color}
                  size="md"
                />
                <div>
                  <div className="text-sm font-bold text-zinc-900 dark:text-white">
                    {selectedMethod.name_bn}
                  </div>
                  <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    {selectedMethod.name_en}
                  </div>
                </div>
              </div>

              <div className="space-y-2 text-xs sm:text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-zinc-500 dark:text-zinc-400">অ্যাকাউন্ট নম্বর</span>
                  <span className="font-mono font-bold text-zinc-900 dark:text-white tabular-nums">
                    {lastAddedAccount.account_number}
                  </span>
                </div>
                {lastAddedAccount.account_holder && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-zinc-500 dark:text-zinc-400">অ্যাকাউন্টের নাম</span>
                    <span className="font-bold text-zinc-900 dark:text-white">
                      {lastAddedAccount.account_holder}
                    </span>
                  </div>
                )}
                {lastAddedAccount.bank_name && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-zinc-500 dark:text-zinc-400">ব্যাংকের নাম</span>
                    <span className="font-semibold text-zinc-900 dark:text-white">
                      {lastAddedAccount.bank_name}
                    </span>
                  </div>
                )}
                {lastAddedAccount.branch_name && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-zinc-500 dark:text-zinc-400">শাখা</span>
                    <span className="font-semibold text-zinc-900 dark:text-white">
                      {lastAddedAccount.branch_name}
                    </span>
                  </div>
                )}
                {lastAddedAccount.account_subtype && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-zinc-500 dark:text-zinc-400">অ্যাকাউন্ট টাইপ</span>
                    <span className="font-semibold text-zinc-900 dark:text-white">
                      {lastAddedAccount.account_subtype}
                    </span>
                  </div>
                )}
                {selectedMethod.show_agent_checkbox && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-zinc-500 dark:text-zinc-400">এজেন্ট</span>
                    <span className="font-semibold text-zinc-900 dark:text-white">
                      {lastAddedAccount.is_agent ? 'হ্যাঁ' : 'না'}
                    </span>
                  </div>
                )}
              </div>
            </div>

            <div className="space-y-2.5 pt-1">
              <GlassButton
                type="button"
                onClick={() => setStep('method_accounts')}
                className="w-full py-3 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white font-bold text-sm transition-colors cursor-pointer flex items-center justify-center gap-2"
               material="tinted" tint={0.5}>
                <Home className="w-4 h-4" strokeWidth={1.5} />
                <span>ঠিক আছে</span>
              </GlassButton>

              <Link
                to="/dashboard/withdraw"
                className="w-full py-2.5 rounded-[10px] border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-xs font-bold text-zinc-700 dark:text-zinc-200 flex items-center justify-center gap-1.5 transition-colors"
              >
                <HandCoins className="w-4 h-4 text-emerald-600" strokeWidth={1.5} />
                <span>টাকা উত্তোলন করুন</span>
              </Link>
            </div>
          </div>
        )}

        {/* ================================================================ */}
        {/* STEP 4: মাধ্যমের সংরক্ষিত অ্যাকাউন্টসমূহ (Method Accounts List)  */}
        {/* ================================================================ */}
        {step === 'method_accounts' && selectedMethod && (
          <div className="max-w-[600px] mx-auto bg-white dark:bg-[#111113] rounded-2xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
            {/* Header Bar */}
            <div className="px-4 py-3.5 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <GlassButton
                  type="button"
                  onClick={() => {
                    setErrorMessage('');
                    setStep('select_method');
                  }}
                  className="p-1.5 -ml-1 rounded-[8px] hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 cursor-pointer shrink-0"
                  aria-label="পেছনে যান"
                 tint={0.5}>
                  <ArrowLeft className="w-5 h-5" strokeWidth={1.5} />
                </GlassButton>
                <h2 className="text-base font-bold text-zinc-900 dark:text-white truncate">
                  {selectedMethod.name_bn} অ্যাকাউন্টসমূহ
                </h2>
              </div>
              <Link
                to="/dashboard/withdraw"
                className="text-xs font-bold text-[#c2410c] dark:text-orange-400 hover:underline shrink-0"
              >
                উত্তোলন করুন
              </Link>
            </div>

            <div className="p-4 sm:p-6 space-y-5">
              {/* Brand Lockup */}
              <div className="flex flex-col items-center text-center space-y-1.5">
                <MethodEmblem
                  method={selectedMethod.key}
                  iconKey={selectedMethod.icon_key}
                  logoUrl={selectedMethod.logo_url}
                  brandColor={selectedMethod.brand_color}
                  size="xl"
                />
                <div className="text-lg font-bold text-zinc-900 dark:text-white">
                  {selectedMethod.name_bn}
                </div>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  আপনার যোগ করা {selectedMethod.name_bn} অ্যাকাউন্টসমূহ
                </p>
              </div>

              {/* Saved Accounts List */}
              {methodAccounts.length === 0 ? (
                <div className="p-6 text-center rounded-xl border border-dashed border-zinc-200 dark:border-zinc-800 space-y-2">
                  <p className="text-sm font-semibold text-zinc-700 dark:text-zinc-200">
                    কোনো {selectedMethod.name_bn} অ্যাকাউন্ট যুক্ত নেই
                  </p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    নিচের বাটনে ক্লিক করে নতুন অ্যাকাউন্ট যোগ করুন।
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {methodAccounts.map(acc => (
                    <div
                      key={acc.id}
                      className={`p-3.5 rounded-xl border transition-colors flex items-center justify-between gap-3 ${
                        acc.is_default
                          ? 'border-[#c2410c]/45 bg-orange-50/40 dark:bg-orange-950/20'
                          : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/50'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <MethodEmblem
                          method={selectedMethod.key}
                          iconKey={selectedMethod.icon_key}
                          logoUrl={selectedMethod.logo_url}
                          brandColor={selectedMethod.brand_color}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="font-mono font-bold text-sm sm:text-base text-zinc-900 dark:text-white tabular-nums">
                              {acc.account_number}
                            </span>
                            {acc.is_default && (
                              <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                                · প্রাইমারি
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-zinc-600 dark:text-zinc-300 truncate">
                            {acc.account_holder || selectedMethod.name_bn}
                            {acc.bank_name ? ` · ${acc.bank_name}` : ''}
                          </div>
                          <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                            {[
                              acc.account_subtype || 'পার্সোনাল',
                              acc.is_agent ? 'এজেন্ট' : '',
                              acc.branch_name || ''
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                        </div>
                      </div>

                      {/* Account Actions */}
                      <div className="flex items-center gap-1.5 shrink-0">
                        {!acc.is_default && (
                          <GlassButton
                            type="button"
                            onClick={() => handleSetDefault(acc)}
                            className="p-2 rounded-[8px] border border-zinc-200 dark:border-zinc-700 text-zinc-500 hover:text-amber-600 hover:border-amber-300 cursor-pointer"
                            title="প্রাইমারি করুন"
                           tint={0.5}>
                            <Star className="w-4 h-4" strokeWidth={1.5} />
                          </GlassButton>
                        )}
                        {settings.allow_edit_account && (
                          <GlassButton
                            type="button"
                            onClick={() => openEditAccount(acc, selectedMethod)}
                            className="p-2 rounded-[8px] border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:text-[#c2410c] hover:border-[#c2410c]/40 cursor-pointer"
                            title="অ্যাকাউন্ট সম্পাদনা"
                           tint={0.5}>
                            <Pencil className="w-4 h-4" strokeWidth={1.5} />
                          </GlassButton>
                        )}
                        {settings.allow_delete_account && (
                          <GlassButton
                            type="button"
                            onClick={() => setDeleteTarget(acc)}
                            className="p-2 rounded-[8px] border border-zinc-200 dark:border-zinc-700 text-zinc-500 hover:text-[#e51b23] hover:border-rose-300 cursor-pointer"
                            title="মুছে ফেলুন"
                           tint={0.5}>
                            <Trash2 className="w-4 h-4" strokeWidth={1.5} />
                          </GlassButton>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Add More Button */}
              <GlassButton
                type="button"
                onClick={() => openAddMoreForMethod(selectedMethod)}
                className="w-full py-3 rounded-[10px] border border-[#c2410c] text-[#c2410c] dark:text-orange-400 hover:bg-orange-50 dark:hover:bg-orange-950/30 font-bold text-sm transition-colors cursor-pointer flex items-center justify-center gap-2"
               tint={0.5}>
                <Plus className="w-4 h-4" strokeWidth={1.5} />
                <span>আরও {selectedMethod.name_bn} নম্বর যোগ করুন</span>
              </GlassButton>
            </div>
          </div>
        )}

        {/* ================================================================ */}
        {/* STEP 5: অ্যাকাউন্ট সম্পাদনা (Edit Account Form)                  */}
        {/* ================================================================ */}
        {step === 'edit_form' && selectedMethod && editingAccount && (
          <div className="max-w-[560px] mx-auto bg-white dark:bg-[#111113] rounded-2xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
            <div className="px-4 py-3.5 border-b border-zinc-200 dark:border-zinc-800 flex items-center gap-2.5">
              <GlassButton
                type="button"
                onClick={() => {
                  setErrorMessage('');
                  setEditingAccount(null);
                  setStep('method_accounts');
                }}
                className="p-1.5 -ml-1 rounded-[8px] hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 cursor-pointer"
                aria-label="পেছনে যান"
               tint={0.5}>
                <ArrowLeft className="w-5 h-5" strokeWidth={1.5} />
              </GlassButton>
              <h2 className="text-base font-bold text-zinc-900 dark:text-white">
                অ্যাকাউন্ট সম্পাদনা
              </h2>
            </div>

            <form onSubmit={handleUpdateSubmit} className="p-4 sm:p-6 space-y-4">
              <div className="flex flex-col items-center text-center space-y-1">
                <MethodEmblem
                  method={selectedMethod.key}
                  iconKey={selectedMethod.icon_key}
                  logoUrl={selectedMethod.logo_url}
                  brandColor={selectedMethod.brand_color}
                  size="lg"
                />
                <div className="text-base font-bold text-zinc-900 dark:text-white">
                  {selectedMethod.name_bn}
                </div>
              </div>

              {selectedMethod.require_bank_fields && (
                <div>
                  <label className="block text-xs font-bold text-zinc-800 dark:text-zinc-200 mb-1.5">
                    ব্যাংকের নাম <span className="text-[#e51b23]">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={form.bankName}
                    onChange={e => setForm(f => ({ ...f, bankName: e.target.value }))}
                    className="w-full px-3.5 py-2.5 rounded-[10px] border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm text-zinc-900 dark:text-white focus:outline-none focus:border-[#c2410c]"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-zinc-800 dark:text-zinc-200 mb-1.5">
                  {selectedMethod.name_bn} নম্বর <span className="text-[#e51b23]">*</span>
                </label>
                <input
                  type="text"
                  inputMode={selectedMethod.digits_only ? 'numeric' : 'text'}
                  required
                  value={form.accountNumber}
                  onChange={e => {
                    const val = selectedMethod.digits_only
                      ? e.target.value.replace(/[^\d]/g, '')
                      : e.target.value;
                    setForm(f => ({ ...f, accountNumber: val }));
                  }}
                  className="w-full px-3.5 py-2.5 rounded-[10px] border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm font-mono font-bold tabular-nums text-zinc-900 dark:text-white focus:outline-none focus:border-[#c2410c]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-zinc-800 dark:text-zinc-200 mb-1.5">
                  অ্যাকাউন্টের নাম <span className="text-[#e51b23]">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={form.accountHolder}
                  onChange={e => setForm(f => ({ ...f, accountHolder: e.target.value }))}
                  className="w-full px-3.5 py-2.5 rounded-[10px] border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm text-zinc-900 dark:text-white focus:outline-none focus:border-[#c2410c]"
                />
              </div>

              {selectedMethod.require_bank_fields && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-zinc-800 dark:text-zinc-200 mb-1.5">
                      ব্রাঞ্চ / শাখা
                    </label>
                    <input
                      type="text"
                      value={form.branchName}
                      onChange={e => setForm(f => ({ ...f, branchName: e.target.value }))}
                      className="w-full px-3.5 py-2.5 rounded-[10px] border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm text-zinc-900 dark:text-white focus:outline-none focus:border-[#c2410c]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-zinc-800 dark:text-zinc-200 mb-1.5">
                      রাউটিং নম্বর
                    </label>
                    <input
                      type="text"
                      value={form.routingNumber}
                      onChange={e => setForm(f => ({ ...f, routingNumber: e.target.value }))}
                      className="w-full px-3.5 py-2.5 rounded-[10px] border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm font-mono tabular-nums text-zinc-900 dark:text-white focus:outline-none focus:border-[#c2410c]"
                    />
                  </div>
                </div>
              )}

              {selectedMethod.sub_types.length > 0 && (
                <div>
                  <label className="block text-xs font-bold text-zinc-800 dark:text-zinc-200 mb-1.5">
                    অ্যাকাউন্ট টাইপ
                  </label>
                  <select
                    value={form.accountSubtype}
                    onChange={e => setForm(f => ({ ...f, accountSubtype: e.target.value }))}
                    className="w-full px-3.5 py-2.5 rounded-[10px] border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm font-semibold text-zinc-900 dark:text-white focus:outline-none focus:border-[#c2410c] cursor-pointer"
                  >
                    {selectedMethod.sub_types.map(st => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {selectedMethod.extra_field_label && (
                <div>
                  <label className="block text-xs font-bold text-zinc-800 dark:text-zinc-200 mb-1.5">
                    {selectedMethod.extra_field_label}
                  </label>
                  <input
                    type="text"
                    value={form.extraFieldValue}
                    onChange={e => setForm(f => ({ ...f, extraFieldValue: e.target.value }))}
                    className="w-full px-3.5 py-2.5 rounded-[10px] border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm text-zinc-900 dark:text-white focus:outline-none focus:border-[#c2410c]"
                  />
                </div>
              )}

              <div className="space-y-2">
                {selectedMethod.show_agent_checkbox && (
                  <label className="flex items-center gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={form.isAgent}
                      onChange={e => setForm(f => ({ ...f, isAgent: e.target.checked }))}
                      className="w-4 h-4 rounded border-zinc-300 text-[#c2410c]"
                    />
                    <span className="text-xs sm:text-sm font-medium text-zinc-700 dark:text-zinc-200">
                      {selectedMethod.agent_checkbox_label || 'এজেন্ট (পার্সোনাল এজেন্ট)'}
                    </span>
                  </label>
                )}

                <label className="flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={form.isDefault}
                    onChange={e => setForm(f => ({ ...f, isDefault: e.target.checked }))}
                    className="w-4 h-4 rounded border-zinc-300 text-[#c2410c]"
                  />
                  <span className="text-xs sm:text-sm font-medium text-zinc-700 dark:text-zinc-200">
                    প্রাইমারি অ্যাকাউন্ট হিসেবে সেট করুন
                  </span>
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-2">
                <GlassButton
                  type="button"
                  onClick={() => {
                    setEditingAccount(null);
                    setStep('method_accounts');
                  }}
                  disabled={saving}
                  className="py-2.5 rounded-[10px] border border-zinc-300 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 font-bold text-sm cursor-pointer"
                 tint={0.5}>
                  বাতিল
                </GlassButton>
                <GlassButton
                  type="submit"
                  disabled={saving}
                  className="py-2.5 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] disabled:opacity-50 text-white font-bold text-sm transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                 material="tinted" tint={0.5}>
                  <Check className="w-4 h-4" strokeWidth={1.5} />
                  <span>{saving ? 'আপডেট হচ্ছে...' : 'আপডেট করুন'}</span>
                </GlassButton>
              </div>
            </form>
          </div>
        )}
      </div>

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 bg-zinc-950/65 z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-2xl max-w-sm w-full p-6 shadow-xl space-y-4 text-center">
            <div className="w-12 h-12 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-[#e51b23] flex items-center justify-center mx-auto">
              <Trash2 className="w-5 h-5" strokeWidth={1.5} />
            </div>
            <div className="space-y-1.5">
              <h3 className="text-base font-bold text-zinc-900 dark:text-zinc-50">
                অ্যাকাউন্ট মুছে ফেলবেন?
              </h3>
              <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed">
                এই{' '}
                <strong className="text-zinc-900 dark:text-white">
                  {findMethodOption(settings.methods, deleteTarget.account_type)?.name_bn ||
                    deleteTarget.account_type}
                </strong>{' '}
                নম্বরটি (<span className="font-mono font-bold tabular-nums">{deleteTarget.account_number}</span>) আপনার অ্যাকাউন্ট তালিকা থেকে মুছে ফেলা হবে।
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <GlassButton
                type="button"
                onClick={() => setDeleteTarget(null)}
                disabled={deleting}
                className="py-2.5 rounded-[10px] border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 text-xs sm:text-sm font-semibold cursor-pointer"
               material="tinted" tint={0.5}>
                না
              </GlassButton>
              <GlassButton
                type="button"
                onClick={confirmDelete}
                disabled={deleting}
                className="py-2.5 rounded-[10px] bg-[#e51b23] hover:bg-rose-700 text-white text-xs sm:text-sm font-semibold cursor-pointer disabled:opacity-50"
               material="tinted" tint={0.5}>
                {deleting ? 'মুছছে...' : 'মুছে ফেলুন'}
              </GlassButton>
            </div>
          </div>
        </div>
      )}
    </DashboardLayout>
  );
}
