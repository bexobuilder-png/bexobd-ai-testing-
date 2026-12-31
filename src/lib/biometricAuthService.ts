import {
  startRegistration,
  startAuthentication,
  browserSupportsWebAuthn,
  platformAuthenticatorIsAvailable,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser';
import { supabase, supabaseUrl, supabaseAnonKey } from './supabase';
import { notifyChangeEvent } from './changeNotificationService';

export const WEBAUTHN_RP_ID = 'bexobd.online';
export const WEBAUTHN_RP_NAME = 'BexoBD';
export const WEBAUTHN_EXPECTED_ORIGIN = 'https://www.bexobd.online';

export interface BiometricCredential {
  id: string;
  credential_id: string;
  device_name: string;
  device_type?: string;
  backed_up?: boolean;
  transports?: string[];
  created_at: string;
  last_used_at?: string | null;
  is_active: boolean;
}

export interface PasskeyRecoveryRequest {
  id: string;
  status: string;
  cooling_until: string;
  created_at: string;
}

export interface PasskeyStatusSnapshot {
  hasActivePasskeys: boolean;
  passkeyEnabled: boolean;
  stepUpVerified: boolean;
  sessionId: string | null;
  credentials: BiometricCredential[];
  backupCodesRemaining: number;
  recoveryRequest: PasskeyRecoveryRequest | null;
}

/**
 * Passkey is ALWAYS default OFF.
 * Gate is required ONLY when the server explicitly confirms BOTH:
 * 1. At least one active enrolled credential exists, AND
 * 2. The user explicitly enabled passkeys in Security Settings.
 */
export function isPasskeyGateRequired(snapshot?: PasskeyStatusSnapshot | null): boolean {
  if (!snapshot || typeof snapshot !== 'object') return false;
  return (
    snapshot.hasActivePasskeys === true &&
    snapshot.passkeyEnabled === true &&
    Array.isArray(snapshot.credentials) &&
    snapshot.credentials.length > 0
  );
}

export interface ReauthProof {
  password?: string;
  otpCode?: string;
}

export interface WithdrawalAuthContext {
  payoutAccountId: string;
  amount: number;
  method: string;
}

const LEGACY_BIOMETRIC_PREFIX = 'bexo_biometric_cred_';

export function clearLegacyBiometricStorage(userId?: string): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  try {
    if (userId) {
      localStorage.removeItem(`${LEGACY_BIOMETRIC_PREFIX}${userId}`);
    }
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (k && k.startsWith(LEGACY_BIOMETRIC_PREFIX)) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach((k) => localStorage.removeItem(k));
  } catch {
    // Ignore storage cleanup errors
  }
}

export function extractSessionIdFromJwt(token?: string | null, fallbackUserId = ''): string {
  if (!token) return fallbackUserId;
  try {
    const parts = token.split('.');
    if (parts.length < 2) return fallbackUserId;
    const b64u = parts[1];
    const b64 = b64u.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64u.length % 4)) % 4);
    const decoded = atob(b64);
    const payload = JSON.parse(decoded) as { session_id?: string };
    if (typeof payload?.session_id === 'string' && payload.session_id.trim()) {
      return payload.session_id.trim();
    }
  } catch {
    // Ignore decode error
  }
  return fallbackUserId;
}

export function mapWebAuthnError(err: any, context: 'register' | 'authenticate' = 'authenticate'): Error {
  const name = String(err?.name || '');
  const code = String(err?.code || '');
  const msg = String(err?.message || '');
  const lower = msg.toLowerCase();

  if (
    lower.includes('publickey-credentials') ||
    lower.includes('permissions policy') ||
    lower.includes('feature is not enabled')
  ) {
    return new Error(
      'ব্রাউজারের Permissions Policy-তে পাসকি (WebAuthn) অনুমতি সক্রিয় নেই। অনুগ্রহ করে https://www.bexobd.online ঠিকানায় ব্যবহার করুন।'
    );
  }

  if (
    name === 'InvalidStateError' ||
    code === 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED' ||
    lower.includes('already registered') ||
    lower.includes('previously registered')
  ) {
    return new Error('এই ডিভাইসের পাসকি ইতোমধ্যে এই অ্যাকাউন্টে নিবন্ধিত রয়েছে।');
  }

  if (
    name === 'NotAllowedError' ||
    code === 'ERROR_CEREMONY_ABORTED' ||
    code === 'ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY' ||
    lower.includes('timed out') ||
    lower.includes('not allowed') ||
    lower.includes('cancel')
  ) {
    if (lower.includes('transient') || lower.includes('user gesture') || lower.includes('activation')) {
      return new Error('ব্রাউজার সিকিউরিটি প্রম্পট দেখানো যায়নি। সরাসরি বাটনে ট্যাপ করে আবার চেষ্টা করুন।');
    }
    return new Error(
      context === 'register'
        ? 'পাসকি নিবন্ধন বাতিল করা হয়েছে বা সময় শেষ হয়ে গেছে।'
        : 'পাসকি যাচাইকরণ বাতিল করা হয়েছে বা সময় শেষ হয়ে গেছে। অনুগ্রহ করে আবার চেষ্টা করুন।'
    );
  }

  if (name === 'SecurityError' || lower.includes('relying party') || lower.includes('origin')) {
    return new Error('ডোমেইন বা সিকিউরিটি অরিজিন মেলেনি। শুধুমাত্র https://www.bexobd.online থেকে পাসকি ব্যবহার করুন।');
  }

  if (name === 'AbortError' || lower.includes('aborted')) {
    return new Error('পাসকি অনুরোধ বাতিল হয়েছে। আবার চেষ্টা করুন।');
  }

  if (name === 'NotSupportedError' || lower.includes('not supported') || lower.includes('no authenticator')) {
    return new Error('আপনার এই ডিভাইস বা ব্রাউজারে পাসকি (WebAuthn) সাপোর্ট নেই।');
  }

  if (name === 'ConstraintError' || lower.includes('constraint')) {
    return new Error(
      'এই ডিভাইসে পাসকি যাচাইকরণের শর্ত পূরণ হয়নি। Microsoft Edge বা Windows Hello-তে পিন/বায়োমেট্রিক স্ক্রিনলক চালু আছে কিনা যাচাই করে আবার চেষ্টা করুন।'
    );
  }

  if (name === 'TypeError') {
    return new Error(
      'ব্রাউজারে পাসকি অপশন প্রস্তুত করতে সমস্যা হয়েছে। অনুগ্রহ করে https://www.bexobd.online ঠিকানায় পেজ রিফ্রেশ করে আবার চেষ্টা করুন।'
    );
  }

  if (name === 'UnknownError') {
    return new Error('ডিভাইস অথেন্টিকেটরে অজানা ত্রুটি হয়েছে। স্ক্রিনলক চালু আছে কিনা যাচাই করে আবার চেষ্টা করুন।');
  }

  return new Error(msg || 'পাসকি যাচাইকরণ সম্পন্ন করা যায়নি।');
}

function getDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'WebAuthn Passkey';
  const ua = navigator.userAgent || '';
  if (/Android/i.test(ua)) return 'Android Passkey';
  if (/iPhone|iPad/i.test(ua)) return 'Apple FaceID / TouchID';
  if (/Macintosh/i.test(ua)) return 'macOS Passkey';
  if (/Windows/i.test(ua)) {
    return /Edg\//i.test(ua) ? 'Windows Hello Passkey (Edge)' : 'Windows Hello Passkey';
  }
  return 'Device Passkey';
}

function isWebAuthnPermittedByPolicy(
  feature: 'publickey-credentials-get' | 'publickey-credentials-create'
): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const docAny = document as any;
    const policy = docAny.permissionsPolicy || docAny.featurePolicy;
    if (policy && typeof policy.allowsFeature === 'function') {
      return Boolean(policy.allowsFeature(feature));
    }
  } catch {
    // Ignore inspection errors
  }
  return true;
}

async function getAccessToken(explicitToken?: string): Promise<string> {
  if (explicitToken) return explicitToken;
  const { data } = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  if (!token) {
    throw new Error('আপনার লগইন সেশন পাওয়া যায়নি। অনুগ্রহ করে আবার লগইন করুন।');
  }
  return token;
}

async function callWebAuthnEdge<T = Record<string, any>>(
  action: string,
  payload: Record<string, any> = {},
  explicitAccessToken?: string
): Promise<T> {
  const token = await getAccessToken(explicitAccessToken);
  const endpoint = `${supabaseUrl.replace(/\/+$/, '')}/functions/v1/webauthn`;

  const timeoutMs = action === 'status' ? 8_000 : 25_000;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = controller
    ? setTimeout(() => {
        try {
          controller.abort();
        } catch {
          // ignore abort error
        }
      }, timeoutMs)
    : null;

  let res: Response;
  try {
    res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: supabaseAnonKey,
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ action, ...payload }),
      ...(controller ? { signal: controller.signal } : {}),
    });
  } catch {
    throw new Error('নিরাপত্তা সার্ভারের সাথে সংযোগ করা যায়নি। ইন্টারনেট সংযোগ যাচাই করে আবার চেষ্টা করুন।');
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }

  const json = (await res.json().catch(() => ({}))) as Record<string, any>;
  if (!res.ok || json?.success === false) {
    const err = new Error(
      typeof json?.error === 'string' && json.error.trim()
        ? json.error
        : `পাসকি সার্ভার ত্রুটি (HTTP ${res.status})`
    ) as Error & { status?: number; payload?: Record<string, any> };
    err.status = res.status;
    err.payload = json;
    throw err;
  }

  return json as T;
}

export const biometricAuthService = {
  async isBiometricAvailable(): Promise<boolean> {
    if (typeof window === 'undefined') return false;
    if (!browserSupportsWebAuthn() || !window.PublicKeyCredential) return false;
    if (
      !isWebAuthnPermittedByPolicy('publickey-credentials-get') ||
      !isWebAuthnPermittedByPolicy('publickey-credentials-create')
    ) {
      return false;
    }
    try {
      const avail = await platformAuthenticatorIsAvailable();
      return Boolean(avail) || true;
    } catch {
      return true;
    }
  },

  async getStatus(explicitAccessToken?: string): Promise<PasskeyStatusSnapshot> {
    const data = await callWebAuthnEdge<any>('status', {}, explicitAccessToken);
    const credentials = Array.isArray(data?.credentials) ? data.credentials : [];
    const hasActivePasskeys = data?.hasActivePasskeys === true && credentials.length > 0;
    const passkeyEnabled = hasActivePasskeys && data?.passkeyEnabled === true;
    const stepUpVerified = !passkeyEnabled || data?.stepUpVerified === true;
    return {
      hasActivePasskeys,
      passkeyEnabled,
      stepUpVerified,
      sessionId: typeof data?.sessionId === 'string' ? data.sessionId : null,
      credentials,
      backupCodesRemaining: Number(data?.backupCodesRemaining ?? 0),
      recoveryRequest: data?.recoveryRequest || null,
    };
  },

  async sendReauthOtp(): Promise<void> {
    await callWebAuthnEdge('send-reauth-otp');
  },

  async fetchRegistrationOptions(
    reauth: ReauthProof
  ): Promise<PublicKeyCredentialCreationOptionsJSON> {
    const available = await this.isBiometricAvailable();
    if (!available) {
      throw new Error('আপনার ডিভাইস বা ব্রাউজারে পাসকি (WebAuthn) সাপোর্ট চালু নেই।');
    }

    const optRes = await callWebAuthnEdge<{ options: PublicKeyCredentialCreationOptionsJSON }>(
      'registration/options',
      {
        password: reauth.password || undefined,
        otpCode: reauth.otpCode || undefined,
      }
    );

    if (!optRes?.options?.challenge) {
      throw new Error('সার্ভার থেকে রেজিস্ট্রেশন চ্যালেঞ্জ পাওয়া যায়নি।');
    }
    return optRes.options;
  },

  async registerWithOptions(
    optionsJSON: PublicKeyCredentialCreationOptionsJSON,
    customDeviceName?: string
  ): Promise<BiometricCredential> {
    let attestation;
    try {
      // Called synchronously on tap gesture before awaiting network verify
      attestation = await startRegistration({ optionsJSON });
    } catch (err: any) {
      throw mapWebAuthnError(err, 'register');
    }

    const resolvedName = customDeviceName?.trim() || getDeviceLabel();
    const verifyRes = await callWebAuthnEdge<{ credential: BiometricCredential }>('registration/verify', {
      response: attestation,
      deviceName: resolvedName,
    });

    clearLegacyBiometricStorage();
    void notifyChangeEvent({
      eventType: 'passkey_changed',
      metadata: { action: 'added', deviceName: verifyRes?.credential?.device_name || resolvedName },
    });
    return verifyRes.credential;
  },

  async registerPasskey(reauth: ReauthProof, customDeviceName?: string): Promise<BiometricCredential> {
    const options = await this.fetchRegistrationOptions(reauth);
    return this.registerWithOptions(options, customDeviceName);
  },

  async fetchAuthenticationOptions(
    purpose: 'login' | 'withdrawal' | 'security_toggle',
    withdrawalContext?: WithdrawalAuthContext,
    explicitAccessToken?: string
  ): Promise<PublicKeyCredentialRequestOptionsJSON> {
    const payload: Record<string, any> = { purpose };
    if (purpose === 'withdrawal' && withdrawalContext) {
      payload.payoutAccountId = withdrawalContext.payoutAccountId;
      payload.amount = withdrawalContext.amount;
      payload.method = withdrawalContext.method;
    }

    const res = await callWebAuthnEdge<{ options: PublicKeyCredentialRequestOptionsJSON }>(
      'authentication/options',
      payload,
      explicitAccessToken
    );

    if (!res?.options?.challenge) {
      throw new Error('সার্ভার থেকে পাসকি যাচাই চ্যালেঞ্জ পাওয়া যায়নি।');
    }
    return res.options;
  },

  /**
   * Invoke navigator.credentials.get synchronously inside the user's tap gesture
   * using pre-fetched server options, then verify the signature on the server.
   */
  async authenticateWithOptions(
    options: PublicKeyCredentialRequestOptionsJSON,
    purpose: 'login' | 'withdrawal' | 'security_toggle',
    withdrawalContext?: WithdrawalAuthContext,
    explicitAccessToken?: string
  ): Promise<{ authorizationId?: string }> {
    let assertion;
    try {
      // Called immediately without awaiting network first so mobile Chrome/Brave keeps user activation
      assertion = await startAuthentication({ optionsJSON: options });
    } catch (err: any) {
      throw mapWebAuthnError(err, 'authenticate');
    }

    const payload: Record<string, any> = {
      purpose,
      response: assertion,
    };
    if (purpose === 'withdrawal' && withdrawalContext) {
      payload.payoutAccountId = withdrawalContext.payoutAccountId;
      payload.amount = withdrawalContext.amount;
      payload.method = withdrawalContext.method;
    }

    const verifyRes = await callWebAuthnEdge<{ authorizationId?: string }>(
      'authentication/verify',
      payload,
      explicitAccessToken
    );
    return {
      authorizationId: verifyRes?.authorizationId,
    };
  },

  async authenticatePasskey(
    purpose: 'login' | 'withdrawal' | 'security_toggle',
    withdrawalContext?: WithdrawalAuthContext,
    explicitAccessToken?: string
  ): Promise<{ authorizationId?: string }> {
    const options = await this.fetchAuthenticationOptions(purpose, withdrawalContext, explicitAccessToken);
    return this.authenticateWithOptions(options, purpose, withdrawalContext, explicitAccessToken);
  },

  async generateBackupCodes(reauth: ReauthProof): Promise<string[]> {
    const res = await callWebAuthnEdge<{ codes: string[] }>('backup-codes/generate', {
      password: reauth.password || undefined,
      otpCode: reauth.otpCode || undefined,
    });
    void notifyChangeEvent({
      eventType: 'passkey_changed',
      metadata: { action: 'backup_codes_generated' },
    });
    return Array.isArray(res?.codes) ? res.codes : [];
  },

  async verifyBackupCode(code: string, explicitAccessToken?: string): Promise<void> {
    await callWebAuthnEdge('backup-codes/verify', { code }, explicitAccessToken);
  },

  async revokePasskey(credentialDbId: string, reauth: ReauthProof): Promise<{ hasActivePasskeys: boolean }> {
    const res = await callWebAuthnEdge<{ hasActivePasskeys: boolean }>('credentials/revoke', {
      credentialDbId,
      password: reauth.password || undefined,
      otpCode: reauth.otpCode || undefined,
    });
    void notifyChangeEvent({
      eventType: 'passkey_changed',
      metadata: { action: 'removed' },
    });
    return { hasActivePasskeys: Boolean(res?.hasActivePasskeys) };
  },

  async togglePasskey(enabled: boolean, reauth?: ReauthProof): Promise<{ passkeyEnabled: boolean }> {
    const res = await callWebAuthnEdge<{ passkeyEnabled: boolean }>('toggle', {
      enabled,
      password: reauth?.password || undefined,
      otpCode: reauth?.otpCode || undefined,
    });
    void notifyChangeEvent({
      eventType: 'passkey_changed',
      metadata: { action: res?.passkeyEnabled ? 'enabled' : 'disabled' },
    });
    return { passkeyEnabled: Boolean(res?.passkeyEnabled) };
  },

  async requestLostDeviceRecovery(reauth: { password: string; otpCode: string }): Promise<PasskeyRecoveryRequest> {
    const res = await callWebAuthnEdge<{ recovery: PasskeyRecoveryRequest }>('recovery/request', {
      password: reauth.password,
      otpCode: reauth.otpCode,
    });
    void notifyChangeEvent({
      eventType: 'passkey_changed',
      metadata: { action: 'recovery_requested' },
    });
    return res.recovery;
  },

  async completeLostDeviceRecovery(reauth: { password: string; otpCode: string }): Promise<void> {
    await callWebAuthnEdge('recovery/complete', {
      password: reauth.password,
      otpCode: reauth.otpCode,
    });
    void notifyChangeEvent({
      eventType: 'passkey_changed',
      metadata: { action: 'recovery_completed' },
    });
  },
};
