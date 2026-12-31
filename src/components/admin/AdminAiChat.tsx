import { useState, useRef, useEffect, type FormEvent } from 'react';
import { X, Send, Bot, User, AlertCircle, Settings, Sparkles } from 'lucide-react';
import { sendAdminAiMessage, getAdminAiSettings, type AdminAiTurn } from '../../lib/adminAiService';
import { Link } from 'react-router-dom';

interface AdminAiChatProps {
  isOpen: boolean;
  onClose: () => void;
  currentPath: string;
}

export default function AdminAiChat({ isOpen, onClose, currentPath }: AdminAiChatProps) {
  const [messages, setMessages] = useState<AdminAiTurn[]>([
    {
      role: 'assistant',
      content: 'আসসালামু আলাইকুম অ্যাডমিন! আমি BexoBD অ্যাডমিন এআই অ্যাসিস্ট্যান্ট। সাইট পরিসংখ্যান, ক্যাটালগ সামারি অথবা যেকোনো ইউজারের তথ্য সম্পর্কে আমাকে প্রশ্ন করতে পারেন।',
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      void getAdminAiSettings()
        .then((s) => setEnabled(s.enabled && s.credentialConfigured))
        .catch(() => setEnabled(false));
      setTimeout(() => inputRef.current?.focus(), 150);
    }
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isOpen, loading]);

  if (!isOpen) return null;

  async function handleSend(e: FormEvent) {
    e.preventDefault();
    const text = input.trim();
    if (!text || loading) return;

    const userTurn: AdminAiTurn = { role: 'user', content: text };
    const nextHistory = [...messages, userTurn];
    setMessages(nextHistory);
    setInput('');
    setLoading(true);
    setError(null);

    try {
      const answer = await sendAdminAiMessage(nextHistory, currentPath);
      setMessages([...nextHistory, { role: 'assistant', content: answer }]);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'AI request failed.';
      setError(msg);
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      {/* Mobile Backdrop Overlay */}
      <div
        onClick={onClose}
        className="fixed inset-0 z-[65] bg-black/50 backdrop-blur-xs transition-opacity sm:hidden"
        aria-hidden="true"
      />

      <div className="fixed inset-0 sm:inset-y-0 sm:right-0 sm:left-auto sm:max-w-md sm:w-full z-[70] flex flex-col bg-white dark:bg-[#111113] shadow-2xl border-l border-zinc-200 dark:border-zinc-800 h-[100dvh] overflow-hidden overscroll-contain">
        {/* Chat Header */}
        <header className="flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800 px-4 py-3 bg-zinc-50/80 dark:bg-zinc-900/60 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-orange-100 text-[#c2410c] dark:bg-orange-950/60 dark:text-orange-400 border border-orange-200 dark:border-orange-900/60 shadow-xs">
              <Bot className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 truncate flex items-center gap-1.5">
                <span>অ্যাডমিন AI অ্যাসিস্ট্যান্ট</span>
                <span className="inline-flex items-center px-1.5 py-0.2 rounded text-[10px] font-semibold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/60">
                  Live
                </span>
              </h2>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">রিড-অনলি সিকিউর অ্যাসিস্ট্যান্ট</p>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <Link
              to="/admin/ai"
              onClick={onClose}
              title="AI Settings"
              className="flex items-center justify-center min-h-[44px] min-w-[44px] rounded-xl text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 active:scale-95 transition-all"
              aria-label="Open AI Settings"
            >
              <Settings className="h-5 w-5" />
            </Link>
            <button
              type="button"
              onClick={onClose}
              className="flex items-center justify-center min-h-[44px] min-w-[44px] rounded-xl text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 active:scale-95 transition-all"
              aria-label="Close AI Chat"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </header>

        {/* Enabled Status Notice */}
        {enabled === false && (
          <div className="m-3 p-3.5 rounded-xl border border-amber-200 bg-amber-50 dark:border-amber-900/60 dark:bg-amber-950/40 text-xs text-amber-800 dark:text-amber-300 shrink-0">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
              <div className="space-y-1">
                <p className="font-semibold text-amber-900 dark:text-amber-200">এআই অ্যাসিস্ট্যান্ট সক্রিয় বা কনফিগার করা নেই।</p>
                <p className="text-amber-700 dark:text-amber-300">সেটিংস পেজে গিয়ে আপনার Gemini API Key সেট করুন এবং এনাবল করুন।</p>
                <Link
                  to="/admin/ai"
                  onClick={onClose}
                  className="inline-flex items-center gap-1 font-semibold text-[#c2410c] dark:text-orange-400 underline underline-offset-2 pt-1"
                >
                  AI সেটিংস কনফিগার করুন &rarr;
                </Link>
              </div>
            </div>
          </div>
        )}

        {/* Message History */}
        <div className="flex-1 overflow-y-auto p-3.5 sm:p-4 space-y-3.5 overscroll-contain">
          {messages.map((m, idx) => (
            <div
              key={idx}
              className={`flex items-start gap-2.5 ${m.role === 'user' ? 'flex-row-reverse' : ''}`}
            >
              <div
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-xs font-medium shadow-xs ${
                  m.role === 'user'
                    ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                    : 'bg-orange-100 text-[#c2410c] dark:bg-orange-950/60 dark:text-orange-400 border border-orange-200 dark:border-orange-900/60'
                }`}
              >
                {m.role === 'user' ? <User className="h-4 w-4" /> : <Bot className="h-4 w-4" />}
              </div>
              <div
                className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed shadow-xs break-words ${
                  m.role === 'user'
                    ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 rounded-tr-xs'
                    : 'bg-zinc-100 text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100 rounded-tl-xs border border-zinc-200/60 dark:border-zinc-700/60'
                }`}
              >
                <p className="whitespace-pre-wrap">{m.content}</p>
              </div>
            </div>
          ))}

          {loading && (
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-orange-100 text-[#c2410c] dark:bg-orange-950/60 dark:text-orange-400 border border-orange-200 dark:border-orange-900/60">
                <Bot className="h-4 w-4 animate-spin" />
              </div>
              <div className="rounded-2xl rounded-tl-xs bg-zinc-100 dark:bg-zinc-800 px-4 py-2.5 text-sm text-zinc-500 dark:text-zinc-400 flex items-center gap-2 border border-zinc-200/60 dark:border-zinc-700/60">
                <Sparkles className="w-4 h-4 animate-pulse text-[#c2410c]" />
                <span>উত্তর বিশ্লেষণ ও প্রস্তুত হচ্ছে…</span>
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 dark:border-rose-900/60 dark:bg-rose-950/40 p-3.5 text-xs text-rose-700 dark:text-rose-300 space-y-1.5">
              <p className="font-semibold flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" />
                <span>ত্রুটি ঘটেছে</span>
              </p>
              <p className="text-zinc-700 dark:text-zinc-300">{error}</p>
              <Link
                to="/admin/ai"
                onClick={onClose}
                className="inline-flex items-center gap-1 font-semibold text-[#c2410c] dark:text-orange-400 underline underline-offset-2 pt-1"
              >
                AI সেটিংস ও মডেল চেক করুন &rarr;
              </Link>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Chat Input Form */}
        <form
          onSubmit={handleSend}
          className="border-t border-zinc-200 dark:border-zinc-800 p-3 sm:p-4 bg-zinc-50/70 dark:bg-zinc-900/60 flex items-center gap-2 shrink-0 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
        >
          <input
            ref={inputRef}
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="প্রশ্ন লিখুন (যেমন: ইউজারের তথ্য বা সাইট সারাংশ)..."
            className="flex-1 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-4 py-2.5 text-base sm:text-sm font-medium text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-[#c2410c] min-h-[48px] shadow-xs"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="min-h-[48px] min-w-[48px] px-4 rounded-xl bg-[#c2410c] hover:bg-[#b33a09] text-white flex items-center justify-center font-medium disabled:opacity-40 transition-all active:scale-95 shadow-md cursor-pointer shrink-0"
            aria-label="Send message"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>
      </div>
    </>
  );
}
