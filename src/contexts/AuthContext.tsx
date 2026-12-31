import React, { createContext, useContext, useEffect, useState } from 'react';
import { Session, User } from '@supabase/supabase-js';
import { supabase, supabaseUrl } from '../lib/supabase';
import { ADMIN_PRIMARY_EMAIL, isAuthorizedAdminEmail, normalizeUserRole } from '../lib/authUtils';
import { queryClient, QUERY_KEYS, dedupeInFlight } from '../lib/queryClient';
import { getPushPermissionState, syncWebPushSubscription, unsubscribeWebPush } from '../lib/webPushService';
import { clearFavoriteState } from '../lib/favoriteProductsService';
import { logActivity, clearActivityLoginMarker } from '../lib/activityLogService';
import {
  biometricAuthService,
  clearLegacyBiometricStorage,
  extractSessionIdFromJwt,
  isPasskeyGateRequired,
  type PasskeyStatusSnapshot,
} from '../lib/biometricAuthService';

// Guaranteed 19 columns existing on public.profiles before migration
export const PUBLIC_PROFILES_CORE_COLUMNS = [
  'id',
  'email',
  'personal_name',
  'business_name',
  'mobile_number',
  'whatsapp_number',
  'district',
  'address',
  'avatar_url',
  'role',
  'profile_completed',
  'created_at',
  'updated_at',
  'account_status',
  'wallet_balance',
  'referred_by_code',
  'referral_code',
  'order_count',
  'is_seller',
].join(', ');

// Full 24 columns existing on public.profiles after the idempotent column migration
export const PUBLIC_PROFILES_COLUMNS = [
  PUBLIC_PROFILES_CORE_COLUMNS,
  'thana',
  'union_area',
  'seller_code',
  'account_type',
  'notification_preferences',
].join(', ');

export function isMissingColumnError(error: any): boolean {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    (msg.includes('column') && msg.includes('does not exist')) ||
    msg.includes('could not find the')
  );
}

// Define the profile interface matching our database schema
export interface Profile {
  id: string;
  email: string;
  personal_name: string;
  business_name: string;
  mobile_number: string;
  whatsapp_number?: string;
  district?: string;
  thana?: string;
  union_area?: string;
  address?: string;
  avatar_url?: string;
  role: string;
  seller_code?: string;
  account_type?: string;
  notification_preferences?: Record<string, any>;
  account_status?: string;
  verification_status?: 'verified' | 'unverified';
  profile_completed: boolean;
  profile_fetch_error?: boolean;
  is_network_offline?: boolean;
  referral_code?: string;
  referred_by_code?: string;
  facebook_page?: string;
  facebook_url?: string;
  business_description?: string;
  order_count?: number;
  is_seller?: boolean;
  shop_name?: string;
  phone?: string;
  created_at?: string;
  updated_at?: string;
}

export type PasskeyAuthStatus =
  | 'idle'
  | 'checking'
  | 'not_required'
  | 'pending_passkey'
  | 'verified';

interface AuthContextType {
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  loading: boolean;
  passkeyStatus: PasskeyAuthStatus;
  passkeySnapshot: PasskeyStatusSnapshot | null;
  passkeyCheckError: string;
  recheckPasskeyStatus: () => Promise<PasskeyAuthStatus>;
  refreshProfile: (force?: boolean) => Promise<void>;
  signOut: () => Promise<void>;
  updateProfileState: (updated: Partial<Profile>) => void;
}

const AuthContext = createContext<AuthContextType>({} as AuthContextType);

function cleanField(val?: string | null): string {
  if (!val) return '';
  return String(val).trim();
}

export function extractOAuthAvatarUrl(meta: Record<string, any>, existingAvatar?: string | null): string | undefined {
  if (existingAvatar && typeof existingAvatar === 'string' && existingAvatar.trim()) {
    return existingAvatar.trim();
  }
  if (typeof meta?.avatar_url === 'string' && meta.avatar_url.trim()) {
    return meta.avatar_url.trim();
  }
  if (typeof meta?.picture === 'string' && meta.picture.trim()) {
    return meta.picture.trim();
  }
  if (typeof meta?.picture?.data?.url === 'string' && meta.picture.data.url.trim()) {
    return meta.picture.data.url.trim();
  }
  return undefined;
}

export function extractOAuthName(meta: Record<string, any>, existingName?: string | null): string {
  return (
    cleanField(existingName) ||
    cleanField(meta?.personal_name) ||
    cleanField(meta?.full_name) ||
    cleanField(meta?.name) ||
    cleanField([meta?.first_name, meta?.last_name].filter(Boolean).join(' ')) ||
    cleanField(meta?.user_name) ||
    ''
  );
}

/**
 * Safely ensures a public.profiles row exists for the authenticated user.
 * Uses ON CONFLICT (id) DO NOTHING (ignoreDuplicates: true) so existing profile data,
 * roles, statuses, and profile_completed flags are never overwritten on login.
 */
export async function ensureUserProfile(sessionUser: User | null | undefined): Promise<void> {
  if (!sessionUser?.id) return;
  const meta = (sessionUser.user_metadata || {}) as Record<string, any>;
  const emailClean = (sessionUser.email || meta?.email || '').toLowerCase().trim();
  const isStrictAdmin = isAuthorizedAdminEmail(emailClean);
  const resolvedName = extractOAuthName(meta);
  const resolvedMobile =
    cleanField(meta?.mobile_number) ||
    cleanField(meta?.phone) ||
    cleanField(sessionUser.phone) ||
    '';

  const insertRow: Record<string, any> = {
    id: sessionUser.id,
    email: emailClean,
    personal_name: resolvedName,
    business_name: cleanField(meta?.business_name) || '',
    mobile_number: resolvedMobile,
    avatar_url: extractOAuthAvatarUrl(meta) || null,
    role: isStrictAdmin ? 'admin' : 'reseller',
    account_status: 'active',
    profile_completed: isStrictAdmin ? true : false,
  };

  try {
    await dedupeInFlight(`ensure_profile_${sessionUser.id}`, async () => {
      const { error } = await supabase
        .from('profiles')
        .upsert(insertRow, { onConflict: 'id', ignoreDuplicates: true });
      if (error) {
        console.warn('Notice: ensureUserProfile upsert skipped:', error.message);
      }
      return null;
    });
  } catch (err) {
    console.warn('Notice: ensureUserProfile failed:', err);
  }
}

function clearPrivateUserQueryCaches(): void {
  queryClient.removeQueries({ queryKey: ['auth', 'profile'] });
  queryClient.removeQueries({ queryKey: QUERY_KEYS.sellerProfile });
  queryClient.removeQueries({ queryKey: ['dashboard', 'wallet_balance'] });
  queryClient.removeQueries({ queryKey: ['dashboard', 'favorite_ids'] });
  queryClient.removeQueries({ queryKey: ['dashboard', 'notifications'] });
  queryClient.removeQueries({ queryKey: ['dashboard', 'support_tickets'] });
}

function readInitialCachedAuth(): {
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  hasReadyCache: boolean;
} {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return { session: null, user: null, profile: null, hasReadyCache: false };
  }
  try {
    const search = window.location.search || '';
    const hash = window.location.hash || '';
    if (
      hash.includes('access_token=') ||
      search.includes('code=') ||
      search.includes('error=') ||
      hash.includes('error=')
    ) {
      return { session: null, user: null, profile: null, hasReadyCache: false };
    }

    const projectRef = new URL(supabaseUrl).hostname.split('.')[0];
    const storageKey = `sb-${projectRef}-auth-token`;
    const rawSession = localStorage.getItem(storageKey);
    if (!rawSession) {
      return { session: null, user: null, profile: null, hasReadyCache: false };
    }

    const parsedSession = JSON.parse(rawSession) as Session;
    const cachedUser = parsedSession?.user ?? null;
    if (!parsedSession?.access_token || !cachedUser?.id) {
      return { session: null, user: null, profile: null, hasReadyCache: false };
    }

    const expiresAtMs =
      typeof parsedSession.expires_at === 'number' ? parsedSession.expires_at * 1000 : null;
    if (!parsedSession.refresh_token && expiresAtMs !== null && expiresAtMs <= Date.now() - 60_000) {
      return { session: null, user: null, profile: null, hasReadyCache: false };
    }

    const perUserRaw = localStorage.getItem(`bexo_profile_${cachedUser.id}`);
    const v2Raw = localStorage.getItem('bexo_profile_cache_v2');
    const parsedProfile = (perUserRaw
      ? JSON.parse(perUserRaw)
      : v2Raw
      ? JSON.parse(v2Raw)
      : null) as Profile | null;

    if (parsedProfile && parsedProfile.id === cachedUser.id && parsedProfile.profile_completed) {
      return {
        session: parsedSession,
        user: cachedUser,
        profile: parsedProfile,
        hasReadyCache: true,
      };
    }

    const meta = (cachedUser.user_metadata || {}) as Record<string, any>;
    const emailLower = (cachedUser.email || meta?.email || parsedProfile?.email || '').toLowerCase().trim();
    const isStrictAdmin = isAuthorizedAdminEmail(emailLower);
    const resolvedName = extractOAuthName(meta, parsedProfile?.personal_name);
    const resolvedMobile =
      cleanField(parsedProfile?.mobile_number) ||
      cleanField(parsedProfile?.phone) ||
      cleanField(meta.mobile_number) ||
      cleanField(meta.phone) ||
      cleanField(cachedUser.phone) ||
      '';

    if (isStrictAdmin || (resolvedName && resolvedMobile)) {
      const syntheticProfile: Profile = {
        id: cachedUser.id,
        email: emailLower || (isStrictAdmin ? ADMIN_PRIMARY_EMAIL : ''),
        personal_name: resolvedName,
        business_name: cleanField(parsedProfile?.business_name) || cleanField(meta.business_name) || '',
        mobile_number: resolvedMobile,
        whatsapp_number: cleanField(parsedProfile?.whatsapp_number) || cleanField(meta.whatsapp_number) || resolvedMobile,
        district: cleanField(parsedProfile?.district) || cleanField(meta.district) || '',
        thana: cleanField(parsedProfile?.thana) || cleanField(meta.thana) || '',
        union_area: cleanField(parsedProfile?.union_area) || cleanField(meta.union_area) || '',
        address: cleanField(parsedProfile?.address) || cleanField(meta.address) || '',
        facebook_page: cleanField(parsedProfile?.facebook_page) || cleanField(meta.facebook_page) || '',
        facebook_url: cleanField(parsedProfile?.facebook_url) || cleanField(meta.facebook_url) || '',
        business_description:
          cleanField(parsedProfile?.business_description) || cleanField(meta.business_description) || '',
        avatar_url: extractOAuthAvatarUrl(meta, parsedProfile?.avatar_url),
        role: isStrictAdmin ? 'admin' : parsedProfile?.role || 'reseller',
        profile_completed: true,
        profile_fetch_error: false,
      };
      return {
        session: parsedSession,
        user: cachedUser,
        profile: syntheticProfile,
        hasReadyCache: true,
      };
    }

    return {
      session: parsedSession,
      user: cachedUser,
      profile: parsedProfile && parsedProfile.id === cachedUser.id ? parsedProfile : null,
      hasReadyCache: false,
    };
  } catch {
    return { session: null, user: null, profile: null, hasReadyCache: false };
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [initialAuth] = useState(readInitialCachedAuth);
  const [session, setSession] = useState<Session | null>(initialAuth.session);
  const [user, setUser] = useState<User | null>(initialAuth.user);
  const [profile, setProfile] = useState<Profile | null>(initialAuth.profile);
  const [loading, setLoading] = useState(!initialAuth.hasReadyCache);
  const [passkeyStatus, setPasskeyStatus] = useState<PasskeyAuthStatus>(
    initialAuth.session?.access_token ? 'checking' : 'idle'
  );
  const [passkeySnapshot, setPasskeySnapshot] = useState<PasskeyStatusSnapshot | null>(null);
  const [passkeyCheckError, setPasskeyCheckError] = useState('');
  const verifiedSessionKeyRef = React.useRef<string | null>(null);

  const loadProfileData = async (
    userId: string,
    userEmail?: string,
    sessionUser?: User | null,
    isRetry = false
  ): Promise<Profile | null> => {
    const activeUser = sessionUser || currentUserRef.current || user;
    const meta = activeUser?.user_metadata || {};

    // Check local cache as safety net ONLY for the matching userId
    let cachedProfile: Profile | null = null;
    try {
      const perUserRaw = localStorage.getItem(`bexo_profile_${userId}`);
      if (perUserRaw) {
        const parsed = JSON.parse(perUserRaw);
        if (parsed && (!parsed.id || parsed.id === userId)) {
          cachedProfile = parsed;
        }
      } else {
        const v2Raw = localStorage.getItem('bexo_profile_cache_v2');
        if (v2Raw) {
          const parsed = JSON.parse(v2Raw);
          if (parsed?.id === userId) {
            cachedProfile = parsed;
          }
        }
      }
    } catch {}

    try {
      const queryProfileRow = async (columns: string) => {
        return await supabase
          .from('profiles')
          .select(columns)
          .eq('id', userId)
          .maybeSingle();
      };

      let { data: rawData, error } = await dedupeInFlight(`auth_profile_row_${userId}`, async () => {
        const primary = await queryProfileRow(PUBLIC_PROFILES_COLUMNS);
        if (primary.error && isMissingColumnError(primary.error)) {
          return await queryProfileRow(PUBLIC_PROFILES_CORE_COLUMNS);
        }
        return primary;
      });

      // Self-heal missing profile row on every login/session (email, Google, Facebook)
      if (!error && !rawData && activeUser) {
        await ensureUserProfile(activeUser);
        const retryAfterHeal = await queryProfileRow(PUBLIC_PROFILES_COLUMNS);
        if (retryAfterHeal.error && isMissingColumnError(retryAfterHeal.error)) {
          const coreRetry = await queryProfileRow(PUBLIC_PROFILES_CORE_COLUMNS);
          rawData = coreRetry.data;
          error = coreRetry.error;
        } else {
          rawData = retryAfterHeal.data;
          error = retryAfterHeal.error;
        }
      }

      const data = !error && rawData && typeof rawData === 'object' ? (rawData as Record<string, any>) : null;

      const emailLower = (
        userEmail ||
        activeUser?.email ||
        data?.email ||
        meta?.email ||
        cachedProfile?.email ||
        ''
      ).toLowerCase().trim();
      const isStrictAdmin = isAuthorizedAdminEmail(emailLower);

      if (!error && data) {
        const resolvedName = cleanField(data.personal_name) || extractOAuthName(meta);
        const resolvedMobile =
          cleanField(data.mobile_number) ||
          cleanField(data.phone) ||
          cleanField(meta.mobile_number) ||
          cleanField(activeUser?.phone) ||
          '';

        const isCompleted =
          isStrictAdmin ||
          Boolean(
            data.profile_completed === true ||
              (resolvedName && resolvedMobile) ||
              cachedProfile?.profile_completed
          );

        const cleanedProfile: Profile = {
          ...cachedProfile,
          ...(data as Partial<Profile>),
          email: emailLower || data.email,
          personal_name: resolvedName,
          business_name: cleanField(data.business_name) || cleanField(meta.business_name) || cleanField(cachedProfile?.business_name) || '',
          mobile_number: resolvedMobile,
          whatsapp_number: cleanField(data.whatsapp_number) || cleanField(meta.whatsapp_number) || resolvedMobile || '',
          district: cleanField(data.district) || cleanField(meta.district) || cleanField(cachedProfile?.district) || '',
          thana: cleanField(data.thana) || cleanField(meta.thana) || cleanField(cachedProfile?.thana) || '',
          union_area: cleanField(data.union_area) || cleanField(meta.union_area) || cleanField(cachedProfile?.union_area) || '',
          address: cleanField(data.address) || cleanField(meta.address) || cleanField(cachedProfile?.address) || '',
          facebook_page: cleanField(data.facebook_page) || cleanField(meta.facebook_page) || cleanField(cachedProfile?.facebook_page) || '',
          facebook_url: cleanField(data.facebook_url) || cleanField(meta.facebook_url) || cleanField(cachedProfile?.facebook_url) || '',
          business_description:
            cleanField(data.business_description) || cleanField(meta.business_description) || cleanField(cachedProfile?.business_description) || '',
          avatar_url: extractOAuthAvatarUrl(meta, data.avatar_url),
          role: isStrictAdmin ? 'admin' : (data.role || 'reseller'),
          seller_code: cleanField(data.seller_code) || cleanField(meta.seller_code) || cleanField(cachedProfile?.seller_code) || '',
          account_type: cleanField(data.account_type) || cleanField(cachedProfile?.account_type) || 'regular_seller',
          notification_preferences: data.notification_preferences || meta?.notification_preferences || cachedProfile?.notification_preferences,
          verification_status: data.profile_completed || meta?.profile_completed ? 'verified' : 'unverified',
          profile_completed: isCompleted,
          profile_fetch_error: false,
          is_network_offline: false,
        };

        if (isStrictAdmin) {
          cleanedProfile.role = 'admin';
        } else {
          const normalized = normalizeUserRole(data.role);
          cleanedProfile.role = normalized === 'sub_admin' ? 'sub_admin' : 'reseller';
        }

        try {
          const serialized = JSON.stringify(cleanedProfile);
          localStorage.setItem(`bexo_profile_${userId}`, serialized);
          localStorage.setItem('bexo_profile_cache_v2', serialized);
        } catch {}

        return cleanedProfile;
      } else if (error) {
        console.warn('Notice: error querying profiles table (attempt ' + (isRetry ? '2' : '1') + '):', error.message);

        if (!isRetry && typeof navigator !== 'undefined' && navigator.onLine) {
          await new Promise(r => setTimeout(r, 600));
          return loadProfileData(userId, userEmail, sessionUser, true);
        }

        if (cachedProfile) {
          return {
            ...cachedProfile,
            profile_fetch_error: true,
            is_network_offline: typeof navigator !== 'undefined' ? !navigator.onLine : false,
          };
        } else if (activeUser) {
          const hasMetaInfo = Boolean(
            (cleanField(meta.personal_name) || cleanField(meta.full_name) || cleanField(meta.name)) &&
              (cleanField(meta.mobile_number) || cleanField(activeUser?.phone))
          );
          return {
            id: userId,
            email: emailLower,
            personal_name: extractOAuthName(meta),
            business_name: cleanField(meta.business_name) || '',
            mobile_number: cleanField(meta.mobile_number) || cleanField(activeUser?.phone) || '',
            role: isStrictAdmin ? 'admin' : 'reseller',
            profile_completed: isStrictAdmin || hasMetaInfo,
            profile_fetch_error: true,
            is_network_offline: typeof navigator !== 'undefined' ? !navigator.onLine : false,
          };
        }
      } else if (!data && (activeUser || isStrictAdmin)) {
        const resolvedName = extractOAuthName(meta);
        const resolvedMobile = cleanField(meta.mobile_number) || cleanField(activeUser?.phone) || '';

        return {
          id: userId,
          email: emailLower || (isStrictAdmin ? ADMIN_PRIMARY_EMAIL : ''),
          personal_name: resolvedName,
          business_name: cleanField(meta.business_name) || '',
          mobile_number: resolvedMobile,
          whatsapp_number: cleanField(meta.whatsapp_number) || resolvedMobile || '',
          district: cleanField(meta.district) || '',
          thana: cleanField(meta.thana) || '',
          union_area: cleanField(meta.union_area) || '',
          address: cleanField(meta.address) || '',
          facebook_page: cleanField(meta.facebook_page) || '',
          facebook_url: cleanField(meta.facebook_url) || '',
          business_description: cleanField(meta.business_description) || '',
          avatar_url: extractOAuthAvatarUrl(meta),
          role: isStrictAdmin ? 'admin' : 'reseller',
          profile_completed: isStrictAdmin ? true : false,
          profile_fetch_error: false,
        };
      }

      return null;
    } catch (err) {
      console.error('Error fetching profile:', err);
      if (cachedProfile) {
        return { ...cachedProfile, profile_fetch_error: true };
      }
      return null;
    }
  };

  const fetchProfile = async (
    userId: string,
    userEmail?: string,
    sessionUser?: User | null,
    force = false
  ): Promise<void> => {
    try {
      const resolved = force
        ? await queryClient.fetchQuery({
            queryKey: QUERY_KEYS.authProfile(userId),
            queryFn: () => loadProfileData(userId, userEmail, sessionUser),
            staleTime: 0,
          })
        : await queryClient.ensureQueryData({
            queryKey: QUERY_KEYS.authProfile(userId),
            queryFn: () => loadProfileData(userId, userEmail, sessionUser),
            staleTime: Infinity,
          });

      setProfile((prev) => {
        if (!resolved && !prev) return prev;
        if (
          prev &&
          resolved &&
          prev.id === resolved.id &&
          prev.email === resolved.email &&
          prev.updated_at === resolved.updated_at &&
          prev.profile_completed === resolved.profile_completed &&
          prev.role === resolved.role &&
          prev.account_status === resolved.account_status &&
          prev.personal_name === resolved.personal_name &&
          prev.business_name === resolved.business_name &&
          prev.mobile_number === resolved.mobile_number &&
          prev.district === resolved.district &&
          prev.thana === resolved.thana &&
          prev.union_area === resolved.union_area &&
          prev.facebook_page === resolved.facebook_page &&
          prev.facebook_url === resolved.facebook_url &&
          prev.business_description === resolved.business_description &&
          prev.avatar_url === resolved.avatar_url &&
          prev.profile_fetch_error === resolved.profile_fetch_error
        ) {
          return prev;
        }
        return resolved ?? null;
      });
    } catch (err) {
      console.error('Error resolving profile via queryClient:', err);
    }
  };

  const currentUserIdRef = React.useRef<string | null>(initialAuth.user?.id ?? null);
  const currentUserRef = React.useRef<User | null>(initialAuth.user ?? null);
  const currentAccessTokenRef = React.useRef<string | null>(initialAuth.session?.access_token ?? null);
  const lastOnlineRefreshRef = React.useRef<number>(0);
  const initialSessionSettledRef = React.useRef(false);

  const checkPasskeyForSession = React.useCallback(
    async (
      targetSession: Session | null,
      options?: { force?: boolean }
    ): Promise<PasskeyAuthStatus> => {
      if (!targetSession?.access_token || !targetSession?.user?.id) {
        verifiedSessionKeyRef.current = null;
        setPasskeySnapshot(null);
        setPasskeyCheckError('');
        setPasskeyStatus('idle');
        return 'idle';
      }

      clearLegacyBiometricStorage(targetSession.user.id);
      const jwtSessionId = extractSessionIdFromJwt(targetSession.access_token, targetSession.user.id);
      const sessionKey = `${targetSession.user.id}:${jwtSessionId}`;

      if (!options?.force && verifiedSessionKeyRef.current === sessionKey) {
        setPasskeyStatus((prev) =>
          prev === 'verified' || prev === 'not_required' ? prev : 'checking'
        );
      } else {
        setPasskeyStatus('checking');
      }
      setPasskeyCheckError('');

      try {
        const snapshot = await dedupeInFlight(`webauthn_status_${sessionKey}_${options?.force ? 'f' : 's'}`, () =>
          biometricAuthService.getStatus(targetSession.access_token)
        );
        setPasskeySnapshot(snapshot);
        setPasskeyCheckError('');
        const gateRequired = isPasskeyGateRequired(snapshot);
        if (gateRequired && !snapshot.stepUpVerified) {
          verifiedSessionKeyRef.current = null;
          setPasskeyStatus('pending_passkey');
          return 'pending_passkey';
        }
        if (gateRequired && snapshot.stepUpVerified) {
          verifiedSessionKeyRef.current = sessionKey;
          setPasskeyStatus('verified');
          return 'verified';
        }
        verifiedSessionKeyRef.current = sessionKey;
        setPasskeyStatus('not_required');
        return 'not_required';
      } catch {
        // Default OFF on any API, missing schema, or network error: open dashboard normally
        verifiedSessionKeyRef.current = sessionKey;
        setPasskeySnapshot(null);
        setPasskeyCheckError('');
        setPasskeyStatus('not_required');
        return 'not_required';
      }
    },
    []
  );

  useEffect(() => {
    let mounted = true;
    clearLegacyBiometricStorage(initialAuth.user?.id);

    // Initial session fetch via shared React Query key to deduplicate across routes (e.g. LoginPage)
    queryClient
      .ensureQueryData({
        queryKey: QUERY_KEYS.authSession,
        queryFn: async () => {
          const { data } = await supabase.auth.getSession();
          return data.session ?? null;
        },
      })
      .then((initialSession) => {
        if (!mounted) return;
        const alreadyHandledByListener = initialSessionSettledRef.current;
        initialSessionSettledRef.current = true;

        const nextUserId = initialSession?.user?.id ?? null;
        if (alreadyHandledByListener && currentUserIdRef.current === nextUserId) {
          if (initialSession?.access_token) {
            void checkPasskeyForSession(initialSession);
          }
          return;
        }

        if (initialSession?.user) {
          const nextToken = initialSession.access_token ?? null;
          const userChanged = currentUserIdRef.current !== nextUserId;
          const tokenChanged = currentAccessTokenRef.current !== nextToken;
          if (userChanged || tokenChanged) {
            setSession(initialSession);
            setUser(initialSession.user);
            currentUserIdRef.current = nextUserId;
            currentUserRef.current = initialSession.user;
            currentAccessTokenRef.current = nextToken;
          }
          if (userChanged) {
            try {
              const raw = localStorage.getItem(`bexo_profile_${initialSession.user.id}`);
              const v2Raw = localStorage.getItem('bexo_profile_cache_v2');
              const parsed = raw ? JSON.parse(raw) : v2Raw ? JSON.parse(v2Raw) : null;
              if (parsed && parsed.id === initialSession.user.id) {
                setProfile(parsed);
                if (parsed.profile_completed) {
                  setLoading(false);
                }
              }
            } catch {}
          }
          void logActivity(
            initialSession.user.id,
            'login',
            { method: String(initialSession.user.app_metadata?.provider || 'password'), source: 'session' },
            { accessToken: initialSession.access_token }
          );
          void checkPasskeyForSession(initialSession);
          fetchProfile(initialSession.user.id, initialSession.user.email, initialSession.user, false).finally(() => {
            if (mounted) setLoading(false);
          });
        } else {
          if (currentUserIdRef.current !== null || currentAccessTokenRef.current !== null) {
            currentUserIdRef.current = null;
            currentUserRef.current = null;
            currentAccessTokenRef.current = null;
            setSession(null);
            setUser(null);
            setProfile(null);
          }
          verifiedSessionKeyRef.current = null;
          setPasskeySnapshot(null);
          setPasskeyCheckError('');
          setPasskeyStatus('idle');
          setLoading(false);
        }
      })
      .catch(() => {
        initialSessionSettledRef.current = true;
        if (mounted) {
          setPasskeyStatus('idle');
          setLoading(false);
        }
      });

    // Listen for auth changes
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!mounted) return;

      const prevUserId = currentUserIdRef.current;
      const newUserId = nextSession?.user?.id ?? null;
      const nextToken = nextSession?.access_token ?? null;

      // Skip redundant INITIAL_SESSION event when getSession() already handled the same user
      if (event === 'INITIAL_SESSION' && initialSessionSettledRef.current && newUserId === prevUserId) {
        return;
      }
      if (event === 'INITIAL_SESSION') {
        initialSessionSettledRef.current = true;
      }

      if (event === 'SIGNED_OUT' || !nextSession?.user) {
        const signedOutUid = prevUserId || undefined;
        currentUserIdRef.current = null;
        currentUserRef.current = null;
        currentAccessTokenRef.current = null;
        verifiedSessionKeyRef.current = null;
        queryClient.setQueryData(QUERY_KEYS.authSession, null);
        clearPrivateUserQueryCaches();
        clearFavoriteState(signedOutUid);
        clearActivityLoginMarker(signedOutUid);
        clearLegacyBiometricStorage(signedOutUid);
        setSession(null);
        setUser(null);
        setProfile(null);
        setPasskeySnapshot(null);
        setPasskeyCheckError('');
        setPasskeyStatus('idle');
        setLoading(false);
        return;
      }

      // TOKEN_REFRESHED or redundant SIGNED_IN for the SAME already-authenticated user:
      // update session only if token changed and check passkey if session_id changed
      if (newUserId === prevUserId && prevUserId !== null && (event === 'TOKEN_REFRESHED' || event === 'SIGNED_IN')) {
        if (nextToken && nextToken !== currentAccessTokenRef.current) {
          currentAccessTokenRef.current = nextToken;
          currentUserRef.current = nextSession.user;
          queryClient.setQueryData(QUERY_KEYS.authSession, nextSession);
          setSession(nextSession);
          const refreshedSessionKey = `${newUserId}:${extractSessionIdFromJwt(nextToken, newUserId)}`;
          if (verifiedSessionKeyRef.current !== refreshedSessionKey) {
            void checkPasskeyForSession(nextSession);
          }
        }
        return;
      }

      currentUserIdRef.current = newUserId;
      currentUserRef.current = nextSession.user;
      currentAccessTokenRef.current = nextToken;
      queryClient.setQueryData(QUERY_KEYS.authSession, nextSession);

      // Token refreshed for a user we hadn't cached yet -> quietly set session without disrupting loading
      if (event === 'TOKEN_REFRESHED') {
        setSession(nextSession);
        void checkPasskeyForSession(nextSession);
        return;
      }

      // Handle USER_UPDATED (e.g. confirmed email change): always sync session, user & profile from server
      if (event === 'USER_UPDATED') {
        setSession(nextSession);
        setUser(nextSession.user);
        void checkPasskeyForSession(nextSession);
        fetchProfile(nextSession.user.id, nextSession.user.email, nextSession.user, true).finally(() => {
          if (mounted) setLoading(false);
        });
        return;
      }

      // If user ID changed or initial session arrived here first
      if (newUserId !== prevUserId || event === 'SIGNED_IN' || event === 'INITIAL_SESSION') {
        if (newUserId && prevUserId && newUserId !== prevUserId) {
          clearFavoriteState();
          clearActivityLoginMarker(prevUserId);
          clearLegacyBiometricStorage(prevUserId);
        }
        verifiedSessionKeyRef.current = null;
        setPasskeyStatus('checking');
        setSession(nextSession);
        setUser(nextSession.user);
        void checkPasskeyForSession(nextSession, { force: event === 'SIGNED_IN' });
        void logActivity(
          nextSession.user.id,
          'login',
          { method: String(nextSession.user.app_metadata?.provider || 'password'), source: event === 'SIGNED_IN' ? 'sign_in' : 'session' },
          { accessToken: nextSession.access_token }
        );
        void ensureUserProfile(nextSession.user).finally(() => {
          if (!mounted) return;
          fetchProfile(nextSession.user.id, nextSession.user.email, nextSession.user, event === 'SIGNED_IN').finally(() => {
            if (mounted) setLoading(false);
          });
        });
      }
    });

    // Throttled profile re-validation when internet reconnects (60s cooldown)
    const handleOnline = () => {
      const now = Date.now();
      if (currentUserIdRef.current && now - lastOnlineRefreshRef.current >= 60_000) {
        lastOnlineRefreshRef.current = now;
        fetchProfile(
          currentUserIdRef.current,
          currentUserRef.current?.email,
          currentUserRef.current,
          true
        );
      }
    };
    window.addEventListener('online', handleOnline);

    return () => {
      mounted = false;
      subscription.unsubscribe();
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  useEffect(() => {
    if (!user?.id) return;
    if (getPushPermissionState() !== 'granted') return;
    const isAdminUser =
      profile?.role === 'admin' || isAuthorizedAdminEmail(user.email || profile?.email);
    void syncWebPushSubscription(user.id, isAdminUser).then((res) => {
      console.info('[BexoBD push] auth sync:', res);
    });
  }, [user?.id, user?.email, profile?.role, profile?.email]);

  const recheckPasskeyStatus = React.useCallback(async (): Promise<PasskeyAuthStatus> => {
    const activeToken = currentAccessTokenRef.current || session?.access_token;
    const activeUser = currentUserRef.current || user;
    if (!activeToken || !activeUser?.id) {
      setPasskeyStatus('idle');
      return 'idle';
    }
    const targetSession = session || ({ access_token: activeToken, user: activeUser } as Session);
    return checkPasskeyForSession(targetSession, { force: true });
  }, [session, user, checkPasskeyForSession]);

  const refreshProfile = async (force = true) => {
    if (user) {
      await fetchProfile(user.id, user.email, user, force);
    }
  };

  const updateProfileState = (updated: Partial<Profile>) => {
    setProfile(prev => {
      const next = prev ? { ...prev, ...updated } : null;
      if (next && user?.id) {
        queryClient.setQueryData(QUERY_KEYS.authProfile(user.id), next);
      }
      return next;
    });
  };

  const signOut = async () => {
    const signingOutUserId = currentUserIdRef.current || user?.id || null;
    if (signingOutUserId) {
      await Promise.race([
        logActivity(signingOutUserId, 'logout', { source: 'user_signout' }),
        new Promise<void>((resolve) => setTimeout(resolve, 1200)),
      ]);
      clearActivityLoginMarker(signingOutUserId);
    }
    currentUserIdRef.current = null;
    currentUserRef.current = null;
    currentAccessTokenRef.current = null;
    verifiedSessionKeyRef.current = null;
    await unsubscribeWebPush(signingOutUserId);
    try {
      await supabase.auth.signOut();
    } catch (e) {
      console.error('Sign out error:', e);
    }
    queryClient.setQueryData(QUERY_KEYS.authSession, null);
    clearPrivateUserQueryCaches();
    clearFavoriteState(signingOutUserId || undefined);
    clearLegacyBiometricStorage(signingOutUserId || undefined);
    setSession(null);
    setUser(null);
    setProfile(null);
    setPasskeySnapshot(null);
    setPasskeyCheckError('');
    setPasskeyStatus('idle');
    setLoading(false);
    try {
      localStorage.removeItem('dropship_user_cart');
      localStorage.removeItem('bexo_user_session');
      localStorage.removeItem('bexo_profile_cache_v2');
      Object.keys(localStorage).forEach(k => {
        if (k.startsWith('bexo_profile_') || k.startsWith('bexo_biometric_cred_')) {
          localStorage.removeItem(k);
        }
      });
    } catch {}
  };

  return (
    <AuthContext.Provider
      value={{
        session,
        user,
        profile,
        loading,
        passkeyStatus,
        passkeySnapshot,
        passkeyCheckError,
        recheckPasskeyStatus,
        refreshProfile,
        signOut,
        updateProfileState,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);

