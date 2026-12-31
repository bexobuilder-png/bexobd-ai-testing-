import { supabase } from './supabase';
import {
  CHANGE_NOTIFICATION_TEMPLATES,
  CHANGE_NOTIFICATION_SUPPORT_CONTACT,
} from '../../shared/changeNotifications';

export const ADMIN_EMAIL_SENDERS_KEY = 'admin_email_senders_v1';
export const ADMIN_EMAIL_TEMPLATES_KEY = 'admin_email_templates_v1';
export const ADMIN_EMAIL_HISTORY_KEY = 'admin_email_history_v1';

export const EMAIL_PLACEHOLDERS = [
  { key: 'customer_name', token: '{{customer_name}}', label: 'কাস্টমারের নাম' },
  { key: 'customer_email', token: '{{customer_email}}', label: 'কাস্টমারের ইমেইল' },
  { key: 'wrong_email', token: '{{wrong_email}}', label: 'ভুল ইমেইল' },
  { key: 'correct_email', token: '{{correct_email}}', label: 'সঠিক ইমেইল' },
  { key: 'order_id', token: '{{order_id}}', label: 'অর্ডার আইডি' },
  { key: 'product_name', token: '{{product_name}}', label: 'প্রোডাক্টের নাম' },
  { key: 'amount', token: '{{amount}}', label: 'টাকার পরিমাণ' },
  { key: 'change_type', token: '{{change_type}}', label: 'পরিবর্তনের ধরন' },
  { key: 'change_summary', token: '{{change_summary}}', label: 'পরিবর্তনের সারসংক্ষেপ' },
  { key: 'event_time', token: '{{event_time}}', label: 'তারিখ ও সময়' },
  { key: 'ip_address', token: '{{ip_address}}', label: 'IP ঠিকানা' },
  { key: 'device_info', token: '{{device_info}}', label: 'ডিভাইস / ব্রাউজার' },
  { key: 'support_contact', token: '{{support_contact}}', label: 'সাপোর্ট যোগাযোগ' },
] as const;

export interface EmailPlaceholderValues {
  customer_name: string;
  customer_email: string;
  wrong_email: string;
  correct_email: string;
  order_id: string;
  product_name: string;
  amount: string;
  change_type?: string;
  change_summary?: string;
  event_time?: string;
  ip_address?: string;
  device_info?: string;
  support_contact?: string;
}

export interface EmailSenderProfile {
  id: string;
  label: string;
  displayName: string;
  email: string;
  replyTo?: string;
  useEnvFromRelay?: boolean;
  isDefault?: boolean;
  isBuiltIn?: boolean;
  createdAt: string;
}

export interface EmailTemplate {
  id: string;
  name: string;
  category: 'account' | 'order' | 'payment' | 'custom';
  description: string;
  subject: string;
  body: string;
  isBuiltIn?: boolean;
  updatedAt: string;
}

export interface SentEmailRecord {
  id: string;
  recipientUserId?: string;
  recipientName: string;
  recipientEmail: string;
  senderName: string;
  senderEmail: string;
  replyTo?: string;
  templateId?: string;
  templateName: string;
  subject: string;
  body: string;
  status: 'sent' | 'failed';
  provider?: string;
  messageId?: string;
  errorMessage?: string;
  sentBy: string;
  sentAt: string;
}

export interface EmailServerStatus {
  configured: boolean;
  provider: 'resend' | 'smtp' | 'none';
  source?: 'env_resend' | 'env_smtp' | 'none';
  hasResend: boolean;
  hasSmtp: boolean;
  envDefaultFrom: string;
  smtpUser: string | null;
}

export const DEFAULT_SENDER_PROFILES: EmailSenderProfile[] = [
  {
    id: 'builtin_support',
    label: 'BexoBD Support',
    displayName: 'BexoBD Support',
    email: 'support@bexobd.online',
    replyTo: '',
    useEnvFromRelay: false,
    isDefault: true,
    isBuiltIn: false,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
];

export const BUILT_IN_EMAIL_TEMPLATES: EmailTemplate[] = [
  {
    id: 'wrong_email_bn',
    name: 'ভুল ইমেইল ঠিকানা (Wrong Email — বাংলা)',
    category: 'account',
    description: 'ভুল বানানের ইমেইল (যেমন gamil.com) দিয়ে রেজিস্ট্রেশন করলে সঠিক ইমেইলে পুনরায় রেজিস্ট্রেশনের নির্দেশনা।',
    subject: 'গুরুত্বপূর্ণ: আপনার BexoBD রেজিস্ট্রেশন ইমেইল ঠিকানা সংশোধন করুন',
    body: [
      'আসসালামু আলাইকুম {{customer_name}},',
      '',
      'আপনি BexoBD-তে অ্যাকাউন্ট খোলার সময় ভুল ইমেইল ঠিকানা ({{wrong_email}}) ব্যবহার করেছেন। ভুল ইমেইলের কারণে আপনার অ্যাকাউন্ট ভেরিফিকেশন ইমেইল বা প্রয়োজনীয় নোটিফিকেশন পৌঁছাতে পারছে না।',
      '',
      'আপনার সঠিক ইমেইল ঠিকানাটি সম্ভবত: {{correct_email}}',
      '',
      'অনুগ্রহ করে আপনার সঠিক ইমেইল ঠিকানা ({{correct_email}}) দিয়ে আবার নতুন করে রেজিস্ট্রেশন সম্পন্ন করুন:',
      'https://www.bexobd.online/register',
      '',
      'রেজিস্ট্রেশনের পর ইমেইলে প্রাপ্ত ভেরিফিকেশন কোড বা লিংকের মাধ্যমে অ্যাকাউন্ট নিশ্চিত করুন। কোনো সহযোগিতার প্রয়োজন হলে আমাদের সাপোর্ট টিমের সাথে যোগাযোগ করুন।',
      '',
      'ধন্যবাদান্তে,',
      'টিম BexoBD',
    ].join('\n'),
    isBuiltIn: true,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'verification_reminder',
    name: 'ভেরিফিকেশন রিমাইন্ডার (Verification Reminder)',
    category: 'account',
    description: 'যাঁরা এখনো ইমেইল ভেরিফাই করেননি তাঁদের জন্য রিমাইন্ডার।',
    subject: 'আপনার BexoBD অ্যাকাউন্ট ভেরিফিকেশন সম্পন্ন করুন',
    body: [
      'আসসালামু আলাইকুম {{customer_name}},',
      '',
      'BexoBD Dropshipping & Reselling Platform-এ স্বাগতম! আপনার অ্যাকাউন্ট ({{customer_email}}) এখনো সম্পূর্ণভাবে ভেরিফাই করা হয়নি।',
      '',
      'আপনার ড্যাশবোর্ড, প্রোডাক্ট ক্যাটালগ এবং অর্ডার সুবিধা চালু করতে অনুগ্রহ করে আপনার ইমেইলের Inbox অথবা Spam/Junk ফোল্ডার চেক করে ভেরিফিকেশন সম্পন্ন করুন:',
      'https://www.bexobd.online/login',
      '',
      'যদি ভেরিফিকেশন ইমেইল পেতে কোনো সমস্যা হয়, অনুগ্রহ করে আমাদের সাথে যোগাযোগ করুন।',
      '',
      'শুভেচ্ছান্তে,',
      'BexoBD সাপোর্ট টিম',
    ].join('\n'),
    isBuiltIn: true,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'welcome_email',
    name: 'স্বাগতম ইমেইল (Welcome Email)',
    category: 'account',
    description: 'নতুন রিসেলার বা কাস্টমারকে স্বাগতম জানানোর ইমেইল।',
    subject: 'BexoBD-তে স্বাগতম, {{customer_name}}! আপনার রিসেলিং যাত্রা শুরু করুন',
    body: [
      'আসসালামু আলাইকুম {{customer_name}},',
      '',
      'BexoBD Dropshipping & Reselling Platform-এ আপনাকে আন্তরিক স্বাগতম! আপনার অ্যাকাউন্ট ({{customer_email}}) এখন সক্রিয় রয়েছে।',
      '',
      'এখন আপনি কোনো পুঁজি ছাড়াই আমাদের হাজারো যাচাইকৃত প্রোডাক্ট রিসেল করে ঘরে বসে আয় শুরু করতে পারেন। ড্যাশবোর্ডে প্রবেশ করতে নিচের লিংকে ভিজিট করুন:',
      'https://www.bexobd.online/dashboard',
      '',
      'আপনার সফল অনলাইন ব্যবসার জন্য শুভকামনা রইল।',
      '',
      'ধন্যবাদ,',
      'টিম BexoBD',
    ].join('\n'),
    isBuiltIn: true,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'order_confirmation',
    name: 'অর্ডার কনফার্মেশন (Order Confirmation)',
    category: 'order',
    description: 'অর্ডার কনফার্ম হওয়ার আপডেট ইমেইল।',
    subject: 'অর্ডার কনফার্ম হয়েছে — #{{order_id}} | BexoBD',
    body: [
      'আসসালামু আলাইকুম {{customer_name}},',
      '',
      'আপনার অর্ডারটি সফলভাবে কনফার্ম করা হয়েছে। অর্ডারের বিবরণ নিচে দেওয়া হলো:',
      '',
      'অর্ডার আইডি: #{{order_id}}',
      'প্রোডাক্ট: {{product_name}}',
      'মোট মূল্য: ৳{{amount}}',
      '',
      'আমাদের টিম দ্রুত আপনার পার্সেলটি প্যাকিং ও কুরিয়ারে পাঠানোর প্রস্তুতি নিচ্ছে। অর্ডার ট্র্যাক করতে ড্যাশবোর্ড ভিজিট করুন:',
      'https://www.bexobd.online/dashboard/orders',
      '',
      'ধন্যবাদান্তে,',
      'টিম BexoBD',
    ].join('\n'),
    isBuiltIn: true,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'order_shipped',
    name: 'অর্ডার শিপড (Order Shipped)',
    category: 'order',
    description: 'পার্সেল কুরিয়ারে শিপড হওয়ার পর কাস্টমারকে জানানোর ইমেইল।',
    subject: 'আপনার অর্ডার #{{order_id}} কুরিয়ারে পাঠানো হয়েছে | BexoBD',
    body: [
      'আসসালামু আলাইকুম {{customer_name}},',
      '',
      'সুসংবাদ! আপনার অর্ডার (#{{order_id}}) — {{product_name}} (৳{{amount}}) সফলভাবে কুরিয়ারে হস্তান্তর (Shipped) করা হয়েছে।',
      '',
      'পার্সেলটি শীঘ্রই কাস্টমারের ঠিকানায় পৌঁছে যাবে। ডেলিভারির সর্বশেষ অবস্থা দেখতে আপনার অর্ডার তালিকা দেখুন:',
      'https://www.bexobd.online/dashboard/orders',
      '',
      'BexoBD-এর সাথে থাকার জন্য ধন্যবাদ।',
      '',
      'শুভেচ্ছান্তে,',
      'টিম BexoBD',
    ].join('\n'),
    isBuiltIn: true,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'payment_received',
    name: 'পেমেন্ট রিসিভড (Payment Received)',
    category: 'payment',
    description: 'পেমেন্ট বা ব্যালেন্স রিসিভ নিশ্চিত করার ইমেইল।',
    subject: 'পেমেন্ট নিশ্চিত হয়েছে (৳{{amount}}) — #{{order_id}} | BexoBD',
    body: [
      'আসসালামু আলাইকুম {{customer_name}},',
      '',
      'আমরা সফলভাবে আপনার ৳{{amount}} পেমেন্ট গ্রহণ করেছি।',
      '',
      'রেফারেন্স / অর্ডার আইডি: #{{order_id}}',
      'বিবরণ: {{product_name}}',
      '',
      'আপনার লেনদেনের বিস্তারিত ড্যাশবোর্ডের ব্যালেন্স স্টেটমেন্ট বা অর্ডার পেজে দেখতে পারবেন:',
      'https://www.bexobd.online/dashboard/balance-statement',
      '',
      'ধন্যবাদান্তে,',
      'টিম BexoBD',
    ].join('\n'),
    isBuiltIn: true,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  ...CHANGE_NOTIFICATION_TEMPLATES.map((tpl) => ({
    id: tpl.id,
    name: tpl.name,
    category: tpl.category,
    description: tpl.description,
    subject: tpl.subject,
    body: tpl.body,
    isBuiltIn: true,
    updatedAt: tpl.updatedAt,
  })),
  {
    id: 'blank_custom',
    name: 'ব্ল্যাংক / কাস্টম (Blank / Custom)',
    category: 'custom',
    description: 'সম্পূর্ণ নিজের মতো Subject ও Message লিখে পাঠানোর জন্য খালি টেমপ্লেট।',
    subject: '',
    body: '',
    isBuiltIn: true,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

const COMMON_EMAIL_DOMAIN_TYPOS: Record<string, string> = {
  'gamil.com': 'gmail.com',
  'gmial.com': 'gmail.com',
  'gmal.com': 'gmail.com',
  'gmaill.com': 'gmail.com',
  'gmail.con': 'gmail.com',
  'gmail.co': 'gmail.com',
  'gmail.cm': 'gmail.com',
  'gnail.com': 'gmail.com',
  'gmil.com': 'gmail.com',
  'yaho.com': 'yahoo.com',
  'yahooo.com': 'yahoo.com',
  'yahoo.con': 'yahoo.com',
  'yhoo.com': 'yahoo.com',
  'hotmal.com': 'hotmail.com',
  'hotmai.com': 'hotmail.com',
  'hotmail.con': 'hotmail.com',
  'outlok.com': 'outlook.com',
  'outllok.com': 'outlook.com',
  'outlook.con': 'outlook.com',
  'iclod.com': 'icloud.com',
  'icloud.con': 'icloud.com',
};

export function suggestCorrectedEmail(rawEmail: string): string {
  const clean = String(rawEmail || '').trim();
  const atIndex = clean.indexOf('@');
  if (atIndex <= 0) return clean;
  const local = clean.slice(0, atIndex);
  const domain = clean.slice(atIndex + 1).toLowerCase();
  if (COMMON_EMAIL_DOMAIN_TYPOS[domain]) {
    return `${local}@${COMMON_EMAIL_DOMAIN_TYPOS[domain]}`;
  }
  if (domain.endsWith('.con')) {
    return `${local}@${domain.slice(0, -4)}.com`;
  }
  return clean;
}

export function applyTemplatePlaceholders(
  text: string,
  values: Partial<EmailPlaceholderValues>
): string {
  if (!text) return '';
  const map: Record<string, string> = {
    '{{customer_name}}': values.customer_name?.trim() || 'প্রিয় গ্রাহক',
    '{{customer_email}}': values.customer_email?.trim() || '',
    '{{wrong_email}}': values.wrong_email?.trim() || values.customer_email?.trim() || '',
    '{{correct_email}}': values.correct_email?.trim() || '',
    '{{order_id}}': values.order_id?.trim() || '',
    '{{product_name}}': values.product_name?.trim() || '',
    '{{amount}}': values.amount?.trim() || '',
    '{{change_type}}': values.change_type?.trim() || 'অ্যাকাউন্ট পরিবর্তন',
    '{{change_summary}}': values.change_summary?.trim() || '',
    '{{event_time}}': values.event_time?.trim() || '',
    '{{ip_address}}': values.ip_address?.trim() || '',
    '{{device_info}}': values.device_info?.trim() || '',
    '{{support_contact}}': values.support_contact?.trim() || CHANGE_NOTIFICATION_SUPPORT_CONTACT,
  };

  let output = text;
  for (const [token, replacement] of Object.entries(map)) {
    output = output.split(token).join(replacement);
  }
  return output;
}

export function escapeClientEmailHtml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildClientPreviewHtml(params: {
  subject: string;
  body: string;
  senderName: string;
  senderEmail: string;
}): string {
  const safeSubject = escapeClientEmailHtml(params.subject.trim() || '(বিষয় লেখা হয়নি)');
  const safeSender = escapeClientEmailHtml(
    `${params.senderName.trim() || 'BexoBD Support'} <${params.senderEmail.trim() || 'support@bexobd.online'}>`
  );
  const normalized = String(params.body || '').replace(/\r\n/g, '\n').trim();
  const bodyHtml = normalized
    ? normalized
        .split(/\n{2,}/)
        .map((para) => {
          const escaped = escapeClientEmailHtml(para.trim());
          const withLinks = escaped.replace(
            /(https?:\/\/[^\s<>"'()]+)/gi,
            (url) =>
              `<a href="${url}" target="_blank" rel="noopener noreferrer" style="color:#0B4EA2;font-weight:600;text-decoration:underline;">${url}</a>`
          );
          return `<p style="margin:0 0 16px;font-size:15px;line-height:1.75;color:#1e293b;">${withLinks.replace(/\n/g, '<br />')}</p>`;
        })
        .join('\n')
    : '<p style="margin:0 0 16px;font-size:15px;line-height:1.75;color:#94a3b8;">ইমেইলের মূল বার্তা এখানে প্রদর্শিত হবে...</p>';

  return `<!DOCTYPE html>
<html lang="bn">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
</head>
<body style="margin:0;padding:0;background-color:#f8fafc;font-family:'Segoe UI','Noto Sans Bengali',Arial,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f8fafc;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background-color:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 6px 24px rgba(15,23,42,0.05);">
          <tr>
            <td style="background-color:#ffffff;padding:26px 28px 20px;text-align:center;border-bottom:1px solid #e2e8f0;">
              <div style="font-family:'Arial Black',Arial,sans-serif;font-size:36px;font-weight:900;font-style:italic;letter-spacing:-1.2px;line-height:1.05;margin:0;">
                <span style="color:#E5232D;">Bexo</span><span style="color:#0B4EA2;">Bd</span>
              </div>
              <table role="presentation" align="center" cellspacing="0" cellpadding="0" style="margin:10px auto 0;">
                <tr>
                  <td style="vertical-align:middle;padding-right:8px;">
                    <div style="width:18px;height:3px;background-color:#E5232D;border-radius:2px;"></div>
                  </td>
                  <td style="vertical-align:middle;font-size:10px;font-weight:800;letter-spacing:1.3px;color:#123F80;text-transform:uppercase;white-space:nowrap;">
                    DROPSHIPPING &amp; RESELLING PLATFORM
                  </td>
                  <td style="vertical-align:middle;padding-left:8px;">
                    <div style="width:18px;height:3px;background-color:#0B4EA2;border-radius:2px;"></div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="background-color:#ffffff;padding:24px 28px 6px;">
              <h1 style="margin:0;font-size:19px;line-height:1.4;font-weight:700;color:#0f172a;">
                ${safeSubject}
              </h1>
            </td>
          </tr>
          <tr>
            <td style="background-color:#ffffff;padding:14px 28px 24px;">
              ${bodyHtml}
            </td>
          </tr>
          <tr>
            <td style="background-color:#f8fafc;border-top:1px solid #e2e8f0;padding:16px 28px;text-align:center;">
              <p style="margin:0 0 6px;font-size:12px;font-weight:700;color:#334155;">
                BexoBD Dropshipping &amp; Reselling Platform
              </p>
              <p style="margin:0 0 6px;font-size:11px;color:#64748b;">
                ওয়েবসাইট: <a href="https://www.bexobd.online" style="color:#0B4EA2;text-decoration:none;font-weight:600;">www.bexobd.online</a>
              </p>
              <p style="margin:0;font-size:11px;color:#94a3b8;">
                Sent via ${safeSender}
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

async function getAdminAuthToken(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  if (!token) {
    throw new Error('অ্যাডমিন সেশন পাওয়া যায়নি। অনুগ্রহ করে পুনরায় লগইন করুন।');
  }
  return token;
}

export async function fetchEmailServerStatus(): Promise<EmailServerStatus> {
  const token = await getAdminAuthToken();
  const res = await fetch('/api/admin/email/status', {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await res.json();
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || 'ইমেইল সার্ভার স্ট্যাটাস লোড করতে সমস্যা হয়েছে।');
  }
  return {
    configured: Boolean(data.configured),
    provider: data.provider || 'none',
    source: data.source || 'none',
    hasResend: Boolean(data.hasResend),
    hasSmtp: Boolean(data.hasSmtp),
    envDefaultFrom: String(data.envDefaultFrom || 'BexoBD Support <support@bexobd.online>'),
    smtpUser: data.smtpUser || null,
  };
}

export async function fetchAdminEmailPreview(payload: {
  subject: string;
  body: string;
  senderName: string;
  senderEmail: string;
}): Promise<{ html: string; fromFormatted: string; subject: string }> {
  const token = await getAdminAuthToken();
  const res = await fetch('/api/admin/email/preview', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || 'প্রিভিউ লোড করতে ব্যর্থ হয়েছে।');
  }
  return {
    html: data.html,
    fromFormatted: data.fromFormatted,
    subject: data.subject,
  };
}

export async function sendAdminCustomEmail(payload: {
  recipientEmail: string;
  recipientName?: string;
  recipientUserId?: string;
  senderName: string;
  senderEmail: string;
  replyTo?: string;
  useEnvFromRelay?: boolean;
  subject: string;
  body: string;
  templateId?: string;
  templateName: string;
}): Promise<{
  success: boolean;
  provider?: string;
  messageId?: string | null;
  from?: string;
  error?: string;
  record?: SentEmailRecord;
}> {
  const token = await getAdminAuthToken();
  const res = await fetch('/api/admin/email/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  const rawText = await res.text();
  if (!rawText || rawText.trim().startsWith('<')) {
    return {
      success: false,
      error: `সার্ভার থেকে অপ্রত্যাশিত রেসপন্স (HTTP ${res.status})`,
    };
  }

  const parsed = JSON.parse(rawText);
  if (!res.ok || !parsed?.success) {
    return {
      success: false,
      error: parsed?.error || `ইমেইল পাঠাতে ব্যর্থ (HTTP ${res.status})`,
      record: parsed?.record,
    };
  }

  return parsed;
}

function isBexoDomainAddress(email: string): boolean {
  const clean = email.trim().toLowerCase();
  return clean.endsWith('@bexobd.online') || clean.endsWith('.bexobd.online');
}

function isNoReplyAddress(email: string): boolean {
  const clean = email.trim().toLowerCase();
  return (
    clean === 'noreply@bexobd.online' ||
    clean === 'no-reply@bexobd.online' ||
    ((clean.startsWith('noreply@') || clean.startsWith('no-reply@')) && isBexoDomainAddress(clean))
  );
}

export async function fetchSenderProfiles(): Promise<EmailSenderProfile[]> {
  try {
    const { data, error } = await supabase
      .from('video_settings')
      .select('premium_group_url')
      .eq('id', ADMIN_EMAIL_SENDERS_KEY)
      .maybeSingle();

    if (error || !data?.premium_group_url) {
      return DEFAULT_SENDER_PROFILES;
    }

    const parsed = JSON.parse(data.premium_group_url);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return DEFAULT_SENDER_PROFILES;
    }

    const valid = parsed.filter(
      (p): p is EmailSenderProfile =>
        Boolean(p && typeof p.id === 'string' && typeof p.email === 'string' && typeof p.displayName === 'string')
    );
    const withoutNoReply = valid.filter(
      (p) => p.id !== 'builtin_noreply' && !isNoReplyAddress(p.email)
    );
    const cleaned: EmailSenderProfile[] =
      withoutNoReply.length > 0 ? withoutNoReply : DEFAULT_SENDER_PROFILES;

    const hasDefault = cleaned.some((p) => p.isDefault);
    let needsPersist = withoutNoReply.length !== valid.length;

    const normalized = cleaned.map((p, idx) => {
      const cleanEmail = p.email.trim();
      const lowerEmail = cleanEmail.toLowerCase();
      const isOwnDomain = isBexoDomainAddress(cleanEmail);
      const nextUseRelay = isOwnDomain ? false : Boolean(p.useEnvFromRelay);

      const rawReplyTo = String(p.replyTo || '').trim();
      const nextReplyTo =
        !rawReplyTo ||
        isNoReplyAddress(rawReplyTo) ||
        rawReplyTo.toLowerCase() === lowerEmail
          ? ''
          : rawReplyTo;

      const isSupportDefault =
        !hasDefault &&
        (lowerEmail === 'support@bexobd.online' ||
          (!cleaned.some((item) => item.email.trim().toLowerCase() === 'support@bexobd.online') && idx === 0));

      if (
        Boolean(p.useEnvFromRelay) !== nextUseRelay ||
        (p.replyTo || '') !== nextReplyTo ||
        isSupportDefault
      ) {
        needsPersist = true;
      }

      return {
        ...p,
        email: cleanEmail,
        replyTo: nextReplyTo || undefined,
        useEnvFromRelay: nextUseRelay,
        isBuiltIn: false,
        ...(isSupportDefault ? { isDefault: true } : {}),
      };
    });

    if (needsPersist) {
      void saveSenderProfiles(normalized).catch(() => {});
    }

    return normalized;
  } catch {
    return DEFAULT_SENDER_PROFILES;
  }
}

export async function saveSenderProfiles(profiles: EmailSenderProfile[]): Promise<void> {
  const { error } = await supabase.from('video_settings').upsert({
    id: ADMIN_EMAIL_SENDERS_KEY,
    youtube_url: '',
    premium_group_url: JSON.stringify(profiles),
    premium_price: 0,
    updated_at: new Date().toISOString(),
  });
  if (error) {
    throw new Error(error.message || 'প্রেরক ইমেইল তালিকা সংরক্ষণ করতে ব্যর্থ হয়েছে।');
  }
}

export async function fetchEmailTemplates(): Promise<EmailTemplate[]> {
  try {
    const { data, error } = await supabase
      .from('video_settings')
      .select('premium_group_url')
      .eq('id', ADMIN_EMAIL_TEMPLATES_KEY)
      .maybeSingle();

    if (error || !data?.premium_group_url) {
      return BUILT_IN_EMAIL_TEMPLATES;
    }

    const parsed = JSON.parse(data.premium_group_url);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return BUILT_IN_EMAIL_TEMPLATES;
    }

    const valid = parsed.filter(
      (t): t is EmailTemplate =>
        Boolean(t && typeof t.id === 'string' && typeof t.name === 'string' && typeof t.subject === 'string' && typeof t.body === 'string')
    );
    if (valid.length === 0) return BUILT_IN_EMAIL_TEMPLATES;
    const existingIds = new Set(valid.map((t) => t.id));
    const missingBuiltIns = BUILT_IN_EMAIL_TEMPLATES.filter((b) => !existingIds.has(b.id));
    return missingBuiltIns.length > 0 ? [...valid, ...missingBuiltIns] : valid;
  } catch {
    return BUILT_IN_EMAIL_TEMPLATES;
  }
}

export async function saveEmailTemplates(templates: EmailTemplate[]): Promise<void> {
  const { error } = await supabase.from('video_settings').upsert({
    id: ADMIN_EMAIL_TEMPLATES_KEY,
    youtube_url: '',
    premium_group_url: JSON.stringify(templates),
    premium_price: 0,
    updated_at: new Date().toISOString(),
  });
  if (error) {
    throw new Error(error.message || 'টেমপ্লেট সংরক্ষণ করতে ব্যর্থ হয়েছে।');
  }
}

function mapEmailHistoryRow(row: Record<string, any>): SentEmailRecord {
  return {
    id: String(row.id || ''),
    recipientUserId: row.recipient_user_id ? String(row.recipient_user_id) : undefined,
    recipientName: String(row.recipient_name || row.recipient_email || ''),
    recipientEmail: String(row.recipient_email || ''),
    senderName: String(row.sender_name || ''),
    senderEmail: String(row.sender_email || ''),
    replyTo: row.reply_to ? String(row.reply_to) : undefined,
    templateId: row.template_id ? String(row.template_id) : undefined,
    templateName: row.template_name ? String(row.template_name) : undefined,
    subject: String(row.subject || ''),
    body: String(row.body || ''),
    status: row.status === 'failed' ? 'failed' : 'sent',
    provider: row.provider ? (row.provider as SentEmailRecord['provider']) : undefined,
    messageId: row.message_id ? String(row.message_id) : undefined,
    errorMessage: row.error_message ? String(row.error_message) : undefined,
    sentBy: String(row.sent_by || 'admin'),
    sentAt: String(row.sent_at || row.created_at || new Date().toISOString()),
  };
}

export async function fetchSentEmailsHistory(): Promise<SentEmailRecord[]> {
  try {
    const { data, error } = await supabase
      .from('admin_email_history')
      .select(
        'id, recipient_user_id, recipient_name, recipient_email, sender_name, sender_email, reply_to, template_id, template_name, subject, body, status, provider, message_id, error_message, sent_by, sent_at, created_at'
      )
      .order('sent_at', { ascending: false })
      .limit(200);

    if (error || !Array.isArray(data)) return [];
    return data
      .map((row) => mapEmailHistoryRow(row as Record<string, any>))
      .filter((item) => Boolean(item.id && item.recipientEmail));
  } catch {
    return [];
  }
}

export async function clearSentEmailRecord(id: string): Promise<SentEmailRecord[]> {
  const { error } = await supabase.from('admin_email_history').delete().eq('id', id);
  if (error) {
    throw new Error(error.message || 'ইমেইল রেকর্ড মুছতে সমস্যা হয়েছে।');
  }
  return fetchSentEmailsHistory();
}
