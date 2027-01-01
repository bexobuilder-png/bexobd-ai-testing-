import { useEffect, useRef, useState, useCallback, useMemo, type FormEvent, type KeyboardEvent } from 'react';
import {
  Search,
  ArrowUp,
  RotateCw,
  Check,
  RotateCcw,
  Trash2,
  ArrowLeft,
  MessageSquare,
  AlertCircle,
  UserCheck,
  UserX,
} from 'lucide-react';
import type {
  AiSupportAudienceCounts,
  AiSupportMessage,
  AiSupportSessionDetail,
  AiSupportSessionSummary,
  AiSupportStatus,
} from '../../types/aiSupport';
import {
  deleteAgentAiSession,
  fetchAgentAiSessionDetail,
  fetchAgentAiSessionsWithCounts,
  formatChatDateTime,
  formatChatTime,
  sendAgentAiReply,
  sendAgentTypingState,
  updateAgentAiSessionStatus,
} from '../../lib/aiSupportService';
import { toBengaliNumber } from '../../data/categoryCatalog';
import { GlassButton } from '@/components/liquid-glass';

const QUICK_REPLIES = [
  {
    label: 'স্বাগত ও সহায়তা',
    text: 'আপনার প্রশ্নের জন্য ধন্যবাদ। কীভাবে সহায়তা করতে পারি, বিস্তারিত জানান।',
  },
  {
    label: 'ডেলিভারি চার্জ',
    text: 'ডেলিভারি চার্জ ঢাকা সিটিতে ৭০ টাকা, সাব-ঢাকা ১০০ টাকা এবং ঢাকার বাইরে ১৩০ টাকা।',
  },
  {
    label: 'কুরিয়ার বুকিং সময়',
    text: 'বিকেল ৩টার মধ্যে কনফার্ম হওয়া অর্ডার একই দিনে কুরিয়ারে বুকিং দেওয়া হয়।',
  },
  {
    label: 'প্রফিট উইথড্র',
    text: 'রিসেলার ড্যাশবোর্ড থেকে অর্ডার করে আপনার প্রফিট বিকাশ, নগদ বা ব্যাংকে উত্তোলন করতে পারবেন।',
  },
];

type FilterTab = 'all' | AiSupportStatus;
type AudienceTab = 'registered' | 'guest';

const FILTER_TABS: Array<{ id: FilterTab; label: string }> = [
  { id: 'all', label: 'সব স্ট্যাটাস' },
  { id: 'ai', label: 'AI সক্রিয়' },
  { id: 'waiting_admin', label: 'অপেক্ষমাণ' },
  { id: 'admin_active', label: 'চলমান' },
  { id: 'closed', label: 'বন্ধ' },
];

function getStatusLabel(status: AiSupportStatus): string {
  switch (status) {
    case 'ai':
      return 'AI সক্রিয়';
    case 'waiting_admin':
      return 'উত্তরের অপেক্ষায়';
    case 'admin_active':
      return 'উত্তর দেওয়া হয়েছে';
    case 'closed':
      return 'বন্ধ';
  }
}

function getStatusTextColor(status: AiSupportStatus): string {
  switch (status) {
    case 'ai':
      return 'text-[#9a3412] dark:text-[#fb923c]';
    case 'waiting_admin':
      return 'text-[#c2410c] dark:text-[#fb923c]';
    case 'admin_active':
      return 'text-[#16a34a] dark:text-[#4cc38a]';
    case 'closed':
      return 'text-[#737373] dark:text-[#85858b]';
  }
}

function sortSessions(list: AiSupportSessionSummary[]): AiSupportSessionSummary[] {
  return [...list].sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  );
}

function upsertSessionSummary(
  list: AiSupportSessionSummary[],
  incoming: AiSupportSessionSummary
): AiSupportSessionSummary[] {
  const idx = list.findIndex((s) => s.id === incoming.id);
  if (idx === -1) return sortSessions([incoming, ...list]);
  const next = [...list];
  next[idx] = incoming;
  return sortSessions(next);
}

function dedupeAppendMessage(list: AiSupportMessage[], incoming: AiSupportMessage): AiSupportMessage[] {
  if (list.some((m) => m.id === incoming.id)) return list;
  return [...list, incoming];
}

export default function SubAdminAiSupportPage() {
  const [sessions, setSessions] = useState<AiSupportSessionSummary[]>([]);
  const [audienceCounts, setAudienceCounts] = useState<AiSupportAudienceCounts | null>(null);
  const [loadingList, setLoadingList] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeDetail, setActiveDetail] = useState<AiSupportSessionDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const [audienceTab, setAudienceTab] = useState<AudienceTab>('registered');
  const [filterTab, setFilterTab] = useState<FilterTab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [draftsBySession, setDraftsBySession] = useState<Record<string, string>>({});
  const [sendingBySession, setSendingBySession] = useState<Record<string, boolean>>({});
  const [errorMsg, setErrorMsg] = useState('');
  const [connectionState, setConnectionState] = useState<'connecting' | 'live' | 'reconnecting'>('connecting');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const selectedIdRef = useRef<string | null>(null);
  const typingTimerRef = useRef<Record<string, number>>({});
  const lastTypingSentRef = useRef<Record<string, boolean>>({});

  selectedIdRef.current = selectedId;

  const loadSessions = useCallback(async () => {
    setErrorMsg('');
    try {
      const result = await fetchAgentAiSessionsWithCounts({ audience: audienceTab });
      setSessions(sortSessions(result.sessions));
      if (result.counts) setAudienceCounts(result.counts);
      setConnectionState('live');
    } catch (err: any) {
      setErrorMsg(err?.message || 'AI সাপোর্ট তালিকা লোড করা যায়নি।');
      setConnectionState('reconnecting');
    } finally {
      setLoadingList(false);
    }
  }, [audienceTab]);

  useEffect(() => {
    void loadSessions();

    let closed = false;

    const pollQueueAndActiveDetail = async () => {
      if (closed) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      try {
        const result = await fetchAgentAiSessionsWithCounts({ audience: audienceTab });
        if (closed) return;
        setSessions(sortSessions(result.sessions));
        if (result.counts) setAudienceCounts(result.counts);
        setLoadingList(false);
        setConnectionState('live');

        const activeId = selectedIdRef.current;
        if (activeId) {
          const detail = await fetchAgentAiSessionDetail(activeId).catch(() => null);
          if (!closed && detail && selectedIdRef.current === activeId) {
            setActiveDetail((prev) => {
              if (!prev || prev.id !== detail.id) return detail;
              const merged = [...prev.messages];
              for (const msg of detail.messages) {
                if (!merged.some((m) => m.id === msg.id)) {
                  merged.push(msg);
                }
              }
              return { ...detail, messages: merged };
            });
          }
        }
      } catch {
        if (!closed) {
          setConnectionState('reconnecting');
        }
      }
    };

    const pollInterval = window.setInterval(() => {
      void pollQueueAndActiveDetail();
    }, 15000);

    const handleFocusOrVisibility = () => {
      if (document.visibilityState === 'visible') {
        void pollQueueAndActiveDetail();
      }
    };
    document.addEventListener('visibilitychange', handleFocusOrVisibility);
    window.addEventListener('focus', handleFocusOrVisibility);

    return () => {
      closed = true;
      window.clearInterval(pollInterval);
      document.removeEventListener('visibilitychange', handleFocusOrVisibility);
      window.removeEventListener('focus', handleFocusOrVisibility);
    };
  }, [loadSessions, audienceTab]);

  const handleSelectSession = useCallback(async (sessionId: string) => {
    setSelectedId(sessionId);
    setConfirmDeleteId(null);
    setLoadingDetail(true);
    setErrorMsg('');
    try {
      const detail = await fetchAgentAiSessionDetail(sessionId);
      setActiveDetail(detail);
      setSessions((prev) =>
        upsertSessionSummary(prev, {
          id: detail.id,
          userId: detail.userId,
          audience: detail.audience,
          serialNumber: detail.serialNumber,
          serialIndex: detail.serialIndex,
          visitorName: detail.visitorName,
          visitorPhone: detail.visitorPhone,
          userEmail: detail.userEmail,
          channelTag: 'Chatbot',
          isNew: detail.isNew,
          status: detail.status,
          unreadByAgent: 0,
          agentTyping: detail.agentTyping,
          assignedAgentName: detail.assignedAgentName,
          lastMessagePreview: detail.lastMessagePreview,
          lastMessageSender: detail.lastMessageSender,
          messageCount: detail.messageCount,
          createdAt: detail.createdAt,
          updatedAt: detail.updatedAt,
          closedAt: detail.closedAt,
        })
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'চ্যাট বিস্তারিত লোড করা যায়নি।');
    } finally {
      setLoadingDetail(false);
    }
  }, []);

  useEffect(() => {
    if (activeDetail?.messages.length) {
      requestAnimationFrame(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
      });
    }
  }, [activeDetail?.id, activeDetail?.messages.length]);

  const emitTypingSignal = useCallback((sessionId: string, hasText: boolean) => {
    const existing = typingTimerRef.current[sessionId];
    if (existing) window.clearTimeout(existing);

    if (!hasText) {
      if (lastTypingSentRef.current[sessionId]) {
        lastTypingSentRef.current[sessionId] = false;
        void sendAgentTypingState(sessionId, false);
      }
      return;
    }

    if (!lastTypingSentRef.current[sessionId]) {
      lastTypingSentRef.current[sessionId] = true;
      void sendAgentTypingState(sessionId, true);
    }

    typingTimerRef.current[sessionId] = window.setTimeout(() => {
      lastTypingSentRef.current[sessionId] = false;
      void sendAgentTypingState(sessionId, false);
    }, 3500);
  }, []);

  const handleDraftChange = (sessionId: string, value: string) => {
    setDraftsBySession((prev) => ({ ...prev, [sessionId]: value }));
    emitTypingSignal(sessionId, value.trim().length > 0);
  };

  const handleSendReply = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!selectedId) return;
    const text = (draftsBySession[selectedId] || '').trim();
    if (!text || sendingBySession[selectedId]) return;

    const targetId = selectedId;
    setSendingBySession((prev) => ({ ...prev, [targetId]: true }));
    setErrorMsg('');

    const existingTimer = typingTimerRef.current[targetId];
    if (existingTimer) window.clearTimeout(existingTimer);
    lastTypingSentRef.current[targetId] = false;

    try {
      const result = await sendAgentAiReply(targetId, text);
      setDraftsBySession((prev) => ({ ...prev, [targetId]: '' }));
      setSessions((prev) => upsertSessionSummary(prev, result.session));
      setActiveDetail((prev) => {
        if (!prev || prev.id !== targetId) return prev;
        return {
          ...prev,
          ...result.session,
          messages: dedupeAppendMessage(prev.messages, result.message),
        };
      });
    } catch (err: any) {
      setErrorMsg(err?.message || 'উত্তর পাঠানো যায়নি।');
    } finally {
      setSendingBySession((prev) => ({ ...prev, [targetId]: false }));
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSendReply();
    }
  };

  const handleToggleStatus = async (session: AiSupportSessionSummary) => {
    const nextStatus = session.status === 'closed' ? 'admin_active' : 'closed';
    setErrorMsg('');
    try {
      const updated = await updateAgentAiSessionStatus(session.id, nextStatus);
      setSessions((prev) => upsertSessionSummary(prev, updated));
      setActiveDetail((prev) =>
        prev && prev.id === updated.id ? { ...prev, ...updated, messages: prev.messages } : prev
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'স্ট্যাটাস আপডেট করা যায়নি।');
    }
  };

  const handleDeleteSession = async (sessionId: string) => {
    setErrorMsg('');
    try {
      await deleteAgentAiSession(sessionId);
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
      if (selectedId === sessionId) {
        setSelectedId(null);
        setActiveDetail(null);
      }
      setConfirmDeleteId(null);
    } catch (err: any) {
      setErrorMsg(err?.message || 'চ্যাট সেশন মুছে ফেলা যায়নি।');
    }
  };

  const registeredCounts = useMemo(() => {
    if (audienceCounts) return audienceCounts.registered;
    return sessions.filter((s) => s.audience === 'registered' || !s.audience).length;
  }, [audienceCounts, sessions]);

  const guestCounts = useMemo(() => {
    if (audienceCounts) return audienceCounts.guest;
    return sessions.filter((s) => s.audience === 'guest').length;
  }, [audienceCounts, sessions]);

  const totalSessionsCount = audienceCounts
    ? audienceCounts.registered + audienceCounts.guest
    : sessions.length;

  const filteredSessions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sessions.filter((s) => {
      const isGuestMatch = audienceTab === 'guest' ? s.audience === 'guest' : (s.audience === 'registered' || !s.audience);
      if (!isGuestMatch) return false;

      if (filterTab === 'ai' && s.status !== 'ai' && !s.isNew) return false;
      if (filterTab !== 'all' && filterTab !== 'ai' && s.status !== filterTab) return false;
      if (!q) return true;
      return (
        s.serialNumber.toLowerCase().includes(q) ||
        s.visitorName.toLowerCase().includes(q) ||
        (s.visitorPhone || '').toLowerCase().includes(q) ||
        (s.userEmail || '').toLowerCase().includes(q) ||
        s.lastMessagePreview.toLowerCase().includes(q)
      );
    });
  }, [sessions, audienceTab, filterTab, searchQuery]);

  const activeDraft = selectedId ? draftsBySession[selectedId] || '' : '';
  const isSendingActive = selectedId ? Boolean(sendingBySession[selectedId]) : false;

  return (
    <div className="space-y-4 pb-8">
      {/* Header Bar */}
      <div className="bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <h1 className="text-lg font-semibold text-[#171717] dark:text-[#ededed] tracking-tight">
            AI Support ডেস্ক
          </h1>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#737373] dark:text-[#85858b] tabular-nums">
            <span>মোট {toBengaliNumber(totalSessionsCount)}</span>
            <span aria-hidden="true">·</span>
            <span>
              {connectionState === 'live'
                ? 'সংযুক্ত'
                : connectionState === 'reconnecting'
                  ? 'পুনঃসংযোগ হচ্ছে'
                  : 'সংযোগ হচ্ছে'}
            </span>
          </div>
        </div>

        <GlassButton
          type="button"
          onClick={() => void loadSessions()}
          disabled={loadingList}
          className="h-9 px-3 bg-[#f4f4f5] dark:bg-[#232325] hover:bg-zinc-200/80 dark:hover:bg-[#2c2c2f] text-[#171717] dark:text-[#ededed] border border-black/[0.08] dark:border-white/[0.08] rounded-lg text-xs font-medium inline-flex items-center justify-center gap-2 cursor-pointer shrink-0 disabled:opacity-50 transition-colors duration-150"
         material="tinted" tint={0.5}>
          <RotateCw
            className={`w-4 h-4 text-[#737373] dark:text-[#85858b] ${loadingList ? 'animate-spin' : ''}`}
            strokeWidth={1.5}
          />
          <span>রিফ্রেশ</span>
        </GlassButton>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 text-[#dc2626] dark:text-[#e5484d] text-xs flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.5} />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Two Main Audience Sections / Tabs */}
      <div className="grid grid-cols-2 gap-3">
        <GlassButton
          type="button"
          onClick={() => {
            setAudienceTab('registered');
            setSelectedId(null);
            setActiveDetail(null);
          }}
          className={`p-4 rounded-xl border text-left transition-colors duration-150 cursor-pointer flex items-center justify-between gap-3 ${
            audienceTab === 'registered'
              ? 'bg-white dark:bg-[#19191b] border-[#c2410c] dark:border-[#fb923c] shadow-sm'
              : 'bg-[#fafafa] dark:bg-[#141415] border-black/[0.08] dark:border-white/[0.08] hover:border-black/20 dark:hover:border-white/20'
          }`}
         material="tinted" tint={0.5}>
          <div className="flex items-center gap-3 min-w-0">
            <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${audienceTab === 'registered' ? 'bg-[#c2410c]/10 text-[#c2410c] dark:text-[#fb923c]' : 'bg-black/[0.05] dark:bg-white/[0.05] text-[#737373] dark:text-[#85858b]'}`}>
              <UserCheck className="w-4 h-4" strokeWidth={1.5} />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-medium text-[#171717] dark:text-[#ededed] truncate">
                Logged-in users (রেজিস্টার্ড)
              </h2>
              <p className="text-xs text-[#737373] dark:text-[#85858b] truncate">
                অ্যাকাউন্টধারী কাস্টমার চ্যাট
              </p>
            </div>
          </div>
          <span className="text-xs font-mono font-medium px-2.5 py-1 rounded-full bg-black/[0.05] dark:bg-white/[0.05] text-[#171717] dark:text-[#ededed] shrink-0 tabular-nums">
            {toBengaliNumber(registeredCounts)}
          </span>
        </GlassButton>

        <GlassButton
          type="button"
          onClick={() => {
            setAudienceTab('guest');
            setSelectedId(null);
            setActiveDetail(null);
          }}
          className={`p-4 rounded-xl border text-left transition-colors duration-150 cursor-pointer flex items-center justify-between gap-3 ${
            audienceTab === 'guest'
              ? 'bg-white dark:bg-[#19191b] border-[#c2410c] dark:border-[#fb923c] shadow-sm'
              : 'bg-[#fafafa] dark:bg-[#141415] border-black/[0.08] dark:border-white/[0.08] hover:border-black/20 dark:hover:border-white/20'
          }`}
         material="tinted" tint={0.5}>
          <div className="flex items-center gap-3 min-w-0">
            <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${audienceTab === 'guest' ? 'bg-[#c2410c]/10 text-[#c2410c] dark:text-[#fb923c]' : 'bg-black/[0.05] dark:bg-white/[0.05] text-[#737373] dark:text-[#85858b]'}`}>
              <UserX className="w-4 h-4" strokeWidth={1.5} />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-medium text-[#171717] dark:text-[#ededed] truncate">
                Guests (গেস্ট চ্যাট)
              </h2>
              <p className="text-xs text-[#737373] dark:text-[#85858b] truncate">
                লগইন ছাড়া ভিজিটর চ্যাট
              </p>
            </div>
          </div>
          <span className="text-xs font-mono font-medium px-2.5 py-1 rounded-full bg-black/[0.05] dark:bg-white/[0.05] text-[#171717] dark:text-[#ededed] shrink-0 tabular-nums">
            {toBengaliNumber(guestCounts)}
          </span>
        </GlassButton>
      </div>

      {/* Split-Pane Queue + Conversation Desk */}
      <div className="bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 min-h-[560px] lg:h-[calc(100vh-270px)] lg:max-h-[720px]">
        {/* Left Queue */}
        <section
          className={`lg:col-span-5 xl:col-span-4 border-b lg:border-b-0 lg:border-r border-black/[0.08] dark:border-white/[0.08] flex flex-col min-h-0 ${
            selectedId ? 'hidden lg:flex' : 'flex'
          }`}
        >
          <div className="p-3 border-b border-black/[0.08] dark:border-white/[0.08] space-y-3 shrink-0">
            <div className="relative">
              <Search
                className="w-4 h-4 text-[#737373] dark:text-[#85858b] absolute left-3 top-1/2 -translate-y-1/2"
                strokeWidth={1.5}
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="খুঁজুন (সিরিয়াল, নাম, ফোন)"
                className="w-full h-9 pl-9 pr-3 bg-[#fafafa] dark:bg-[#141415] border border-black/[0.08] dark:border-white/[0.08] rounded-lg text-xs text-[#171717] dark:text-[#ededed] placeholder:text-[#737373] dark:placeholder:text-[#85858b] focus:outline-none focus:border-[#c2410c] dark:focus:border-[#fb923c] transition-colors duration-150"
              />
            </div>

            <div className="flex items-center gap-1 p-1 bg-[#f4f4f5] dark:bg-[#141415] rounded-lg overflow-x-auto no-scrollbar">
              {FILTER_TABS.map((tab) => {
                const isActive = filterTab === tab.id;
                return (
                  <GlassButton
                    key={tab.id}
                    type="button"
                    onClick={() => setFilterTab(tab.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors duration-150 cursor-pointer ${
                      isActive
                        ? 'bg-white dark:bg-[#232325] text-[#171717] dark:text-[#ededed] shadow-[0_1px_2px_rgba(0,0,0,0.05)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                        : 'text-[#525252] dark:text-[#a1a1a6] hover:text-[#171717] dark:hover:text-[#ededed]'
                    }`}
                   material="tinted" tint={0.5}>
                    {tab.label}
                  </GlassButton>
                );
              })}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto custom-scrollbar divide-y divide-black/[0.06] dark:divide-white/[0.06]">
            {loadingList ? (
              <div className="p-4 space-y-3" aria-busy="true">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="space-y-2 py-2">
                    <div className="h-3.5 w-28 rounded bg-black/[0.08] dark:bg-white/[0.08] animate-shimmer" />
                    <div className="h-3 w-full rounded bg-black/[0.05] dark:bg-white/[0.05] animate-shimmer" />
                  </div>
                ))}
              </div>
            ) : filteredSessions.length === 0 ? (
              <div className="p-8 text-center space-y-2 text-[#737373] dark:text-[#85858b]">
                <MessageSquare className="w-4 h-4 mx-auto" strokeWidth={1.5} />
                <p className="text-xs font-medium text-[#171717] dark:text-[#ededed]">
                  {audienceTab === 'guest' ? 'কোনো গেস্ট চ্যাট নেই' : 'কোনো রেজিস্টার্ড চ্যাট নেই'}
                </p>
                <p className="text-xs leading-5">
                  এই সেকশনে বর্তমানে কোনো সক্রিয় চ্যাট নেই।
                </p>
              </div>
            ) : (
              filteredSessions.map((item) => {
                const isSelected = selectedId === item.id;
                const hasDraft = Boolean((draftsBySession[item.id] || '').trim());
                const displayTitle = item.audience === 'guest' ? `Guest · #${item.serialNumber}` : (item.visitorName || item.userEmail || `#${item.serialNumber}`);

                return (
                  <GlassButton
                    key={item.id}
                    type="button"
                    onClick={() => void handleSelectSession(item.id)}
                    className={`w-full text-left px-4 py-3 transition-colors duration-150 cursor-pointer space-y-1 ${
                      isSelected
                        ? 'bg-[#f4f4f5] dark:bg-[#232325] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                        : 'hover:bg-[#fafafa] dark:hover:bg-[#1f1f22]'
                    }`}
                   material="tinted" tint={0.5}>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono tabular-nums font-medium text-[#171717] dark:text-[#ededed] shrink-0">
                          #{item.serialNumber}
                        </span>
                        <span aria-hidden="true" className="text-[#737373] dark:text-[#85858b]">·</span>
                        <span className="text-[#525252] dark:text-[#a1a1a6] truncate">
                          {item.audience === 'guest' ? 'Guest' : 'Registered'}
                        </span>
                        {item.isNew && (
                          <>
                            <span aria-hidden="true" className="text-[#737373] dark:text-[#85858b]">·</span>
                            <span className="text-[#c2410c] dark:text-[#fb923c] font-medium shrink-0">
                              New
                            </span>
                          </>
                        )}
                      </div>
                      <span className="text-[#737373] dark:text-[#85858b] tabular-nums shrink-0">
                        {formatChatTime(item.updatedAt)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-[#171717] dark:text-[#ededed] truncate">
                        {displayTitle}
                        {item.visitorPhone ? ` · ${item.visitorPhone}` : ''}
                      </span>
                      {item.unreadByAgent > 0 && (
                        <span className="text-xs font-mono tabular-nums font-medium text-[#c2410c] dark:text-[#fb923c] shrink-0">
                          {toBengaliNumber(item.unreadByAgent)} নতুন
                        </span>
                      )}
                    </div>

                    <p className="text-xs text-[#525252] dark:text-[#a1a1a6] truncate">
                      {item.lastMessagePreview || 'নতুন চ্যাটবট সেশন'}
                    </p>

                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className={`font-medium ${getStatusTextColor(item.status)}`}>
                        {getStatusLabel(item.status)}
                      </span>
                      {hasDraft && (
                        <span className="text-[#737373] dark:text-[#85858b]">ড্রাফট</span>
                      )}
                    </div>
                  </GlassButton>
                );
              })
            )}
          </div>
        </section>

        {/* Right Conversation & Reply Composer */}
        <section
          className={`lg:col-span-7 xl:col-span-8 flex flex-col min-h-0 bg-[#fafafa] dark:bg-[#141415] ${
            !selectedId ? 'hidden lg:flex' : 'flex'
          }`}
        >
          {!selectedId ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-2 text-[#737373] dark:text-[#85858b]">
              <MessageSquare className="w-4 h-4" strokeWidth={1.5} />
              <h2 className="text-sm font-medium text-[#171717] dark:text-[#ededed]">
                সেশন নির্বাচন করুন
              </h2>
              <p className="text-xs max-w-sm leading-5">
                বাম পাশের তালিকা থেকে যেকোনো সিরিয়াল নম্বর নির্বাচন করে সরাসরি উত্তর দিন।
              </p>
            </div>
          ) : loadingDetail && (!activeDetail || activeDetail.id !== selectedId) ? (
            <div className="flex-1 p-6 space-y-4" aria-busy="true">
              <div className="h-5 w-48 rounded bg-black/[0.08] dark:bg-white/[0.08] animate-shimmer" />
              <div className="h-16 w-3/4 rounded-xl bg-black/[0.06] dark:bg-white/[0.06] animate-shimmer" />
              <div className="h-16 w-2/3 rounded-xl bg-black/[0.05] dark:bg-white/[0.05] animate-shimmer ml-auto" />
            </div>
          ) : activeDetail ? (
            <>
              {/* Active Header */}
              <div className="shrink-0 bg-white dark:bg-[#19191b] border-b border-black/[0.08] dark:border-white/[0.08] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <GlassButton
                    type="button"
                    onClick={() => setSelectedId(null)}
                    className="lg:hidden w-8 h-8 rounded-lg border border-black/[0.08] dark:border-white/[0.08] flex items-center justify-center text-[#525252] dark:text-[#a1a1a6] cursor-pointer shrink-0"
                    aria-label="তালিকায় ফিরে যান"
                   size="sm" tint={0.5}>
                    <ArrowLeft className="w-4 h-4" strokeWidth={1.5} />
                  </GlassButton>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-sm font-medium text-[#171717] dark:text-[#ededed]">
                      <span className="font-mono tabular-nums text-[#c2410c] dark:text-[#fb923c]">
                        #{activeDetail.serialNumber}
                      </span>
                      <span aria-hidden="true" className="text-[#737373] dark:text-[#85858b]">·</span>
                      <span className="truncate">{activeDetail.visitorName}</span>
                      <span className="text-xs px-2 py-0.5 rounded bg-black/[0.05] dark:bg-white/[0.05] text-[#737373] dark:text-[#85858b]">
                        {activeDetail.audience === 'guest' ? 'Guest' : 'Registered'}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 text-xs text-[#737373] dark:text-[#85858b] mt-0.5 tabular-nums">
                      <span className={getStatusTextColor(activeDetail.status)}>
                        {getStatusLabel(activeDetail.status)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>শুরু {formatChatDateTime(activeDetail.createdAt)}</span>
                      {activeDetail.visitorPhone && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{activeDetail.visitorPhone}</span>
                        </>
                      )}
                      {activeDetail.userEmail && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{activeDetail.userEmail}</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <GlassButton
                    type="button"
                    onClick={() => void handleToggleStatus(activeDetail)}
                    className="h-8 px-3 rounded-lg border border-black/[0.08] dark:border-white/[0.08] bg-[#f4f4f5] dark:bg-[#232325] hover:bg-zinc-200/80 dark:hover:bg-[#2c2c2f] text-xs font-medium text-[#171717] dark:text-[#ededed] inline-flex items-center gap-2 cursor-pointer whitespace-nowrap transition-colors duration-150"
                   size="sm" material="tinted" tint={0.5}>
                    {activeDetail.status === 'closed' ? (
                      <>
                        <RotateCcw className="w-4 h-4 text-[#737373] dark:text-[#85858b]" strokeWidth={1.5} />
                        <span>পুনরায় চালু</span>
                      </>
                    ) : (
                      <>
                        <Check className="w-4 h-4 text-[#737373] dark:text-[#85858b]" strokeWidth={1.5} />
                        <span>বন্ধ করুন</span>
                      </>
                    )}
                  </GlassButton>

                  {confirmDeleteId === activeDetail.id ? (
                    <div className="flex items-center gap-2">
                      <GlassButton
                        type="button"
                        onClick={() => void handleDeleteSession(activeDetail.id)}
                        className="h-8 px-3 rounded-lg bg-[#dc2626] hover:bg-red-700 text-white text-xs font-medium cursor-pointer whitespace-nowrap transition-colors duration-150"
                       size="sm" material="tinted" tint={0.5}>
                        নিশ্চিত মুছুন
                      </GlassButton>
                      <GlassButton
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="h-8 px-2 rounded-lg border border-black/[0.08] dark:border-white/[0.08] text-xs text-[#525252] dark:text-[#a1a1a6] cursor-pointer"
                       size="sm" tint={0.5}>
                        বাতিল
                      </GlassButton>
                    </div>
                  ) : (
                    <GlassButton
                      type="button"
                      onClick={() => setConfirmDeleteId(activeDetail.id)}
                      className="h-8 w-8 rounded-lg border border-black/[0.08] dark:border-white/[0.08] text-[#737373] dark:text-[#85858b] hover:text-[#dc2626] dark:hover:text-[#e5484d] flex items-center justify-center cursor-pointer shrink-0 transition-colors duration-150"
                      aria-label="সেশন মুছুন"
                     size="sm" tint={0.5}>
                      <Trash2 className="w-4 h-4" strokeWidth={1.5} />
                    </GlassButton>
                  )}
                </div>
              </div>

              {/* Conversation Thread */}
              <div className="flex-1 overflow-y-auto custom-scrollbar p-4 sm:p-5 space-y-3">
                {activeDetail.messages.map((msg) => {
                  const isCustomer = msg.sender === 'customer';
                  const isSystem = msg.sender === 'system';
                  const isAi = msg.sender === 'ai';

                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${isCustomer ? 'items-start' : 'items-end'}`}
                    >
                      <div
                        className={`max-w-[85%] sm:max-w-[75%] rounded-xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap break-words border ${
                          isCustomer
                            ? 'bg-white dark:bg-[#19191b] border-black/[0.08] dark:border-white/[0.08] text-[#171717] dark:text-[#ededed]'
                            : isSystem
                              ? 'bg-[#f4f4f5] dark:bg-[#19191b] border-black/[0.08] dark:border-white/[0.08] text-[#525252] dark:text-[#a1a1a6]'
                              : 'bg-[#f4f4f5] dark:bg-[#232325] border-black/[0.08] dark:border-white/[0.08] text-[#171717] dark:text-[#ededed]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-4 mb-1 text-xs">
                          <span
                            className={`font-medium ${
                              isCustomer
                                ? 'text-[#c2410c] dark:text-[#fb923c]'
                                : isSystem
                                  ? 'text-[#737373] dark:text-[#85858b]'
                                  : isAi
                                    ? 'text-[#9a3412] dark:text-[#fb923c]'
                                    : 'text-[#171717] dark:text-[#ededed]'
                            }`}
                          >
                            {isCustomer
                              ? `${activeDetail.visitorName} (#${activeDetail.serialNumber})`
                              : isSystem
                                ? 'স্বাগত বার্তা'
                                : isAi
                                  ? 'BexoBD AI'
                                  : 'সাপোর্ট উত্তর'}
                          </span>
                          <span className="text-[#737373] dark:text-[#85858b] tabular-nums">
                            {formatChatTime(msg.createdAt)}
                          </span>
                        </div>
                        <p>{msg.text}</p>
                      </div>
                    </div>
                  );
                })}
                <div ref={messagesEndRef} />
              </div>

              {/* Templates + Reply Composer */}
              <div className="shrink-0 bg-white dark:bg-[#19191b] border-t border-black/[0.08] dark:border-white/[0.08] p-4 space-y-3">
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
                  {QUICK_REPLIES.map((tpl) => (
                    <GlassButton
                      key={tpl.label}
                      type="button"
                      onClick={() => handleDraftChange(activeDetail.id, tpl.text)}
                      className="px-3 py-1.5 rounded-lg border border-black/[0.08] dark:border-white/[0.08] bg-[#fafafa] dark:bg-[#232325] hover:border-[#c2410c] dark:hover:border-[#fb923c] text-xs font-medium text-[#525252] dark:text-[#a1a1a6] hover:text-[#171717] dark:hover:text-[#ededed] whitespace-nowrap shrink-0 cursor-pointer transition-colors duration-150"
                     material="tinted" tint={0.5}>
                      {tpl.label}
                    </GlassButton>
                  ))}
                </div>

                <form onSubmit={handleSendReply} className="flex items-end gap-2">
                  <textarea
                    rows={2}
                    value={activeDraft}
                    onChange={(e) => handleDraftChange(activeDetail.id, e.target.value)}
                    onKeyDown={handleKeyDown}
                    placeholder={`#${activeDetail.serialNumber} এর উত্তর লিখুন`}
                    className="flex-1 bg-[#fafafa] dark:bg-[#141415] border border-black/[0.1] dark:border-white/[0.1] focus:border-[#c2410c] dark:focus:border-[#fb923c] rounded-lg px-3 py-2 text-sm text-[#171717] dark:text-[#ededed] placeholder:text-[#737373] dark:placeholder:text-[#85858b] focus:outline-none resize-none leading-5 transition-colors duration-150"
                  />
                  <GlassButton
                    type="submit"
                    disabled={!activeDraft.trim() || isSendingActive}
                    className="h-10 px-4 rounded-lg bg-[#171717] dark:bg-[#ededed] hover:bg-black dark:hover:bg-white text-white dark:text-[#141415] text-xs font-medium inline-flex items-center justify-center gap-2 transition-colors duration-150 cursor-pointer disabled:opacity-40 shrink-0 active:scale-[0.98]"
                   material="tinted" tint={0.5}>
                    {isSendingActive ? (
                      <RotateCw className="w-4 h-4 animate-spin" strokeWidth={1.5} />
                    ) : (
                      <ArrowUp className="w-4 h-4" strokeWidth={1.5} />
                    )}
                    <span>পাঠান</span>
                  </GlassButton>
                </form>
              </div>
            </>
          ) : null}
        </section>
      </div>
    </div>
  );
}
