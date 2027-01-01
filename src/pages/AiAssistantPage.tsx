import { useEffect, useRef, useState, useCallback, type KeyboardEvent, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import {
  ArrowLeft,
  ArrowUp,
  RotateCw,
  AlertCircle,
  Check,
  User,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import type { AiSupportMessage, AiSupportSessionDetail } from '../types/aiSupport';
import {
  createCustomerAiSession,
  fetchCustomerAiSession,
  formatChatTime,
  getStoredCustomerSession,
  sendCustomerAiMessage,
  setStoredCustomerSession,
} from '../lib/aiSupportService';
import { GlassButton } from '@/components/liquid-glass';

const QUICK_PROMPTS = [
  'ডেলিভারি চার্জ ও সময়সূচি',
  'বিনা পুঁজিতে রিসেলিং শুরু করার নিয়ম',
  'অর্ডার ও প্রফিট উইথড্র প্রক্রিয়া',
  'রিটার্ন ও এক্সচেঞ্জ নীতিমালা',
];

function dedupeAppendMessages(
  list: AiSupportMessage[],
  incoming: Array<AiSupportMessage | null | undefined>
): AiSupportMessage[] {
  const next = [...list];
  for (const item of incoming) {
    if (item && !next.some((m) => m.id === item.id)) {
      next.push(item);
    }
  }
  return next;
}

export default function AiAssistantPage() {
  const { profile, user, session, loading: authLoading } = useAuth();

  const [sessionDetail, setSessionDetail] = useState<AiSupportSessionDetail | null>(null);
  const [loadingSession, setLoadingSession] = useState<boolean>(true);
  const [sending, setSending] = useState<boolean>(false);
  const [draft, setDraft] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [connectionState, setConnectionState] = useState<'connecting' | 'connected' | 'reconnecting'>('connecting');
  const [agentTyping, setAgentTyping] = useState<boolean>(false);
  const [replyTimedOut, setReplyTimedOut] = useState<boolean>(false);
  const [lastSentText, setLastSentText] = useState<string>('');

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const initKeyRef = useRef<string>('');

  const isAuthenticated = Boolean(user?.id && session?.access_token);
  const visitorName =
    profile?.personal_name?.trim() ||
    (user?.user_metadata?.personal_name as string | undefined)?.trim() ||
    (user?.user_metadata?.full_name as string | undefined)?.trim() ||
    'Guest';
  const visitorPhone =
    profile?.mobile_number?.trim() ||
    (user?.user_metadata?.mobile_number as string | undefined)?.trim() ||
    '';

  const scrollToBottom = useCallback((instant = false) => {
    requestAnimationFrame(() => {
      messagesEndRef.current?.scrollIntoView({ behavior: instant ? 'auto' : 'smooth', block: 'end' });
    });
  }, []);

  const ensureReservedSession = useCallback(async () => {
    setErrorMsg('');
    setAgentTyping(false);
    try {
      const resolved = await createCustomerAiSession({ visitorName, visitorPhone });
      setSessionDetail(resolved.session);
      setAgentTyping(Boolean(resolved.session.agentTyping));
      setConnectionState('connected');
      scrollToBottom(true);
    } catch (err: any) {
      setErrorMsg(err?.message || 'চ্যাট সেশন চালু করা যায়নি।');
    } finally {
      setLoadingSession(false);
    }
  }, [visitorName, visitorPhone, scrollToBottom]);

  useEffect(() => {
    if (authLoading) return;

    const currentKey = isAuthenticated ? `user_${user?.id}` : 'guest_session';
    if (initKeyRef.current === currentKey) return;
    initKeyRef.current = currentKey;
    setLoadingSession(true);

    const stored = getStoredCustomerSession(isAuthenticated);
    if (!stored || (isAuthenticated && stored.userId && stored.userId !== user?.id)) {
      setStoredCustomerSession(null, isAuthenticated);
      void ensureReservedSession();
      return;
    }

    fetchCustomerAiSession(stored.sessionId)
      .then((existing) => {
        if (existing) {
          setSessionDetail(existing);
          setAgentTyping(Boolean(existing.agentTyping));
          setConnectionState('connected');
          setLoadingSession(false);
          scrollToBottom(true);
        } else {
          setStoredCustomerSession(null, isAuthenticated);
          void ensureReservedSession();
        }
      })
      .catch(() => {
        void ensureReservedSession();
      });
  }, [authLoading, isAuthenticated, user?.id, ensureReservedSession, scrollToBottom]);

  useEffect(() => {
    if (!sessionDetail?.id) return;

    const currentSessionId = sessionDetail.id;
    let closed = false;

    const syncLatestSession = async () => {
      if (closed) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      try {
        const latest = await fetchCustomerAiSession(currentSessionId);
        if (closed) return;
        if (!latest) {
          setStoredCustomerSession(null, isAuthenticated);
          setSessionDetail((prev) => (prev ? { ...prev, status: 'closed' } : prev));
          setAgentTyping(false);
          return;
        }
        setSessionDetail((prev) => {
          if (!prev) return latest;
          return {
            ...latest,
            messages: dedupeAppendMessages(prev.messages, latest.messages),
          };
        });
        setAgentTyping(Boolean(latest.agentTyping));
        setConnectionState('connected');
      } catch {
        if (!closed) {
          setConnectionState('reconnecting');
        }
      }
    };

    const pollTimer = window.setInterval(() => {
      void syncLatestSession();
    }, 15000);

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        void syncLatestSession();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);

    return () => {
      closed = true;
      window.clearInterval(pollTimer);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
    };
  }, [sessionDetail?.id, isAuthenticated]);

  const messagesCount = sessionDetail?.messages.length || 0;
  const lastMessage =
    sessionDetail?.messages && sessionDetail.messages.length > 0
      ? sessionDetail.messages[sessionDetail.messages.length - 1]
      : null;
  const waitingForAgentResponse =
    Boolean(sessionDetail) &&
    sessionDetail?.status !== 'closed' &&
    (agentTyping || sessionDetail?.status === 'waiting_admin' || sending);

  useEffect(() => {
    if (!waitingForAgentResponse || agentTyping) {
      setReplyTimedOut(false);
      return;
    }
    if (lastMessage?.sender === 'customer') {
      const createdMs = Date.parse(lastMessage.createdAt || '');
      const elapsedMs = Number.isFinite(createdMs) ? Math.max(0, Date.now() - createdMs) : 0;
      const remainingMs = Math.max(0, 20_000 - elapsedMs);
      if (remainingMs === 0) {
        setReplyTimedOut(true);
        return;
      }
      setReplyTimedOut(false);
      const timer = window.setTimeout(() => {
        setReplyTimedOut(true);
      }, remainingMs);
      return () => window.clearTimeout(timer);
    }
    setReplyTimedOut(false);
  }, [waitingForAgentResponse, agentTyping, lastMessage?.id, lastMessage?.sender, lastMessage?.createdAt]);

  const isWaitingForReply = waitingForAgentResponse && !replyTimedOut;
  const showReplyRetryNotice =
    waitingForAgentResponse &&
    replyTimedOut &&
    !sending &&
    !agentTyping &&
    lastMessage?.sender === 'customer';

  useEffect(() => {
    if (messagesCount > 0 || isWaitingForReply) {
      scrollToBottom(false);
    }
  }, [messagesCount, isWaitingForReply, scrollToBottom]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
  }, [draft]);

  const handleSendText = async (rawText: string) => {
    const clean = rawText.trim();
    if (!clean || !sessionDetail?.id || sending) return;

    setErrorMsg('');
    setReplyTimedOut(false);
    setLastSentText(clean);
    setSending(true);
    setDraft('');
    try {
      const result = await sendCustomerAiMessage(sessionDetail.id, clean);
      setSessionDetail((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          ...result.session,
          messages: dedupeAppendMessages(prev.messages, [result.message, result.aiMessage]),
        };
      });
      if (!result.aiMessage && result.session.status === 'waiting_admin') {
        setReplyTimedOut(true);
      }
      scrollToBottom(false);
    } catch (err: any) {
      setDraft(clean);
      setErrorMsg(err?.message || 'মেসেজ পাঠানো যায়নি।');
    } finally {
      setSending(false);
      textareaRef.current?.focus();
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void handleSendText(draft);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSendText(draft);
    }
  };

  const showQuickPrompts =
    (sessionDetail?.messages.length || 0) <= 1 &&
    !loadingSession &&
    sessionDetail?.status !== 'closed';

  return (
    <div className="h-[100dvh] w-full flex flex-col bg-[#f7f4ee] dark:bg-[#12110f] text-[#1f1b16] dark:text-[#efe9de] overflow-hidden">
      <Helmet>
        <title>AI Assistant | BexoBD Dropshipping</title>
        <meta
          name="description"
          content="BexoBD Dropshipping সাপোর্ট অ্যাসিস্ট্যান্ট — অর্ডার, ডেলিভারি চার্জ, রিসেলিং ও পেআউট প্রশ্নের উত্তর।"
        />
      </Helmet>

      {/* Header */}
      <header className="shrink-0 bg-[#fdfbf7] dark:bg-[#161513] border-b border-black/[0.08] dark:border-white/[0.08] px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            to="/"
            className="w-9 h-9 rounded-lg border border-black/[0.08] dark:border-white/[0.08] bg-[#f7f4ee] dark:bg-[#1c1a18] hover:bg-[#efe9df] dark:hover:bg-[#262421] flex items-center justify-center text-[#5e554a] dark:text-[#aaa398] transition-colors duration-150 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c]"
            aria-label="হোমপেজে ফিরে যান"
          >
            <ArrowLeft className="w-4 h-4" strokeWidth={1.5} />
          </Link>

          <div className="min-w-0">
            <h1 className="text-base font-semibold text-[#1f1b16] dark:text-[#efe9de] leading-tight truncate">
              BexoBD সাপোর্ট অ্যাসিস্ট্যান্ট
            </h1>
            <div className="flex items-center gap-2 text-xs text-[#7b7266] dark:text-[#8a847a] leading-4 mt-0.5 truncate">
              <span className="font-mono tabular-nums font-medium text-[#9a3412] dark:text-[#fb923c]">
                {sessionDetail ? `#${sessionDetail.serialNumber}` : 'প্রস্তুত হচ্ছে'}
              </span>
              <span aria-hidden="true">·</span>
              <span>Chatbot</span>
              {!isAuthenticated && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#c2410c] dark:text-[#fb923c]">গেস্ট চ্যাট</span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {sessionDetail && (
            <div className="shrink-0 text-right hidden sm:block">
              <span className="text-[11px] text-[#7b7266] dark:text-[#8a847a] block">সিরিয়াল নম্বর</span>
              <span className="text-xs font-mono tabular-nums font-medium text-[#1f1b16] dark:text-[#efe9de]">
                #{sessionDetail.serialNumber}
              </span>
            </div>
          )}
          {!isAuthenticated && (
            <Link
              to="/login"
              className="h-8 px-3 rounded-lg bg-[#c2410c] hover:bg-[#9a3412] text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors duration-150"
            >
              <User className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span>লগইন</span>
            </Link>
          )}
        </div>
      </header>

      {/* Main Conversation Thread */}
      <main className="flex-1 overflow-y-auto custom-scrollbar">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6 space-y-6">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 text-[#dc2626] dark:text-[#e5484d] text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.5} />
              <span>{errorMsg}</span>
            </div>
          )}

          {!isAuthenticated && (
            <div className="bg-[#fdfbf7] dark:bg-[#1c1a18] border border-black/[0.08] dark:border-white/[0.08] rounded-xl px-4 py-3 flex items-center justify-between gap-4 text-xs text-[#5e554a] dark:text-[#aaa398]">
              <span>অ্যাকাউন্ট ও অর্ডারের বিস্তারিত দেখতে চাইলে লগইন করতে পারেন।</span>
              <Link to="/login" className="text-[#c2410c] dark:text-[#fb923c] font-medium hover:underline shrink-0">
                লগইন করুন →
              </Link>
            </div>
          )}

          {loadingSession || authLoading ? (
            <div className="space-y-4 py-4" aria-busy="true" aria-label="সেশন লোড হচ্ছে">
              <div className="max-w-md bg-[#fdfbf7] dark:bg-[#1c1a18] border border-black/[0.08] dark:border-white/[0.08] rounded-xl p-4 space-y-2">
                <div className="h-3 w-32 bg-black/[0.08] dark:bg-white/[0.08] rounded animate-shimmer" />
                <div className="h-3.5 w-full bg-black/[0.06] dark:bg-white/[0.06] rounded animate-shimmer" />
                <div className="h-3.5 w-4/5 bg-black/[0.06] dark:bg-white/[0.06] rounded animate-shimmer" />
              </div>
            </div>
          ) : (
            <>
              {sessionDetail && (
                <div className="pb-3 border-b border-black/[0.08] dark:border-white/[0.08] flex items-center justify-between gap-4 text-xs text-[#7b7266] dark:text-[#8a847a]">
                  <span>
                    সেশন{' '}
                    <span className="font-mono tabular-nums font-medium text-[#1f1b16] dark:text-[#efe9de]">
                      #{sessionDetail.serialNumber}
                    </span>
                  </span>
                  <span className="tabular-nums">শুরু {formatChatTime(sessionDetail.createdAt)}</span>
                </div>
              )}

              {/* Messages */}
              <div className="space-y-4">
                {sessionDetail?.messages.map((msg) => {
                  const isCustomer = msg.sender === 'customer';

                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${isCustomer ? 'items-end' : 'items-start'}`}
                    >
                      <div
                        className={`max-w-[86%] sm:max-w-[78%] rounded-xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap break-words border ${
                          isCustomer
                            ? 'bg-[#efe9df] dark:bg-[#262421] text-[#1f1b16] dark:text-[#efe9de] border-black/[0.08] dark:border-white/[0.08]'
                            : 'bg-[#fdfbf7] dark:bg-[#1c1a18] text-[#1f1b16] dark:text-[#efe9de] border-black/[0.08] dark:border-white/[0.08] shadow-[0_1px_2px_rgba(0,0,0,0.04)] dark:shadow-none'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-4 mb-1 text-xs">
                          <span
                            className={`font-medium ${
                              isCustomer
                                ? 'text-[#5e554a] dark:text-[#aaa398]'
                                : 'text-[#9a3412] dark:text-[#fb923c]'
                            }`}
                          >
                            {isCustomer
                              ? 'আপনি'
                              : msg.sender === 'ai'
                                ? msg.senderLabel || 'BexoBD AI'
                                : msg.senderLabel || 'BexoBD সাপোর্ট'}
                          </span>
                          <span className="text-[#7b7266] dark:text-[#8a847a] tabular-nums">
                            {formatChatTime(msg.createdAt)}
                          </span>
                        </div>
                        <p className="text-[#1f1b16] dark:text-[#efe9de]">{msg.text}</p>
                      </div>
                    </div>
                  );
                })}

                {/* AI Reply Skeleton State */}
                {isWaitingForReply && (
                  <div className="flex flex-col items-start" aria-live="polite" aria-busy="true">
                    <div className="w-full max-w-[86%] sm:max-w-md bg-[#fdfbf7] dark:bg-[#1c1a18] border border-black/[0.08] dark:border-white/[0.08] rounded-xl px-4 py-3 space-y-3 shadow-[0_1px_2px_rgba(0,0,0,0.04)] dark:shadow-none">
                      <div className="flex items-center justify-between gap-4 text-xs">
                        <span className="font-medium text-[#9a3412] dark:text-[#fb923c]">
                          {agentTyping ? 'উত্তর লেখা হচ্ছে' : 'উত্তর প্রস্তুত হচ্ছে'}
                        </span>
                        <span className="font-mono tabular-nums text-[#7b7266] dark:text-[#8a847a]">
                          #{sessionDetail?.serialNumber}
                        </span>
                      </div>
                      <div className="space-y-2">
                        <div className="h-3 w-full rounded bg-black/[0.08] dark:bg-white/[0.08] animate-shimmer" />
                        <div className="h-3 w-11/12 rounded bg-black/[0.06] dark:bg-white/[0.06] animate-shimmer" />
                        <div className="h-3 w-2/3 rounded bg-black/[0.05] dark:bg-white/[0.05] animate-shimmer" />
                      </div>
                    </div>
                  </div>
                )}

                {showReplyRetryNotice && (
                  <div className="flex flex-col items-start" aria-live="polite">
                    <div className="w-full max-w-[86%] sm:max-w-md bg-[#fdfbf7] dark:bg-[#1c1a18] border border-black/[0.08] dark:border-white/[0.08] rounded-xl px-4 py-3 flex items-center justify-between gap-3 text-xs text-[#5e554a] dark:text-[#aaa398]">
                      <span>উত্তর আসতে স্বাভাবিকের চেয়ে বেশি সময় লাগছে। আমাদের সাপোর্ট টিম দেখে উত্তর দেবেন অথবা আবার চেষ্টা করুন।</span>
                      <GlassButton
                        type="button"
                        onClick={() => void handleSendText(lastSentText || lastMessage?.text || '')}
                        className="shrink-0 h-8 px-3 rounded-lg border border-black/[0.1] dark:border-white/[0.1] bg-[#f7f4ee] dark:bg-[#262421] hover:bg-[#efe9df] dark:hover:bg-[#302d29] text-[#9a3412] dark:text-[#fb923c] font-medium cursor-pointer inline-flex items-center gap-1.5"
                       size="sm" material="tinted" tint={0.5}>
                        <RotateCw className="w-3.5 h-3.5" strokeWidth={1.5} />
                        <span>আবার চেষ্টা করুন</span>
                      </GlassButton>
                    </div>
                  </div>
                )}

                {sessionDetail?.status === 'closed' && (
                  <div className="p-4 rounded-xl bg-[#efe9df] dark:bg-[#1c1a18] border border-black/[0.08] dark:border-white/[0.08] flex items-center justify-between gap-4 text-xs">
                    <div className="flex items-center gap-2 text-[#1f1b16] dark:text-[#efe9de] font-medium">
                      <Check className="w-4 h-4 text-[#16a34a] dark:text-[#4cc38a]" strokeWidth={1.5} />
                      <span>পূর্ববর্তী উত্তর সম্পন্ন হয়েছে — নতুন প্রশ্ন থাকলে নিচে লিখুন</span>
                    </div>
                  </div>
                )}
              </div>

              {/* Quick Prompts */}
              {showQuickPrompts && (
                <div className="pt-2 space-y-2">
                  <p className="text-xs text-[#7b7266] dark:text-[#8a847a]">প্রশ্ন বেছে নিন</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {QUICK_PROMPTS.map((prompt) => (
                      <GlassButton
                        key={prompt}
                        type="button"
                        disabled={sending}
                        onClick={() => void handleSendText(prompt)}
                        className="text-left px-3 py-3 rounded-lg bg-[#fdfbf7] dark:bg-[#1c1a18] hover:bg-[#efe9df] dark:hover:bg-[#262421] border border-black/[0.08] dark:border-white/[0.08] text-xs font-medium text-[#1f1b16] dark:text-[#efe9de] transition-colors duration-150 cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c]"
                       material="tinted" tint={0.5}>
                        {prompt}
                      </GlassButton>
                    ))}
                  </div>
                </div>
              )}

              <div ref={messagesEndRef} className="h-2" />
            </>
          )}
        </div>
      </main>

      {/* Bottom Composer */}
      <footer className="shrink-0 bg-[#fdfbf7] dark:bg-[#161513] border-t border-black/[0.08] dark:border-white/[0.08] px-4 sm:px-6 py-3 pb-[calc(env(safe-area-inset-bottom,0px)+12px)]">
        <form onSubmit={handleSubmit} className="max-w-3xl mx-auto space-y-2">
          <div className="flex items-end gap-2 bg-[#f7f4ee] dark:bg-[#1c1a18] border border-black/[0.1] dark:border-white/[0.1] focus-within:border-[#c2410c] dark:focus-within:border-[#fb923c] rounded-xl p-1.5 pl-3 transition-colors duration-150">
            <textarea
              ref={textareaRef}
              rows={1}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={handleKeyDown}
              disabled={loadingSession || !sessionDetail}
              placeholder="প্রশ্ন লিখুন"
              className="flex-1 bg-transparent text-sm text-[#1f1b16] dark:text-[#efe9de] placeholder:text-[#7b7266] dark:placeholder:text-[#8a847a] focus:outline-none resize-none py-2 max-h-32 leading-5"
            />
            <GlassButton
              type="submit"
              disabled={!draft.trim() || sending || loadingSession || !sessionDetail}
              className="h-9 px-4 rounded-lg bg-[#c2410c] hover:bg-[#9a3412] text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors duration-150 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shrink-0 active:scale-[0.98]"
              aria-label="পাঠান"
             material="tinted" tint={0.5}>
              {sending ? (
                <RotateCw className="w-4 h-4 animate-spin" strokeWidth={1.5} />
              ) : (
                <ArrowUp className="w-4 h-4" strokeWidth={1.5} />
              )}
              <span>পাঠান</span>
            </GlassButton>
          </div>
          <div className="flex items-center justify-between text-xs text-[#7b7266] dark:text-[#8a847a] px-1">
            <span className="inline-flex items-center gap-1.5">
              <kbd className="px-1.5 py-0.5 rounded bg-[#efe9df] dark:bg-[#262421] border border-black/[0.08] dark:border-white/[0.08] font-mono text-[11px] text-[#5e554a] dark:text-[#aaa398]">
                Enter
              </kbd>
              <span>পাঠাতে</span>
            </span>
            <Link to="/contact" className="hover:text-[#1f1b16] dark:hover:text-[#efe9de] hover:underline">
              অন্যান্য সাপোর্ট
            </Link>
          </div>
        </form>
      </footer>
    </div>
  );
}
