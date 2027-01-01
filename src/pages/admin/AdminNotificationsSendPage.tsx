import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Bell,
  Send,
  Users,
  UserCheck,
  Search,
  Megaphone,
  Gift,
  AlertTriangle,
  ShieldCheck,
  Trash2,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Link2,
  X,
  Clock,
  Loader2
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { toBengaliNumber } from '../../data/categoryCatalog';
import {
  AdminNotificationPriority,
  AdminSentNotificationRecord,
  sendAdminUserNotification,
  fetchAdminSentNotificationsHistory,
  deleteAdminSentNotificationBatch,
  formatRelativeTimeBn
} from '../../lib/notificationsApi';
import { GlassButton } from '@/components/liquid-glass';

interface UserProfileOption {
  id: string;
  personal_name?: string;
  business_name?: string;
  email?: string;
  mobile_number?: string;
  avatar_url?: string;
  role?: string;
  account_status?: string;
}

const PRIORITY_OPTIONS: Array<{
  value: AdminNotificationPriority;
  label: string;
  desc: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: string | number }>;
  badgeClass: string;
}> = [
  {
    value: 'info',
    label: 'সাধারণ ঘোষণা',
    desc: 'সিস্টেম আপডেট বা নিয়মিত তথ্য',
    icon: Megaphone,
    badgeClass: 'bg-blue-50 dark:bg-blue-950/30 text-[#104b98] dark:text-blue-400 border-blue-200 dark:border-blue-900/60'
  },
  {
    value: 'important',
    label: 'গুরুত্বপূর্ণ নোটিশ',
    desc: 'জরুরি অ্যাকাউন্ট বা নীতিমালা বার্তা',
    icon: ShieldCheck,
    badgeClass: 'bg-orange-50 dark:bg-orange-950/30 text-[#c2410c] dark:text-orange-400 border-orange-200 dark:border-orange-900/60'
  },
  {
    value: 'offer',
    label: 'অফার ও ক্যাম্পেইন',
    desc: 'ডিসকাউন্ট, বোনাস বা প্রোডাক্ট অফার',
    icon: Gift,
    badgeClass: 'bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-900/60'
  },
  {
    value: 'alert',
    label: 'জরুরি সতর্কতা',
    desc: 'সার্ভিস নোটিশ বা সতর্কবার্তা',
    icon: AlertTriangle,
    badgeClass: 'bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-400 border-rose-200 dark:border-rose-900/60'
  }
];

const QUICK_ACTION_LINKS = [
  { label: 'কোনো লিংক নয়', url: '' },
  { label: 'প্রোডাক্ট পেজ', url: '/dashboard/products' },
  { label: 'অর্ডার তালিকা', url: '/dashboard/orders' },
  { label: 'অ্যাড ব্যালেন্স', url: '/dashboard/add-balance' },
  { label: 'সাপোর্ট সেন্টার', url: '/dashboard/support-center' }
];

export default function AdminNotificationsSendPage() {

  // Form state
  const [targetType, setTargetType] = useState<'all' | 'user'>('all');
  const [selectedUser, setSelectedUser] = useState<UserProfileOption | null>(null);
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [priority, setPriority] = useState<AdminNotificationPriority>('info');
  const [actionUrl, setActionUrl] = useState('');
  const [sending, setSending] = useState(false);

  // User picker state (live from Supabase profiles)
  const [users, setUsers] = useState<UserProfileOption[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [loadingUsers, setLoadingUsers] = useState(false);

  // History state
  const [history, setHistory] = useState<AdminSentNotificationRecord[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [historyFilter, setHistoryFilter] = useState<'all' | 'broadcast' | 'direct'>('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Toast feedback
  const [toast, setToast] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

  const showToast = (text: string, type: 'success' | 'error' = 'success') => {
    setToast({ text, type });
    setTimeout(() => setToast(null), 4000);
  };

  const loadHistory = useCallback(async () => {
    setLoadingHistory(true);
    try {
      const items = await fetchAdminSentNotificationsHistory();
      setHistory(items);
    } catch (err: any) {
      console.error(err);
      showToast('পাঠানো নোটিফিকেশন তালিকা লোড করতে সমস্যা হয়েছে', 'error');
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  const loadUsers = useCallback(async (searchTerm: string) => {
    setLoadingUsers(true);
    try {
      let query = supabase
        .from('profiles')
        .select('id, personal_name, business_name, email, mobile_number, avatar_url, role, account_status')
        .order('created_at', { ascending: false })
        .limit(40);

      const q = searchTerm.trim();
      if (q) {
        query = query.or(
          `personal_name.ilike.%${q}%,business_name.ilike.%${q}%,email.ilike.%${q}%,mobile_number.ilike.%${q}%`
        );
      }

      const { data, error } = await query;
      if (!error && data) {
        setUsers(data);
      }
    } catch (err) {
      console.error('Error loading users for notification picker:', err);
    } finally {
      setLoadingUsers(false);
    }
  }, []);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  useEffect(() => {
    if (targetType === 'user') {
      const timer = setTimeout(() => {
        void loadUsers(userSearch);
      }, 220);
      return () => clearTimeout(timer);
    }
  }, [targetType, userSearch, loadUsers]);

  const handleSendNotification = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!title.trim() || !message.trim()) {
      showToast('দয়া করে নোটিফিকেশনের শিরোনাম এবং বিস্তারিত বার্তা লিখুন।', 'error');
      return;
    }

    if (targetType === 'user' && !selectedUser) {
      showToast('দয়া করে তালিকা থেকে একজন নির্দিষ্ট ইউজার সিলেক্ট করুন।', 'error');
      return;
    }

    try {
      setSending(true);
      const displayName =
        selectedUser?.personal_name ||
        selectedUser?.business_name ||
        selectedUser?.email ||
        'ইউজার';

      const created = await sendAdminUserNotification({
        targetType,
        targetUserId: targetType === 'user' ? selectedUser?.id : undefined,
        targetUserName: targetType === 'user' ? displayName : undefined,
        targetUserEmail: targetType === 'user' ? selectedUser?.email : undefined,
        title: title.trim(),
        message: message.trim(),
        priority,
        actionUrl: actionUrl.trim(),
      });

      setHistory((prev) => [created, ...prev]);
      setTitle('');
      setMessage('');
      setActionUrl('');
      if (targetType === 'user') {
        showToast(`${displayName}-কে নোটিফিকেশন সফলভাবে পাঠানো হয়েছে!`);
      } else {
        showToast('সকল ইউজারের কাছে নোটিফিকেশন সফলভাবে পাঠানো হয়েছে!');
      }
    } catch (err: any) {
      console.error(err);
      showToast(err?.message || 'নোটিফিকেশন পাঠাতে সমস্যা হয়েছে।', 'error');
    } finally {
      setSending(false);
    }
  };

  const handleDeleteRecord = async (rec: AdminSentNotificationRecord) => {
    try {
      setDeletingId(rec.id);
      await deleteAdminSentNotificationBatch(rec.id);
      setHistory((prev) => prev.filter((item) => item.id !== rec.id));
      setConfirmDeleteId(null);
      showToast('নোটিফিকেশন সফলভাবে মুছে ফেলা হয়েছে।');
    } catch (err: any) {
      console.error(err);
      showToast(err?.message || 'নোটিফিকেশন মুছতে ব্যর্থ হয়েছে।', 'error');
    } finally {
      setDeletingId(null);
    }
  };

  const filteredHistory = useMemo(() => {
    if (historyFilter === 'broadcast') {
      return history.filter((h) => h.targetType === 'all');
    }
    if (historyFilter === 'direct') {
      return history.filter((h) => h.targetType === 'user');
    }
    return history;
  }, [history, historyFilter]);

  const broadcastCount = useMemo(
    () => history.filter((h) => h.targetType === 'all').length,
    [history]
  );
  const directCount = useMemo(
    () => history.filter((h) => h.targetType === 'user').length,
    [history]
  );

  return (
    <div className="space-y-5 pb-16 text-xs">
      {/* Feedback Toast */}
      {toast && (
        <div
          className={`fixed top-5 right-5 z-50 px-4 py-3 rounded-[10px] border shadow-sm flex items-center gap-2 text-xs font-semibold ${
            toast.type === 'success'
              ? 'bg-emerald-600 border-emerald-700 text-white'
              : 'bg-rose-600 border-rose-700 text-white'
          }`}
        >
          {toast.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" strokeWidth={1.5} />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" strokeWidth={1.5} />
          )}
          <span>{toast.text}</span>
        </div>
      )}

      {/* Page Header */}
      <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-[10px] bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900/60 text-[#104b98] dark:text-blue-400 flex items-center justify-center shrink-0">
            <Bell className="w-5 h-5" strokeWidth={1.5} />
          </div>
          <div>
            <p className="text-[11px] font-semibold text-[#c2410c] mb-0.5">
              নোটিফিকেশন ম্যানেজমেন্ট
            </p>
            <h1 className="text-base sm:text-lg font-bold text-zinc-900 dark:text-zinc-100 leading-tight">
              ইউজার নোটিফিকেশন পাঠান
            </h1>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              একসাথে সকল ইউজার অথবা নির্দিষ্ট কোনো ইউজারকে সরাসরি তাৎক্ষণিক নোটিফিকেশন পাঠান।
            </p>
          </div>
        </div>

        {/* Summary Counters */}
        <div className="flex flex-wrap items-center gap-2 shrink-0 text-xs tabular-nums">
          <div className="px-3 py-1.5 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-[#104b98] dark:text-blue-400 font-semibold">
            সব ইউজার: <span className="font-mono font-bold">{toBengaliNumber(broadcastCount)}</span>
          </div>
          <div className="px-3 py-1.5 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-[#c2410c] font-semibold">
            নির্দিষ্ট ইউজার: <span className="font-mono font-bold">{toBengaliNumber(directCount)}</span>
          </div>
        </div>
      </div>

      {/* Main Grid: Composer + History */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* LEFT: Notification Composer */}
        <form
          onSubmit={handleSendNotification}
          className="lg:col-span-6 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-5"
        >
          <div className="border-b border-zinc-200 dark:border-zinc-800 pb-3 flex items-center justify-between">
            <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
              <Send className="w-4 h-4 text-[#c2410c]" strokeWidth={1.5} />
              <span>নতুন নোটিফিকেশন তৈরি করুন</span>
            </h2>
          </div>

          {/* 1. Target Audience Selector */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
              প্রাপক নির্বাচন করুন
            </label>
            <div className="grid grid-cols-2 gap-2.5">
              <GlassButton
                type="button"
                onClick={() => setTargetType('all')}
                className={`p-3 rounded-[10px] border text-left transition-colors cursor-pointer flex items-center gap-2.5 ${
                  targetType === 'all'
                    ? 'bg-blue-50/60 dark:bg-blue-950/30 border-[#104b98] dark:border-blue-500'
                    : 'bg-zinc-50 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                }`}
               material="tinted" tint={0.5}>
                <div
                  className={`w-8 h-8 rounded-[8px] flex items-center justify-center shrink-0 ${
                    targetType === 'all'
                      ? 'bg-[#104b98] text-white'
                      : 'bg-white dark:bg-zinc-950 text-zinc-500 border border-zinc-200 dark:border-zinc-800'
                  }`}
                >
                  <Users className="w-4 h-4" strokeWidth={1.5} />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-zinc-900 dark:text-zinc-100">
                    সব ইউজার
                  </p>
                  <p className="text-[10px] text-zinc-500 dark:text-zinc-400 truncate">
                    সকল একাউন্টে একসাথে
                  </p>
                </div>
              </GlassButton>

              <GlassButton
                type="button"
                onClick={() => setTargetType('user')}
                className={`p-3 rounded-[10px] border text-left transition-colors cursor-pointer flex items-center gap-2.5 ${
                  targetType === 'user'
                    ? 'bg-orange-50/60 dark:bg-orange-950/30 border-[#c2410c]'
                    : 'bg-zinc-50 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                }`}
               material="tinted" tint={0.5}>
                <div
                  className={`w-8 h-8 rounded-[8px] flex items-center justify-center shrink-0 ${
                    targetType === 'user'
                      ? 'bg-[#c2410c] text-white'
                      : 'bg-white dark:bg-zinc-950 text-zinc-500 border border-zinc-200 dark:border-zinc-800'
                  }`}
                >
                  <UserCheck className="w-4 h-4" strokeWidth={1.5} />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-zinc-900 dark:text-zinc-100">
                    নির্দিষ্ট ইউজার
                  </p>
                  <p className="text-[10px] text-zinc-500 dark:text-zinc-400 truncate">
                    যেকোনো একজনকে বাছুন
                  </p>
                </div>
              </GlassButton>
            </div>
          </div>

          {/* 2. Specific User Picker */}
          {targetType === 'user' && (
            <div className="p-3.5 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-zinc-800 dark:text-zinc-200">
                  ইউজার খুঁজুন ও নির্বাচন করুন
                </span>
                {selectedUser && (
                  <GlassButton
                    type="button"
                    onClick={() => setSelectedUser(null)}
                    className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer flex items-center gap-1"
                   tint={0.5}>
                    <X className="w-3 h-3" strokeWidth={1.5} />
                    পরিবর্তন করুন
                  </GlassButton>
                )}
              </div>

              {selectedUser ? (
                <div className="p-3 rounded-[10px] bg-white dark:bg-[#111113] border border-[#c2410c] flex items-center gap-3">
                  <div className="w-9 h-9 rounded-full bg-orange-50 dark:bg-orange-950/50 text-[#c2410c] font-bold flex items-center justify-center overflow-hidden shrink-0">
                    {selectedUser.avatar_url ? (
                      <img
                        src={selectedUser.avatar_url}
                        alt={selectedUser.personal_name || 'User'}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      (selectedUser.personal_name || selectedUser.email || 'U')
                        .charAt(0)
                        .toUpperCase()
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-bold text-zinc-900 dark:text-zinc-100 truncate">
                      {selectedUser.personal_name || selectedUser.business_name || 'নাম নেই'}
                    </p>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate font-mono">
                      {selectedUser.email || 'ইমেইল নেই'}
                      {selectedUser.mobile_number ? ` · ${selectedUser.mobile_number}` : ''}
                    </p>
                  </div>
                  <span className="px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/60 text-emerald-700 dark:text-emerald-400 text-[10px] font-semibold shrink-0">
                    নির্বাচিত
                  </span>
                </div>
              ) : (
                <>
                  <div className="relative">
                    <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" strokeWidth={1.5} />
                    <input
                      type="text"
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      placeholder="নাম, ব্যবসার নাম, মোবাইল বা ইমেইল দিয়ে খুঁজুন..."
                      className="w-full h-9 pl-9 pr-8 bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs font-medium text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-[#c2410c]"
                    />
                    {userSearch && (
                      <GlassButton
                        type="button"
                        onClick={() => setUserSearch('')}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 cursor-pointer"
                       tint={0.5}>
                        <X className="w-3.5 h-3.5" strokeWidth={1.5} />
                      </GlassButton>
                    )}
                  </div>

                  <div className="max-h-52 overflow-y-auto space-y-1.5 pr-1 custom-scrollbar">
                    {loadingUsers ? (
                      <div className="py-6 text-center text-xs text-zinc-500 dark:text-zinc-400 flex items-center justify-center gap-2">
                        <Loader2 className="w-4 h-4 animate-spin text-[#c2410c]" strokeWidth={1.5} />
                        <span>ইউজার লোড হচ্ছে...</span>
                      </div>
                    ) : users.length === 0 ? (
                      <div className="py-5 text-center text-xs text-zinc-500 dark:text-zinc-400">
                        কোনো ইউজার পাওয়া যায়নি।
                      </div>
                    ) : (
                      users.map((u) => (
                        <GlassButton
                          key={u.id}
                          type="button"
                          onClick={() => setSelectedUser(u)}
                          className="w-full text-left p-2.5 rounded-[10px] bg-white dark:bg-[#111113] hover:bg-orange-50/50 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 hover:border-[#c2410c] transition-colors flex items-center gap-2.5 cursor-pointer"
                         material="tinted" tint={0.5}>
                          <div className="w-8 h-8 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 font-bold text-xs flex items-center justify-center overflow-hidden shrink-0">
                            {u.avatar_url ? (
                              <img
                                src={u.avatar_url}
                                alt={u.personal_name || 'User'}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              (u.personal_name || u.email || 'U').charAt(0).toUpperCase()
                            )}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-1.5">
                              <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                                {u.personal_name || u.business_name || 'নাম নেই'}
                              </p>
                              {u.business_name && u.personal_name && (
                                <span className="text-[10px] text-zinc-400 truncate">
                                  ({u.business_name})
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate font-mono">
                              {u.mobile_number || 'মোবাইল নেই'} · {u.email || 'ইমেইল নেই'}
                            </p>
                          </div>
                        </GlassButton>
                      ))
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {/* 3. Priority / Notification Type */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
              নোটিফিকেশনের ধরন
            </label>
            <div className="grid grid-cols-2 gap-2.5">
              {PRIORITY_OPTIONS.map((opt) => {
                const IconComp = opt.icon;
                const active = priority === opt.value;
                return (
                  <GlassButton
                    key={opt.value}
                    type="button"
                    onClick={() => setPriority(opt.value)}
                    className={`p-2.5 rounded-[10px] border text-left transition-colors cursor-pointer flex items-start gap-2.5 ${
                      active
                        ? 'border-[#104b98] dark:border-blue-500 bg-blue-50/50 dark:bg-blue-950/20'
                        : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                    }`}
                   material="tinted" tint={0.5}>
                    <span className={`p-1.5 rounded-[8px] border ${opt.badgeClass} shrink-0`}>
                      <IconComp className="w-3.5 h-3.5" strokeWidth={1.5} />
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-zinc-900 dark:text-zinc-100 truncate">
                        {opt.label}
                      </p>
                      <p className="text-[10px] text-zinc-500 dark:text-zinc-400 truncate">{opt.desc}</p>
                    </div>
                  </GlassButton>
                );
              })}
            </div>
          </div>

          {/* 4. Title */}
          <div className="space-y-1.5">
            <label htmlFor="notifTitle" className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
              নোটিফিকেশনের শিরোনাম <span className="text-rose-600 dark:text-rose-400">*</span>
            </label>
            <input
              id="notifTitle"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={120}
              required
              placeholder="যেমন: নতুন প্রোডাক্ট স্টকে এসেছে অথবা গুরুত্বপূর্ণ আপডেট"
              className="w-full h-9 px-3.5 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs font-medium text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#c2410c]"
            />
          </div>

          {/* 5. Message */}
          <div className="space-y-1.5">
            <label htmlFor="notifMessage" className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
              বিস্তারিত বার্তা <span className="text-rose-600 dark:text-rose-400">*</span>
            </label>
            <textarea
              id="notifMessage"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              rows={4}
              maxLength={800}
              required
              placeholder="ইউজাররা নোটিফিকেশনে যে বিস্তারিত মেসেজটি দেখতে পাবেন তা এখানে লিখুন..."
              className="w-full px-3.5 py-2.5 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs font-medium text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#c2410c] resize-y"
            />
            <p className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400 text-right">
              {toBengaliNumber(message.length)} / ৮০০ অক্ষর
            </p>
          </div>

          {/* 6. Optional Action Link */}
          <div className="space-y-2">
            <label htmlFor="notifLink" className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
              <Link2 className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" strokeWidth={1.5} />
              <span>অ্যাকশন লিংক (ঐচ্ছিক)</span>
            </label>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_ACTION_LINKS.map((preset) => (
                <GlassButton
                  key={preset.label}
                  type="button"
                  onClick={() => setActionUrl(preset.url)}
                  className={`px-2.5 h-7 rounded-[8px] text-[11px] font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                    actionUrl === preset.url
                      ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 border-zinc-900 dark:border-zinc-100'
                      : 'bg-zinc-50 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                  }`}
                 size="sm" material="tinted" tint={0.5}>
                  {preset.label}
                </GlassButton>
              ))}
            </div>
            <input
              id="notifLink"
              type="text"
              value={actionUrl}
              onChange={(e) => setActionUrl(e.target.value)}
              placeholder="/dashboard/products অথবা https://..."
              className="w-full h-9 px-3.5 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs font-mono text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#c2410c]"
            />
          </div>

          {/* Submit */}
          <GlassButton
            type="submit"
            disabled={sending}
            className="w-full h-10 px-4 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
           material="tinted" tint={0.5}>
            {sending ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} />
                <span>পাঠানো হচ্ছে...</span>
              </>
            ) : (
              <>
                <Send className="w-4 h-4" strokeWidth={1.5} />
                <span>
                  {targetType === 'all'
                    ? 'সব ইউজারকে নোটিফিকেশন পাঠান'
                    : 'নির্বাচিত ইউজারকে নোটিফিকেশন পাঠান'}
                </span>
              </>
            )}
          </GlassButton>
        </form>

        {/* RIGHT: Sent History */}
        <div className="lg:col-span-6 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden flex flex-col">
          <div className="p-4 sm:p-5 border-b border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                পাঠানো নোটিফিকেশনের তালিকা
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                সর্বশেষ পাঠানো ব্রডকাস্ট ও ব্যক্তিগত নোটিফিকেশনসমূহ
              </p>
            </div>
            <GlassButton
              type="button"
              onClick={() => loadHistory()}
              disabled={loadingHistory}
              className="w-8 h-8 rounded-[8px] bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 flex items-center justify-center transition-colors cursor-pointer"
              title="তালিকা রিফ্রেশ করুন"
             size="sm" material="tinted" tint={0.5}>
              <RefreshCw className={`w-4 h-4 ${loadingHistory ? 'animate-spin text-[#c2410c]' : ''}`} strokeWidth={1.5} />
            </GlassButton>
          </div>

          {/* History Filter */}
          <div className="px-4 py-2.5 bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 flex items-center gap-1.5 overflow-x-auto">
            {[
              { id: 'all' as const, label: `সব (${toBengaliNumber(history.length)})` },
              { id: 'broadcast' as const, label: `সব ইউজার (${toBengaliNumber(broadcastCount)})` },
              { id: 'direct' as const, label: `নির্দিষ্ট ইউজার (${toBengaliNumber(directCount)})` }
            ].map((tab) => (
              <GlassButton
                key={tab.id}
                type="button"
                onClick={() => setHistoryFilter(tab.id)}
                className={`px-3 h-7 rounded-[8px] text-xs font-semibold tabular-nums transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  historyFilter === tab.id
                    ? 'bg-white dark:bg-[#111113] text-[#104b98] dark:text-blue-400 border border-zinc-200 dark:border-zinc-700'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                }`}
               size="sm" material="tinted" tint={0.5}>
                {tab.label}
              </GlassButton>
            ))}
          </div>

          {/* History List */}
          <div className="divide-y divide-zinc-200 dark:divide-zinc-800 max-h-[650px] overflow-y-auto custom-scrollbar">
            {loadingHistory ? (
              <div className="py-16 text-center text-xs text-zinc-500 dark:text-zinc-400 flex flex-col items-center gap-2">
                <Loader2 className="w-6 h-6 animate-spin text-[#c2410c]" strokeWidth={1.5} />
                <span>নোটিফিকেশন ইতিহাস লোড হচ্ছে...</span>
              </div>
            ) : filteredHistory.length === 0 ? (
              <div className="py-16 px-6 text-center">
                <div className="w-11 h-11 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-400 dark:text-zinc-500 flex items-center justify-center mx-auto mb-3">
                  <Bell className="w-5 h-5" strokeWidth={1.5} />
                </div>
                <p className="text-sm font-bold text-zinc-700 dark:text-zinc-300">
                  এখনও কোনো নোটিফিকেশন পাঠানো হয়নি
                </p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                  বাম পাশের ফর্ম থেকে সব ইউজার বা নির্দিষ্ট ইউজারকে নোটিফিকেশন পাঠান।
                </p>
              </div>
            ) : (
              filteredHistory.map((item) => {
                const priorityMeta =
                  PRIORITY_OPTIONS.find((p) => p.value === item.priority) || PRIORITY_OPTIONS[0];
                const PriorityIcon = priorityMeta.icon;

                return (
                  <div key={item.id} className="p-4 hover:bg-zinc-50 dark:hover:bg-zinc-900/50 transition-colors space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-semibold ${priorityMeta.badgeClass}`}
                        >
                          <PriorityIcon className="w-3 h-3" strokeWidth={1.5} />
                          {priorityMeta.label}
                        </span>

                        {item.targetType === 'all' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-zinc-900 dark:bg-zinc-800 text-white dark:text-zinc-100 text-[10px] font-semibold">
                            <Users className="w-3 h-3" strokeWidth={1.5} />
                            সব ইউজার
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-900/60 text-[#c2410c] dark:text-orange-400 text-[10px] font-semibold">
                            <UserCheck className="w-3 h-3" strokeWidth={1.5} />
                            {item.targetUserName || item.targetUserEmail || 'নির্দিষ্ট ইউজার'}
                          </span>
                        )}
                      </div>

                      {confirmDeleteId === item.id ? (
                        <div className="flex items-center gap-1 shrink-0">
                          <GlassButton
                            type="button"
                            disabled={deletingId === item.id}
                            onClick={() => handleDeleteRecord(item)}
                            className="px-2 h-6 rounded-[8px] bg-rose-600 text-white text-[10px] font-semibold cursor-pointer hover:bg-rose-700 transition-colors"
                           material="tinted" tint={0.5}>
                            {deletingId === item.id ? 'মুছছে...' : 'নিশ্চিত'}
                          </GlassButton>
                          <GlassButton
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 h-6 rounded-[8px] bg-zinc-200 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 text-[10px] font-semibold cursor-pointer"
                           material="tinted" tint={0.5}>
                            বাতিল
                          </GlassButton>
                        </div>
                      ) : (
                        <GlassButton
                          type="button"
                          onClick={() => setConfirmDeleteId(item.id)}
                          className="p-1.5 rounded-[8px] text-zinc-400 dark:text-zinc-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer shrink-0"
                          title="মুছে ফেলুন"
                         tint={0.5}>
                          <Trash2 className="w-4 h-4" strokeWidth={1.5} />
                        </GlassButton>
                      )}
                    </div>

                    <div>
                      <h3 className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-zinc-100">
                        {item.title}
                      </h3>
                      <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-1 whitespace-pre-line leading-relaxed">
                        {item.message}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                      <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                        <Clock className="w-3 h-3" strokeWidth={1.5} />
                        {formatRelativeTimeBn(item.createdAt)} ·{' '}
                        {new Date(item.createdAt).toLocaleDateString('bn-BD', {
                          day: 'numeric',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit'
                        })}
                      </span>
                      {item.pushTotalCount !== undefined && item.pushTotalCount > 0 && (
                        <span
                          className="inline-flex items-center gap-1 font-mono tabular-nums text-zinc-500 dark:text-zinc-400"
                          title="Web Push সার্ভিস মেসেজটি গ্রহণ করেছে (ডিভাইসে প্রদর্শন বা ওপেন নিশ্চিত করে না)"
                        >
                          পুশ গ্রহণ: {toBengaliNumber(item.pushSentCount ?? 0)}/{toBengaliNumber(item.pushTotalCount)}
                        </span>
                      )}
                      {item.actionUrl && (
                        <span className="inline-flex items-center gap-1 text-[#104b98] dark:text-blue-400 font-medium font-mono">
                          <Link2 className="w-3 h-3" strokeWidth={1.5} />
                          {item.actionUrl}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
