import React, { useState, useEffect, useRef, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  SupportTicket,
  SupportMessage,
  TicketAttachment,
  PRIORITY_CONFIG,
  STATUS_CONFIG,
  sendTicketReply,
  updateTicketStatus,
  formatTimeBangla,
} from '../../lib/supportTicketService';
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
  Headphones,
  MessageSquare,
  X,
  FileText,
  AlertCircle,
  Phone,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import supportAgentImg from '../../assets/images/support_agent_1793311773256.jpg';
import SupportImageLightbox from './SupportImageLightbox';
import { compressImageToBlob } from '../../lib/imageOptimizer';
import { uploadToSiteAssets } from '../../lib/storageService';
import { GlassButton } from '@/components/liquid-glass';

interface TicketConversationViewProps {
  ticket: SupportTicket;
  userId: string;
  userName?: string;
  callCenterPhone?: string;
  onBackToList: () => void;
  onTicketUpdated: () => void;
}

const STARTER_QUICK_CHIPS = [
  '📦 পার্সেল ট্র্যাকিং এর বর্তমান স্ট্যাটাস জানতে চাই',
  '💳 আমার উইথড্রয়াল পেমেন্ট রিকোয়েস্ট সংক্রান্ত আপডেট দিন',
  '🚀 কুরিয়ার হাবে জরুরি রিকোয়েস্ট পাঠিয়ে পার্সেল দ্রুত ডেলিভারি করুন',
  '🛍️ প্রোডাক্টের স্টক প্রাপ্যতা এবং সাইজ সম্পর্কে তথ্য প্রয়োজন',
  '⚠️ কাস্টমার পার্সেল গ্রহণ করতে চাচ্ছে না, দ্রুত কল করুন',
];

export default function TicketConversationView({
  ticket,
  userId,
  userName,
  callCenterPhone = '',
  onBackToList,
  onTicketUpdated,
}: TicketConversationViewProps) {
  const [replyText, setReplyText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [copiedId, setCopiedId] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  // Attachment upload state for composer
  const [pendingAttachment, setPendingAttachment] = useState<TicketAttachment | null>(null);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{ url: string; name: string } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const chatBottomRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const priorityInfo = PRIORITY_CONFIG[ticket.priority] || PRIORITY_CONFIG.medium;
  const statusInfo = STATUS_CONFIG[ticket.status] || STATUS_CONFIG.open;

  const scrollToBottom = () => {
    chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [ticket.messages, pendingAttachment]);

  // Close more menu on click outside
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
    navigator.clipboard.writeText(ticket.ticket_number);
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 2000);
    setShowMenu(false);
  };

  const handleToggleResolve = async () => {
    setShowMenu(false);
    setIsUpdatingStatus(true);
    setSendError(null);
    try {
      const nextStatus = ticket.status === 'resolved' || ticket.status === 'closed' ? 'open' : 'resolved';
      await updateTicketStatus({
        ticketId: ticket.id,
        userId,
        newStatus: nextStatus,
      });
      onTicketUpdated();
    } catch (err: any) {
      console.error('Error toggling ticket status:', err);
      setSendError(err?.message || 'টিকেটের স্ট্যাটাস আপডেট করা যায়নি।');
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
    if ((!replyText.trim() && !pendingAttachment) || isSending) return;

    const textToSend = replyText.trim();
    const attachToSend = pendingAttachment;

    setSendError(null);
    setReplyText('');
    setPendingAttachment(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    setIsSending(true);

    try {
      await sendTicketReply({
        ticketId: ticket.id,
        userId,
        userName,
        message: textToSend || 'সংযুক্তি পাঠানো হয়েছে।',
        attachment: attachToSend,
        sender: 'user',
      });
      onTicketUpdated();
    } catch (err: any) {
      console.error('Error sending message:', err);
      setReplyText(textToSend);
      setPendingAttachment(attachToSend);
      setSendError(err?.message || 'বার্তা পাঠানো যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।');
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="bg-white dark:bg-[#111113] rounded-2xl border border-zinc-200 dark:border-zinc-800 flex flex-col flex-1 h-full min-h-0 lg:flex-none lg:h-[680px] max-w-full min-w-0 overflow-hidden relative">
      {/* 1. Top App Bar */}
      <div className="p-2.5 sm:p-4 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/60 flex items-center justify-between gap-2 sm:gap-3 shrink-0 min-w-0">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <GlassButton
            onClick={onBackToList}
            className="lg:hidden p-2 rounded-[10px] bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors cursor-pointer shrink-0"
            title="তালিকায় ফিরুন"
            aria-label="Back to tickets list"
           material="tinted" tint={0.5}>
            <ArrowLeft className="w-4 h-4" strokeWidth={1.5} />
          </GlassButton>

          <div className="relative shrink-0">
            <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl overflow-hidden border border-zinc-200 dark:border-zinc-800 bg-zinc-100">
              <img
                src={supportAgentImg}
                alt="Support Agent"
                className="w-full h-full object-cover object-top"
              />
            </div>
            <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 bg-emerald-500 border-2 border-white dark:border-[#111113] rounded-full" />
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="font-mono font-bold text-xs text-[#c2410c] dark:text-orange-400 tabular-nums">
                #{ticket.ticket_number}
              </span>
              <span className="text-[11px] text-zinc-400">· {ticket.category}</span>
              <span className={`px-2 py-0.5 rounded-md text-[10px] font-semibold ${priorityInfo.badge}`}>
                {priorityInfo.label.split(' ')[0]}
              </span>
            </div>

            <h3 className="font-semibold text-zinc-900 dark:text-white text-xs sm:text-sm truncate mt-0.5">
              {ticket.subject}
            </h3>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span className={`hidden sm:inline-flex px-2.5 py-1 rounded-md text-xs font-semibold ${statusInfo.badge}`}>
            <span>{statusInfo.icon}</span>
            <span className="ml-1">{statusInfo.label.split(' ')[0]}</span>
          </span>

          <div className="relative" ref={menuRef}>
            <GlassButton
              onClick={() => setShowMenu(!showMenu)}
              className="p-2 rounded-[10px] bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
              title="অতিরিক্ত অপশন"
              aria-label="More options"
             material="tinted" tint={0.5}>
              <MoreVertical className="w-4 h-4" strokeWidth={1.5} />
            </GlassButton>

            {showMenu && (
              <div className="absolute right-0 top-full mt-1.5 w-56 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl shadow-lg p-1.5 z-30 text-xs font-medium">
                <GlassButton
                  onClick={handleCopyTicketId}
                  className="w-full flex items-center gap-2 p-2 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 cursor-pointer text-left"
                 tint={0.5}>
                  <Copy className="w-4 h-4 text-zinc-400" strokeWidth={1.5} />
                  <span>{copiedId ? 'আইডি কপি হয়েছে' : 'টিকেট আইডি কপি করুন'}</span>
                </GlassButton>

                <GlassButton
                  onClick={handleToggleResolve}
                  disabled={isUpdatingStatus}
                  className="w-full flex items-center gap-2 p-2 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 cursor-pointer text-left"
                 tint={0.5}>
                  {ticket.status === 'resolved' || ticket.status === 'closed' ? (
                    <>
                      <RotateCcw className="w-4 h-4 text-[#c2410c]" strokeWidth={1.5} />
                      <span>টিকেট পুনরায় খুলুন</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" strokeWidth={1.5} />
                      <span>সমাধান হয়েছে চিহ্নিত করুন</span>
                    </>
                  )}
                </GlassButton>

                {callCenterPhone.trim() && (
                  <>
                    <div className="my-1 border-t border-zinc-100 dark:border-zinc-800" />
                    <a
                      href={`tel:${callCenterPhone.replace(/[^\d+]/g, '')}`}
                      className="flex items-center gap-2 p-2 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 cursor-pointer"
                    >
                      <Phone className="w-4 h-4 text-emerald-600" strokeWidth={1.5} />
                      <span>কল সেন্টারে কল করুন</span>
                    </a>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 2. Order Reference Alert */}
      {ticket.order_number && (
        <div className="px-3 sm:px-4 py-2 bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-2 text-xs shrink-0 min-w-0">
          <div className="flex items-center gap-2 text-zinc-700 dark:text-zinc-300 min-w-0">
            <Package className="w-4 h-4 text-[#c2410c] shrink-0" strokeWidth={1.5} />
            <span className="truncate">
              সংযুক্ত অর্ডার: <strong className="font-mono font-bold text-zinc-900 dark:text-white">{ticket.order_number}</strong>
            </span>
          </div>

          <Link
            to={`/dashboard/orders?search=${encodeURIComponent(ticket.order_number.replace(/^#/, ''))}`}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#c2410c] dark:text-orange-400 hover:underline shrink-0"
          >
            <span>ইনভয়েস দেখুন</span>
            <ExternalLink className="w-3 h-3" strokeWidth={1.5} />
          </Link>
        </div>
      )}

      {/* 3. Ticket Status Progress Tracker */}
      <div className="px-3 sm:px-4 py-1.5 sm:py-2.5 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/40 dark:bg-zinc-900/30 shrink-0">
        <div className="flex items-center justify-between max-w-md mx-auto text-[11px] font-semibold">
          <div className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
            <span className="w-4 h-4 rounded-md bg-emerald-100 dark:bg-emerald-950 flex items-center justify-center text-[10px]">✓</span>
            <span>তৈরি হয়েছে</span>
          </div>

          <div className="flex-1 h-px mx-2 bg-zinc-200 dark:bg-zinc-700" />

          <div className={`flex items-center gap-1 ${
            ticket.status === 'in_progress' || ticket.status === 'resolved' || ticket.status === 'closed'
              ? 'text-amber-600 dark:text-amber-400'
              : 'text-zinc-400'
          }`}>
            <span className={`w-4 h-4 rounded-md flex items-center justify-center text-[10px] ${
              ticket.status === 'in_progress' || ticket.status === 'resolved' || ticket.status === 'closed'
                ? 'bg-amber-100 dark:bg-amber-950'
                : 'bg-zinc-100 dark:bg-zinc-800'
            }`}>
              {ticket.status === 'resolved' || ticket.status === 'closed' ? '✓' : '·'}
            </span>
            <span>চলমান</span>
          </div>

          <div className="flex-1 h-px mx-2 bg-zinc-200 dark:bg-zinc-700" />

          <div className={`flex items-center gap-1 ${
            ticket.status === 'resolved' || ticket.status === 'closed'
              ? 'text-emerald-600 dark:text-emerald-400'
              : 'text-zinc-400'
          }`}>
            <span className={`w-4 h-4 rounded-md flex items-center justify-center text-[10px] ${
              ticket.status === 'resolved' || ticket.status === 'closed'
                ? 'bg-emerald-100 dark:bg-emerald-950'
                : 'bg-zinc-100 dark:bg-zinc-800'
            }`}>
              {ticket.status === 'resolved' || ticket.status === 'closed' ? '✓' : '○'}
            </span>
            <span>সমাধান</span>
          </div>
        </div>
      </div>

      {/* 4. Chat Messages Scroll Area */}
      <div className="flex-1 min-h-0 p-3 sm:p-5 overflow-y-auto overflow-x-hidden space-y-2.5 sm:space-y-4 custom-scrollbar bg-[#fafaf9] dark:bg-[#09090b]">
        <div className="max-w-md mx-auto my-0.5 p-2.5 sm:p-3.5 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl text-center space-y-1">
          <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-[10px] bg-orange-50 dark:bg-orange-950/40 border border-orange-200/80 dark:border-orange-900/50 text-[#c2410c] flex items-center justify-center mx-auto">
            <Headphones className="w-4 h-4 sm:w-4.5 sm:h-4.5" strokeWidth={1.5} />
          </div>
          <h4 className="font-semibold text-zinc-900 dark:text-white text-xs sm:text-sm">
            বেক্সোবিডি কাস্টমার হেল্পডেস্ক
          </h4>
          <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
            আপনার সহায়তার জন্য প্রতিনিধি প্রস্তুত রয়েছেন। যেকোনো অতিরিক্ত তথ্য বা ছবি নিচে পাঠাতে পারেন।
          </p>
        </div>

        {/* Message Stream */}
        {ticket.messages.map((m, idx) => {
          const isUser = m.sender === 'user';
          const time = m.timeFormatted || formatTimeBangla(m.created_at);

          return (
            <div
              key={m.id || idx}
              className={`flex flex-col ${isUser ? 'items-end' : 'items-start'} space-y-1`}
            >
              <div className="flex items-center gap-1.5 text-[10.5px] text-zinc-400 px-1">
                {!isUser ? (
                  <span className="font-semibold text-[#c2410c] dark:text-orange-400 flex items-center gap-1">
                    <ShieldCheck className="w-3 h-3" strokeWidth={1.5} />
                    বেক্সো সাপোর্ট প্রতিনিধি
                  </span>
                ) : (
                  <span>আপনি (রিসেলার)</span>
                )}
                <span>·</span>
                <span>{time}</span>
              </div>

              <div
                className={`max-w-[88%] sm:max-w-[78%] p-2.5 sm:p-3.5 rounded-xl text-xs sm:text-sm leading-relaxed whitespace-pre-wrap break-words ${
                  isUser
                    ? 'bg-[#c2410c] text-white'
                    : 'bg-white dark:bg-[#111113] text-zinc-800 dark:text-zinc-100 border border-zinc-200 dark:border-zinc-800'
                }`}
              >
                {m.message}

                {m.attachment && (
                  <div className="mt-2.5 pt-2 border-t border-white/20 dark:border-zinc-800">
                    {m.attachment.type.startsWith('image/') ? (
                      <div
                        onClick={() => setLightboxImage({ url: m.attachment!.url, name: m.attachment!.name })}
                        className="group relative rounded-lg overflow-hidden border border-white/30 dark:border-zinc-700 max-w-xs cursor-pointer"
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
                        className="flex items-center gap-2 p-2 rounded-lg bg-black/10 dark:bg-zinc-900/50 hover:bg-black/20 text-xs font-semibold"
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

      {/* 5. Quick Suggestion Chips */}
      <div className="px-2.5 sm:px-4 py-1.5 sm:py-2 border-t border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/60 overflow-x-auto max-w-full custom-scrollbar flex items-center gap-1.5 shrink-0">
        <span className="text-[11px] font-medium text-zinc-500 shrink-0 mr-1 flex items-center gap-1">
          <MessageSquare className="w-3 h-3 text-[#c2410c]" strokeWidth={1.5} /> সাজেস্ট:
        </span>
        {STARTER_QUICK_CHIPS.map((chip, idx) => (
          <GlassButton
            key={idx}
            type="button"
            onClick={() => setReplyText(chip)}
            className="px-2.5 py-1 bg-white dark:bg-[#111113] hover:bg-orange-50 dark:hover:bg-orange-950/30 border border-zinc-200 dark:border-zinc-800 rounded-lg text-[11px] font-medium text-zinc-700 dark:text-zinc-300 hover:text-[#c2410c] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
           material="tinted" tint={0.5}>
            {chip}
          </GlassButton>
        ))}
      </div>

      {/* Pending Attachment Chip Preview */}
      {pendingAttachment && (
        <div className="px-3 sm:px-4 py-1.5 sm:py-2 bg-zinc-100 dark:bg-zinc-900 border-t border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-2 text-xs shrink-0 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            {pendingAttachment.type.startsWith('image/') ? (
              <img
                src={pendingAttachment.url}
                alt="Upload preview"
                className="w-8 h-8 rounded-lg object-cover border border-zinc-300 shrink-0"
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
            className="p-1 rounded-lg text-zinc-400 hover:text-rose-600 hover:bg-zinc-200 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
           tint={0.5}>
            <X className="w-4 h-4" strokeWidth={1.5} />
          </GlassButton>
        </div>
      )}

      {/* Inline Error Banner */}
      {(sendError || attachmentError) && (
        <div className="px-3 sm:px-4 py-1.5 sm:py-2 bg-rose-50 dark:bg-rose-950/50 border-t border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 text-xs flex items-center justify-between gap-2 shrink-0 min-w-0">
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

      {/* 6. Sticky Bottom Message Input Composer */}
      <form
        onSubmit={handleSend}
        className="p-2 sm:p-3.5 border-t border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111113] flex items-center gap-1.5 sm:gap-2 shrink-0 min-w-0"
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,application/pdf"
          onChange={handleAttachmentPick}
          className="hidden"
          id="chat-file-input"
        />

        <label
          htmlFor="chat-file-input"
          className="h-10 w-10 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-600 dark:text-zinc-300 transition-colors cursor-pointer shrink-0 flex items-center justify-center"
          title="ছবি বা ফাইল সংযুক্ত করুন"
        >
          <Paperclip className="w-4 h-4" strokeWidth={1.5} />
        </label>

        <input
          type="text"
          placeholder="আপনার বার্তা বা প্রশ্ন লিখুন..."
          value={replyText}
          onChange={(e) => setReplyText(e.target.value)}
          disabled={isSending}
          className="flex-1 min-w-0 h-10 px-3 sm:px-4 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-sm text-zinc-900 dark:text-white placeholder:text-zinc-400 focus:outline-none focus:border-[#c2410c] transition-colors"
        />

        <GlassButton
          type="submit"
          disabled={isSending || (!replyText.trim() && !pendingAttachment)}
          className="h-10 px-3 sm:px-5 bg-[#c2410c] hover:bg-[#9a3412] disabled:opacity-50 text-white font-semibold rounded-[10px] text-xs sm:text-sm flex items-center justify-center gap-1.5 cursor-pointer transition-colors shrink-0"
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

      {/* Lightbox Modal */}
      {lightboxImage &&
        typeof document !== 'undefined' &&
        createPortal(
          <SupportImageLightbox
            isOpen={Boolean(lightboxImage)}
            imageUrl={lightboxImage.url}
            imageName={lightboxImage.name}
            onClose={() => setLightboxImage(null)}
          />,
          document.body
        )}

    </div>
  );
}
