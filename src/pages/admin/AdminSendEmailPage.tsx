import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Mail,
  Send,
  Search,
  UserCheck,
  FileText,
  Eye,
  Clock,
  CheckCircle2,
  AlertCircle,
  Plus,
  Copy,
  Trash2,
  Edit3,
  RefreshCw,
  X,
  RotateCcw,
  AtSign,
  Sliders,
  Loader2,
  ShoppingBag,
  Check,
  AlertTriangle,
  Users,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { toBengaliNumber } from '../../data/categoryCatalog';
import {
  BUILT_IN_EMAIL_TEMPLATES,
  DEFAULT_SENDER_PROFILES,
  EMAIL_PLACEHOLDERS,
  applyTemplatePlaceholders,
  buildClientPreviewHtml,
  clearSentEmailRecord,
  fetchAdminEmailPreview,
  fetchEmailServerStatus,
  fetchEmailTemplates,
  fetchSenderProfiles,
  fetchSentEmailsHistory,
  saveEmailTemplates,
  saveSenderProfiles,
  sendAdminCustomEmail,
  suggestCorrectedEmail,
  type EmailPlaceholderValues,
  type EmailSenderProfile,
  type EmailServerStatus,
  type EmailTemplate,
  type SentEmailRecord,
} from '../../lib/adminEmailService';
import { GlassButton } from '@/components/liquid-glass';

type ActiveViewTab = 'compose' | 'history' | 'templates' | 'senders';

interface CustomerOption {
  id: string;
  personal_name?: string;
  business_name?: string;
  email?: string;
  mobile_number?: string;
  account_status?: string;
}

interface CustomerOrderOption {
  id: string;
  order_number?: string;
  total_amount?: number;
  order_status?: string;
  created_at?: string;
  order_items?: Array<{ product_name?: string }>;
}

interface RecipientEntry {
  key: string;
  email: string;
  name: string;
  mobile_number?: string;
  userId?: string;
  source: 'customer' | 'manual';
}

interface BatchSendResult {
  recipient: RecipientEntry;
  status: 'sent' | 'failed';
  error?: string;
  from?: string;
}

const EMAIL_VALID_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SAFE_EMAIL_LOOKUP_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

function parseEmailListFromText(raw: string): string[] {
  return raw
    .split(/[\s,;\n\r]+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

/**
 * Returns a clean human name for template tokens like {{customer_name}}.
 * Never returns a raw email address — returns '' so applyTemplatePlaceholders
 * cleanly falls back to 'প্রিয় গ্রাহক'.
 */
function resolveCleanCustomerName(rawName?: string | null, email?: string | null): string {
  const trimmed = String(rawName || '').trim();
  if (!trimmed) return '';
  if (EMAIL_VALID_REGEX.test(trimmed)) return '';
  const emailLower = String(email || '').trim().toLowerCase();
  if (emailLower && trimmed.toLowerCase() === emailLower) return '';
  return trimmed;
}

export default function AdminSendEmailPage() {
  const [searchParams, setSearchParams] = useSearchParams();

  // Active tab
  const [activeTab, setActiveTab] = useState<ActiveViewTab>('compose');

  // Server status
  const [serverStatus, setServerStatus] = useState<EmailServerStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);

  // Sender profiles
  const [senderProfiles, setSenderProfiles] = useState<EmailSenderProfile[]>(DEFAULT_SENDER_PROFILES);
  const [selectedSenderId, setSelectedSenderId] = useState<string>('builtin_support');
  const [customReplyTo, setCustomReplyTo] = useState<string>('');

  // Add/Edit Sender Modal
  const [isSenderModalOpen, setIsSenderModalOpen] = useState(false);
  const [editingSender, setEditingSender] = useState<EmailSenderProfile | null>(null);
  const [senderFormLabel, setSenderFormLabel] = useState('');
  const [senderFormDisplayName, setSenderFormDisplayName] = useState('BexoBD Dropshipping');
  const [senderFormEmail, setSenderFormEmail] = useState('');
  const [senderFormReplyTo, setSenderFormReplyTo] = useState('');
  const [senderFormUseRelay, setSenderFormUseRelay] = useState(false);
  const [senderFormIsDefault, setSenderFormIsDefault] = useState(false);
  const [savingSender, setSavingSender] = useState(false);

  // Recipient state (supports single or multiple mixed customer + manual recipients)
  const [recipientMode, setRecipientMode] = useState<'customer' | 'manual'>('customer');
  const [customerSearch, setCustomerSearch] = useState('');
  const [customers, setCustomers] = useState<CustomerOption[]>([]);
  const [loadingCustomers, setLoadingCustomers] = useState(false);
  const [recipients, setRecipients] = useState<RecipientEntry[]>([]);
  const [isAddingMoreRecipients, setIsAddingMoreRecipients] = useState(false);
  const [manualEmail, setManualEmail] = useState('');
  const [manualName, setManualName] = useState('');
  const [autoPersonalizeBatch, setAutoPersonalizeBatch] = useState(true);
  const [previewRecipientIdx, setPreviewRecipientIdx] = useState(0);

  // Customer orders for order placeholder autofill (per-recipient cache prevents cross-contamination)
  const [customerOrders, setCustomerOrders] = useState<CustomerOrderOption[]>([]);
  const [selectedOrderId, setSelectedOrderId] = useState<string>('');
  const [recipientOrdersMap, setRecipientOrdersMap] = useState<
    Record<string, CustomerOrderOption | null>
  >({});
  const [orderSourceUserId, setOrderSourceUserId] = useState<string | null>(null);

  // Templates
  const [templates, setTemplates] = useState<EmailTemplate[]>(BUILT_IN_EMAIL_TEMPLATES);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('wrong_email_bn');

  // Template editor modal
  const [isTemplateModalOpen, setIsTemplateModalOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<EmailTemplate | null>(null);
  const [tplFormName, setTplFormName] = useState('');
  const [tplFormCategory, setTplFormCategory] = useState<EmailTemplate['category']>('custom');
  const [tplFormDescription, setTplFormDescription] = useState('');
  const [tplFormSubject, setTplFormSubject] = useState('');
  const [tplFormBody, setTplFormBody] = useState('');
  const [savingTemplate, setSavingTemplate] = useState(false);

  // Placeholder state
  const [showPlaceholderEditor, setShowPlaceholderEditor] = useState(true);
  const [placeholders, setPlaceholders] = useState<EmailPlaceholderValues>({
    customer_name: '',
    customer_email: '',
    wrong_email: '',
    correct_email: '',
    order_id: '',
    product_name: '',
    amount: '',
  });

  // Composer subject & body
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [batchProgress, setBatchProgress] = useState<{
    total: number;
    current: number;
    currentEmail: string;
  } | null>(null);
  const [batchResults, setBatchResults] = useState<BatchSendResult[]>([]);

  // Preview Modal
  const [isPreviewModalOpen, setIsPreviewModalOpen] = useState(false);
  const [previewHtml, setPreviewHtml] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);

  // Sent History
  const [sentHistory, setSentHistory] = useState<SentEmailRecord[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [historySearch, setHistorySearch] = useState('');
  const [historyStatusFilter, setHistoryStatusFilter] = useState<'all' | 'sent' | 'failed'>('all');
  const [inspectingRecord, setInspectingRecord] = useState<SentEmailRecord | null>(null);

  // Toast / Feedback
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const showFeedback = useCallback((type: 'success' | 'error', text: string) => {
    setFeedback({ type, text });
  }, []);

  useEffect(() => {
    if (!feedback) return;
    const timer = setTimeout(() => setFeedback(null), 6500);
    return () => clearTimeout(timer);
  }, [feedback]);

  const activeSender = useMemo(() => {
    return (
      senderProfiles.find((s) => s.id === selectedSenderId) ||
      senderProfiles.find((s) => s.isDefault) ||
      senderProfiles[0] ||
      DEFAULT_SENDER_PROFILES[0]
    );
  }, [senderProfiles, selectedSenderId]);

  const activeTemplate = useMemo(() => {
    return templates.find((t) => t.id === selectedTemplateId) || null;
  }, [templates, selectedTemplateId]);

  // Valid pending manual email (so single manual entry still works without clicking "+")
  const pendingManualRecipient = useMemo<RecipientEntry | null>(() => {
    const cleanEmail = manualEmail.trim();
    if (!EMAIL_VALID_REGEX.test(cleanEmail)) return null;
    const lower = cleanEmail.toLowerCase();
    if (recipients.some((r) => r.email.toLowerCase() === lower)) return null;
    return {
      key: `manual_${lower}`,
      email: cleanEmail,
      name: resolveCleanCustomerName(manualName, cleanEmail),
      source: 'manual',
    };
  }, [manualEmail, manualName, recipients]);

  // All valid recipients that will actually be sent to
  const activeRecipients = useMemo<RecipientEntry[]>(() => {
    const validSaved = recipients.filter((r) => EMAIL_VALID_REGEX.test(r.email.trim()));
    if (recipientMode === 'manual' && pendingManualRecipient) {
      return [...validSaved, pendingManualRecipient];
    }
    return validSaved;
  }, [recipients, recipientMode, pendingManualRecipient]);

  // Primary customer recipient (used for existing order lookup & placeholder autofill)
  const selectedCustomer = useMemo<CustomerOption | null>(() => {
    const firstCustomer = activeRecipients.find((r) => r.source === 'customer' && r.userId);
    if (!firstCustomer) return null;
    return {
      id: firstCustomer.userId!,
      personal_name: resolveCleanCustomerName(firstCustomer.name, firstCustomer.email),
      email: firstCustomer.email,
      mobile_number: firstCustomer.mobile_number,
    };
  }, [activeRecipients]);

  const primaryRecipient = activeRecipients[0] || null;
  const isMultiRecipient = activeRecipients.length > 1;

  const safePreviewIdx =
    activeRecipients.length > 0
      ? Math.min(previewRecipientIdx, activeRecipients.length - 1)
      : 0;
  const previewRecipient = activeRecipients[safePreviewIdx] || null;

  const resolvedRecipientEmail = useMemo(() => {
    return primaryRecipient ? primaryRecipient.email.trim() : manualEmail.trim();
  }, [primaryRecipient, manualEmail]);

  const resolvedRecipientName = useMemo(() => {
    if (primaryRecipient) {
      return resolveCleanCustomerName(primaryRecipient.name, primaryRecipient.email);
    }
    return resolveCleanCustomerName(manualName, manualEmail);
  }, [primaryRecipient, manualName, manualEmail]);

  const isRecipientValid = activeRecipients.length > 0;
  const canSend =
    isRecipientValid && subject.trim().length > 0 && body.trim().length > 0 && !sending;

  const selectedEmailSet = useMemo(
    () => new Set(recipients.map((r) => r.email.trim().toLowerCase())),
    [recipients]
  );

  // Initial load: status, senders, templates, history
  useEffect(() => {
    let mounted = true;

    async function init() {
      try {
        const [statusRes, sendersRes, tplRes, historyRes] = await Promise.all([
          fetchEmailServerStatus().catch(() => null),
          fetchSenderProfiles(),
          fetchEmailTemplates(),
          fetchSentEmailsHistory(),
        ]);

        if (!mounted) return;
        if (statusRes) setServerStatus(statusRes);
        setSenderProfiles(sendersRes);
        const defaultSender = sendersRes.find((s) => s.isDefault) || sendersRes[0];
        if (defaultSender) {
          setSelectedSenderId(defaultSender.id);
          setCustomReplyTo(defaultSender.replyTo || '');
        }
        setTemplates(tplRes);
        setSentHistory(historyRes);

        // Load initial default template if nothing typed yet
        const initialTpl = tplRes.find((t) => t.id === 'wrong_email_bn') || tplRes[0];
        if (initialTpl) {
          setSelectedTemplateId(initialTpl.id);
        }
      } finally {
        if (mounted) {
          setLoadingStatus(false);
          setLoadingHistory(false);
        }
      }
    }

    void init();
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    const tabParam = searchParams.get('tab');
    if (tabParam === 'senders' || tabParam === 'templates' || tabParam === 'history' || tabParam === 'compose') {
      setActiveTab(tabParam);
    }
  }, [searchParams]);

  // Handle query params from Customers/Users list ("Send Email" button on user row)
  useEffect(() => {
    const paramUserId = searchParams.get('userId')?.trim();
    const paramEmail = searchParams.get('email')?.trim();
    const paramName = searchParams.get('name')?.trim();

    if (!paramUserId && !paramEmail) return;

    async function loadPreselectedCustomer() {
      if (paramUserId) {
        const { data } = await supabase
          .from('profiles')
          .select('id, personal_name, business_name, email, mobile_number, account_status')
          .eq('id', paramUserId)
          .maybeSingle();

        if (data && data.email) {
          const email = String(data.email).trim();
          const name = resolveCleanCustomerName(
            data.personal_name || data.business_name,
            email
          );
          setRecipientMode('customer');
          setRecipients([
            {
              key: `customer_${data.id}`,
              email,
              name,
              mobile_number: data.mobile_number,
              userId: data.id,
              source: 'customer',
            },
          ]);
          setIsAddingMoreRecipients(false);
          setActiveTab('compose');
          return;
        }
      }

      if (paramEmail) {
        const clean = paramEmail.trim();
        if (EMAIL_VALID_REGEX.test(clean)) {
          setRecipientMode('manual');
          setRecipients([
            {
              key: `manual_${clean.toLowerCase()}`,
              email: clean,
              name: resolveCleanCustomerName(paramName, clean),
              source: 'manual',
            },
          ]);
          setManualEmail('');
          setManualName('');
        } else {
          setRecipientMode('manual');
          setManualEmail(paramEmail);
          if (paramName) setManualName(paramName);
        }
        setActiveTab('compose');
      }
    }

    void loadPreselectedCustomer();
  }, [searchParams]);

  // Search customers from Supabase
  const loadCustomers = useCallback(async (searchTerm: string) => {
    setLoadingCustomers(true);
    try {
      let query = supabase
        .from('profiles')
        .select('id, personal_name, business_name, email, mobile_number, account_status')
        .order('created_at', { ascending: false })
        .limit(40);

      const q = searchTerm.trim();
      if (q) {
        query = query.or(
          `personal_name.ilike.%${q}%,business_name.ilike.%${q}%,email.ilike.%${q}%,mobile_number.ilike.%${q}%`
        );
      }

      const { data, error } = await query;
      if (!error && data) {
        setCustomers(data);
      }
    } catch (err) {
      console.error('Error searching customers:', err);
    } finally {
      setLoadingCustomers(false);
    }
  }, []);

  useEffect(() => {
    if (recipientMode === 'customer' && (recipients.length === 0 || isAddingMoreRecipients)) {
      const timer = setTimeout(() => {
        void loadCustomers(customerSearch);
      }, 220);
      return () => clearTimeout(timer);
    }
  }, [recipientMode, customerSearch, loadCustomers, recipients.length, isAddingMoreRecipients]);

  // Helper: Look up Supabase profiles matching raw email addresses (case-insensitive)
  const lookupProfilesByEmails = useCallback(
    async (emails: string[]): Promise<Map<string, CustomerOption>> => {
      const resultMap = new Map<string, CustomerOption>();
      const safeEmails = Array.from(
        new Set(
          emails
            .map((e) => String(e || '').trim().toLowerCase())
            .filter((e) => SAFE_EMAIL_LOOKUP_REGEX.test(e))
        )
      );
      if (safeEmails.length === 0) return resultMap;

      // Batch in chunks of 20 to keep URL query lengths well within PostgREST limits
      for (let i = 0; i < safeEmails.length; i += 20) {
        const chunk = safeEmails.slice(i, i + 20);
        const orFilter = chunk.map((em) => `email.ilike.${em}`).join(',');
        try {
          const { data, error } = await supabase
            .from('profiles')
            .select('id, personal_name, business_name, email, mobile_number, account_status')
            .or(orFilter);

          if (!error && Array.isArray(data)) {
            for (const row of data as CustomerOption[]) {
              const rowEmail = String(row.email || '').trim().toLowerCase();
              if (rowEmail && chunk.includes(rowEmail)) {
                resultMap.set(rowEmail, row);
              }
            }
          }
        } catch (err) {
          console.warn('Profile lookup skipped:', err);
        }
      }

      return resultMap;
    },
    []
  );

  // Helper: Fetch latest order for a single customer userId
  const fetchLatestOrderForUser = useCallback(
    async (userId: string): Promise<CustomerOrderOption | null> => {
      try {
        const { data, error } = await supabase
          .from('orders')
          .select('id, order_number, total_amount, order_status, created_at, order_items(product_name)')
          .eq('user_id', userId)
          .order('created_at', { ascending: false })
          .limit(1);

        if (!error && Array.isArray(data) && data.length > 0) {
          return data[0] as CustomerOrderOption;
        }
      } catch (err) {
        console.warn('Latest order lookup skipped:', err);
      }
      return null;
    },
    []
  );

  // Automatically hydrate manual recipients from Supabase profiles so real names & orders sync
  const manualEmailsNeedingLookupKey = useMemo(() => {
    return recipients
      .filter((r) => !r.userId && SAFE_EMAIL_LOOKUP_REGEX.test(r.email.trim().toLowerCase()))
      .map((r) => r.email.trim().toLowerCase())
      .sort()
      .join('|');
  }, [recipients]);

  const checkedProfileEmailsRef = React.useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!manualEmailsNeedingLookupKey) return;
    const emailsToCheck = manualEmailsNeedingLookupKey
      .split('|')
      .filter((e) => e && !checkedProfileEmailsRef.current.has(e));
    if (emailsToCheck.length === 0) return;

    emailsToCheck.forEach((e) => checkedProfileEmailsRef.current.add(e));
    let cancelled = false;

    void lookupProfilesByEmails(emailsToCheck).then((matchedMap) => {
      if (cancelled || matchedMap.size === 0) return;
      setRecipients((prev) =>
        prev.map((r) => {
          const match = matchedMap.get(r.email.trim().toLowerCase());
          if (!match) return r;
          const profileName = resolveCleanCustomerName(
            match.personal_name || match.business_name,
            r.email
          );
          const currentClean = resolveCleanCustomerName(r.name, r.email);
          return {
            ...r,
            key: `customer_${match.id}`,
            name: currentClean || profileName,
            mobile_number: r.mobile_number || match.mobile_number,
            userId: match.id,
            source: 'customer',
          };
        })
      );
    });

    return () => {
      cancelled = true;
    };
  }, [manualEmailsNeedingLookupKey, lookupProfilesByEmails]);

  // Automatically fetch & cache latest order for EVERY customer recipient in the list
  const uncachedOrderUserIdsKey = useMemo(() => {
    return Array.from(
      new Set(
        activeRecipients
          .map((r) => r.userId)
          .filter((uid): uid is string => Boolean(uid) && !(uid! in recipientOrdersMap))
      )
    )
      .sort()
      .join('|');
  }, [activeRecipients, recipientOrdersMap]);

  useEffect(() => {
    if (!uncachedOrderUserIdsKey) return;
    const userIds = uncachedOrderUserIdsKey.split('|').filter(Boolean);
    let cancelled = false;

    Promise.all(
      userIds.map(async (uid) => ({
        uid,
        order: await fetchLatestOrderForUser(uid),
      }))
    ).then((pairs) => {
      if (cancelled) return;
      setRecipientOrdersMap((prev) => {
        const next = { ...prev };
        for (const pair of pairs) {
          next[pair.uid] = pair.order;
        }
        return next;
      });
    });

    return () => {
      cancelled = true;
    };
  }, [uncachedOrderUserIdsKey, fetchLatestOrderForUser]);

  // Load recent orders & auto-fill primary customer placeholders cleanly (no stale carryover!)
  useEffect(() => {
    const email = resolvedRecipientEmail;
    const cleanName = resolveCleanCustomerName(resolvedRecipientName, email);
    const suggested = email ? suggestCorrectedEmail(email) : '';

    setPlaceholders((prev) => ({
      ...prev,
      customer_name: cleanName,
      customer_email: email || '',
      wrong_email: email || '',
      correct_email: suggested || '',
    }));

    if (selectedCustomer?.id) {
      let cancelled = false;
      supabase
        .from('orders')
        .select('id, order_number, total_amount, order_status, created_at, order_items(product_name)')
        .eq('user_id', selectedCustomer.id)
        .order('created_at', { ascending: false })
        .limit(10)
        .then(({ data }) => {
          if (cancelled) return;
          const list = (data as CustomerOrderOption[]) || [];
          setCustomerOrders(list);
          if (list.length > 0) {
            const first = list[0];
            setSelectedOrderId(first.id);
            setOrderSourceUserId(selectedCustomer.id);
            setRecipientOrdersMap((prev) => ({ ...prev, [selectedCustomer.id]: first }));
            const firstProduct = first.order_items?.[0]?.product_name || '';
            setPlaceholders((prev) => ({
              ...prev,
              order_id: first.order_number || first.id.slice(0, 8).toUpperCase(),
              product_name: firstProduct,
              amount: first.total_amount ? String(first.total_amount) : '',
            }));
          } else {
            setSelectedOrderId('');
            setRecipientOrdersMap((prev) => ({ ...prev, [selectedCustomer.id]: null }));
            setOrderSourceUserId((prevUid) => {
              if (prevUid && prevUid !== selectedCustomer.id) {
                setPlaceholders((prev) => ({
                  ...prev,
                  order_id: '',
                  product_name: '',
                  amount: '',
                }));
              }
              return null;
            });
          }
        });
      return () => {
        cancelled = true;
      };
    } else {
      setCustomerOrders([]);
      setSelectedOrderId('');
      if (orderSourceUserId) {
        setPlaceholders((prev) => ({
          ...prev,
          order_id: '',
          product_name: '',
          amount: '',
        }));
        setOrderSourceUserId(null);
      }
    }
  }, [selectedCustomer?.id, resolvedRecipientEmail, resolvedRecipientName]);

  // Helper to load a template into editor with current placeholder values
  const applyTemplateToEditor = useCallback(
    (tpl: EmailTemplate, overridePlaceholders?: EmailPlaceholderValues) => {
      const vals = overridePlaceholders || placeholders;
      setSelectedTemplateId(tpl.id);
      setSubject(applyTemplatePlaceholders(tpl.subject, vals));
      setBody(applyTemplatePlaceholders(tpl.body, vals));
    },
    [placeholders]
  );

  // Auto-load initial template once when customer or initial template settles if editor is still empty
  useEffect(() => {
    if (!subject && !body && activeTemplate && activeTemplate.id !== 'blank_custom') {
      setSubject(applyTemplatePlaceholders(activeTemplate.subject, placeholders));
      setBody(applyTemplatePlaceholders(activeTemplate.body, placeholders));
    }
  }, [activeTemplate, placeholders.customer_name, placeholders.customer_email]);

  const handleSelectOrder = (orderId: string) => {
    setSelectedOrderId(orderId);
    const found = customerOrders.find((o) => o.id === orderId);
    if (!found) return;
    const nextPlaceholders: EmailPlaceholderValues = {
      ...placeholders,
      order_id: found.order_number || found.id.slice(0, 8).toUpperCase(),
      product_name: found.order_items?.[0]?.product_name || placeholders.product_name,
      amount: found.total_amount ? String(found.total_amount) : placeholders.amount,
    };
    setPlaceholders(nextPlaceholders);
    if (activeTemplate) {
      applyTemplateToEditor(activeTemplate, nextPlaceholders);
    }
  };

  const buildPersonalizedMessageForRecipient = useCallback(
    (
      recipient: RecipientEntry,
      baseSubject: string,
      baseBody: string,
      useAutoPersonalize: boolean,
      options?: {
        isBatch?: boolean;
        orderOverride?: CustomerOrderOption | null;
        hasOrderOverride?: boolean;
      }
    ): { subject: string; body: string } => {
      if (!useAutoPersonalize) {
        return { subject: baseSubject, body: baseBody };
      }

      const email = recipient.email.trim();
      const cleanName = resolveCleanCustomerName(recipient.name, email);
      const suggested = suggestCorrectedEmail(email);
      const isBatchMode = Boolean(options?.isBatch);

      const resolvedOrder = options?.hasOrderOverride
        ? options.orderOverride
        : recipient.userId && recipient.userId in recipientOrdersMap
        ? recipientOrdersMap[recipient.userId]
        : undefined;

      const isDifferentFromOrderSource =
        Boolean(orderSourceUserId) && recipient.userId !== orderSourceUserId;

      const orderIdVal = resolvedOrder
        ? resolvedOrder.order_number || resolvedOrder.id.slice(0, 8).toUpperCase()
        : isBatchMode && isDifferentFromOrderSource
        ? ''
        : placeholders.order_id;

      const productNameVal = resolvedOrder
        ? resolvedOrder.order_items?.[0]?.product_name || ''
        : isBatchMode && isDifferentFromOrderSource
        ? ''
        : placeholders.product_name;

      const amountVal = resolvedOrder
        ? resolvedOrder.total_amount
          ? String(resolvedOrder.total_amount)
          : ''
        : isBatchMode && isDifferentFromOrderSource
        ? ''
        : placeholders.amount;

      const perRecipientValues: EmailPlaceholderValues = {
        customer_name: cleanName,
        customer_email: email,
        wrong_email: email,
        correct_email: isBatchMode
          ? suggested !== email
            ? suggested
            : email
          : placeholders.correct_email.trim() || suggested || email,
        order_id: orderIdVal,
        product_name: productNameVal,
        amount: amountVal,
      };

      if (activeTemplate && activeTemplate.id !== 'blank_custom') {
        return {
          subject: applyTemplatePlaceholders(activeTemplate.subject, perRecipientValues),
          body: applyTemplatePlaceholders(activeTemplate.body, perRecipientValues),
        };
      }

      return {
        subject: applyTemplatePlaceholders(baseSubject, perRecipientValues),
        body: applyTemplatePlaceholders(baseBody, perRecipientValues),
      };
    },
    [placeholders, activeTemplate, recipientOrdersMap, orderSourceUserId]
  );

  const handleUpdateRecipientName = (key: string, nextName: string) => {
    setRecipients((prev) =>
      prev.map((r) => (r.key === key ? { ...r, name: nextName } : r))
    );
  };

  const handleToggleCustomerRecipient = (c: CustomerOption) => {
    const email = String(c.email || '').trim();
    if (!EMAIL_VALID_REGEX.test(email)) {
      showFeedback('error', 'এই কাস্টমারের বৈধ ইমেইল ঠিকানা নেই।');
      return;
    }

    const emailLower = email.toLowerCase();
    const exists = recipients.some((r) => r.email.toLowerCase() === emailLower);

    if (exists) {
      const next = recipients.filter((r) => r.email.toLowerCase() !== emailLower);
      setRecipients(next);
      setPreviewRecipientIdx(0);
      return;
    }

    const cleanName = resolveCleanCustomerName(
      c.personal_name || c.business_name,
      email
    );
    const entry: RecipientEntry = {
      key: `customer_${c.id}`,
      email,
      name: cleanName,
      mobile_number: c.mobile_number,
      userId: c.id,
      source: 'customer',
    };

    const wasEmpty = recipients.length === 0;
    setRecipients((prev) => [...prev, entry]);
    setBatchResults([]);

    // Sync template placeholders for the first selected customer
    if (wasEmpty) {
      const suggested = suggestCorrectedEmail(email);
      const nextVals: EmailPlaceholderValues = {
        ...placeholders,
        customer_name: cleanName,
        customer_email: email,
        wrong_email: email,
        correct_email: suggested !== email ? suggested : email,
        order_id: '',
        product_name: '',
        amount: '',
      };
      setPlaceholders(nextVals);
      if (activeTemplate && activeTemplate.id !== 'blank_custom') {
        applyTemplateToEditor(activeTemplate, nextVals);
      }
      // Collapse cleanly on the very first pick; when adding more via "+", keep open for rapid multi-select!
      if (!isAddingMoreRecipients) {
        setIsAddingMoreRecipients(false);
      }
    }
  };

  const handleAddAllVisibleCustomers = () => {
    const existingLower = new Set(recipients.map((r) => r.email.toLowerCase()));
    const toAdd: RecipientEntry[] = [];

    for (const c of customers) {
      const email = String(c.email || '').trim();
      if (!EMAIL_VALID_REGEX.test(email)) continue;
      const lower = email.toLowerCase();
      if (existingLower.has(lower)) continue;
      existingLower.add(lower);
      toAdd.push({
        key: `customer_${c.id}`,
        email,
        name: resolveCleanCustomerName(c.personal_name || c.business_name, email),
        mobile_number: c.mobile_number,
        userId: c.id,
        source: 'customer',
      });
    }

    if (toAdd.length === 0) {
      showFeedback('error', 'যোগ করার মতো নতুন কোনো বৈধ ইমেইল নেই।');
      return;
    }

    setRecipients((prev) => [...prev, ...toAdd]);
    setBatchResults([]);
    showFeedback('success', `${toBengaliNumber(toAdd.length)} জন কাস্টমার তালিকা থেকে যোগ করা হয়েছে।`);
  };

  const handleRemoveRecipient = (key: string) => {
    setRecipients((prev) => {
      const next = prev.filter((r) => r.key !== key);
      if (next.length === 0) {
        setIsAddingMoreRecipients(false);
        setSearchParams({}, { replace: true });
      }
      return next;
    });
    setPreviewRecipientIdx(0);
    setBatchResults([]);
  };

  const handleClearAllRecipients = () => {
    setRecipients([]);
    setIsAddingMoreRecipients(false);
    setPreviewRecipientIdx(0);
    setBatchResults([]);
    setSearchParams({}, { replace: true });
  };

  const handleAddManualRecipients = (rawEmailText?: string, overrideName?: string) => {
    const sourceText = rawEmailText ?? manualEmail;
    const tokens = parseEmailListFromText(sourceText);
    if (tokens.length === 0) {
      showFeedback('error', 'অন্তত একটি বৈধ ইমেইল ঠিকানা লিখুন।');
      return;
    }

    const existingLower = new Set(recipients.map((r) => r.email.toLowerCase()));
    const validToAdd: RecipientEntry[] = [];
    let invalidCount = 0;
    let duplicateCount = 0;

    for (const token of tokens) {
      if (!EMAIL_VALID_REGEX.test(token)) {
        invalidCount += 1;
        continue;
      }
      const lower = token.toLowerCase();
      if (existingLower.has(lower)) {
        duplicateCount += 1;
        continue;
      }
      existingLower.add(lower);
      const cleanName =
        tokens.length === 1
          ? resolveCleanCustomerName(overrideName ?? manualName, token)
          : '';
      validToAdd.push({
        key: `manual_${lower}`,
        email: token,
        name: cleanName,
        source: 'manual',
      });
    }

    if (validToAdd.length === 0) {
      if (duplicateCount > 0 && invalidCount === 0) {
        showFeedback('error', 'এই ইমেইলটি ইতিমধ্যেই প্রাপক তালিকায় যুক্ত আছে।');
      } else {
        showFeedback('error', 'সঠিক ফরম্যাটের কোনো ইমেইল ঠিকানা পাওয়া যায়নি।');
      }
      return;
    }

    const wasEmpty = recipients.length === 0;
    setRecipients((prev) => [...prev, ...validToAdd]);
    setManualEmail('');
    setManualName('');
    setBatchResults([]);

    if (wasEmpty) {
      const first = validToAdd[0];
      const suggested = suggestCorrectedEmail(first.email);
      const nextVals: EmailPlaceholderValues = {
        ...placeholders,
        customer_name: resolveCleanCustomerName(first.name, first.email),
        customer_email: first.email,
        wrong_email: first.email,
        correct_email: suggested !== first.email ? suggested : first.email,
        order_id: '',
        product_name: '',
        amount: '',
      };
      setPlaceholders(nextVals);
      if (activeTemplate && activeTemplate.id !== 'blank_custom') {
        applyTemplateToEditor(activeTemplate, nextVals);
      }
    }

    const extraNote =
      invalidCount > 0 ? ` (${toBengaliNumber(invalidCount)} টি অবৈধ বাদ দেওয়া হয়েছে)` : '';
    showFeedback(
      'success',
      `${toBengaliNumber(validToAdd.length)} টি ইমেইল প্রাপক তালিকায় যোগ হয়েছে${extraNote}।`
    );
  };

  const handleReapplyPlaceholders = () => {
    if (!activeTemplate) return;
    applyTemplateToEditor(activeTemplate, placeholders);
    showFeedback('success', 'প্লেসহোল্ডার মান অনুযায়ী ইমেইল আপডেট হয়েছে।');
  };

  const handleInsertPlaceholderToken = (token: string) => {
    setBody((prev) => (prev ? `${prev}${prev.endsWith(' ') || prev.endsWith('\n') ? '' : ' '}${token}` : token));
  };

  const activePreviewContent = useMemo(() => {
    if (isMultiRecipient && previewRecipient && autoPersonalizeBatch) {
      return buildPersonalizedMessageForRecipient(previewRecipient, subject, body, true, {
        isBatch: true,
      });
    }
    if (!isMultiRecipient && previewRecipient && activeTemplate && activeTemplate.id !== 'blank_custom') {
      // Preview stays synced with the single recipient's exact clean content
      return { subject, body };
    }
    return { subject, body };
  }, [
    isMultiRecipient,
    previewRecipient,
    autoPersonalizeBatch,
    buildPersonalizedMessageForRecipient,
    activeTemplate,
    subject,
    body,
  ]);

  const handleOpenPreviewModal = async () => {
    setIsPreviewModalOpen(true);
    setPreviewLoading(true);
    try {
      const res = await fetchAdminEmailPreview({
        subject: activePreviewContent.subject.trim() || '(বিষয় লেখা হয়নি)',
        body: activePreviewContent.body,
        senderName: activeSender.displayName,
        senderEmail: activeSender.email,
      });
      setPreviewHtml(res.html);
    } catch {
      setPreviewHtml(
        buildClientPreviewHtml({
          subject: activePreviewContent.subject,
          body: activePreviewContent.body,
          senderName: activeSender.displayName,
          senderEmail: activeSender.email,
        })
      );
    } finally {
      setPreviewLoading(false);
    }
  };

  const liveSidePreviewHtml = useMemo(() => {
    return buildClientPreviewHtml({
      subject: activePreviewContent.subject,
      body: activePreviewContent.body,
      senderName: activeSender.displayName,
      senderEmail: activeSender.email,
    });
  }, [activePreviewContent, activeSender]);

  const sendToRecipientList = async (targets: RecipientEntry[]) => {
    if (targets.length === 0 || !subject.trim() || !body.trim()) return;

    setSending(true);
    setFeedback(null);
    setBatchResults([]);

    const activeEmailLower = activeSender.email.trim().toLowerCase();
    const isOwnBexoSender =
      activeEmailLower.endsWith('@bexobd.online') || activeEmailLower.endsWith('.bexobd.online');
    const rawReplyTo = (customReplyTo.trim() || activeSender.replyTo || '').trim();
    const effectiveReplyTo =
      rawReplyTo && rawReplyTo.toLowerCase() !== activeEmailLower ? rawReplyTo : undefined;

    const isBatch = targets.length > 1;
    const results: BatchSendResult[] = [];
    let successTotal = 0;
    let failedTotal = 0;
    let lastFrom = activeSender.email;

    try {
      // Pre-sync Supabase profiles for any manual email(s) not yet matched so tokens are guaranteed fresh
      const unhydratedEmails = targets
        .filter((t) => !t.userId && SAFE_EMAIL_LOOKUP_REGEX.test(t.email.trim().toLowerCase()))
        .map((t) => t.email.trim().toLowerCase());
      const freshProfilesMap =
        unhydratedEmails.length > 0
          ? await lookupProfilesByEmails(unhydratedEmails)
          : new Map<string, CustomerOption>();

      const localOrdersCache: Record<string, CustomerOrderOption | null> = {
        ...recipientOrdersMap,
      };
      const hydratedTargets: RecipientEntry[] = targets.map((t) => {
        if (t.userId) return t;
        const match = freshProfilesMap.get(t.email.trim().toLowerCase());
        if (!match) return t;
        const profileName = resolveCleanCustomerName(
          match.personal_name || match.business_name,
          t.email
        );
        const existingClean = resolveCleanCustomerName(t.name, t.email);
        return {
          ...t,
          key: `customer_${match.id}`,
          name: existingClean || profileName,
          mobile_number: t.mobile_number || match.mobile_number,
          userId: match.id,
          source: 'customer',
        };
      });

      // Persist newly discovered profile matches back into the UI recipient list
      if (freshProfilesMap.size > 0) {
        setRecipients((prev) =>
          prev.map((r) => {
            const match = freshProfilesMap.get(r.email.trim().toLowerCase());
            if (!match) return r;
            const profileName = resolveCleanCustomerName(
              match.personal_name || match.business_name,
              r.email
            );
            const existingClean = resolveCleanCustomerName(r.name, r.email);
            return {
              ...r,
              key: `customer_${match.id}`,
              name: existingClean || profileName,
              mobile_number: r.mobile_number || match.mobile_number,
              userId: match.id,
              source: 'customer',
            };
          })
        );
      }

      for (let i = 0; i < hydratedTargets.length; i += 1) {
        const target = hydratedTargets[i];
        if (isBatch) {
          setBatchProgress({
            total: hydratedTargets.length,
            current: i + 1,
            currentEmail: target.email,
          });
        }

        // Guarantee this recipient's own latest order is synced before composing their email
        let hasOrderOverride = false;
        let orderOverride: CustomerOrderOption | null = null;
        if (isBatch && autoPersonalizeBatch && target.userId) {
          if (target.userId in localOrdersCache) {
            orderOverride = localOrdersCache[target.userId];
          } else {
            orderOverride = await fetchLatestOrderForUser(target.userId);
            localOrdersCache[target.userId] = orderOverride;
            setRecipientOrdersMap((prev) => ({
              ...prev,
              [target.userId!]: orderOverride,
            }));
          }
          hasOrderOverride = true;
        }

        const freshlyHydratedSingle = !isBatch && freshProfilesMap.has(target.email.trim().toLowerCase());
        const usePersonalization =
          (isBatch && autoPersonalizeBatch) ||
          (freshlyHydratedSingle && Boolean(activeTemplate && activeTemplate.id !== 'blank_custom'));

        const personalized = buildPersonalizedMessageForRecipient(
          target,
          subject.trim(),
          body.trim(),
          usePersonalization,
          { isBatch: isBatch || freshlyHydratedSingle, orderOverride, hasOrderOverride }
        );

        const cleanRecipientName = resolveCleanCustomerName(target.name, target.email);

        try {
          const res = await sendAdminCustomEmail({
            recipientEmail: target.email,
            recipientName: cleanRecipientName || 'প্রিয় গ্রাহক',
            recipientUserId: target.source === 'customer' ? target.userId : undefined,
            senderName: activeSender.displayName,
            senderEmail: activeSender.email,
            replyTo: effectiveReplyTo,
            useEnvFromRelay: !isOwnBexoSender && Boolean(activeSender.useEnvFromRelay),
            subject: personalized.subject.trim() || subject.trim(),
            body: personalized.body.trim() || body.trim(),
            templateId: activeTemplate?.id,
            templateName: activeTemplate?.name || 'কাস্টম ইমেইল',
          });

          if (res.record) {
            setSentHistory((prev) => [res.record!, ...prev.filter((r) => r.id !== res.record!.id)]);
          }

          if (res.success) {
            successTotal += 1;
            if (res.from) lastFrom = res.from;
            results.push({ recipient: target, status: 'sent', from: res.from });
          } else {
            failedTotal += 1;
            results.push({
              recipient: target,
              status: 'failed',
              error: res.error || 'ইমেইল পাঠানো ব্যর্থ হয়েছে।',
            });
          }
        } catch (err: any) {
          failedTotal += 1;
          results.push({
            recipient: target,
            status: 'failed',
            error: err?.message || 'ইমেইল পাঠাতে সমস্যা হয়েছে।',
          });
        }

        if (isBatch) {
          setBatchResults([...results]);
        }
      }

      if (!isBatch) {
        const single = results[0];
        if (single?.status === 'sent') {
          showFeedback(
            'success',
            `${single.recipient.email} ঠিকানায় সফলভাবে ইমেইল পাঠানো হয়েছে (${lastFrom})!`
          );
        } else {
          showFeedback('error', single?.error || 'ইমেইল পাঠানো ব্যর্থ হয়েছে।');
        }
      } else if (failedTotal === 0) {
        showFeedback(
          'success',
          `সকল ${toBengaliNumber(successTotal)} জন প্রাপককে সফলভাবে ইমেইল পাঠানো হয়েছে (${lastFrom})!`
        );
      } else if (successTotal > 0) {
        showFeedback(
          'error',
          `${toBengaliNumber(successTotal)} টি সফল হয়েছে, ${toBengaliNumber(failedTotal)} টি ব্যর্থ হয়েছে। নিচে থেকে ব্যর্থগুলোতে আবার পাঠাতে পারবেন।`
        );
      } else {
        showFeedback(
          'error',
          `সবগুলো (${toBengaliNumber(failedTotal)} টি) ইমেইল পাঠানো ব্যর্থ হয়েছে।`
        );
      }
    } finally {
      setBatchProgress(null);
      setSending(false);
    }
  };

  const handleSendEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSend) return;
    await sendToRecipientList(activeRecipients);
  };

  const handleRetryFailedRecipients = async () => {
    const failedTargets = batchResults
      .filter((item) => item.status === 'failed')
      .map((item) => item.recipient);
    if (failedTargets.length === 0 || sending) return;
    await sendToRecipientList(failedTargets);
  };

  // Sender Profile CRUD
  const openAddSenderModal = () => {
    setEditingSender(null);
    setSenderFormLabel('');
    setSenderFormDisplayName('BexoBD Support');
    setSenderFormEmail('');
    setSenderFormReplyTo('');
    setSenderFormUseRelay(false);
    setSenderFormIsDefault(false);
    setIsSenderModalOpen(true);
  };

  const openEditSenderModal = (sender: EmailSenderProfile) => {
    setEditingSender(sender);
    setSenderFormLabel(sender.label);
    setSenderFormDisplayName(sender.displayName);
    setSenderFormEmail(sender.email);
    setSenderFormReplyTo(sender.replyTo || '');
    setSenderFormUseRelay(Boolean(sender.useEnvFromRelay));
    setSenderFormIsDefault(Boolean(sender.isDefault));
    setIsSenderModalOpen(true);
  };

  const handleSaveSenderProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = senderFormEmail.trim();
    const cleanDisplayName = senderFormDisplayName.trim() || 'BexoBD Dropshipping';
    const cleanLabel = senderFormLabel.trim() || `${cleanDisplayName} (${cleanEmail})`;
    const cleanReplyTo = senderFormReplyTo.trim();

    if (!EMAIL_VALID_REGEX.test(cleanEmail)) {
      showFeedback('error', 'দয়া করে একটি বৈধ প্রেরক ইমেইল ঠিকানা লিখুন।');
      return;
    }
    if (cleanReplyTo && !EMAIL_VALID_REGEX.test(cleanReplyTo)) {
      showFeedback('error', 'Reply-To ইমেইল ঠিকানাটি বৈধ নয়।');
      return;
    }

    const cleanEmailLower = cleanEmail.toLowerCase();
    const isOwnBexoDomain =
      cleanEmailLower.endsWith('@bexobd.online') || cleanEmailLower.endsWith('.bexobd.online');
    const sanitizedReplyTo =
      cleanReplyTo && cleanReplyTo.toLowerCase() !== cleanEmailLower ? cleanReplyTo : '';
    const effectiveUseRelay = isOwnBexoDomain ? false : senderFormUseRelay;

    setSavingSender(true);
    try {
      let nextList: EmailSenderProfile[];
      if (editingSender) {
        nextList = senderProfiles.map((p) => {
          if (p.id === editingSender.id) {
            return {
              ...p,
              label: cleanLabel,
              displayName: cleanDisplayName,
              email: cleanEmail,
              replyTo: sanitizedReplyTo || undefined,
              useEnvFromRelay: effectiveUseRelay,
              isDefault: senderFormIsDefault,
            };
          }
          return senderFormIsDefault ? { ...p, isDefault: false } : p;
        });
      } else {
        const newProfile: EmailSenderProfile = {
          id: `sender_${Date.now()}`,
          label: cleanLabel,
          displayName: cleanDisplayName,
          email: cleanEmail,
          replyTo: sanitizedReplyTo || undefined,
          useEnvFromRelay: effectiveUseRelay,
          isDefault: senderFormIsDefault,
          isBuiltIn: false,
          createdAt: new Date().toISOString(),
        };
        nextList = senderFormIsDefault
          ? [...senderProfiles.map((p) => ({ ...p, isDefault: false })), newProfile]
          : [...senderProfiles, newProfile];
        setSelectedSenderId(newProfile.id);
        setCustomReplyTo(newProfile.replyTo || '');
      }

      await saveSenderProfiles(nextList);
      setSenderProfiles(nextList);
      setIsSenderModalOpen(false);
      showFeedback('success', `প্রেরক ইমেইল "${cleanEmail}" সফলভাবে সংরক্ষিত হয়েছে!`);
    } catch (err: any) {
      showFeedback('error', err?.message || 'প্রেরক ইমেইল সেভ করতে ব্যর্থ হয়েছে।');
    } finally {
      setSavingSender(false);
    }
  };

  const handleSetDefaultSender = async (senderId: string) => {
    const nextList = senderProfiles.map((p) => ({ ...p, isDefault: p.id === senderId }));
    try {
      await saveSenderProfiles(nextList);
      setSenderProfiles(nextList);
      setSelectedSenderId(senderId);
      showFeedback('success', 'ডিফল্ট প্রেরক ইমেইল আপডেট করা হয়েছে।');
    } catch (err: any) {
      showFeedback('error', err?.message || 'আপডেট ব্যর্থ হয়েছে।');
    }
  };

  const handleDeleteSender = async (sender: EmailSenderProfile) => {
    if (senderProfiles.length <= 1) {
      showFeedback('error', 'অন্তত একটি প্রেরক ইমেইল থাকা প্রয়োজন।');
      return;
    }
    const remaining = senderProfiles.filter((p) => p.id !== sender.id);
    if (sender.isDefault && remaining.length > 0) {
      remaining[0] = { ...remaining[0], isDefault: true };
    }
    try {
      await saveSenderProfiles(remaining);
      setSenderProfiles(remaining);
      if (selectedSenderId === sender.id && remaining[0]) {
        setSelectedSenderId(remaining[0].id);
      }
      showFeedback('success', `"${sender.email}" তালিকা থেকে মুছে ফেলা হয়েছে।`);
    } catch (err: any) {
      showFeedback('error', err?.message || 'মুছতে ব্যর্থ হয়েছে।');
    }
  };

  // Template CRUD
  const openCreateTemplateModal = () => {
    setEditingTemplate(null);
    setTplFormName('');
    setTplFormCategory('custom');
    setTplFormDescription('');
    setTplFormSubject('');
    setTplFormBody('');
    setIsTemplateModalOpen(true);
  };

  const openEditTemplateModal = (tpl: EmailTemplate) => {
    setEditingTemplate(tpl);
    setTplFormName(tpl.name);
    setTplFormCategory(tpl.category);
    setTplFormDescription(tpl.description);
    setTplFormSubject(tpl.subject);
    setTplFormBody(tpl.body);
    setIsTemplateModalOpen(true);
  };

  const handleDuplicateTemplate = async (tpl: EmailTemplate) => {
    const copy: EmailTemplate = {
      ...tpl,
      id: `tpl_${Date.now()}`,
      name: `${tpl.name} (কপি)`,
      isBuiltIn: false,
      updatedAt: new Date().toISOString(),
    };
    const next = [...templates, copy];
    try {
      await saveEmailTemplates(next);
      setTemplates(next);
      showFeedback('success', `"${tpl.name}" ডুপ্লিকেট করা হয়েছে।`);
    } catch (err: any) {
      showFeedback('error', err?.message || 'টেমপ্লেট ডুপ্লিকেট ব্যর্থ হয়েছে।');
    }
  };

  const handleDeleteTemplate = async (tpl: EmailTemplate) => {
    if (templates.length <= 1) {
      showFeedback('error', 'অন্তত একটি টেমপ্লেট থাকা প্রয়োজন।');
      return;
    }
    const next = templates.filter((t) => t.id !== tpl.id);
    try {
      await saveEmailTemplates(next);
      setTemplates(next);
      if (selectedTemplateId === tpl.id && next[0]) {
        setSelectedTemplateId(next[0].id);
      }
      showFeedback('success', `"${tpl.name}" মুছে ফেলা হয়েছে।`);
    } catch (err: any) {
      showFeedback('error', err?.message || 'টেমপ্লেট মুছতে ব্যর্থ হয়েছে।');
    }
  };

  const handleRestoreBuiltInTemplates = async () => {
    const existingIds = new Set(templates.map((t) => t.id));
    const missingBuiltIns = BUILT_IN_EMAIL_TEMPLATES.filter((b) => !existingIds.has(b.id));
    const next =
      missingBuiltIns.length > 0
        ? [...BUILT_IN_EMAIL_TEMPLATES, ...templates.filter((t) => !t.isBuiltIn)]
        : BUILT_IN_EMAIL_TEMPLATES.map((b) => templates.find((t) => t.id === b.id) || b).concat(
            templates.filter((t) => !t.isBuiltIn)
          );
    try {
      await saveEmailTemplates(next);
      setTemplates(next);
      showFeedback('success', 'বিল্ট-ইন টেমপ্লেটগুলো রিস্টোর করা হয়েছে।');
    } catch (err: any) {
      showFeedback('error', err?.message || 'রিস্টোর ব্যর্থ হয়েছে।');
    }
  };

  const handleSaveTemplateForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tplFormName.trim()) {
      showFeedback('error', 'টেমপ্লেটের নাম লিখুন।');
      return;
    }
    setSavingTemplate(true);
    try {
      let next: EmailTemplate[];
      if (editingTemplate) {
        next = templates.map((t) =>
          t.id === editingTemplate.id
            ? {
                ...t,
                name: tplFormName.trim(),
                category: tplFormCategory,
                description: tplFormDescription.trim(),
                subject: tplFormSubject,
                body: tplFormBody,
                updatedAt: new Date().toISOString(),
              }
            : t
        );
      } else {
        const created: EmailTemplate = {
          id: `tpl_${Date.now()}`,
          name: tplFormName.trim(),
          category: tplFormCategory,
          description: tplFormDescription.trim() || 'কাস্টম ইমেইল টেমপ্লেট',
          subject: tplFormSubject,
          body: tplFormBody,
          isBuiltIn: false,
          updatedAt: new Date().toISOString(),
        };
        next = [...templates, created];
      }

      await saveEmailTemplates(next);
      setTemplates(next);
      setIsTemplateModalOpen(false);
      showFeedback('success', 'টেমপ্লেট সফলভাবে সংরক্ষণ করা হয়েছে।');
    } catch (err: any) {
      showFeedback('error', err?.message || 'টেমপ্লেট সেভ করতে সমস্যা হয়েছে।');
    } finally {
      setSavingTemplate(false);
    }
  };

  const handleRefreshHistory = async () => {
    setLoadingHistory(true);
    try {
      const items = await fetchSentEmailsHistory();
      setSentHistory(items);
    } finally {
      setLoadingHistory(false);
    }
  };

  const handleDeleteHistoryItem = async (id: string) => {
    try {
      const next = await clearSentEmailRecord(id);
      setSentHistory(next);
      if (inspectingRecord?.id === id) setInspectingRecord(null);
      showFeedback('success', 'ইমেইল হিস্ট্রি রেকর্ড মুছে ফেলা হয়েছে।');
    } catch (err: any) {
      showFeedback('error', err?.message || 'রেকর্ড মুছতে সমস্যা হয়েছে।');
    }
  };

  const handleReuseSentEmail = (rec: SentEmailRecord) => {
    const cleanEmail = rec.recipientEmail.trim();
    if (EMAIL_VALID_REGEX.test(cleanEmail)) {
      setRecipientMode('customer');
      setRecipients([
        {
          key: `manual_${cleanEmail.toLowerCase()}`,
          email: cleanEmail,
          name: resolveCleanCustomerName(rec.recipientName, cleanEmail),
          source: 'manual',
        },
      ]);
      setManualEmail('');
      setManualName('');
      setIsAddingMoreRecipients(false);
    } else {
      setRecipientMode('manual');
      setRecipients([]);
      setManualEmail(rec.recipientEmail);
      setManualName(resolveCleanCustomerName(rec.recipientName, rec.recipientEmail));
    }
    setPreviewRecipientIdx(0);
    setBatchResults([]);
    setSubject(rec.subject);
    setBody(rec.body);
    const matchingSender = senderProfiles.find(
      (s) => s.email.toLowerCase() === rec.senderEmail.toLowerCase()
    );
    if (matchingSender) {
      setSelectedSenderId(matchingSender.id);
    }
    setInspectingRecord(null);
    setActiveTab('compose');
  };

  const filteredHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return sentHistory.filter((item) => {
      if (historyStatusFilter !== 'all' && item.status !== historyStatusFilter) return false;
      if (!q) return true;
      return (
        item.recipientEmail.toLowerCase().includes(q) ||
        item.recipientName.toLowerCase().includes(q) ||
        item.subject.toLowerCase().includes(q) ||
        item.senderEmail.toLowerCase().includes(q) ||
        item.templateName.toLowerCase().includes(q)
      );
    });
  }, [sentHistory, historySearch, historyStatusFilter]);

  const sentCount = useMemo(
    () => sentHistory.filter((i) => i.status === 'sent').length,
    [sentHistory]
  );
  const failedCount = useMemo(
    () => sentHistory.filter((i) => i.status === 'failed').length,
    [sentHistory]
  );

  return (
    <div className="space-y-5 pb-16 text-xs">
      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`fixed top-16 right-4 z-50 max-w-md px-4 py-3 rounded-[10px] border shadow-sm flex items-start gap-2.5 text-xs font-semibold ${
            feedback.type === 'success'
              ? 'bg-emerald-600 border-emerald-700 text-white'
              : 'bg-rose-600 border-rose-700 text-white'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.5} />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.5} />
          )}
          <div className="flex-1 space-y-2">
            <p className="leading-snug">{feedback.text}</p>
          </div>
          <GlassButton
            type="button"
            onClick={() => setFeedback(null)}
            className="p-0.5 opacity-80 hover:opacity-100 cursor-pointer"
           tint={0.5}>
            <X className="w-4 h-4" strokeWidth={1.5} />
          </GlassButton>
        </div>
      )}

      {/* Top Page Header */}
      <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-10 h-10 rounded-[10px] bg-zinc-900 dark:bg-zinc-800 border border-zinc-800 dark:border-zinc-700 text-white flex items-center justify-center shrink-0">
            <Mail className="w-5 h-5" strokeWidth={1.5} />
          </div>
          <div>
            <h1 className="text-lg sm:text-xl font-bold text-zinc-900 dark:text-zinc-100 leading-tight">
              ইমেইল পাঠান (Admin Email Sender)
            </h1>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
              অফিশিয়াল BexoBD ডিজাইনে কাস্টমারদের সরাসরি ইমেইল পাঠান — একাধিক প্রেরক ইমেইল ও ডাইনামিক টেমপ্লেট সহ
            </p>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-2 text-xs text-zinc-500 dark:text-zinc-400">
              {loadingStatus ? (
                <span>মেইল সার্ভার যাচাই হচ্ছে...</span>
              ) : serverStatus?.configured ? (
                <span className="text-emerald-700 dark:text-emerald-400 font-semibold flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>
                    মেইল ডেলিভারি প্রস্তুত (
                    {serverStatus.provider === 'resend'
                      ? 'Resend API'
                      : `SMTP · ${serverStatus.smtpUser || 'Configured'}`}
                    )
                  </span>
                </span>
              ) : (
                <span className="text-amber-700 dark:text-amber-400 font-semibold flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>
                    সার্ভারে SMTP বা RESEND কনফিগার করা নেই — Vercel Environment Variables-এ সেট করুন
                  </span>
                </span>
              )}
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                পাঠানো হয়েছে: {toBengaliNumber(sentCount)} টি
              </span>
              {failedCount > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums text-rose-600 dark:text-rose-400 font-medium">
                    ব্যর্থ: {toBengaliNumber(failedCount)} টি
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* View Navigation Segmented Tabs */}
        <div className="flex flex-wrap items-center gap-1 p-1 bg-zinc-100 dark:bg-zinc-900 rounded-[10px] border border-zinc-200 dark:border-zinc-800 shrink-0">
          {[
            { id: 'compose' as const, label: 'ইমেইল লিখুন', icon: Send },
            { id: 'history' as const, label: `পাঠানো (${toBengaliNumber(sentHistory.length)})`, icon: Clock },
            { id: 'templates' as const, label: `টেমপ্লেট (${toBengaliNumber(templates.length)})`, icon: FileText },
            { id: 'senders' as const, label: `প্রেরক ইমেইল (${toBengaliNumber(senderProfiles.length)})`, icon: AtSign },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <GlassButton
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 h-8 rounded-[8px] text-xs font-semibold tabular-nums transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-white dark:bg-[#111113] text-zinc-900 dark:text-zinc-100 border border-zinc-200 dark:border-zinc-700'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                }`}
               size="sm" material="tinted" tint={0.5}>
                <Icon className={`w-3.5 h-3.5 ${active ? 'text-[#c2410c] dark:text-orange-400' : 'text-zinc-400 dark:text-zinc-500'}`} strokeWidth={1.5} />
                <span>{tab.label}</span>
              </GlassButton>
            );
          })}
        </div>
      </div>

      {/* ================================================================= */}
      {/* TAB 1: COMPOSE & SEND                                             */}
      {/* ================================================================= */}
      {activeTab === 'compose' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* LEFT: Email Form */}
          <form
            onSubmit={handleSendEmail}
            className="xl:col-span-7 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 sm:p-5 space-y-5"
          >
            {/* 1. SENDER SELECTION (Supports default support@bexobd.online + admin-added emails) */}
            <div className="space-y-2.5 pb-4 border-b border-zinc-200 dark:border-zinc-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-bold text-zinc-800 dark:text-zinc-200 flex items-center gap-1.5">
                  <AtSign className="w-3.5 h-3.5 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />
                  <span>প্রেরক ইমেইল (Sender / From)</span>
                </label>
                <GlassButton
                  type="button"
                  onClick={openAddSenderModal}
                  className="px-2.5 h-7 bg-orange-50 dark:bg-orange-950/30 hover:bg-orange-100 dark:hover:bg-orange-950/50 text-[#c2410c] dark:text-orange-400 border border-orange-200 dark:border-orange-900/60 rounded-[8px] text-xs font-semibold transition-colors flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                 size="sm" material="tinted" tint={0.5}>
                  <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>নতুন প্রেরক ইমেইল যোগ করুন</span>
                </GlassButton>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <select
                    value={activeSender.id}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setSelectedSenderId(nextId);
                      const found = senderProfiles.find((p) => p.id === nextId);
                      setCustomReplyTo(found?.replyTo || '');
                    }}
                    className="w-full h-9 px-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs font-semibold text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c] cursor-pointer"
                  >
                    {senderProfiles.map((sp) => (
                      <option key={sp.id} value={sp.id}>
                        {sp.displayName} &lt;{sp.email}&gt;{sp.isDefault ? ' (ডিফল্ট)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <input
                    type="email"
                    value={customReplyTo}
                    onChange={(e) => setCustomReplyTo(e.target.value)}
                    placeholder="Reply-To ইমেইল (ঐচ্ছিক — খালি রাখলে প্রেরক ইমেইলেই রিপ্লাই আসবে)"
                    className="w-full h-9 px-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs font-medium text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#c2410c]"
                  />
                </div>
              </div>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                নির্বাচিত প্রেরক:{' '}
                <span className="font-mono font-semibold text-zinc-800 dark:text-zinc-200">
                  {activeSender.displayName} &lt;{activeSender.email}&gt;
                </span>
                {activeSender.useEnvFromRelay &&
                  !activeSender.email.trim().toLowerCase().endsWith('@bexobd.online') && (
                    <span className="ml-1.5 text-amber-700 dark:text-amber-400">
                      (support@bexobd.online দিয়ে পাঠিয়ে Reply-To হিসেবে {activeSender.email} সেট হবে)
                    </span>
                  )}
              </p>
            </div>

            {/* 2. RECIPIENT SELECTION (Single or Multiple Accounts) */}
            <div className="space-y-3 pb-4 border-b border-zinc-200 dark:border-zinc-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-zinc-800 dark:text-zinc-200 flex items-center gap-1.5">
                  <UserCheck className="w-3.5 h-3.5 text-[#104b98] dark:text-blue-400" strokeWidth={1.5} />
                  <span>প্রাপক নির্বাচন করুন (Recipient)</span>
                  {recipients.length > 1 && (
                    <span className="px-1.5 py-0.5 rounded-md bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-900/60 text-[#c2410c] dark:text-orange-400 text-[10px] font-bold tabular-nums">
                      {toBengaliNumber(recipients.length)} জন
                    </span>
                  )}
                </span>
                <div className="flex items-center gap-1 p-0.5 bg-zinc-100 dark:bg-zinc-900 rounded-[8px] border border-zinc-200 dark:border-zinc-800">
                  <GlassButton
                    type="button"
                    onClick={() => setRecipientMode('customer')}
                    className={`px-2.5 h-7 rounded-[6px] text-[11px] font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                      recipientMode === 'customer'
                        ? 'bg-white dark:bg-[#111113] text-zinc-900 dark:text-zinc-100 border border-zinc-200 dark:border-zinc-700'
                        : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                    }`}
                   size="sm" material="tinted" tint={0.5}>
                    কাস্টমার তালিকা
                  </GlassButton>
                  <GlassButton
                    type="button"
                    onClick={() => setRecipientMode('manual')}
                    className={`px-2.5 h-7 rounded-[6px] text-[11px] font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                      recipientMode === 'manual'
                        ? 'bg-white dark:bg-[#111113] text-zinc-900 dark:text-zinc-100 border border-zinc-200 dark:border-zinc-700'
                        : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                    }`}
                   size="sm" material="tinted" tint={0.5}>
                    ম্যানুয়াল ইমেইল
                  </GlassButton>
                </div>
              </div>

              {/* Selected Recipients Cards (Customer + Manual unified) */}
              {recipients.length > 0 && (
                <div className="space-y-2">
                  {recipients.length === 1 ? (
                    <div className="p-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] flex items-center justify-between gap-2.5">
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <input
                          type="text"
                          value={recipients[0].name}
                          onChange={(e) => handleUpdateRecipientName(recipients[0].key, e.target.value)}
                          placeholder="নাম লিখুন (খালি রাখলে 'প্রিয় গ্রাহক')"
                          aria-label={`${recipients[0].email} এর নাম`}
                          className={`w-full max-w-[280px] h-7 px-1.5 rounded-[6px] border text-xs font-bold focus:outline-none focus:border-[#c2410c] ${
                            resolveCleanCustomerName(recipients[0].name, recipients[0].email)
                              ? 'bg-transparent border-transparent hover:border-zinc-200 dark:hover:border-zinc-700 text-zinc-900 dark:text-zinc-100'
                              : 'bg-amber-50/60 dark:bg-amber-950/20 border-amber-200 dark:border-amber-900/60 text-zinc-900 dark:text-zinc-100 placeholder:text-amber-700/70 dark:placeholder:text-amber-400/70 placeholder:font-normal'
                          }`}
                        />
                        <p className="text-xs font-mono tabular-nums text-zinc-600 dark:text-zinc-400 truncate px-1.5">
                          {recipients[0].email || 'ইমেইল ঠিকানা নেই'}
                          {recipients[0].mobile_number ? ` · ${recipients[0].mobile_number}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <GlassButton
                          type="button"
                          onClick={() => {
                            setRecipientMode('customer');
                            setIsAddingMoreRecipients((prev) => !prev);
                          }}
                          title="আরও কাস্টমার বা ইমেইল যোগ করুন"
                          aria-label="আরও প্রাপক যোগ করুন"
                          className={`w-8 h-8 rounded-[8px] border flex items-center justify-center cursor-pointer transition-colors ${
                            isAddingMoreRecipients
                              ? 'bg-[#c2410c] border-[#c2410c] text-white'
                              : 'bg-orange-50 dark:bg-orange-950/30 hover:bg-orange-100 dark:hover:bg-orange-950/50 border-orange-200 dark:border-orange-900/60 text-[#c2410c] dark:text-orange-400'
                          }`}
                         size="sm" material="tinted" tint={0.5}>
                          <Plus className="w-4 h-4" strokeWidth={2} />
                        </GlassButton>
                        <GlassButton
                          type="button"
                          onClick={handleClearAllRecipients}
                          className="px-2.5 h-8 bg-white dark:bg-[#111113] hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-[8px] text-xs font-semibold text-zinc-700 dark:text-zinc-300 cursor-pointer transition-colors"
                         size="sm" material="tinted" tint={0.5}>
                          পরিবর্তন
                        </GlassButton>
                      </div>
                    </div>
                  ) : (
                    <div className="p-2.5 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                        <span className="text-[11px] font-bold text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                          <Users className="w-3.5 h-3.5 text-[#104b98] dark:text-blue-400" strokeWidth={1.5} />
                          <span>নির্বাচিত প্রাপক ({toBengaliNumber(recipients.length)} জন)</span>
                        </span>
                        <div className="flex items-center gap-1.5">
                          <GlassButton
                            type="button"
                            onClick={() => {
                              setRecipientMode('customer');
                              setIsAddingMoreRecipients((prev) => !prev);
                            }}
                            title="আরও কাস্টমার বা ইমেইল যোগ করুন"
                            className={`px-2 h-7 rounded-[7px] border text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${
                              isAddingMoreRecipients
                                ? 'bg-[#c2410c] border-[#c2410c] text-white'
                                : 'bg-orange-50 dark:bg-orange-950/30 hover:bg-orange-100 dark:hover:bg-orange-950/50 border-orange-200 dark:border-orange-900/60 text-[#c2410c] dark:text-orange-400'
                            }`}
                           size="sm" material="tinted" tint={0.5}>
                            <Plus className="w-3.5 h-3.5" strokeWidth={2} />
                            <span>আরও যোগ</span>
                          </GlassButton>
                          <GlassButton
                            type="button"
                            onClick={handleClearAllRecipients}
                            className="px-2 h-7 bg-white dark:bg-[#111113] hover:bg-rose-50 dark:hover:bg-rose-950/30 border border-zinc-200 dark:border-zinc-700 rounded-[7px] text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer transition-colors whitespace-nowrap"
                           size="sm" material="tinted" tint={0.5}>
                            সব মুছুন
                          </GlassButton>
                        </div>
                      </div>
                      <div className="max-h-48 overflow-y-auto space-y-1.5 pr-0.5">
                        {recipients.map((r) => {
                          const cleanName = resolveCleanCustomerName(r.name, r.email);
                          return (
                            <div
                              key={r.key}
                              className="px-2.5 py-2 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[8px] flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <input
                                    type="text"
                                    value={r.name}
                                    onChange={(e) => handleUpdateRecipientName(r.key, e.target.value)}
                                    placeholder="নাম নেই (প্রিয় গ্রাহক)"
                                    aria-label={`${r.email} এর নাম`}
                                    className={`h-6 px-1.5 rounded border text-xs font-bold min-w-[140px] flex-1 max-w-[220px] focus:outline-none focus:border-[#c2410c] ${
                                      cleanName
                                        ? 'bg-transparent border-transparent hover:border-zinc-200 dark:hover:border-zinc-700 text-zinc-900 dark:text-zinc-100'
                                        : 'bg-amber-50/60 dark:bg-amber-950/20 border-amber-200 dark:border-amber-900/60 text-zinc-900 dark:text-zinc-100 placeholder:text-amber-700/70 dark:placeholder:text-amber-400/70 placeholder:font-normal'
                                    }`}
                                  />
                                  {r.source === 'manual' && (
                                    <span className="text-[10px] font-normal text-zinc-400 dark:text-zinc-500">
                                      (ম্যানুয়াল)
                                    </span>
                                  )}
                                </div>
                                <p className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400 truncate px-1.5">
                                  {r.email}
                                  {r.mobile_number ? ` · ${r.mobile_number}` : ''}
                                </p>
                              </div>
                              <GlassButton
                                type="button"
                                onClick={() => handleRemoveRecipient(r.key)}
                                aria-label={`${r.email} বাদ দিন`}
                                title="তালিকা থেকে বাদ দিন"
                                className="w-7 h-7 rounded-[7px] text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 flex items-center justify-center cursor-pointer shrink-0 transition-colors"
                               size="sm" tint={0.5}>
                                <X className="w-3.5 h-3.5" strokeWidth={1.75} />
                              </GlassButton>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Customer Search & Multi-Pick Drawer */}
              {recipientMode === 'customer' && (recipients.length === 0 || isAddingMoreRecipients) && (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="relative flex-1 min-w-[200px]">
                      <Search className="w-4 h-4 text-zinc-400 dark:text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" strokeWidth={1.5} />
                      <input
                        type="text"
                        value={customerSearch}
                        onChange={(e) => setCustomerSearch(e.target.value)}
                        placeholder="কাস্টমারের নাম, শপ, ইমেইল বা ফোন নম্বর দিয়ে খুঁজুন..."
                        className="w-full h-9 pl-9 pr-8 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs font-medium text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#c2410c]"
                      />
                      {customerSearch && (
                        <GlassButton
                          type="button"
                          onClick={() => setCustomerSearch('')}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 cursor-pointer"
                         tint={0.5}>
                          <X className="w-3.5 h-3.5" strokeWidth={1.5} />
                        </GlassButton>
                      )}
                    </div>
                    {isAddingMoreRecipients && (
                      <GlassButton
                        type="button"
                        onClick={() => setIsAddingMoreRecipients(false)}
                        className="px-3 h-9 bg-zinc-900 dark:bg-zinc-100 hover:bg-zinc-800 dark:hover:bg-zinc-200 text-white dark:text-zinc-900 rounded-[10px] text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                       material="tinted" tint={0.5}>
                        <Check className="w-3.5 h-3.5" strokeWidth={2} />
                        <span>সম্পন্ন</span>
                      </GlassButton>
                    )}
                  </div>

                  {customers.length > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 px-0.5 text-[11px]">
                      <span className="text-zinc-500 dark:text-zinc-400">
                        একাধিক কাস্টমার নির্বাচন করতে নামের ওপর ট্যাপ করুন
                      </span>
                      <div className="flex items-center gap-2">
                        <GlassButton
                          type="button"
                          onClick={handleAddAllVisibleCustomers}
                          className="font-semibold text-[#c2410c] dark:text-orange-400 hover:underline cursor-pointer"
                         tint={0.5}>
                          সবাইকে যোগ করুন ({toBengaliNumber(customers.filter((c) => EMAIL_VALID_REGEX.test(String(c.email || '').trim())).length)})
                        </GlassButton>
                        <span className="text-zinc-300 dark:text-zinc-700">|</span>
                        <GlassButton
                          type="button"
                          onClick={() => setRecipientMode('manual')}
                          className="font-semibold text-[#104b98] dark:text-blue-400 hover:underline cursor-pointer"
                         tint={0.5}>
                          + ম্যানুয়াল ইমেইল
                        </GlassButton>
                      </div>
                    </div>
                  )}

                  <div className="max-h-52 overflow-y-auto divide-y divide-zinc-200 dark:divide-zinc-800 border border-zinc-200 dark:border-zinc-800 rounded-[10px] bg-white dark:bg-[#111113]">
                    {loadingCustomers ? (
                      <div className="py-5 text-center text-xs text-zinc-500 dark:text-zinc-400 flex items-center justify-center gap-2">
                        <Loader2 className="w-4 h-4 animate-spin text-[#c2410c]" strokeWidth={1.5} />
                        <span>কাস্টমার তালিকা লোড হচ্ছে...</span>
                      </div>
                    ) : customers.length === 0 ? (
                      <div className="py-5 text-center text-xs text-zinc-500 dark:text-zinc-400">
                        কোনো কাস্টমার পাওয়া যায়নি। ম্যানুয়াল ইমেইল ট্যাব ব্যবহার করতে পারেন।
                      </div>
                    ) : (
                      customers.map((c) => {
                        const email = String(c.email || '').trim();
                        const hasValidEmail = EMAIL_VALID_REGEX.test(email);
                        const isSelected = hasValidEmail && selectedEmailSet.has(email.toLowerCase());
                        return (
                          <GlassButton
                            key={c.id}
                            type="button"
                            disabled={!hasValidEmail}
                            onClick={() => handleToggleCustomerRecipient(c)}
                            className={`w-full text-left px-3 py-2.5 transition-colors flex items-center justify-between gap-3 ${
                              !hasValidEmail
                                ? 'opacity-50 cursor-not-allowed'
                                : isSelected
                                ? 'bg-emerald-50/70 dark:bg-emerald-950/20 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 cursor-pointer'
                                : 'hover:bg-zinc-50 dark:hover:bg-zinc-900/60 cursor-pointer'
                            }`}
                           material="tinted" tint={0.5}>
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-zinc-900 dark:text-zinc-100 truncate">
                                {c.personal_name || c.business_name || 'নাম নেই'}
                              </p>
                              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                                <span className="font-mono">{email || 'ইমেইল নেই'}</span>
                                {c.mobile_number ? ` · ${c.mobile_number}` : ''}
                              </p>
                            </div>
                            {!hasValidEmail ? (
                              <span className="text-[10px] font-medium text-zinc-400 shrink-0">
                                ইমেইল নেই
                              </span>
                            ) : isSelected ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold shrink-0">
                                <Check className="w-3 h-3" strokeWidth={2.5} />
                                <span>যুক্ত</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#c2410c] dark:text-orange-400 shrink-0">
                                <Plus className="w-3.5 h-3.5" strokeWidth={2} />
                                <span>যোগ</span>
                              </span>
                            )}
                          </GlassButton>
                        );
                      })
                    )}
                  </div>
                </div>
              )}

              {/* Manual Email Input (Supports single entry, Enter key, and multi-email paste!) */}
              {recipientMode === 'manual' && (
                <div className="space-y-2">
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                    <div className="sm:col-span-6">
                      <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1">
                        প্রাপকের ইমেইল ঠিকানা (কমা বা স্পেস দিয়ে একসাথে একাধিকও দিতে পারেন){' '}
                        <span className="text-rose-600 dark:text-rose-400">*</span>
                      </label>
                      <input
                        type="text"
                        value={manualEmail}
                        onChange={(e) => setManualEmail(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddManualRecipients();
                          }
                        }}
                        onPaste={(e) => {
                          const pasted = e.clipboardData.getData('text');
                          const tokens = parseEmailListFromText(pasted);
                          if (tokens.length > 1) {
                            e.preventDefault();
                            handleAddManualRecipients(pasted);
                          }
                        }}
                        placeholder="example@gmail.com, user2@gmail.com"
                        className="w-full h-9 px-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs font-mono text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#c2410c]"
                      />
                    </div>
                    <div className="sm:col-span-4">
                      <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1">
                        প্রাপকের নাম (ঐচ্ছিক)
                      </label>
                      <input
                        type="text"
                        value={manualName}
                        onChange={(e) => setManualName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddManualRecipients();
                          }
                        }}
                        placeholder="যেমন: Rahim Uddin"
                        className="w-full h-9 px-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs font-medium text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#c2410c]"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <GlassButton
                        type="button"
                        onClick={() => handleAddManualRecipients()}
                        disabled={!manualEmail.trim()}
                        className="w-full h-9 px-3 bg-[#c2410c] hover:bg-[#9a3412] disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-[10px] text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer transition-colors whitespace-nowrap"
                       material="tinted" tint={0.5}>
                        <Plus className="w-4 h-4" strokeWidth={2} />
                        <span>যোগ</span>
                      </GlassButton>
                    </div>
                  </div>
                </div>
              )}

              {/* Selected Customer / Multi-Recipient Confirmation Strip */}
              <div
                className={`px-3 py-2 rounded-[10px] border text-xs flex flex-wrap items-center justify-between gap-2 ${
                  isRecipientValid
                    ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/60 text-emerald-900 dark:text-emerald-300'
                    : 'bg-zinc-50 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-500 dark:text-zinc-400'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-semibold shrink-0">পাঠানো হবে:</span>
                  {isMultiRecipient ? (
                    <span className="font-semibold">
                      {toBengaliNumber(activeRecipients.length)} জন প্রাপককে আলাদা আলাদা ইমেইল পাঠানো হবে
                    </span>
                  ) : isRecipientValid ? (
                    <span className="truncate font-semibold">
                      {resolvedRecipientName && resolvedRecipientName !== resolvedRecipientEmail
                        ? `${resolvedRecipientName} — `
                        : ''}
                      <span className="font-mono">{resolvedRecipientEmail}</span>
                    </span>
                  ) : (
                    <span>এখনো সঠিক প্রাপক ইমেইল নির্বাচন করা হয়নি</span>
                  )}
                </div>
                {customerOrders.length > 0 && !isMultiRecipient && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <ShoppingBag className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" strokeWidth={1.5} />
                    <select
                      value={selectedOrderId}
                      onChange={(e) => handleSelectOrder(e.target.value)}
                      className="h-7 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-700 rounded-[8px] px-2 text-[11px] font-mono tabular-nums text-zinc-800 dark:text-zinc-200 cursor-pointer"
                    >
                      {customerOrders.map((ord) => (
                        <option key={ord.id} value={ord.id}>
                          অর্ডার #{ord.order_number || ord.id.slice(0, 8)} (৳{ord.total_amount || 0})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {/* Multi-Recipient Personalization Option */}
              {isMultiRecipient && (
                <label className="flex items-start gap-2.5 p-2.5 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoPersonalizeBatch}
                    onChange={(e) => setAutoPersonalizeBatch(e.target.checked)}
                    className="mt-0.5 accent-[#c2410c] cursor-pointer"
                  />
                  <div className="text-[11px] leading-snug">
                    <span className="font-bold text-zinc-800 dark:text-zinc-200 block">
                      প্রতিটি প্রাপকের জন্য নাম, ইমেইল ও সংশোধিত ইমেইল অটো-পার্সোনালাইজ করুন
                    </span>
                    <span className="text-zinc-500 dark:text-zinc-400">
                      {activeTemplate && activeTemplate.id !== 'blank_custom'
                        ? 'চালু থাকলে প্রতিটি প্রাপক নিজের নাম ও ইমেইল সহ আলাদাভাবে এই টেমপ্লেট পাবেন। একই লেখা সবাইকে পাঠাতে টিক তুলে দিন।'
                        : 'চালু থাকলে লেখার {{customer_name}}, {{customer_email}}, {{wrong_email}}, {{correct_email}} প্রতিটি প্রাপক অনুযায়ী বদলে যাবে।'}
                    </span>
                  </div>
                </label>
              )}
            </div>

            {/* 3. TEMPLATE PICKER & PLACEHOLDERS */}
            <div className="space-y-3 pb-4 border-b border-zinc-200 dark:border-zinc-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-bold text-zinc-800 dark:text-zinc-200 flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />
                  <span>টেমপ্লেট নির্বাচন করুন (Dynamic Template)</span>
                </label>
                <GlassButton
                  type="button"
                  onClick={() => setShowPlaceholderEditor((v) => !v)}
                  className="text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 flex items-center gap-1 cursor-pointer"
                 tint={0.5}>
                  <Sliders className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>{showPlaceholderEditor ? 'প্লেসহোল্ডার লুকান' : 'প্লেসহোল্ডার এডিট করুন'}</span>
                </GlassButton>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <select
                  value={selectedTemplateId}
                  onChange={(e) => {
                    const tpl = templates.find((t) => t.id === e.target.value);
                    if (tpl) applyTemplateToEditor(tpl);
                  }}
                  className="flex-1 h-9 px-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs font-semibold text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c] cursor-pointer"
                >
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
                <GlassButton
                  type="button"
                  onClick={() => {
                    if (activeTemplate) applyTemplateToEditor(activeTemplate);
                  }}
                  className="px-3 h-9 bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 rounded-[10px] text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                 material="tinted" tint={0.5}>
                  <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>টেমপ্লেট রিলোড</span>
                </GlassButton>
              </div>

              {activeTemplate?.description && (
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">{activeTemplate.description}</p>
              )}

              {/* Editable Placeholder Fields */}
              {showPlaceholderEditor && (
                <div className="p-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-zinc-700 dark:text-zinc-300">
                      প্লেসহোল্ডার মান (অটো-ফিল্ড ও এডিটেবল)
                    </span>
                    <GlassButton
                      type="button"
                      onClick={handleReapplyPlaceholders}
                      className="px-2.5 h-7 bg-zinc-900 dark:bg-zinc-100 hover:bg-zinc-800 dark:hover:bg-zinc-200 text-white dark:text-zinc-900 rounded-[8px] text-[11px] font-semibold cursor-pointer transition-colors whitespace-nowrap"
                     size="sm" material="tinted" tint={0.5}>
                      টেমপ্লেটে অ্যাপ্লাই করুন
                    </GlassButton>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {EMAIL_PLACEHOLDERS.map((ph) => (
                      <div key={ph.key}>
                        <label className="block text-[10px] font-semibold text-zinc-500 dark:text-zinc-400 mb-0.5">
                          {ph.label} <span className="font-mono text-zinc-400 dark:text-zinc-500">{ph.token}</span>
                        </label>
                        <input
                          type="text"
                          value={placeholders[ph.key]}
                          onChange={(e) =>
                            setPlaceholders((prev) => ({ ...prev, [ph.key]: e.target.value }))
                          }
                          placeholder={ph.label}
                          className="w-full h-8 px-2.5 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[8px] text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* 4. SUBJECT & BODY EDITOR */}
            <div className="space-y-3.5">
              <div>
                <label htmlFor="email-subject" className="block text-xs font-bold text-zinc-800 dark:text-zinc-200 mb-1.5">
                  ইমেইল Subject (বিষয়) <span className="text-rose-600 dark:text-rose-400">*</span>
                </label>
                <input
                  id="email-subject"
                  type="text"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  maxLength={240}
                  placeholder="ইমেইলের বিষয় লিখুন (বাংলা বা ইংরেজি)..."
                  className="w-full h-9 px-3.5 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs font-semibold text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#c2410c]"
                />
              </div>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                  <label htmlFor="email-body" className="text-xs font-bold text-zinc-800 dark:text-zinc-200">
                    ইমেইল বার্তা (Message Body) <span className="text-rose-600 dark:text-rose-400">*</span>
                  </label>
                  <span className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
                    {toBengaliNumber(body.length)} অক্ষর
                  </span>
                </div>
                <textarea
                  id="email-body"
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  rows={11}
                  maxLength={15000}
                  placeholder="গ্রাহকের জন্য ইমেইলের বিস্তারিত বার্তা লিখুন (বাংলা ও ইংরেজি উভয়ই সমর্থিত)..."
                  className="w-full px-3.5 py-2.5 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs leading-relaxed text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#c2410c] resize-y"
                />
                <div className="flex flex-wrap items-center gap-1.5 mt-2">
                  <span className="text-[11px] text-zinc-500 dark:text-zinc-400 mr-1">প্লেসহোল্ডার যোগ করুন:</span>
                  {EMAIL_PLACEHOLDERS.map((ph) => (
                    <GlassButton
                      key={ph.key}
                      type="button"
                      onClick={() => handleInsertPlaceholderToken(ph.token)}
                      className="px-2 h-6 bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 rounded-md text-[11px] font-mono cursor-pointer transition-colors"
                     material="tinted" tint={0.5}>
                      {ph.token}
                    </GlassButton>
                  ))}
                </div>
              </div>
            </div>

            {/* Batch Progress & Per-Recipient Delivery Results */}
            {(batchProgress || batchResults.length > 0) && (
              <div className="p-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] space-y-2.5">
                {batchProgress && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                      <span className="flex items-center gap-1.5">
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#c2410c]" strokeWidth={1.75} />
                        <span>
                          পাঠানো হচ্ছে: {toBengaliNumber(batchProgress.current)} /{' '}
                          {toBengaliNumber(batchProgress.total)} জন
                        </span>
                      </span>
                      <span className="font-mono text-[11px] text-zinc-500 truncate max-w-[200px]">
                        {batchProgress.currentEmail}
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-zinc-200 dark:bg-zinc-800 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[#c2410c] transition-all duration-200"
                        style={{
                          width: `${Math.round((batchProgress.current / batchProgress.total) * 100)}%`,
                        }}
                      />
                    </div>
                  </div>
                )}

                {batchResults.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-[11px] font-semibold">
                        <span className="text-emerald-700 dark:text-emerald-400">
                          সফল: {toBengaliNumber(batchResults.filter((r) => r.status === 'sent').length)}
                        </span>
                        <span className="text-zinc-300 dark:text-zinc-700">·</span>
                        <span className="text-rose-600 dark:text-rose-400">
                          ব্যর্থ: {toBengaliNumber(batchResults.filter((r) => r.status === 'failed').length)}
                        </span>
                      </div>
                      {!sending && batchResults.some((r) => r.status === 'failed') && (
                        <GlassButton
                          type="button"
                          onClick={handleRetryFailedRecipients}
                          className="px-2.5 h-7 bg-rose-600 hover:bg-rose-700 text-white rounded-[7px] text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition-colors"
                         size="sm" material="tinted" tint={0.5}>
                          <RotateCcw className="w-3 h-3" strokeWidth={2} />
                          <span>
                            ব্যর্থগুলোতে আবার পাঠান (
                            {toBengaliNumber(batchResults.filter((r) => r.status === 'failed').length)})
                          </span>
                        </GlassButton>
                      )}
                    </div>
                    <div className="max-h-32 overflow-y-auto space-y-1 pr-0.5">
                      {batchResults.map((res) => (
                        <div
                          key={res.recipient.key}
                          className="px-2.5 py-1.5 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[7px] flex items-center justify-between gap-2 text-[11px]"
                        >
                          <div className="min-w-0">
                            <span className="font-mono text-zinc-800 dark:text-zinc-200 truncate block">
                              {res.recipient.email}
                            </span>
                            {res.error && (
                              <span className="text-rose-600 dark:text-rose-400 text-[10px] truncate block">
                                {res.error}
                              </span>
                            )}
                          </div>
                          {res.status === 'sent' ? (
                            <span className="text-emerald-700 dark:text-emerald-400 font-semibold flex items-center gap-1 shrink-0">
                              <CheckCircle2 className="w-3 h-3" strokeWidth={1.75} />
                              <span>Sent</span>
                            </span>
                          ) : (
                            <span className="text-rose-600 dark:text-rose-400 font-semibold flex items-center gap-1 shrink-0">
                              <AlertCircle className="w-3 h-3" strokeWidth={1.75} />
                              <span>Failed</span>
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Action Buttons */}
            <div className="pt-2 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
              <GlassButton
                type="button"
                onClick={handleOpenPreviewModal}
                className="px-4 h-9 bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 text-zinc-800 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs font-semibold transition-colors flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
               material="tinted" tint={0.5}>
                <Eye className="w-4 h-4" strokeWidth={1.5} />
                <span>লাইভ প্রিভিউ দেখুন (Preview)</span>
              </GlassButton>

              <GlassButton
                type="submit"
                disabled={!canSend}
                className="px-6 h-9 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] text-xs font-semibold transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
               material="tinted" tint={0.5}>
                {sending ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} />
                    <span>
                      {batchProgress
                        ? `পাঠানো হচ্ছে (${toBengaliNumber(batchProgress.current)}/${toBengaliNumber(batchProgress.total)})...`
                        : 'ইমেইল পাঠানো হচ্ছে...'}
                    </span>
                  </>
                ) : (
                  <>
                    <Send className="w-4 h-4" strokeWidth={1.5} />
                    <span>
                      {isMultiRecipient
                        ? `সবাইকে ইমেইল পাঠান (${toBengaliNumber(activeRecipients.length)} জন)`
                        : 'ইমেইল পাঠান'}
                    </span>
                  </>
                )}
              </GlassButton>
            </div>
          </form>

          {/* RIGHT: Live Official BexoBD Email Preview */}
          <div className="xl:col-span-5 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 flex items-center justify-between gap-2">
              <div>
                <h2 className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-zinc-100">
                  অফিশিয়াল ইমেইল লাইভ প্রিভিউ
                </h2>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  কাস্টমার যেভাবে ইমেইলটি ইনবক্সে দেখবেন
                </p>
              </div>
              <GlassButton
                type="button"
                onClick={handleOpenPreviewModal}
                className="px-2.5 h-7 bg-white dark:bg-[#111113] hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-[8px] text-[11px] font-semibold text-zinc-700 dark:text-zinc-300 flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
               size="sm" material="tinted" tint={0.5}>
                <Eye className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span>বড় করে দেখুন</span>
              </GlassButton>
            </div>

            <div className="px-4 py-2.5 border-b border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111113] text-[11px] space-y-1">
              <div className="flex items-center gap-2">
                <span className="text-zinc-400 dark:text-zinc-500 font-semibold w-12 shrink-0">From:</span>
                <span className="font-mono text-zinc-800 dark:text-zinc-200 truncate">
                  {activeSender.displayName} &lt;{activeSender.email}&gt;
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-zinc-400 dark:text-zinc-500 font-semibold w-12 shrink-0">To:</span>
                  <span className="font-mono text-zinc-800 dark:text-zinc-200 truncate">
                    {previewRecipient
                      ? `${previewRecipient.email}${isMultiRecipient ? ` (+${toBengaliNumber(activeRecipients.length - 1)} জন)` : ''}`
                      : 'প্রাপক নির্বাচন করা হয়নি'}
                  </span>
                </div>
                {isMultiRecipient && (
                  <div className="flex items-center gap-1 shrink-0">
                    <GlassButton
                      type="button"
                      onClick={() =>
                        setPreviewRecipientIdx((i) =>
                          i <= 0 ? activeRecipients.length - 1 : i - 1
                        )
                      }
                      aria-label="আগের প্রাপক প্রিভিউ"
                      className="w-5 h-5 rounded border border-zinc-200 dark:border-zinc-700 flex items-center justify-center text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                     tint={0.5}>
                      <ChevronLeft className="w-3 h-3" strokeWidth={2} />
                    </GlassButton>
                    <span className="text-[10px] font-mono tabular-nums text-zinc-500">
                      {toBengaliNumber(safePreviewIdx + 1)}/{toBengaliNumber(activeRecipients.length)}
                    </span>
                    <GlassButton
                      type="button"
                      onClick={() =>
                        setPreviewRecipientIdx((i) =>
                          i >= activeRecipients.length - 1 ? 0 : i + 1
                        )
                      }
                      aria-label="পরের প্রাপক প্রিভিউ"
                      className="w-5 h-5 rounded border border-zinc-200 dark:border-zinc-700 flex items-center justify-center text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                     tint={0.5}>
                      <ChevronRight className="w-3 h-3" strokeWidth={2} />
                    </GlassButton>
                  </div>
                )}
              </div>
              {previewRecipient && isMultiRecipient && (
                <div className="flex items-center gap-2">
                  <span className="text-zinc-400 dark:text-zinc-500 font-semibold w-12 shrink-0">নাম:</span>
                  <span className="text-zinc-700 dark:text-zinc-300 font-semibold truncate">
                    {resolveCleanCustomerName(previewRecipient.name, previewRecipient.email) || 'প্রিয় গ্রাহক'}
                  </span>
                </div>
              )}
              {(customReplyTo.trim() || activeSender.replyTo) && (
                <div className="flex items-center gap-2">
                  <span className="text-zinc-400 dark:text-zinc-500 font-semibold w-12 shrink-0">Reply-To:</span>
                  <span className="font-mono text-zinc-700 dark:text-zinc-300 truncate">
                    {customReplyTo.trim() || activeSender.replyTo}
                  </span>
                </div>
              )}
            </div>

            <div className="bg-zinc-100 dark:bg-zinc-950 p-2">
              <iframe
                title="Live Email Preview"
                srcDoc={liveSidePreviewHtml}
                sandbox=""
                className="w-full h-[520px] bg-zinc-50 rounded-[10px] border border-zinc-200 dark:border-zinc-800"
              />
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 2: SENT EMAILS HISTORY                                        */}
      {/* ================================================================= */}
      {activeTab === 'history' && (
        <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-zinc-200 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">পাঠানো ইমেইলের ইতিহাস (Sent Emails)</h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                যেকোনো সারিতে ক্লিক করে সম্পূর্ণ পাঠানো ইমেইল ও ডেলিভারি বিবরণ দেখুন
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-zinc-400 dark:text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" strokeWidth={1.5} />
                <input
                  type="text"
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder="প্রাপক, প্রেরক বা বিষয় খুঁজুন..."
                  className="h-8 pl-8 pr-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[8px] text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#c2410c]"
                />
              </div>
              <div className="flex items-center gap-1 p-0.5 bg-zinc-100 dark:bg-zinc-900 rounded-[8px] border border-zinc-200 dark:border-zinc-800">
                {[
                  { id: 'all' as const, label: 'সব' },
                  { id: 'sent' as const, label: 'Sent' },
                  { id: 'failed' as const, label: 'Failed' },
                ].map((f) => (
                  <GlassButton
                    key={f.id}
                    type="button"
                    onClick={() => setHistoryStatusFilter(f.id)}
                    className={`px-2.5 h-7 rounded-[6px] text-[11px] font-semibold cursor-pointer transition-colors ${
                      historyStatusFilter === f.id
                        ? 'bg-white dark:bg-[#111113] text-zinc-900 dark:text-zinc-100 border border-zinc-200 dark:border-zinc-700'
                        : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                    }`}
                   size="sm" material="tinted" tint={0.5}>
                    {f.label}
                  </GlassButton>
                ))}
              </div>
              <GlassButton
                type="button"
                onClick={handleRefreshHistory}
                disabled={loadingHistory}
                className="w-8 h-8 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 rounded-[8px] text-zinc-600 dark:text-zinc-400 flex items-center justify-center cursor-pointer transition-colors"
                title="রিফ্রেশ"
               size="sm" material="tinted" tint={0.5}>
                <RefreshCw className={`w-4 h-4 ${loadingHistory ? 'animate-spin text-[#c2410c]' : ''}`} strokeWidth={1.5} />
              </GlassButton>
            </div>
          </div>

          {loadingHistory ? (
            <div className="py-16 text-center text-xs text-zinc-500 dark:text-zinc-400 flex items-center justify-center gap-2">
              <Loader2 className="w-5 h-5 animate-spin text-[#c2410c]" strokeWidth={1.5} />
              <span>ইতিহাস লোড হচ্ছে...</span>
            </div>
          ) : filteredHistory.length === 0 ? (
            <div className="py-16 px-6 text-center space-y-3">
              <div className="w-11 h-11 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-400 dark:text-zinc-500 flex items-center justify-center mx-auto">
                <Mail className="w-5 h-5" strokeWidth={1.5} />
              </div>
              <p className="text-sm font-bold text-zinc-800 dark:text-zinc-200">কোনো ইমেইল রেকর্ড পাওয়া যায়নি</p>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                "ইমেইল লিখুন" ট্যাব থেকে কাস্টমারদের কাছে প্রথম ইমেইল পাঠালে এখানে তা সংরক্ষিত হবে।
              </p>
              <GlassButton
                type="button"
                onClick={() => setActiveTab('compose')}
                className="px-4 h-9 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] text-xs font-semibold cursor-pointer transition-colors"
               material="tinted" tint={0.5}>
                নতুন ইমেইল লিখুন
              </GlassButton>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider">
                    <th className="py-3 px-4">প্রাপক (Recipient)</th>
                    <th className="py-3 px-4">বিষয় ও টেমপ্লেট</th>
                    <th className="py-3 px-4">প্রেরক (From)</th>
                    <th className="py-3 px-4">তারিখ ও সময়</th>
                    <th className="py-3 px-4">স্ট্যাটাস</th>
                    <th className="py-3 px-4 text-right">অ্যাকশন</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800 text-xs">
                  {filteredHistory.map((item) => (
                    <tr
                      key={item.id}
                      onClick={() => setInspectingRecord(item)}
                      className="hover:bg-zinc-50 dark:hover:bg-zinc-900/60 transition-colors cursor-pointer"
                    >
                      <td className="py-3 px-4 align-top">
                        <div className="font-bold text-zinc-900 dark:text-zinc-100">{item.recipientName}</div>
                        <div className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                          {item.recipientEmail}
                        </div>
                      </td>
                      <td className="py-3 px-4 align-top max-w-xs">
                        <div className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">{item.subject}</div>
                        <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                          {item.templateName}
                        </div>
                      </td>
                      <td className="py-3 px-4 align-top">
                        <div className="text-zinc-800 dark:text-zinc-200 font-medium">{item.senderName}</div>
                        <div className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">{item.senderEmail}</div>
                      </td>
                      <td className="py-3 px-4 align-top whitespace-nowrap font-mono tabular-nums text-[11px] text-zinc-600 dark:text-zinc-400">
                        {new Date(item.sentAt).toLocaleString('bn-BD', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </td>
                      <td className="py-3 px-4 align-top whitespace-nowrap">
                        {item.status === 'sent' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60 text-emerald-700 dark:text-emerald-400 font-semibold text-[11px]">
                            <CheckCircle2 className="w-3 h-3" strokeWidth={1.5} />
                            <span>Sent</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 font-semibold text-[11px]">
                            <AlertCircle className="w-3 h-3" strokeWidth={1.5} />
                            <span>Failed</span>
                          </span>
                        )}
                      </td>
                      <td
                        className="py-3 px-4 align-top text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1">
                          <GlassButton
                            type="button"
                            onClick={() => setInspectingRecord(item)}
                            className="p-1.5 text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-[8px] cursor-pointer transition-colors"
                            title="বিস্তারিত দেখুন"
                           tint={0.5}>
                            <Eye className="w-4 h-4" strokeWidth={1.5} />
                          </GlassButton>
                          <GlassButton
                            type="button"
                            onClick={() => handleDeleteHistoryItem(item.id)}
                            className="p-1.5 text-zinc-400 dark:text-zinc-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-[8px] cursor-pointer transition-colors"
                            title="মুছে ফেলুন"
                           tint={0.5}>
                            <Trash2 className="w-4 h-4" strokeWidth={1.5} />
                          </GlassButton>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 3: DYNAMIC TEMPLATES MANAGER                                  */}
      {/* ================================================================= */}
      {activeTab === 'templates' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">ডাইনামিক ইমেইল টেমপ্লেট</h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                নতুন টেমপ্লেট তৈরি করুন, বিদ্যমান টেমপ্লেট এডিট বা ডুপ্লিকেট করুন এবং যেকোনো সময় ব্যবহার করুন
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <GlassButton
                type="button"
                onClick={handleRestoreBuiltInTemplates}
                className="h-9 px-3 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 rounded-[10px] text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
               material="tinted" tint={0.5}>
                <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span>বিল্ট-ইন রিস্টোর</span>
              </GlassButton>
              <GlassButton
                type="button"
                onClick={openCreateTemplateModal}
                className="h-9 px-4 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
               material="tinted" tint={0.5}>
                <Plus className="w-4 h-4" strokeWidth={1.5} />
                <span>নতুন টেমপ্লেট</span>
              </GlassButton>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {templates.map((tpl) => (
              <div
                key={tpl.id}
                className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">{tpl.name}</h3>
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                        {tpl.category} · {tpl.isBuiltIn ? 'বিল্ট-ইন' : 'কাস্টম'}
                      </p>
                    </div>
                    <GlassButton
                      type="button"
                      onClick={() => {
                        applyTemplateToEditor(tpl);
                        setActiveTab('compose');
                      }}
                      className="h-8 px-3 bg-zinc-900 dark:bg-zinc-800 hover:bg-zinc-800 dark:hover:bg-zinc-700 text-white rounded-[8px] text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
                     size="sm" material="tinted" tint={0.5}>
                      ব্যবহার করুন
                    </GlassButton>
                  </div>
                  <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-2">{tpl.description}</p>
                  {tpl.subject && (
                    <p className="text-xs font-semibold text-zinc-800 dark:text-zinc-200 mt-2 truncate">
                      Subject: {tpl.subject}
                    </p>
                  )}
                </div>

                <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800 flex items-center justify-end gap-2">
                  <GlassButton
                    type="button"
                    onClick={() => openEditTemplateModal(tpl)}
                    className="h-8 px-2.5 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 rounded-[8px] text-xs font-semibold text-zinc-700 dark:text-zinc-300 flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                   size="sm" material="tinted" tint={0.5}>
                    <Edit3 className="w-3.5 h-3.5" strokeWidth={1.5} />
                    <span>এডিট</span>
                  </GlassButton>
                  <GlassButton
                    type="button"
                    onClick={() => handleDuplicateTemplate(tpl)}
                    className="h-8 px-2.5 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 rounded-[8px] text-xs font-semibold text-zinc-700 dark:text-zinc-300 flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                   size="sm" material="tinted" tint={0.5}>
                    <Copy className="w-3.5 h-3.5" strokeWidth={1.5} />
                    <span>ডুপ্লিকেট</span>
                  </GlassButton>
                  <GlassButton
                    type="button"
                    onClick={() => handleDeleteTemplate(tpl)}
                    className="h-8 px-2.5 bg-white dark:bg-zinc-900 hover:bg-rose-50 dark:hover:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 rounded-[8px] text-xs font-semibold text-rose-600 dark:text-rose-400 flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                   size="sm" material="tinted" tint={0.5}>
                    <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                    <span>মুছুন</span>
                  </GlassButton>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 4: SENDER EMAILS MANAGER                                      */}
      {/* ================================================================= */}
      {activeTab === 'senders' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                প্রেরক ইমেইল ঠিকানা (Sender Identities)
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                support@bexobd.online ছাড়াও info@bexobd.online বা আপনার নিজস্ব অন্য ইমেইল যোগ করুন
              </p>
            </div>
            <GlassButton
              type="button"
              onClick={openAddSenderModal}
              className="h-9 px-4 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
             material="tinted" tint={0.5}>
              <Plus className="w-4 h-4" strokeWidth={1.5} />
              <span>নতুন প্রেরক ইমেইল যোগ করুন</span>
            </GlassButton>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {senderProfiles.map((sp) => (
              <div
                key={sp.id}
                className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 truncate">{sp.label}</h3>
                      <p className="text-xs font-mono text-zinc-700 dark:text-zinc-300 mt-1 truncate">
                        {sp.displayName} &lt;{sp.email}&gt;
                      </p>
                      {sp.replyTo && (
                        <p className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400 mt-0.5">
                          Reply-To: {sp.replyTo}
                        </p>
                      )}
                      {sp.useEnvFromRelay &&
                        !sp.email.trim().toLowerCase().endsWith('@bexobd.online') && (
                          <p className="text-[11px] text-amber-700 dark:text-amber-400 mt-1">
                            support@bexobd.online From দিয়ে পাঠিয়ে Reply-To হিসেবে ব্যবহৃত হবে
                          </p>
                        )}
                    </div>
                    {sp.isDefault && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/20 text-[11px] font-bold text-emerald-700 dark:text-emerald-400 shrink-0">
                        <Check className="w-3 h-3" strokeWidth={1.5} />
                        <span>ডিফল্ট</span>
                      </span>
                    )}
                  </div>
                </div>

                <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2">
                  <GlassButton
                    type="button"
                    onClick={() => {
                      setSelectedSenderId(sp.id);
                      setCustomReplyTo(sp.replyTo || '');
                      setActiveTab('compose');
                    }}
                    className="h-8 px-3 bg-zinc-900 dark:bg-zinc-800 hover:bg-zinc-800 dark:hover:bg-zinc-700 text-white rounded-[8px] text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                   size="sm" material="tinted" tint={0.5}>
                    এই ইমেইল দিয়ে পাঠান
                  </GlassButton>
                  <div className="flex items-center gap-1.5">
                    {!sp.isDefault && (
                      <GlassButton
                        type="button"
                        onClick={() => handleSetDefaultSender(sp.id)}
                        className="h-8 px-2.5 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 rounded-[8px] text-xs font-semibold text-zinc-700 dark:text-zinc-300 whitespace-nowrap shrink-0 cursor-pointer"
                       size="sm" material="tinted" tint={0.5}>
                        ডিফল্ট করুন
                      </GlassButton>
                    )}
                    <GlassButton
                      type="button"
                      onClick={() => openEditSenderModal(sp)}
                      className="h-8 px-2.5 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 rounded-[8px] text-xs font-semibold text-zinc-700 dark:text-zinc-300 whitespace-nowrap shrink-0 cursor-pointer"
                     size="sm" material="tinted" tint={0.5}>
                      এডিট
                    </GlassButton>
                    {senderProfiles.length > 1 && (
                      <GlassButton
                        type="button"
                        onClick={() => handleDeleteSender(sp)}
                        className="h-8 px-2.5 bg-white dark:bg-zinc-900 hover:bg-rose-50 dark:hover:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 rounded-[8px] text-xs font-semibold text-rose-600 dark:text-rose-400 whitespace-nowrap shrink-0 cursor-pointer"
                       size="sm" material="tinted" tint={0.5}>
                        মুছুন
                      </GlassButton>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL: FULL EMAIL PREVIEW                                         */}
      {/* ================================================================= */}
      {isPreviewModalOpen && (
        <div className="fixed inset-0 z-50 bg-zinc-950/50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden shadow-sm">
            <div className="px-5 py-4 bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">পূর্ণাঙ্গ ইমেইল প্রিভিউ</h3>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono mt-0.5">
                  From: {activeSender.displayName} &lt;{activeSender.email}&gt; · To:{' '}
                  {previewRecipient
                    ? `${previewRecipient.email}${isMultiRecipient ? ` (+${toBengaliNumber(activeRecipients.length - 1)} জন)` : ''}`
                    : '(নির্বাচিত নয়)'}
                </p>
              </div>
              <GlassButton
                type="button"
                onClick={() => setIsPreviewModalOpen(false)}
                className="p-1.5 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 rounded-[8px] text-zinc-500 dark:text-zinc-400 cursor-pointer"
               tint={0.5}>
                <X className="w-4 h-4" strokeWidth={1.5} />
              </GlassButton>
            </div>
            <div className="flex-1 bg-zinc-100 dark:bg-zinc-950 p-3 overflow-hidden">
              {previewLoading ? (
                <div className="h-[520px] flex items-center justify-center text-xs text-zinc-500 dark:text-zinc-400 gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-[#c2410c]" strokeWidth={1.5} />
                  <span>অফিশিয়াল প্রিভিউ রেন্ডার হচ্ছে...</span>
                </div>
              ) : (
                <iframe
                  title="Full Email Preview"
                  srcDoc={previewHtml}
                  sandbox=""
                  className="w-full h-[540px] bg-white rounded-[10px] border border-zinc-200 dark:border-zinc-800"
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL: INSPECT SENT EMAIL RECORD                                  */}
      {/* ================================================================= */}
      {inspectingRecord && (
        <div className="fixed inset-0 z-50 bg-zinc-950/50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden shadow-sm">
            <div className="px-5 py-4 bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 truncate">
                  {inspectingRecord.subject}
                </h3>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 tabular-nums">
                  {inspectingRecord.status === 'sent' ? 'Sent' : 'Failed'} ·{' '}
                  {new Date(inspectingRecord.sentAt).toLocaleString('bn-BD')} ·{' '}
                  {inspectingRecord.templateName}
                </p>
              </div>
              <GlassButton
                type="button"
                onClick={() => setInspectingRecord(null)}
                className="p-1.5 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 rounded-[8px] text-zinc-500 dark:text-zinc-400 cursor-pointer shrink-0"
               tint={0.5}>
                <X className="w-4 h-4" strokeWidth={1.5} />
              </GlassButton>
            </div>

            <div className="px-5 py-3 bg-zinc-50 dark:bg-zinc-900/50 border-b border-zinc-200 dark:border-zinc-800 text-xs space-y-1">
              <div>
                <span className="text-zinc-500 dark:text-zinc-400 font-semibold">From:</span>{' '}
                <span className="font-mono text-zinc-900 dark:text-zinc-100">
                  {inspectingRecord.senderName} &lt;{inspectingRecord.senderEmail}&gt;
                </span>
              </div>
              <div>
                <span className="text-zinc-500 dark:text-zinc-400 font-semibold">To:</span>{' '}
                <span className="font-mono text-zinc-900 dark:text-zinc-100">
                  {inspectingRecord.recipientName} &lt;{inspectingRecord.recipientEmail}&gt;
                </span>
              </div>
              {inspectingRecord.errorMessage && (
                <div className="text-rose-600 dark:text-rose-400 font-semibold">
                  ত্রুটি: {inspectingRecord.errorMessage}
                </div>
              )}
              {inspectingRecord.messageId && (
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono">
                  Message ID: {inspectingRecord.messageId}
                </div>
              )}
            </div>

            <div className="flex-1 bg-zinc-100 dark:bg-zinc-950 p-3 overflow-hidden">
              <iframe
                title="Sent Email Snapshot"
                srcDoc={buildClientPreviewHtml({
                  subject: inspectingRecord.subject,
                  body: inspectingRecord.body,
                  senderName: inspectingRecord.senderName,
                  senderEmail: inspectingRecord.senderEmail,
                })}
                sandbox=""
                className="w-full h-[420px] bg-white rounded-[10px] border border-zinc-200 dark:border-zinc-800"
              />
            </div>

            <div className="px-5 py-3.5 border-t border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-2 bg-zinc-50 dark:bg-zinc-900">
              <GlassButton
                type="button"
                onClick={() => handleDeleteHistoryItem(inspectingRecord.id)}
                className="h-9 px-3 bg-white dark:bg-zinc-900 hover:bg-rose-50 dark:hover:bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-500/30 rounded-[10px] text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
               material="tinted" tint={0.5}>
                রেকর্ড মুছুন
              </GlassButton>
              <GlassButton
                type="button"
                onClick={() => handleReuseSentEmail(inspectingRecord)}
                className="h-9 px-4 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
               material="tinted" tint={0.5}>
                খসড়া হিসেবে আবার ব্যবহার করুন
              </GlassButton>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL: ADD / EDIT SENDER EMAIL                                    */}
      {/* ================================================================= */}
      {isSenderModalOpen && (
        <div className="fixed inset-0 z-50 bg-zinc-950/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveSenderProfile}
            className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl w-full max-w-md overflow-hidden shadow-sm"
          >
            <div className="px-5 py-4 bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
              <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                {editingSender ? 'প্রেরক ইমেইল এডিট করুন' : 'নতুন প্রেরক ইমেইল যোগ করুন'}
              </h3>
              <GlassButton
                type="button"
                onClick={() => setIsSenderModalOpen(false)}
                className="p-1.5 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 rounded-[8px] text-zinc-500 dark:text-zinc-400 cursor-pointer"
               tint={0.5}>
                <X className="w-4 h-4" strokeWidth={1.5} />
              </GlassButton>
            </div>

            <div className="p-5 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  প্রেরকের প্রদর্শিত নাম (Display Name)
                </label>
                <input
                  type="text"
                  required
                  value={senderFormDisplayName}
                  onChange={(e) => setSenderFormDisplayName(e.target.value)}
                  placeholder="যেমন: BexoBD Support"
                  className="w-full h-9 px-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#c2410c]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  ইমেইল ঠিকানা (Sender Email) <span className="text-rose-600 dark:text-rose-400">*</span>
                </label>
                <input
                  type="email"
                  required
                  value={senderFormEmail}
                  onChange={(e) => setSenderFormEmail(e.target.value)}
                  placeholder="support@bexobd.online বা আপনার অন্য ইমেইল"
                  className="w-full h-9 px-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs font-mono text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#c2410c]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  পরিচিতি লেবেল (ঐচ্ছিক)
                </label>
                <input
                  type="text"
                  value={senderFormLabel}
                  onChange={(e) => setSenderFormLabel(e.target.value)}
                  placeholder="যেমন: Customer Support Desk"
                  className="w-full h-9 px-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#c2410c]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  ডিফল্ট Reply-To ইমেইল (ঐচ্ছিক)
                </label>
                <input
                  type="email"
                  value={senderFormReplyTo}
                  onChange={(e) => setSenderFormReplyTo(e.target.value)}
                  placeholder="খালি রাখলে প্রেরক ইমেইলেই রিপ্লাই আসবে"
                  className="w-full h-9 px-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs font-mono text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#c2410c]"
                />
              </div>

              {senderFormEmail.trim().toLowerCase().endsWith('@bexobd.online') ? (
                <p className="text-[11px] text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/20 rounded-[10px] px-3 py-2">
                  bexobd.online ডোমেইনের ইমেইল সরাসরি <strong>From</strong> ঠিকানা হিসেবে পাঠানো হবে।
                </p>
              ) : (
                <label className="flex items-start gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={senderFormUseRelay}
                    onChange={(e) => setSenderFormUseRelay(e.target.checked)}
                    className="mt-0.5 rounded border-zinc-300 dark:border-zinc-700 accent-[#c2410c]"
                  />
                  <span>
                    এই ইমেইলটি ভেরিফাইড ডোমেইন না হলে <strong>support@bexobd.online</strong> From ব্যবহার করে এই ইমেইলটি{' '}
                    <strong>Reply-To</strong> হিসেবে পাঠান (যেমন Gmail / Yahoo ঠিকানার ক্ষেত্রে)।
                  </span>
                </label>
              )}

              <label className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={senderFormIsDefault}
                  onChange={(e) => setSenderFormIsDefault(e.target.checked)}
                  className="rounded border-zinc-300 dark:border-zinc-700 accent-[#c2410c]"
                />
                <span>ডিফল্ট প্রেরক হিসেবে সেট করুন</span>
              </label>

              <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800 flex gap-2">
                <GlassButton
                  type="button"
                  onClick={() => setIsSenderModalOpen(false)}
                  className="flex-1 h-9 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 rounded-[10px] text-xs font-bold cursor-pointer"
                 material="tinted" tint={0.5}>
                  বাতিল
                </GlassButton>
                <GlassButton
                  type="submit"
                  disabled={savingSender}
                  className="flex-1 h-9 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] text-xs font-bold cursor-pointer disabled:opacity-50"
                 material="tinted" tint={0.5}>
                  {savingSender ? 'সেভ হচ্ছে...' : 'সংরক্ষণ করুন'}
                </GlassButton>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL: CREATE / EDIT TEMPLATE                                     */}
      {/* ================================================================= */}
      {isTemplateModalOpen && (
        <div className="fixed inset-0 z-50 bg-zinc-950/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveTemplateForm}
            className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl w-full max-w-2xl overflow-hidden shadow-sm max-h-[90vh] flex flex-col"
          >
            <div className="px-5 py-4 bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between shrink-0">
              <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                {editingTemplate ? 'টেমপ্লেট এডিট করুন' : 'নতুন ইমেইল টেমপ্লেট তৈরি করুন'}
              </h3>
              <GlassButton
                type="button"
                onClick={() => setIsTemplateModalOpen(false)}
                className="p-1.5 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 rounded-[8px] text-zinc-500 dark:text-zinc-400 cursor-pointer"
               tint={0.5}>
                <X className="w-4 h-4" strokeWidth={1.5} />
              </GlassButton>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                    টেমপ্লেটের নাম <span className="text-rose-600 dark:text-rose-400">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={tplFormName}
                    onChange={(e) => setTplFormName(e.target.value)}
                    placeholder="যেমন: পেমেন্ট রিমাইন্ডার"
                    className="w-full h-9 px-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#c2410c]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                    ক্যাটাগরি
                  </label>
                  <select
                    value={tplFormCategory}
                    onChange={(e) => setTplFormCategory(e.target.value as EmailTemplate['category'])}
                    className="w-full h-9 px-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                  >
                    <option value="account">Account</option>
                    <option value="order">Order</option>
                    <option value="payment">Payment</option>
                    <option value="custom">Custom</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  সংক্ষিপ্ত বিবরণ
                </label>
                <input
                  type="text"
                  value={tplFormDescription}
                  onChange={(e) => setTplFormDescription(e.target.value)}
                  placeholder="এই টেমপ্লেটটি কখন ব্যবহার করবেন..."
                  className="w-full h-9 px-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#c2410c]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  ডিফল্ট Subject
                </label>
                <input
                  type="text"
                  value={tplFormSubject}
                  onChange={(e) => setTplFormSubject(e.target.value)}
                  placeholder="যেমন: {{customer_name}}, আপনার অর্ডার #{{order_id}} আপডেট"
                  className="w-full h-9 px-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#c2410c]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  ডিফল্ট Body
                </label>
                <textarea
                  rows={8}
                  value={tplFormBody}
                  onChange={(e) => setTplFormBody(e.target.value)}
                  placeholder="প্লেসহোল্ডার যেমন {{customer_name}}, {{customer_email}}, {{order_id}} ব্যবহার করতে পারেন..."
                  className="w-full px-3 py-2 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs leading-relaxed text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#c2410c]"
                />
              </div>

              <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800 flex gap-2">
                <GlassButton
                  type="button"
                  onClick={() => setIsTemplateModalOpen(false)}
                  className="flex-1 h-9 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 rounded-[10px] text-xs font-bold cursor-pointer"
                 material="tinted" tint={0.5}>
                  বাতিল
                </GlassButton>
                <GlassButton
                  type="submit"
                  disabled={savingTemplate}
                  className="flex-1 h-9 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] text-xs font-bold cursor-pointer disabled:opacity-50"
                 material="tinted" tint={0.5}>
                  {savingTemplate ? 'সেভ হচ্ছে...' : 'টেমপ্লেট সংরক্ষণ করুন'}
                </GlassButton>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
