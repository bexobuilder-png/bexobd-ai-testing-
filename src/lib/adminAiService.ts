import { supabase } from './supabase';

export interface AdminAiSettings {
  provider: 'gemini';
  model: string;
  systemInstructions: string;
  enabled: boolean;
  credentialConfigured: boolean;
}

export interface AdminAiModel {
  id: string;
  displayName: string;
  inputTokenLimit?: number;
  outputTokenLimit?: number;
}

export interface AdminAiProviderStatus {
  connected: boolean;
  quotaStatus: 'available' | 'limited' | 'unknown';
  quotaMessage: string;
  retryAfterSeconds?: number;
}

export interface AdminAiTurn {
  role: 'user' | 'assistant';
  content: string;
}

async function adminAiRequest<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Please sign in again.');

  const response = await fetch(`/api/admin/ai${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...init.headers,
    },
    cache: 'no-store',
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.success) {
    throw new Error(payload?.error || 'AI request failed.');
  }
  return payload as T;
}

export async function getAdminAiSettings(): Promise<AdminAiSettings> {
  const result = await adminAiRequest<{ success: true; settings: AdminAiSettings }>('/settings');
  return result.settings;
}

export async function saveAdminAiSettings(
  settings: Omit<AdminAiSettings, 'credentialConfigured'> & { apiKey?: string },
): Promise<AdminAiSettings> {
  const result = await adminAiRequest<{ success: true; settings: AdminAiSettings }>(
    '/settings',
    { method: 'PUT', body: JSON.stringify(settings) },
  );
  return result.settings;
}

export async function testAdminAiProvider(
  provider: 'gemini',
  apiKey: string,
): Promise<{ models: AdminAiModel[]; status: AdminAiProviderStatus }> {
  const result = await adminAiRequest<{
    success: true;
    models: AdminAiModel[];
    status: AdminAiProviderStatus;
  }>('/settings/test', {
    method: 'POST',
    body: JSON.stringify({ provider, apiKey }),
  });
  return { models: result.models, status: result.status };
}

export async function getAdminAiModels(): Promise<{
  models: AdminAiModel[];
  status: AdminAiProviderStatus;
}> {
  const result = await adminAiRequest<{
    success: true;
    models: AdminAiModel[];
    status: AdminAiProviderStatus;
  }>('/settings/models');
  return { models: result.models, status: result.status };
}

export async function sendAdminAiMessage(
  messages: AdminAiTurn[],
  currentPath: string,
): Promise<string> {
  const result = await adminAiRequest<{ success: true; answer: string }>('/chat', {
    method: 'POST',
    body: JSON.stringify({ messages, currentPath }),
  });
  return result.answer;
}
