import React, { useState } from 'react';
import {
  ShoppingBag,
  CreditCard,
  Megaphone,
  Tag,
  CheckCircle2,
  AlertCircle,
  Bell,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { NotificationPreferences } from '../types';
import { FormActions } from '../components/FormActions';
import { UnsavedChangesDialog } from '../components/UnsavedChangesDialog';
import { GlassButton } from '@/components/liquid-glass';

interface NotificationPreferencesFormProps {
  initialPreferences?: NotificationPreferences;
  onSubmit: (prefs: NotificationPreferences) => Promise<void>;
  onCancel: () => void;
}

export function NotificationPreferencesForm({
  initialPreferences,
  onSubmit,
  onCancel,
}: NotificationPreferencesFormProps) {
  const { t } = useTranslation();
  const [preferences, setPreferences] = useState<NotificationPreferences>({
    order_updates: initialPreferences?.order_updates ?? true,
    balance_payout: initialPreferences?.balance_payout ?? true,
    product_announcements: initialPreferences?.product_announcements ?? true,
    marketing_promos: initialPreferences?.marketing_promos ?? false,
  });

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitSuccess, setSubmitSuccess] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [showUnsavedDialog, setShowUnsavedDialog] = useState(false);

  const isDirty =
    preferences.order_updates !== (initialPreferences?.order_updates ?? true) ||
    preferences.balance_payout !== (initialPreferences?.balance_payout ?? true) ||
    preferences.product_announcements !==
      (initialPreferences?.product_announcements ?? true) ||
    preferences.marketing_promos !==
      (initialPreferences?.marketing_promos ?? false);

  const togglePreference = (key: keyof NotificationPreferences) => {
    setPreferences((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setSubmitSuccess('');
    setSubmitError('');

    try {
      await onSubmit(preferences);
      setSubmitSuccess(t('feedback.saved_success'));
      setTimeout(() => {
        onCancel();
      }, 1500);
    } catch (err: any) {
      setSubmitError(err.message || t('feedback.error_generic'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCancelClick = () => {
    if (isDirty) {
      setShowUnsavedDialog(true);
    } else {
      onCancel();
    }
  };

  return (
    <>
      <form
        onSubmit={handleSubmit}
        className="bg-white dark:bg-[#111113] rounded-xl border border-zinc-200 dark:border-zinc-800 p-4 sm:p-6 space-y-5"
      >
        {/* Section Card Title */}
        <div className="flex items-center gap-2.5 pb-3 border-b border-zinc-200 dark:border-zinc-800">
          <div className="w-8 h-8 rounded-[8px] bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-400 flex items-center justify-center shrink-0">
            <Bell className="w-4 h-4" strokeWidth={1.5} />
          </div>
          <h2 className="text-sm sm:text-base font-bold text-zinc-900 dark:text-zinc-100">
            {t('categories.notifications_title')}
          </h2>
        </div>

        {submitError && (
          <div className="p-3 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 rounded-[10px] text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2 font-medium">
            <AlertCircle className="w-4 h-4 shrink-0" strokeWidth={1.5} />
            <span>{submitError}</span>
          </div>
        )}

        {submitSuccess && (
          <div className="p-3 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 rounded-[10px] text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2 font-medium">
            <CheckCircle2 className="w-4 h-4 shrink-0" strokeWidth={1.5} />
            <span>{submitSuccess}</span>
          </div>
        )}

        <div className="space-y-3">
          {/* 1. Order Updates Toggle */}
          <div className="flex items-center justify-between p-3.5 bg-zinc-50 dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800">
            <div className="flex items-start gap-3 min-w-0 pr-3">
              <div className="w-9 h-9 rounded-[8px] bg-sky-50 text-[#104b98] dark:bg-sky-950/60 dark:text-sky-400 flex items-center justify-center shrink-0 mt-0.5">
                <ShoppingBag className="w-4 h-4" strokeWidth={1.5} />
              </div>
              <div className="min-w-0">
                <h4 className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-zinc-100">
                  {t('notifications.order_title')}
                </h4>
                <p className="text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400">
                  {t('notifications.order_desc')}
                </p>
              </div>
            </div>

            <GlassButton
              type="button"
              role="switch"
              aria-checked={preferences.order_updates}
              onClick={() => togglePreference('order_updates')}
              className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                preferences.order_updates
                  ? 'bg-[#104b98]'
                  : 'bg-zinc-200 dark:bg-zinc-700'
              }`}
             material="tinted" tint={0.5}>
              <div
                className={`bg-white w-4.5 h-4.5 rounded-full shadow-xs transform transition-transform ${
                  preferences.order_updates
                    ? 'translate-x-5.5'
                    : 'translate-x-0'
                }`}
              />
            </GlassButton>
          </div>

          {/* 2. Balance & Payout Toggle */}
          <div className="flex items-center justify-between p-3.5 bg-zinc-50 dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800">
            <div className="flex items-start gap-3 min-w-0 pr-3">
              <div className="w-9 h-9 rounded-[8px] bg-emerald-50 text-[#059669] dark:bg-emerald-950/60 dark:text-emerald-400 flex items-center justify-center shrink-0 mt-0.5">
                <CreditCard className="w-4 h-4" strokeWidth={1.5} />
              </div>
              <div className="min-w-0">
                <h4 className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-zinc-100">
                  {t('notifications.balance_title')}
                </h4>
                <p className="text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400">
                  {t('notifications.balance_desc')}
                </p>
              </div>
            </div>

            <GlassButton
              type="button"
              role="switch"
              aria-checked={preferences.balance_payout}
              onClick={() => togglePreference('balance_payout')}
              className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                preferences.balance_payout
                  ? 'bg-[#104b98]'
                  : 'bg-zinc-200 dark:bg-zinc-700'
              }`}
             material="tinted" tint={0.5}>
              <div
                className={`bg-white w-4.5 h-4.5 rounded-full shadow-xs transform transition-transform ${
                  preferences.balance_payout
                    ? 'translate-x-5.5'
                    : 'translate-x-0'
                }`}
              />
            </GlassButton>
          </div>

          {/* 3. Product Announcements */}
          <div className="flex items-center justify-between p-3.5 bg-zinc-50 dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800">
            <div className="flex items-start gap-3 min-w-0 pr-3">
              <div className="w-9 h-9 rounded-[8px] bg-orange-50 text-[#c2410c] dark:bg-orange-950/60 dark:text-orange-400 flex items-center justify-center shrink-0 mt-0.5">
                <Megaphone className="w-4 h-4" strokeWidth={1.5} />
              </div>
              <div className="min-w-0">
                <h4 className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-zinc-100">
                  {t('notifications.product_title')}
                </h4>
                <p className="text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400">
                  {t('notifications.product_desc')}
                </p>
              </div>
            </div>

            <GlassButton
              type="button"
              role="switch"
              aria-checked={preferences.product_announcements}
              onClick={() => togglePreference('product_announcements')}
              className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                preferences.product_announcements
                  ? 'bg-[#104b98]'
                  : 'bg-zinc-200 dark:bg-zinc-700'
              }`}
             material="tinted" tint={0.5}>
              <div
                className={`bg-white w-4.5 h-4.5 rounded-full shadow-xs transform transition-transform ${
                  preferences.product_announcements
                    ? 'translate-x-5.5'
                    : 'translate-x-0'
                }`}
              />
            </GlassButton>
          </div>

          {/* 4. Marketing Promos */}
          <div className="flex items-center justify-between p-3.5 bg-zinc-50 dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800">
            <div className="flex items-start gap-3 min-w-0 pr-3">
              <div className="w-9 h-9 rounded-[8px] bg-zinc-200/70 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300 flex items-center justify-center shrink-0 mt-0.5">
                <Tag className="w-4 h-4" strokeWidth={1.5} />
              </div>
              <div className="min-w-0">
                <h4 className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-zinc-100">
                  {t('notifications.promo_title')}
                </h4>
                <p className="text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400">
                  {t('notifications.promo_desc')}
                </p>
              </div>
            </div>

            <GlassButton
              type="button"
              role="switch"
              aria-checked={preferences.marketing_promos}
              onClick={() => togglePreference('marketing_promos')}
              className={`w-12 h-6.5 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                preferences.marketing_promos
                  ? 'bg-[#104b98]'
                  : 'bg-zinc-200 dark:bg-zinc-700'
              }`}
             material="tinted" tint={0.5}>
              <div
                className={`bg-white w-4.5 h-4.5 rounded-full shadow-xs transform transition-transform ${
                  preferences.marketing_promos
                    ? 'translate-x-5.5'
                    : 'translate-x-0'
                }`}
              />
            </GlassButton>
          </div>
        </div>

        {/* Form Actions */}
        <FormActions
          onCancel={handleCancelClick}
          isSubmitting={isSubmitting}
          isDirty={isDirty}
          saveLabel={t('actions.save')}
        />
      </form>

      {/* Unsaved Changes Confirmation Dialog */}
      <UnsavedChangesDialog
        isOpen={showUnsavedDialog}
        onCancel={() => setShowUnsavedDialog(false)}
        onConfirmDiscard={() => {
          setShowUnsavedDialog(false);
          onCancel();
        }}
      />
    </>
  );
}
