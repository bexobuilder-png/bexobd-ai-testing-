import { supabase } from './supabase';

export interface BexoApiKey {
  id: string;
  store_name: string;
  store_url: string;
  key_prefix: string;
  is_active: boolean;
  allowed_origins: string[];
  rate_limit_per_min: number;
  requests_count: number;
  last_used_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface ApiKeysResult {
  keys: BexoApiKey[];
  requiresMigration: boolean;
  warning?: string;
  error?: string;
}

/**
 * Retrieve authorization headers with the current admin session JWT
 */
export async function getAdminHeaders(overrideToken?: string): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json'
  };

  if (overrideToken) {
    headers['Authorization'] = `Bearer ${overrideToken.trim()}`;
    return headers;
  }

  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (session?.access_token) {
      headers['Authorization'] = `Bearer ${session.access_token}`;
    }
  } catch (err) {
    console.warn('Session check note in getAdminHeaders:', err);
  }

  return headers;
}

/**
 * Robust JSON fetch wrapper that completely prevents "Unexpected end of JSON input" errors.
 * Inspects response text, validates empty bodies, and detects HTML responses.
 */
async function safeFetchJson<T = any>(
  url: string,
  options: RequestInit = {}
): Promise<{ ok: boolean; status: number; data: T | null; error?: string }> {
  try {
    const res = await fetch(url, options);
    const rawText = await res.text();

    // Check for empty body
    if (!rawText || !rawText.trim()) {
      return {
        ok: res.ok,
        status: res.status,
        data: null,
        error: res.ok ? undefined : `সার্ভার থেকে কোনো রেসপন্স বডি পাওয়া যায়নি (HTTP ${res.status} ${res.statusText || ''})`
      };
    }

    // Check if response is HTML (e.g. proxy error, Vite SPA fallback, or 404/500 HTML error page)
    if (rawText.trim().startsWith('<')) {
      return {
        ok: false,
        status: res.status,
        data: null,
        error: `সার্ভার JSON এর পরিবর্তে HTML পেজ রিটার্ন করেছে (HTTP ${res.status})। নিশ্চিত করুন ব্যাকএন্ড API সার্ভার সক্রিয় রয়েছে।`
      };
    }

    try {
      const parsedData = JSON.parse(rawText) as T;
      return {
        ok: res.ok,
        status: res.status,
        data: parsedData,
        error: res.ok ? undefined : ((parsedData as any)?.error || `সার্ভার ত্রুটি (HTTP ${res.status})`)
      };
    } catch (parseErr: any) {
      return {
        ok: false,
        status: res.status,
        data: null,
        error: `ইনভ্যালিড JSON রেসপন্স (HTTP ${res.status}): ${parseErr.message}`
      };
    }
  } catch (netErr: any) {
    return {
      ok: false,
      status: 0,
      data: null,
      error: netErr.message || 'API সার্ভারের সাথে নেটওয়ার্ক সংযোগ স্থাপন করা যায়নি।'
    };
  }
}

/**
 * Fetch all registered API keys from authoritative database (Admin Only)
 */
export async function getApiKeys(overrideToken?: string): Promise<ApiKeysResult> {
  const headers = await getAdminHeaders(overrideToken);
  const result = await safeFetchJson<{
    success: boolean;
    requiresMigration?: boolean;
    keys?: BexoApiKey[];
    warning?: string;
    error?: string;
  }>('/api/admin/api-keys', { headers });

  if (result.data?.requiresMigration) {
    return {
      keys: [],
      requiresMigration: true,
      warning: result.data.warning || 'Supabase ডাটাবেস মাইগ্রেশন সম্পন্ন করা প্রয়োজন।',
      error: result.data.error
    };
  }

  if (!result.ok || !result.data?.success) {
    return {
      keys: [],
      requiresMigration: false,
      error: result.data?.error || result.error || 'API কী তালিকা লোড করতে ব্যর্থ হয়েছে।'
    };
  }

  return {
    keys: Array.isArray(result.data.keys) ? result.data.keys : [],
    requiresMigration: false,
    warning: result.data.warning
  };
}

/**
 * Create a new API key for an authorized external store (Admin Only)
 */
export async function createApiKey(params: {
  store_name: string;
  store_url: string;
  allowed_origins?: string[];
  rate_limit_per_min?: number;
}, overrideToken?: string): Promise<{ apiKey: BexoApiKey; rawKey: string }> {
  const headers = await getAdminHeaders(overrideToken);
  const result = await safeFetchJson<{
    success: boolean;
    requiresMigration?: boolean;
    apiKey: BexoApiKey;
    rawKey: string;
    error?: string;
  }>('/api/admin/api-keys', {
    method: 'POST',
    headers,
    body: JSON.stringify(params)
  });

  if (result.data?.requiresMigration) {
    throw new Error(
      result.data.error ||
      'Supabase ডাটাবেস টেবিল public.bexo_api_keys এখনও বিদ্যমান নেই। অনুগ্রহ করে Supabase Dashboard-এ supabase/api-integration-setup.sql মাইগ্রেশন রান করুন।'
    );
  }

  if (!result.ok || !result.data?.success || !result.data.apiKey || !result.data.rawKey) {
    throw new Error(result.data?.error || result.error || 'API কী তৈরি করতে ব্যর্থ হয়েছে।');
  }

  return {
    apiKey: result.data.apiKey,
    rawKey: result.data.rawKey
  };
}

/**
 * Toggle active status of an API key (Admin Only)
 */
export async function toggleApiKeyStatus(
  id: string,
  is_active: boolean,
  overrideToken?: string
): Promise<BexoApiKey | null> {
  const headers = await getAdminHeaders(overrideToken);
  const result = await safeFetchJson<{
    success: boolean;
    requiresMigration?: boolean;
    apiKey: BexoApiKey;
    error?: string;
  }>(`/api/admin/api-keys/${encodeURIComponent(id)}/toggle`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ is_active })
  });

  if (!result.ok || !result.data?.success || !result.data.apiKey) {
    throw new Error(result.data?.error || result.error || 'কী স্ট্যাটাস পরিবর্তন করতে ব্যর্থ হয়েছে।');
  }

  return result.data.apiKey;
}

/**
 * Rotate an existing API key (Admin Only)
 */
export async function rotateApiKey(
  id: string,
  overrideToken?: string
): Promise<{ apiKey: BexoApiKey; rawKey: string } | null> {
  const headers = await getAdminHeaders(overrideToken);
  const result = await safeFetchJson<{
    success: boolean;
    requiresMigration?: boolean;
    apiKey: BexoApiKey;
    rawKey: string;
    error?: string;
  }>(`/api/admin/api-keys/${encodeURIComponent(id)}/rotate`, {
    method: 'POST',
    headers
  });

  if (!result.ok || !result.data?.success || !result.data.apiKey || !result.data.rawKey) {
    throw new Error(result.data?.error || result.error || 'কী রোটেট করতে ব্যর্থ হয়েছে।');
  }

  return {
    apiKey: result.data.apiKey,
    rawKey: result.data.rawKey
  };
}

/**
 * Revoke and delete an API key (Admin Only)
 */
export async function revokeApiKey(id: string, overrideToken?: string): Promise<boolean> {
  const headers = await getAdminHeaders(overrideToken);
  const result = await safeFetchJson<{
    success: boolean;
    requiresMigration?: boolean;
    message?: string;
    error?: string;
  }>(`/api/admin/api-keys/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers
  });

  if (!result.ok || !result.data?.success) {
    throw new Error(result.data?.error || result.error || 'কী বাতিল ও ডিলিট করতে ব্যর্থ হয়েছে।');
  }

  return true;
}
