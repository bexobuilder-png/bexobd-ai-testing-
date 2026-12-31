import { useEffect, useState, type FormEvent } from 'react';
import {
  getAdminAiSettings,
  getAdminAiModels,
  saveAdminAiSettings,
  testAdminAiProvider,
  type AdminAiSettings,
} from '../../lib/adminAiService';
import {
  Bot,
  KeyRound,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  ChevronDown,
  RefreshCw,
  Save,
  ShieldCheck,
  Cpu,
  Layers,
  MessageSquare,
} from 'lucide-react';
import AdminAiChat from '../../components/admin/AdminAiChat';

const DEFAULT_SETTINGS: AdminAiSettings = {
  provider: 'gemini',
  model: 'gemini-2.5-flash',
  systemInstructions:
    'You are the read-only BexoBD admin assistant. Use only data returned by approved tools. Do not invent account or business data.',
  enabled: false,
  credentialConfigured: false,
};

export default function AdminAiSettingsPage() {
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; type: 'success' | 'error' | 'info' } | null>(null);
  const [apiKey, setApiKey] = useState('');
  const [models, setModels] = useState<Array<{ id: string; displayName: string }>>([]);
  const [providerStatus, setProviderStatus] = useState<{
    connected: boolean;
    quotaStatus: 'available' | 'limited' | 'unknown';
    quotaMessage: string;
    retryAfterSeconds?: number;
  } | null>(null);
  const [testing, setTesting] = useState(false);
  const [isTestChatOpen, setIsTestChatOpen] = useState(false);

  useEffect(() => {
    let active = true;
    void getAdminAiSettings()
      .then((value) => {
        if (active) {
          setSettings(value);
          if (value.credentialConfigured) {
            void getAdminAiModels()
              .then((result) => {
                if (!active) return;
                setModels(result.models);
                setProviderStatus(result.status);
              })
              .catch(() => {
                if (active) setProviderStatus(null);
              });
          }
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setMessage({
            text: error instanceof Error ? error.message : 'সেটিংস লোড করা সম্ভব হয়নি।',
            type: 'error',
          });
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleTestProvider() {
    setTesting(true);
    setMessage(null);
    try {
      const result = await testAdminAiProvider(settings.provider, apiKey);
      setModels(result.models);
      setProviderStatus(result.status);
      if (result.models.length > 0 && !result.models.some((model) => model.id === settings.model)) {
        setSettings({ ...settings, model: result.models[0].id });
      }
      setMessage({
        text: 'প্রোভাইডার কানেকশন টেস্ট সফল! কাঙ্ক্ষিত মডেল সিলেক্ট করে সংরক্ষণ করুন।',
        type: 'success',
      });
    } catch (error) {
      setProviderStatus(null);
      setMessage({
        text: error instanceof Error ? error.message : 'প্রোভাইডার টেস্ট ব্যর্থ হয়েছে। API কী চেক করুন।',
        type: 'error',
      });
    } finally {
      setTesting(false);
    }
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setMessage(null);
    try {
      const saved = await saveAdminAiSettings({
        provider: settings.provider,
        model: settings.model,
        systemInstructions: settings.systemInstructions,
        enabled: settings.enabled,
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
      });
      setSettings(saved);
      setApiKey('');
      setMessage({
        text: 'অ্যাডমিন এআই সেটিংস সফলভাবে সংরক্ষিত হয়েছে।',
        type: 'success',
      });
    } catch (error) {
      setMessage({
        text: error instanceof Error ? error.message : 'সেটিংস সংরক্ষণ ব্যর্থ হয়েছে।',
        type: 'error',
      });
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[40vh] p-6 text-center space-y-3">
        <RefreshCw className="w-8 h-8 text-[#c2410c] animate-spin" />
        <p className="text-sm font-medium text-zinc-500 dark:text-zinc-400">এআই সেটিংস লোড হচ্ছে…</p>
      </div>
    );
  }

  return (
    <div className="w-full max-w-4xl mx-auto px-3 sm:px-6 py-3 sm:py-6 space-y-6 overflow-x-hidden box-border">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-zinc-200 dark:border-zinc-800 pb-5">
        <div className="space-y-1 min-w-0">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-orange-50 text-[#c2410c] dark:bg-orange-950/40 dark:text-orange-400 border border-orange-200 dark:border-orange-900/60 mb-1">
            <Bot className="w-3.5 h-3.5" />
            <span>Admin Intelligence</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
            Admin AI Assistant
          </h1>
          <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400">
            অ্যাডমিন রিড-অনলি এআই অ্যাসিস্ট্যান্ট কনফিগারেশন ও মডেল সেটিংস। ক্রেডেনশিয়াল সার্ভার-সাইডে সুরক্ষিত থাকে।
          </p>
        </div>

        {/* Quick Launch Chat Button */}
        <button
          type="button"
          onClick={() => setIsTestChatOpen(true)}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-orange-50 dark:bg-orange-950/40 text-[#c2410c] dark:text-orange-400 border border-orange-200 dark:border-orange-900/60 hover:bg-orange-100 dark:hover:bg-orange-950/60 font-semibold text-xs sm:text-sm active:scale-95 transition-all shadow-xs shrink-0 cursor-pointer min-h-[44px]"
        >
          <MessageSquare className="w-4 h-4" />
          <span>চ্যাট টেস্ট করুন</span>
        </button>
      </div>

      {/* Main Settings Form */}
      <form onSubmit={handleSave} className="space-y-5">
        {/* 1. Master Enable / Disable Toggle Card */}
        <div
          onClick={() => setSettings({ ...settings, enabled: !settings.enabled })}
          className={`flex items-center justify-between p-4 sm:p-5 rounded-2xl border transition-all cursor-pointer min-h-[64px] select-none ${
            settings.enabled
              ? 'bg-orange-50/60 dark:bg-orange-950/20 border-orange-200 dark:border-orange-900/60 shadow-xs'
              : 'bg-white dark:bg-[#111113] border-zinc-200 dark:border-zinc-800'
          }`}
        >
          <div className="flex items-center gap-3.5 min-w-0 pr-3">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                settings.enabled
                  ? 'bg-[#c2410c] text-white shadow-xs'
                  : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-400'
              }`}
            >
              <Bot className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <span className="block text-sm sm:text-base font-bold text-zinc-900 dark:text-zinc-100">
                Enable Admin Assistant
              </span>
              <span className="block text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                {settings.enabled
                  ? 'অ্যাসিস্ট্যান্ট সক্রিয় আছে — অ্যাডমিন প্যানেল থেকে প্রশ্ন করা যাবে।'
                  : 'অ্যাসিস্ট্যান্ট নিষ্ক্রিয় — চালু করতে টগল করুন।'}
              </span>
            </div>
          </div>

          {/* Touch-Friendly Switch */}
          <div
            className={`w-12 h-7 rounded-full p-1 transition-colors relative shrink-0 ${
              settings.enabled ? 'bg-[#c2410c]' : 'bg-zinc-300 dark:bg-zinc-700'
            }`}
          >
            <div
              className={`w-5 h-5 rounded-full bg-white shadow-md transition-transform duration-200 ease-in-out ${
                settings.enabled ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </div>
        </div>

        {/* 2. Provider Selection Card */}
        <div className="p-4 sm:p-6 bg-white dark:bg-[#111113] rounded-2xl border border-zinc-200 dark:border-zinc-800 shadow-xs space-y-5">
          <div className="space-y-2">
            <label className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              <Cpu className="w-4 h-4 text-[#c2410c]" />
              <span>AI Provider (প্রোভাইডার)</span>
            </label>
            <div className="relative">
              <select
                value={settings.provider}
                onChange={() => setSettings({ ...settings, provider: 'gemini' })}
                className="w-full min-h-[50px] px-4 py-3 text-base sm:text-sm rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50/80 dark:bg-zinc-900 font-semibold text-zinc-900 dark:text-zinc-100 focus:bg-white dark:focus:bg-zinc-950 focus:ring-2 focus:ring-[#c2410c] focus:outline-none appearance-none pr-10 transition-colors"
              >
                <option value="gemini">Google Gemini (Interactions & Flash API)</option>
              </select>
              <ChevronDown className="w-4 h-4 text-zinc-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
          </div>

          {/* 3. Provider API Key */}
          <div className="space-y-2">
            <label className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              <KeyRound className="w-4 h-4 text-[#c2410c]" />
              <span>Provider API Key</span>
            </label>
            <input
              type="password"
              autoComplete="new-password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={
                settings.credentialConfigured
                  ? '•••••••••••••••••••••••••••••••• (নতুন কী দিলে রিপ্লেস হবে)'
                  : 'Gemini API Key পেস্ট করুন (যেমন: AIzaSy...)'
              }
              className="w-full min-h-[50px] px-4 py-3 text-base sm:text-sm rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50/80 dark:bg-zinc-900 font-mono text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:bg-white dark:focus:bg-zinc-950 focus:ring-2 focus:ring-[#c2410c] focus:outline-none transition-colors box-border"
            />

            {/* Credential Status Pill */}
            {settings.credentialConfigured ? (
              <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/60 text-emerald-800 dark:text-emerald-300 text-xs">
                <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <span className="font-medium">
                  একটি এপিআই কী সক্রিয় আছে ও AES-GCM এনক্রিপশনে সুরক্ষিত। ফাঁকা রাখলে এটি অপরিবর্তিত থাকবে।
                </span>
              </div>
            ) : (
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                নতুন এপিআই কী ইনপুট দিয়ে নিচে “টেস্ট কানেকশন” বাটনে ক্লিক করুন।
              </p>
            )}

            {/* Test Connection Button */}
            <div className="pt-1">
              <button
                type="button"
                disabled={testing || (!apiKey.trim() && !settings.credentialConfigured)}
                onClick={() => void handleTestProvider()}
                className="w-full sm:w-auto min-h-[48px] px-5 py-2.5 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-100 text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 active:scale-95 transition-all disabled:opacity-40 cursor-pointer shadow-xs"
              >
                {testing ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin text-[#c2410c]" />
                    <span>কানেকশন ও মডেল অনুসন্ধান হচ্ছে…</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4 text-[#c2410c]" />
                    <span>টেস্ট কানেকশন ও মডেল তালিকা খুঁজুন</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* 4. Model Selection Dropdown (if discovered) */}
          {models.length > 0 && (
            <div className="space-y-2 pt-1 border-t border-zinc-100 dark:border-zinc-800/80">
              <label className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                <Layers className="w-4 h-4 text-[#c2410c]" />
                <span>Available Model (উপলব্ধ মডেল)</span>
              </label>
              <div className="relative">
                <select
                  value={settings.model}
                  onChange={(e) => setSettings({ ...settings, model: e.target.value })}
                  className="w-full min-h-[50px] px-4 py-3 text-base sm:text-sm rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50/80 dark:bg-zinc-900 font-semibold text-zinc-900 dark:text-zinc-100 focus:bg-white dark:focus:bg-zinc-950 focus:ring-2 focus:ring-[#c2410c] focus:outline-none appearance-none pr-10 transition-colors"
                >
                  {models.map((model) => (
                    <option key={model.id} value={model.id}>
                      {model.displayName || model.id}
                    </option>
                  ))}
                </select>
                <ChevronDown className="w-4 h-4 text-zinc-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>
          )}

          {/* 5. Provider Connection Status Banner */}
          {providerStatus && (
            <div
              className={`p-4 rounded-xl border text-xs sm:text-sm space-y-1 transition-all ${
                providerStatus.connected
                  ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/60 text-emerald-900 dark:text-emerald-200'
                  : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900/60 text-rose-900 dark:text-rose-200'
              }`}
            >
              <div className="flex items-center gap-2 font-bold">
                {providerStatus.connected ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>প্রোভাইডার কানেকশন সক্রিয় ও কার্যকর।</span>
                  </>
                ) : (
                  <>
                    <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                    <span>প্রোভাইডার কানেকশন ব্যর্থ হয়েছে।</span>
                  </>
                )}
              </div>
              <p className="text-xs text-zinc-600 dark:text-zinc-400 pl-6">
                কোটা স্ট্যাটাস: {providerStatus.quotaMessage}
                {providerStatus.retryAfterSeconds
                  ? ` (পুনরায় চেষ্টা: ${providerStatus.retryAfterSeconds} সেকেন্ড পর)`
                  : ''}
              </p>
            </div>
          )}

          {/* 6. Assistant Instructions */}
          <div className="space-y-2 pt-1 border-t border-zinc-100 dark:border-zinc-800/80">
            <div className="flex items-center justify-between">
              <label className="text-xs sm:text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Assistant Instructions (সিস্টেম নির্দেশিকা)
              </label>
              <span className="text-[11px] text-zinc-400 font-mono">
                {settings.systemInstructions.length.toLocaleString()} / 12,000
              </span>
            </div>
            <textarea
              value={settings.systemInstructions}
              maxLength={12000}
              rows={6}
              onChange={(e) => setSettings({ ...settings, systemInstructions: e.target.value })}
              className="w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50/80 dark:bg-zinc-900 p-3.5 text-base sm:text-sm font-sans leading-relaxed text-zinc-900 dark:text-zinc-100 focus:bg-white dark:focus:bg-zinc-950 focus:ring-2 focus:ring-[#c2410c] focus:outline-none transition-colors resize-y min-h-[140px] box-border"
              placeholder="অ্যাসিস্ট্যান্টের কাজের ধরণ ও সীমাবদ্ধতা লিখুন..."
            />
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-normal">
              সিকিউরিটি নোট: এআই বট শুধুমাত্র অনুমোদিত রিড-অনলি টুলস (ইউজার সার্চ ও ড্যাশবোর্ড সামারি) ব্যবহার করতে পারবে।
            </p>
          </div>
        </div>

        {/* Status Message Display */}
        {message && (
          <div
            role="status"
            className={`p-4 rounded-xl border text-xs sm:text-sm flex items-start gap-2.5 shadow-xs ${
              message.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900/60 text-emerald-800 dark:text-emerald-300'
                : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900/60 text-rose-800 dark:text-rose-300'
            }`}
          >
            {message.type === 'success' ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            )}
            <span className="font-semibold">{message.text}</span>
          </div>
        )}

        {/* Action Button */}
        <div className="pt-2">
          <button
            type="submit"
            disabled={saving}
            className="w-full sm:w-auto min-h-[50px] px-8 py-3 rounded-xl bg-[#c2410c] hover:bg-[#b33a09] text-white font-bold text-sm sm:text-base flex items-center justify-center gap-2 active:scale-95 transition-all shadow-md disabled:opacity-50 cursor-pointer"
          >
            {saving ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin" />
                <span>সংরক্ষণ হচ্ছে…</span>
              </>
            ) : (
              <>
                <Save className="w-4 h-4" />
                <span>সেটিংস সংরক্ষণ করুন</span>
              </>
            )}
          </button>
        </div>
      </form>

      {/* Slide-over Chat Modal when triggered from this page */}
      <AdminAiChat
        isOpen={isTestChatOpen}
        onClose={() => setIsTestChatOpen(false)}
        currentPath="/admin/ai"
      />
    </div>
  );
}
