import type { Express, Request, Response, NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import type { SupabaseClient } from '@supabase/supabase-js';

const RUNTIME_DIR = path.resolve(process.cwd(), '.bexo_runtime');
const SETTINGS_FILE = path.join(RUNTIME_DIR, 'admin-ai-settings.json');

const DEFAULT_MODELS = [
  { id: 'gemini-2.5-flash', displayName: 'Gemini 2.5 Flash', inputTokenLimit: 1048576, outputTokenLimit: 8192 },
  { id: 'gemini-2.5-pro', displayName: 'Gemini 2.5 Pro', inputTokenLimit: 2097152, outputTokenLimit: 8192 },
];

interface StoredAiSettings {
  provider: 'gemini';
  model: string;
  system_instructions: string;
  provider_key_ciphertext?: string;
  provider_key_iv?: string;
  enabled: boolean;
}

let cachedSettings: StoredAiSettings = {
  provider: 'gemini',
  model: 'gemini-2.5-flash',
  system_instructions:
    'You are the read-only BexoBD admin assistant. Use only data returned by approved tools. Do not invent account or business data.',
  enabled: false,
};

function loadStoredSettings() {
  try {
    if (fs.existsSync(SETTINGS_FILE)) {
      const data = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf-8'));
      if (data && typeof data === 'object') {
        cachedSettings = { ...cachedSettings, ...data };
      }
    }
  } catch {}
}

function persistStoredSettings() {
  try {
    if (!fs.existsSync(RUNTIME_DIR)) {
      fs.mkdirSync(RUNTIME_DIR, { recursive: true });
    }
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(cachedSettings, null, 2), 'utf-8');
  } catch {}
}

loadStoredSettings();

function decodeBase64(base64: string): Uint8Array {
  const binString = Buffer.from(base64, 'base64').toString('binary');
  const bytes = new Uint8Array(binString.length);
  for (let i = 0; i < binString.length; i++) {
    bytes[i] = binString.charCodeAt(i);
  }
  return bytes;
}

function encodeBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64');
}

async function getEncryptionCryptoKey(): Promise<CryptoKey> {
  const secret = process.env.ADMIN_AI_ENCRYPTION_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY || 'bexobd-admin-ai-master-secret-key-2026';
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`admin-ai-seed:${secret}`));
  return crypto.subtle.importKey(
    'raw',
    new Uint8Array(hash),
    { name: 'AES-GCM' },
    false,
    ['encrypt', 'decrypt']
  );
}

async function encryptApiKey(apiKey: string): Promise<{ ciphertext: string; iv: string }> {
  const key = await getEncryptionCryptoKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(apiKey);
  const cipherBuffer = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
  return {
    ciphertext: encodeBase64(new Uint8Array(cipherBuffer)),
    iv: encodeBase64(iv),
  };
}

async function decryptApiKey(ciphertext: string, ivStr: string): Promise<string> {
  const key = await getEncryptionCryptoKey();
  const iv = decodeBase64(ivStr);
  const cipherBytes = decodeBase64(ciphertext);
  const plainBuffer = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, cipherBytes);
  return new TextDecoder().decode(plainBuffer);
}

async function fetchGeminiModels(apiKey: string) {
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`);
    if (!res.ok) {
      return { models: DEFAULT_MODELS, connected: false, quotaMessage: 'API key test failed or invalid key.' };
    }
    const data = (await res.json()) as any;
    const list = Array.isArray(data?.models) ? data.models : [];
    const filtered = list
      .filter((m: any) => m.name && Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
      .map((m: any) => {
        const id = m.name.replace(/^models\//, '');
        return {
          id,
          displayName: m.displayName || id,
          inputTokenLimit: typeof m.inputTokenLimit === 'number' ? m.inputTokenLimit : undefined,
          outputTokenLimit: typeof m.outputTokenLimit === 'number' ? m.outputTokenLimit : undefined,
        };
      });
    return {
      models: filtered.length > 0 ? filtered : DEFAULT_MODELS,
      connected: true,
      quotaMessage: 'Connected successfully (Available)',
    };
  } catch {
    return { models: DEFAULT_MODELS, connected: false, quotaMessage: 'Network error connecting to Gemini API.' };
  }
}

async function executeApprovedTool(toolName: string, args: Record<string, any>, supabaseClient: SupabaseClient) {
  if (toolName === 'get_dashboard_summary') {
    try {
      const [ordersRes, usersRes, productsRes] = await Promise.all([
        supabaseClient.from('orders').select('id,status,total_amount').limit(100),
        supabaseClient.from('users').select('id,role,status').limit(100),
        supabaseClient.from('products').select('id,status').limit(100),
      ]);
      const orders = ordersRes.data || [];
      const users = usersRes.data || [];
      const products = productsRes.data || [];
      return {
        totalOrders: orders.length,
        totalUsers: users.length,
        totalProducts: products.length,
        activeOrders: orders.filter((o: any) => o.status === 'pending' || o.status === 'processing').length,
      };
    } catch {
      return { error: 'Could not fetch summary.' };
    }
  }

  if (toolName === 'find_user') {
    const rawQuery = String(args.query || '').trim();
    if (!rawQuery) return { error: 'Query is required for user lookup.' };
    try {
      const { data } = await supabaseClient
        .from('users')
        .select('id,full_name,email,mobile,role,status,created_at')
        .or(`email.ilike.%${rawQuery}%,mobile.ilike.%${rawQuery}%,full_name.ilike.%${rawQuery}%`)
        .limit(5);
      return { users: data || [] };
    } catch {
      return { users: [] };
    }
  }

  return { error: 'Unknown tool' };
}

export function registerAdminAiRoutes({
  app,
  supabaseServer,
  requireAdminAuth,
}: {
  app: Express;
  supabaseServer: SupabaseClient;
  requireAdminAuth: (req: Request, res: Response, next: NextFunction) => void;
}) {
  // 1. GET /api/admin/ai/settings
  app.get('/api/admin/ai/settings', requireAdminAuth, async (_req: Request, res: Response) => {
    try {
      let row = cachedSettings;
      const { data } = await supabaseServer
        .from('admin_ai_settings')
        .select('*')
        .eq('singleton', true)
        .maybeSingle();

      if (data) {
        row = data as any;
        cachedSettings = {
          provider: 'gemini',
          model: row.model || 'gemini-2.5-flash',
          system_instructions: row.system_instructions || '',
          enabled: Boolean(row.enabled),
          provider_key_ciphertext: row.provider_key_ciphertext,
          provider_key_iv: row.provider_key_iv,
        };
      }

      res.json({
        success: true,
        settings: {
          provider: row.provider || 'gemini',
          model: row.model || 'gemini-2.5-flash',
          systemInstructions: row.system_instructions || '',
          enabled: Boolean(row.enabled),
          credentialConfigured: Boolean(row.provider_key_ciphertext),
        },
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Database error' });
    }
  });

  // 2. PUT /api/admin/ai/settings
  app.put('/api/admin/ai/settings', requireAdminAuth, async (req: Request, res: Response) => {
    try {
      const body = req.body || {};
      const provider = 'gemini';
      const model = String(body.model || 'gemini-2.5-flash').slice(0, 100);
      const systemInstructions = String(body.systemInstructions || '').slice(0, 12000);
      const enabled = Boolean(body.enabled);
      const rawApiKey = String(body.apiKey || '').trim();

      let cipherData: { ciphertext: string; iv: string } | null = null;
      if (rawApiKey) {
        cipherData = await encryptApiKey(rawApiKey);
      }

      const finalCiphertext = cipherData ? cipherData.ciphertext : cachedSettings.provider_key_ciphertext;
      const finalIv = cipherData ? cipherData.iv : cachedSettings.provider_key_iv;

      cachedSettings = {
        provider,
        model,
        system_instructions: systemInstructions,
        enabled,
        provider_key_ciphertext: finalCiphertext,
        provider_key_iv: finalIv,
      };
      persistStoredSettings();

      // Try saving to Supabase table as well
      try {
        await supabaseServer.from('admin_ai_settings').upsert({
          singleton: true,
          provider,
          model,
          system_instructions: systemInstructions,
          enabled,
          provider_key_ciphertext: finalCiphertext,
          provider_key_iv: finalIv,
          updated_at: new Date().toISOString(),
        });
      } catch {}

      res.json({
        success: true,
        settings: {
          provider,
          model,
          systemInstructions,
          enabled,
          credentialConfigured: Boolean(finalCiphertext),
        },
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Save error' });
    }
  });

  // 3. POST /api/admin/ai/settings/test
  app.post('/api/admin/ai/settings/test', requireAdminAuth, async (req: Request, res: Response) => {
    try {
      const apiKey = String(req.body?.apiKey || '').trim();
      if (!apiKey) {
        res.status(400).json({ success: false, error: 'API key is required for testing.' });
        return;
      }
      const testResult = await fetchGeminiModels(apiKey);
      res.json({
        success: true,
        models: testResult.models,
        status: {
          connected: testResult.connected,
          quotaStatus: testResult.connected ? 'available' : 'limited',
          quotaMessage: testResult.quotaMessage,
        },
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Test failed' });
    }
  });

  // 4. GET /api/admin/ai/settings/models
  app.get('/api/admin/ai/settings/models', requireAdminAuth, async (_req: Request, res: Response) => {
    try {
      const ciphertext = cachedSettings.provider_key_ciphertext;
      const ivStr = cachedSettings.provider_key_iv;

      if (!ciphertext || !ivStr) {
        res.json({
          success: true,
          models: DEFAULT_MODELS,
          status: { connected: false, quotaStatus: 'unknown', quotaMessage: 'No API key configured.' },
        });
        return;
      }

      const apiKey = await decryptApiKey(ciphertext, ivStr);
      const testResult = await fetchGeminiModels(apiKey);
      res.json({
        success: true,
        models: testResult.models,
        status: {
          connected: testResult.connected,
          quotaStatus: testResult.connected ? 'available' : 'limited',
          quotaMessage: testResult.quotaMessage,
        },
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Could not fetch models' });
    }
  });

  // 5. POST /api/admin/ai/chat
  app.post('/api/admin/ai/chat', requireAdminAuth, async (req: Request, res: Response) => {
    try {
      const rawMessages = Array.isArray(req.body?.messages) ? req.body.messages.slice(-20) : [];
      const currentPath = String(req.body?.currentPath || '/admin').slice(0, 100);

      const messages = rawMessages.map((m: any) => ({
        role: m.role === 'user' ? 'user' : 'assistant',
        content: String(m.content || '').slice(0, 2000),
      }));

      const enabled = cachedSettings.enabled;
      const ciphertext = cachedSettings.provider_key_ciphertext;
      const ivStr = cachedSettings.provider_key_iv;
      const model = cachedSettings.model || 'gemini-2.5-flash';
      const systemInstructions = cachedSettings.system_instructions || '';

      if (!enabled || !ciphertext || !ivStr) {
        res.status(400).json({
          success: false,
          error: 'Admin AI assistant is disabled or not configured with an API key.',
        });
        return;
      }

      const apiKey = await decryptApiKey(ciphertext, ivStr);

      const lastUserMsg = messages[messages.length - 1]?.content || '';
      let toolDataSummary = '';
      const lowerMsg = lastUserMsg.toLowerCase();
      if (lowerMsg.includes('user') || lowerMsg.includes('ইউজার') || lowerMsg.includes('খুঁজ') || lowerMsg.includes('find') || lowerMsg.includes('search')) {
        const parts = lastUserMsg.split(/[\s,]+/);
        const term = parts.find((p: string) => p.length > 2 && !['ইউজারকে', 'ইউজার', 'খুঁজে', 'দাও', 'করো', 'please', 'find', 'user'].includes(p.toLowerCase())) || lastUserMsg;
        const found = await executeApprovedTool('find_user', { query: term }, supabaseServer);
        toolDataSummary = `\n[Tool Data Result for User Search]: ${JSON.stringify(found)}`;
      } else {
        const summary = await executeApprovedTool('get_dashboard_summary', {}, supabaseServer);
        toolDataSummary = `\n[Tool Data Summary]: ${JSON.stringify(summary)}`;
      }

      const geminiContents = messages.map((m: any) => ({
        role: m.role === 'user' ? 'user' : 'model',
        parts: [{ text: m.content }],
      }));

      const fullSystemInstruction = `${systemInstructions}\nCurrent Admin Path: ${currentPath}.${toolDataSummary}`;

      const geminiRes = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: fullSystemInstruction }] },
            contents: geminiContents,
          }),
        },
      );

      if (!geminiRes.ok) {
        if (geminiRes.status === 429) {
          res.status(429).json({
            success: false,
            code: 'provider_limit',
            error: 'The selected model is temporarily rate-limited (429). Please try again later or switch model in AI settings.',
            retryAfterSeconds: 30,
          });
          return;
        }
        res.status(500).json({ success: false, error: 'Provider generation failed.' });
        return;
      }

      const geminiData = (await geminiRes.json()) as any;
      const answer = geminiData?.candidates?.[0]?.content?.parts?.[0]?.text || 'দুঃখিত, কোনো উত্তর পাওয়া যায়নি।';

      res.json({ success: true, answer });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Chat error' });
    }
  });
}
