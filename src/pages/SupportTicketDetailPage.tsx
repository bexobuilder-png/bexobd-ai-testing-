import React, { useState, useEffect, useRef, type FormEvent } from 'react';
import { useParams, useNavigate, useLocation, Link } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import {
  SupportTicket,
  TicketAttachment,
  PRIORITY_CONFIG,
  STATUS_CONFIG,
  fetchUserTickets,
  sendTicketReply,
  updateTicketStatus,
  formatTimeBangla,
  markTicketAsReadLocal,
} from '../lib/supportTicketService';
import {
  getSiteSocialSettings,
  DEFAULT_SITE_SETTINGS,
  SiteSocialSettings,
} from '../lib/siteSettingsService';
import {
  ArrowLeft,
  Send,
  Paperclip,
  CheckCheck,
  ShieldCheck,
  RefreshCw,
  MoreVertical,
  CheckCircle2,
  RotateCcw,
  Package,
  ExternalLink,
  Copy,
  Clock,
  X,
  FileText,
  AlertCircle,
  Phone,
  Plus,
  Check,
} from 'lucide-react';
import supportAgentImg from '../assets/images/support_agent_1793311773256.jpg';
import SupportImageLightbox from '../components/support/SupportImageLightbox';
import SEO from '../components/SEO';
import { compressImageToBlob } from '../lib/imageOptimizer';
import { uploadToSiteAssets } from '../lib/storageService';
import { GlassButton } from '@/components/liquid-glass';

export default function SupportTicketDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { profile, user } = useAuth();

  const activeUserId = profile?.id || user?.id || '';
  const activeUserName =
    profile?.personal_name ||
    profile?.business_name ||
    user?.email?.split('@')[0] ||
    'রিসেলার';

  const [ticket, setTicket] = useState<SupportTicket | null>(null);
  const [siteSettings, setSiteSettings] = useState<SiteSocialSettings>(DEFAULT_SITE_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [ticketNotFound, setTicketNotFound] = useState(false);

  // Unsent draft & composer state
  const DRAFT_KEY = `bexo_support_draft_${id || ''}`;
  const [replyText, setReplyText] = useState(() => {
    if (!id) return '';
    try {
      return localStorage.getItem(`bexo_support_draft_${id}`) || '';
    } catch {
      return '';
    }
  });

  const [isSending, setIsSending] = useState(false);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [copiedId, setCopiedId] = useState(false);
  const [showTimeline, setShowTimeline] = useState(true);
  const [sendError, setSendError] = useState<string | null>(null);

  // Success toast from ticket creation redirect
  const [toastMessage, setToastMessage] = useState<string | null>(
    (location.state as any)?.message || null
  );

  // Attachment upload state
  const [pendingAttachment, setPendingAttachment] = useState<TicketAttachment | null>(null);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{ url: string; name: string } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const chatBottomRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  // Save draft text automatically whenever replyText changes
  useEffect(() => {
    if (!id) return;
    try {
      if (replyText.trim()) {
        localStorage.setItem(DRAFT_KEY, replyText);
      } else {
        localStorage.removeItem(DRAFT_KEY);
      }
    } catch {}
  }, [replyText, id, DRAFT_KEY]);

  // Auto-dismiss success toast after 4 seconds
  useEffect(() => {
    if (toastMessage) {
      const timer = setTimeout(() => setToastMessage(null), 4000);
      return () => clearTimeout(timer);
    }
  }, [toastMessage]);

  // Fetch ticket details
  const loadTicketData = async (quiet = false) => {
    if (!id) return;
    if (!quiet) setLoading(true);
    setTicketNotFound(false);

    try {
      const userTickets = await fetchUserTickets(activeUserId);
      const cleanTarget = id.toLowerCase().replace(/^#/, '');

      const match = userTickets.find(
        (t) =>
          t.id.toLowerCase() === cleanTarget ||
          t.ticket_number.toLowerCase() === cleanTarget ||
          t.ticket_number.toLowerCase().replace(/^#/, '') === cleanTarget
      );

      if (match) {
        setTicket(match);
        markTicketAsReadLocal(activeUserId, match.id);
      } else {
        setTicketNotFound(true);
      }
    } catch (err) {
      console.warn('Error loading ticket details:', err);
      setTicketNotFound(true);
    } finally {
      if (!quiet) setLoading(false);
    }
  };

  // Load dynamic site settings
  useEffect(() => {
    getSiteSocialSettings()
      .then((data) => {
        if (data) setSiteSettings(data);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadTicketData();

    const handleSupportUpdated = () => {
      loadTicketData(true);
    };

    window.addEventListener('bexo_support_updated', handleSupportUpdated);

    let channel: any = null;
    if (isSupabaseConfigured() && activeUserId) {
      channel = supabase
        .channel(`support_realtime_detail_${activeUserId}`)
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'support_tickets',
            filter: `user_id=eq.${activeUserId}`,
          },
          () => loadTicketData(true)
        )
        .subscribe();
    }

    return () => {
      window.removeEventListener('bexo_support_updated', handleSupportUpdated);
      if (channel) supabase.removeChannel(channel);
    };
  }, [id, activeUserId]);

  useEffect(() => {
    if (!isSupabaseConfigured() || !ticket?.id) return;

    const msgChannel = supabase
      .channel(`support_realtime_msgs_${ticket.id}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'support_messages',
          filter: `ticket_id=eq.${ticket.id}`,
        },
        () => loadTicketData(true)
      )
      .subscribe();

    return () => {
      supabase.removeChannel(msgChannel);
    };
  }, [ticket?.id]);

  // Scroll to bottom on new messages
  const scrollToBottom = () => {
    chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    if (ticket) {
      scrollToBottom();
    }
  }, [ticket?.messages, pendingAttachment]);

  // Close dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setShowMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleCopyTicketId = () => {
    if (!ticket) return;
    navigator.clipboard.writeText(ticket.ticket_number);
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 2000);
    setShowMenu(false);
  };

  const handleToggleResolve = async () => {
    if (!ticket) return;
    setShowMenu(false);
    setIsUpdatingStatus(true);
    try {
      const nextStatus = ticket.status === 'resolved' || ticket.status === 'closed' ? 'open' : 'resolved';
      await updateTicketStatus({
        ticketId: ticket.id,
        userId: activeUserId,
        newStatus: nextStatus,
      });
      await loadTicketData(true);
    } catch (err) {
      console.error('Error toggling ticket status:', err);
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const handleCloseTicket = async () => {
    if (!ticket) return;
    setShowMenu(false);
    setIsUpdatingStatus(true);
    try {
      await updateTicketStatus({
        ticketId: ticket.id,
        userId: activeUserId,
        newStatus: 'closed',
      });
      await loadTicketData(true);
    } catch (err) {
      console.error('Error closing ticket:', err);
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const handleAttachmentPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    setAttachmentError(null);
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      setAttachmentError('সর্বোচ্চ ৫ মেগাবাইট ফাইল আপলোড করতে পারবেন।');
      return;
    }

    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/jpg', 'application/pdf'];
    if (!allowed.includes(file.type)) {
      setAttachmentError('শুধুমাত্র JPG, PNG, WEBP ছবি অথবা PDF ফাইল আপলোড করা যাবে।');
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
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    if (!ticket || (!replyText.trim() && !pendingAttachment) || isSending) return;

    const textToSend = replyText.trim();
    const attachToSend = pendingAttachment;

    setSendError(null);
    setReplyText('');
    setPendingAttachment(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    setIsSending(true);

    try {
      // Clear saved draft from localStorage
      localStorage.removeItem(DRAFT_KEY);

      await sendTicketReply({
        ticketId: ticket.id,
        userId: activeUserId,
        userName: activeUserName,
        message: textToSend || 'সংযুক্তি পাঠানো হয়েছে।',
        attachment: attachToSend,
        sender: 'user',
      });
      await loadTicketData(true);
    } catch (err: any) {
      console.error('Error sending message:', err);
      setReplyText(textToSend);
      setPendingAttachment(attachToSend);
      setSendError(err?.message || 'বার্তা পাঠানো যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।');
    } finally {
      setIsSending(false);
    }
  };

  // Back Navigation Handler
  const handleBack = () => {
    navigate('/dashboard/support/tickets?view=list');
  };

  // 1. Loading State
  if (loading) {
    return (
      <div className="fixed inset-0 bg-[#fafaf9] dark:bg-[#09090b] z-50 flex items-center justify-center p-4">
        <SEO
          title="সাপোর্ট টিকেট | BexoBD Support"
          description="BexoBD Dropshipping support ticket details."
          path={location.pathname || '/dashboard/support/tickets'}
          noindex
        />
        <div className="text-center space-y-3">
          <RefreshCw className="w-8 h-8 animate-spin text-[#c2410c] mx-auto" strokeWidth={1.5} />
          <p className="text-sm font-semibold text-zinc-700 dark:text-zinc-300">
            টিকেট লোড হচ্ছে...
          </p>
        </div>
      </div>
    );
  }

  // 2. Ticket Not Found / Unauthorized State
  if (ticketNotFound || !ticket) {
    return (
      <div className="fixed inset-0 bg-[#fafaf9] dark:bg-[#09090b] z-50 flex items-center justify-center p-4">
        <SEO
          title="টিকেট পাওয়া যায়নি | BexoBD Support"
          description="Requested support ticket could not be found."
          path={location.pathname || '/dashboard/support/tickets'}
          noindex
        />
        <div className="max-w-md w-full bg-white dark:bg-[#111113] rounded-2xl border border-zinc-200 dark:border-zinc-800 p-6 sm:p-8 text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-600 flex items-center justify-center mx-auto">
            <AlertCircle className="w-7 h-7" strokeWidth={1.5} />
          </div>
          <div>
            <h2 className="text-lg font-bold text-zinc-900 dark:text-zinc-50">
              টিকেট পাওয়া যায়নি (Ticket Not Found)
            </h2>
            <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-1.5 leading-relaxed">
              আপনি যে টিকেটটি দেখতে চাচ্ছেন তা বিদ্যমান নেই অথবা আপনার এই টিকেটে প্রবেশের কোনো অনুমতি নেই।
            </p>
          </div>

          <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-2">
            <GlassButton
              onClick={() => navigate('/dashboard/support/tickets?view=list')}
              className="w-full sm:w-auto px-5 py-2.5 bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 font-semibold rounded-[10px] text-xs sm:text-sm transition-colors cursor-pointer"
             material="tinted" tint={0.5}>
              আমার টিকেটে ফিরুন
            </GlassButton>

            <GlassButton
              onClick={() => navigate('/dashboard/support/tickets?view=create')}
              className="w-full sm:w-auto px-5 py-2.5 bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold rounded-[10px] text-xs sm:text-sm transition-colors cursor-pointer flex items-center justify-center gap-1.5"
             material="tinted" tint={0.5}>
              <Plus className="w-4 h-4" strokeWidth={1.5} />
              <span>নতুন টিকেট খুলুন</span>
            </GlassButton>
          </div>
        </div>
      </div>
    );
  }

  const priorityInfo = PRIORITY_CONFIG[ticket.priority] || PRIORITY_CONFIG.medium;
  const statusInfo = STATUS_CONFIG[ticket.status] || STATUS_CONFIG.open;

  return (
    <div className="fixed inset-0 z-[80] bg-[#fafaf9] dark:bg-[#09090b] flex flex-col h-[100dvh] overflow-hidden">
      <SEO
        title={`[${ticket.ticket_number}] ${ticket.subject} | BexoBD Support`}
        description="BexoBD support ticket conversation thread."
        path={location.pathname || `/dashboard/support/tickets/${ticket.id}`}
        noindex
      />
      
      {/* Success Toast Banner */}
      {toastMessage && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[100] bg-emerald-600 text-white text-xs sm:text-sm font-semibold px-4 py-2.5 rounded-[10px] shadow-lg flex items-center gap-2 animate-in fade-in slide-in-from-top-3 duration-200">
          <Check className="w-4 h-4" strokeWidth={2} />
          <span>{toastMessage}</span>
          <GlassButton onClick={() => setToastMessage(null)} className="ml-2 hover:opacity-80 cursor-pointer" tint={0.5}>
            <X className="w-4 h-4" strokeWidth={1.5} />
          </GlassButton>
        </div>
      )}

      {/* 1. Full-Screen Sticky Header */}
      <header className="px-3.5 sm:px-6 py-3 bg-white dark:bg-[#111113] border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          {/* Back button */}
          <GlassButton
            onClick={handleBack}
            className="p-2 sm:p-2.5 rounded-[10px] bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
            title="পিছনে যান"
            aria-label="Back button"
           material="tinted" tint={0.5}>
            <ArrowLeft className="w-5 h-5" strokeWidth={1.75} />
          </GlassButton>

          {/* Support Agent Avatar */}
          <div className="relative shrink-0">
            <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-[10px] overflow-hidden border border-zinc-200 dark:border-zinc-800 bg-zinc-100">
              <img
                src={supportAgentImg}
                alt="Support Agent"
                className="w-full h-full object-cover object-top"
              />
            </div>
            <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 bg-emerald-500 border-2 border-white dark:border-zinc-900 rounded-full" />
          </div>

          {/* Ticket Title & Metadata */}
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="font-mono font-bold text-xs text-[#104b98] dark:text-sky-400">
                #{ticket.ticket_number}
              </span>
              <span className="text-[11px] text-zinc-400 truncate">• {ticket.category}</span>
              <span className={`px-2 py-0.5 rounded-md text-[10px] font-semibold ${priorityInfo.badge}`}>
                {priorityInfo.label.split(' ')[0]}
              </span>
            </div>

            <h1 className="font-bold text-zinc-900 dark:text-zinc-50 text-xs sm:text-base truncate mt-0.5">
              {ticket.subject}
            </h1>
          </div>
        </div>

        {/* Header Right Actions */}
        <div className="flex items-center gap-2 shrink-0">
          {/* Status Badge */}
          <span className={`hidden sm:inline-flex px-2.5 py-1 rounded-md text-xs font-semibold ${statusInfo.badge}`}>
            <span>{statusInfo.icon}</span>
            <span className="ml-1">{statusInfo.label.split(' ')[0]}</span>
          </span>

          {/* Dropdown Menu "⋮" */}
          <div className="relative" ref={menuRef}>
            <GlassButton
              onClick={() => setShowMenu(!showMenu)}
              className="p-2 sm:p-2.5 rounded-[10px] bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
              title="মেনু"
              aria-label="More ticket options"
             material="tinted" tint={0.5}>
              <MoreVertical className="w-5 h-5" strokeWidth={1.5} />
            </GlassButton>

            {showMenu && (
              <div className="absolute right-0 top-full mt-2 w-60 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl shadow-lg p-1.5 z-50 text-xs font-medium animate-in fade-in zoom-in-95 duration-150">
                <GlassButton
                  onClick={handleCopyTicketId}
                  className="w-full flex items-center gap-2.5 p-2.5 rounded-[8px] hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 cursor-pointer text-left font-semibold"
                 tint={0.5}>
                  <Copy className="w-4 h-4 text-zinc-400" strokeWidth={1.5} />
                  <span>{copiedId ? 'টিকেট আইডি কপি হয়েছে' : 'টিকেট আইডি কপি করুন'}</span>
                </GlassButton>

                <GlassButton
                  onClick={() => {
                    setShowTimeline(!showTimeline);
                    setShowMenu(false);
                  }}
                  className="w-full flex items-center gap-2.5 p-2.5 rounded-[8px] hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 cursor-pointer text-left font-semibold"
                 tint={0.5}>
                  <Clock className="w-4 h-4 text-[#104b98] dark:text-sky-400" strokeWidth={1.5} />
                  <span>{showTimeline ? 'টাইমলাইন হাইড করুন' : 'টাইমলাইন দেখুন'}</span>
                </GlassButton>

                <GlassButton
                  onClick={handleToggleResolve}
                  disabled={isUpdatingStatus}
                  className="w-full flex items-center gap-2.5 p-2.5 rounded-[8px] hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 cursor-pointer text-left font-semibold"
                 tint={0.5}>
                  {ticket.status === 'resolved' || ticket.status === 'closed' ? (
                    <>
                      <RotateCcw className="w-4 h-4 text-[#c2410c]" strokeWidth={1.5} />
                      <span>টিকেট পুনরায় খুলুন (Reopen)</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" strokeWidth={1.5} />
                      <span>সমাধান হিসেবে চিহ্নিত করুন</span>
                    </>
                  )}
                </GlassButton>

                {ticket.status !== 'closed' && (
                  <GlassButton
                    onClick={handleCloseTicket}
                    disabled={isUpdatingStatus}
                    className="w-full flex items-center gap-2.5 p-2.5 rounded-[8px] hover:bg-rose-50 dark:hover:bg-rose-950/40 text-rose-600 dark:text-rose-400 cursor-pointer text-left font-semibold"
                   tint={0.5}>
                    <X className="w-4 h-4 text-rose-500" strokeWidth={1.5} />
                    <span>টিকেট বন্ধ করুন (Close Ticket)</span>
                  </GlassButton>
                )}

                {siteSettings.call_center_phone.trim() && (
                  <>
                    <div className="my-1.5 border-t border-zinc-200 dark:border-zinc-800" />
                    <a
                      href={`tel:${siteSettings.call_center_phone.replace(/[^\d+]/g, '')}`}
                      className="flex items-center gap-2.5 p-2.5 rounded-[8px] hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 cursor-pointer font-semibold"
                    >
                      <Phone className="w-4 h-4 text-emerald-600" strokeWidth={1.5} />
                      <span>সাপোর্ট টিমে সরাসরি কল দিন</span>
                    </a>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Optional Progress Timeline Tracker */}
      {showTimeline && (
        <div className="px-4 py-2 bg-white dark:bg-[#111113] border-b border-zinc-200 dark:border-zinc-800 shrink-0">
          <div className="flex items-center justify-between max-w-lg mx-auto text-[10px] font-semibold">
            <div className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
              <span className="w-4 h-4 rounded-md bg-emerald-100 dark:bg-emerald-950 flex items-center justify-center text-[9px]">✓</span>
              <span>টিকেট তৈরি</span>
            </div>
            <div className="flex-1 h-0.5 mx-2 bg-zinc-200 dark:bg-zinc-800" />
            <div className={`flex items-center gap-1 ${
              ticket.status === 'in_progress' || ticket.status === 'resolved' || ticket.status === 'closed'
                ? 'text-amber-600 dark:text-amber-400'
                : 'text-zinc-400'
            }`}>
              <span className={`w-4 h-4 rounded-md flex items-center justify-center text-[9px] ${
                ticket.status === 'in_progress' || ticket.status === 'resolved' || ticket.status === 'closed'
                  ? 'bg-amber-100 dark:bg-amber-950'
                  : 'bg-zinc-100 dark:bg-zinc-800'
              }`}>
                {ticket.status === 'resolved' || ticket.status === 'closed' ? '✓' : '•'}
              </span>
              <span>চলমান রিপ্লাই</span>
            </div>
            <div className="flex-1 h-0.5 mx-2 bg-zinc-200 dark:bg-zinc-800" />
            <div className={`flex items-center gap-1 ${
              ticket.status === 'resolved' || ticket.status === 'closed'
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-zinc-400'
            }`}>
              <span className={`w-4 h-4 rounded-md flex items-center justify-center text-[9px] ${
                ticket.status === 'resolved' || ticket.status === 'closed'
                  ? 'bg-emerald-100 dark:bg-emerald-950'
                  : 'bg-zinc-100 dark:bg-zinc-800'
              }`}>
                {ticket.status === 'resolved' || ticket.status === 'closed' ? '✓' : '○'}
              </span>
              <span>সমাধান সম্পন্ন</span>
            </div>
          </div>
        </div>
      )}

      {/* 2. Scrollable Thread Container */}
      <main className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4 custom-scrollbar">
        
        {/* Ticket Summary Card */}
        <div className="max-w-2xl mx-auto bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between pb-2.5 border-b border-zinc-200 dark:border-zinc-800 text-xs">
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-md bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 font-semibold">
                {ticket.category}
              </span>
              <span className={`px-2.5 py-0.5 rounded-md font-semibold ${priorityInfo.badge}`}>
                {priorityInfo.label}
              </span>
            </div>

            <span className="text-zinc-400 text-[11px] font-medium tabular-nums">
              তৈরি: {formatTimeBangla(ticket.created_at)}
            </span>
          </div>

          <div>
            <h3 className="font-bold text-zinc-900 dark:text-zinc-50 text-sm sm:text-base">
              {ticket.subject}
            </h3>
            {ticket.order_number && (
              <div className="mt-1.5 inline-flex items-center gap-1.5 text-xs text-[#104b98] dark:text-sky-400 font-semibold bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 px-2.5 py-1 rounded-md">
                <Package className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span>অর্ডার আইডি: <strong className="font-mono font-bold">{ticket.order_number}</strong></span>
              </div>
            )}
          </div>
        </div>

        {/* Messages Stream */}
        <div className="max-w-2xl mx-auto space-y-4">
          {ticket.messages.map((m, idx) => {
            const isUser = m.sender === 'user';
            const time = m.timeFormatted || formatTimeBangla(m.created_at);

            return (
              <div
                key={m.id || idx}
                className={`flex flex-col ${isUser ? 'items-end' : 'items-start'} space-y-1`}
              >
                {/* Header Tag */}
                <div className="flex items-center gap-1.5 text-[10px] text-zinc-400 px-1">
                  {!isUser ? (
                    <span className="font-semibold text-[#104b98] dark:text-sky-400 flex items-center gap-1">
                      <ShieldCheck className="w-3.5 h-3.5 text-[#104b98] dark:text-sky-400" strokeWidth={1.5} />
                      বেক্সো সাপোর্ট প্রতিনিধি
                    </span>
                  ) : (
                    <span>আপনি</span>
                  )}
                  <span>•</span>
                  <span>{time}</span>
                </div>

                {/* Message Bubble */}
                <div
                  className={`
                    max-w-[88%] sm:max-w-[82%] p-3.5 sm:p-4 rounded-2xl text-xs sm:text-sm leading-relaxed whitespace-pre-wrap
                    ${isUser
                      ? 'bg-[#104b98] text-white rounded-tr-xs'
                      : 'bg-white dark:bg-[#111113] text-zinc-800 dark:text-zinc-100 border border-zinc-200 dark:border-zinc-800 rounded-tl-xs'}
                  `}
                >
                  {m.message}

                  {/* Attachment Preview */}
                  {m.attachment && (
                    <div className="mt-2.5 pt-2 border-t border-white/20 dark:border-zinc-800">
                      {m.attachment.type.startsWith('image/') ? (
                        <div
                          onClick={() => setLightboxImage({ url: m.attachment!.url, name: m.attachment!.name })}
                          className="group relative rounded-xl overflow-hidden border border-white/30 dark:border-zinc-700 max-w-xs cursor-pointer"
                        >
                          <img
                            src={m.attachment.url}
                            alt={m.attachment.name}
                            className="max-h-48 w-full object-cover"
                          />
                          <div className="absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white text-xs font-semibold transition-opacity">
                            বড় করে দেখুন
                          </div>
                        </div>
                      ) : (
                        <a
                          href={m.attachment.url}
                          download={m.attachment.name}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center gap-2 p-2.5 rounded-xl bg-black/10 dark:bg-zinc-900/50 hover:bg-black/20 text-xs font-semibold"
                        >
                          <FileText className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                          <span className="truncate">{m.attachment.name}</span>
                        </a>
                      )}
                    </div>
                  )}

                  {isUser && (
                    <div className="flex justify-end mt-1 text-[10px] text-white/80">
                      <CheckCheck className="w-3.5 h-3.5" strokeWidth={1.5} />
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          <div ref={chatBottomRef} />
        </div>
      </main>

      {/* Pending Attachment Chip */}
      {pendingAttachment && (
        <div className="px-4 py-2 bg-zinc-100 dark:bg-zinc-900 border-t border-zinc-200 dark:border-zinc-800 flex items-center justify-between text-xs shrink-0 max-w-2xl mx-auto w-full">
          <div className="flex items-center gap-2 min-w-0">
            {pendingAttachment.type.startsWith('image/') ? (
              <img
                src={pendingAttachment.url}
                alt="Upload preview"
                className="w-8 h-8 rounded-lg object-cover border border-zinc-300 dark:border-zinc-700 shrink-0"
              />
            ) : (
              <FileText className="w-5 h-5 text-[#c2410c] shrink-0" strokeWidth={1.5} />
            )}
            <span className="font-semibold text-zinc-700 dark:text-zinc-200 truncate">
              {pendingAttachment.name}
            </span>
          </div>

          <GlassButton
            type="button"
            onClick={handleRemovePendingAttachment}
            className="p-1 rounded-[8px] text-zinc-400 hover:text-rose-500 hover:bg-zinc-200 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
           tint={0.5}>
            <X className="w-4 h-4" strokeWidth={1.5} />
          </GlassButton>
        </div>
      )}

      {/* Inline Error Banner */}
      {(sendError || attachmentError) && (
        <div className="px-4 py-2 bg-rose-50 dark:bg-rose-950/50 border-t border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 text-xs flex items-center justify-between gap-2 shrink-0 max-w-2xl mx-auto w-full">
          <div className="flex items-center gap-1.5 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0 text-[#e51b23]" strokeWidth={1.5} />
            <span className="truncate">{sendError || attachmentError}</span>
          </div>
          <GlassButton
            type="button"
            onClick={() => {
              setSendError(null);
              setAttachmentError(null);
            }}
            className="p-1 text-rose-500 hover:text-rose-700 cursor-pointer"
           tint={0.5}>
            <X className="w-3.5 h-3.5" strokeWidth={1.5} />
          </GlassButton>
        </div>
      )}

      {/* 3. Sticky Bottom Message Input Composer */}
      <footer className="p-3 sm:p-4 bg-white dark:bg-[#111113] border-t border-zinc-200 dark:border-zinc-800 shrink-0 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <form
          onSubmit={handleSend}
          className="max-w-2xl mx-auto flex items-center gap-2"
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,application/pdf"
            onChange={handleAttachmentPick}
            className="hidden"
            id="detail-chat-file-input"
          />

          <label
            htmlFor="detail-chat-file-input"
            className="p-2.5 sm:p-3 rounded-[10px] bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-800 text-zinc-600 dark:text-zinc-300 transition-colors cursor-pointer shrink-0"
            title="ফাইল বা ছবি যুক্ত করুন"
          >
            <Paperclip className="w-5 h-5" strokeWidth={1.5} />
          </label>

          <input
            type="text"
            placeholder="আপনার বার্তা লিখুন (ড্রাফট স্বয়ংক্রিয়ভাবে সেভ হবে)..."
            value={replyText}
            onChange={(e) => setReplyText(e.target.value)}
            disabled={isSending}
            className="flex-1 px-3.5 py-2.5 sm:py-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs sm:text-sm text-zinc-900 dark:text-zinc-50 placeholder:text-zinc-400 focus:outline-none focus:border-[#c2410c] focus:bg-white dark:focus:bg-zinc-950"
          />

          <GlassButton
            type="submit"
            disabled={isSending || (!replyText.trim() && !pendingAttachment)}
            className="px-3.5 sm:px-5 py-2.5 sm:py-3 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold text-xs sm:text-sm transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shrink-0 inline-flex items-center gap-1.5"
           material="tinted" tint={0.5}>
            {isSending ? (
              <RefreshCw className="w-4 h-4 animate-spin" strokeWidth={1.5} />
            ) : (
              <>
                <Send className="w-4 h-4" strokeWidth={1.5} />
                <span className="hidden sm:inline">পাঠান</span>
              </>
            )}
          </GlassButton>
        </form>
      </footer>

      {/* Lightbox Modal */}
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
