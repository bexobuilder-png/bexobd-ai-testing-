import { supabase } from './supabase';
import type {
  AiSupportAudienceCounts,
  AiSupportMessage,
  AiSupportSessionDetail,
  AiSupportSessionSummary,
  AiSupportStatus,
  CustomerAiSessionBootstrap,
  StoredCustomerAiSessionRef,
} from '../types/aiSupport';

const ACTIVE_SESSION_STORAGE_KEY = 'bexo_ai_support_active_session_v2';
const GUEST_SESSION_STORAGE_KEY = 'bexo_ai_support_guest_session_v1';
const LEGACY_SESSION_STORAGE_KEY = 'bexo_ai_support_active_session_v1';
const LEGACY_CLIENT_KEY_STORAGE_KEY = 'bexo_ai_support_client_key_v1';

export function getStoredCustomerSession(isAuthenticated: boolean): StoredCustomerAiSessionRef | null {
  if (typeof window === 'undefined') return null;
  try {
    localStorage.removeItem(LEGACY_SESSION_STORAGE_KEY);
    sessionStorage.removeItem(LEGACY_SESSION_STORAGE_KEY);
    localStorage.removeItem(LEGACY_CLIENT_KEY_STORAGE_KEY);

    const raw = isAuthenticated
      ? localStorage.getItem(ACTIVE_SESSION_STORAGE_KEY)
      : sessionStorage.getItem(GUEST_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredCustomerAiSessionRef>;
    if (
      typeof parsed?.sessionId === 'string' &&
      parsed.sessionId.trim() &&
      typeof parsed?.serialNumber === 'string'
    ) {
      return {
        sessionId: parsed.sessionId.trim(),
        serialNumber: parsed.serialNumber.trim(),
        ...(typeof parsed.visitorToken === 'string' && parsed.visitorToken.trim()
          ? { visitorToken: parsed.visitorToken.trim() }
          : {}),
        ...(typeof parsed.userId === 'string' && parsed.userId.trim()
          ? { userId: parsed.userId.trim() }
          : {}),
      };
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
}

export function setStoredCustomerSession(ref: StoredCustomerAiSessionRef | null, isAuthenticated: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (isAuthenticated) {
      if (!ref) {
        localStorage.removeItem(ACTIVE_SESSION_STORAGE_KEY);
      } else {
        localStorage.setItem(ACTIVE_SESSION_STORAGE_KEY, JSON.stringify(ref));
      }
    } else {
      if (!ref) {
        sessionStorage.removeItem(GUEST_SESSION_STORAGE_KEY);
      } else {
        sessionStorage.setItem(GUEST_SESSION_STORAGE_KEY, JSON.stringify(ref));
      }
    }
  } catch {
    // Ignore storage write errors
  }
}

export async function createCustomerAiSession(params?: {
  visitorName?: string;
  visitorPhone?: string;
}): Promise<CustomerAiSessionBootstrap> {
  const { data: authData } = await supabase.auth.getSession();
  const token = authData?.session?.access_token;
  const userId = authData?.session?.user?.id;
  const isAuthenticated = Boolean(token && userId);

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (isAuthenticated && token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch('/api/ai-support/sessions', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      visitorName: params?.visitorName?.trim() || '',
      visitorPhone: params?.visitorPhone?.trim() || '',
    }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success || !data?.session) {
    throw new Error(data?.error || 'চ্যাট সেশন চালু করতে সমস্যা হয়েছে।');
  }

  const visitorToken = typeof data.visitorToken === 'string' ? data.visitorToken : undefined;

  const ref: StoredCustomerAiSessionRef = {
    sessionId: data.session.id,
    serialNumber: data.session.serialNumber,
    ...(visitorToken ? { visitorToken } : {}),
    ...(userId ? { userId } : {}),
  };
  setStoredCustomerSession(ref, isAuthenticated);

  return {
    session: data.session as AiSupportSessionDetail,
    ...(visitorToken ? { visitorToken } : {}),
    reused: Boolean(data.reused),
  };
}

export async function fetchCustomerAiSession(
  sessionId: string
): Promise<AiSupportSessionDetail | null> {
  const { data: authData } = await supabase.auth.getSession();
  const token = authData?.session?.access_token;
  const isAuthenticated = Boolean(token && authData?.session?.user?.id);

  const headers: Record<string, string> = {};
  if (isAuthenticated && token) {
    headers['Authorization'] = `Bearer ${token}`;
  } else {
    const guestStored = getStoredCustomerSession(false);
    if (guestStored?.visitorToken && guestStored.sessionId === sessionId) {
      headers['X-Guest-Token'] = guestStored.visitorToken;
    }
  }

  const res = await fetch(`/api/ai-support/sessions/${encodeURIComponent(sessionId)}`, {
    headers,
    cache: 'no-store',
  });
  if (res.status === 404 || res.status === 403 || res.status === 401) {
    return null;
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success || !data?.session) {
    throw new Error(data?.error || 'চ্যাট লোড করতে সমস্যা হয়েছে।');
  }
  return data.session as AiSupportSessionDetail;
}

export async function sendCustomerAiMessage(
  sessionId: string,
  text: string
): Promise<{
  session: AiSupportSessionSummary;
  message: AiSupportMessage;
  aiMessage?: AiSupportMessage | null;
}> {
  const { data: authData } = await supabase.auth.getSession();
  const token = authData?.session?.access_token;
  const isAuthenticated = Boolean(token && authData?.session?.user?.id);

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (isAuthenticated && token) {
    headers['Authorization'] = `Bearer ${token}`;
  } else {
    const guestStored = getStoredCustomerSession(false);
    if (guestStored?.visitorToken && guestStored.sessionId === sessionId) {
      headers['X-Guest-Token'] = guestStored.visitorToken;
    }
  }

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 30_000);
  let res: Response;
  try {
    res = await fetch(`/api/ai-support/sessions/${encodeURIComponent(sessionId)}/messages`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ text }),
      signal: controller.signal,
    });
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new Error('উত্তর আসতে দেরি হচ্ছে। অনুগ্রহ করে আবার চেষ্টা করুন।');
    }
    throw err;
  } finally {
    window.clearTimeout(timeoutId);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success || !data?.message) {
    throw new Error(data?.error || 'মেসেজ পাঠাতে সমস্যা হয়েছে।');
  }
  return {
    session: data.session as AiSupportSessionSummary,
    message: data.message as AiSupportMessage,
    aiMessage: (data.aiMessage || null) as AiSupportMessage | null,
  };
}

async function getStaffAccessToken(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  if (!token) {
    throw new Error('অ্যাডমিন বা সাব অ্যাডমিন সেশন পাওয়া যায়নি। পুনরায় লগইন করুন।');
  }
  return token;
}

export async function fetchAgentAiSessionsWithCounts(filter?: {
  status?: AiSupportStatus | 'all';
  audience?: 'guest' | 'registered' | 'all';
  search?: string;
}): Promise<{
  sessions: AiSupportSessionSummary[];
  total: number;
  counts?: AiSupportAudienceCounts;
}> {
  const token = await getStaffAccessToken();
  const params = new URLSearchParams();
  if (filter?.status && filter.status !== 'all') params.set('status', filter.status);
  if (filter?.audience && filter.audience !== 'all') params.set('audience', filter.audience);
  if (filter?.search?.trim()) params.set('q', filter.search.trim());
  const qs = params.toString();

  const res = await fetch(`/api/sub-admin/ai-support/sessions${qs ? `?${qs}` : ''}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || 'AI সাপোর্ট তালিকা লোড করতে সমস্যা হয়েছে।');
  }
  const sessions = (data.sessions || []) as AiSupportSessionSummary[];
  const counts = data.counts && typeof data.counts === 'object'
    ? (data.counts as AiSupportAudienceCounts)
    : undefined;
  return {
    sessions,
    total: typeof data.total === 'number' ? data.total : sessions.length,
    ...(counts ? { counts } : {}),
  };
}

export async function fetchAgentAiSessions(filter?: {
  status?: AiSupportStatus | 'all';
  audience?: 'guest' | 'registered' | 'all';
  search?: string;
}): Promise<AiSupportSessionSummary[]> {
  const result = await fetchAgentAiSessionsWithCounts(filter);
  return result.sessions;
}

export async function fetchAgentAiSessionDetail(sessionId: string): Promise<AiSupportSessionDetail> {
  const token = await getStaffAccessToken();
  const res = await fetch(`/api/sub-admin/ai-support/sessions/${encodeURIComponent(sessionId)}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success || !data?.session) {
    throw new Error(data?.error || 'চ্যাট বিস্তারিত লোড করতে সমস্যা হয়েছে।');
  }
  return data.session as AiSupportSessionDetail;
}

export async function sendAgentAiReply(
  sessionId: string,
  text: string
): Promise<{ session: AiSupportSessionSummary; message: AiSupportMessage }> {
  const token = await getStaffAccessToken();
  const res = await fetch(`/api/sub-admin/ai-support/sessions/${encodeURIComponent(sessionId)}/reply`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ text }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success || !data?.message) {
    throw new Error(data?.error || 'উত্তর পাঠাতে সমস্যা হয়েছে।');
  }
  return {
    session: data.session as AiSupportSessionSummary,
    message: data.message as AiSupportMessage,
  };
}

export async function sendAgentTypingState(sessionId: string, isTyping: boolean): Promise<void> {
  try {
    const token = await getStaffAccessToken();
    await fetch(`/api/sub-admin/ai-support/sessions/${encodeURIComponent(sessionId)}/typing`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ isTyping }),
    });
  } catch {
    // Non-blocking
  }
}

export async function updateAgentAiSessionStatus(
  sessionId: string,
  status: AiSupportStatus
): Promise<AiSupportSessionSummary> {
  const token = await getStaffAccessToken();
  const res = await fetch(`/api/sub-admin/ai-support/sessions/${encodeURIComponent(sessionId)}/status`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ status }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success || !data?.session) {
    throw new Error(data?.error || 'স্ট্যাটাস আপডেট করতে সমস্যা হয়েছে।');
  }
  return data.session as AiSupportSessionSummary;
}

export async function deleteAgentAiSession(sessionId: string): Promise<void> {
  const token = await getStaffAccessToken();
  const res = await fetch(`/api/sub-admin/ai-support/sessions/${encodeURIComponent(sessionId)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || 'চ্যাট সেশন মুছে ফেলতে সমস্যা হয়েছে।');
  }
}

export function formatChatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString('bn-BD', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function formatChatDateTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString('bn-BD', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}
