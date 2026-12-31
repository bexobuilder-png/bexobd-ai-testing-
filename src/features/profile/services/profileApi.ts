import { supabase, isSupabaseConfigured, getFriendlyAuthErrorMessage } from '../../../lib/supabase';
import { compressImageToBlob } from '../../../lib/imageOptimizer';
import { queryClient, QUERY_KEYS, dedupeInFlight } from '../../../lib/queryClient';
import {
  PUBLIC_PROFILES_COLUMNS,
  PUBLIC_PROFILES_CORE_COLUMNS,
  isMissingColumnError,
} from '../../../contexts/AuthContext';
import { logActivity } from '../../../lib/activityLogService';
import { getSafePasswordResetRedirectUrl, notifyPasswordChanged } from '../../../lib/passwordEmailNotify';
import { notifyChangeEvent } from '../../../lib/changeNotificationService';
import {
  SellerProfileData,
  PersonalInfoFormValues,
  BusinessInfoFormValues,
  AddressInfoFormValues,
  NotificationPreferences,
} from '../types';

const getUserCacheKey = (userId: string) => `bexo_profile_${userId}`;

function mapToSellerProfile(
  user: { id: string; email?: string | null; phone?: string | null; created_at?: string; user_metadata?: Record<string, any> },
  dbRow: Record<string, any> | null,
  cached: Partial<SellerProfileData>
): SellerProfileData {
  const meta = user.user_metadata || {};
  const derivedSellerCode = `BEXO${user.id.substring(0, 5).toUpperCase()}`;

  return {
    id: user.id,
    email: user.email || dbRow?.email || cached.email || '',
    personal_name:
      dbRow?.personal_name ||
      meta?.personal_name ||
      meta?.full_name ||
      cached.personal_name ||
      user.email?.split('@')[0] ||
      '',
    business_name:
      dbRow?.business_name ||
      meta?.business_name ||
      cached.business_name ||
      '',
    mobile_number:
      dbRow?.mobile_number ||
      meta?.mobile_number ||
      user.phone ||
      cached.mobile_number ||
      '',
    whatsapp_number:
      dbRow?.whatsapp_number ||
      meta?.whatsapp_number ||
      cached.whatsapp_number ||
      dbRow?.mobile_number ||
      '',
    district: dbRow?.district || meta?.district || cached.district || '',
    thana: dbRow?.thana || meta?.thana || cached.thana || '',
    union_area: dbRow?.union_area || meta?.union_area || cached.union_area || '',
    address: dbRow?.address || meta?.address || cached.address || '',
    avatar_url:
      dbRow?.avatar_url ||
      meta?.avatar_url ||
      meta?.picture ||
      cached.avatar_url ||
      '',
    role: dbRow?.role || meta?.role || cached.role || 'reseller',
    seller_code:
      dbRow?.seller_code ||
      dbRow?.referral_code ||
      meta?.seller_code ||
      cached.seller_code ||
      derivedSellerCode,
    account_status: (dbRow?.account_status as any) || 'active',
    account_type: (dbRow?.account_type as any) || (cached.account_type as any) || 'regular_seller',
    verification_status:
      dbRow?.profile_completed || meta?.profile_completed ? 'verified' : 'unverified',
    facebook_page:
      dbRow?.facebook_page ||
      meta?.facebook_page ||
      cached.facebook_page ||
      '',
    facebook_url:
      dbRow?.facebook_url ||
      meta?.facebook_url ||
      cached.facebook_url ||
      '',
    business_description:
      dbRow?.business_description ||
      meta?.business_description ||
      cached.business_description ||
      '',
    created_at: dbRow?.created_at || user.created_at || cached.created_at || new Date().toISOString(),
    updated_at: dbRow?.updated_at || cached.updated_at || new Date().toISOString(),
    notification_preferences:
      dbRow?.notification_preferences ||
      meta?.notification_preferences ||
      cached.notification_preferences || {
        order_updates: true,
        balance_payout: true,
        product_announcements: true,
        marketing_promos: false,
      },
  };
}

export const profileApi = {
  /**
   * Reads user-scoped cached profile state from localStorage
   */
  getCachedProfile(userId?: string): Partial<SellerProfileData> | null {
    if (!userId) return null;
    try {
      const raw = localStorage.getItem(getUserCacheKey(userId));
      if (raw) return JSON.parse(raw);
    } catch {}
    return null;
  },

  /**
   * Saves updated profile state into user-scoped localStorage cache
   */
  setCachedProfile(data: Partial<SellerProfileData>, userIdOverride?: string) {
    try {
      const targetId = userIdOverride || data.id;
      if (!targetId || targetId === 'guest') return;
      const existing = this.getCachedProfile(targetId) || {};
      const updated = { ...existing, ...data, id: targetId, updated_at: new Date().toISOString() };
      localStorage.setItem(getUserCacheKey(targetId), JSON.stringify(updated));
    } catch {}
  },

  /**
   * Reads profile data once per session, reusing shared AuthContext query cache to prevent duplicate GETs
   */
  async getProfile(forceRefresh = false): Promise<SellerProfileData> {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const user = session?.user;

    if (!user) {
      return {
        id: 'guest',
        email: '',
        personal_name: '',
        business_name: '',
        mobile_number: '',
        whatsapp_number: '',
        district: '',
        thana: '',
        union_area: '',
        address: '',
        avatar_url: '',
        role: 'reseller',
        seller_code: '',
        account_status: 'pending',
        account_type: 'regular_seller',
        verification_status: 'unverified',
        facebook_page: '',
        facebook_url: '',
        business_description: '',
        created_at: new Date().toISOString(),
        notification_preferences: {
          order_updates: true,
          balance_payout: true,
          product_announcements: true,
          marketing_promos: false,
        },
      };
    }

    const cached = this.getCachedProfile(user.id) || {};
    let dbRow: any = !forceRefresh
      ? (queryClient.getQueryData(QUERY_KEYS.authProfile(user.id)) as Record<string, any> | null | undefined) ?? null
      : null;

    if (!dbRow && isSupabaseConfigured()) {
      try {
        const res = await dedupeInFlight(`auth_profile_row_${user.id}`, async () => {
          const primary = await supabase
            .from('profiles')
            .select(PUBLIC_PROFILES_COLUMNS)
            .eq('id', user.id)
            .maybeSingle();
          if (primary.error && isMissingColumnError(primary.error)) {
            return await supabase
              .from('profiles')
              .select(PUBLIC_PROFILES_CORE_COLUMNS)
              .eq('id', user.id)
              .maybeSingle();
          }
          return primary;
        });
        if (!res.error) {
          dbRow = res.data || null;
        } else {
          console.warn('Failed to query profiles table from Supabase:', res.error.message);
        }
      } catch (e) {
        console.warn('Failed to query profiles table from Supabase:', e);
      }
    }

    const combined = mapToSellerProfile(user, dbRow, cached);
    this.setCachedProfile(combined, user.id);
    return combined;
  },

  /**
   * Updates personal information in Supabase profiles & auth metadata
   */
  async updatePersonalInfo(values: PersonalInfoFormValues): Promise<SellerProfileData> {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const user = session?.user;
    const userId = user?.id;

    const payload = {
      personal_name: values.personal_name.trim(),
      mobile_number: values.mobile_number.trim(),
      whatsapp_number: (values.whatsapp_number || values.mobile_number).trim(),
      avatar_url: values.avatar_url || null,
      updated_at: new Date().toISOString(),
    };

    if (userId && isSupabaseConfigured()) {
      try {
        const { error: dbError } = await supabase
          .from('profiles')
          .update(payload)
          .eq('id', userId);
        if (dbError) {
          console.warn('Profiles personal update failed:', dbError.message);
        } else {
          const existingAuth = (queryClient.getQueryData(QUERY_KEYS.authProfile(userId)) as Record<string, any> | undefined) || {};
          const changedFields: string[] = [];
          if (existingAuth.personal_name !== payload.personal_name) changedFields.push('personal_name');
          if (existingAuth.mobile_number !== payload.mobile_number) changedFields.push('mobile_number');
          if (existingAuth.whatsapp_number !== payload.whatsapp_number) changedFields.push('whatsapp_number');
          if (payload.avatar_url && existingAuth.avatar_url !== payload.avatar_url) changedFields.push('avatar_url');
          const fieldsToReport = changedFields.length > 0 ? changedFields : ['personal_name', 'mobile_number', 'whatsapp_number'];
          void logActivity(userId, 'profile_updated', {
            section: 'personal',
            fields: fieldsToReport,
          });
          void notifyChangeEvent({
            eventType: 'profile_updated',
            metadata: {
              section: 'personal',
              fields: fieldsToReport,
              ...(changedFields.includes('mobile_number') ? { newPhone: payload.mobile_number } : {}),
            },
          });
        }
      } catch (e) {
        console.warn('Failed to update profiles row in Supabase:', e);
      }

      try {
        const metaUpdate: Record<string, any> = {
          personal_name: payload.personal_name,
          mobile_number: payload.mobile_number,
          whatsapp_number: payload.whatsapp_number,
        };
        if (payload.avatar_url && !payload.avatar_url.startsWith('data:')) {
          metaUpdate.avatar_url = payload.avatar_url;
        }
        await supabase.auth.updateUser({ data: metaUpdate });
      } catch (e) {
        console.warn('Failed to update auth user metadata:', e);
      }
    }

    if (userId) {
      this.setCachedProfile(payload, userId);
      const existingCached = this.getCachedProfile(userId) || {};
      const existingAuth = (queryClient.getQueryData(QUERY_KEYS.authProfile(userId)) as Record<string, any> | undefined) || {};
      const mergedRow = { ...existingAuth, ...payload };
      queryClient.setQueryData(QUERY_KEYS.authProfile(userId), mergedRow);
      if (user) {
        return mapToSellerProfile(user, mergedRow, existingCached);
      }
    }
    return this.getProfile(false);
  },

  /**
   * Updates business information (saves only existing DB column business_name; stores facebook links & description in user_metadata/cache)
   */
  async updateBusinessInfo(values: BusinessInfoFormValues): Promise<SellerProfileData> {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const user = session?.user;
    const userId = user?.id;

    const nowIso = new Date().toISOString();
    const fullPayload = {
      business_name: values.business_name.trim(),
      facebook_page: (values.facebook_page || '').trim(),
      facebook_url: (values.facebook_url || '').trim(),
      business_description: (values.business_description || '').trim(),
      updated_at: nowIso,
    };

    if (userId && isSupabaseConfigured()) {
      try {
        const { error: dbError } = await supabase
          .from('profiles')
          .update({
            business_name: fullPayload.business_name,
            updated_at: nowIso,
          })
          .eq('id', userId);
        if (dbError) {
          console.warn('Profiles business update failed:', dbError.message);
        } else {
          const existingAuth = (queryClient.getQueryData(QUERY_KEYS.authProfile(userId)) as Record<string, any> | undefined) || {};
          const changedFields: string[] = [];
          if (existingAuth.business_name !== fullPayload.business_name) changedFields.push('business_name');
          if ((existingAuth.facebook_page || '') !== fullPayload.facebook_page) changedFields.push('facebook_page');
          if ((existingAuth.facebook_url || '') !== fullPayload.facebook_url) changedFields.push('facebook_url');
          if ((existingAuth.business_description || '') !== fullPayload.business_description) changedFields.push('business_description');
          const fieldsToReport = changedFields.length > 0 ? changedFields : ['business_name'];
          void logActivity(userId, 'profile_updated', {
            section: 'business',
            fields: fieldsToReport,
          });
          void notifyChangeEvent({
            eventType: 'profile_updated',
            metadata: {
              section: 'business',
              fields: fieldsToReport,
            },
          });
        }
      } catch (e) {
        console.warn('DB business update failed:', e);
      }

      try {
        await supabase.auth.updateUser({
          data: {
            business_name: fullPayload.business_name,
            facebook_page: fullPayload.facebook_page,
            facebook_url: fullPayload.facebook_url,
            business_description: fullPayload.business_description,
          },
        });
      } catch (e) {
        console.warn('Auth metadata update failed:', e);
      }
    }

    if (userId) {
      this.setCachedProfile(fullPayload, userId);
      const existingCached = this.getCachedProfile(userId) || {};
      const existingAuth = (queryClient.getQueryData(QUERY_KEYS.authProfile(userId)) as Record<string, any> | undefined) || {};
      const mergedRow = { ...existingAuth, ...fullPayload };
      queryClient.setQueryData(QUERY_KEYS.authProfile(userId), mergedRow);
      if (user) {
        return mapToSellerProfile(user, mergedRow, existingCached);
      }
    }
    return this.getProfile(false);
  },

  /**
   * Updates address information (saves only existing DB columns district/address; stores thana/union_area in user_metadata/cache)
   */
  async updateAddressInfo(values: AddressInfoFormValues): Promise<SellerProfileData> {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const user = session?.user;
    const userId = user?.id;

    const nowIso = new Date().toISOString();
    const fullPayload = {
      district: values.district.trim(),
      thana: values.thana.trim(),
      union_area: (values.union_area || '').trim(),
      address: values.address.trim(),
      updated_at: nowIso,
    };

    if (userId && isSupabaseConfigured()) {
      try {
        let { error: dbError } = await supabase
          .from('profiles')
          .update({
            district: fullPayload.district,
            thana: fullPayload.thana,
            union_area: fullPayload.union_area,
            address: fullPayload.address,
            updated_at: nowIso,
          })
          .eq('id', userId);
        if (dbError && isMissingColumnError(dbError)) {
          const fallback = await supabase
            .from('profiles')
            .update({
              district: fullPayload.district,
              address: fullPayload.address,
              updated_at: nowIso,
            })
            .eq('id', userId);
          dbError = fallback.error;
        }
        if (dbError) {
          console.warn('DB address update failed:', dbError.message);
        } else {
          const existingAuth = (queryClient.getQueryData(QUERY_KEYS.authProfile(userId)) as Record<string, any> | undefined) || {};
          const changedFields: string[] = [];
          if ((existingAuth.district || '') !== fullPayload.district) changedFields.push('district');
          if ((existingAuth.thana || '') !== fullPayload.thana) changedFields.push('thana');
          if ((existingAuth.union_area || '') !== fullPayload.union_area) changedFields.push('union_area');
          if ((existingAuth.address || '') !== fullPayload.address) changedFields.push('address');
          const fieldsToReport = changedFields.length > 0 ? changedFields : ['district', 'thana', 'union_area', 'address'];
          void logActivity(userId, 'profile_updated', {
            section: 'address',
            fields: fieldsToReport,
          });
          void notifyChangeEvent({
            eventType: 'profile_updated',
            metadata: {
              section: 'address',
              fields: fieldsToReport,
            },
          });
        }
      } catch (e) {
        console.warn('DB address update failed:', e);
      }

      try {
        await supabase.auth.updateUser({
          data: fullPayload,
        });
      } catch (e) {
        console.warn('Auth metadata address update failed:', e);
      }
    }

    if (userId) {
      this.setCachedProfile(fullPayload, userId);
      const existingCached = this.getCachedProfile(userId) || {};
      const existingAuth = (queryClient.getQueryData(QUERY_KEYS.authProfile(userId)) as Record<string, any> | undefined) || {};
      const mergedRow = { ...existingAuth, ...fullPayload };
      queryClient.setQueryData(QUERY_KEYS.authProfile(userId), mergedRow);
      if (user) {
        return mapToSellerProfile(user, mergedRow, existingCached);
      }
    }
    return this.getProfile(false);
  },

  /**
   * Updates notification preferences (stored in auth user_metadata & local cache; not in profiles table)
   */
  async updateNotificationPreferences(
    prefs: NotificationPreferences
  ): Promise<SellerProfileData> {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const user = session?.user;
    const userId = user?.id;

    if (userId && isSupabaseConfigured()) {
      try {
        const { error: dbErr } = await supabase
          .from('profiles')
          .update({
            notification_preferences: prefs,
            updated_at: new Date().toISOString(),
          })
          .eq('id', userId);
        if (dbErr && !isMissingColumnError(dbErr)) {
          console.warn('DB notification preferences update failed:', dbErr.message);
        }
      } catch {}
      try {
        await supabase.auth.updateUser({
          data: { notification_preferences: prefs },
        });
        void notifyChangeEvent({
          eventType: 'notification_prefs_changed',
          metadata: {
            changedPrefs: Object.keys(prefs),
          },
        });
      } catch {}
    }

    if (userId) {
      this.setCachedProfile({ notification_preferences: prefs }, userId);
      const existingCached = this.getCachedProfile(userId) || {};
      const existingAuth = (queryClient.getQueryData(QUERY_KEYS.authProfile(userId)) as Record<string, any> | undefined) || {};
      if (user) {
        return mapToSellerProfile(user, existingAuth, existingCached);
      }
    }
    return this.getProfile(false);
  },

  /**
   * Uploads profile avatar photo with strict validation & client-side resizing/compression (max 512x512, <200KB)
   */
  async uploadAvatar(file: File): Promise<{ url: string; error?: string }> {
    // 1. Strict MIME check before anything else (reject non-image files cleanly)
    const validMimeTypes = ['image/jpeg', 'image/png', 'image/webp'];
    const normalizedType = String(file?.type || '').toLowerCase();
    if (!normalizedType.startsWith('image/') || !validMimeTypes.includes(normalizedType)) {
      return {
        url: '',
        error: 'অননুমোদিত ফরম্যাট। শুধুমাত্র JPG, PNG বা WEBP ছবি আপলোড করতে পারবেন।',
      };
    }

    // 2. Validate raw input max size (5MB)
    const MAX_RAW_BYTES = 5 * 1024 * 1024;
    if (file.size > MAX_RAW_BYTES) {
      return {
        url: '',
        error: 'ছবির সাইজ সর্বোচ্চ ৫ মেগাবাইট (5MB) হতে পারবে।',
      };
    }

    const {
      data: { session },
    } = await supabase.auth.getSession();
    const userId = session?.user?.id || 'reseller';

    // 3. Resize & compress to max 512x512 at quality 0.8, targeting <200KB (WebP/JPEG)
    let uploadBody: Blob;
    try {
      uploadBody = await compressImageToBlob(file, 512, 512, 0.8, 195 * 1024);
    } catch {
      return {
        url: '',
        error: 'ছবি প্রসেস করা যায়নি। অনুগ্রহ করে সঠিক JPG, PNG বা WEBP ছবি নির্বাচন করুন।',
      };
    }

    if (uploadBody.size > 1024 * 1024) {
      return {
        url: '',
        error: 'কম্প্রেস করার পরও ছবির সাইজ ১ মেগাবাইটের বেশি হয়েছে। অনুগ্রহ করে ছোট ছবি ব্যবহার করুন।',
      };
    }

    const contentType =
      uploadBody.type === 'image/jpeg' || uploadBody.type === 'image/webp'
        ? uploadBody.type
        : 'image/webp';
    const fileExt = contentType === 'image/jpeg' ? 'jpg' : 'webp';
    const uniqueFileName = `${userId}/avatar_${Date.now()}.${fileExt}`;

    // 4. Upload to 'avatars' bucket under user-scoped folder
    if (isSupabaseConfigured() && userId !== 'reseller') {
      try {
        const { error: uploadError } = await supabase.storage
          .from('avatars')
          .upload(uniqueFileName, uploadBody, {
            upsert: true,
            contentType,
            cacheControl: '31536000',
          });

        if (uploadError) {
          console.warn('Avatars bucket upload rejected:', uploadError.message);
          return {
            url: '',
            error: 'ছবি আপলোড করতে সমস্যা হয়েছে। অনুগ্রহ করে একটু পর আবার চেষ্টা করুন।',
          };
        }

        const { data: publicUrlData } = supabase.storage
          .from('avatars')
          .getPublicUrl(uniqueFileName);

        if (publicUrlData?.publicUrl) {
          const publicUrl = publicUrlData.publicUrl;
          this.setCachedProfile({ avatar_url: publicUrl }, userId);
          const existingAuth =
            (queryClient.getQueryData(QUERY_KEYS.authProfile(userId)) as Record<string, any> | undefined) || {};
          queryClient.setQueryData(QUERY_KEYS.authProfile(userId), {
            ...existingAuth,
            avatar_url: publicUrl,
          });
          const { error: avatarDbErr } = await supabase
            .from('profiles')
            .update({ avatar_url: publicUrl, updated_at: new Date().toISOString() })
            .eq('id', userId);
          if (!avatarDbErr) {
            void logActivity(userId, 'profile_updated', {
              section: 'avatar',
              fields: ['avatar_url'],
            });
            void notifyChangeEvent({
              eventType: 'profile_updated',
              metadata: {
                section: 'avatar',
                fields: ['avatar_url'],
              },
            });
          }
          supabase.auth
            .updateUser({ data: { avatar_url: publicUrl } })
            .catch(() => {});
          return { url: publicUrl };
        }
      } catch (err: any) {
        console.warn('Avatars bucket upload failed:', err);
        return {
          url: '',
          error: 'ছবি আপলোড করতে সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।',
        };
      }
    }

    // Offline / local preview fallback
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const base64 = reader.result as string;
        if (userId !== 'reseller') this.setCachedProfile({ avatar_url: base64 }, userId);
        resolve({ url: base64 });
      };
      reader.onerror = () => {
        resolve({ url: '', error: 'ছবি লোড করতে সমস্যা হয়েছে।' });
      };
      reader.readAsDataURL(uploadBody);
    });
  },

  /**
   * Securely changes password with current password re-verification
   */
  async changePassword(
    currentPass: string,
    newPass: string,
    email: string
  ): Promise<{ success: boolean; error?: string }> {
    if (!isSupabaseConfigured()) {
      return { success: true };
    }

    try {
      // 1. Verify current password
      const { error: signInErr } = await supabase.auth.signInWithPassword({
        email,
        password: currentPass,
      });

      if (signInErr) {
        return {
          success: false,
          error:
            'আপনার বর্তমান (আগের) পাসওয়ার্ডটি ভুল হয়েছে! সঠিক পাসওয়ার্ড দিয়ে আবার চেষ্টা করুন।',
        };
      }

      // 2. Update to new password
      const { error: updateErr } = await supabase.auth.updateUser({
        password: newPass,
      });

      if (updateErr) {
        return {
          success: false,
          error: getFriendlyAuthErrorMessage(updateErr),
        };
      }

      void notifyPasswordChanged();
      return { success: true };
    } catch (e: any) {
      return {
        success: false,
        error: e.message || 'পাসওয়ার্ড পরিবর্তন করতে সমস্যা হয়েছে।',
      };
    }
  },

  /**
   * Sends password reset link/OTP to user's email
   */
  async sendPasswordResetOtp(email: string): Promise<{ success: boolean; error?: string }> {
    try {
      const redirectUrl = getSafePasswordResetRedirectUrl();
      await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: redirectUrl,
      });
      return { success: true };
    } catch (err: any) {
      return {
        success: false,
        error: getFriendlyAuthErrorMessage(err),
      };
    }
  },

  /**
   * Updates mobile number in profile and metadata
   */
  async updateMobileNumber(newMobile: string): Promise<{ success: boolean; error?: string }> {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const userId = session?.user?.id;

    if (userId && isSupabaseConfigured()) {
      try {
        const { error: mobileErr } = await supabase
          .from('profiles')
          .update({
            mobile_number: newMobile.trim(),
            whatsapp_number: newMobile.trim(),
            updated_at: new Date().toISOString(),
          })
          .eq('id', userId);

        const prevCached = this.getCachedProfile(userId);
        const oldPhone = prevCached?.mobile_number || '';
        if (!mobileErr) {
          void logActivity(userId, 'profile_updated', {
            section: 'security_mobile',
            fields: ['mobile_number', 'whatsapp_number'],
          });
        }

        await supabase.auth.updateUser({
          data: {
            mobile_number: newMobile.trim(),
            whatsapp_number: newMobile.trim(),
          },
        });
        void notifyChangeEvent({
          eventType: 'phone_changed',
          metadata: {
            oldPhone: oldPhone || undefined,
            newPhone: newMobile.trim(),
          },
        });
      } catch (err: any) {
        return {
          success: false,
          error: err.message || 'মোবাইল নম্বর আপডেট করতে সমস্যা হয়েছে।',
        };
      }
    }

    if (userId) {
      this.setCachedProfile({
        mobile_number: newMobile.trim(),
        whatsapp_number: newMobile.trim(),
      }, userId);
    }
    return { success: true };
  },

  /**
   * Requests an email address change via Supabase Auth confirmation flow.
   * Does NOT mutate local cache, query cache, or public.profiles before both
   * confirmation links are verified.
   */
  async updateEmailAddress(
    newEmail: string
  ): Promise<{ success: boolean; pending?: boolean; newEmail?: string; error?: string }> {
    try {
      if (!isSupabaseConfigured()) {
        return { success: false, error: 'এই মুহূর্তে ইমেইল পরিবর্তনের সেবাটি সাময়িকভাবে বন্ধ আছে। অনুগ্রহ করে পরে আবার চেষ্টা করুন।' };
      }

      const normalizedEmail = String(newEmail || '').trim().toLowerCase();
      if (!normalizedEmail) {
        return {
          success: false,
          error: 'অনুগ্রহ করে একটি নতুন ইমেইল ঠিকানা লিখুন।',
        };
      }

      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
        return {
          success: false,
          error: 'অনুগ্রহ করে একটি সঠিক ইমেইল ঠিকানা লিখুন।',
        };
      }

      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();

      if (sessionError || !session?.user) {
        return {
          success: false,
          error: 'আপনার লগইন সেশন পাওয়া যায়নি। অনুগ্রহ করে পুনরায় লগইন করুন।',
        };
      }

      const currentEmail = String(session.user.email || '').trim().toLowerCase();
      if (currentEmail && normalizedEmail === currentEmail) {
        return {
          success: false,
          error: 'নতুন ইমেইল ঠিকানাটি বর্তমান ইমেইলের চেয়ে আলাদা হতে হবে।',
        };
      }

      const emailRedirectTo = `${window.location.origin}/auth/callback?type=email_change`;
      const { error } = await supabase.auth.updateUser(
        { email: normalizedEmail },
        { emailRedirectTo }
      );

      if (error) {
        return {
          success: false,
          error: getFriendlyAuthErrorMessage(error),
        };
      }

      return {
        success: true,
        pending: true,
        newEmail: normalizedEmail,
      };
    } catch (err: any) {
      return {
        success: false,
        error: getFriendlyAuthErrorMessage(err),
      };
    }
  },
};
