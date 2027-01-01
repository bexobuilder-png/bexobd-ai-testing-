import React, { useState, useEffect } from 'react';
import { 
  CreditCard, Plus, Edit3, Trash2, CheckCircle2, XCircle, AlertCircle, Save, X,
  PhoneCall, Loader2, Image as ImageIcon, QrCode, Layers, Banknote, Receipt,
  Wallet, Settings2, ExternalLink, Eye, Sparkles, Upload, Link as LinkIcon, RefreshCw
} from 'lucide-react';
import { 
  PaymentMethod, 
  getPaymentMethods, 
  savePaymentMethod, 
  deletePaymentMethod,
  getGlobalPaymentSettings,
  saveGlobalPaymentSettings,
  GlobalPaymentSettings,
  DEFAULT_GLOBAL_PAYMENT_SETTINGS,
  RuleSection
} from '../../lib/videoPaymentService';
import { toBengaliNumber } from '../../data/categoryCatalog';
import { GlassButton } from '@/components/liquid-glass';

const METHOD_PRESETS: { name: string; type: 'Personal' | 'Merchant' | 'Agent' | 'Bank'; color: string; defaultImage: string }[] = [
  { name: 'bKash', type: 'Personal', color: 'bg-rose-50 text-rose-700 border-rose-200', defaultImage: '' },
  { name: 'Nagad', type: 'Personal', color: 'bg-orange-50 text-orange-700 border-orange-200', defaultImage: '' },
  { name: 'Rocket', type: 'Personal', color: 'bg-purple-50 text-purple-700 border-purple-200', defaultImage: '' },
  { name: 'Upay', type: 'Personal', color: 'bg-blue-50 text-blue-700 border-blue-200', defaultImage: '' },
  { name: 'Cellfin', type: 'Personal', color: 'bg-emerald-50 text-emerald-700 border-emerald-200', defaultImage: '' },
  { name: 'Islami Bank', type: 'Bank', color: 'bg-teal-50 text-teal-700 border-teal-200', defaultImage: '' },
  { name: 'DBBL / NexusPay', type: 'Bank', color: 'bg-cyan-50 text-cyan-700 border-cyan-200', defaultImage: '' },
];

export default function AdminPaymentMethodsPage() {
  const [activeTab, setActiveTab] = useState<'methods' | 'withdraw' | 'bill_payment' | 'add_balance'>('methods');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  
  const [methods, setMethods] = useState<PaymentMethod[]>([]);
  const [globalSettings, setGlobalSettings] = useState<GlobalPaymentSettings>(DEFAULT_GLOBAL_PAYMENT_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingMethod, setEditingMethod] = useState<PaymentMethod | null>(null);

  // Form states
  const [name, setName] = useState('bKash');
  const [number, setNumber] = useState('');
  const [type, setType] = useState<'Personal' | 'Merchant' | 'Agent' | 'Bank'>('Personal');
  const [instruction, setInstruction] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [qrCodeUrl, setQrCodeUrl] = useState('');
  const [category, setCategory] = useState<'all' | 'withdraw' | 'bill_payment' | 'recharge' | 'add_balance' | 'video'>('all');
  const [minAmount, setMinAmount] = useState<string>('50');
  const [maxAmount, setMaxAmount] = useState<string>('25000');
  const [chargeNote, setChargeNote] = useState<string>('');
  const [badgeText, setBadgeText] = useState<string>('');
  const [isActive, setIsActive] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [previewQr, setPreviewQr] = useState<string | null>(null);

  const [savingSettings, setSavingSettings] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<PaymentMethod | null>(null);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    loadData();
    const handleUpdate = () => loadData();
    window.addEventListener('bexo_payment_settings_updated', handleUpdate);
    window.addEventListener('bexo_video_payment_updated', handleUpdate);
    return () => {
      window.removeEventListener('bexo_payment_settings_updated', handleUpdate);
      window.removeEventListener('bexo_video_payment_updated', handleUpdate);
    };
  }, []);

  const loadData = async () => {
    try {
      setLoading(true);
      const [methodsData, settingsData] = await Promise.all([
        getPaymentMethods(),
        getGlobalPaymentSettings()
      ]);
      setMethods(methodsData);
      setGlobalSettings(settingsData);
    } catch (e: any) {
      console.error(e);
      showMsg('error', 'ডাটা লোড করতে সমস্যা হয়েছে।');
    } finally {
      setLoading(false);
    }
  };

  const showMsg = (type: 'success' | 'error', text: string) => {
    setMessage({ type, text });
    setTimeout(() => setMessage(null), 4000);
  };

  const handleOpenAdd = () => {
    setEditingMethod(null);
    setName('bKash');
    setNumber('');
    setType('Personal');
    setInstruction('সেন্ড মানি (Send Money) করে ট্রানজেকশন আইডি (TrxID) দিন।');
    setImageUrl('');
    setQrCodeUrl('');
    setCategory('all');
    const liveMin = globalSettings.withdraw.min_amount ?? 50;
    const liveFee = globalSettings.withdraw.fee_amount ?? 5;
    setMinAmount(String(liveMin));
    setMaxAmount(String(globalSettings.withdraw.max_amount ?? 25000));
    setChargeNote(`প্রতি উত্তোলনে চার্জ ${toBengaliNumber(liveFee)} টাকা`);
    setBadgeText('ইনস্ট্যান্ট');
    setIsActive(true);
    setIsModalOpen(true);
  };

  const handleOpenEdit = (m: PaymentMethod) => {
    setEditingMethod(m);
    setName(m.name);
    setNumber(m.number);
    setType(m.type);
    setInstruction(m.instruction || '');
    setImageUrl(m.image_url || '');
    setQrCodeUrl(m.qr_code_url || '');
    setCategory(m.category || 'all');
    setMinAmount(m.min_amount !== undefined ? String(m.min_amount) : '');
    setMaxAmount(m.max_amount !== undefined ? String(m.max_amount) : '');
    setChargeNote(m.charge_note || '');
    setBadgeText(m.badge_text || '');
    setIsActive(m.is_active);
    setIsModalOpen(true);
  };

  const handleSaveMethod = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return showMsg('error', 'মেথডের নাম দিন');
    if (!number.trim()) return showMsg('error', 'মোবাইল/একাউন্ট নাম্বার দিন');

    try {
      setIsSaving(true);
      const methodToSave: PaymentMethod = {
        id: editingMethod ? editingMethod.id : 'pm-' + Date.now(),
        name: name.trim(),
        number: number.trim(),
        type,
        instruction: instruction.trim(),
        is_active: isActive,
        image_url: imageUrl.trim() || undefined,
        qr_code_url: qrCodeUrl.trim() || undefined,
        category,
        min_amount: minAmount ? Number(minAmount) : undefined,
        max_amount: maxAmount ? Number(maxAmount) : undefined,
        charge_note: chargeNote.trim() || undefined,
        badge_text: badgeText.trim() || undefined,
        created_at: editingMethod ? editingMethod.created_at : new Date().toISOString()
      };

      const updated = await savePaymentMethod(methodToSave);
      setMethods(updated);
      setIsModalOpen(false);
      showMsg('success', `${name} মেথডটি সংরক্ষিত হয়েছে!`);
    } catch (err: any) {
      console.error(err);
      showMsg('error', err.message || 'সংরক্ষণ ব্যর্থ হয়েছে');
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleActive = async (m: PaymentMethod) => {
    try {
      const updated = await savePaymentMethod({ ...m, is_active: !m.is_active });
      setMethods(updated);
      showMsg('success', `${m.name} মেথডটি ${!m.is_active ? 'সক্রিয়' : 'বন্ধ'} করা হয়েছে`);
    } catch (e: any) {
      showMsg('error', 'আপডেট করতে সমস্যা হয়েছে');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      const updated = await deletePaymentMethod(deleteTarget.id);
      setMethods(updated);
      showMsg('success', `${deleteTarget.name} মুছে ফেলা হয়েছে`);
      setDeleteTarget(null);
    } catch (e: any) {
      showMsg('error', 'মুছে ফেলতে সমস্যা হয়েছে');
    }
  };

  const handleSaveGlobalSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSavingSettings(true);
      const saved = await saveGlobalPaymentSettings(globalSettings);
      setGlobalSettings(saved);
      showMsg('success', 'গ্লোবাল পেমেন্ট সেটিংস সফলভাবে সংরক্ষিত হয়েছে!');
    } catch (err: any) {
      showMsg('error', err.message || 'সেটিংস সেভ করতে সমস্যা হয়েছে');
    } finally {
      setSavingSettings(false);
    }
  };

  const filteredMethods = methods.filter(m => {
    if (categoryFilter === 'all') return true;
    return m.category === 'all' || m.category === categoryFilter;
  });

  return (
    <div className="space-y-5 pb-16">
      {/* Toast Alert */}
      {message && (
        <div className={`fixed top-16 right-6 z-50 px-4 py-2.5 rounded-[10px] shadow-sm flex items-center gap-2 text-xs font-semibold border ${
          message.type === 'success'
            ? 'bg-emerald-50 dark:bg-emerald-950/90 border-emerald-200 dark:border-emerald-900/50 text-emerald-800 dark:text-emerald-300'
            : 'bg-rose-50 dark:bg-rose-950/90 border-rose-200 dark:border-rose-900/50 text-rose-800 dark:text-rose-300'
        }`}>
          {message.type === 'success' ? <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" strokeWidth={1.5} /> : <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400" strokeWidth={1.5} />}
          <span>{message.text}</span>
        </div>
      )}

      {/* PAGE HEADER */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 p-5 rounded-xl">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-[10px] bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-900/50 text-[#c2410c] dark:text-orange-400 flex items-center justify-center shrink-0">
            <CreditCard className="w-5 h-5" strokeWidth={1.5} />
          </div>
          <div>
            <h1 className="text-lg font-bold tracking-tight text-zinc-900 dark:text-zinc-50">পেমেন্ট মেথড ও গ্লোবাল সেটিংস</h1>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              বিকাশ/নগদ অ্যাকাউন্ট, উত্তোলন নিয়ম, বিল পেমেন্ট এবং অ্যাড ব্যালেন্স কন্ট্রোল
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <GlassButton
            onClick={loadData}
            disabled={loading}
            className="h-9 px-3.5 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs font-semibold transition-colors flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
           material="tinted" tint={0.5}>
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-[#c2410c]' : ''}`} strokeWidth={1.5} />
            <span>রিফ্রেশ</span>
          </GlassButton>

          {activeTab === 'methods' && (
            <GlassButton
              onClick={handleOpenAdd}
              className="h-9 px-3.5 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer"
             material="tinted" tint={0.5}>
              <Plus className="w-4 h-4" strokeWidth={1.5} />
              <span>নতুন মেথড</span>
            </GlassButton>
          )}
        </div>
      </div>

      {/* SECTION TABS */}
      <div className="flex flex-wrap gap-1.5 bg-zinc-100 dark:bg-zinc-900 p-1 rounded-xl border border-zinc-200 dark:border-zinc-800 text-xs font-semibold">
        {[
          { id: 'methods', label: 'পেমেন্ট মেথড সমূহ', icon: CreditCard },
          { id: 'withdraw', label: 'উত্তোলন সেটিংস', icon: Banknote },
          { id: 'bill_payment', label: 'বিল ও রিচার্জ', icon: Receipt },
          { id: 'add_balance', label: 'অ্যাড ব্যালেন্স', icon: Wallet },
        ].map(tab => {
          const TabIcon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <GlassButton
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id as any)}
              className={`h-8 px-3 rounded-[8px] transition-colors cursor-pointer flex items-center gap-1.5 ${
                isActive
                  ? 'bg-white dark:bg-[#111113] text-[#c2410c] dark:text-orange-400 border border-zinc-200 dark:border-zinc-800'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 border border-transparent'
              }`}
             size="sm" material="tinted" tint={0.5}>
              <TabIcon className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span>{tab.label}</span>
            </GlassButton>
          );
        })}
      </div>

      {activeTab === 'methods' && (
        <>
          {/* Category Filter Chips */}
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {[
              { id: 'all', label: 'সকল' },
              { id: 'withdraw', label: 'উত্তোলন' },
              { id: 'add_balance', label: 'অ্যাড ব্যালেন্স' },
              { id: 'bill_payment', label: 'বিল পেমেন্ট' },
              { id: 'recharge', label: 'রিচার্জ' },
              { id: 'video', label: 'কোর্স/ভিডিও' }
            ].map(cat => (
              <GlassButton
                key={cat.id}
                type="button"
                onClick={() => setCategoryFilter(cat.id)}
                className={`h-8 px-3 rounded-[8px] font-semibold border transition-colors cursor-pointer ${
                  categoryFilter === cat.id
                    ? 'bg-[#c2410c] text-white border-[#c2410c]'
                    : 'bg-white dark:bg-[#111113] text-zinc-600 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-900'
                }`}
               size="sm" material="tinted" tint={0.5}>
                {cat.label}
              </GlassButton>
            ))}
          </div>

          {/* METHOD CARDS GRID */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {loading ? (
              Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="h-44 bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl" />
              ))
            ) : filteredMethods.length === 0 ? (
              <div className="col-span-full bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-12 text-center">
                <CreditCard className="w-8 h-8 text-zinc-400 mx-auto mb-2" strokeWidth={1.5} />
                <p className="text-xs text-zinc-500 dark:text-zinc-400 font-semibold">কোনো পেমেন্ট মেথড পাওয়া যায়নি</p>
              </div>
            ) : (
              filteredMethods.map(m => (
                <div key={m.id} className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 flex flex-col justify-between space-y-3">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {m.image_url && (
                          <img src={m.image_url} alt={m.name} className="w-7 h-7 rounded-[8px] object-contain border border-zinc-200 dark:border-zinc-800 bg-white shrink-0" />
                        )}
                        <span className="font-bold text-zinc-900 dark:text-zinc-50 text-sm truncate">{m.name}</span>
                        {m.badge_text && (
                          <span className="px-1.5 py-0.5 rounded-md bg-orange-50 dark:bg-orange-950/30 text-[#c2410c] dark:text-orange-400 border border-orange-200 dark:border-orange-900/50 text-[10px] font-semibold shrink-0">
                            {m.badge_text}
                          </span>
                        )}
                      </div>
                      <GlassButton
                        onClick={() => handleToggleActive(m)}
                        className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border cursor-pointer shrink-0 ${
                          m.is_active
                            ? 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-900/50'
                            : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-500 dark:text-zinc-400 border-zinc-200 dark:border-zinc-800'
                        }`}
                       material="tinted" tint={0.5}>
                        {m.is_active ? 'Active' : 'Inactive'}
                      </GlassButton>
                    </div>

                    <div className="mt-2.5 bg-zinc-50 dark:bg-zinc-900 p-3 rounded-[10px] border border-zinc-200 dark:border-zinc-800 space-y-1">
                      <div className="flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400 font-medium">
                        <span>নাম্বার/একাউন্ট:</span>
                        <span className="uppercase text-[10px] text-zinc-400">{m.category || 'all'}</span>
                      </div>
                      <div className="text-base font-bold font-mono tabular-nums text-[#c2410c] dark:text-orange-400">{m.number}</div>
                      <div className="text-[11px] text-zinc-500 dark:text-zinc-400 flex items-center justify-between">
                        <span>টাইপ: {m.type}</span>
                        {(m.min_amount || m.max_amount) && (
                          <span className="font-mono tabular-nums">৳{m.min_amount ?? 0} - ৳{m.max_amount ?? '∞'}</span>
                        )}
                      </div>
                      {m.charge_note && <div className="text-[10px] text-zinc-500 dark:text-zinc-400">{m.charge_note}</div>}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-1.5 pt-2.5 border-t border-zinc-100 dark:border-zinc-800">
                    {m.qr_code_url ? (
                      <GlassButton
                        type="button"
                        onClick={() => setPreviewQr(m.qr_code_url!)}
                        className="h-7 px-2.5 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 rounded-[8px] text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition-colors"
                       size="sm" material="tinted" tint={0.5}>
                        <QrCode className="w-3.5 h-3.5" strokeWidth={1.5} />
                        <span>QR</span>
                      </GlassButton>
                    ) : <span />}
                    <div className="flex items-center gap-1.5">
                      <GlassButton
                        onClick={() => handleOpenEdit(m)}
                        className="h-7 px-3 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200 rounded-[8px] text-xs font-semibold cursor-pointer transition-colors"
                       size="sm" material="tinted" tint={0.5}>
                        এডিট
                      </GlassButton>
                      <GlassButton
                        onClick={() => setDeleteTarget(m)}
                        className="h-7 px-3 bg-white dark:bg-zinc-900 hover:bg-rose-50 dark:hover:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 text-rose-600 dark:text-rose-400 rounded-[8px] text-xs font-semibold cursor-pointer transition-colors"
                       size="sm" material="tinted" tint={0.5}>
                        ডিলিট
                      </GlassButton>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </>
      )}

      {/* TAB: WITHDRAW SETTINGS */}
      {activeTab === 'withdraw' && (
        <form onSubmit={handleSaveGlobalSettings} className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-4 text-xs">
          <h2 className="font-bold text-sm text-zinc-900 dark:text-zinc-50">উত্তোলন সেকশন কনফিগারেশন</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">শিরোনাম</label>
              <input
                type="text"
                value={globalSettings.withdraw.title}
                onChange={e => setGlobalSettings(s => ({ ...s, withdraw: { ...s.withdraw, title: e.target.value } }))}
                className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
              />
            </div>
            <div>
              <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">সাব-টাইটেল ১</label>
              <input
                type="text"
                value={globalSettings.withdraw.subtitle1}
                onChange={e => setGlobalSettings(s => ({ ...s, withdraw: { ...s.withdraw, subtitle1: e.target.value } }))}
                className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
              />
            </div>
            <div>
              <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">সর্বনিম্ন উত্তোলন (৳)</label>
              <input
                type="number"
                min={0}
                value={globalSettings.withdraw.min_amount}
                onChange={e => setGlobalSettings(s => ({ ...s, withdraw: { ...s.withdraw, min_amount: Math.max(0, Number(e.target.value) || 0) } }))}
                className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 font-mono tabular-nums text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
              />
            </div>
            <div>
              <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">উইথড্র ফি / Send Money চার্জ (৳)</label>
              <input
                type="number"
                min={0}
                value={globalSettings.withdraw.fee_amount ?? 5}
                onChange={e => setGlobalSettings(s => ({ ...s, withdraw: { ...s.withdraw, fee_amount: Math.max(0, Number(e.target.value) || 0) } }))}
                className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 font-mono tabular-nums text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
              />
            </div>
            <div>
              <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">সর্বোচ্চ উত্তোলন (৳)</label>
              <input
                type="number"
                min={0}
                value={globalSettings.withdraw.max_amount}
                onChange={e => setGlobalSettings(s => ({ ...s, withdraw: { ...s.withdraw, max_amount: Math.max(0, Number(e.target.value) || 0) } }))}
                className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 font-mono tabular-nums text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">নোটিশ টেক্সট</label>
              <textarea
                rows={2}
                value={globalSettings.withdraw.notice_text || ''}
                onChange={e => setGlobalSettings(s => ({ ...s, withdraw: { ...s.withdraw, notice_text: e.target.value } }))}
                className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] p-3 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
              />
            </div>
          </div>
          <div className="flex justify-end pt-2 border-t border-zinc-100 dark:border-zinc-800">
            <GlassButton type="submit" disabled={savingSettings} className="h-9 px-4 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors" material="tinted" tint={0.5}>
              <Save className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span>{savingSettings ? 'সেভ হচ্ছে...' : 'উত্তোলন সেটিংস সেভ করুন'}</span>
            </GlassButton>
          </div>
        </form>
      )}

      {/* TAB: BILL PAYMENT SETTINGS */}
      {activeTab === 'bill_payment' && (
        <form onSubmit={handleSaveGlobalSettings} className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-4 text-xs">
          <h2 className="font-bold text-sm text-zinc-900 dark:text-zinc-50">বিল পেমেন্ট ও মোবাইল রিচার্জ সেটিংস</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">শিরোনাম</label>
              <input
                type="text"
                value={globalSettings.bill_payment.title}
                onChange={e => setGlobalSettings(s => ({ ...s, bill_payment: { ...s.bill_payment, title: e.target.value } }))}
                className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
              />
            </div>
            <div>
              <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">সাব-টাইটেল</label>
              <input
                type="text"
                value={globalSettings.bill_payment.subtitle}
                onChange={e => setGlobalSettings(s => ({ ...s, bill_payment: { ...s.bill_payment, subtitle: e.target.value } }))}
                className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">নোটিশ</label>
              <textarea
                rows={2}
                value={globalSettings.bill_payment.notice_text || ''}
                onChange={e => setGlobalSettings(s => ({ ...s, bill_payment: { ...s.bill_payment, notice_text: e.target.value } }))}
                className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] p-3 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
              />
            </div>
          </div>
          <div className="flex justify-end pt-2 border-t border-zinc-100 dark:border-zinc-800">
            <GlassButton type="submit" disabled={savingSettings} className="h-9 px-4 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors" material="tinted" tint={0.5}>
              <Save className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span>{savingSettings ? 'সেভ হচ্ছে...' : 'বিল সেটিংস সেভ করুন'}</span>
            </GlassButton>
          </div>
        </form>
      )}

      {/* TAB: ADD BALANCE SETTINGS */}
      {activeTab === 'add_balance' && (
        <form onSubmit={handleSaveGlobalSettings} className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-4 text-xs">
          <h2 className="font-bold text-sm text-zinc-900 dark:text-zinc-50">অ্যাড ব্যালেন্স সেকশন সেটিংস</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">শিরোনাম</label>
              <input
                type="text"
                value={globalSettings.add_balance.title}
                onChange={e => setGlobalSettings(s => ({ ...s, add_balance: { ...s.add_balance, title: e.target.value } }))}
                className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
              />
            </div>
            <div>
              <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">সর্বনিম্ন ডিপোজিট (৳)</label>
              <input
                type="number"
                value={globalSettings.add_balance.min_deposit}
                onChange={e => setGlobalSettings(s => ({ ...s, add_balance: { ...s.add_balance, min_deposit: Number(e.target.value) } }))}
                className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 font-mono tabular-nums text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">নির্দেশনা নোট</label>
              <textarea
                rows={2}
                value={globalSettings.add_balance.instruction_note || ''}
                onChange={e => setGlobalSettings(s => ({ ...s, add_balance: { ...s.add_balance, instruction_note: e.target.value } }))}
                className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] p-3 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
              />
            </div>
          </div>
          <div className="flex justify-end pt-2 border-t border-zinc-100 dark:border-zinc-800">
            <GlassButton type="submit" disabled={savingSettings} className="h-9 px-4 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors" material="tinted" tint={0.5}>
              <Save className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span>{savingSettings ? 'সেভ হচ্ছে...' : 'ডিপোজিট সেটিংস সেভ করুন'}</span>
            </GlassButton>
          </div>
        </form>
      )}

      {/* Add / Edit Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-zinc-950/50 z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl max-w-lg w-full p-5 space-y-4 shadow-sm my-8">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-100 dark:border-zinc-800">
              <h3 className="font-bold text-sm text-zinc-900 dark:text-zinc-50">{editingMethod ? 'এডিট পেমেন্ট মেথড' : 'নতুন পেমেন্ট মেথড'}</h3>
              <GlassButton onClick={() => setIsModalOpen(false)} className="text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 p-1 cursor-pointer" tint={0.5}>
                <X className="w-4 h-4" strokeWidth={1.5} />
              </GlassButton>
            </div>

            {/* Quick Presets */}
            {!editingMethod && (
              <div className="flex flex-wrap gap-1.5">
                {METHOD_PRESETS.map(p => (
                  <GlassButton
                    key={p.name}
                    type="button"
                    onClick={() => {
                      setName(p.name);
                      setType(p.type);
                    }}
                    className={`px-2 py-1 rounded-md border text-[10px] font-semibold cursor-pointer ${p.color}`}
                   tint={0.5}>
                    {p.name}
                  </GlassButton>
                ))}
              </div>
            )}

            <form onSubmit={handleSaveMethod} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">মেথডের নাম</label>
                  <input type="text" value={name} onChange={e => setName(e.target.value)} required className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-zinc-900 dark:text-zinc-100 font-semibold focus:outline-none focus:border-[#c2410c]" />
                </div>
                <div>
                  <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">মোবাইল / একাউন্ট নম্বর</label>
                  <input type="text" value={number} onChange={e => setNumber(e.target.value)} required className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 font-mono font-semibold text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]" />
                </div>
                <div>
                  <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">টাইপ</label>
                  <select value={type} onChange={e => setType(e.target.value as any)} className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-zinc-900 dark:text-zinc-100 font-semibold focus:outline-none focus:border-[#c2410c]">
                    <option value="Personal">Personal</option>
                    <option value="Merchant">Merchant</option>
                    <option value="Agent">Agent</option>
                    <option value="Bank">Bank</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">ক্যাটাগরি</label>
                  <select value={category} onChange={e => setCategory(e.target.value as any)} className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-zinc-900 dark:text-zinc-100 font-semibold focus:outline-none focus:border-[#c2410c]">
                    <option value="all">সকল সেকশন (All)</option>
                    <option value="add_balance">অ্যাড ব্যালেন্স</option>
                    <option value="withdraw">উত্তোলন (Withdraw)</option>
                    <option value="bill_payment">বিল পেমেন্ট</option>
                    <option value="recharge">রিচার্জ</option>
                    <option value="video">প্রিমিয়াম কোর্স/ভিডিও</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">সর্বনিম্ন পরিমাণ (৳)</label>
                  <input type="number" value={minAmount} onChange={e => setMinAmount(e.target.value)} className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 font-mono tabular-nums text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]" />
                </div>
                <div>
                  <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">সর্বোচ্চ পরিমাণ (৳)</label>
                  <input type="number" value={maxAmount} onChange={e => setMaxAmount(e.target.value)} className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 font-mono tabular-nums text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]" />
                </div>
                <div>
                  <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">চার্জ নোট</label>
                  <input type="text" value={chargeNote} onChange={e => setChargeNote(e.target.value)} className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]" />
                </div>
                <div>
                  <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">ব্যাজ টেক্সট (যেমন: ইনস্ট্যান্ট)</label>
                  <input type="text" value={badgeText} onChange={e => setBadgeText(e.target.value)} className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]" />
                </div>
                <div>
                  <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">লোগো/আইকন URL (ঐচ্ছিক)</label>
                  <input type="url" value={imageUrl} onChange={e => setImageUrl(e.target.value)} className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 font-mono text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]" />
                </div>
                <div>
                  <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">QR কোড URL (ঐচ্ছিক)</label>
                  <input type="url" value={qrCodeUrl} onChange={e => setQrCodeUrl(e.target.value)} className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 font-mono text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]" />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">নির্দেশনা (Instruction)</label>
                <textarea rows={2} value={instruction} onChange={e => setInstruction(e.target.value)} className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] p-2.5 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]" />
              </div>

              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={isActive} onChange={e => setIsActive(e.target.checked)} className="accent-[#c2410c]" />
                <span className="font-semibold text-zinc-700 dark:text-zinc-300">মেথডটি সক্রিয় (Active) রাখুন</span>
              </label>

              <div className="flex justify-end gap-2 pt-3 border-t border-zinc-100 dark:border-zinc-800">
                <GlassButton type="button" onClick={() => setIsModalOpen(false)} className="h-9 px-4 bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-800 rounded-[10px] font-semibold cursor-pointer transition-colors" material="tinted" tint={0.5}>
                  বাতিল
                </GlassButton>
                <GlassButton type="submit" disabled={isSaving} className="h-9 px-4 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] font-semibold disabled:opacity-50 cursor-pointer transition-colors" material="tinted" tint={0.5}>
                  {isSaving ? 'সংরক্ষণ হচ্ছে...' : 'সেভ করুন'}
                </GlassButton>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* QR Preview Modal */}
      {previewQr && (
        <div className="fixed inset-0 bg-zinc-950/50 z-50 flex items-center justify-center p-4" onClick={() => setPreviewQr(null)}>
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 max-w-xs w-full space-y-3 shadow-sm" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-zinc-900 dark:text-zinc-50">QR কোড প্রিভিউ</h3>
              <GlassButton onClick={() => setPreviewQr(null)} className="p-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer" tint={0.5}>
                <X className="w-4 h-4" strokeWidth={1.5} />
              </GlassButton>
            </div>
            <img src={previewQr} alt="QR Code" className="w-full rounded-[10px] border border-zinc-200 dark:border-zinc-800 object-contain" />
          </div>
        </div>
      )}

      {/* In-App Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 bg-zinc-950/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl max-w-sm w-full p-5 space-y-4 shadow-sm">
            <h3 className="font-bold text-sm text-zinc-900 dark:text-zinc-50">পেমেন্ট মেথড ডিলিট করুন</h3>
            <p className="text-xs text-zinc-600 dark:text-zinc-400">
              আপনি কি নিশ্চিত যে <strong className="text-zinc-900 dark:text-zinc-100">{deleteTarget.name}</strong> ({deleteTarget.number}) মুছে ফেলতে চান?
            </p>
            <div className="flex gap-2 pt-2 border-t border-zinc-100 dark:border-zinc-800">
              <GlassButton type="button" onClick={() => setDeleteTarget(null)} className="flex-1 h-9 bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs font-semibold cursor-pointer transition-colors" material="tinted" tint={0.5}>
                বাতিল
              </GlassButton>
              <GlassButton type="button" onClick={handleConfirmDelete} className="flex-1 h-9 bg-rose-600 hover:bg-rose-700 text-white rounded-[10px] text-xs font-semibold cursor-pointer transition-colors" material="tinted" tint={0.5}>
                নিশ্চিত মুছুন
              </GlassButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
