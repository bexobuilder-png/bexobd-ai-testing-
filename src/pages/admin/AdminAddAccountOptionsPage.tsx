import { useState, useEffect, type FormEvent } from 'react';
import {
  Landmark,
  Plus,
  RefreshCw,
  Save,
  CheckCircle2,
  AlertCircle,
  ArrowUp,
  ArrowDown,
  Pencil,
  Trash2,
  X,
  RotateCcw,
  ShieldCheck,
  Sliders,
  Eye,
  EyeOff
} from 'lucide-react';
import MethodEmblem from '../../components/payout/MethodEmblem';
import {
  getGlobalAddAccountSettings,
  saveGlobalAddAccountSettings,
  DEFAULT_GLOBAL_ADD_ACCOUNT_SETTINGS,
  DEFAULT_ADD_ACCOUNT_METHODS,
  type GlobalAddAccountSettings,
  type AddAccountMethodOption,
  type AddAccountMethodCategory
} from '../../lib/addAccountOptionsService';
import { toBengaliNumber } from '../../data/categoryCatalog';
import { GlassButton } from '@/components/liquid-glass';

const ICON_OPTIONS = [
  { value: 'bkash', label: 'bKash (বিকাশ)' },
  { value: 'nagad', label: 'Nagad (নগদ)' },
  { value: 'rocket', label: 'Rocket (রকেট)' },
  { value: 'mcash', label: 'mCash (এমক্যাশ)' },
  { value: 'cellfin', label: 'CellFin (সেলফিন)' },
  { value: 'upay', label: 'Upay (উপায়)' },
  { value: 'bank', label: 'Bank (ব্যাংক)' },
  { value: 'wallet', label: 'Wallet (ওয়ালেট)' },
  { value: 'globe', label: 'International / Global' },
  { value: 'card', label: 'Card / Other' }
];

const QUICK_METHOD_PRESETS: Partial<AddAccountMethodOption>[] = [
  {
    key: 'Tap',
    name_bn: 'ট্যাপ',
    name_en: 'Tap',
    tagline: 'ট্রাস্ট আজিয়াটা ডিজিটাল মানি',
    subtitle: 'ট্যাপ নাম্বারে',
    icon_key: 'wallet',
    brand_color: '#16A34A',
    category: 'mfs',
    min_digits: 11,
    max_digits: 11,
    digits_only: true,
    sub_types: ['পার্সোনাল', 'এজেন্ট']
  },
  {
    key: 'SureCash',
    name_bn: 'শিওরক্যাশ',
    name_en: 'SureCash',
    tagline: 'মোবাইল ব্যাংকিং সেবা',
    subtitle: 'শিওরক্যাশ নাম্বারে',
    icon_key: 'wallet',
    brand_color: '#0284C7',
    category: 'mfs',
    min_digits: 11,
    max_digits: 11,
    digits_only: true,
    sub_types: ['পার্সোনাল']
  },
  {
    key: 'OKWallet',
    name_bn: 'ওকে ওয়ালেট',
    name_en: 'OK Wallet',
    tagline: 'ওয়ান ব্যাংক ডিজিটাল ওয়ালেট',
    subtitle: 'ওকে ওয়ালেট নাম্বারে',
    icon_key: 'wallet',
    brand_color: '#0D9488',
    category: 'mfs',
    min_digits: 11,
    max_digits: 11,
    digits_only: true,
    sub_types: ['পার্সোনাল']
  },
  {
    key: 'Payoneer',
    name_bn: 'পেওনিয়ার',
    name_en: 'Payoneer',
    tagline: 'ইন্টারন্যাশনাল পেআউট',
    subtitle: 'Payoneer ইমেইল/আইডি',
    icon_key: 'globe',
    brand_color: '#FF4800',
    category: 'international',
    number_label: 'Payoneer ইমেইল / অ্যাকাউন্ট আইডি',
    number_placeholder: 'example@email.com',
    min_digits: 5,
    max_digits: 80,
    digits_only: false,
    sub_types: ['পার্সোনাল', 'বিজনেস']
  },
  {
    key: 'Binance',
    name_bn: 'বিন্যান্স পে',
    name_en: 'Binance Pay',
    tagline: 'ক্রিপ্টো ও USDT পেমেন্ট',
    subtitle: 'Binance Pay ID / UID',
    icon_key: 'globe',
    brand_color: '#F0B90B',
    category: 'international',
    number_label: 'Binance UID / Pay ID',
    number_placeholder: 'যেমন: 123456789',
    min_digits: 6,
    max_digits: 40,
    digits_only: false,
    sub_types: ['TRC20', 'BEP20', 'Binance Pay ID']
  }
];

function createBlankMethod(sortOrder: number): AddAccountMethodOption {
  return {
    id: `method-custom-${Date.now()}`,
    key: '',
    name_bn: '',
    name_en: '',
    tagline: 'দ্রুত ও নিরাপদ পেমেন্ট মাধ্যম',
    subtitle: 'নাম্বারে উত্তোলন',
    icon_key: 'wallet',
    brand_color: '#0052cc',
    logo_url: '',
    is_enabled: true,
    allow_add_account: true,
    show_in_withdraw: true,
    sort_order: sortOrder,
    category: 'mfs',
    number_label: 'অ্যাকাউন্ট নম্বর লিখুন',
    number_placeholder: '017XXXXXXXX',
    holder_label: 'অ্যাকাউন্টের নাম লিখুন',
    holder_placeholder: 'অ্যাকাউন্ট হোল্ডারের নাম',
    min_digits: 11,
    max_digits: 11,
    digits_only: true,
    sub_types: ['পার্সোনাল', 'এজেন্ট'],
    show_agent_checkbox: false,
    agent_checkbox_label: 'এজেন্ট (পার্সোনাল এজেন্ট)',
    require_bank_fields: false,
    bank_list: [],
    extra_field_label: '',
    extra_field_placeholder: '',
    extra_field_required: false,
    instruction_title: 'সঠিক অ্যাকাউন্ট নম্বর ও নাম লিখে যাচাই করুন।',
    instruction_note: 'সঠিক তথ্য প্রদান করুন, তাহলে অ্যাকাউন্ট যোগ হবে।',
    max_accounts_per_user: 0,
    min_withdraw_amount: undefined,
    max_withdraw_amount: 50000,
    charge_note: ''
  };
}

export default function AdminAddAccountOptionsPage() {
  const [settings, setSettings] = useState<GlobalAddAccountSettings>(DEFAULT_GLOBAL_ADD_ACCOUNT_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [filterTab, setFilterTab] = useState<'all' | 'enabled' | 'disabled' | 'bank'>('all');

  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Add/Edit Method Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingMethodId, setEditingMethodId] = useState<string | null>(null);
  const [methodDraft, setMethodDraft] = useState<AddAccountMethodOption>(createBlankMethod(1));
  const [subTypesText, setSubTypesText] = useState('');
  const [bankListText, setBankListText] = useState('');

  // Confirmations
  const [deleteTarget, setDeleteTarget] = useState<AddAccountMethodOption | null>(null);
  const [showRestoreConfirm, setShowRestoreConfirm] = useState(false);

  const showToast = (type: 'success' | 'error', text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4000);
  };

  const loadSettings = async (force = false) => {
    try {
      setLoading(true);
      const data = await getGlobalAddAccountSettings(force);
      setSettings(data);
    } catch (err) {
      console.error('Failed to load Add Account Options:', err);
      showToast('error', 'সেটিংস লোড করতে সমস্যা হয়েছে।');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSettings(true);
  }, []);

  const persistSettings = async (next: GlobalAddAccountSettings, successText = '✓ গ্লোবাল অ্যাড অ্যাকাউন্ট অপশন সেভ করা হয়েছে!') => {
    try {
      setSaving(true);
      const saved = await saveGlobalAddAccountSettings(next);
      setSettings(saved);
      showToast('success', successText);
    } catch (err: any) {
      console.error('Save error:', err);
      showToast('error', err?.message || 'সেভ করতে সমস্যা হয়েছে।');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveGlobalPolicies = (e: FormEvent) => {
    e.preventDefault();
    void persistSettings(settings, '✓ গ্লোবাল নীতিমালা ও শিরোনাম সংরক্ষিত হয়েছে!');
  };

  const handleToggleMethodField = (
    methodId: string,
    field: 'is_enabled' | 'allow_add_account' | 'show_in_withdraw'
  ) => {
    const nextMethods = settings.methods.map(m =>
      m.id === methodId ? { ...m, [field]: !m[field] } : m
    );
    const next = { ...settings, methods: nextMethods };
    setSettings(next);
    void persistSettings(next, '✓ মাধ্যমের স্ট্যাটাস আপডেট হয়েছে!');
  };

  const handleMoveOrder = (methodId: string, direction: 'up' | 'down') => {
    const sorted = [...settings.methods].sort((a, b) => a.sort_order - b.sort_order);
    const idx = sorted.findIndex(m => m.id === methodId);
    if (idx < 0) return;
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= sorted.length) return;

    const copy = [...sorted];
    const temp = copy[idx];
    copy[idx] = copy[swapIdx];
    copy[swapIdx] = temp;

    const reindexed = copy.map((m, i) => ({ ...m, sort_order: i + 1 }));
    const next = { ...settings, methods: reindexed };
    setSettings(next);
    void persistSettings(next, '✓ ক্রম (Order) আপডেট হয়েছে!');
  };

  const openAddModal = () => {
    setEditingMethodId(null);
    const blank = createBlankMethod(settings.methods.length + 1);
    setMethodDraft(blank);
    setSubTypesText(blank.sub_types.join(', '));
    setBankListText('');
    setModalOpen(true);
  };

  const openEditModal = (m: AddAccountMethodOption) => {
    setEditingMethodId(m.id);
    setMethodDraft({ ...m });
    setSubTypesText((m.sub_types || []).join(', '));
    setBankListText((m.bank_list || []).join(', '));
    setModalOpen(true);
  };

  const applyPresetToDraft = (preset: Partial<AddAccountMethodOption>) => {
    const updated: AddAccountMethodOption = {
      ...methodDraft,
      ...preset,
      id: editingMethodId || `method-${(preset.key || 'custom').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now()}`,
      number_label: preset.number_label || `${preset.name_bn || preset.key} নম্বর লিখুন`,
      instruction_title: preset.instruction_title || `${preset.name_bn || preset.key} নম্বর ও সঠিক তথ্য দিয়ে যাচাই করুন।`
    };
    setMethodDraft(updated);
    setSubTypesText((updated.sub_types || []).join(', '));
    setBankListText((updated.bank_list || []).join(', '));
  };

  const handleSaveMethodModal = async (e: FormEvent) => {
    e.preventDefault();
    const cleanKey = (methodDraft.key || methodDraft.name_en || methodDraft.name_bn).trim();
    const cleanBn = (methodDraft.name_bn || cleanKey).trim();
    const cleanEn = (methodDraft.name_en || cleanKey).trim();

    if (!cleanKey || !cleanBn) {
      showToast('error', 'অনুগ্রহ করে মাধ্যমের নাম ও কী (Key) লিখুন।');
      return;
    }

    const parsedSubTypes = subTypesText
      .split(',')
      .map(s => s.trim())
      .filter(Boolean);

    const parsedBankList = bankListText
      .split(',')
      .map(s => s.trim())
      .filter(Boolean);

    const finalized: AddAccountMethodOption = {
      ...methodDraft,
      key: cleanKey,
      name_bn: cleanBn,
      name_en: cleanEn,
      sub_types: parsedSubTypes,
      bank_list: parsedBankList.length > 0 ? parsedBankList : undefined,
      min_digits: Math.max(2, Number(methodDraft.min_digits) || 11),
      max_digits: Math.max(Number(methodDraft.min_digits) || 11, Number(methodDraft.max_digits) || 11),
      max_accounts_per_user: Math.max(0, Number(methodDraft.max_accounts_per_user) || 0)
    };

    let nextMethods: AddAccountMethodOption[];
    if (editingMethodId) {
      nextMethods = settings.methods.map(m => (m.id === editingMethodId ? finalized : m));
    } else {
      const duplicateKey = settings.methods.find(
        m => m.key.toLowerCase() === finalized.key.toLowerCase()
      );
      if (duplicateKey) {
        showToast('error', `"${finalized.key}" নামে একটি মাধ্যম ইতোমধ্যে রয়েছে।`);
        return;
      }
      nextMethods = [...settings.methods, finalized];
    }

    const next = { ...settings, methods: nextMethods };
    setModalOpen(false);
    await persistSettings(
      next,
      editingMethodId
        ? `✓ "${finalized.name_bn}" মাধ্যমটি আপডেট করা হয়েছে!`
        : `✓ নতুন মাধ্যম "${finalized.name_bn}" যোগ করা হয়েছে!`
    );
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const nextMethods = settings.methods
      .filter(m => m.id !== deleteTarget.id)
      .map((m, idx) => ({ ...m, sort_order: idx + 1 }));
    const next = { ...settings, methods: nextMethods };
    setDeleteTarget(null);
    await persistSettings(next, `✓ "${deleteTarget.name_bn}" মাধ্যমটি মুছে ফেলা হয়েছে।`);
  };

  const handleRestoreMissingDefaults = async () => {
    const existingKeys = new Set(settings.methods.map(m => m.key.toLowerCase()));
    const missing = DEFAULT_ADD_ACCOUNT_METHODS.filter(
      dm => !existingKeys.has(dm.key.toLowerCase())
    );
    const merged = [
      ...settings.methods,
      ...missing.map((m, i) => ({ ...m, sort_order: settings.methods.length + i + 1 }))
    ];
    const next = { ...settings, methods: merged };
    setShowRestoreConfirm(false);
    await persistSettings(
      next,
      missing.length > 0
        ? `✓ ${toBengaliNumber(missing.length)}টি ডিফল্ট মাধ্যম পুনরুদ্ধার করা হয়েছে!`
        : 'সবগুলো ডিফল্ট মাধ্যম ইতোমধ্যে বিদ্যমান।'
    );
  };

  const filteredMethods = settings.methods
    .slice()
    .sort((a, b) => a.sort_order - b.sort_order)
    .filter(m => {
      if (filterTab === 'enabled') return m.is_enabled;
      if (filterTab === 'disabled') return !m.is_enabled;
      if (filterTab === 'bank') return m.category === 'bank' || m.require_bank_fields;
      return true;
    });

  const enabledCount = settings.methods.filter(m => m.is_enabled).length;

  return (
    <div className="space-y-5 pb-16 text-xs">
      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed top-16 right-4 sm:right-6 z-50 px-4 py-2.5 rounded-[10px] shadow-sm flex items-center gap-2 text-xs font-semibold border ${
            toast.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/90 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-950/90 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-300'
          }`}
        >
          {toast.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" strokeWidth={1.5} />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" strokeWidth={1.5} />
          )}
          <span>{toast.text}</span>
        </div>
      )}

      {/* PAGE HEADER */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 p-5 rounded-xl">
        <div className="flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-[10px] bg-orange-50 dark:bg-orange-950/40 border border-orange-200 dark:border-orange-900/60 text-[#c2410c] dark:text-orange-400 flex items-center justify-center shrink-0">
            <Landmark className="w-5 h-5" strokeWidth={1.5} />
          </div>
          <div>
            <h1 className="text-base sm:text-lg font-bold text-zinc-900 dark:text-zinc-100">অ্যাড অ্যাকাউন্ট অপশন</h1>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 tabular-nums">
              অ্যাড অ্যাকাউন্ট এবং উইথড্রয়াল সিস্টেমের সকল পেমেন্ট মাধ্যম ও ফর্ম নিয়ম গ্লোবালভাবে কন্ট্রোল করুন ({toBengaliNumber(enabledCount)}/{toBengaliNumber(settings.methods.length)} সক্রিয়)
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <GlassButton
            type="button"
            onClick={() => loadSettings(true)}
            disabled={loading || saving}
            className="h-9 px-3.5 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs font-semibold transition-colors inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
           material="tinted" tint={0.5}>
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-[#c2410c]' : ''}`} strokeWidth={1.5} />
            <span>রিফ্রেশ</span>
          </GlassButton>

          <GlassButton
            type="button"
            onClick={() => setShowRestoreConfirm(true)}
            disabled={saving}
            className="h-9 px-3.5 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs font-semibold transition-colors inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
           material="tinted" tint={0.5}>
            <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span>ডিফল্ট যুক্ত করুন</span>
          </GlassButton>

          <GlassButton
            type="button"
            onClick={openAddModal}
            className="h-9 px-4 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] text-xs font-semibold transition-colors inline-flex items-center gap-1.5 cursor-pointer"
           material="tinted" tint={0.5}>
            <Plus className="w-4 h-4" strokeWidth={1.5} />
            <span>নতুন মাধ্যম যোগ করুন</span>
          </GlassButton>
        </div>
      </div>

      {/* GLOBAL POLICY SETTINGS FORM */}
      <form
        onSubmit={handleSaveGlobalPolicies}
        className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-4"
      >
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-zinc-200 dark:border-zinc-800">
          <div className="flex items-center gap-2">
            <Sliders className="w-4 h-4 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />
            <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">গ্লোবাল অ্যাড অ্যাকাউন্ট নীতিমালা</h2>
          </div>
          <GlassButton
            type="submit"
            disabled={saving}
            className="h-9 px-4 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors"
           material="tinted" tint={0.5}>
            <Save className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span>{saving ? 'সেভ হচ্ছে...' : 'নীতিমালা সেভ করুন'}</span>
          </GlassButton>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div>
            <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">পেজ শিরোনাম</label>
            <input
              type="text"
              value={settings.page_title}
              onChange={e => setSettings(s => ({ ...s, page_title: e.target.value }))}
              className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-zinc-900 dark:text-zinc-100 font-semibold focus:outline-none focus:border-[#c2410c]"
            />
          </div>
          <div>
            <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">পেজ সাব-টাইটেল</label>
            <input
              type="text"
              value={settings.page_subtitle}
              onChange={e => setSettings(s => ({ ...s, page_subtitle: e.target.value }))}
              className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">গ্লোবাল নির্দেশনা নোট</label>
            <textarea
              rows={2}
              value={settings.global_notice}
              onChange={e => setSettings(s => ({ ...s, global_notice: e.target.value }))}
              className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] p-2.5 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1 text-xs">
          <label className="flex items-center justify-between gap-2 p-3 rounded-[10px] border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 cursor-pointer">
            <span className="font-semibold text-zinc-700 dark:text-zinc-300">অ্যাকাউন্ট এডিট অনুমতি</span>
            <input
              type="checkbox"
              checked={settings.allow_edit_account}
              onChange={e => setSettings(s => ({ ...s, allow_edit_account: e.target.checked }))}
              className="w-4 h-4 rounded accent-[#c2410c]"
            />
          </label>

          <label className="flex items-center justify-between gap-2 p-3 rounded-[10px] border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 cursor-pointer">
            <span className="font-semibold text-zinc-700 dark:text-zinc-300">অ্যাকাউন্ট ডিলিট অনুমতি</span>
            <input
              type="checkbox"
              checked={settings.allow_delete_account}
              onChange={e => setSettings(s => ({ ...s, allow_delete_account: e.target.checked }))}
              className="w-4 h-4 rounded accent-[#c2410c]"
            />
          </label>

          <label className="flex items-center justify-between gap-2 p-3 rounded-[10px] border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 cursor-pointer">
            <span className="font-semibold text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />
              বায়োমেট্রিক যাচাই চালু
            </span>
            <input
              type="checkbox"
              checked={settings.require_biometric_on_add}
              onChange={e => setSettings(s => ({ ...s, require_biometric_on_add: e.target.checked }))}
              className="w-4 h-4 rounded accent-[#c2410c]"
            />
          </label>
        </div>
      </form>

      {/* FILTER TABS */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 bg-zinc-100 dark:bg-zinc-900 p-1 rounded-[10px] border border-zinc-200 dark:border-zinc-800 text-xs font-semibold">
          {[
            { id: 'all', label: `সকল মাধ্যম (${toBengaliNumber(settings.methods.length)})` },
            { id: 'enabled', label: `সক্রিয় (${toBengaliNumber(enabledCount)})` },
            { id: 'disabled', label: `বন্ধ (${toBengaliNumber(settings.methods.length - enabledCount)})` },
            { id: 'bank', label: 'ব্যাংক' }
          ].map(t => (
            <GlassButton
              key={t.id}
              type="button"
              onClick={() => setFilterTab(t.id as any)}
              className={`h-8 px-3 rounded-[8px] transition-colors cursor-pointer tabular-nums ${
                filterTab === t.id
                  ? 'bg-white dark:bg-[#111113] text-[#c2410c] dark:text-orange-400 border border-zinc-200 dark:border-zinc-800'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200 border border-transparent'
              }`}
             size="sm" material="tinted" tint={0.5}>
              {t.label}
            </GlassButton>
          ))}
        </div>
      </div>

      {/* METHODS GRID */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3, 4, 5, 6].map(i => (
            <div key={i} className="h-44 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800" />
          ))}
        </div>
      ) : filteredMethods.length === 0 ? (
        <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-10 text-center space-y-2">
          <Landmark className="w-8 h-8 text-zinc-400 mx-auto" strokeWidth={1.5} />
          <p className="text-sm font-semibold text-zinc-700 dark:text-zinc-300">এই ফিল্টারে কোনো মাধ্যম পাওয়া যায়নি</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredMethods.map((m, idx) => (
            <div
              key={m.id}
              className={`bg-white dark:bg-[#111113] border rounded-xl p-4 flex flex-col justify-between space-y-3 transition-colors ${
                m.is_enabled ? 'border-zinc-200 dark:border-zinc-800' : 'border-zinc-200/80 dark:border-zinc-800/70 opacity-75 bg-zinc-50/50 dark:bg-zinc-900/30'
              }`}
            >
              <div className="space-y-3">
                {/* Top Row */}
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <MethodEmblem
                      method={m.key}
                      iconKey={m.icon_key}
                      logoUrl={m.logo_url}
                      brandColor={m.brand_color}
                      size="md"
                    />
                    <div className="min-w-0">
                      <div className="font-bold text-sm text-zinc-900 dark:text-zinc-100 truncate">
                        {m.name_bn} <span className="font-medium text-xs text-zinc-500">({m.name_en})</span>
                      </div>
                      <div className="text-[11px] text-zinc-500 truncate mt-0.5">
                        Key: <span className="font-mono font-semibold text-zinc-700 dark:text-zinc-300">{m.key}</span> · {m.category.toUpperCase()}
                      </div>
                    </div>
                  </div>

                  <GlassButton
                    type="button"
                    onClick={() => handleToggleMethodField(m.id, 'is_enabled')}
                    className={`px-2 py-1 rounded-md text-[11px] font-semibold border cursor-pointer shrink-0 inline-flex items-center gap-1 ${
                      m.is_enabled
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-900/60'
                        : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 border-zinc-200 dark:border-zinc-800'
                    }`}
                   material="tinted" tint={0.5}>
                    {m.is_enabled ? <Eye className="w-3 h-3" strokeWidth={1.5} /> : <EyeOff className="w-3 h-3" strokeWidth={1.5} />}
                    <span>{m.is_enabled ? 'সক্রিয়' : 'বন্ধ'}</span>
                  </GlassButton>
                </div>

                {/* Visibility Controls */}
                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <GlassButton
                    type="button"
                    onClick={() => handleToggleMethodField(m.id, 'allow_add_account')}
                    className={`px-2.5 py-1.5 rounded-[8px] border font-semibold text-left cursor-pointer transition-colors ${
                      m.allow_add_account
                        ? 'bg-blue-50/70 dark:bg-blue-950/40 border-blue-200 dark:border-blue-900/60 text-[#104b98] dark:text-blue-400'
                        : 'bg-zinc-50 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-500'
                    }`}
                   material="tinted" tint={0.5}>
                    অ্যাড অ্যাকাউন্ট: {m.allow_add_account ? 'চালু' : 'বন্ধ'}
                  </GlassButton>

                  <GlassButton
                    type="button"
                    onClick={() => handleToggleMethodField(m.id, 'show_in_withdraw')}
                    className={`px-2.5 py-1.5 rounded-[8px] border font-semibold text-left cursor-pointer transition-colors ${
                      m.show_in_withdraw
                        ? 'bg-emerald-50/70 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900/60 text-emerald-700 dark:text-emerald-400'
                        : 'bg-zinc-50 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-500'
                    }`}
                   material="tinted" tint={0.5}>
                    উইথড্র পেজ: {m.show_in_withdraw ? 'চালু' : 'বন্ধ'}
                  </GlassButton>
                </div>

                {/* Rule Summary */}
                <div className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] p-2.5 text-[11px] text-zinc-600 dark:text-zinc-400 space-y-1">
                  <div className="flex items-center justify-between">
                    <span>নম্বর দৈর্ঘ্য:</span>
                    <span className="font-mono font-semibold text-zinc-800 dark:text-zinc-200 tabular-nums">
                      {m.min_digits === m.max_digits ? `${m.min_digits} ডিজিট` : `${m.min_digits}-${m.max_digits} অক্ষর`}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span>সর্বোচ্চ অ্যাকাউন্ট:</span>
                    <span className="font-semibold text-zinc-800 dark:text-zinc-200 tabular-nums">
                      {m.max_accounts_per_user > 0 ? `${toBengaliNumber(m.max_accounts_per_user)}টি` : 'আনলিমিটেড'}
                    </span>
                  </div>
                  {(m.min_withdraw_amount || m.max_withdraw_amount) && (
                    <div className="flex items-center justify-between">
                      <span>উত্তোলন সীমা:</span>
                      <span className="font-mono font-semibold text-zinc-800 dark:text-zinc-200 tabular-nums">
                        ৳{m.min_withdraw_amount ?? 'গ্লোবাল'} - ৳{m.max_withdraw_amount ?? '∞'}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Footer Actions */}
              <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-zinc-200 dark:border-zinc-800">
                <div className="flex items-center gap-1">
                  <GlassButton
                    type="button"
                    onClick={() => handleMoveOrder(m.id, 'up')}
                    disabled={idx === 0 || filterTab !== 'all'}
                    className="p-1.5 rounded-[8px] border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-600 dark:text-zinc-300 disabled:opacity-35 cursor-pointer"
                    title="উপরে নিন"
                   material="tinted" tint={0.5}>
                    <ArrowUp className="w-3.5 h-3.5" strokeWidth={1.5} />
                  </GlassButton>
                  <GlassButton
                    type="button"
                    onClick={() => handleMoveOrder(m.id, 'down')}
                    disabled={idx === filteredMethods.length - 1 || filterTab !== 'all'}
                    className="p-1.5 rounded-[8px] border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-600 dark:text-zinc-300 disabled:opacity-35 cursor-pointer"
                    title="নিচে নিন"
                   material="tinted" tint={0.5}>
                    <ArrowDown className="w-3.5 h-3.5" strokeWidth={1.5} />
                  </GlassButton>
                </div>

                <div className="flex items-center gap-1.5">
                  <GlassButton
                    type="button"
                    onClick={() => openEditModal(m)}
                    className="h-8 px-3 rounded-[8px] border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-800 dark:text-zinc-200 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                   size="sm" material="tinted" tint={0.5}>
                    <Pencil className="w-3 h-3" strokeWidth={1.5} />
                    <span>কনফিগার</span>
                  </GlassButton>
                  <GlassButton
                    type="button"
                    onClick={() => setDeleteTarget(m)}
                    className="p-1.5 rounded-[8px] border border-rose-200 dark:border-rose-900/60 bg-white dark:bg-zinc-900 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-rose-600 dark:text-rose-400 cursor-pointer"
                    title="মুছে ফেলুন"
                   material="tinted" tint={0.5}>
                    <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                  </GlassButton>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ADD / EDIT METHOD MODAL */}
      {modalOpen && (
        <div className="fixed inset-0 bg-zinc-950/50 z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl max-w-2xl w-full shadow-sm my-8 max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <MethodEmblem
                  method={methodDraft.key || 'custom'}
                  iconKey={methodDraft.icon_key}
                  logoUrl={methodDraft.logo_url}
                  brandColor={methodDraft.brand_color}
                  size="sm"
                />
                <h3 className="font-bold text-sm sm:text-base text-zinc-900 dark:text-zinc-100">
                  {editingMethodId ? `${methodDraft.name_bn} অপশন কনফিগারেশন` : 'নতুন পেমেন্ট মাধ্যম যোগ করুন'}
                </h3>
              </div>
              <GlassButton
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 rounded-[8px] hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
               tint={0.5}>
                <X className="w-4 h-4" strokeWidth={1.5} />
              </GlassButton>
            </div>

            <div className="p-5 sm:p-6 overflow-y-auto space-y-4">
              {/* Quick Presets when adding */}
              {!editingMethodId && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">কুইক প্রিসেট (১ ক্লিকে সেট করুন):</div>
                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_METHOD_PRESETS.map(p => (
                      <GlassButton
                        key={p.key}
                        type="button"
                        onClick={() => applyPresetToDraft(p)}
                        className="px-2.5 py-1 rounded-[8px] border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 hover:bg-orange-50 dark:hover:bg-orange-950/40 hover:border-orange-300 dark:hover:border-orange-900/60 text-zinc-700 dark:text-zinc-200 text-[11px] font-semibold cursor-pointer transition-colors"
                       material="tinted" tint={0.5}>
                        + {p.name_bn} ({p.name_en})
                      </GlassButton>
                    ))}
                  </div>
                </div>
              )}

              <form onSubmit={handleSaveMethodModal} className="space-y-4 text-xs">
                {/* Section 1: Basic Info */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">বাংলা নাম *</label>
                    <input
                      type="text"
                      required
                      placeholder="যেমন: বিকাশ"
                      value={methodDraft.name_bn}
                      onChange={e => setMethodDraft(d => ({ ...d, name_bn: e.target.value }))}
                      className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-zinc-900 dark:text-zinc-100 font-semibold focus:outline-none focus:border-[#c2410c]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">ইংরেজি নাম *</label>
                    <input
                      type="text"
                      required
                      placeholder="যেমন: bKash"
                      value={methodDraft.name_en}
                      onChange={e => setMethodDraft(d => ({ ...d, name_en: e.target.value }))}
                      className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-zinc-900 dark:text-zinc-100 font-semibold focus:outline-none focus:border-[#c2410c]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">সিস্টেম Key (অ্যাকাউন্ট টাইপ) *</label>
                    <input
                      type="text"
                      required
                      placeholder="যেমন: bKash / Nagad / Bank"
                      value={methodDraft.key}
                      onChange={e => setMethodDraft(d => ({ ...d, key: e.target.value }))}
                      className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 font-mono text-zinc-900 dark:text-zinc-100 font-semibold focus:outline-none focus:border-[#c2410c]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">ক্যাটাগরি</label>
                    <select
                      value={methodDraft.category}
                      onChange={e =>
                        setMethodDraft(d => ({
                          ...d,
                          category: e.target.value as AddAccountMethodCategory,
                          require_bank_fields: e.target.value === 'bank' ? true : d.require_bank_fields
                        }))
                      }
                      className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-zinc-900 dark:text-zinc-100 font-semibold focus:outline-none focus:border-[#c2410c]"
                    >
                      <option value="mfs">মোবাইল ব্যাংকিং (MFS)</option>
                      <option value="bank">ব্যাংক ট্রান্সফার</option>
                      <option value="international">আন্তর্জাতিক / ওয়ালেট</option>
                      <option value="other">অন্যান্য মাধ্যম</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">ট্যাগলাইন</label>
                    <input
                      type="text"
                      value={methodDraft.tagline}
                      onChange={e => setMethodDraft(d => ({ ...d, tagline: e.target.value }))}
                      className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">উইথড্র সাব-টাইটেল</label>
                    <input
                      type="text"
                      value={methodDraft.subtitle}
                      onChange={e => setMethodDraft(d => ({ ...d, subtitle: e.target.value }))}
                      className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">আইকন প্রিসেট</label>
                    <select
                      value={methodDraft.icon_key}
                      onChange={e => setMethodDraft(d => ({ ...d, icon_key: e.target.value }))}
                      className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-zinc-900 dark:text-zinc-100 font-semibold focus:outline-none focus:border-[#c2410c]"
                    >
                      {ICON_OPTIONS.map(opt => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">ব্র্যান্ড কালার ও কাস্টম লোগো URL</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={methodDraft.brand_color || '#0052cc'}
                        onChange={e => setMethodDraft(d => ({ ...d, brand_color: e.target.value }))}
                        className="w-10 h-9 rounded-[8px] border border-zinc-200 dark:border-zinc-800 cursor-pointer shrink-0 bg-transparent"
                      />
                      <input
                        type="url"
                        placeholder="https://... (ঐচ্ছিক)"
                        value={methodDraft.logo_url || ''}
                        onChange={e => setMethodDraft(d => ({ ...d, logo_url: e.target.value }))}
                        className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 font-mono text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                      />
                    </div>
                  </div>
                </div>

                {/* Section 2: Availability & Limits */}
                <div className="border-t border-zinc-200 dark:border-zinc-800 pt-3.5 grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="flex items-center gap-2 p-2.5 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={methodDraft.is_enabled}
                      onChange={e => setMethodDraft(d => ({ ...d, is_enabled: e.target.checked }))}
                      className="rounded accent-[#c2410c]"
                    />
                    <span className="font-semibold text-zinc-700 dark:text-zinc-300">গ্লোবালি সক্রিয়</span>
                  </label>

                  <label className="flex items-center gap-2 p-2.5 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={methodDraft.allow_add_account}
                      onChange={e => setMethodDraft(d => ({ ...d, allow_add_account: e.target.checked }))}
                      className="rounded accent-[#c2410c]"
                    />
                    <span className="font-semibold text-zinc-700 dark:text-zinc-300">অ্যাড অ্যাকাউন্টে চালু</span>
                  </label>

                  <label className="flex items-center gap-2 p-2.5 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={methodDraft.show_in_withdraw}
                      onChange={e => setMethodDraft(d => ({ ...d, show_in_withdraw: e.target.checked }))}
                      className="rounded accent-[#c2410c]"
                    />
                    <span className="font-semibold text-zinc-700 dark:text-zinc-300">উইথড্র পেজে চালু</span>
                  </label>

                  <div>
                    <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">সর্বোচ্চ অ্যাকাউন্ট (0 = আনলিমিটেড)</label>
                    <input
                      type="number"
                      min={0}
                      value={methodDraft.max_accounts_per_user}
                      onChange={e =>
                        setMethodDraft(d => ({ ...d, max_accounts_per_user: Number(e.target.value) }))
                      }
                      className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 font-mono tabular-nums text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">সর্বনিম্ন উইথড্র (৳, ফাঁকা = গ্লোবাল নীতি)</label>
                    <input
                      type="number"
                      min={0}
                      placeholder="গ্লোবাল নীতি"
                      value={methodDraft.min_withdraw_amount ?? ''}
                      onChange={e =>
                        setMethodDraft(d => ({
                          ...d,
                          min_withdraw_amount: e.target.value ? Number(e.target.value) : undefined
                        }))
                      }
                      className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 font-mono tabular-nums text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">সর্বোচ্চ উইথড্র (৳)</label>
                    <input
                      type="number"
                      min={0}
                      value={methodDraft.max_withdraw_amount ?? ''}
                      onChange={e =>
                        setMethodDraft(d => ({
                          ...d,
                          max_withdraw_amount: e.target.value ? Number(e.target.value) : undefined
                        }))
                      }
                      className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 font-mono tabular-nums text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                    />
                  </div>
                </div>

                {/* Section 3: Form Fields & Validation */}
                <div className="border-t border-zinc-200 dark:border-zinc-800 pt-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">নম্বর ফিল্ড লেবেল</label>
                    <input
                      type="text"
                      value={methodDraft.number_label}
                      onChange={e => setMethodDraft(d => ({ ...d, number_label: e.target.value }))}
                      className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">নম্বর প্লেসহোল্ডার</label>
                    <input
                      type="text"
                      value={methodDraft.number_placeholder}
                      onChange={e => setMethodDraft(d => ({ ...d, number_placeholder: e.target.value }))}
                      className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 font-mono text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">হোল্ডার নামের লেবেল</label>
                    <input
                      type="text"
                      value={methodDraft.holder_label}
                      onChange={e => setMethodDraft(d => ({ ...d, holder_label: e.target.value }))}
                      className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">হোল্ডার প্লেসহোল্ডার</label>
                    <input
                      type="text"
                      value={methodDraft.holder_placeholder}
                      onChange={e => setMethodDraft(d => ({ ...d, holder_placeholder: e.target.value }))}
                      className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">সর্বনিম্ন ডিজিট</label>
                      <input
                        type="number"
                        min={2}
                        value={methodDraft.min_digits}
                        onChange={e => setMethodDraft(d => ({ ...d, min_digits: Number(e.target.value) }))}
                        className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 font-mono tabular-nums text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">সর্বোচ্চ ডিজিট</label>
                      <input
                        type="number"
                        min={2}
                        value={methodDraft.max_digits}
                        onChange={e => setMethodDraft(d => ({ ...d, max_digits: Number(e.target.value) }))}
                        className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 font-mono tabular-nums text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                      />
                    </div>
                  </div>

                  <div className="flex flex-col justify-end gap-2">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={methodDraft.digits_only}
                        onChange={e => setMethodDraft(d => ({ ...d, digits_only: e.target.checked }))}
                        className="rounded accent-[#c2410c]"
                      />
                      <span className="font-semibold text-zinc-700 dark:text-zinc-300">শুধুমাত্র ইংরেজি সংখ্যা (0-9) অনুমোদিত</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={methodDraft.require_bank_fields}
                        onChange={e => setMethodDraft(d => ({ ...d, require_bank_fields: e.target.checked }))}
                        className="rounded accent-[#c2410c]"
                      />
                      <span className="font-semibold text-zinc-700 dark:text-zinc-300">ব্যাংক ফিল্ড (ব্যাংক, শাখা, রাউটিং) দেখান</span>
                    </label>
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                      অ্যাকাউন্ট সাব-টাইপ সমূহ (কমা দিয়ে আলাদা করুন, যেমন: পার্সোনাল, এজেন্ট, মার্চেন্ট)
                    </label>
                    <input
                      type="text"
                      value={subTypesText}
                      onChange={e => setSubTypesText(e.target.value)}
                      placeholder="পার্সোনাল, এজেন্ট, মার্চেন্ট"
                      className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                    />
                  </div>

                  {methodDraft.require_bank_fields && (
                    <div className="sm:col-span-2">
                      <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                        জনপ্রিয় ব্যাংকের তালিকা (কমা দিয়ে লিখুন)
                      </label>
                      <input
                        type="text"
                        value={bankListText}
                        onChange={e => setBankListText(e.target.value)}
                        placeholder="Islami Bank, Dutch-Bangla Bank, City Bank"
                        className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                      />
                    </div>
                  )}

                  <div className="flex items-center gap-2">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={methodDraft.show_agent_checkbox}
                        onChange={e => setMethodDraft(d => ({ ...d, show_agent_checkbox: e.target.checked }))}
                        className="rounded accent-[#c2410c]"
                      />
                      <span className="font-semibold text-zinc-700 dark:text-zinc-300">এজেন্ট চেকবক্স দেখান</span>
                    </label>
                  </div>
                  {methodDraft.show_agent_checkbox && (
                    <div>
                      <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">এজেন্ট চেকবক্স লেবেল</label>
                      <input
                        type="text"
                        value={methodDraft.agent_checkbox_label}
                        onChange={e => setMethodDraft(d => ({ ...d, agent_checkbox_label: e.target.value }))}
                        className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                      />
                    </div>
                  )}

                  <div>
                    <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">অতিরিক্ত কাস্টম ফিল্ড লেবেল (ঐচ্ছিক)</label>
                    <input
                      type="text"
                      placeholder="যেমন: রেফারেন্স / Swift Code"
                      value={methodDraft.extra_field_label || ''}
                      onChange={e => setMethodDraft(d => ({ ...d, extra_field_label: e.target.value }))}
                      className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">কাস্টম ফিল্ড প্লেসহোল্ডার</label>
                    <input
                      type="text"
                      value={methodDraft.extra_field_placeholder || ''}
                      onChange={e =>
                        setMethodDraft(d => ({ ...d, extra_field_placeholder: e.target.value }))
                      }
                      className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                    />
                  </div>
                </div>

                {/* Section 4: Instructions */}
                <div className="border-t border-zinc-200 dark:border-zinc-800 pt-3.5 grid grid-cols-1 gap-3">
                  <div>
                    <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">উপরের নির্দেশনা টেক্সট</label>
                    <input
                      type="text"
                      value={methodDraft.instruction_title}
                      onChange={e => setMethodDraft(d => ({ ...d, instruction_title: e.target.value }))}
                      className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">নিচের ভেরিফিকেশন নোট</label>
                    <input
                      type="text"
                      value={methodDraft.instruction_note}
                      onChange={e => setMethodDraft(d => ({ ...d, instruction_note: e.target.value }))}
                      className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                    />
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-3 border-t border-zinc-200 dark:border-zinc-800">
                  <GlassButton
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="h-9 px-4 bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 rounded-[10px] font-semibold cursor-pointer transition-colors"
                   material="tinted" tint={0.5}>
                    বাতিল
                  </GlassButton>
                  <GlassButton
                    type="submit"
                    disabled={saving}
                    className="h-9 px-5 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] font-semibold cursor-pointer disabled:opacity-50 transition-colors"
                   material="tinted" tint={0.5}>
                    {saving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}
                  </GlassButton>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 bg-zinc-950/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl max-w-sm w-full shadow-sm overflow-hidden">
            <div className="px-5 py-4 bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800">
              <h3 className="font-bold text-sm text-zinc-900 dark:text-zinc-100">মাধ্যম মুছে ফেলবেন?</h3>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed">
                আপনি কি নিশ্চিত যে <strong>{deleteTarget.name_bn}</strong> ({deleteTarget.key}) অপশনটি তালিকা থেকে মুছে ফেলতে চান?
              </p>
              <div className="flex gap-2">
                <GlassButton
                  type="button"
                  onClick={() => setDeleteTarget(null)}
                  className="flex-1 h-9 bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 rounded-[10px] text-xs font-semibold cursor-pointer transition-colors"
                 material="tinted" tint={0.5}>
                  বাতিল
                </GlassButton>
                <GlassButton
                  type="button"
                  onClick={handleConfirmDelete}
                  className="flex-1 h-9 bg-rose-600 hover:bg-rose-700 text-white rounded-[10px] text-xs font-semibold cursor-pointer transition-colors"
                 material="tinted" tint={0.5}>
                  হ্যাঁ, মুছে ফেলুন
                </GlassButton>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Restore Defaults Modal */}
      {showRestoreConfirm && (
        <div className="fixed inset-0 bg-zinc-950/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl max-w-sm w-full shadow-sm overflow-hidden">
            <div className="px-5 py-4 bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800">
              <h3 className="font-bold text-sm text-zinc-900 dark:text-zinc-100">ডিফল্ট মাধ্যম পুনরুদ্ধার</h3>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed">
                এটি মুছে ফেলা ডিফল্ট মাধ্যমগুলো (বিকাশ, নগদ, রকেট, এমক্যাশ, সেলফিন, উপায়, ব্যাংক) পুনরায় যুক্ত করবে। আপনার কাস্টম মাধ্যমগুলো অপরিবর্তিত থাকবে।
              </p>
              <div className="flex gap-2">
                <GlassButton
                  type="button"
                  onClick={() => setShowRestoreConfirm(false)}
                  className="flex-1 h-9 bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 rounded-[10px] text-xs font-semibold cursor-pointer transition-colors"
                 material="tinted" tint={0.5}>
                  বাতিল
                </GlassButton>
                <GlassButton
                  type="button"
                  onClick={handleRestoreMissingDefaults}
                  className="flex-1 h-9 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] text-xs font-semibold cursor-pointer transition-colors"
                 material="tinted" tint={0.5}>
                  যুক্ত করুন
                </GlassButton>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
