import React, { useState, useEffect, useMemo } from 'react';
import { supabase } from '../../lib/supabase';
import {
  GraduationCap,
  Users,
  CheckCircle2,
  XCircle,
  Save,
  AlertCircle,
  Trash2,
  Search,
  DollarSign,
  Loader2,
  RefreshCw,
  Copy,
  Check,
  MessageCircle,
  Mail,
  Store,
  Phone,
  Eye,
  X,
  Calendar,
  MapPin,
  CreditCard,
  Send
} from 'lucide-react';
import {
  getCourseSettings,
  saveCourseSettings,
  getCourseRequests,
  updateRequestStatus,
  deletePremiumRequest,
  parseCourseApplicantMeta,
  sendCourseApprovalEmail,
  CourseSettings,
  PremiumVideoRequest
} from '../../lib/videoPaymentService';
import { GlassButton } from '@/components/liquid-glass';

interface ApplicantProfileSnapshot {
  id: string;
  personal_name?: string | null;
  business_name?: string | null;
  email?: string | null;
  mobile_number?: string | null;
  whatsapp_number?: string | null;
  district?: string | null;
  address?: string | null;
}

interface EnrichedCourseRequest {
  raw: PremiumVideoRequest;
  applicantName: string;
  shopName: string;
  email: string;
  whatsappNumber: string;
  accountPhone: string;
  location: string;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function normalizeBdWhatsappDigits(rawPhone: string): string | null {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (!digits) return null;
  if (digits.startsWith('01') && digits.length === 11) {
    return `88${digits}`;
  }
  if (digits.startsWith('1') && digits.length === 10) {
    return `880${digits}`;
  }
  if (digits.startsWith('880') && digits.length >= 12) {
    return digits;
  }
  return digits.length >= 10 ? digits : null;
}

function buildCourseWhatsappUrl(rawPhone: string, applicantName: string): string | null {
  const normalized = normalizeBdWhatsappDigits(rawPhone);
  if (!normalized) return null;
  const greeting = `আসসালামু আলাইকুম ${applicantName || ''}, BexoBD ড্রপশিপিং ও রিসেলিং কোর্সে আপনার আবেদন সম্পর্কে যোগাযোগ করছি।`.trim();
  return `https://wa.me/${normalized}?text=${encodeURIComponent(greeting)}`;
}

export default function AdminCoursePage() {
  const [settings, setSettings] = useState<CourseSettings>({
    is_free: true,
    course_price: 0
  });
  const [isSavingSettings, setIsSavingSettings] = useState(false);

  const [requests, setRequests] = useState<PremiumVideoRequest[]>([]);
  const [profilesMap, setProfilesMap] = useState<Record<string, ApplicantProfileSnapshot>>({});
  const [loadingRequests, setLoadingRequests] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'All' | 'pending' | 'approved' | 'rejected'>('All');
  const [searchTerm, setSearchTerm] = useState('');

  const [message, setMessage] = useState<{ type: 'success' | 'warning' | 'error'; text: string } | null>(null);
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [sendingEmailId, setSendingEmailId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [detailsTargetId, setDetailsTargetId] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] = useState<PremiumVideoRequest | null>(null);
  const [rejectReason, setRejectReason] = useState('সঠিক তথ্য প্রদান করা হয়নি');
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [modalProcessing, setModalProcessing] = useState(false);

  useEffect(() => {
    loadAllData(false);
    const handleUpdate = () => loadAllData(true);
    window.addEventListener('bexo_video_payment_updated', handleUpdate);

    const channel = supabase
      .channel('admin_course_realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'video_settings' }, (payload) => {
        const changedId = (payload.new as any)?.id || (payload.old as any)?.id;
        if (!changedId || changedId === 'course') {
          loadAllData(true);
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'premium_video_requests' }, (payload) => {
        const pm = String((payload.new as any)?.payment_method || (payload.old as any)?.payment_method || '');
        if (payload.eventType === 'DELETE' || pm.startsWith('COURSE')) {
          loadAllData(true);
        }
      })
      .subscribe();

    return () => {
      window.removeEventListener('bexo_video_payment_updated', handleUpdate);
      supabase.removeChannel(channel);
    };
  }, []);

  const loadAllData = async (silent = false) => {
    if (!silent) setLoadingRequests(true);
    try {
      const [courseSettings, courseReqs] = await Promise.all([
        getCourseSettings(),
        getCourseRequests()
      ]);
      setSettings(courseSettings);
      setRequests(courseReqs);

      const userIds = Array.from(
        new Set(
          courseReqs
            .map(r => r.user_id)
            .filter((id): id is string => Boolean(id && UUID_REGEX.test(id)))
        )
      );

      if (userIds.length > 0) {
        const { data: profRows } = await supabase
          .from('profiles')
          .select('id, personal_name, business_name, email, mobile_number, whatsapp_number, district, address')
          .in('id', userIds);

        if (Array.isArray(profRows)) {
          const nextMap: Record<string, ApplicantProfileSnapshot> = {};
          for (const row of profRows) {
            if (row?.id) {
              nextMap[row.id] = row;
            }
          }
          setProfilesMap(nextMap);
        }
      } else {
        setProfilesMap({});
      }
    } catch (err: any) {
      showMsg('error', err.message || 'ডেটা লোড করতে সমস্যা হয়েছে');
    } finally {
      if (!silent) setLoadingRequests(false);
    }
  };

  const showMsg = (type: 'success' | 'warning' | 'error', text: string) => {
    setMessage({ type, text });
    setTimeout(() => setMessage(null), 6000);
  };

  const handleCopy = (key: string, textToCopy: string) => {
    if (!textToCopy) return;
    navigator.clipboard?.writeText(textToCopy).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 2000);
  };

  const enrichedRequests = useMemo<EnrichedCourseRequest[]>(() => {
    return requests.map(req => {
      const parsed = parseCourseApplicantMeta(req.user_email);
      const prof = profilesMap[req.user_id];
      const applicantName = (req.user_name || prof?.personal_name || '').trim() || 'অজানা আবেদনকারী';
      const shopName = (parsed.shopName || prof?.business_name || '').trim();
      const email = (parsed.email || prof?.email || '').trim();
      const whatsappNumber = (req.user_phone || prof?.whatsapp_number || prof?.mobile_number || '').trim();
      const accountPhone = (prof?.mobile_number || '').trim();
      const locationParts = [prof?.address, prof?.district].map(v => String(v || '').trim()).filter(Boolean);

      return {
        raw: req,
        applicantName,
        shopName,
        email,
        whatsappNumber,
        accountPhone,
        location: locationParts.join(', ')
      };
    });
  }, [requests, profilesMap]);

  const detailsTarget = useMemo(() => {
    if (!detailsTargetId) return null;
    return enrichedRequests.find(item => item.raw.id === detailsTargetId) || null;
  }, [detailsTargetId, enrichedRequests]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingSettings(true);
    try {
      const cleanSettings: CourseSettings = {
        is_free: settings.is_free,
        course_price: settings.is_free ? 0 : Math.max(0, Number(settings.course_price) || 0)
      };
      await saveCourseSettings(cleanSettings);
      setSettings(cleanSettings);
      showMsg('success', 'কোর্স সেটিংস সফলভাবে সেভ করা হয়েছে!');
      loadAllData(true);
    } catch (err: any) {
      console.error(err);
      showMsg('error', err.message || 'সেটিংস সেভ করতে সমস্যা হয়েছে');
    } finally {
      setIsSavingSettings(false);
    }
  };

  const handleApprove = async (item: EnrichedCourseRequest) => {
    const req = item.raw;
    if (approvingId) return;
    setApprovingId(req.id);
    try {
      await updateRequestStatus(req.id, 'approved', 'অ্যাডমিন কর্তৃক অনুমোদিত');
      const emailResult = await sendCourseApprovalEmail(req.id);
      await loadAllData(true);

      if (emailResult.emailSent) {
        showMsg(
          'success',
          `${item.applicantName}-এর আবেদন অনুমোদিত হয়েছে এবং ${emailResult.recipientEmail} ইমেইলে অটো-কনফার্মেশন পাঠানো হয়েছে!`
        );
      } else if (
        emailResult.skippedReason === 'EMAIL_PROVIDER_NOT_CONFIGURED' ||
        emailResult.skippedReason === 'NO_RECIPIENT_EMAIL'
      ) {
        showMsg(
          'warning',
          emailResult.message || `${item.applicantName}-এর আবেদন অনুমোদিত হয়েছে, তবে অটো-ইমেইল পাঠানো যায়নি।`
        );
      } else {
        showMsg(
          'warning',
          `${item.applicantName}-এর আবেদন অনুমোদিত হয়েছে, তবে ইমেইল পাঠাতে সমস্যা হয়েছে: ${emailResult.error || 'অজানা ত্রুটি'}`
        );
      }
    } catch (e: any) {
      console.error(e);
      showMsg('error', e.message || 'অনুমোদনে সমস্যা হয়েছে');
    } finally {
      setApprovingId(null);
    }
  };

  const handleResendApprovalEmail = async (item: EnrichedCourseRequest) => {
    const req = item.raw;
    if (sendingEmailId) return;
    setSendingEmailId(req.id);
    try {
      const emailResult = await sendCourseApprovalEmail(req.id);
      if (emailResult.emailSent) {
        showMsg('success', `${emailResult.recipientEmail} ঠিকানায় অনুমোদন ইমেইল পাঠানো হয়েছে!`);
      } else if (emailResult.message) {
        showMsg('warning', emailResult.message);
      } else {
        showMsg('error', emailResult.error || 'ইমেইল পাঠাতে সমস্যা হয়েছে');
      }
    } finally {
      setSendingEmailId(null);
    }
  };

  const openRejectModal = (req: PremiumVideoRequest) => {
    setRejectTarget(req);
    setRejectReason('সঠিক তথ্য প্রদান করা হয়নি');
  };

  const confirmReject = async () => {
    if (!rejectTarget) return;
    setModalProcessing(true);
    try {
      await updateRequestStatus(rejectTarget.id, 'rejected', rejectReason.trim() || 'বাতিল করা হয়েছে');
      showMsg('success', `${rejectTarget.user_name}-এর আবেদন বাতিল করা হয়েছে`);
      setRejectTarget(null);
      await loadAllData(true);
    } catch (e: any) {
      console.error(e);
      showMsg('error', e.message || 'বাতিল করতে সমস্যা হয়েছে');
    } finally {
      setModalProcessing(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTargetId) return;
    setModalProcessing(true);
    try {
      await deletePremiumRequest(deleteTargetId);
      showMsg('success', 'রেকর্ডটি মুছে ফেলা হয়েছে');
      if (detailsTargetId === deleteTargetId) {
        setDetailsTargetId(null);
      }
      setDeleteTargetId(null);
      await loadAllData(true);
    } catch (e: any) {
      console.error(e);
      showMsg('error', e.message || 'ডিলিট করতে সমস্যা হয়েছে');
    } finally {
      setModalProcessing(false);
    }
  };

  const filteredRequests = enrichedRequests.filter(item => {
    const req = item.raw;
    const matchesFilter = statusFilter === 'All' || req.status === statusFilter;
    const term = searchTerm.toLowerCase().trim();
    const matchesSearch = !term ||
      item.applicantName.toLowerCase().includes(term) ||
      item.shopName.toLowerCase().includes(term) ||
      item.email.toLowerCase().includes(term) ||
      item.whatsappNumber.toLowerCase().includes(term) ||
      item.accountPhone.toLowerCase().includes(term) ||
      (req.sender_number || '').toLowerCase().includes(term) ||
      (req.trx_id || '').toLowerCase().includes(term);

    return matchesFilter && matchesSearch;
  });

  const pendingCount = requests.filter(r => r.status === 'pending').length;
  const approvedCount = requests.filter(r => r.status === 'approved').length;

  return (
    <div className="space-y-5 pb-16 text-xs">

      {message && (
        <div className={`p-3.5 rounded-[10px] flex items-center gap-3 text-xs font-semibold border ${
          message.type === 'success'
            ? 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900/50'
            : message.type === 'warning'
            ? 'bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-900/50'
            : 'bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-900/50'
        }`}>
          {message.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" strokeWidth={1.5} />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" strokeWidth={1.5} />
          )}
          <span>{message.text}</span>
        </div>
      )}

      {/* 1. Settings Section */}
      <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 flex items-center gap-3">
          <div className="w-9 h-9 rounded-[8px] bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/50 flex items-center justify-center shrink-0">
            <GraduationCap className="w-4 h-4" strokeWidth={1.5} />
          </div>
          <div>
            <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">কোর্স সেটিংস</h2>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">ড্রপশিপিং ও রিসেলিং কোর্সের মূল্য নির্ধারণ করুন</p>
          </div>
        </div>

        <form onSubmit={handleSaveSettings} className="p-5 space-y-4">
          <div className="flex items-center gap-3.5 p-3.5 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px]">
            <input
              type="checkbox"
              id="is_free"
              checked={settings.is_free}
              onChange={(e) => setSettings({ ...settings, is_free: e.target.checked })}
              className="w-4 h-4 rounded border-zinc-300 accent-emerald-600 cursor-pointer"
            />
            <div>
              <label htmlFor="is_free" className="font-semibold text-zinc-900 dark:text-zinc-100 block cursor-pointer text-xs">
                কোর্সটি সম্পূর্ণ ফ্রী রাখুন
              </label>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">টিক চিহ্ন দিলে ইউজাররা ফ্রীতে কোর্সে জয়েন করতে পারবে</p>
            </div>
          </div>

          {!settings.is_free && (
            <div className="max-w-xs">
              <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5 flex items-center gap-1.5">
                <DollarSign className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" strokeWidth={1.5} />
                <span>কোর্স ফি (টাকা):</span>
              </label>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500 font-semibold">৳</span>
                <input
                  type="number"
                  value={settings.course_price}
                  onChange={(e) => setSettings({ ...settings, course_price: Number(e.target.value) })}
                  className="w-full h-9 pl-8 pr-4 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs font-bold text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c] font-mono tabular-nums"
                  min="0"
                  required={!settings.is_free}
                />
              </div>
            </div>
          )}

          <div className="pt-1 flex justify-end">
            <GlassButton
              type="submit"
              disabled={isSavingSettings}
              className="h-9 px-5 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
             material="tinted" tint={0.5}>
              {isSavingSettings ? (
                <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} />
              ) : (
                <Save className="w-4 h-4" strokeWidth={1.5} />
              )}
              <span>সেটিংস সেভ করুন</span>
            </GlassButton>
          </div>
        </form>
      </div>

      {/* 2. Course Requests List */}
      <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden flex flex-col min-h-[420px]">
        <div className="px-5 py-4 border-b border-zinc-200 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-zinc-50 dark:bg-zinc-900">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-[8px] bg-orange-50 dark:bg-orange-950/40 text-[#c2410c] dark:text-orange-400 border border-orange-200 dark:border-orange-900/50 flex items-center justify-center shrink-0">
              <Users className="w-4 h-4" strokeWidth={1.5} />
            </div>
            <div>
              <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">কোর্স অ্যাপ্লিকেশন সমূহ</h2>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                মোট {requests.length} টি আবেদন • পেন্ডিং: <strong className="text-amber-600 dark:text-amber-400">{pendingCount}</strong> • অনুমোদিত: <strong className="text-emerald-600 dark:text-emerald-400">{approvedCount}</strong>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" strokeWidth={1.5} />
              <input
                type="text"
                placeholder="নাম, শপ, ইমেইল, নাম্বার বা TrxID..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="h-9 pl-8 pr-3 bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c] w-52 sm:w-64"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              className="h-9 px-3 bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs font-semibold text-zinc-700 dark:text-zinc-200 focus:outline-none focus:border-[#c2410c] cursor-pointer"
            >
              <option value="All">সব স্ট্যাটাস</option>
              <option value="pending">পেন্ডিং</option>
              <option value="approved">অনুমোদিত</option>
              <option value="rejected">বাতিল</option>
            </select>
            <GlassButton
              type="button"
              onClick={() => loadAllData(false)}
              disabled={loadingRequests}
              className="h-9 px-3 bg-white dark:bg-zinc-950 hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 rounded-[10px] text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors"
             material="tinted" tint={0.5}>
              <RefreshCw className={`w-3.5 h-3.5 ${loadingRequests ? 'animate-spin text-[#c2410c]' : ''}`} strokeWidth={1.5} />
              <span>রিফ্রেশ</span>
            </GlassButton>
          </div>
        </div>

        <div className="flex-1 p-4 sm:p-5">
          {loadingRequests ? (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {Array.from({ length: 3 }).map((_, idx) => (
                <div key={idx} className="h-56 bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl" />
              ))}
            </div>
          ) : filteredRequests.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-zinc-400 gap-3 py-14">
              <Users className="w-10 h-10 text-zinc-300 dark:text-zinc-700" strokeWidth={1.5} />
              <p className="text-xs font-semibold">কোনো আবেদন পাওয়া যায়নি</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {filteredRequests.map(item => {
                const req = item.raw;
                const waUrl = buildCourseWhatsappUrl(item.whatsappNumber, item.applicantName);
                const isApproving = approvingId === req.id;

                return (
                  <div key={req.id} className="bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 hover:border-zinc-300 dark:hover:border-zinc-700 transition-colors flex flex-col gap-3">

                    {/* Header */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="font-bold text-zinc-900 dark:text-zinc-100 text-sm truncate">{item.applicantName}</h3>
                        {item.shopName && (
                          <p className="text-[11px] text-zinc-600 dark:text-zinc-400 font-medium mt-0.5 flex items-center gap-1.5 truncate">
                            <Store className="w-3.5 h-3.5 text-[#c2410c] shrink-0" strokeWidth={1.5} />
                            <span className="truncate">{item.shopName}</span>
                          </p>
                        )}
                      </div>
                      <span className={`px-2 py-0.5 text-[10px] font-semibold rounded-md border shrink-0 ${
                        req.status === 'pending'
                          ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-900/50'
                          : req.status === 'approved'
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900/50'
                          : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-900/50'
                      }`}>
                        {req.status === 'pending' ? 'পেন্ডিং' : req.status === 'approved' ? 'অনুমোদিত' : 'বাতিল'}
                      </span>
                    </div>

                    {/* Applicant Contact Card: WhatsApp + Copy + Direct WA + Email */}
                    <div className="p-3 bg-white dark:bg-[#111113] rounded-[10px] border border-zinc-200 dark:border-zinc-800 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <Phone className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" strokeWidth={1.5} />
                          <span className="text-xs font-mono font-bold text-zinc-900 dark:text-zinc-100 truncate">
                            {item.whatsappNumber || 'নাম্বার নেই'}
                          </span>
                        </div>
                        {item.whatsappNumber && (
                          <div className="flex items-center gap-1.5 shrink-0">
                            <GlassButton
                              type="button"
                              onClick={() => handleCopy(`wa-${req.id}`, item.whatsappNumber)}
                              className="px-2 py-1 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 rounded-[8px] text-[10px] font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                              title="হোয়াটসঅ্যাপ নাম্বার কপি করুন"
                             material="tinted" tint={0.5}>
                              {copiedKey === `wa-${req.id}` ? (
                                <>
                                  <Check className="w-3 h-3 text-emerald-600" strokeWidth={1.5} />
                                  <span className="text-emerald-700 dark:text-emerald-400">কপি হয়েছে</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3 h-3" strokeWidth={1.5} />
                                  <span>কপি</span>
                                </>
                              )}
                            </GlassButton>
                            {waUrl && (
                              <a
                                href={waUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-[8px] text-[10px] font-semibold flex items-center gap-1 transition-colors"
                                title="সরাসরি হোয়াটসঅ্যাপে মেসেজ করুন"
                              >
                                <MessageCircle className="w-3 h-3" strokeWidth={1.5} />
                                <span>মেসেজ</span>
                              </a>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-zinc-100 dark:border-zinc-800">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <Mail className="w-3.5 h-3.5 text-[#104b98] dark:text-blue-400 shrink-0" strokeWidth={1.5} />
                          <span className={`text-[11px] truncate ${item.email ? 'text-[#104b98] dark:text-blue-400 font-semibold' : 'text-zinc-400 italic'}`}>
                            {item.email || 'ইমেইল পাওয়া যায়নি'}
                          </span>
                        </div>
                        {item.email && (
                          <GlassButton
                            type="button"
                            onClick={() => handleCopy(`email-${req.id}`, item.email)}
                            className="p-1 text-zinc-400 hover:text-[#104b98] dark:hover:text-blue-400 rounded-[6px] transition-colors cursor-pointer shrink-0"
                            title="ইমেইল কপি করুন"
                           tint={0.5}>
                            {copiedKey === `email-${req.id}` ? (
                              <Check className="w-3 h-3 text-emerald-600" strokeWidth={1.5} />
                            ) : (
                              <Copy className="w-3 h-3" strokeWidth={1.5} />
                            )}
                          </GlassButton>
                        )}
                      </div>
                    </div>

                    {/* Payment Info */}
                    <div className="p-3 bg-white dark:bg-[#111113] rounded-[10px] space-y-1.5 border border-zinc-200 dark:border-zinc-800">
                      <div className="flex justify-between text-xs">
                        <span className="text-zinc-500 dark:text-zinc-400">কোর্স মাধ্যম:</span>
                        <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                          {req.payment_method === 'COURSE_FREE' ? 'ফ্রী কোর্স' : (req.payment_method || '').replace('COURSE_', '')}
                        </span>
                      </div>

                      {req.payment_method !== 'COURSE_FREE' && (
                        <>
                          <div className="flex justify-between text-xs">
                            <span className="text-zinc-500 dark:text-zinc-400">সেন্ডার:</span>
                            <span className="font-mono text-[#104b98] dark:text-blue-400 font-semibold">{req.sender_number || '—'}</span>
                          </div>
                          <div className="flex justify-between text-xs">
                            <span className="text-zinc-500 dark:text-zinc-400">TrxID:</span>
                            <span className="font-mono text-[#c2410c] dark:text-orange-400 font-bold">{req.trx_id || '—'}</span>
                          </div>
                          <div className="flex justify-between text-xs">
                            <span className="text-zinc-500 dark:text-zinc-400">এমাউন্ট:</span>
                            <span className="font-bold text-emerald-700 dark:text-emerald-400 font-mono tabular-nums">৳ {req.amount}</span>
                          </div>
                        </>
                      )}
                    </div>

                    {req.admin_note && (
                      <p className="text-[11px] text-zinc-600 dark:text-zinc-300 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[8px] px-2.5 py-1.5 line-clamp-2">
                        নোট: {req.admin_note}
                      </p>
                    )}

                    <div className="flex items-center justify-between text-[10px] text-zinc-500 dark:text-zinc-400 px-0.5 tabular-nums">
                      <span>আবেদন: {new Date(req.created_at).toLocaleString('bn-BD', { dateStyle: 'medium', timeStyle: 'short' })}</span>
                      <GlassButton
                        type="button"
                        onClick={() => setDetailsTargetId(req.id)}
                        className="text-[#c2410c] dark:text-orange-400 hover:underline font-semibold flex items-center gap-1 cursor-pointer"
                       tint={0.5}>
                        <Eye className="w-3.5 h-3.5" strokeWidth={1.5} />
                        <span>বিস্তারিত দেখুন</span>
                      </GlassButton>
                    </div>

                    {/* Actions */}
                    {req.status === 'pending' ? (
                      <div className="grid grid-cols-2 gap-2 mt-auto pt-1">
                        <GlassButton
                          type="button"
                          onClick={() => handleApprove(item)}
                          disabled={Boolean(approvingId)}
                          className="h-8 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white rounded-[8px] text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                         size="sm" material="tinted" tint={0.5}>
                          {isApproving ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
                              <span>অনুমোদন হচ্ছে...</span>
                            </>
                          ) : (
                            <>
                              <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                              <span>অনুমোদন</span>
                            </>
                          )}
                        </GlassButton>
                        <GlassButton
                          type="button"
                          onClick={() => openRejectModal(req)}
                          disabled={Boolean(approvingId)}
                          className="h-8 bg-white dark:bg-zinc-900 hover:bg-rose-50 dark:hover:bg-rose-950/30 disabled:opacity-50 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-900/50 rounded-[8px] text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                         size="sm" material="tinted" tint={0.5}>
                          <XCircle className="w-3.5 h-3.5" strokeWidth={1.5} /> বাতিল
                        </GlassButton>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 mt-auto pt-1">
                        <GlassButton
                          type="button"
                          onClick={() => setDetailsTargetId(req.id)}
                          className="flex-1 h-8 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-800 rounded-[8px] text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                         size="sm" material="tinted" tint={0.5}>
                          <Eye className="w-3.5 h-3.5" strokeWidth={1.5} /> সম্পূর্ণ তথ্য
                        </GlassButton>
                        {req.status === 'approved' && item.email && (
                          <GlassButton
                            type="button"
                            onClick={() => handleResendApprovalEmail(item)}
                            disabled={sendingEmailId === req.id}
                            className="h-8 px-3 bg-blue-50 dark:bg-blue-950/40 hover:bg-blue-100 dark:hover:bg-blue-950/60 text-[#104b98] dark:text-blue-400 border border-blue-200 dark:border-blue-900/50 rounded-[8px] text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                            title="আবার কনফার্মেশন ইমেইল পাঠান"
                           size="sm" material="tinted" tint={0.5}>
                            {sendingEmailId === req.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
                            ) : (
                              <Send className="w-3.5 h-3.5" strokeWidth={1.5} />
                            )}
                            <span>ইমেইল</span>
                          </GlassButton>
                        )}
                        <GlassButton
                          type="button"
                          onClick={() => setDeleteTargetId(req.id)}
                          className="h-8 w-8 flex items-center justify-center bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 hover:border-rose-300 dark:hover:border-rose-900/50 rounded-[8px] transition-colors cursor-pointer"
                          title="ডিলিট করুন"
                         size="sm" material="tinted" tint={0.5}>
                          <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                        </GlassButton>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Full Applicant Details Modal */}
      {detailsTarget && (() => {
        const req = detailsTarget.raw;
        const waUrl = buildCourseWhatsappUrl(detailsTarget.whatsappNumber, detailsTarget.applicantName);
        const isApproving = approvingId === req.id;

        return (
          <div className="fixed inset-0 bg-zinc-950/50 z-50 flex items-center justify-center p-4">
            <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl max-w-xl w-full shadow-sm overflow-hidden flex flex-col max-h-[90vh]">
              <div className="px-5 py-4 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-[8px] bg-orange-50 dark:bg-orange-950/40 text-[#c2410c] dark:text-orange-400 border border-orange-200 dark:border-orange-900/50 flex items-center justify-center shrink-0">
                    <GraduationCap className="w-4 h-4" strokeWidth={1.5} />
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-bold text-sm text-zinc-900 dark:text-zinc-100 truncate">{detailsTarget.applicantName}</h3>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">কোর্স আবেদনের সম্পূর্ণ তথ্য</p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className={`px-2 py-0.5 text-[10px] font-semibold rounded-md border ${
                    req.status === 'pending'
                      ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-900/50'
                      : req.status === 'approved'
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900/50'
                      : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-900/50'
                  }`}>
                    {req.status === 'pending' ? 'পেন্ডিং' : req.status === 'approved' ? 'অনুমোদিত' : 'বাতিল'}
                  </span>
                  <GlassButton
                    type="button"
                    onClick={() => setDetailsTargetId(null)}
                    className="p-1.5 bg-white dark:bg-zinc-950 hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-500 dark:text-zinc-400 rounded-[8px] cursor-pointer"
                   material="tinted" tint={0.5}>
                    <X className="w-4 h-4" strokeWidth={1.5} />
                  </GlassButton>
                </div>
              </div>

              <div className="p-5 overflow-y-auto space-y-4">
                {/* Quick Contact Actions */}
                <div className="p-4 bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/50 rounded-[10px] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">হোয়াটসঅ্যাপ নাম্বার</p>
                      <p className="text-sm font-mono font-bold text-zinc-900 dark:text-zinc-100">
                        {detailsTarget.whatsappNumber || 'নাম্বার দেওয়া হয়নি'}
                      </p>
                    </div>
                    {detailsTarget.whatsappNumber && (
                      <div className="flex flex-wrap items-center gap-2">
                        <GlassButton
                          type="button"
                          onClick={() => handleCopy(`modal-wa-${req.id}`, detailsTarget.whatsappNumber)}
                          className="h-8 px-3 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 border border-emerald-300 dark:border-emerald-800 text-zinc-800 dark:text-zinc-200 rounded-[8px] text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
                         size="sm" material="tinted" tint={0.5}>
                          {copiedKey === `modal-wa-${req.id}` ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-600" strokeWidth={1.5} />
                              <span className="text-emerald-700 dark:text-emerald-400">কপি হয়েছে</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" strokeWidth={1.5} />
                              <span>নাম্বার কপি করুন</span>
                            </>
                          )}
                        </GlassButton>
                        {waUrl && (
                          <a
                            href={waUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="h-8 px-3.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-[8px] text-xs font-semibold flex items-center gap-1.5 transition-colors"
                          >
                            <MessageCircle className="w-3.5 h-3.5" strokeWidth={1.5} />
                            <span>ডাইরেক্ট হোয়াটসঅ্যাপ মেসেজ</span>
                          </a>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Applicant Details Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px]">
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400 font-medium flex items-center gap-1.5 mb-1">
                      <Users className="w-3.5 h-3.5 text-zinc-400" strokeWidth={1.5} /> আবেদনকারীর নাম
                    </p>
                    <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">{detailsTarget.applicantName}</p>
                  </div>

                  <div className="p-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px]">
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400 font-medium flex items-center gap-1.5 mb-1">
                      <Store className="w-3.5 h-3.5 text-[#c2410c]" strokeWidth={1.5} /> শপ / পেজের নাম
                    </p>
                    <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">{detailsTarget.shopName || '—'}</p>
                  </div>

                  <div className="p-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] sm:col-span-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400 font-medium flex items-center gap-1.5 mb-1">
                        <Mail className="w-3.5 h-3.5 text-[#104b98] dark:text-blue-400" strokeWidth={1.5} /> ইমেইল ঠিকানা (অটো-ইমেইল প্রাপক)
                      </p>
                      <p className="text-xs font-semibold text-[#104b98] dark:text-blue-400 break-all">
                        {detailsTarget.email || 'কোনো ইমেইল পাওয়া যায়নি'}
                      </p>
                    </div>
                    {detailsTarget.email && (
                      <GlassButton
                        type="button"
                        onClick={() => handleCopy(`modal-email-${req.id}`, detailsTarget.email)}
                        className="h-7 px-2.5 bg-white dark:bg-zinc-950 hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 rounded-[8px] text-[11px] font-semibold flex items-center gap-1 cursor-pointer shrink-0 transition-colors"
                       size="sm" material="tinted" tint={0.5}>
                        {copiedKey === `modal-email-${req.id}` ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-600" strokeWidth={1.5} />
                            <span className="text-emerald-700 dark:text-emerald-400">কপি হয়েছে</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" strokeWidth={1.5} />
                            <span>কপি</span>
                          </>
                        )}
                      </GlassButton>
                    )}
                  </div>

                  {detailsTarget.accountPhone && detailsTarget.accountPhone !== detailsTarget.whatsappNumber && (
                    <div className="p-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px]">
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400 font-medium flex items-center gap-1.5 mb-1">
                        <Phone className="w-3.5 h-3.5 text-zinc-400" strokeWidth={1.5} /> অ্যাকাউন্ট মোবাইল
                      </p>
                      <p className="text-xs font-mono font-bold text-zinc-900 dark:text-zinc-100">{detailsTarget.accountPhone}</p>
                    </div>
                  )}

                  {detailsTarget.location && (
                    <div className="p-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px]">
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400 font-medium flex items-center gap-1.5 mb-1">
                        <MapPin className="w-3.5 h-3.5 text-zinc-400" strokeWidth={1.5} /> ঠিকানা
                      </p>
                      <p className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">{detailsTarget.location}</p>
                    </div>
                  )}
                </div>

                {/* Payment Details */}
                <div className="p-4 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] space-y-2">
                  <h4 className="text-xs font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-1.5 mb-2">
                    <CreditCard className="w-4 h-4 text-[#c2410c]" strokeWidth={1.5} /> পেমেন্ট ও আবেদনের বিবরণ
                  </h4>
                  <div className="flex justify-between text-xs">
                    <span className="text-zinc-500 dark:text-zinc-400">কোর্স ধরন / মাধ্যম:</span>
                    <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                      {req.payment_method === 'COURSE_FREE' ? 'ফ্রী কোর্স' : (req.payment_method || '').replace('COURSE_', '')}
                    </span>
                  </div>
                  {req.payment_method !== 'COURSE_FREE' && (
                    <>
                      <div className="flex justify-between text-xs">
                        <span className="text-zinc-500 dark:text-zinc-400">পেমেন্ট রিসিভার নাম্বার:</span>
                        <span className="font-mono font-semibold text-zinc-800 dark:text-zinc-200">{req.payment_number || '—'}</span>
                      </div>
                      <div className="flex justify-between text-xs">
                        <span className="text-zinc-500 dark:text-zinc-400">সেন্ডার নাম্বার:</span>
                        <span className="font-mono font-semibold text-[#104b98] dark:text-blue-400">{req.sender_number || '—'}</span>
                      </div>
                      <div className="flex justify-between text-xs items-center">
                        <span className="text-zinc-500 dark:text-zinc-400">ট্রানজেকশন আইডি (TrxID):</span>
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono font-bold text-[#c2410c] dark:text-orange-400">{req.trx_id || '—'}</span>
                          {req.trx_id && (
                            <GlassButton
                              type="button"
                              onClick={() => handleCopy(`modal-trx-${req.id}`, req.trx_id)}
                              className="p-1 text-zinc-400 hover:text-[#c2410c] cursor-pointer"
                              title="TrxID কপি করুন"
                             tint={0.5}>
                              {copiedKey === `modal-trx-${req.id}` ? <Check className="w-3 h-3 text-emerald-600" strokeWidth={1.5} /> : <Copy className="w-3 h-3" strokeWidth={1.5} />}
                            </GlassButton>
                          )}
                        </div>
                      </div>
                      <div className="flex justify-between text-xs">
                        <span className="text-zinc-500 dark:text-zinc-400">পরিশোধিত পরিমাণ:</span>
                        <span className="font-bold text-emerald-700 dark:text-emerald-400 font-mono tabular-nums">৳ {req.amount}</span>
                      </div>
                    </>
                  )}
                  <div className="flex justify-between text-xs pt-2 border-t border-zinc-200 dark:border-zinc-800 tabular-nums">
                    <span className="text-zinc-500 dark:text-zinc-400 flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5" strokeWidth={1.5} /> আবেদনের সময়:
                    </span>
                    <span className="font-medium text-zinc-700 dark:text-zinc-300">
                      {new Date(req.created_at).toLocaleString('bn-BD')}
                    </span>
                  </div>
                  {req.approved_at && (
                    <div className="flex justify-between text-xs tabular-nums">
                      <span className="text-zinc-500 dark:text-zinc-400">অনুমোদনের সময়:</span>
                      <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                        {new Date(req.approved_at).toLocaleString('bn-BD')}
                      </span>
                    </div>
                  )}
                  {req.admin_note && (
                    <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800 text-xs text-zinc-700 dark:text-zinc-300">
                      <span className="font-semibold">অ্যাডমিন নোট:</span> {req.admin_note}
                    </div>
                  )}
                </div>
              </div>

              {/* Modal Footer */}
              <div className="px-5 py-3.5 border-t border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 flex flex-wrap items-center justify-end gap-2">
                {req.status === 'pending' ? (
                  <>
                    <GlassButton
                      type="button"
                      onClick={() => {
                        setDetailsTargetId(null);
                        openRejectModal(req);
                      }}
                      disabled={Boolean(approvingId)}
                      className="h-9 px-4 bg-white dark:bg-zinc-950 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-900/50 rounded-[10px] text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
                     material="tinted" tint={0.5}>
                      <XCircle className="w-4 h-4" strokeWidth={1.5} /> বাতিল করুন
                    </GlassButton>
                    <GlassButton
                      type="button"
                      onClick={() => handleApprove(detailsTarget)}
                      disabled={Boolean(approvingId)}
                      className="h-9 px-4 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white rounded-[10px] text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
                     material="tinted" tint={0.5}>
                      {isApproving ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} />
                          <span>অনুমোদন ও ইমেইল হচ্ছে...</span>
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="w-4 h-4" strokeWidth={1.5} />
                          <span>অনুমোদন ও অটো ইমেইল পাঠান</span>
                        </>
                      )}
                    </GlassButton>
                  </>
                ) : (
                  <>
                    {req.status === 'approved' && detailsTarget.email && (
                      <GlassButton
                        type="button"
                        onClick={() => handleResendApprovalEmail(detailsTarget)}
                        disabled={sendingEmailId === req.id}
                        className="h-9 px-4 bg-[#104b98] hover:bg-blue-800 disabled:opacity-60 text-white rounded-[10px] text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
                       material="tinted" tint={0.5}>
                        {sendingEmailId === req.id ? (
                          <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} />
                        ) : (
                          <Send className="w-4 h-4" strokeWidth={1.5} />
                        )}
                        <span>কনফার্মেশন ইমেইল আবার পাঠান</span>
                      </GlassButton>
                    )}
                    <GlassButton
                      type="button"
                      onClick={() => setDetailsTargetId(null)}
                      className="h-9 px-4 bg-zinc-200 dark:bg-zinc-800 hover:bg-zinc-300 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200 rounded-[10px] text-xs font-semibold cursor-pointer transition-colors"
                     material="tinted" tint={0.5}>
                      বন্ধ করুন
                    </GlassButton>
                  </>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Reject Reason Modal */}
      {rejectTarget && (
        <div className="fixed inset-0 bg-zinc-950/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl max-w-md w-full shadow-sm overflow-hidden">
            <div className="px-5 py-4 bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800">
              <h3 className="font-bold text-sm text-zinc-900 dark:text-zinc-100">কোর্স আবেদন বাতিল করুন</h3>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                আবেদনকারী: <strong className="text-zinc-900 dark:text-zinc-100">{rejectTarget.user_name}</strong>
              </p>
              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">বাতিলের কারণ</label>
                <textarea
                  rows={2}
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="সঠিক তথ্য প্রদান করা হয়নি"
                  className="w-full px-3 py-2 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                />
              </div>
              <div className="flex gap-2">
                <GlassButton
                  type="button"
                  onClick={() => setRejectTarget(null)}
                  disabled={modalProcessing}
                  className="flex-1 h-9 bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 rounded-[10px] text-xs font-semibold cursor-pointer transition-colors"
                 material="tinted" tint={0.5}>
                  ফিরে যান
                </GlassButton>
                <GlassButton
                  type="button"
                  onClick={confirmReject}
                  disabled={modalProcessing}
                  className="flex-1 h-9 bg-rose-600 hover:bg-rose-700 text-white rounded-[10px] text-xs font-semibold cursor-pointer disabled:opacity-50 transition-colors"
                 material="tinted" tint={0.5}>
                  {modalProcessing ? 'বাতিল হচ্ছে...' : 'বাতিল নিশ্চিত করুন'}
                </GlassButton>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTargetId && (
        <div className="fixed inset-0 bg-zinc-950/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl max-w-sm w-full shadow-sm overflow-hidden">
            <div className="px-5 py-4 bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800">
              <h3 className="font-bold text-sm text-zinc-900 dark:text-zinc-100">আবেদন ডিলিট নিশ্চিত করুন</h3>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-xs text-zinc-600 dark:text-zinc-300">আপনি কি সত্যিই এই কোর্স আবেদনটি ডাটাবেস থেকে মুছে ফেলতে চান?</p>
              <div className="flex gap-2">
                <GlassButton
                  type="button"
                  onClick={() => setDeleteTargetId(null)}
                  disabled={modalProcessing}
                  className="flex-1 h-9 bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 rounded-[10px] text-xs font-semibold cursor-pointer transition-colors"
                 material="tinted" tint={0.5}>
                  না, রাখুন
                </GlassButton>
                <GlassButton
                  type="button"
                  onClick={confirmDelete}
                  disabled={modalProcessing}
                  className="flex-1 h-9 bg-rose-600 hover:bg-rose-700 text-white rounded-[10px] text-xs font-semibold cursor-pointer disabled:opacity-50 transition-colors"
                 material="tinted" tint={0.5}>
                  {modalProcessing ? 'মুছছে...' : 'হ্যাঁ, ডিলিট করুন'}
                </GlassButton>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
