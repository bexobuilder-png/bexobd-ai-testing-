import { supabase, isSupabaseConfigured } from './supabase';
import { toBengaliNumber } from '../data/categoryCatalog';

export type TicketPriority = 'urgent' | 'high' | 'medium' | 'low';
export type TicketStatus = 'open' | 'in_progress' | 'resolved' | 'closed';

export interface TicketAttachment {
  name: string;
  url: string;
  type: string;
  size?: number;
}

export interface SupportMessage {
  id: string;
  ticket_id: string;
  user_id: string;
  sender: 'user' | 'support' | 'system';
  message: string;
  attachment?: TicketAttachment | null;
  created_at: string;
  timeFormatted?: string;
}

export interface SupportTicket {
  id: string;
  user_id: string;
  ticket_number: string;
  subject: string;
  category: string;
  priority: TicketPriority;
  status: TicketStatus;
  order_id?: string | null;
  order_number?: string | null;
  transaction_ref?: string | null;
  assigned_to?: string | null;
  created_at: string;
  updated_at: string;
  resolved_at?: string | null;
  messages: SupportMessage[];
  unread_by_user?: boolean;
  unread_by_admin?: boolean;
}

export interface LinkedOrderSummary {
  id: string;
  order_number: string;
  customer_name: string;
  customer_phone?: string;
  total_amount: number;
  order_status: string;
  delivery_status?: string;
  created_at: string;
}

export interface SupportCategoryInfo {
  id: string;
  title: string;
  banglaTitle: string;
  icon: string;
  badgeColor: string;
  description: string;
  defaultPriority: TicketPriority;
  requiresOrder?: boolean;
  requiresTransaction?: boolean;
  requiresProduct?: boolean;
}

export const SUPPORT_CATEGORIES: SupportCategoryInfo[] = [
  {
    id: 'order_delivery',
    title: 'Order & Delivery',
    banglaTitle: 'অর্ডার ও ডেলিভারি',
    icon: '📦',
    badgeColor: 'text-blue-600 bg-blue-50 border-blue-200 dark:bg-blue-950/60 dark:text-blue-400',
    description: 'পার্সেল ট্র্যাকিং, ডেলিভারি বিলম্ব, কুরিয়ার আপডেট ও ডেলিভারি চার্জ সংক্রান্ত',
    defaultPriority: 'high',
    requiresOrder: true,
  },
  {
    id: 'payment_refund',
    title: 'Payment & Refund',
    banglaTitle: 'পেমেন্ট ও রিফান্ড',
    icon: '💳',
    badgeColor: 'text-emerald-600 bg-emerald-50 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-400',
    description: 'উইথড্র রিকোয়েস্ট, ব্যাংক/বিকাশ/নগদ লেনদেন, লাভ বা রিফান্ড সমস্যা',
    defaultPriority: 'high',
    requiresTransaction: true,
  },
  {
    id: 'reseller_account',
    title: 'Reseller Account',
    banglaTitle: 'রিসেলার একাউন্ট',
    icon: '💼',
    badgeColor: 'text-purple-600 bg-purple-50 border-purple-200 dark:bg-purple-950/60 dark:text-purple-400',
    description: 'প্রোফাইল ভেরিফিকেশন, স্টোর নাম পরিবর্তন, সদস্যপদ বা লেভেল সংক্রান্ত',
    defaultPriority: 'medium',
  },
  {
    id: 'product_issue',
    title: 'Product Issues',
    banglaTitle: 'প্রোডাক্ট সমস্যা',
    icon: '🛍️',
    badgeColor: 'text-amber-600 bg-amber-50 border-amber-200 dark:bg-amber-950/60 dark:text-amber-400',
    description: 'স্টক প্রাপ্যতা, সাইজ চার্ট, ভুল বা ভাঙা পণ্যপ্রাপ্তি ও রিপ্লেসমেন্ট',
    defaultPriority: 'high',
    requiresProduct: true,
  },
  {
    id: 'account_security',
    title: 'Account & Security',
    banglaTitle: 'লগইন ও একাউন্ট',
    icon: '🔒',
    badgeColor: 'text-rose-600 bg-rose-50 border-rose-200 dark:bg-rose-950/60 dark:text-rose-400',
    description: 'পাসওয়ার্ড রিসেট, ওটিপি না আসা, ইমেইল বা ফোন নম্বর পরিবর্তন ও নিরাপত্তা',
    defaultPriority: 'urgent',
  },
  {
    id: 'other_support',
    title: 'Other Support',
    banglaTitle: 'অন্যান্য সহায়তা',
    icon: '💬',
    badgeColor: 'text-slate-600 bg-slate-50 border-slate-200 dark:bg-slate-800 dark:text-slate-300',
    description: 'প্ল্যাটফর্ম ব্যবহারের নিয়ম, নতুন ফিচার রিকোয়েস্ট বা সাধারণ জিজ্ঞাসা',
    defaultPriority: 'medium',
  },
];

export const PRIORITY_CONFIG: Record<TicketPriority, { label: string; badge: string; dot: string; description: string }> = {
  urgent: {
    label: 'জরুরি (Urgent)',
    badge: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-900',
    dot: 'bg-rose-500',
    description: 'অর্ডার ক্যানসেল বা জরুরি কুরিয়ার ডেলিভারি রি-কল সংক্রান্ত',
  },
  high: {
    label: 'উচ্চ (High)',
    badge: 'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/60 dark:text-orange-300 dark:border-orange-900',
    dot: 'bg-orange-500',
    description: 'পার্সেল ট্র্যাকিং সমস্যা ও উইথড্রয়াল পেমেন্ট কোয়েরি',
  },
  medium: {
    label: 'স্বাভাবিক (Normal)',
    badge: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-900',
    dot: 'bg-blue-500',
    description: 'প্রোডাক্ট সম্পর্কিত প্রশ্ন ও সাধারণ সেবা',
  },
  low: {
    label: 'কম (Low)',
    badge: 'bg-slate-50 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
    dot: 'bg-slate-400',
    description: 'পরামর্শ ও দীর্ঘমেয়াদী ফিচার আবেদন',
  },
};

export const STATUS_CONFIG: Record<TicketStatus, { label: string; badge: string; icon: string }> = {
  open: {
    label: 'ওপেন (Open)',
    badge: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-900',
    icon: '⏳',
  },
  in_progress: {
    label: 'চলমান (In Progress)',
    badge: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-900',
    icon: '⚡',
  },
  resolved: {
    label: 'সমাধানকৃত (Resolved)',
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-900',
    icon: '✅',
  },
  closed: {
    label: 'বন্ধ (Closed)',
    badge: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700',
    icon: '🔒',
  },
};

const LOCAL_STORAGE_PREFIX = 'bexo_support_tickets_v3_';
const READ_TICKETS_PREFIX = 'bexo_support_read_v3_';

export function getReadTicketIds(userId: string): Set<string> {
  if (!userId || typeof window === 'undefined') return new Set();
  try {
    const raw = localStorage.getItem(`${READ_TICKETS_PREFIX}${userId}`);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed) : new Set();
  } catch {
    return new Set();
  }
}

export function markTicketAsReadLocal(userId: string, ticketId: string): void {
  if (!userId || !ticketId || typeof window === 'undefined') return;
  try {
    const set = getReadTicketIds(userId);
    set.add(ticketId);
    localStorage.setItem(`${READ_TICKETS_PREFIX}${userId}`, JSON.stringify(Array.from(set).slice(-300)));
  } catch {
    // ignore
  }
}

/**
 * Message serialization helper to safely pack optional attachment metadata
 * into the Supabase TEXT column without breaking older databases
 */
export function serializeMessage(text: string, attachment?: TicketAttachment | null): string {
  if (!attachment) return text;
  return `__BEXO_ATTACH_V1__${JSON.stringify({ text, attachment })}`;
}

export function isSafeAttachmentUrl(rawUrl: unknown): boolean {
  if (typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function parseMessageContent(raw: unknown): { text: string; attachment?: TicketAttachment | null } {
  if (typeof raw !== 'string' || !raw) return { text: '' };
  if (raw.startsWith('__BEXO_ATTACH_V1__')) {
    try {
      const parsed = JSON.parse(raw.slice('__BEXO_ATTACH_V1__'.length));
      if (!parsed || typeof parsed !== 'object') {
        return { text: raw };
      }
      const safeText = typeof parsed.text === 'string' ? parsed.text : '';
      let safeAttachment: TicketAttachment | null = null;
      const att = parsed.attachment;
      if (att && typeof att === 'object' && isSafeAttachmentUrl(att.url)) {
        safeAttachment = {
          name: typeof att.name === 'string' && att.name.trim() ? att.name : 'সংযুক্তি',
          url: String(att.url).trim(),
          type: typeof att.type === 'string' && att.type.trim() ? att.type : 'application/octet-stream',
          size: typeof att.size === 'number' && Number.isFinite(att.size) ? att.size : undefined,
        };
      }
      return {
        text: safeText,
        attachment: safeAttachment,
      };
    } catch {
      return { text: raw };
    }
  }
  return { text: raw };
}

export function formatTimeBangla(isoOrDate: string | Date): string {
  try {
    const date = new Date(isoOrDate);
    if (isNaN(date.getTime())) return 'এইমাত্র';
    return date.toLocaleTimeString('bn-BD', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return 'এইমাত্র';
  }
}

export function formatRelativeDateBangla(isoOrDate: string | Date): string {
  try {
    const date = new Date(isoOrDate);
    if (isNaN(date.getTime())) return 'এইমাত্র';

    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffSec = Math.floor(diffMs / 1000);

    if (diffSec < 45) return 'এইমাত্র';

    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${toBengaliNumber(diffMin)} মিনিট আগে`;

    const diffHours = Math.floor(diffMin / 60);
    if (diffHours < 24 && date.getDate() === now.getDate()) {
      return `আজ ${formatTimeBangla(date)}`;
    }

    const yesterday = new Date();
    yesterday.setDate(now.getDate() - 1);
    if (date.getDate() === yesterday.getDate() && date.getMonth() === yesterday.getMonth() && date.getFullYear() === yesterday.getFullYear()) {
      return `গতকাল ${formatTimeBangla(date)}`;
    }

    return date.toLocaleDateString('bn-BD', {
      day: 'numeric',
      month: 'short',
      year: date.getFullYear() !== now.getFullYear() ? 'numeric' : undefined,
    });
  } catch {
    return 'এইমাত্র';
  }
}

/**
 * Extracts a linked order number from a ticket subject (e.g. "[#BX-1024] ..." or "DSB-1234")
 */
export function extractOrderNumberFromSubject(subject?: string | null): string | null {
  if (!subject) return null;
  const bracketMatch = subject.match(/^\[#?([A-Za-z0-9-]+)\]/);
  if (bracketMatch && bracketMatch[1]) {
    return bracketMatch[1].toUpperCase();
  }
  const codeMatch = subject.match(/#?(DSB-[0-9A-Z-]+|ORD-[0-9A-Z-]+|BX-[0-9A-Z-]+)/i);
  if (codeMatch && codeMatch[0]) {
    return codeMatch[0].replace(/^#/, '').toUpperCase();
  }
  return null;
}

/**
 * Loads user tickets from Supabase with resilient local cache fallback
 */
export async function fetchUserTickets(userId: string): Promise<SupportTicket[]> {
  const readSet = getReadTicketIds(userId);
  let localCache: SupportTicket[] = [];

  // Read local cache first for instant display
  if (typeof window !== 'undefined' && userId) {
    try {
      const raw = localStorage.getItem(`${LOCAL_STORAGE_PREFIX}${userId}`);
      if (raw) {
        localCache = JSON.parse(raw);
      }
    } catch (e) {
      console.warn('Could not read local support cache:', e);
    }
  }

  // If Supabase is configured, fetch latest from DB
  if (isSupabaseConfigured() && userId) {
    try {
      let { data, error } = await supabase
        .from('support_tickets')
        .select('id, user_id, ticket_number, subject, category, priority, status, created_at, updated_at, support_messages(id, ticket_id, user_id, sender, message, created_at)')
        .eq('user_id', userId)
        .order('updated_at', { ascending: false })
        .limit(30);

      // Fallback when PostgREST FK relationship embed fails
      if (error) {
        const flatRes = await supabase
          .from('support_tickets')
          .select('id, user_id, ticket_number, subject, category, priority, status, created_at, updated_at')
          .eq('user_id', userId)
          .order('updated_at', { ascending: false })
          .limit(30);

        if (!flatRes.error && Array.isArray(flatRes.data)) {
          const ticketIds = flatRes.data.map((t: any) => t.id).filter(Boolean);
          const msgsByTicket = new Map<string, any[]>();
          if (ticketIds.length > 0) {
            const msgRes = await supabase
              .from('support_messages')
              .select('id, ticket_id, user_id, sender, message, created_at')
              .in('ticket_id', ticketIds);
            if (!msgRes.error && Array.isArray(msgRes.data)) {
              for (const m of msgRes.data) {
                const list = msgsByTicket.get(m.ticket_id) || [];
                list.push(m);
                msgsByTicket.set(m.ticket_id, list);
              }
            }
          }
          data = flatRes.data.map((t: any) => ({
            ...t,
            support_messages: msgsByTicket.get(t.id) || [],
          }));
          error = null;
        }
      }

      if (!error && Array.isArray(data)) {
        const parsedTickets: SupportTicket[] = data.map((t: any) => {
          const rawMsgs = Array.isArray(t.support_messages) ? t.support_messages : [];
          const sorted = [...rawMsgs].sort(
            (a: any, b: any) =>
              (new Date(a?.created_at || 0).getTime() || 0) -
              (new Date(b?.created_at || 0).getTime() || 0)
          );

          const messages: SupportMessage[] = sorted.map((m: any) => {
            const parsed = parseMessageContent(m?.message);
            return {
              id: m.id,
              ticket_id: m.ticket_id,
              user_id: m.user_id,
              sender: m.sender || 'user',
              message: parsed.text,
              attachment: parsed.attachment || null,
              created_at: m.created_at,
              timeFormatted: formatTimeBangla(m.created_at),
            };
          });

          const lastMsg = messages[messages.length - 1];
          const hasUnread = Boolean(lastMsg && lastMsg.sender === 'support' && !readSet.has(t.id));

          // Extract order number from subject if present
          const orderNum = t.order_number || extractOrderNumberFromSubject(t.subject);

          return {
            id: t.id,
            user_id: t.user_id,
            ticket_number: t.ticket_number || `TCK-${String(t.id).slice(0, 4).toUpperCase()}`,
            subject: t.subject || 'সাপোর্ট রিকোয়েস্ট',
            category: t.category || 'অন্যান্য সহায়তা',
            priority: (t.priority as TicketPriority) || 'medium',
            status: (t.status as TicketStatus) || 'open',
            order_id: t.order_id || null,
            order_number: orderNum,
            transaction_ref: t.transaction_ref || null,
            assigned_to: t.assigned_to || null,
            created_at: t.created_at,
            updated_at: t.updated_at || t.created_at,
            resolved_at: t.resolved_at || null,
            messages,
            unread_by_user: hasUnread,
          };
        });

        // Save fresh DB list into local storage cache
        if (typeof window !== 'undefined' && userId) {
          try {
            localStorage.setItem(`${LOCAL_STORAGE_PREFIX}${userId}`, JSON.stringify(parsedTickets));
          } catch {
            // ignore quota
          }
        }

        return parsedTickets;
      }
    } catch (err) {
      console.warn('Network issue fetching support tickets from Supabase, using cache:', err);
    }
  }

  // Fallback to real cached DB list if offline
  if (localCache.length > 0) {
    return localCache.map(t => ({
      ...t,
      unread_by_user: Boolean(t.messages?.length > 0 && t.messages[t.messages.length - 1].sender === 'support' && !readSet.has(t.id)),
    }));
  }

  return [];
}

/**
 * Creates a brand new support ticket
 */
export async function createSupportTicket({
  userId,
  userName,
  subject,
  category,
  priority,
  message,
  orderNumber,
  orderId,
  transactionRef,
  productName,
  attachment,
}: {
  userId: string;
  userName?: string;
  subject: string;
  category: string;
  priority: TicketPriority;
  message: string;
  orderNumber?: string;
  orderId?: string;
  transactionRef?: string;
  productName?: string;
  attachment?: TicketAttachment | null;
}): Promise<SupportTicket> {
  const ticketNumber = `TCK-${Math.floor(1000 + Math.random() * 9000)}`;
  const now = new Date().toISOString();

  const cleanOrderNum = orderNumber ? orderNumber.trim().replace(/^#/, '') : '';
  const cleanTrxRef = transactionRef ? transactionRef.trim() : '';
  const cleanProduct = productName ? productName.trim() : '';

  // If order number is provided, format into subject for clear cross-compatibility
  let finalSubject = subject.trim();
  if (cleanOrderNum && !finalSubject.includes(cleanOrderNum)) {
    finalSubject = `[#${cleanOrderNum}] ${finalSubject}`;
  }

  // Build structured context lines if extra references were provided
  const contextLines: string[] = [];
  if (cleanOrderNum) contextLines.push(`অর্ডার নম্বর: #${cleanOrderNum}`);
  if (cleanTrxRef) contextLines.push(`ট্রানজেকশন রেফারেন্স: ${cleanTrxRef}`);
  if (cleanProduct) contextLines.push(`প্রোডাক্ট: ${cleanProduct}`);

  const fullMessageText =
    contextLines.length > 0
      ? `${contextLines.join('\n')}\n\n${message.trim()}`
      : message.trim();

  const initialMessageContent = serializeMessage(fullMessageText, attachment);

  let createdTicket: SupportTicket | null = null;

  // Attempt Supabase insert
  if (isSupabaseConfigured() && userId) {
    try {
      const payload: any = {
        user_id: userId,
        ticket_number: ticketNumber,
        subject: finalSubject,
        category,
        priority: priority === 'urgent' ? 'high' : priority, // ensure DB check constraint compliance
        status: 'open',
      };

      const { data: dbTicket, error: ticketErr } = await supabase
        .from('support_tickets')
        .insert(payload)
        .select('id, user_id, ticket_number, subject, category, priority, status, created_at, updated_at')
        .single();

      if (ticketErr) {
        console.error('Supabase ticket insert error:', ticketErr);
      }

      if (!ticketErr && dbTicket) {
        const { data: dbMsg, error: msgErr } = await supabase
          .from('support_messages')
          .insert({
            ticket_id: dbTicket.id,
            user_id: userId,
            sender: 'user',
            message: initialMessageContent,
          })
          .select('id, ticket_id, user_id, sender, message, created_at')
          .maybeSingle();

        if (msgErr) {
          console.error('Supabase initial support message insert error:', msgErr);
        }

        createdTicket = {
          id: dbTicket.id,
          user_id: userId,
          ticket_number: dbTicket.ticket_number,
          subject: dbTicket.subject,
          category: dbTicket.category,
          priority: priority,
          status: 'open',
          order_id: orderId || null,
          order_number: cleanOrderNum || null,
          transaction_ref: cleanTrxRef || null,
          created_at: dbTicket.created_at || now,
          updated_at: dbTicket.updated_at || now,
          messages: [
            {
              id: dbMsg?.id || `msg-${Date.now()}`,
              ticket_id: dbTicket.id,
              user_id: userId,
              sender: 'user',
              message: fullMessageText,
              attachment: attachment || null,
              created_at: dbMsg?.created_at || now,
              timeFormatted: formatTimeBangla(dbMsg?.created_at || now),
            },
          ],
          unread_by_user: false,
        };
      }
    } catch (err) {
      console.warn('Supabase ticket creation exception:', err);
    }
  }

  // If Supabase was unavailable or failed, throw clear error instead of silent fake ticket
  if (!createdTicket) {
    throw new Error('সাপোর্ট টিকেট ডাটাবেসে সেভ করা সম্ভব হয়নি। অনুগ্রহ করে ইন্টারনেট সংযোগ পরীক্ষা করে আবার চেষ্টা করুন।');
  }

  // Update local cache
  if (typeof window !== 'undefined' && userId) {
    try {
      const raw = localStorage.getItem(`${LOCAL_STORAGE_PREFIX}${userId}`);
      const list: SupportTicket[] = raw ? JSON.parse(raw) : [];
      const updatedList = [createdTicket, ...list.filter(t => t.id !== createdTicket!.id)];
      localStorage.setItem(`${LOCAL_STORAGE_PREFIX}${userId}`, JSON.stringify(updatedList));
      markTicketAsReadLocal(userId, createdTicket.id);
    } catch {}
  }

  // Broadcast support updated event
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('bexo_support_updated', { detail: { ticketId: createdTicket.id } }));
  }

  return createdTicket;
}

/**
 * Sends a reply message to an existing ticket
 */
export async function sendTicketReply({
  ticketId,
  userId,
  userName,
  message,
  sender = 'user',
  attachment,
}: {
  ticketId: string;
  userId: string;
  userName?: string;
  message: string;
  sender?: 'user' | 'support';
  attachment?: TicketAttachment | null;
}): Promise<SupportMessage> {
  const now = new Date().toISOString();
  const serialized = serializeMessage(message.trim(), attachment);

  const newMsg: SupportMessage = {
    id: `msg-${Date.now()}`,
    ticket_id: ticketId,
    user_id: userId,
    sender,
    message: message.trim(),
    attachment: attachment || null,
    created_at: now,
    timeFormatted: formatTimeBangla(now),
  };

  if (isSupabaseConfigured() && userId) {
    const { data: dbMsg, error } = await supabase
      .from('support_messages')
      .insert({
        ticket_id: ticketId,
        user_id: userId,
        sender,
        message: serialized,
      })
      .select('id, ticket_id, user_id, sender, message, created_at')
      .maybeSingle();

    if (error) {
      throw new Error('বার্তা পাঠানো যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।');
    }

    if (dbMsg) {
      newMsg.id = dbMsg.id;
      newMsg.created_at = dbMsg.created_at;
      newMsg.timeFormatted = formatTimeBangla(dbMsg.created_at);
    }

    // Update parent ticket updated_at and status
    const nextStatus = sender === 'user' ? 'open' : 'in_progress';
    await supabase
      .from('support_tickets')
      .update({
        updated_at: now,
        status: nextStatus,
      })
      .eq('id', ticketId);
  }

  // Update local cache
  if (typeof window !== 'undefined' && userId) {
    try {
      const raw = localStorage.getItem(`${LOCAL_STORAGE_PREFIX}${userId}`);
      if (raw) {
        const list: SupportTicket[] = JSON.parse(raw);
        const updatedList = list.map(t => {
          if (t.id === ticketId) {
            return {
              ...t,
              updated_at: now,
              status: (t.status === 'resolved' || t.status === 'closed' ? 'open' : t.status) as TicketStatus,
              messages: [...t.messages, newMsg],
            };
          }
          return t;
        });
        localStorage.setItem(`${LOCAL_STORAGE_PREFIX}${userId}`, JSON.stringify(updatedList));
      }
    } catch {}
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('bexo_support_updated', { detail: { ticketId, messageId: newMsg.id } }));
  }

  return newMsg;
}

/**
 * Updates a ticket status (resolved, closed, in_progress, open)
 */
export async function updateTicketStatus({
  ticketId,
  userId,
  newStatus,
}: {
  ticketId: string;
  userId: string;
  newStatus: TicketStatus;
}): Promise<void> {
  const now = new Date().toISOString();

  if (isSupabaseConfigured() && userId) {
    const { error } = await supabase
      .from('support_tickets')
      .update({
        status: newStatus,
        updated_at: now,
      })
      .eq('id', ticketId);

    if (error) {
      throw new Error('টিকেটের স্ট্যাটাস আপডেট করা যায়নি।');
    }
  }

  // Update local cache
  if (typeof window !== 'undefined' && userId) {
    try {
      const raw = localStorage.getItem(`${LOCAL_STORAGE_PREFIX}${userId}`);
      if (raw) {
        const list: SupportTicket[] = JSON.parse(raw);
        const updatedList = list.map(t => {
          if (t.id === ticketId) {
            return {
              ...t,
              status: newStatus,
              updated_at: now,
              resolved_at: newStatus === 'resolved' ? now : t.resolved_at,
            };
          }
          return t;
        });
        localStorage.setItem(`${LOCAL_STORAGE_PREFIX}${userId}`, JSON.stringify(updatedList));
      }
    } catch {}
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('bexo_support_updated', { detail: { ticketId, status: newStatus } }));
  }
}

/**
 * Fetches recent orders for a user to link with a support ticket
 */
export async function fetchUserOrdersForSupport(userId: string): Promise<LinkedOrderSummary[]> {
  if (!userId) return [];

  // Check Supabase first
  if (isSupabaseConfigured()) {
    try {
      const { data, error } = await supabase
        .from('orders')
        .select('id, order_number, customer_name, customer_phone, total_amount, order_status, delivery_status, created_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(20);

      if (!error && Array.isArray(data) && data.length > 0) {
        return data.map((o: any) => ({
          id: o.id,
          order_number: o.order_number,
          customer_name: o.customer_name || 'কাস্টমার',
          customer_phone: o.customer_phone || '',
          total_amount: Number(o.total_amount) || 0,
          order_status: o.order_status || 'Pending',
          delivery_status: o.delivery_status || 'Not Processed',
          created_at: o.created_at,
        }));
      }
    } catch (err) {
      console.warn('Could not fetch orders from Supabase:', err);
    }
  }

  return [];
}
