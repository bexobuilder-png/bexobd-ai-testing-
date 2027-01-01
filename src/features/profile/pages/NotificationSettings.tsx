import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ShoppingBag,
  CreditCard,
  Megaphone,
  Tag,
  Pencil,
  CheckCircle2,
  Bell,
  BellRing,
  Smartphone,
  AlertTriangle,
  Send,
  Loader2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ProfileLayout } from '../components/ProfileLayout';
import { ProfileDetailSkeleton } from '../components/ProfileSkeleton';
import { useProfileManagement } from '../hooks/useProfileManagement';
import { NotificationPreferences } from '../types';
import { useAuth } from '../../../contexts/AuthContext';
import {
  isWebPushSupported,
  isIosDevice,
  isStandalonePwa,
  getPushPermissionState,
  subscribeToWebPush,
  unsubscribeWebPush,
  sendTestWebPush,
} from '../../../lib/webPushService';
import { GlassButton } from '@/components/liquid-glass';

export function NotificationSettings() {
  const { t } = useTranslation();
  const {
    profile,
    isLoading,
    isError,
    refetch,
    updateNotifications,
    isUpdatingNotifications,
  } = useProfileManagement();
  const { user } = useAuth();
  const [successMsg, setSuccessMsg] = useState('');
  const [pushSupported] = useState(() => isWebPushSupported());
  const [pushPerm, setPushPerm] = useState<NotificationPermission | 'unsupported'>(() =>
    getPushPermissionState()
  );
  const [pushBusy, setPushBusy] = useState(false);
  const [testPushBusy, setTestPushBusy] = useState(false);
  const [pushStatusMsg, setPushStatusMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  if (isLoading) {
    return (
      <ProfileLayout
        title={t('categories.notifications_title')}
        subtitle={t('categories.notifications_desc')}
        showBack
      >
        <ProfileDetailSkeleton />
      </ProfileLayout>
    );
  }

  if (isError || !profile) {
    return (
      <ProfileLayout title={t('categories.notifications_title')} showBack>
        <div className="bg-white dark:bg-[#111113] rounded-xl border border-zinc-200 dark:border-zinc-800 p-8 text-center space-y-3">
          <p className="text-sm text-rose-600 dark:text-rose-400 font-semibold">
            {t('feedback.error_generic')}
          </p>
          <GlassButton
            onClick={() => refetch()}
            className="px-4 py-2 bg-[#c2410c] hover:bg-[#9a3412] text-white text-xs font-semibold rounded-[10px] cursor-pointer transition-colors"
           material="tinted" tint={0.5}>
            {t('actions.retry')}
          </GlassButton>
        </div>
      </ProfileLayout>
    );
  }

  const prefs: NotificationPreferences = profile.notification_preferences || {
    order_updates: true,
    balance_payout: true,
    product_announcements: true,
    marketing_promos: false,
  };

  const handleQuickToggle = async (key: keyof NotificationPreferences) => {
    const updated = {
      ...prefs,
      [key]: !prefs[key],
    };
    try {
      await updateNotifications(updated);
      setSuccessMsg(t('feedback.saved_success'));
      setTimeout(() => setSuccessMsg(''), 2500);
    } catch {}
  };

  const handleEnableDevicePush = async () => {
    const uid = user?.id || profile.id;
    if (!uid || pushBusy) return;
    setPushBusy(true);
    setPushStatusMsg(null);
    try {
      const res = await subscribeToWebPush(uid, profile.role === 'admin');
      setPushPerm(res.permission);
      if (res.ok) {
        setPushStatusMsg({
          type: 'success',
          text: 'এই ডিভাইসে ব্যাকগ্রাউন্ড পুশ নোটিফিকেশন চালু হয়েছে।',
        });
      } else if (res.reason === 'denied') {
        setPushStatusMsg({
          type: 'error',
          text: 'ব্রাউজারে নোটিফিকেশন ব্লক করা আছে। অ্যাড্রেস বারের সেটিংস থেকে Allow করুন।',
        });
      } else if (res.reason === 'missing_vapid') {
        setPushStatusMsg({
          type: 'error',
          text: 'এই মুহূর্তে ব্যাকগ্রাউন্ড পুশ নোটিফিকেশন চালু করা যাচ্ছে না। অনুগ্রহ করে পরে আবার চেষ্টা করুন।',
        });
      } else if (res.reason === 'unsupported') {
        setPushStatusMsg({
          type: 'error',
          text: 'এই ব্রাউজারে ব্যাকগ্রাউন্ড Web Push সমর্থিত নয়।',
        });
      }
    } finally {
      setPushBusy(false);
    }
  };

  const handleDisableDevicePush = async () => {
    const uid = user?.id || profile.id;
    if (!uid || pushBusy) return;
    setPushBusy(true);
    setPushStatusMsg(null);
    try {
      await unsubscribeWebPush(uid);
      setPushStatusMsg({
        type: 'success',
        text: 'এই ডিভাইসের পুশ সাবস্ক্রিপশন সরানো হয়েছে।',
      });
    } finally {
      setPushBusy(false);
    }
  };

  const handleSendTestPush = async () => {
    if (testPushBusy) return;
    setTestPushBusy(true);
    setPushStatusMsg(null);
    try {
      const res = await sendTestWebPush();
      if (res.ok) {
        setPushStatusMsg({
          type: 'success',
          text: `টেস্ট পুশ পাঠানো হয়েছে (${res.sent || 1}টি ডিভাইস)। আপনার ফোনের নোটিফিকেশন বার চেক করুন।`,
        });
      } else {
        setPushStatusMsg({
          type: 'error',
          text: res.error || 'টেস্ট পুশ পাঠানো যায়নি।',
        });
      }
    } finally {
      setTestPushBusy(false);
    }
  };

  const showIosHint = isIosDevice() && !isStandalonePwa();

  const editButton = (
    <Link
      to="/dashboard/settings/profile/notifications/edit"
      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-white hover:bg-zinc-50 text-zinc-900 rounded-[8px] text-xs font-semibold transition-colors"
    >
      <Pencil className="w-3.5 h-3.5 text-[#104b98]" strokeWidth={1.5} />
      <span>{t('actions.edit')}</span>
    </Link>
  );

  return (
    <ProfileLayout
      title={t('categories.notifications_title')}
      subtitle={t('categories.notifications_desc')}
      showBack
      actionButton={editButton}
    >
      <div className="space-y-4">
        {successMsg && (
          <div className="p-3 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-xl text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2 font-semibold">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" strokeWidth={1.5} />
            <span>{successMsg}</span>
          </div>
        )}

        {/* Real Browser / Mobile Device Web Push Card */}
        <div className="bg-white dark:bg-[#111113] rounded-xl border border-zinc-200 dark:border-zinc-800 p-4 sm:p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-[8px] bg-sky-50 dark:bg-sky-950/50 text-[#104b98] dark:text-sky-400 flex items-center justify-center shrink-0">
                {showIosHint ? <Smartphone className="w-5 h-5" strokeWidth={1.5} /> : <BellRing className="w-5 h-5" strokeWidth={1.5} />}
              </div>
              <div className="min-w-0">
                <h3 className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-zinc-100">
                  মোবাইল ও ব্রাউজার পুশ নোটিফিকেশন (Web Push)
                </h3>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
                  {showIosHint
                    ? 'iPhone/iPad-এ পুশ পেতে Share -> Add to Home Screen দিয়ে অ্যাপটি ওপেন করে অনুমতি দিন।'
                    : !pushSupported
                    ? 'এই ব্রাউজারে ব্যাকগ্রাউন্ড Web Push সমর্থিত নয় (Chrome বা PWA ব্যবহার করুন)।'
                    : pushPerm === 'granted'
                    ? 'ব্রাউজারে অনুমতি চালু আছে — ট্যাব বন্ধ থাকলেও অর্ডার ও সাপোর্ট আপডেট পাবেন।'
                    : pushPerm === 'denied'
                    ? 'ব্রাউজারে নোটিফিকেশন ব্লক করা আছে। অ্যাড্রেস বারের লক আইকন থেকে Allow করুন।'
                    : 'অর্ডার, সাপোর্ট উত্তর ও উইথড্রয়াল আপডেট সরাসরি ফোনের নোটিফিকেশন বারে পেতে চালু করুন।'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {pushSupported && !showIosHint && pushPerm !== 'denied' && (
                pushPerm === 'granted' ? (
                  <>
                    <GlassButton
                      type="button"
                      disabled={testPushBusy}
                      onClick={handleSendTestPush}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] bg-[#104b98] hover:bg-[#0d3d7d] text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60"
                     material="tinted" tint={0.5}>
                      {testPushBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
                      ) : (
                        <Send className="w-3.5 h-3.5" strokeWidth={1.5} />
                      )}
                      <span>টেস্ট পুশ পাঠান</span>
                    </GlassButton>
                    <GlassButton
                      type="button"
                      disabled={pushBusy}
                      onClick={handleEnableDevicePush}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60"
                     material="tinted" tint={0.5}>
                      ডিভাইস সিঙ্ক করুন
                    </GlassButton>
                    <GlassButton
                      type="button"
                      disabled={pushBusy}
                      onClick={handleDisableDevicePush}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 text-rose-700 dark:text-rose-300 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60"
                     material="tinted" tint={0.5}>
                      বন্ধ করুন
                    </GlassButton>
                  </>
                ) : (
                  <GlassButton
                    type="button"
                    disabled={pushBusy}
                    onClick={handleEnableDevicePush}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60"
                   material="tinted" tint={0.5}>
                    {pushBusy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
                    ) : (
                      <BellRing className="w-3.5 h-3.5" strokeWidth={1.5} />
                    )}
                    <span>পুশ নোটিফিকেশন চালু করুন</span>
                  </GlassButton>
                )
              )}
            </div>
          </div>

          {pushStatusMsg && (
            <div
              className={`p-2.5 rounded-[10px] text-xs font-semibold flex items-center gap-2 ${
                pushStatusMsg.type === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                  : 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
              }`}
            >
              {pushStatusMsg.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" strokeWidth={1.5} />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0" strokeWidth={1.5} />
              )}
              <span>{pushStatusMsg.text}</span>
            </div>
          )}
        </div>

        <div className="bg-white dark:bg-[#111113] rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
          <div className="flex items-center gap-2.5 px-4 sm:px-5 py-3.5 border-b border-zinc-200 dark:border-zinc-800">
            <div className="w-8 h-8 rounded-[8px] bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-400 flex items-center justify-center shrink-0">
              <Bell className="w-4 h-4" strokeWidth={1.5} />
            </div>
            <h3 className="text-sm sm:text-base font-bold text-zinc-900 dark:text-zinc-100">
              {t('categories.notifications_title')}
            </h3>
          </div>

          <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
            {/* 1. Order Updates */}
            <div className="p-4 sm:p-5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-10 h-10 rounded-[8px] bg-sky-50 text-[#104b98] dark:bg-sky-950/60 dark:text-sky-400 flex items-center justify-center shrink-0">
                  <ShoppingBag className="w-5 h-5" strokeWidth={1.5} />
                </div>
                <div className="min-w-0">
                  <h4 className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-zinc-100 truncate">
                    {t('notifications.order_title')}
                  </h4>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                    {t('notifications.order_desc')}
                  </p>
                </div>
              </div>

              <GlassButton
                type="button"
                role="switch"
                aria-checked={prefs.order_updates}
                disabled={isUpdatingNotifications}
                onClick={() => handleQuickToggle('order_updates')}
                className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                  prefs.order_updates
                    ? 'bg-[#104b98]'
                    : 'bg-zinc-200 dark:bg-zinc-700'
                }`}
               material="tinted" tint={0.5}>
                <div
                  className={`bg-white w-4.5 h-4.5 rounded-full shadow-xs transform transition-transform ${
                    prefs.order_updates ? 'translate-x-5.5' : 'translate-x-0'
                  }`}
                />
              </GlassButton>
            </div>

            {/* 2. Balance & Payout */}
            <div className="p-4 sm:p-5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-10 h-10 rounded-[8px] bg-emerald-50 text-[#059669] dark:bg-emerald-950/60 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <CreditCard className="w-5 h-5" strokeWidth={1.5} />
                </div>
                <div className="min-w-0">
                  <h4 className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-zinc-100 truncate">
                    {t('notifications.balance_title')}
                  </h4>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                    {t('notifications.balance_desc')}
                  </p>
                </div>
              </div>

              <GlassButton
                type="button"
                role="switch"
                aria-checked={prefs.balance_payout}
                disabled={isUpdatingNotifications}
                onClick={() => handleQuickToggle('balance_payout')}
                className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                  prefs.balance_payout
                    ? 'bg-[#104b98]'
                    : 'bg-zinc-200 dark:bg-zinc-700'
                }`}
               material="tinted" tint={0.5}>
                <div
                  className={`bg-white w-4.5 h-4.5 rounded-full shadow-xs transform transition-transform ${
                    prefs.balance_payout ? 'translate-x-5.5' : 'translate-x-0'
                  }`}
                />
              </GlassButton>
            </div>

            {/* 3. Product Announcements */}
            <div className="p-4 sm:p-5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-10 h-10 rounded-[8px] bg-orange-50 text-[#c2410c] dark:bg-orange-950/60 dark:text-orange-400 flex items-center justify-center shrink-0">
                  <Megaphone className="w-5 h-5" strokeWidth={1.5} />
                </div>
                <div className="min-w-0">
                  <h4 className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-zinc-100 truncate">
                    {t('notifications.product_title')}
                  </h4>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                    {t('notifications.product_desc')}
                  </p>
                </div>
              </div>

              <GlassButton
                type="button"
                role="switch"
                aria-checked={prefs.product_announcements}
                disabled={isUpdatingNotifications}
                onClick={() => handleQuickToggle('product_announcements')}
                className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                  prefs.product_announcements
                    ? 'bg-[#104b98]'
                    : 'bg-zinc-200 dark:bg-zinc-700'
                }`}
               material="tinted" tint={0.5}>
                <div
                  className={`bg-white w-4.5 h-4.5 rounded-full shadow-xs transform transition-transform ${
                    prefs.product_announcements
                      ? 'translate-x-5.5'
                      : 'translate-x-0'
                  }`}
                />
              </GlassButton>
            </div>

            {/* 4. Marketing Promos */}
            <div className="p-4 sm:p-5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-10 h-10 rounded-[8px] bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300 flex items-center justify-center shrink-0">
                  <Tag className="w-5 h-5" strokeWidth={1.5} />
                </div>
                <div className="min-w-0">
                  <h4 className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-zinc-100 truncate">
                    {t('notifications.promo_title')}
                  </h4>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                    {t('notifications.promo_desc')}
                  </p>
                </div>
              </div>

              <GlassButton
                type="button"
                role="switch"
                aria-checked={prefs.marketing_promos}
                disabled={isUpdatingNotifications}
                onClick={() => handleQuickToggle('marketing_promos')}
                className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                  prefs.marketing_promos
                    ? 'bg-[#104b98]'
                    : 'bg-zinc-200 dark:bg-zinc-700'
                }`}
               material="tinted" tint={0.5}>
                <div
                  className={`bg-white w-4.5 h-4.5 rounded-full shadow-xs transform transition-transform ${
                    prefs.marketing_promos
                      ? 'translate-x-5.5'
                      : 'translate-x-0'
                  }`}
                />
              </GlassButton>
            </div>
          </div>
        </div>
      </div>
    </ProfileLayout>
  );
}
