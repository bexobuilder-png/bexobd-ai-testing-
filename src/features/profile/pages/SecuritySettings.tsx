import React, { useState, useEffect, FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  Lock,
  Smartphone,
  Mail,
  Shield,
  ChevronRight,
  ChevronDown,
  Lightbulb,
  Fingerprint,
  KeyRound,
  Trash2,
  Plus,
  Copy,
  Check,
  AlertCircle,
  CheckCircle2,
  RefreshCw,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ProfileLayout } from '../components/ProfileLayout';
import { ProfileDetailSkeleton } from '../components/ProfileSkeleton';
import { useProfileManagement } from '../hooks/useProfileManagement';
import { maskEmail, maskPhoneNumber } from '../utils/profileFormatters';
import { useAuth } from '../../../contexts/AuthContext';
import {
  biometricAuthService,
  isPasskeyGateRequired,
  type PasskeyStatusSnapshot,
} from '../../../lib/biometricAuthService';
import BiometricSetupModal from '../../../components/biometric/BiometricSetupModal';
import { GlassButton } from '@/components/liquid-glass';

export function SecuritySettings() {
  const { t, i18n } = useTranslation();
  const currentLang = i18n.language?.startsWith('bn') ? 'bn' : 'en';
  const { profile, isLoading, isError, refetch } = useProfileManagement();
  const { user, passkeySnapshot, recheckPasskeyStatus, signOut } = useAuth();

  const [panelOpen, setPanelOpen] = useState(false);
  const [statusData, setStatusData] = useState<PasskeyStatusSnapshot | null>(passkeySnapshot);
  const [loadingPasskeys, setLoadingPasskeys] = useState(false);
  const [showSetupModal, setShowSetupModal] = useState(false);

  // Action flows inside Passkey panel
  const [activeAction, setActiveAction] = useState<
    null | 'disable_passkey' | 'revoke_cred' | 'backup_codes' | 'lost_recovery'
  >(null);
  const [revokeTargetId, setRevokeTargetId] = useState<string>('');
  const [actionPassword, setActionPassword] = useState('');
  const [actionOtp, setActionOtp] = useState('');
  const [otpSending, setOtpSending] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [passkeyError, setPasskeyError] = useState('');
  const [passkeySuccess, setPasskeySuccess] = useState('');
  const [generatedCodes, setGeneratedCodes] = useState<string[]>([]);
  const [copiedCodes, setCopiedCodes] = useState(false);

  useEffect(() => {
    if (passkeySnapshot) {
      setStatusData(passkeySnapshot);
    }
  }, [passkeySnapshot]);

  const refreshPasskeyData = async () => {
    setLoadingPasskeys(true);
    try {
      const snap = await biometricAuthService.getStatus();
      setStatusData(snap);
      await recheckPasskeyStatus();
    } catch {
      // Safe fallback to default OFF without locking out the user
      setStatusData(null);
    } finally {
      setLoadingPasskeys(false);
    }
  };

  useEffect(() => {
    if (panelOpen) {
      void refreshPasskeyData();
    }
  }, [panelOpen]);

  const resetActionForm = () => {
    setActiveAction(null);
    setRevokeTargetId('');
    setActionPassword('');
    setActionOtp('');
    setOtpSent(false);
    setPasskeyError('');
  };

  const handleSendOtp = async () => {
    setPasskeyError('');
    setOtpSending(true);
    try {
      await biometricAuthService.sendReauthOtp();
      setOtpSent(true);
    } catch (err: any) {
      setPasskeyError(err?.message || 'ইমেইলে ওটিপি পাঠানো যায়নি।');
    } finally {
      setOtpSending(false);
    }
  };

  const handleTogglePasskey = async () => {
    setPasskeyError('');
    setPasskeySuccess('');
    const isEnabled = isPasskeyGateRequired(statusData);
    const hasEnrolledCreds =
      Boolean(statusData?.hasActivePasskeys) &&
      Array.isArray(statusData?.credentials) &&
      statusData.credentials.length > 0;

    if (!isEnabled) {
      if (hasEnrolledCreds) {
        setActionBusy(true);
        try {
          await biometricAuthService.togglePasskey(true);
          setPasskeySuccess('পাসকি সিকিউরিটি চালু (ON) করা হয়েছে।');
          await refreshPasskeyData();
        } catch (err: any) {
          if (err?.payload?.requiresRegistration) {
            setShowSetupModal(true);
          } else {
            setPasskeyError(err?.message || 'পাসকি চালু করা যায়নি।');
          }
        } finally {
          setActionBusy(false);
        }
        return;
      }
      // Turning ON requires creating a passkey in Security Settings fingerprint modal first
      setShowSetupModal(true);
      return;
    }

    // Turning OFF requires password + email OTP
    setActionPassword('');
    setActionOtp('');
    setOtpSent(false);
    setActiveAction('disable_passkey');
  };

  const handleDisableSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setPasskeyError('');
    setPasskeySuccess('');
    if (!actionPassword || !actionOtp.trim()) {
      setPasskeyError('পাসকি বন্ধ করতে পাসওয়ার্ড এবং ইমেইল ওটিপি উভয়ই আবশ্যক।');
      return;
    }
    setActionBusy(true);
    try {
      await biometricAuthService.togglePasskey(false, {
        password: actionPassword,
        otpCode: actionOtp.trim(),
      });
      resetActionForm();
      setGeneratedCodes([]);
      setPasskeySuccess('পাসকি সিকিউরিটি বন্ধ করা হয়েছে এবং সকল স্টেপ-আপ সেশন বাতিল হয়েছে।');
      await refreshPasskeyData();
    } catch (err: any) {
      setPasskeyError(err?.message || 'পাসকি বন্ধ করা যায়নি।');
    } finally {
      setActionBusy(false);
    }
  };

  const handleRevokeSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!revokeTargetId) return;
    setPasskeyError('');
    setPasskeySuccess('');
    if (!actionPassword && !actionOtp.trim()) {
      setPasskeyError('পাসওয়ার্ড অথবা ইমেইল ওটিপি দিয়ে যাচাই করুন।');
      return;
    }
    setActionBusy(true);
    try {
      await biometricAuthService.revokePasskey(revokeTargetId, {
        password: actionPassword || undefined,
        otpCode: actionOtp.trim() || undefined,
      });
      resetActionForm();
      setPasskeySuccess('নির্বাচিত ডিভাইস পাসকি বাতিল করা হয়েছে।');
      await refreshPasskeyData();
    } catch (err: any) {
      setPasskeyError(err?.message || 'পাসকি বাতিল করা যায়নি।');
    } finally {
      setActionBusy(false);
    }
  };

  const handleGenerateBackupCodesSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setPasskeyError('');
    setPasskeySuccess('');
    if (!actionPassword && !actionOtp.trim()) {
      setPasskeyError('পাসওয়ার্ড অথবা ইমেইল ওটিপি দিয়ে যাচাই করুন।');
      return;
    }
    setActionBusy(true);
    try {
      const codes = await biometricAuthService.generateBackupCodes({
        password: actionPassword || undefined,
        otpCode: actionOtp.trim() || undefined,
      });
      setGeneratedCodes(codes);
      resetActionForm();
      setPasskeySuccess('নতুন এককালীন ব্যাকআপ কোড তৈরি হয়েছে। অনুগ্রহ করে নিরাপদ স্থানে সংরক্ষণ করুন।');
      await refreshPasskeyData();
    } catch (err: any) {
      setPasskeyError(err?.message || 'ব্যাকআপ কোড তৈরি করা যায়নি।');
    } finally {
      setActionBusy(false);
    }
  };

  const handleRecoverySubmit = async (e: FormEvent) => {
    e.preventDefault();
    setPasskeyError('');
    setPasskeySuccess('');
    if (!actionPassword || !actionOtp.trim()) {
      setPasskeyError('পাসওয়ার্ড এবং ইমেইল ওটিপি উভয়ই আবশ্যক।');
      return;
    }
    const coolingDate = statusData?.recoveryRequest?.cooling_until
      ? new Date(statusData.recoveryRequest.cooling_until)
      : null;
    const canComplete = Boolean(coolingDate && Date.now() >= coolingDate.getTime());

    setActionBusy(true);
    try {
      if (canComplete) {
        await biometricAuthService.completeLostDeviceRecovery({
          password: actionPassword,
          otpCode: actionOtp.trim(),
        });
        resetActionForm();
        setPasskeySuccess('লস্ট-ডিভাইস রিকভারি সম্পন্ন হয়েছে এবং পুরনো পাসকি রিসেট করা হয়েছে।');
        await refreshPasskeyData();
      } else {
        await biometricAuthService.requestLostDeviceRecovery({
          password: actionPassword,
          otpCode: actionOtp.trim(),
        });
        resetActionForm();
        setPasskeySuccess('লস্ট-ডিভাইস রিকভারি শুরু হয়েছে। নিরাপত্তার জন্য সব সেশন লগআউট হচ্ছে...');
        setTimeout(() => {
          void signOut();
        }, 2000);
      }
    } catch (err: any) {
      setPasskeyError(err?.message || 'রিকভারি অনুরোধ সম্পন্ন করা যায়নি।');
    } finally {
      setActionBusy(false);
    }
  };

  const handleCopyCodes = async () => {
    if (generatedCodes.length === 0) return;
    try {
      await navigator.clipboard.writeText(generatedCodes.join('\n'));
      setCopiedCodes(true);
      setTimeout(() => setCopiedCodes(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  if (isLoading) {
    return (
      <ProfileLayout
        title={t('categories.security_title')}
        subtitle={t('categories.security_desc')}
        showBack
      >
        <ProfileDetailSkeleton />
      </ProfileLayout>
    );
  }

  if (isError || !profile) {
    return (
      <ProfileLayout title={t('categories.security_title')} showBack>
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

  const isPasskeyActive = isPasskeyGateRequired(statusData);
  const credentials = statusData?.credentials || [];
  const coolingDate = statusData?.recoveryRequest?.cooling_until
    ? new Date(statusData.recoveryRequest.cooling_until)
    : null;
  const coolingElapsed = Boolean(coolingDate && Date.now() >= coolingDate.getTime());

  return (
    <ProfileLayout
      title={t('categories.security_title')}
      subtitle={t('categories.security_desc')}
      showBack
    >
      <div className="space-y-4">
        {/* Security Status Shield Banner */}
        <div className="p-4 sm:p-5 bg-white dark:bg-[#111113] rounded-xl border border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-[10px] bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-400 flex items-center justify-center shrink-0 border border-purple-200 dark:border-purple-900/60">
              <Shield className="w-5 h-5" strokeWidth={1.5} />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-zinc-900 dark:text-zinc-100 truncate">
                {t('security_info.status_good')}
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                {t('security_info.status_desc')}
              </p>
            </div>
          </div>

          <span className="shrink-0 text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 px-3 py-1 rounded-md border border-emerald-200 dark:border-emerald-800 flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-500" />
            <span>{t('status.active')}</span>
          </span>
        </div>

        {/* Security Action Cards */}
        <div className="bg-white dark:bg-[#111113] rounded-xl border border-zinc-200 dark:border-zinc-800 divide-y divide-zinc-200/80 dark:divide-zinc-800 overflow-hidden">
          {/* 1. Change Password Action */}
          <Link
            to="/dashboard/settings/profile/security/password"
            className="group flex items-center justify-between p-4 sm:p-5 hover:bg-zinc-50 dark:hover:bg-zinc-900/60 transition-colors"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-10 h-10 rounded-[8px] bg-purple-50 text-purple-700 dark:bg-purple-950/70 dark:text-purple-400 flex items-center justify-center shrink-0">
                <Lock className="w-5 h-5" strokeWidth={1.5} />
              </div>
              <div className="min-w-0 space-y-0.5">
                <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 group-hover:text-[#c2410c] dark:group-hover:text-orange-400 transition-colors">
                  {t('actions.change_password')}
                </h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  {currentLang === 'bn'
                    ? 'বর্তমান পাসওয়ার্ড যাচাই করে নতুন পাসওয়ার্ড নির্ধারণ করুন'
                    : 'Verify current password and set a new secure password'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 pl-3 shrink-0">
              <span className="hidden sm:inline-block text-xs text-[#c2410c] dark:text-orange-400 font-semibold">
                {t('actions.edit')}
              </span>
              <ChevronRight className="w-4 h-4 text-zinc-400 group-hover:text-[#c2410c] dark:group-hover:text-orange-400 group-hover:translate-x-0.5 transition-all" strokeWidth={1.5} />
            </div>
          </Link>

          {/* 2. Change Mobile Action */}
          <Link
            to="/dashboard/settings/profile/security/mobile"
            className="group flex items-center justify-between p-4 sm:p-5 hover:bg-zinc-50 dark:hover:bg-zinc-900/60 transition-colors"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-10 h-10 rounded-[8px] bg-emerald-50 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <Smartphone className="w-5 h-5" strokeWidth={1.5} />
              </div>
              <div className="min-w-0 space-y-0.5">
                <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 group-hover:text-[#c2410c] dark:group-hover:text-orange-400 transition-colors">
                  {t('actions.change_mobile')}
                </h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  {currentLang === 'bn' ? 'বর্তমান নম্বর:' : 'Current:'}{' '}
                  <span className="font-mono font-bold text-zinc-800 dark:text-zinc-200 tabular-nums">
                    {maskPhoneNumber(profile.mobile_number)}
                  </span>
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 pl-3 shrink-0">
              <span className="hidden sm:inline-block text-xs text-[#c2410c] dark:text-orange-400 font-semibold">
                {t('actions.edit')}
              </span>
              <ChevronRight className="w-4 h-4 text-zinc-400 group-hover:text-[#c2410c] dark:group-hover:text-orange-400 group-hover:translate-x-0.5 transition-all" strokeWidth={1.5} />
            </div>
          </Link>

          {/* 3. Change Email Action */}
          <Link
            to="/dashboard/settings/profile/security/email"
            className="group flex items-center justify-between p-4 sm:p-5 hover:bg-zinc-50 dark:hover:bg-zinc-900/60 transition-colors"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-10 h-10 rounded-[8px] bg-blue-50 text-[#104b98] dark:bg-blue-950/70 dark:text-sky-400 flex items-center justify-center shrink-0">
                <Mail className="w-5 h-5" strokeWidth={1.5} />
              </div>
              <div className="min-w-0 space-y-0.5">
                <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 group-hover:text-[#c2410c] dark:group-hover:text-orange-400 transition-colors">
                  {t('actions.change_email')}
                </h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  {currentLang === 'bn' ? 'বর্তমান ইমেইল:' : 'Current:'}{' '}
                  <span className="font-bold text-zinc-800 dark:text-zinc-200">
                    {maskEmail(profile.email)}
                  </span>
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 pl-3 shrink-0">
              <span className="hidden sm:inline-block text-xs text-[#c2410c] dark:text-orange-400 font-semibold">
                {t('actions.edit')}
              </span>
              <ChevronRight className="w-4 h-4 text-zinc-400 group-hover:text-[#c2410c] dark:group-hover:text-orange-400 group-hover:translate-x-0.5 transition-all" strokeWidth={1.5} />
            </div>
          </Link>

          {/* 4. Optional WebAuthn Passkey Security Section */}
          <div>
            <GlassButton
              type="button"
              onClick={() => setPanelOpen((v) => !v)}
              className="w-full group flex items-center justify-between p-4 sm:p-5 hover:bg-zinc-50 dark:hover:bg-zinc-900/60 transition-colors text-left cursor-pointer"
             tint={0.5}>
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-10 h-10 rounded-[8px] bg-orange-50 text-[#c2410c] dark:bg-orange-950/60 dark:text-orange-400 flex items-center justify-center shrink-0">
                  <Fingerprint className="w-5 h-5" strokeWidth={1.5} />
                </div>
                <div className="min-w-0 space-y-0.5">
                  <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 group-hover:text-[#c2410c] dark:group-hover:text-orange-400 transition-colors">
                    পাসকি সিকিউরিটি (Passkey / Biometric)
                  </h3>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    {isPasskeyActive
                      ? `সক্রিয় · ${credentials.length}টি ডিভাইস যুক্ত`
                      : 'লগইন ও উত্তোলনে বায়োমেট্রিক পাসকি চালু করুন (ঐচ্ছিক)'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 pl-3 shrink-0">
                <span
                  className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-md border ${
                    isPasskeyActive
                      ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                      : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 border-zinc-200 dark:border-zinc-800'
                  }`}
                >
                  {isPasskeyActive ? 'ON' : 'OFF'}
                </span>
                <ChevronDown
                  className={`w-4 h-4 text-zinc-400 transition-transform ${
                    panelOpen ? 'rotate-180' : ''
                  }`}
                  strokeWidth={1.5}
                />
              </div>
            </GlassButton>

            {panelOpen && (
              <div className="px-4 sm:px-5 pb-5 pt-2 bg-zinc-50/70 dark:bg-zinc-900/40 border-t border-zinc-200/80 dark:border-zinc-800 space-y-4">
                {passkeyError && (
                  <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-[10px] flex items-start gap-2 text-xs text-rose-700 dark:text-rose-300">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.5} />
                    <span>{passkeyError}</span>
                  </div>
                )}

                {passkeySuccess && (
                  <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-[10px] flex items-start gap-2 text-xs text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.5} />
                    <span>{passkeySuccess}</span>
                  </div>
                )}

                {/* ON/OFF Control Row */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 bg-white dark:bg-[#111113] rounded-xl border border-zinc-200 dark:border-zinc-800">
                  <div>
                    <div className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-zinc-100">
                      অ্যাকাউন্ট পাসকি লক {isPasskeyActive ? 'চালু আছে (ON)' : 'বন্ধ আছে (OFF)'}
                    </div>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                      {isPasskeyActive
                        ? 'বন্ধ করতে হলে পাসওয়ার্ড ও ইমেইল ওটিপি যাচাই করতে হবে।'
                        : 'চালু করতে হলে প্রথমে আপনার ডিভাইসে একটি পাসকি নিবন্ধন করুন।'}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <GlassButton
                      type="button"
                      onClick={handleTogglePasskey}
                      disabled={loadingPasskeys || actionBusy}
                      className={`px-3.5 py-2 rounded-[10px] text-xs font-semibold transition-colors cursor-pointer ${
                        isPasskeyActive
                          ? 'bg-zinc-100 dark:bg-zinc-800 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-zinc-800 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-700'
                          : 'bg-[#c2410c] hover:bg-[#9a3412] text-white'
                      }`}
                     material="tinted" tint={0.5}>
                      {isPasskeyActive ? 'পাসকি OFF করুন' : 'পাসকি ON করুন'}
                    </GlassButton>

                    {isPasskeyActive && (
                      <GlassButton
                        type="button"
                        onClick={() => setShowSetupModal(true)}
                        className="px-3 py-2 rounded-[10px] bg-[#104b98] hover:bg-[#0d3d7d] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                       material="tinted" tint={0.5}>
                        <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
                        <span>নতুন ডিভাইস</span>
                      </GlassButton>
                    )}
                  </div>
                </div>

                {/* Registered Credentials List */}
                {loadingPasskeys ? (
                  <div className="flex items-center gap-2 text-xs text-zinc-500 py-2">
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
                    <span>পাসকি তালিকা লোড হচ্ছে...</span>
                  </div>
                ) : credentials.length > 0 ? (
                  <div className="space-y-2">
                    <div className="text-xs font-bold text-zinc-700 dark:text-zinc-300">
                      নিবন্ধিত ডিভাইস পাসকি ({credentials.length})
                    </div>
                    {credentials.map((cred) => (
                      <div
                        key={cred.id}
                        className="flex items-center justify-between gap-3 p-3 bg-white dark:bg-[#111113] rounded-xl border border-zinc-200 dark:border-zinc-800"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-zinc-900 dark:text-zinc-100 truncate">
                            {cred.device_name || 'Passkey Device'}
                          </div>
                          <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                            যুক্ত: {new Date(cred.created_at).toLocaleDateString('bn-BD')}
                            {cred.last_used_at
                              ? ` · সর্বশেষ ব্যবহার: ${new Date(cred.last_used_at).toLocaleDateString('bn-BD')}`
                              : ''}
                          </div>
                        </div>
                        <GlassButton
                          type="button"
                          onClick={() => {
                            resetActionForm();
                            setRevokeTargetId(cred.id);
                            setActiveAction('revoke_cred');
                          }}
                          className="p-2 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-[8px] cursor-pointer shrink-0"
                          title="বাতিল করুন"
                         tint={0.5}>
                          <Trash2 className="w-4 h-4" strokeWidth={1.5} />
                        </GlassButton>
                      </div>
                    ))}
                  </div>
                ) : null}

                {/* Backup Codes & Recovery Quick Actions */}
                {isPasskeyActive && (
                  <div className="flex flex-wrap gap-2">
                    <GlassButton
                      type="button"
                      onClick={() => {
                        resetActionForm();
                        setActiveAction('backup_codes');
                      }}
                      className="px-3 py-2 rounded-[10px] bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 hover:border-[#c2410c]/50 text-xs font-semibold text-zinc-800 dark:text-zinc-200 inline-flex items-center gap-1.5 cursor-pointer"
                     material="tinted" tint={0.5}>
                      <KeyRound className="w-3.5 h-3.5 text-[#c2410c]" strokeWidth={1.5} />
                      <span>
                        ব্যাকআপ কোড তৈরি করুন (অবশিষ্ট: {statusData?.backupCodesRemaining ?? 0})
                      </span>
                    </GlassButton>

                    <GlassButton
                      type="button"
                      onClick={() => {
                        resetActionForm();
                        setActiveAction('lost_recovery');
                      }}
                      className="px-3 py-2 rounded-[10px] bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 hover:border-rose-400 text-xs font-semibold text-zinc-700 dark:text-zinc-300 cursor-pointer"
                     material="tinted" tint={0.5}>
                      {coolingDate
                        ? coolingElapsed
                          ? 'লস্ট-ডিভাইস রিকভারি সম্পন্ন করুন'
                          : 'লস্ট-ডিভাইস রিকভারি চলমান'
                        : 'ডিভাইস হারালে রিকভারি'}
                    </GlassButton>
                  </div>
                )}

                {/* Display freshly generated one-time backup codes */}
                {generatedCodes.length > 0 && (
                  <div className="p-3.5 bg-white dark:bg-[#111113] border border-emerald-200 dark:border-emerald-800 rounded-xl space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-emerald-700 dark:text-emerald-300">
                        এককালীন ব্যাকআপ কোডসমূহ (একবারই দেখাবে)
                      </span>
                      <GlassButton
                        type="button"
                        onClick={handleCopyCodes}
                        className="px-2.5 py-1 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 rounded-md text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                       material="tinted" tint={0.5}>
                        {copiedCodes ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-600" strokeWidth={1.5} />
                            <span>কপি হয়েছে</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" strokeWidth={1.5} />
                            <span>সব কপি করুন</span>
                          </>
                        )}
                      </GlassButton>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-xs">
                      {generatedCodes.map((code) => (
                        <div
                          key={code}
                          className="p-2 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-md text-center font-bold text-zinc-900 dark:text-zinc-100"
                        >
                          {code}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Re-authentication Sub-form for Disable / Revoke / Backup / Recovery */}
                {activeAction && (
                  <form
                    onSubmit={
                      activeAction === 'disable_passkey'
                        ? handleDisableSubmit
                        : activeAction === 'revoke_cred'
                        ? handleRevokeSubmit
                        : activeAction === 'backup_codes'
                        ? handleGenerateBackupCodesSubmit
                        : handleRecoverySubmit
                    }
                    className="p-4 bg-white dark:bg-[#111113] rounded-xl border border-zinc-200 dark:border-zinc-800 space-y-3"
                  >
                    <div className="text-xs font-bold text-zinc-900 dark:text-zinc-100">
                      {activeAction === 'disable_passkey'
                        ? 'পাসকি OFF করতে পাসওয়ার্ড ও ইমেইল ওটিপি যাচাই করুন'
                        : activeAction === 'revoke_cred'
                        ? 'পাসকি বাতিল করতে পরিচয় যাচাই করুন'
                        : activeAction === 'backup_codes'
                        ? 'নতুন ব্যাকআপ কোড তৈরি করতে পরিচয় যাচাই করুন'
                        : coolingElapsed
                        ? 'লস্ট-ডিভাইস রিকভারি সম্পন্ন করুন'
                        : 'লস্ট-ডিভাইস রিকভারি শুরু করুন (২৪ ঘণ্টা কুলিং ও সেশন লগআউট)'}
                    </div>

                    <input
                      type="password"
                      value={actionPassword}
                      onChange={(e) => setActionPassword(e.target.value)}
                      placeholder="অ্যাকাউন্ট লগইন পাসওয়ার্ড"
                      className="w-full px-3 py-2 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs focus:outline-none focus:border-[#c2410c]"
                      required={activeAction === 'disable_passkey' || activeAction === 'lost_recovery'}
                    />

                    <div className="flex gap-2">
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        value={actionOtp}
                        onChange={(e) => setActionOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder={
                          activeAction === 'disable_passkey' || activeAction === 'lost_recovery'
                            ? '৬ সংখ্যার ইমেইল ওটিপি (আবশ্যক)'
                            : '৬ সংখ্যার ইমেইল ওটিপি (ঐচ্ছিক যদি পাসওয়ার্ড দেন)'
                        }
                        className="flex-1 px-3 py-2 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs font-mono focus:outline-none focus:border-[#c2410c]"
                        required={activeAction === 'disable_passkey' || activeAction === 'lost_recovery'}
                      />
                      <GlassButton
                        type="button"
                        onClick={handleSendOtp}
                        disabled={otpSending}
                        className="px-3 py-2 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-xs font-semibold rounded-[10px] cursor-pointer shrink-0"
                       material="tinted" tint={0.5}>
                        {otpSending ? 'পাঠাচ্ছে...' : otpSent ? 'পুনরায়' : 'ওটিপি পাঠান'}
                      </GlassButton>
                    </div>

                    <div className="flex justify-end gap-2 pt-1">
                      <GlassButton
                        type="button"
                        onClick={resetActionForm}
                        className="px-3.5 py-2 bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 text-xs font-semibold rounded-[10px] cursor-pointer"
                       material="tinted" tint={0.5}>
                        বাতিল
                      </GlassButton>
                      <GlassButton
                        type="submit"
                        disabled={actionBusy}
                        className="px-4 py-2 bg-[#c2410c] hover:bg-[#9a3412] disabled:opacity-50 text-white text-xs font-semibold rounded-[10px] cursor-pointer"
                       material="tinted" tint={0.5}>
                        {actionBusy ? 'প্রসেস হচ্ছে...' : 'নিশ্চিত করুন'}
                      </GlassButton>
                    </div>
                  </form>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Security Recommendations Callout */}
        <div className="p-3.5 sm:p-4 bg-zinc-50 dark:bg-zinc-900/70 rounded-xl border border-zinc-200 dark:border-zinc-800 flex items-start gap-3">
          <div className="w-8 h-8 rounded-[8px] bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0 mt-0.5">
            <Lightbulb className="w-4 h-4" strokeWidth={1.5} />
          </div>
          <div className="space-y-1.5 text-xs">
            <h4 className="font-bold text-zinc-900 dark:text-zinc-100">
              {t('security_info.tips_title')}
            </h4>
            <ul className="text-zinc-600 dark:text-zinc-300 space-y-1 list-disc list-inside leading-relaxed">
              <li>{t('security_info.tip_1')}</li>
              <li>{t('security_info.tip_2')}</li>
              <li>{t('security_info.tip_3')}</li>
            </ul>
          </div>
        </div>
      </div>

      <BiometricSetupModal
        isOpen={showSetupModal}
        onClose={() => setShowSetupModal(false)}
        userId={profile.id}
        userEmail={user?.email || profile.email || ''}
        userName={profile.personal_name || ''}
        onSuccess={async () => {
          setShowSetupModal(false);
          setPasskeySuccess('নতুন সার্ভার-ভেরিফাইড পাসকি সফলভাবে যুক্ত হয়েছে।');
          await refreshPasskeyData();
        }}
      />
    </ProfileLayout>
  );
}
