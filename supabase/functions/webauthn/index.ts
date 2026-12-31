import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from 'npm:@simplewebauthn/server@13.2.2';

const RP_ID = 'bexobd.online';
const RP_NAME = 'BexoBD';
const EXPECTED_ORIGIN = 'https://www.bexobd.online';

const CHALLENGE_TTL_MS = 3 * 60 * 1000; // <= 5 minutes
const LOGIN_STEP_UP_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours per authenticated session
const WITHDRAWAL_STEP_UP_TTL_MS = 3 * 60 * 1000; // 3 minutes one-time withdrawal auth
const RECOVERY_COOLING_HOURS = 24;

const ALLOWED_ORIGINS = new Set([
  'https://www.bexobd.online',
  'https://bexobd.online',
]);

function buildCorsHeaders(req: Request): Record<string, string> {
  const origin = (req.headers.get('origin') || '').trim();
  const allowOrigin = ALLOWED_ORIGINS.has(origin) ? origin : EXPECTED_ORIGIN;
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    Vary: 'Origin',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  };
}

function jsonResponse(
  body: unknown,
  status: number,
  corsHeaders: Record<string, string>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(b64u: string): Uint8Array {
  const padded = b64u.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64u.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function sha256Hex(raw: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function computeWithdrawalContextHash(
  payoutAccountId: string,
  amount: number,
  method: string
): Promise<string> {
  const canonical = `${String(payoutAccountId || '').trim()}|${Number(amount).toFixed(2)}|${String(method || '')
    .trim()
    .toLowerCase()}`;
  return sha256Hex(canonical);
}

function extractJwtSessionId(jwt: string, fallbackUserId: string): string {
  try {
    const parts = jwt.split('.');
    if (parts.length < 2) return fallbackUserId;
    const payloadJson = new TextDecoder().decode(fromBase64Url(parts[1]));
    const payload = JSON.parse(payloadJson) as { session_id?: string };
    return typeof payload?.session_id === 'string' && payload.session_id.trim()
      ? payload.session_id.trim()
      : fallbackUserId;
  } catch {
    return fallbackUserId;
  }
}

function sanitizeText(raw: unknown, maxLen = 120): string {
  return String(raw ?? '')
    .replace(/[\r\n\0]/g, ' ')
    .trim()
    .slice(0, maxLen);
}

async function syncPasskeyEnabledState(
  supabaseAdmin: any,
  user: { id: string; app_metadata?: Record<string, any> },
  enabled: boolean,
  extraUserMetadata?: Record<string, any>
): Promise<void> {
  try {
    const updatePayload: Record<string, any> = {
      app_metadata: {
        ...(user.app_metadata || {}),
        passkey_enabled: enabled,
      },
    };
    if (extraUserMetadata) {
      updatePayload.user_metadata = extraUserMetadata;
    }
    await supabaseAdmin.auth.admin.updateUserById(user.id, updatePayload);
  } catch {
    // Non-fatal auth metadata sync
  }
  try {
    await supabaseAdmin.from('profiles').update({ passkey_enabled: enabled }).eq('id', user.id);
  } catch {
    // profiles.passkey_enabled column may not exist in live schema
  }
}

function generateBackupCodeStrings(count = 8): string[] {
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  const codes: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const bytes = new Uint8Array(8);
    crypto.getRandomValues(bytes);
    let raw = '';
    for (let j = 0; j < 8; j += 1) {
      raw += alphabet[bytes[j] % alphabet.length];
    }
    codes.push(`${raw.slice(0, 4)}-${raw.slice(4, 8)}`);
  }
  return codes;
}

async function verifyPasswordOrOtp(params: {
  supabaseUrl: string;
  supabaseAnonKey: string;
  email: string;
  password?: string;
  otpCode?: string;
  requireBoth?: boolean;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const cleanEmail = params.email.trim().toLowerCase();
  if (!cleanEmail) {
    return { ok: false, error: 'অ্যাকাউন্টে ইমেইল যুক্ত নেই।' };
  }

  const anonClient = createClient(params.supabaseUrl, params.supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const password = String(params.password || '');
  const otpCode = String(params.otpCode || '').trim();

  if (params.requireBoth) {
    if (!password || !otpCode) {
      return { ok: false, error: 'নিরাপত্তার জন্য পাসওয়ার্ড এবং ইমেইল ওটিপি কোড উভয়ই প্রয়োজন।' };
    }
    const pwRes = await anonClient.auth.signInWithPassword({ email: cleanEmail, password });
    if (pwRes.error) {
      return { ok: false, error: 'অ্যাকাউন্ট পাসওয়ার্ড সঠিক নয়।' };
    }
    let otpRes = await anonClient.auth.verifyOtp({ email: cleanEmail, token: otpCode, type: 'email' });
    if (otpRes.error) {
      otpRes = await anonClient.auth.verifyOtp({ email: cleanEmail, token: otpCode, type: 'magiclink' });
    }
    if (otpRes.error) {
      return { ok: false, error: 'ইমেইল ওটিপি কোড সঠিক নয় বা মেয়াদ শেষ হয়েছে।' };
    }
    return { ok: true };
  }

  if (password) {
    const pwRes = await anonClient.auth.signInWithPassword({ email: cleanEmail, password });
    if (pwRes.error) {
      return { ok: false, error: 'অ্যাকাউন্ট পাসওয়ার্ড সঠিক নয়।' };
    }
    return { ok: true };
  }

  if (otpCode) {
    let otpRes = await anonClient.auth.verifyOtp({ email: cleanEmail, token: otpCode, type: 'email' });
    if (otpRes.error) {
      otpRes = await anonClient.auth.verifyOtp({ email: cleanEmail, token: otpCode, type: 'magiclink' });
    }
    if (otpRes.error) {
      return { ok: false, error: 'ইমেইল ওটিপি কোড সঠিক নয় বা মেয়াদ শেষ হয়েছে।' };
    }
    return { ok: true };
  }

  return { ok: false, error: 'পাসওয়ার্ড অথবা ইমেইল ওটিপি দিয়ে পুনরায় যাচাই করুন।' };
}

function getActionFromRequest(req: Request, body: Record<string, any>): string {
  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/+/, '');
  // Support both subpaths (/functions/v1/webauthn/registration/options) and body.action
  const idx = path.indexOf('webauthn/');
  if (idx !== -1) {
    const sub = path.slice(idx + 'webauthn/'.length).replace(/\/+$/, '');
    if (sub) return sub;
  }
  return String(body?.action || '').trim();
}

Deno.serve(async (req: Request) => {
  const corsHeaders = buildCorsHeaders(req);

  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ success: false, error: 'Method not allowed' }, 405, corsHeaders);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') || '';

  if (!supabaseUrl || !serviceRoleKey || !supabaseAnonKey) {
    return jsonResponse(
      { success: false, error: 'Supabase WebAuthn server configuration is incomplete.' },
      503,
      corsHeaders
    );
  }

  const authHeader = req.headers.get('authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    return jsonResponse({ success: false, error: 'অনুগ্রহ করে আগে লগইন করুন।' }, 401, corsHeaders);
  }
  const jwt = authHeader.slice(7).trim();
  if (!jwt) {
    return jsonResponse({ success: false, error: 'অনুগ্রহ করে আগে লগইন করুন।' }, 401, corsHeaders);
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const {
    data: { user },
    error: authError,
  } = await supabaseAdmin.auth.getUser(jwt);

  if (authError || !user?.id) {
    return jsonResponse(
      { success: false, error: 'আপনার লগইন সেশনের মেয়াদ শেষ হয়েছে। আবার লগইন করুন।' },
      401,
      corsHeaders
    );
  }

  const sessionId = extractJwtSessionId(jwt, user.id);
  const body = (await req.json().catch(() => ({}))) as Record<string, any>;
  const action = getActionFromRequest(req, body);

  try {
    // -------------------------------------------------------------------------
    // 1. STATUS / CREDENTIALS METADATA
    // -------------------------------------------------------------------------
    if (action === 'status') {
      const [
        credsRes,
        stepUpRes,
        recoveryRes,
        backupRes,
        profileFlagRes,
      ] = await Promise.all([
        supabaseAdmin
          .from('webauthn_credentials')
          .select('id, credential_id, device_name, device_type, backed_up, transports, created_at, last_used_at, is_active')
          .eq('user_id', user.id)
          .eq('is_active', true)
          .order('created_at', { ascending: false }),
        supabaseAdmin
          .from('passkey_step_up')
          .select('id, verified_at, expires_at, purpose')
          .eq('user_id', user.id)
          .eq('session_id', sessionId)
          .in('purpose', ['login', 'backup_login'])
          .is('consumed_at', null)
          .gt('expires_at', new Date().toISOString())
          .order('verified_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
        supabaseAdmin
          .from('passkey_recovery_requests')
          .select('id, status, cooling_until, created_at')
          .eq('user_id', user.id)
          .eq('status', 'pending')
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
        supabaseAdmin
          .from('passkey_backup_codes')
          .select('id', { count: 'exact', head: true })
          .eq('user_id', user.id)
          .is('used_at', null),
        supabaseAdmin
          .from('profiles')
          .select('passkey_enabled')
          .eq('id', user.id)
          .maybeSingle(),
      ]);

      const activeCreds = !credsRes.error && Array.isArray(credsRes.data) ? credsRes.data : [];
      const hasActivePasskeys = activeCreds.length > 0;
      const appMetaEnabled = user.app_metadata?.passkey_enabled === true;
      const profileEnabled = !profileFlagRes.error && profileFlagRes.data?.passkey_enabled === true;
      const passkeyEnabled = Boolean(hasActivePasskeys && (appMetaEnabled || profileEnabled));
      const stepUpVerified = !passkeyEnabled || Boolean(!stepUpRes.error && stepUpRes.data?.id);

      return jsonResponse(
        {
          success: true,
          hasActivePasskeys,
          passkeyEnabled,
          stepUpVerified,
          sessionId,
          credentials: activeCreds,
          backupCodesRemaining: !backupRes.error ? Number(backupRes.count ?? 0) : 0,
          recoveryRequest: !recoveryRes.error ? recoveryRes.data || null : null,
        },
        200,
        corsHeaders
      );
    }

    // -------------------------------------------------------------------------
    // 2. SEND EMAIL OTP FOR STEP-UP REAUTH / TOGGLE / RECOVERY
    // -------------------------------------------------------------------------
    if (action === 'send-reauth-otp') {
      const email = String(user.email || '').trim().toLowerCase();
      if (!email) {
        return jsonResponse({ success: false, error: 'ইমেইল পাওয়া যায়নি।' }, 400, corsHeaders);
      }
      const anonClient = createClient(supabaseUrl, supabaseAnonKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { error: otpErr } = await anonClient.auth.signInWithOtp({
        email,
        options: { shouldCreateUser: false },
      });
      if (otpErr) {
        return jsonResponse(
          { success: false, error: otpErr.message || 'ইমেইলে ওটিপি পাঠানো যায়নি।' },
          400,
          corsHeaders
        );
      }
      return jsonResponse({ success: true }, 200, corsHeaders);
    }

    // -------------------------------------------------------------------------
    // 3. REGISTRATION OPTIONS
    // -------------------------------------------------------------------------
    if (action === 'registration/options') {
      if (!user.email_confirmed_at) {
        return jsonResponse(
          { success: false, error: 'পাসকি যুক্ত করার আগে ইমেইল ভেরিফাই করা আবশ্যক।' },
          403,
          corsHeaders
        );
      }

      const reauth = await verifyPasswordOrOtp({
        supabaseUrl,
        supabaseAnonKey,
        email: String(user.email || ''),
        password: body?.password,
        otpCode: body?.otpCode,
        requireBoth: false,
      });
      if (!reauth.ok) {
        return jsonResponse({ success: false, error: reauth.error }, 403, corsHeaders);
      }

      const { data: existingCreds } = await supabaseAdmin
        .from('webauthn_credentials')
        .select('credential_id, transports')
        .eq('user_id', user.id)
        .eq('is_active', true);

      const displayName =
        sanitizeText(
          user.user_metadata?.personal_name ||
            user.user_metadata?.full_name ||
            user.email,
          80
        ) || 'BexoBD User';

      const options = await generateRegistrationOptions({
        rpName: RP_NAME,
        rpID: RP_ID,
        userID: new TextEncoder().encode(user.id),
        userName: String(user.email || user.id),
        userDisplayName: displayName,
        timeout: 60_000,
        attestationType: 'none',
        excludeCredentials: (existingCreds || []).map((c: any) => ({
          id: String(c.credential_id),
          transports: Array.isArray(c.transports) && c.transports.length > 0 ? c.transports : undefined,
        })),
        authenticatorSelection: {
          residentKey: 'preferred',
          requireResidentKey: false,
          userVerification: 'required',
        },
        supportedAlgorithmIDs: [-7, -257],
      });

      const now = new Date();
      const expiresAt = new Date(now.getTime() + CHALLENGE_TTL_MS);

      const { error: chalErr } = await supabaseAdmin.from('webauthn_challenges').insert({
        user_id: user.id,
        session_id: sessionId,
        purpose: 'register',
        challenge: options.challenge,
        expires_at: expiresAt.toISOString(),
        created_at: now.toISOString(),
      });

      if (chalErr) {
        throw new Error(chalErr.message || 'রেজিস্ট্রেশন চ্যালেঞ্জ তৈরি করা যায়নি।');
      }

      return jsonResponse({ success: true, options }, 200, corsHeaders);
    }

    // -------------------------------------------------------------------------
    // 4. REGISTRATION VERIFY
    // -------------------------------------------------------------------------
    if (action === 'registration/verify') {
      const response = body?.response;
      const deviceName = sanitizeText(body?.deviceName, 80) || 'Passkey Device';

      if (!response || typeof response?.id !== 'string') {
        return jsonResponse({ success: false, error: 'অবৈধ পাসকি রেসপন্স।' }, 400, corsHeaders);
      }

      const nowIso = new Date().toISOString();
      const { data: latestChal } = await supabaseAdmin
        .from('webauthn_challenges')
        .select('id, challenge')
        .eq('user_id', user.id)
        .eq('session_id', sessionId)
        .eq('purpose', 'register')
        .is('used_at', null)
        .gt('expires_at', nowIso)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!latestChal?.id) {
        return jsonResponse(
          { success: false, error: 'পাসকি সেশনের মেয়াদ শেষ হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।' },
          400,
          corsHeaders
        );
      }

      // Atomically consume single-use challenge
      const { data: consumedChal } = await supabaseAdmin
        .from('webauthn_challenges')
        .update({ used_at: nowIso })
        .eq('id', latestChal.id)
        .is('used_at', null)
        .gt('expires_at', nowIso)
        .select('id, challenge')
        .maybeSingle();

      if (!consumedChal?.challenge) {
        return jsonResponse(
          { success: false, error: 'চ্যালেঞ্জটি ইতোমধ্যে ব্যবহৃত বা মেয়াদোত্তীর্ণ।' },
          400,
          corsHeaders
        );
      }

      const verification = await verifyRegistrationResponse({
        response,
        expectedChallenge: consumedChal.challenge,
        expectedOrigin: Array.from(ALLOWED_ORIGINS),
        expectedRPID: RP_ID,
        requireUserVerification: true,
      });

      if (!verification.verified || !verification.registrationInfo) {
        return jsonResponse(
          { success: false, error: 'সার্ভার পাসকি স্বাক্ষর যাচাই করতে পারেনি।' },
          400,
          corsHeaders
        );
      }

      const { credential, credentialDeviceType, credentialBackedUp, aaguid } =
        verification.registrationInfo;

      // Enforce unique credential_id across all accounts
      const { data: dupCred } = await supabaseAdmin
        .from('webauthn_credentials')
        .select('id, user_id')
        .eq('credential_id', credential.id)
        .maybeSingle();

      if (dupCred?.id) {
        return jsonResponse(
          {
            success: false,
            error:
              dupCred.user_id === user.id
                ? 'এই ডিভাইসের পাসকি ইতোমধ্যে যুক্ত আছে।'
                : 'এই পাসকি ক্রেডেনশিয়ালটি অন্য একটি অ্যাকাউন্টের সাথে যুক্ত রয়েছে।',
          },
          409,
          corsHeaders
        );
      }

      const publicKeyB64Url = toBase64Url(credential.publicKey);
      const transports = Array.isArray(credential.transports) ? credential.transports : [];

      const { data: insertedCred, error: insertErr } = await supabaseAdmin
        .from('webauthn_credentials')
        .insert({
          user_id: user.id,
          credential_id: credential.id,
          public_key: publicKeyB64Url,
          counter: Number(credential.counter) || 0,
          transports,
          device_type: credentialDeviceType || 'singleDevice',
          backed_up: Boolean(credentialBackedUp),
          device_name: deviceName,
          aaguid: aaguid || null,
          is_active: true,
          last_used_at: nowIso,
        })
        .select('id, credential_id, device_name, device_type, backed_up, transports, created_at, last_used_at, is_active')
        .single();

      if (insertErr) {
        throw new Error(insertErr.message || 'পাসকি সংরক্ষণ করা যায়নি।');
      }

      const currentMeta = { ...(user.user_metadata || {}) };
      delete currentMeta.biometric_credential_id;
      delete currentMeta.biometric_passkey_data;
      delete currentMeta.biometric_registered_at;
      delete currentMeta.biometric_device_name;
      delete currentMeta.last_biometric_verification_at;

      // Mark current session stepped up and mark passkey enabled (app_metadata + best-effort profiles)
      await Promise.all([
        syncPasskeyEnabledState(supabaseAdmin, user, true, currentMeta),
        supabaseAdmin.from('passkey_step_up').insert({
          user_id: user.id,
          session_id: sessionId,
          purpose: 'login',
          credential_id: credential.id,
          verified_at: nowIso,
          expires_at: new Date(Date.now() + LOGIN_STEP_UP_TTL_MS).toISOString(),
        }),
        supabaseAdmin.from('passkey_security_audit').insert({
          user_id: user.id,
          event_type: 'passkey_registered',
          session_id: sessionId,
          credential_id: credential.id,
          details: { device_name: deviceName, backed_up: Boolean(credentialBackedUp) },
        }),
      ]);

      return jsonResponse(
        {
          success: true,
          credential: insertedCred,
        },
        200,
        corsHeaders
      );
    }

    // -------------------------------------------------------------------------
    // 5. AUTHENTICATION OPTIONS (login | withdrawal | security_toggle)
    // -------------------------------------------------------------------------
    if (action === 'authentication/options') {
      const purposeRaw = String(body?.purpose || 'login').trim();
      if (purposeRaw !== 'login' && purposeRaw !== 'withdrawal' && purposeRaw !== 'security_toggle') {
        return jsonResponse({ success: false, error: 'অবৈধ অথেন্টিকেশন উদ্দেশ্য।' }, 400, corsHeaders);
      }

      let withdrawalContextHash: string | null = null;
      if (purposeRaw === 'withdrawal') {
        const payoutAccountId = sanitizeText(body?.payoutAccountId, 80);
        const amount = Number(body?.amount);
        const method = sanitizeText(body?.method, 40);
        if (!payoutAccountId || !Number.isFinite(amount) || amount <= 0 || !method) {
          return jsonResponse(
            { success: false, error: 'উত্তোলন অ্যাকাউন্ট, পরিমাণ এবং মাধ্যম সঠিকভাবে প্রদান করুন।' },
            400,
            corsHeaders
          );
        }
        withdrawalContextHash = await computeWithdrawalContextHash(payoutAccountId, amount, method);
      }

      const { data: userCreds } = await supabaseAdmin
        .from('webauthn_credentials')
        .select('credential_id, transports')
        .eq('user_id', user.id)
        .eq('is_active', true);

      if (!userCreds || userCreds.length === 0) {
        return jsonResponse(
          { success: false, error: 'আপনার অ্যাকাউন্টে কোনো সক্রিয় পাসকি নিবন্ধিত নেই।' },
          400,
          corsHeaders
        );
      }

      const options = await generateAuthenticationOptions({
        rpID: RP_ID,
        timeout: 60_000,
        userVerification: 'required',
        allowCredentials: userCreds.map((c: any) => ({
          id: String(c.credential_id),
          transports: Array.isArray(c.transports) && c.transports.length > 0 ? c.transports : undefined,
        })),
      });

      const now = new Date();
      const expiresAt = new Date(now.getTime() + CHALLENGE_TTL_MS);

      const { error: chalErr } = await supabaseAdmin.from('webauthn_challenges').insert({
        user_id: user.id,
        session_id: sessionId,
        purpose: purposeRaw,
        challenge: options.challenge,
        withdrawal_context_hash: withdrawalContextHash,
        expires_at: expiresAt.toISOString(),
        created_at: now.toISOString(),
      });

      if (chalErr) {
        throw new Error(chalErr.message || 'অথেন্টিকেশন চ্যালেঞ্জ তৈরি করা যায়নি।');
      }

      return jsonResponse({ success: true, options }, 200, corsHeaders);
    }

    // -------------------------------------------------------------------------
    // 6. AUTHENTICATION VERIFY
    // -------------------------------------------------------------------------
    if (action === 'authentication/verify') {
      const purposeRaw = String(body?.purpose || 'login').trim();
      if (purposeRaw !== 'login' && purposeRaw !== 'withdrawal' && purposeRaw !== 'security_toggle') {
        return jsonResponse({ success: false, error: 'অবৈধ অথেন্টিকেশন উদ্দেশ্য।' }, 400, corsHeaders);
      }

      const response = body?.response;
      if (!response || typeof response?.id !== 'string') {
        return jsonResponse({ success: false, error: 'অবৈধ পাসকি রেসপন্স।' }, 400, corsHeaders);
      }

      let expectedContextHash: string | null = null;
      if (purposeRaw === 'withdrawal') {
        const payoutAccountId = sanitizeText(body?.payoutAccountId, 80);
        const amount = Number(body?.amount);
        const method = sanitizeText(body?.method, 40);
        if (!payoutAccountId || !Number.isFinite(amount) || amount <= 0 || !method) {
          return jsonResponse(
            { success: false, error: 'উত্তোলনের তথ্য অসম্পূর্ণ।' },
            400,
            corsHeaders
          );
        }
        expectedContextHash = await computeWithdrawalContextHash(payoutAccountId, amount, method);
      }

      // Credential MUST belong to the authenticated user AND be active (wrong account passkey MUST fail)
      const { data: credRow } = await supabaseAdmin
        .from('webauthn_credentials')
        .select('id, credential_id, public_key, counter, transports')
        .eq('credential_id', response.id)
        .eq('user_id', user.id)
        .eq('is_active', true)
        .maybeSingle();

      if (!credRow?.id) {
        await supabaseAdmin.from('passkey_security_audit').insert({
          user_id: user.id,
          event_type: 'passkey_wrong_account_or_revoked',
          session_id: sessionId,
          credential_id: response.id,
          details: { purpose: purposeRaw },
        });
        return jsonResponse(
          {
            success: false,
            error: 'এই পাসকিটি আপনার বর্তমান অ্যাকাউন্টের সাথে যুক্ত নয় অথবা বাতিল করা হয়েছে।',
          },
          403,
          corsHeaders
        );
      }

      const nowIso = new Date().toISOString();
      let chalQuery = supabaseAdmin
        .from('webauthn_challenges')
        .select('id, challenge, withdrawal_context_hash')
        .eq('user_id', user.id)
        .eq('session_id', sessionId)
        .eq('purpose', purposeRaw)
        .is('used_at', null)
        .gt('expires_at', nowIso)
        .order('created_at', { ascending: false })
        .limit(1);

      if (expectedContextHash) {
        chalQuery = chalQuery.eq('withdrawal_context_hash', expectedContextHash);
      }

      const { data: latestChal } = await chalQuery.maybeSingle();
      if (!latestChal?.id) {
        return jsonResponse(
          { success: false, error: 'পাসকি যাচাইয়ের মেয়াদ শেষ বা উত্তোলনের তথ্য পরিবর্তিত হয়েছে।' },
          400,
          corsHeaders
        );
      }

      // Atomically consume single-use challenge
      const { data: consumedChal } = await supabaseAdmin
        .from('webauthn_challenges')
        .update({ used_at: nowIso })
        .eq('id', latestChal.id)
        .is('used_at', null)
        .gt('expires_at', nowIso)
        .select('id, challenge, withdrawal_context_hash')
        .maybeSingle();

      if (!consumedChal?.challenge) {
        return jsonResponse(
          { success: false, error: 'চ্যালেঞ্জটি ইতোমধ্যে ব্যবহৃত হয়েছে। আবার চেষ্টা করুন।' },
          400,
          corsHeaders
        );
      }

      const verification = await verifyAuthenticationResponse({
        response,
        expectedChallenge: consumedChal.challenge,
        expectedOrigin: Array.from(ALLOWED_ORIGINS),
        expectedRPID: RP_ID,
        requireUserVerification: true,
        credential: {
          id: String(credRow.credential_id),
          publicKey: fromBase64Url(String(credRow.public_key)),
          counter: Number(credRow.counter) || 0,
          transports: Array.isArray(credRow.transports) && credRow.transports.length > 0 ? credRow.transports : undefined,
        },
      });

      if (!verification.verified) {
        return jsonResponse(
          { success: false, error: 'পাসকি স্বাক্ষর যাচাই ব্যর্থ হয়েছে।' },
          403,
          corsHeaders
        );
      }

      const newCounter = Number(verification.authenticationInfo.newCounter) || Number(credRow.counter) || 0;
      await supabaseAdmin
        .from('webauthn_credentials')
        .update({
          counter: newCounter,
          last_used_at: nowIso,
        })
        .eq('id', credRow.id);

      const authorizationId = purposeRaw === 'withdrawal' ? crypto.randomUUID() : null;
      const stepUpTtl =
        purposeRaw === 'withdrawal' ? WITHDRAWAL_STEP_UP_TTL_MS : LOGIN_STEP_UP_TTL_MS;

      await supabaseAdmin.from('passkey_step_up').insert({
        user_id: user.id,
        session_id: sessionId,
        purpose: purposeRaw,
        authorization_id: authorizationId,
        credential_id: credRow.credential_id,
        withdrawal_context_hash: expectedContextHash,
        verified_at: nowIso,
        expires_at: new Date(Date.now() + stepUpTtl).toISOString(),
      });

      await supabaseAdmin.from('passkey_security_audit').insert({
        user_id: user.id,
        event_type: `passkey_verified_${purposeRaw}`,
        session_id: sessionId,
        credential_id: credRow.credential_id,
        details: authorizationId ? { authorization_id: authorizationId } : {},
      });

      return jsonResponse(
        {
          success: true,
          purpose: purposeRaw,
          ...(authorizationId ? { authorizationId } : {}),
        },
        200,
        corsHeaders
      );
    }

    // -------------------------------------------------------------------------
    // 7. BACKUP CODES: GENERATE & VERIFY (SINGLE-USE HASHED)
    // -------------------------------------------------------------------------
    if (action === 'backup-codes/generate') {
      // Must have active passkey and stepped-up session OR re-verify password
      const { data: activeCreds } = await supabaseAdmin
        .from('webauthn_credentials')
        .select('id')
        .eq('user_id', user.id)
        .eq('is_active', true);

      if (!activeCreds || activeCreds.length === 0) {
        return jsonResponse(
          { success: false, error: 'ব্যাকআপ কোড তৈরি করতে আগে একটি পাসকি যুক্ত করুন।' },
          400,
          corsHeaders
        );
      }

      const reauth = await verifyPasswordOrOtp({
        supabaseUrl,
        supabaseAnonKey,
        email: String(user.email || ''),
        password: body?.password,
        otpCode: body?.otpCode,
        requireBoth: false,
      });
      if (!reauth.ok) {
        return jsonResponse({ success: false, error: reauth.error }, 403, corsHeaders);
      }

      const plaintextCodes = generateBackupCodeStrings(8);
      const hashedRows = await Promise.all(
        plaintextCodes.map(async (code) => ({
          user_id: user.id,
          code_hash: await sha256Hex(`${user.id}:${code.replace(/[^A-Z0-9]/gi, '').toUpperCase()}`),
        }))
      );

      // Delete old unused codes and insert fresh set
      await supabaseAdmin
        .from('passkey_backup_codes')
        .delete()
        .eq('user_id', user.id)
        .is('used_at', null);

      const { error: insErr } = await supabaseAdmin.from('passkey_backup_codes').insert(hashedRows);
      if (insErr) throw new Error(insErr.message || 'ব্যাকআপ কোড তৈরি করা যায়নি।');

      await supabaseAdmin.from('passkey_security_audit').insert({
        user_id: user.id,
        event_type: 'backup_codes_generated',
        session_id: sessionId,
        details: { count: plaintextCodes.length },
      });

      return jsonResponse({ success: true, codes: plaintextCodes }, 200, corsHeaders);
    }

    if (action === 'backup-codes/verify') {
      const normalized = sanitizeText(body?.code, 32).replace(/[^A-Z0-9]/gi, '').toUpperCase();
      if (normalized.length < 8) {
        return jsonResponse({ success: false, error: 'সঠিক ৮ সংখ্যার ব্যাকআপ কোড লিখুন।' }, 400, corsHeaders);
      }

      const candidateHash = await sha256Hex(`${user.id}:${normalized}`);
      const nowIso = new Date().toISOString();

      const { data: matched } = await supabaseAdmin
        .from('passkey_backup_codes')
        .update({ used_at: nowIso })
        .eq('user_id', user.id)
        .eq('code_hash', candidateHash)
        .is('used_at', null)
        .select('id')
        .maybeSingle();

      if (!matched?.id) {
        return jsonResponse(
          { success: false, error: 'ব্যাকআপ কোডটি সঠিক নয় বা ইতোমধ্যে ব্যবহৃত হয়েছে।' },
          403,
          corsHeaders
        );
      }

      await Promise.all([
        supabaseAdmin.from('passkey_step_up').insert({
          user_id: user.id,
          session_id: sessionId,
          purpose: 'backup_login',
          verified_at: nowIso,
          expires_at: new Date(Date.now() + LOGIN_STEP_UP_TTL_MS).toISOString(),
        }),
        supabaseAdmin.from('passkey_security_audit').insert({
          user_id: user.id,
          event_type: 'backup_code_login_used',
          session_id: sessionId,
        }),
      ]);

      return jsonResponse({ success: true }, 200, corsHeaders);
    }

    // -------------------------------------------------------------------------
    // 8. REVOKE SPECIFIC PASSKEY (MULTI-PASSKEY MANAGEMENT)
    // -------------------------------------------------------------------------
    if (action === 'credentials/revoke') {
      const targetId = sanitizeText(body?.credentialDbId || body?.id, 80);
      if (!targetId) {
        return jsonResponse({ success: false, error: 'ক্রেডেনশিয়াল আইডি প্রয়োজন।' }, 400, corsHeaders);
      }

      const reauth = await verifyPasswordOrOtp({
        supabaseUrl,
        supabaseAnonKey,
        email: String(user.email || ''),
        password: body?.password,
        otpCode: body?.otpCode,
        requireBoth: false,
      });
      if (!reauth.ok) {
        return jsonResponse({ success: false, error: reauth.error }, 403, corsHeaders);
      }

      const nowIso = new Date().toISOString();
      const { data: revoked } = await supabaseAdmin
        .from('webauthn_credentials')
        .update({ is_active: false, revoked_at: nowIso })
        .eq('id', targetId)
        .eq('user_id', user.id)
        .eq('is_active', true)
        .select('id, credential_id')
        .maybeSingle();

      if (!revoked?.id) {
        return jsonResponse({ success: false, error: 'পাসকি পাওয়া যায়নি বা ইতোমধ্যে বাতিল।' }, 404, corsHeaders);
      }

      const { data: remaining } = await supabaseAdmin
        .from('webauthn_credentials')
        .select('id')
        .eq('user_id', user.id)
        .eq('is_active', true);

      if (!remaining || remaining.length === 0) {
        await Promise.all([
          syncPasskeyEnabledState(supabaseAdmin, user, false),
          supabaseAdmin
            .from('passkey_step_up')
            .update({ consumed_at: nowIso })
            .eq('user_id', user.id)
            .is('consumed_at', null),
        ]);
      }

      await supabaseAdmin.from('passkey_security_audit').insert({
        user_id: user.id,
        event_type: 'passkey_revoked',
        session_id: sessionId,
        credential_id: revoked.credential_id,
      });

      return jsonResponse(
        { success: true, hasActivePasskeys: Boolean(remaining && remaining.length > 0) },
        200,
        corsHeaders
      );
    }

    // -------------------------------------------------------------------------
    // 9. OPTIONAL SECURITY SECTION: PASSKEY ON / OFF TOGGLE
    // OFF requires password + email OTP, revokes step-up, writes audit
    // ON requires at least one registered active passkey first
    // -------------------------------------------------------------------------
    if (action === 'toggle') {
      const enabled = Boolean(body?.enabled);

      if (enabled) {
        const { data: activeCreds } = await supabaseAdmin
          .from('webauthn_credentials')
          .select('id')
          .eq('user_id', user.id)
          .eq('is_active', true);

        if (!activeCreds || activeCreds.length === 0) {
          return jsonResponse(
            {
              success: false,
              requiresRegistration: true,
              error: 'পাসকি চালু করতে প্রথমে একটি ডিভাইস পাসকি নিবন্ধন করুন।',
            },
            400,
            corsHeaders
          );
        }

        await Promise.all([
          syncPasskeyEnabledState(supabaseAdmin, user, true),
          supabaseAdmin.from('passkey_security_audit').insert({
            user_id: user.id,
            event_type: 'passkey_toggled_on',
            session_id: sessionId,
          }),
        ]);

        return jsonResponse({ success: true, passkeyEnabled: true }, 200, corsHeaders);
      }

      // Turning OFF: MUST require BOTH password + email OTP
      const reauth = await verifyPasswordOrOtp({
        supabaseUrl,
        supabaseAnonKey,
        email: String(user.email || ''),
        password: body?.password,
        otpCode: body?.otpCode,
        requireBoth: true,
      });
      if (!reauth.ok) {
        return jsonResponse({ success: false, error: reauth.error }, 403, corsHeaders);
      }

      const nowIso = new Date().toISOString();
      await Promise.all([
        supabaseAdmin
          .from('webauthn_credentials')
          .update({ is_active: false, revoked_at: nowIso })
          .eq('user_id', user.id)
          .eq('is_active', true),
        supabaseAdmin
          .from('passkey_step_up')
          .update({ consumed_at: nowIso })
          .eq('user_id', user.id)
          .is('consumed_at', null),
        syncPasskeyEnabledState(supabaseAdmin, user, false),
        supabaseAdmin.from('passkey_security_audit').insert({
          user_id: user.id,
          event_type: 'passkey_toggled_off',
          session_id: sessionId,
        }),
      ]);

      return jsonResponse({ success: true, passkeyEnabled: false }, 200, corsHeaders);
    }

    // -------------------------------------------------------------------------
    // 10. LOST-DEVICE RECOVERY (password + email OTP + cooling + session revoke + notice)
    // -------------------------------------------------------------------------
    if (action === 'recovery/request') {
      const reauth = await verifyPasswordOrOtp({
        supabaseUrl,
        supabaseAnonKey,
        email: String(user.email || ''),
        password: body?.password,
        otpCode: body?.otpCode,
        requireBoth: true,
      });
      if (!reauth.ok) {
        return jsonResponse({ success: false, error: reauth.error }, 403, corsHeaders);
      }

      const now = new Date();
      const coolingUntil = new Date(now.getTime() + RECOVERY_COOLING_HOURS * 60 * 60 * 1000);

      // Cancel previous pending recovery requests and create fresh one
      await supabaseAdmin
        .from('passkey_recovery_requests')
        .update({ status: 'cancelled' })
        .eq('user_id', user.id)
        .eq('status', 'pending');

      const { data: recRow, error: recErr } = await supabaseAdmin
        .from('passkey_recovery_requests')
        .insert({
          user_id: user.id,
          status: 'pending',
          cooling_until: coolingUntil.toISOString(),
        })
        .select('id, status, cooling_until, created_at')
        .single();

      if (recErr) throw new Error(recErr.message || 'রিকভারি অনুরোধ তৈরি করা যায়নি।');

      // Revoke all step-up records & sign out all sessions globally
      await Promise.all([
        supabaseAdmin
          .from('passkey_step_up')
          .update({ consumed_at: now.toISOString() })
          .eq('user_id', user.id)
          .is('consumed_at', null),
        supabaseAdmin.from('passkey_security_audit').insert({
          user_id: user.id,
          event_type: 'lost_device_recovery_requested',
          session_id: sessionId,
          details: { cooling_until: coolingUntil.toISOString() },
        }),
      ]);

      // Best-effort security notification record
      try {
        await supabaseAdmin.from('notifications').insert({
          user_id: user.id,
          title: 'নিরাপত্তা সতর্কতা: পাসকি রিকভারি অনুরোধ',
          message: `আপনার অ্যাকাউন্ট থেকে পাসকি রিকভারি শুরু হয়েছে এবং সকল সেশন লগআউট করা হয়েছে। ${RECOVERY_COOLING_HOURS} ঘণ্টা পর পাসকি রিসেট সম্পন্ন হবে। আপনি না করে থাকলে এখনই পাসওয়ার্ড পরিবর্তন করুন।`,
          type: 'security',
          is_read: false,
        });
      } catch {
        // notifications schema optional
      }

      // Revoke active auth sessions
      try {
        await supabaseAdmin.auth.admin.signOut(user.id, 'global');
      } catch {
        // Continue cleanly
      }

      return jsonResponse({ success: true, recovery: recRow }, 200, corsHeaders);
    }

    if (action === 'recovery/complete') {
      const reauth = await verifyPasswordOrOtp({
        supabaseUrl,
        supabaseAnonKey,
        email: String(user.email || ''),
        password: body?.password,
        otpCode: body?.otpCode,
        requireBoth: true,
      });
      if (!reauth.ok) {
        return jsonResponse({ success: false, error: reauth.error }, 403, corsHeaders);
      }

      const { data: pending } = await supabaseAdmin
        .from('passkey_recovery_requests')
        .select('id, cooling_until')
        .eq('user_id', user.id)
        .eq('status', 'pending')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!pending?.id) {
        return jsonResponse(
          { success: false, error: 'কোনো চলমান পাসকি রিকভারি অনুরোধ পাওয়া যায়নি।' },
          404,
          corsHeaders
        );
      }

      const now = new Date();
      if (new Date(pending.cooling_until).getTime() > now.getTime()) {
        return jsonResponse(
          {
            success: false,
            coolingUntil: pending.cooling_until,
            error: 'কুলিং সময় এখনো শেষ হয়নি। অনুগ্রহ করে নির্ধারিত সময় পর্যন্ত অপেক্ষা করুন।',
          },
          423,
          corsHeaders
        );
      }

      const nowIso = now.toISOString();
      await Promise.all([
        supabaseAdmin
          .from('webauthn_credentials')
          .update({ is_active: false, revoked_at: nowIso })
          .eq('user_id', user.id)
          .eq('is_active', true),
        supabaseAdmin
          .from('passkey_step_up')
          .update({ consumed_at: nowIso })
          .eq('user_id', user.id)
          .is('consumed_at', null),
        syncPasskeyEnabledState(supabaseAdmin, user, false),
        supabaseAdmin
          .from('passkey_recovery_requests')
          .update({ status: 'completed', completed_at: nowIso })
          .eq('id', pending.id),
        supabaseAdmin.from('passkey_security_audit').insert({
          user_id: user.id,
          event_type: 'lost_device_recovery_completed',
          session_id: sessionId,
        }),
      ]);

      return jsonResponse({ success: true }, 200, corsHeaders);
    }

    return jsonResponse({ success: false, error: `Unknown WebAuthn action: ${action}` }, 404, corsHeaders);
  } catch (err: any) {
    console.error('[EdgeWebAuthn] Error:', err);
    return jsonResponse(
      { success: false, error: err?.message || 'পাসকি সার্ভারে সমস্যা হয়েছে।' },
      500,
      corsHeaders
    );
  }
});
