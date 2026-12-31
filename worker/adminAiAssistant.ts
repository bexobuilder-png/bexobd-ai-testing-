import type { Env } from './index';

interface SupabaseWorkerConfig {
  url: string;
  anonKey: string;
  serviceRoleKey: string;
}

function getSupabaseConfig(env: Env): SupabaseWorkerConfig {
  const rawUrl = (env.SUPABASE_URL || env.VITE_SUPABASE_URL || '').trim();
  const rawAnon = (env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY || '').trim();
  const url = (rawUrl && !rawUrl.includes('placeholder') ? rawUrl : 'https://tblehqhuofxfaqxdfivh.supabase.co').replace(/\/+$/, '');
  const anonKey = rawAnon && rawAnon !== 'placeholder' ? rawAnon : 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InRibGVocWh1b2Z4ZmFxeGRmaXZoIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODY4MTI2MTMsImV4cCI6MjEwMjM4ODYxM30.NM-6-B4RP_WPzNQLBlrhB-uZfNXg2luL21bJ77BQqAc';
  const serviceRoleKey = (env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  return { url, anonKey, serviceRoleKey };
}

const ADMIN_EMAILS = ['bexobuilder@gmail.com', 'bexobd@gmail.com'];

// In-memory fallback in case admin_ai_settings table migration is pending in remote database
let memorySettingsFallback: {
  provider: 'gemini';
  model: string;
  system_instructions: string;
  provider_key_ciphertext?: string;
  provider_key_iv?: string;
  enabled: boolean;
} = {
  provider: 'gemini',
  model: 'gemini-2.5-flash',
  system_instructions:
    'You are the read-only BexoBD admin assistant. Use only data returned by approved tools. Do not invent account or business data.',
  enabled: false,
};

async function verifyAdminUser(request: Request, env: Env): Promise<{ userId: string; email: string } | null> {
  const authHeader = request.headers.get('Authorization') || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) return null;

  const cfg = getSupabaseConfig(env);
  try {
    const userRes = await fetch(`${cfg.url}/auth/v1/user`, {
      headers: {
        apikey: cfg.serviceRoleKey || cfg.anonKey,
        Authorization: `Bearer ${token}`,
      },
    });
    if (!userRes.ok) return null;
    const userData = (await userRes.json()) as any;
    const userId = String(userData?.id || '');
    const email = String(userData?.email || '').toLowerCase().trim();
    if (!userId) return null;

    if (ADMIN_EMAILS.includes(email)) {
      return { userId, email };
    }

    // Check database role
    const roleRes = await fetch(
      `${cfg.url}/rest/v1/users?select=role&id=eq.${userId}&limit=1`,
      {
        headers: {
          apikey: cfg.serviceRoleKey || cfg.anonKey,
          Authorization: `Bearer ${cfg.serviceRoleKey || cfg.anonKey}`,
        },
      },
    );
    if (roleRes.ok) {
      const rows = (await roleRes.json()) as any[];
      const role = String(rows?.[0]?.role || '').toLowerCase();
      if (role === 'admin' || role === 'sub_admin') {
        return { userId, email };
      }
    }
  } catch {}
  return null;
}

function decodeBase64(base64: string): Uint8Array {
  const binString = atob(base64);
  const bytes = new Uint8Array(binString.length);
  for (let i = 0; i < binString.length; i++) {
    bytes[i] = binString.charCodeAt(i);
  }
  return bytes;
}

function encodeBase64(bytes: Uint8Array): string {
  let binString = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binString += String.fromCharCode(bytes[i]);
  }
  return btoa(binString);
}

async function getEncryptionCryptoKey(env: Env, cfg: SupabaseWorkerConfig): Promise<CryptoKey> {
  let keyBytes: Uint8Array;
  const rawSecret = (env.ADMIN_AI_ENCRYPTION_KEY || '').trim();
  if (rawSecret) {
    try {
      const decoded = decodeBase64(rawSecret);
      if (decoded.length === 32) {
        keyBytes = decoded;
      } else {
        const hash = await crypto.subtle.digest('SHA-256', decoded);
        keyBytes = new Uint8Array(hash);
      }
    } catch {
      const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rawSecret));
      keyBytes = new Uint8Array(hash);
    }
  } else {
    const seed = cfg.serviceRoleKey || cfg.anonKey || 'bexobd-admin-ai-master-secret-key-2026';
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`admin-ai-seed:${seed}`));
    keyBytes = new Uint8Array(hash);
  }

  return crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'AES-GCM' },
    false,
    ['encrypt', 'decrypt']
  );
}

async function encryptApiKey(apiKey: string, env: Env, cfg: SupabaseWorkerConfig): Promise<{ ciphertext: string; iv: string }> {
  const key = await getEncryptionCryptoKey(env, cfg);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(apiKey);
  const cipherBuffer = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
  return {
    ciphertext: encodeBase64(new Uint8Array(cipherBuffer)),
    iv: encodeBase64(iv),
  };
}

async function decryptApiKey(ciphertext: string, ivStr: string, env: Env, cfg: SupabaseWorkerConfig): Promise<string> {
  const key = await getEncryptionCryptoKey(env, cfg);
  const iv = decodeBase64(ivStr);
  const cipherBytes = decodeBase64(ciphertext);
  const plainBuffer = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, cipherBytes);
  return new TextDecoder().decode(plainBuffer);
}

const DEFAULT_MODELS = [
  { id: 'gemini-2.5-flash', displayName: 'Gemini 2.5 Flash', inputTokenLimit: 1048576, outputTokenLimit: 8192 },
  { id: 'gemini-2.5-pro', displayName: 'Gemini 2.5 Pro', inputTokenLimit: 2097152, outputTokenLimit: 8192 },
];

async function fetchGeminiModels(apiKey: string): Promise<{
  models: Array<{ id: string; displayName: string; inputTokenLimit?: number; outputTokenLimit?: number }>;
  connected: boolean;
  quotaMessage: string;
}> {
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`);
    if (!res.ok) {
      if (res.status === 400 || res.status === 403) {
        return { models: DEFAULT_MODELS, connected: false, quotaMessage: 'Invalid API key or unauthorized.' };
      }
      return { models: DEFAULT_MODELS, connected: false, quotaMessage: 'API key test failed.' };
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

async function executeApprovedTool(toolName: string, args: Record<string, any>, cfg: SupabaseWorkerConfig): Promise<any> {
  const authHeaders = {
    apikey: cfg.serviceRoleKey || cfg.anonKey,
    Authorization: `Bearer ${cfg.serviceRoleKey || cfg.anonKey}`,
  };

  if (toolName === 'get_dashboard_summary') {
    try {
      const [ordersRes, usersRes, productsRes] = await Promise.all([
        fetch(`${cfg.url}/rest/v1/orders?select=id,status,total_amount&limit=100`, { headers: authHeaders }),
        fetch(`${cfg.url}/rest/v1/users?select=id,role,status&limit=100`, { headers: authHeaders }),
        fetch(`${cfg.url}/rest/v1/products?select=id,status&limit=100`, { headers: authHeaders }),
      ]);
      const orders = ordersRes.ok ? await ordersRes.json() : [];
      const users = usersRes.ok ? await usersRes.json() : [];
      const products = productsRes.ok ? await productsRes.json() : [];
      return {
        totalOrders: Array.isArray(orders) ? orders.length : 0,
        totalUsers: Array.isArray(users) ? users.length : 0,
        totalProducts: Array.isArray(products) ? products.length : 0,
        activeOrders: Array.isArray(orders) ? orders.filter((o: any) => o.status === 'pending' || o.status === 'processing').length : 0,
      };
    } catch {
      return { error: 'Could not fetch summary data.' };
    }
  }

  if (toolName === 'find_user') {
    const rawQuery = String(args.query || '').trim();
    if (!rawQuery) return { error: 'Query is required for user lookup.' };
    const query = encodeURIComponent(rawQuery.slice(0, 100));
    try {
      const res = await fetch(
        `${cfg.url}/rest/v1/users?select=id,full_name,email,mobile,role,status,created_at&or=(email.ilike.*${query}*,mobile.ilike.*${query}*,full_name.ilike.*${query}*)&limit=5`,
        { headers: authHeaders }
      );
      if (!res.ok) return { users: [] };
      const users = await res.json();
      return { users: Array.isArray(users) ? users : [] };
    } catch {
      return { users: [] };
    }
  }

  return { error: 'Unknown tool' };
}

export async function handleAdminAiRequest(
  request: Request,
  url: URL,
  env: Env,
  corsHeaders: Record<string, string> = {}
): Promise<Response | null> {
  const path = url.pathname.replace(/^\/api\/admin\/ai/, '');
  const method = request.method.toUpperCase();

  const admin = await verifyAdminUser(request, env);
  if (!admin) {
    return new Response(JSON.stringify({ success: false, error: 'Unauthorized admin access.' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
    });
  }

  const cfg = getSupabaseConfig(env);

  // 1. GET /settings
  if (path === '/settings' && method === 'GET') {
    try {
      let row: any = null;
      if (cfg.serviceRoleKey) {
        const res = await fetch(`${cfg.url}/rest/v1/admin_ai_settings?singleton=eq.true&limit=1`, {
          headers: { apikey: cfg.serviceRoleKey, Authorization: `Bearer ${cfg.serviceRoleKey}` },
        });
        if (res.ok) {
          const rows = await res.json();
          if (Array.isArray(rows) && rows.length > 0) {
            row = rows[0];
          }
        }
      }
      if (!row) {
        row = memorySettingsFallback;
      }

      return new Response(
        JSON.stringify({
          success: true,
          settings: {
            provider: row?.provider || 'gemini',
            model: row?.model || 'gemini-2.5-flash',
            systemInstructions: row?.system_instructions || '',
            enabled: Boolean(row?.enabled),
            credentialConfigured: Boolean(row?.provider_key_ciphertext),
          },
        }),
        { headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    } catch (err: unknown) {
      return new Response(
        JSON.stringify({ success: false, error: err instanceof Error ? err.message : 'Database error' }),
        { status: 500, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    }
  }

  // 2. PUT /settings
  if (path === '/settings' && method === 'PUT') {
    try {
      const body = (await request.json().catch(() => ({}))) as any;
      const provider = 'gemini';
      const model = String(body.model || 'gemini-2.5-flash').slice(0, 100);
      const systemInstructions = String(body.systemInstructions || '').slice(0, 12000);
      const enabled = Boolean(body.enabled);
      const rawApiKey = String(body.apiKey || '').trim();

      let cipherData: { ciphertext: string; iv: string } | null = null;
      if (rawApiKey) {
        cipherData = await encryptApiKey(rawApiKey, env, cfg);
      }

      // Check existing row
      let existingCipher = memorySettingsFallback.provider_key_ciphertext;
      let existingIv = memorySettingsFallback.provider_key_iv;

      if (cfg.serviceRoleKey) {
        const existingRes = await fetch(`${cfg.url}/rest/v1/admin_ai_settings?singleton=eq.true&limit=1`, {
          headers: { apikey: cfg.serviceRoleKey, Authorization: `Bearer ${cfg.serviceRoleKey}` },
        });
        if (existingRes.ok) {
          const existingRows = await existingRes.json();
          if (Array.isArray(existingRows) && existingRows.length > 0) {
            existingCipher = existingRows[0].provider_key_ciphertext;
            existingIv = existingRows[0].provider_key_iv;
          }
        }
      }

      const finalCiphertext = cipherData ? cipherData.ciphertext : existingCipher;
      const finalIv = cipherData ? cipherData.iv : existingIv;

      // Update memory fallback
      memorySettingsFallback = {
        provider,
        model,
        system_instructions: systemInstructions,
        enabled,
        provider_key_ciphertext: finalCiphertext,
        provider_key_iv: finalIv,
      };

      // Upsert to Supabase if service role key exists
      if (cfg.serviceRoleKey) {
        await fetch(`${cfg.url}/rest/v1/admin_ai_settings`, {
          method: 'POST',
          headers: {
            apikey: cfg.serviceRoleKey,
            Authorization: `Bearer ${cfg.serviceRoleKey}`,
            'Content-Type': 'application/json',
            Prefer: 'resolution=merge-duplicates',
          },
          body: JSON.stringify({
            singleton: true,
            provider,
            model,
            system_instructions: systemInstructions,
            enabled,
            provider_key_ciphertext: finalCiphertext,
            provider_key_iv: finalIv,
            updated_by: admin.userId,
            updated_at: new Date().toISOString(),
          }),
        }).catch(() => {});
      }

      return new Response(
        JSON.stringify({
          success: true,
          settings: {
            provider,
            model,
            systemInstructions,
            enabled,
            credentialConfigured: Boolean(finalCiphertext),
          },
        }),
        { headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    } catch (err: unknown) {
      return new Response(
        JSON.stringify({ success: false, error: err instanceof Error ? err.message : 'Save error' }),
        { status: 500, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    }
  }

  // 3. POST /settings/test
  if (path === '/settings/test' && method === 'POST') {
    try {
      const body = (await request.json().catch(() => ({}))) as any;
      const apiKey = String(body.apiKey || '').trim();
      if (!apiKey) {
        return new Response(JSON.stringify({ success: false, error: 'API key is required for testing.' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json', ...corsHeaders },
        });
      }
      const testResult = await fetchGeminiModels(apiKey);
      return new Response(
        JSON.stringify({
          success: true,
          models: testResult.models,
          status: {
            connected: testResult.connected,
            quotaStatus: testResult.connected ? 'available' : 'limited',
            quotaMessage: testResult.quotaMessage,
          },
        }),
        { headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    } catch (err: unknown) {
      return new Response(
        JSON.stringify({ success: false, error: err instanceof Error ? err.message : 'Test failed' }),
        { status: 500, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    }
  }

  // 4. GET /settings/models
  if (path === '/settings/models' && method === 'GET') {
    try {
      let ciphertext = memorySettingsFallback.provider_key_ciphertext;
      let ivStr = memorySettingsFallback.provider_key_iv;

      if (cfg.serviceRoleKey) {
        const res = await fetch(`${cfg.url}/rest/v1/admin_ai_settings?singleton=eq.true&limit=1`, {
          headers: { apikey: cfg.serviceRoleKey, Authorization: `Bearer ${cfg.serviceRoleKey}` },
        });
        if (res.ok) {
          const rows = await res.json();
          if (Array.isArray(rows) && rows.length > 0 && rows[0].provider_key_ciphertext) {
            ciphertext = rows[0].provider_key_ciphertext;
            ivStr = rows[0].provider_key_iv;
          }
        }
      }

      if (!ciphertext || !ivStr) {
        return new Response(
          JSON.stringify({
            success: true,
            models: DEFAULT_MODELS,
            status: { connected: false, quotaStatus: 'unknown', quotaMessage: 'No API key configured.' },
          }),
          { headers: { 'Content-Type': 'application/json', ...corsHeaders } }
        );
      }

      const apiKey = await decryptApiKey(ciphertext, ivStr, env, cfg);
      const testResult = await fetchGeminiModels(apiKey);
      return new Response(
        JSON.stringify({
          success: true,
          models: testResult.models,
          status: {
            connected: testResult.connected,
            quotaStatus: testResult.connected ? 'available' : 'limited',
            quotaMessage: testResult.quotaMessage,
          },
        }),
        { headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    } catch (err: unknown) {
      return new Response(
        JSON.stringify({ success: false, error: err instanceof Error ? err.message : 'Could not fetch models' }),
        { status: 500, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    }
  }

  // 5. POST /chat
  if (path === '/chat' && method === 'POST') {
    try {
      const body = (await request.json().catch(() => ({}))) as any;
      const rawMessages = Array.isArray(body.messages) ? body.messages.slice(-20) : [];
      const currentPath = String(body.currentPath || '/admin').slice(0, 100);

      // Validate turns
      const messages = rawMessages.map((m: any) => ({
        role: m.role === 'user' ? 'user' : 'assistant',
        content: String(m.content || '').slice(0, 2000),
      }));

      let ciphertext = memorySettingsFallback.provider_key_ciphertext;
      let ivStr = memorySettingsFallback.provider_key_iv;
      let enabled = memorySettingsFallback.enabled;
      let model = memorySettingsFallback.model;
      let systemInstructions = memorySettingsFallback.system_instructions;

      if (cfg.serviceRoleKey) {
        const res = await fetch(`${cfg.url}/rest/v1/admin_ai_settings?singleton=eq.true&limit=1`, {
          headers: { apikey: cfg.serviceRoleKey, Authorization: `Bearer ${cfg.serviceRoleKey}` },
        });
        if (res.ok) {
          const rows = await res.json();
          if (Array.isArray(rows) && rows.length > 0) {
            enabled = Boolean(rows[0].enabled);
            model = rows[0].model || model;
            systemInstructions = rows[0].system_instructions || systemInstructions;
            if (rows[0].provider_key_ciphertext) {
              ciphertext = rows[0].provider_key_ciphertext;
              ivStr = rows[0].provider_key_iv;
            }
          }
        }
      }

      if (!enabled || !ciphertext || !ivStr) {
        return new Response(
          JSON.stringify({ success: false, error: 'Admin AI assistant is disabled or not configured with an API key.' }),
          { status: 400, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
        );
      }

      const apiKey = await decryptApiKey(ciphertext, ivStr, env, cfg);

      const lastUserMsg = messages[messages.length - 1]?.content || '';
      let toolDataSummary = '';
      const lowerMsg = lastUserMsg.toLowerCase();
      if (lowerMsg.includes('user') || lowerMsg.includes('ইউজার') || lowerMsg.includes('খুঁজ') || lowerMsg.includes('find') || lowerMsg.includes('search')) {
        const parts = lastUserMsg.split(/[\s,]+/);
        const term = parts.find((p: string) => p.length > 2 && !['ইউজারকে', 'ইউজার', 'খুঁজে', 'দাও', 'করো', 'please', 'find', 'user'].includes(p.toLowerCase())) || lastUserMsg;
        const found = await executeApprovedTool('find_user', { query: term }, cfg);
        toolDataSummary = `\n[Tool Data Result for User Search]: ${JSON.stringify(found)}`;
      } else {
        const summary = await executeApprovedTool('get_dashboard_summary', {}, cfg);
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
          return new Response(
            JSON.stringify({
              success: false,
              code: 'provider_limit',
              error: 'The selected model is temporarily rate-limited (429). Please try again later or switch model in AI settings.',
              retryAfterSeconds: 30,
            }),
            { status: 429, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
          );
        }
        return new Response(
          JSON.stringify({ success: false, error: 'Provider generation failed.' }),
          { status: 500, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
        );
      }

      const geminiData = (await geminiRes.json()) as any;
      const answer = geminiData?.candidates?.[0]?.content?.parts?.[0]?.text || 'দুঃখিত, কোনো উত্তর পাওয়া যায়নি।';

      return new Response(JSON.stringify({ success: true, answer }), {
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    } catch (err: unknown) {
      return new Response(
        JSON.stringify({ success: false, error: err instanceof Error ? err.message : 'Chat error' }),
        { status: 500, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    }
  }

  return null;
}
