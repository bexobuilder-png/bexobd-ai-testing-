import { useState, useEffect, useRef, type FormEvent } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { checkIsAdmin } from '../../lib/authUtils';
import {
  MessageSquareCode,
  Send,
  Search,
  RefreshCw,
  Phone,
  Clock,
  CheckCircle2,
  AlertCircle,
  ArrowLeft,
  ExternalLink,
  Paperclip,
  FileText,
  X,
  Package,
  MessageCircle,
  ShieldCheck,
  Inbox,
} from 'lucide-react';
import {
  parseMessageContent,
  serializeMessage,
  isSafeAttachmentUrl,
  extractOrderNumberFromSubject,
  formatRelativeDateBangla,
  PRIORITY_CONFIG,
  STATUS_CONFIG,
  TicketAttachment,
  TicketPriority,
  TicketStatus,
} from '../../lib/supportTicketService';
import { toBengaliNumber } from '../../data/categoryCatalog';
import SupportImageLightbox from '../../components/support/SupportImageLightbox';
import { compressImageToBlob } from '../../lib/imageOptimizer';
import { uploadToSiteAssets } from '../../lib/storageService';
import { GlassButton } from '@/components/liquid-glass';

interface AdminSupportTicket {
  id: string;
  user_id: string;
  ticketNumber: string;
  subject: string;
  category: string;
  orderNumber: string | null;
  priority: TicketPriority;
  status: TicketStatus;
  lastUpdated: string;
  created_at: string;
  updated_at_raw: string;
  user?: {
    name: string;
    email: string;
    phone: string;
    whatsapp?: string;
    business?: string;
  };
  messages: {
    id?: string;
    sender: 'user' | 'support';
    text: string;
    attachment?: TicketAttachment | null;
    time: string;
    rawTime: string;
  }[];
}

const adminQuickReplies = [
  'ধন্যবাদ! আমরা বিষয়টি দ্রুত চেক করে আপনাকে আপডেট জানাচ্ছি।',
  'কুরিয়ার হাবে জরুরি রিকোয়েস্ট পাঠানো হয়েছে, দ্রুত ডেলিভারির ব্যবস্থা করা হচ্ছে।',
  'আপনার উইথড্রয়াল পেমেন্ট রিকোয়েস্ট যাচাই করে প্রসেস করা হয়েছে।',
  'আপনার সমস্যার সমাধান সম্পন্ন হয়েছে। আর কোনো প্রশ্ন থাকলে নির্দ্বিধায় জানান!',
  'অনুগ্রহ করে কাস্টমারের বিকল্প ফোন নম্বর বা সঠিক ঠিকানাটি প্রদান করুন।',
];

export default function AdminSupportTicketsPage() {
  const [searchParams] = useSearchParams();
  const [tickets, setTickets] = useState<AdminSupportTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const { user, profile } = useAuth();
  const isMainAdmin = checkIsAdmin(user, profile);

  const [selectedTicket, setSelectedTicket] = useState<AdminSupportTicket | null>(null);
  const [replyText, setReplyText] = useState('');
  const [pendingAttachment, setPendingAttachment] = useState<TicketAttachment | null>(null);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'needs_reply' | 'open' | 'in_progress' | 'resolved' | 'closed'
  >('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [mobileView, setMobileView] = useState<'list' | 'chat'>('list');
  const [lightboxImage, setLightboxImage] = useState<{ url: string; name: string } | null>(null);

  const chatBottomRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const statusParam = searchParams.get('status')?.toLowerCase();
    if (statusParam === 'pending') {
      setStatusFilter('needs_reply');
    } else if (
      statusParam === 'open' ||
      statusParam === 'in_progress' ||
      statusParam === 'resolved' ||
      statusParam === 'closed' ||
      statusParam === 'needs_reply' ||
      statusParam === 'all'
    ) {
      setStatusFilter(statusParam);
    }
  }, [searchParams]);

  useEffect(() => {
    const ticketParam = searchParams.get('ticket');
    if (ticketParam && tickets.length > 0) {
      const matched = tickets.find(
        (t) =>
          t.id === ticketParam ||
          t.ticketNumber.toLowerCase() === ticketParam.toLowerCase()
      );
      if (matched) {
        setSelectedTicket(matched);
        setMobileView('chat');
      }
    }
  }, [searchParams, tickets]);

  const scrollToBottom = () => {
    chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [selectedTicket?.messages, pendingAttachment]);

  const safeLower = (value: unknown): string => (typeof value === 'string' ? value.toLowerCase() : '');

  const formatDateTimeSafe = (raw: unknown): string => {
    try {
      const d = new Date(String(raw || ''));
      if (Number.isNaN(d.getTime())) return 'তথ্য নেই';
      return d.toLocaleString('bn-BD', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return 'তথ্য নেই';
    }
  };

  const formatTimeSafe = (raw: unknown): string => {
    try {
      const d = new Date(String(raw || ''));
      if (Number.isNaN(d.getTime())) return 'এইমাত্র';
      return d.toLocaleTimeString('bn-BD', {
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return 'এইমাত্র';
    }
  };

  const fetchTickets = async (quiet = false) => {
    if (!quiet) setLoading(true);
    setFetchError(null);
    try {
      let ticketsData: any[] | null = null;
      let ticketsError: any = null;

      const embedRes = await supabase
        .from('support_tickets')
        .select('id, user_id, ticket_number, subject, category, priority, status, created_at, updated_at, support_messages(id, sender, message, created_at)')
        .order('updated_at', { ascending: false })
        .limit(40);

      if (!embedRes.error && Array.isArray(embedRes.data)) {
        ticketsData = embedRes.data;
      } else {
        // Fallback: fetch tickets and messages separately if FK relationship embed fails
        const flatRes = await supabase
          .from('support_tickets')
          .select('id, user_id, ticket_number, subject, category, priority, status, created_at, updated_at')
          .order('updated_at', { ascending: false })
          .limit(40);

        if (flatRes.error) {
          ticketsError = flatRes.error;
        } else if (Array.isArray(flatRes.data)) {
          const ticketIds = flatRes.data.map((t: any) => t?.id).filter(Boolean);
          const msgsByTicket = new Map<string, any[]>();
          if (ticketIds.length > 0) {
            const msgRes = await supabase
              .from('support_messages')
              .select('id, ticket_id, sender, message, created_at')
              .in('ticket_id', ticketIds);
            if (!msgRes.error && Array.isArray(msgRes.data)) {
              for (const m of msgRes.data) {
                const key = String(m?.ticket_id || '');
                if (!key) continue;
                const list = msgsByTicket.get(key) || [];
                list.push(m);
                msgsByTicket.set(key, list);
              }
            }
          }
          ticketsData = flatRes.data.map((t: any) => ({
            ...t,
            support_messages: msgsByTicket.get(String(t?.id || '')) || [],
          }));
        }
      }

      if (ticketsError) throw ticketsError;

      if (Array.isArray(ticketsData)) {
        const userIds = [...new Set(ticketsData.map((t) => t?.user_id).filter(Boolean))];
        let profileMap = new Map<string, any>();

        if (userIds.length > 0) {
          const { data: profilesData } = await supabase
            .from('profiles')
            .select('id, personal_name, business_name, email, mobile_number, whatsapp_number')
            .in('id', userIds);

          profileMap = new Map((profilesData || []).map((p) => [p.id, p]));
        }

        const formatted: AdminSupportTicket[] = ticketsData
          .filter((t) => Boolean(t && t.id))
          .map((t) => {
            const idStr = String(t.id);
            const userProf = profileMap.get(t.user_id);
            const rawMsgs = Array.isArray(t.support_messages) ? t.support_messages : [];
            const sortedMsgs = [...rawMsgs].sort(
              (a: any, b: any) =>
                (new Date(a?.created_at || 0).getTime() || 0) -
                (new Date(b?.created_at || 0).getTime() || 0)
            );
            const safeCreatedRaw = t.updated_at || t.created_at || new Date().toISOString();

            return {
              id: idStr,
              user_id: String(t.user_id || ''),
              ticketNumber:
                typeof t.ticket_number === 'string' && t.ticket_number.trim()
                  ? t.ticket_number
                  : `TCK-${idStr.slice(0, 4).toUpperCase()}`,
              subject:
                typeof t.subject === 'string' && t.subject.trim()
                  ? t.subject
                  : 'সাপোর্ট রিকোয়েস্ট',
              category:
                typeof t.category === 'string' && t.category.trim()
                  ? t.category
                  : 'অন্যান্য',
              orderNumber: extractOrderNumberFromSubject(typeof t.subject === 'string' ? t.subject : null),
              priority: (t.priority && t.priority in PRIORITY_CONFIG ? t.priority : 'medium') as TicketPriority,
              status: (t.status && t.status in STATUS_CONFIG ? t.status : 'open') as TicketStatus,
              created_at: formatDateTimeSafe(t.created_at),
              lastUpdated: formatRelativeDateBangla(safeCreatedRaw),
              updated_at_raw: String(safeCreatedRaw),
              user: userProf
                ? {
                    name: String(userProf.personal_name || userProf.business_name || 'রিসেলার'),
                    email: String(userProf.email || 'তথ্য নেই'),
                    phone: String(userProf.mobile_number || userProf.whatsapp_number || ''),
                    whatsapp: String(userProf.whatsapp_number || userProf.mobile_number || ''),
                    business: String(userProf.business_name || ''),
                  }
                : {
                    name: 'রিসেলার',
                    email: 'তথ্য নেই',
                    phone: '',
                  },
              messages: sortedMsgs.map((m: any) => {
                const parsed = parseMessageContent(m?.message);
                return {
                  id: m?.id ? String(m.id) : undefined,
                  sender: m?.sender === 'support' ? 'support' : 'user',
                  text: parsed.text,
                  attachment: parsed.attachment || null,
                  time: formatTimeSafe(m?.created_at),
                  rawTime: String(m?.created_at || ''),
                };
              }),
            };
          });

        setTickets(formatted);

        setSelectedTicket((prev) => {
          if (!prev) return formatted[0] || null;
          const matched = formatted.find((t) => t.id === prev.id);
          return matched || formatted[0] || null;
        });
      }
    } catch (err: any) {
      console.error('Error fetching admin tickets:', err);
      setFetchError(
        err?.message
          ? `টিকেট তালিকা লোড করতে সমস্যা হয়েছে: ${err.message}`
          : 'টিকেট তালিকা লোড করতে সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।'
      );
    } finally {
      if (!quiet) setLoading(false);
    }
  };

  useEffect(() => {
    fetchTickets();

    const channel = supabase
      .channel('admin_support_realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'support_tickets' },
        () => {
          fetchTickets(true);
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'support_messages' },
        () => {
          fetchTickets(true);
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  const handleSelectTicket = (t: AdminSupportTicket) => {
    setSelectedTicket(t);
    setActionError(null);
    setMobileView('chat');
  };

  const handleAttachmentPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    setAttachmentError(null);
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      setAttachmentError('ফাইলের সাইজ সর্বোচ্চ ৫ মেগাবাইট (5MB) হতে পারবে।');
      return;
    }

    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/jpg', 'application/pdf'];
    if (!allowed.includes(file.type)) {
      setAttachmentError('শুধুমাত্র JPG, PNG, WEBP ছবি অথবা PDF আপলোড করা যাবে।');
      return;
    }

    try {
      const payloadBlob = file.type === 'application/pdf'
        ? file
        : await compressImageToBlob(file, 800, 800, 0.78, 95 * 1024);
      const uploadRes = await uploadToSiteAssets(payloadBlob, 'support');
      if (!uploadRes.url) {
        setAttachmentError(uploadRes.error || 'স্টোরেজে ফাইল আপলোড ব্যর্থ হয়েছে।');
        return;
      }
      setPendingAttachment({
        name: file.name,
        url: uploadRes.url,
        type: file.type,
        size: payloadBlob.size || file.size,
      });
    } catch {
      setAttachmentError('ফাইল আপলোড করতে সমস্যা হয়েছে।');
    } finally {
      e.target.value = '';
    }
  };

  const handleRemovePendingAttachment = () => {
    setPendingAttachment(null);
    setAttachmentError(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleSendReply = async (e: FormEvent) => {
    e.preventDefault();
    if ((!replyText.trim() && !pendingAttachment) || !selectedTicket || !profile) return;

    const messageText = replyText.trim() || 'সংযুক্তি পাঠানো হয়েছে।';
    const attachToSend = pendingAttachment;
    const serialized = serializeMessage(messageText, attachToSend);

    setActionError(null);
    setReplyText('');
    setPendingAttachment(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    setIsSending(true);

    try {
      const now = new Date().toLocaleTimeString('bn-BD', {
        hour: '2-digit',
        minute: '2-digit',
      });

      const newMsg = {
        sender: 'support' as const,
        text: messageText,
        attachment: attachToSend,
        time: now,
        rawTime: new Date().toISOString(),
      };

      setSelectedTicket((prev) => {
        if (!prev) return null;
        return {
          ...prev,
          messages: [...prev.messages, newMsg],
          lastUpdated: 'এইমাত্র',
        };
      });

      const { error } = await supabase.from('support_messages').insert({
        ticket_id: selectedTicket.id,
        user_id: profile.id,
        sender: 'support',
        message: serialized,
      });

      if (error) throw error;

      await supabase
        .from('support_tickets')
        .update({
          updated_at: new Date().toISOString(),
          status:
            selectedTicket.status === 'open' ? 'in_progress' : selectedTicket.status,
        })
        .eq('id', selectedTicket.id);

      await fetchTickets(true);
    } catch (err) {
      console.error('Exception sending message:', err);
      setReplyText(messageText === 'সংযুক্তি পাঠানো হয়েছে।' ? '' : messageText);
      setPendingAttachment(attachToSend);
      setActionError('রিপ্লাই পাঠানো যায়নি। অনুগ্রহ করে পুনরায় চেষ্টা করুন।');
    } finally {
      setIsSending(false);
    }
  };

  const handleStatusChange = async (newStatus: TicketStatus) => {
    if (!selectedTicket) return;
    setActionError(null);
    const prevStatus = selectedTicket.status;
    try {
      setSelectedTicket((prev) => (prev ? { ...prev, status: newStatus } : null));
      setTickets((prev) =>
        prev.map((t) =>
          t.id === selectedTicket.id ? { ...t, status: newStatus } : t
        )
      );

      const { error } = await supabase
        .from('support_tickets')
        .update({
          status: newStatus,
          updated_at: new Date().toISOString(),
        })
        .eq('id', selectedTicket.id);

      if (error) throw error;
      await fetchTickets(true);
    } catch (err) {
      console.error('Exception updating status:', err);
      setSelectedTicket((prev) => (prev ? { ...prev, status: prevStatus } : null));
      setActionError('স্ট্যাটাস আপডেট করা যায়নি।');
    }
  };

  const isAwaitingReply = (t: AdminSupportTicket) => {
    if (t.status === 'resolved' || t.status === 'closed') return false;
    const msgs = Array.isArray(t.messages) ? t.messages : [];
    if (msgs.length === 0) return true;
    const lastMsg = msgs[msgs.length - 1];
    return lastMsg?.sender === 'user';
  };

  const awaitingCount = tickets.filter(isAwaitingReply).length;
  const inProgressCount = tickets.filter((t) => t.status === 'in_progress').length;
  const resolvedCount = tickets.filter(
    (t) => t.status === 'resolved' || t.status === 'closed'
  ).length;

  const filteredTickets = tickets.filter((t) => {
    const q = safeLower(searchQuery);
    const msgs = Array.isArray(t.messages) ? t.messages : [];
    const matchSearch =
      !q ||
      safeLower(t.ticketNumber).includes(q) ||
      safeLower(t.subject).includes(q) ||
      safeLower(t.category).includes(q) ||
      safeLower(t.orderNumber).includes(q) ||
      safeLower(t.user?.name).includes(q) ||
      safeLower(t.user?.business).includes(q) ||
      safeLower(t.user?.phone).includes(q) ||
      msgs.some((m) => safeLower(m?.text).includes(q));

    if (!matchSearch) return false;
    if (statusFilter === 'needs_reply') return isAwaitingReply(t);
    if (statusFilter !== 'all' && t.status !== statusFilter) return false;
    return true;
  });

  const buildWhatsappUrl = (phone?: string) => {
    if (!phone) return null;
    const clean = phone.replace(/\D/g, '');
    if (!clean) return null;
    const full = clean.startsWith('88') ? clean : `88${clean}`;
    return `https://wa.me/${full}`;
  };

  return (
    <div className={mobileView === 'chat' && selectedTicket ? 'space-y-0 lg:space-y-5 pb-0 lg:pb-12 min-w-0' : 'space-y-3 sm:space-y-5 pb-4 lg:pb-12 min-w-0'}>
      {/* Header */}
      <div className={`bexo-admin-surface ${mobileView === 'chat' && selectedTicket ? 'hidden lg:flex' : 'flex'} flex-col md:flex-row md:items-center justify-between gap-3 sm:gap-4 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 p-3.5 sm:p-5 rounded-xl`}>
        <div className="flex items-center gap-3.5">
          <div className="bexo-admin-icon-badge w-10 h-10 rounded-[10px] bg-blue-50 dark:bg-blue-950/50 border border-blue-200/80 dark:border-blue-900/60 text-[#104b98] dark:text-blue-400 flex items-center justify-center shrink-0">
            <MessageSquareCode className="w-5 h-5" strokeWidth={1.5} />
          </div>
          <div>
            <h2 className="text-lg font-bold text-zinc-900 dark:text-zinc-100 tracking-tight">
              সাপোর্ট টিকেট ও হেল্পডেস্ক কন্ট্রোল
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              রিসেলারদের প্রেরিত সকল টিকেট, সংযুক্ত অর্ডার ও ফাইল যাচাই করে সরাসরি রিপ্লাই দিন।
            </p>
          </div>
        </div>

        <GlassButton
          type="button"
          onClick={() => fetchTickets()}
          disabled={loading}
          className="bexo-admin-btn-primary h-9 px-3.5 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 rounded-[10px] transition-colors cursor-pointer flex items-center gap-2 text-xs font-medium shrink-0 self-start md:self-auto"
         material="tinted" tint={0.5}>
          <RefreshCw
            className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`}
            strokeWidth={1.5}
          />
          <span>রিফ্রেশ</span>
        </GlassButton>
      </div>

      {/* Fetch Error Banner (prevents silent zero counts on RLS/DB error) */}
      {fetchError && (
        <div className="bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-300 rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" strokeWidth={1.5} />
            <span className="break-words">{fetchError}</span>
          </div>
          <GlassButton
            type="button"
            onClick={() => fetchTickets()}
            className="px-3 py-1.5 rounded-[8px] bg-white dark:bg-zinc-900 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 font-medium hover:bg-rose-100/60 dark:hover:bg-rose-900/40 shrink-0 cursor-pointer"
           material="tinted" tint={0.5}>
            পুনরায় চেষ্টা করুন
          </GlassButton>
        </div>
      )}

      {/* 4-Card Admin KPI Summary Strip */}
      <div className={`${mobileView === 'chat' && selectedTicket ? 'hidden lg:grid' : 'grid'} grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3`}>
        {[
          {
            key: 'all' as const,
            label: 'মোট টিকেট',
            count: tickets.length,
            icon: Inbox,
            color: 'bexo-admin-icon-badge text-[#104b98] dark:text-blue-400 bg-blue-50 dark:bg-blue-950/50 border-blue-200/80 dark:border-blue-900/60',
            activeRing: 'border-[#104b98] dark:border-blue-500 ring-1 ring-[#104b98]/20',
          },
          {
            key: 'needs_reply' as const,
            label: 'রিপ্লাই বাকি',
            count: awaitingCount,
            icon: AlertCircle,
            color: 'text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/50 border-rose-200/80 dark:border-rose-900/60',
            activeRing: 'border-rose-600 dark:border-rose-500 ring-1 ring-rose-600/20',
          },
          {
            key: 'in_progress' as const,
            label: 'চলমান টিকেট',
            count: inProgressCount,
            icon: Clock,
            color: 'text-[#c2410c] dark:text-orange-400 bg-orange-50 dark:bg-orange-950/50 border-orange-200/80 dark:border-orange-900/60',
            activeRing: 'border-[#c2410c] dark:border-orange-500 ring-1 ring-[#c2410c]/20',
          },
          {
            key: 'resolved' as const,
            label: 'সমাধানকৃত',
            count: resolvedCount,
            icon: CheckCircle2,
            color: 'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200/80 dark:border-emerald-900/60',
            activeRing: 'border-emerald-600 dark:border-emerald-500 ring-1 ring-emerald-600/20',
          },
        ].map((kpi) => {
          const Icon = kpi.icon;
          const active = statusFilter === kpi.key;
          return (
            <GlassButton
              key={kpi.key}
              type="button"
              onClick={() => setStatusFilter(kpi.key)}
              className={`bexo-admin-surface bg-white dark:bg-[#111113] border rounded-xl p-4 text-left transition-colors cursor-pointer ${
                active
                  ? kpi.activeRing
                  : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
              }`}
             material="tinted" tint={0.5}>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">{kpi.label}</span>
                <span
                  className={`w-8 h-8 rounded-[8px] border flex items-center justify-center shrink-0 ${kpi.color}`}
                >
                  <Icon className="w-4 h-4" strokeWidth={1.5} />
                </span>
              </div>
              <p className="text-2xl font-bold text-zinc-900 dark:text-zinc-100 tabular-nums">
                {toBengaliNumber(kpi.count)}
              </p>
            </GlassButton>
          );
        })}
      </div>

      {/* Main Console */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-4 items-start min-w-0">
        {/* Left: Queue */}
        <div
          className={`bexo-admin-surface lg:col-span-5 min-w-0 max-w-full bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 rounded-xl flex-col h-[calc(100dvh-16rem)] min-h-[380px] lg:h-[670px] overflow-hidden ${
            mobileView === 'chat' ? 'hidden lg:flex' : 'flex'
          }`}
        >
          <div className="bexo-admin-border bexo-admin-surface p-3.5 border-b border-zinc-200 dark:border-zinc-800 space-y-2.5 bg-white dark:bg-[#111113] rounded-none shadow-none">
            <div className="relative">
              <Search className="w-4 h-4 text-zinc-400 dark:text-zinc-500 absolute left-3 top-2.5" strokeWidth={1.5} />
              <input
                type="text"
                placeholder="টিকেট আইডি, অর্ডার নম্বর, রিসেলার নাম বা বিষয়..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="bexo-admin-input w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 text-xs rounded-[10px] pl-9 pr-3 focus:outline-none focus:border-[#104b98]"
              />
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 text-[11px] font-medium">
              {[
                { key: 'all', label: `সব (${toBengaliNumber(tickets.length)})` },
                { key: 'needs_reply', label: `রিপ্লাই বাকি (${toBengaliNumber(awaitingCount)})` },
                { key: 'open', label: 'ওপেন' },
                { key: 'in_progress', label: 'চলমান' },
                { key: 'resolved', label: 'সমাধান' },
                { key: 'closed', label: 'বন্ধ' },
              ].map((tab) => (
                <GlassButton
                  key={tab.key}
                  type="button"
                  onClick={() => setStatusFilter(tab.key as any)}
                  className={`px-2.5 py-1.5 rounded-[8px] whitespace-nowrap transition-colors cursor-pointer ${
                    statusFilter === tab.key
                      ? 'bexo-admin-tab-active bg-[#104b98] text-white'
                      : 'bexo-admin-btn-secondary bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700'
                  }`}
                 material="tinted" tint={0.5}>
                  {tab.label}
                </GlassButton>
              ))}
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden p-2.5 sm:p-3 space-y-2">
            {loading ? (
              <div className="space-y-2">
                {Array.from({ length: 5 }).map((_, i) => (
                  <div key={i} className="bexo-admin-elevated bexo-admin-border h-24 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800" />
                ))}
              </div>
            ) : filteredTickets.length === 0 ? (
              <div className="text-center py-10 text-xs text-zinc-400 dark:text-zinc-500">কোনো টিকেট নেই।</div>
            ) : (
              filteredTickets.map((t) => {
                const isSelected = selectedTicket?.id === t.id;
                const statusInfo = STATUS_CONFIG[t.status] || STATUS_CONFIG.open;
                const priorityInfo = PRIORITY_CONFIG[t.priority] || PRIORITY_CONFIG.medium;
                const awaiting = isAwaitingReply(t);

                return (
                  <div
                    key={t.id}
                    onClick={() => handleSelectTicket(t)}
                    className={`p-3.5 rounded-xl border transition-colors cursor-pointer space-y-1.5 ${
                      isSelected
                        ? 'bexo-admin-selected-card bg-blue-50/70 dark:bg-blue-950/30 border-[#104b98] dark:border-blue-500'
                        : 'bexo-admin-surface bg-white dark:bg-[#111113] border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="bexo-admin-text-accent font-mono font-semibold text-xs text-[#104b98] dark:text-blue-400 tabular-nums">
                          #{t.ticketNumber}
                        </span>
                        {awaiting && (
                          <span className="px-1.5 py-0.5 rounded-md bg-rose-600 text-white text-[9px] font-semibold">
                            রিপ্লাই বাকি
                          </span>
                        )}
                      </div>
                      <span
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded-md border shrink-0 ${statusInfo.badge}`}
                      >
                        {statusInfo.label.split(' ')[0]}
                      </span>
                    </div>

                    <p className="font-semibold text-xs text-zinc-900 dark:text-zinc-100 line-clamp-1">
                      {t.subject}
                    </p>

                    <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
                      <span className="truncate font-medium">
                        {t.user?.name}
                        {t.user?.business ? ` · ${t.user.business}` : ''}
                      </span>
                      <span className="text-[10px] text-zinc-400 dark:text-zinc-500 shrink-0 tabular-nums">
                        {t.lastUpdated}
                      </span>
                    </div>

                    <div className="bexo-admin-border flex items-center justify-between gap-2 pt-1.5 border-t border-zinc-100 dark:border-zinc-800/80 text-[10px]">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-zinc-500 dark:text-zinc-400 font-medium truncate">
                          {t.category}
                        </span>
                        {t.orderNumber && (
                          <span className="bexo-admin-text-accent inline-flex items-center gap-0.5 font-mono font-semibold text-[#104b98] dark:text-blue-400 shrink-0 tabular-nums">
                            <Package className="w-3 h-3" strokeWidth={1.5} />
                            #{t.orderNumber}
                          </span>
                        )}
                      </div>
                      <span className="font-medium text-zinc-600 dark:text-zinc-300 shrink-0">
                        {priorityInfo.label.split(' ')[0]}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Chat Console */}
        <div
          className={`lg:col-span-7 min-w-0 max-w-full ${
            mobileView === 'list'
              ? 'bexo-admin-surface hidden lg:flex lg:flex-col lg:h-[670px] bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden'
              : selectedTicket
              ? 'bexo-admin-canvas fixed lg:static inset-x-0 lg:inset-auto top-[calc(3.5rem+env(safe-area-inset-top,0px))] lg:top-auto bottom-[env(safe-area-inset-bottom,0px)] lg:bottom-auto z-30 lg:z-auto p-2 lg:p-0 bg-[#fafaf9] dark:bg-[#09090b] lg:bg-transparent dark:lg:bg-transparent flex flex-col min-h-0'
              : 'bexo-admin-surface flex flex-col h-[calc(100dvh-5.5rem-env(safe-area-inset-bottom,0px))] lg:h-[670px] bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden'
          }`}
        >
          <div
            className={
              mobileView !== 'list' && selectedTicket
                ? 'bexo-admin-surface flex flex-col flex-1 h-full min-h-0 lg:flex-none lg:h-[670px] bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden'
                : 'contents'
            }
          >
          {selectedTicket ? (
            <>
              {/* Chat Header */}
              <div className="bexo-admin-elevated bexo-admin-border p-2.5 sm:p-4 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 space-y-2 shrink-0 min-w-0">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <GlassButton
                      type="button"
                      onClick={() => setMobileView('list')}
                      className="bexo-admin-btn-secondary lg:hidden p-2 rounded-[8px] bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer shrink-0"
                      title="তালিকায় ফিরুন"
                     material="tinted" tint={0.5}>
                      <ArrowLeft className="w-4 h-4" strokeWidth={1.5} />
                    </GlassButton>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="bexo-admin-text-accent font-mono font-semibold text-xs text-[#104b98] dark:text-blue-400 tabular-nums">
                          #{selectedTicket.ticketNumber}
                        </span>
                        <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                          · {selectedTicket.category}
                        </span>
                        <span className="text-[11px] font-medium text-[#c2410c] dark:text-orange-400">
                          · {(PRIORITY_CONFIG[selectedTicket.priority] || PRIORITY_CONFIG.medium).label.split(' ')[0]}
                        </span>
                      </div>
                      <h3 className="font-semibold text-zinc-900 dark:text-zinc-100 text-sm sm:text-base truncate mt-0.5">
                        {selectedTicket.subject}
                      </h3>
                    </div>
                  </div>

                  <select
                    value={selectedTicket.status}
                    onChange={(e) => handleStatusChange(e.target.value as TicketStatus)}
                    className="bexo-admin-input h-9 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200 text-xs font-medium rounded-[10px] px-3 focus:outline-none focus:border-[#104b98] cursor-pointer shrink-0"
                  >
                    <option value="open">ওপেন (Open)</option>
                    <option value="in_progress">চলমান (In Progress)</option>
                    <option value="resolved">সমাধানকৃত (Resolved)</option>
                    <option value="closed">বন্ধ (Closed)</option>
                  </select>
                </div>

                {/* Reseller Info & Quick Order / Call / WhatsApp Links */}
                <div className="bexo-admin-border flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-200/80 dark:border-zinc-800 text-xs">
                  <div className="text-zinc-600 dark:text-zinc-400 min-w-0 truncate">
                    রিসেলার: <strong className="text-zinc-900 dark:text-zinc-100 font-semibold">{selectedTicket.user?.name}</strong>
                    {selectedTicket.user?.business ? ` (${selectedTicket.user.business})` : ''} ·{' '}
                    <span className="text-zinc-500 dark:text-zinc-400">{selectedTicket.user?.email}</span>
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    {selectedTicket.orderNumber && (
                      isMainAdmin ? (
                        <Link
                          to={`/admin/orders?search=${encodeURIComponent(selectedTicket.orderNumber)}`}
                          className="bexo-admin-icon-badge inline-flex items-center gap-1 px-2.5 py-1 rounded-[8px] bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900/60 text-[#104b98] dark:text-blue-400 font-medium text-[11px] hover:bg-blue-100/80 dark:hover:bg-blue-950/60 transition-colors tabular-nums"
                        >
                          <Package className="w-3.5 h-3.5" strokeWidth={1.5} />
                          <span>অর্ডার #{selectedTicket.orderNumber}</span>
                          <ExternalLink className="w-3 h-3" strokeWidth={1.5} />
                        </Link>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[8px] bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900/60 text-[#104b98] dark:text-blue-400 font-medium text-[11px] tabular-nums">
                          <Package className="w-3.5 h-3.5" strokeWidth={1.5} />
                          <span>অর্ডার #{selectedTicket.orderNumber}</span>
                        </span>
                      )
                    )}

                    {selectedTicket.user?.phone && (
                      <a
                        href={`tel:${selectedTicket.user.phone.replace(/[^\d+]/g, '')}`}
                        className="bexo-admin-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 rounded-[8px] bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 font-medium text-[11px] hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors tabular-nums"
                      >
                        <Phone className="bexo-admin-text-accent w-3.5 h-3.5 text-[#104b98] dark:text-blue-400" strokeWidth={1.5} />
                        <span>{selectedTicket.user.phone}</span>
                      </a>
                    )}

                    {buildWhatsappUrl(selectedTicket.user?.whatsapp || selectedTicket.user?.phone) && (
                      <a
                        href={buildWhatsappUrl(selectedTicket.user?.whatsapp || selectedTicket.user?.phone)!}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[8px] bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/60 text-emerald-700 dark:text-emerald-400 font-medium text-[11px] hover:bg-emerald-100/80 dark:hover:bg-emerald-950/60 transition-colors"
                      >
                        <MessageCircle className="w-3.5 h-3.5" strokeWidth={1.5} />
                        <span>WhatsApp</span>
                      </a>
                    )}
                  </div>
                </div>
              </div>

              {/* Messages Stream */}
              <div className="bexo-admin-canvas flex-1 min-h-0 p-3 sm:p-4 overflow-y-auto overflow-x-hidden space-y-2.5 sm:space-y-3 bg-zinc-50/70 dark:bg-zinc-900/40">
                {selectedTicket.messages.map((m, idx) => {
                  const isSupport = m.sender === 'support';
                  return (
                    <div
                      key={m.id || idx}
                      className={`flex flex-col ${isSupport ? 'items-end' : 'items-start'}`}
                    >
                      <div className="flex items-center gap-1 text-[10px] text-zinc-400 dark:text-zinc-500 mb-1 px-1 tabular-nums">
                        {isSupport ? (
                          <span className="bexo-admin-text-accent font-semibold text-[#104b98] dark:text-blue-400 flex items-center gap-1">
                            <ShieldCheck className="w-3 h-3" strokeWidth={1.5} />
                            অ্যাডমিন সাপোর্ট
                          </span>
                        ) : (
                          <span className="font-medium text-zinc-600 dark:text-zinc-300">
                            {selectedTicket.user?.name || 'রিসেলার'}
                          </span>
                        )}
                        <span>·</span>
                        <span>{m.time}</span>
                      </div>

                      <div
                        className={`max-w-[88%] sm:max-w-[85%] p-2.5 sm:p-3.5 rounded-xl text-xs sm:text-sm whitespace-pre-wrap break-words leading-relaxed ${
                          isSupport
                            ? 'bexo-admin-bubble-support bg-[#104b98] text-white'
                            : 'bexo-admin-surface bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200'
                        }`}
                      >
                        {m.text}

                        {m.attachment && isSafeAttachmentUrl(m.attachment.url) && (
                          <div
                            className={`mt-2.5 pt-2 border-t ${
                              isSupport ? 'border-white/20' : 'border-zinc-100 dark:border-zinc-800'
                            }`}
                          >
                            {String(m.attachment.type || '').toLowerCase().startsWith('image/') ? (
                              <GlassButton
                                type="button"
                                onClick={() =>
                                  setLightboxImage({
                                    url: m.attachment!.url,
                                    name: String(m.attachment!.name || 'সংযুক্তি'),
                                  })
                                }
                                className="group relative rounded-[8px] overflow-hidden border border-zinc-200 dark:border-zinc-700 block cursor-pointer"
                               tint={0.5}>
                                <img
                                  src={m.attachment.url}
                                  alt={String(m.attachment.name || 'সংযুক্তি')}
                                  className="max-h-44 rounded-[8px] object-cover group-hover:scale-105 transition-transform"
                                />
                                <span className="mt-1 block text-[11px] font-medium underline text-left">
                                  বড় করে দেখুন ({String(m.attachment.name || 'সংযুক্তি')})
                                </span>
                              </GlassButton>
                            ) : (
                              <a
                                href={m.attachment.url}
                                download={String(m.attachment.name || 'file')}
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 underline font-medium text-xs"
                              >
                                <FileText className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                                <span>{String(m.attachment.name || 'সংযুক্তি')}</span>
                              </a>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
                <div ref={chatBottomRef} />
              </div>

              {/* Admin Quick Replies */}
              <div className="bexo-admin-elevated bexo-admin-border px-2.5 sm:px-3 py-1.5 sm:py-2 border-t border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 flex items-center gap-1.5 overflow-x-auto max-w-full text-[11px] shrink-0">
                <span className="text-zinc-500 dark:text-zinc-400 font-semibold shrink-0">দ্রুত উত্তর:</span>
                {adminQuickReplies.map((qr, i) => (
                  <GlassButton
                    key={i}
                    type="button"
                    onClick={() => setReplyText(qr)}
                    className="bexo-admin-surface px-2.5 py-1 bg-white dark:bg-[#111113] hover:bg-blue-50 dark:hover:bg-blue-950/40 border border-zinc-200 dark:border-zinc-800 rounded-[8px] text-zinc-700 dark:text-zinc-300 hover:text-[#104b98] dark:hover:text-blue-400 truncate max-w-[220px] shrink-0 cursor-pointer font-medium transition-colors"
                   material="tinted" tint={0.5}>
                    {qr}
                  </GlassButton>
                ))}
              </div>

              {/* Error Banner */}
              {(actionError || attachmentError) && (
                <div className="px-3 sm:px-4 py-1.5 sm:py-2 bg-rose-50/80 dark:bg-rose-950/30 border-t border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-300 text-xs flex items-center justify-between gap-2 shrink-0 min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" strokeWidth={1.5} />
                    <span className="truncate">{actionError || attachmentError}</span>
                  </div>
                  <GlassButton
                    type="button"
                    onClick={() => {
                      setActionError(null);
                      setAttachmentError(null);
                    }}
                    className="p-1 text-rose-500 hover:text-rose-700 dark:hover:text-rose-300 cursor-pointer shrink-0"
                   tint={0.5}>
                    <X className="w-3.5 h-3.5" strokeWidth={1.5} />
                  </GlassButton>
                </div>
              )}

              {/* Pending Attachment Chip */}
              {pendingAttachment && (
                <div className="bexo-admin-elevated bexo-admin-border px-3 sm:px-4 py-1.5 sm:py-2 bg-zinc-100 dark:bg-zinc-800 border-t border-zinc-200 dark:border-zinc-700 flex items-center justify-between gap-2 text-xs shrink-0 min-w-0">
                  <div className="flex items-center gap-2 min-w-0">
                    {pendingAttachment.type.startsWith('image/') ? (
                      <img
                        src={pendingAttachment.url}
                        alt={pendingAttachment.name}
                        className="w-8 h-8 rounded-[8px] object-cover border border-zinc-300 dark:border-zinc-600 shrink-0"
                      />
                    ) : (
                      <FileText className="w-5 h-5 text-[#104b98] dark:text-blue-400 shrink-0" strokeWidth={1.5} />
                    )}
                    <span className="font-medium text-zinc-700 dark:text-zinc-200 truncate">
                      {pendingAttachment.name}
                    </span>
                  </div>
                  <GlassButton
                    type="button"
                    onClick={handleRemovePendingAttachment}
                    className="p-1 rounded-[8px] text-zinc-500 hover:text-rose-600 cursor-pointer"
                   tint={0.5}>
                    <X className="w-4 h-4" strokeWidth={1.5} />
                  </GlassButton>
                </div>
              )}

              {/* Admin Reply Composer */}
              <form
                onSubmit={handleSendReply}
                className="bexo-admin-surface bexo-admin-border p-2 sm:p-3 border-t border-zinc-200 dark:border-zinc-800 flex items-center gap-1.5 sm:gap-2 bg-white dark:bg-[#111113] shrink-0 min-w-0 rounded-none shadow-none"
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  onChange={handleAttachmentPick}
                  className="hidden"
                  id="admin-support-file-input"
                />
                <label
                  htmlFor="admin-support-file-input"
                  className="bexo-admin-btn-secondary h-10 w-10 rounded-[10px] bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                  title="ছবি বা ফাইল সংযুক্ত করুন"
                >
                  <Paperclip className="w-4 h-4" strokeWidth={1.5} />
                </label>

                <input
                  type="text"
                  placeholder="রিসেলারকে রিপ্লাই লিখুন..."
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  disabled={isSending}
                  className="bexo-admin-input flex-1 min-w-0 h-10 px-3 sm:px-3.5 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#104b98]"
                />

                <GlassButton
                  type="submit"
                  disabled={isSending || (!replyText.trim() && !pendingAttachment)}
                  className="bexo-admin-btn-primary h-10 px-3 sm:px-4 bg-[#c2410c] hover:bg-[#9a3412] text-white text-xs sm:text-sm font-medium rounded-[10px] cursor-pointer disabled:opacity-50 flex items-center gap-1.5 shrink-0 transition-colors"
                 material="tinted" tint={0.5}>
                  <Send className="w-4 h-4" strokeWidth={1.5} />
                  <span>{isSending ? 'পাঠাচ্ছে...' : 'পাঠান'}</span>
                </GlassButton>
              </form>
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-zinc-400 dark:text-zinc-500 text-xs space-y-2">
              <Inbox className="w-8 h-8 text-zinc-300 dark:text-zinc-600" strokeWidth={1.5} />
              <p className="font-medium text-zinc-500 dark:text-zinc-400">টিকেট নির্বাচন করুন</p>
            </div>
          )}
          </div>
        </div>
      </div>

      {/* Image Lightbox Modal */}
      {lightboxImage && (
        <SupportImageLightbox
          isOpen={Boolean(lightboxImage)}
          imageUrl={lightboxImage.url}
          imageName={lightboxImage.name}
          onClose={() => setLightboxImage(null)}
        />
      )}
    </div>
  );
}
