import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { ArrowLeft, GraduationCap, CheckCircle2, ShieldCheck, AlertTriangle, AlertCircle, Phone, X, CreditCard, Copy, CheckCircle, Clock } from 'lucide-react';
import DashboardLayout from '../components/dashboard/DashboardLayout';
import { safeNavigateBack } from '../lib/navigationUtils';
import { getCourseSettings, submitCourseRequest, CourseSettings, PaymentMethod, getPaymentMethods, PremiumVideoRequest, getCourseRequests, encodeCourseApplicantMeta } from '../lib/videoPaymentService';
import { GlassButton } from '@/components/liquid-glass';

export default function SalesGuidelinePage() {
  const navigate = useNavigate();
  const { user, profile } = useAuth();

  const [settings, setSettings] = useState<CourseSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [showApplyModal, setShowApplyModal] = useState(false);
  const [showSuccessMessage, setShowSuccessMessage] = useState(false);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([]);
  
  // Application State
  const [hasApplied, setHasApplied] = useState(false);
  const [applicationStatus, setApplicationStatus] = useState<PremiumVideoRequest | null>(null);

  // Form State
  const [name, setName] = useState(profile?.personal_name || '');
  const [shopName, setShopName] = useState(profile?.business_name || profile?.shop_name || '');
  const [whatsapp, setWhatsapp] = useState(profile?.whatsapp_number || profile?.mobile_number || profile?.phone || '');
  const [email, setEmail] = useState(profile?.email || user?.email || '');
  
  // Payment State
  const [selectedMethod, setSelectedMethod] = useState<PaymentMethod | null>(null);
  const [senderNumber, setSenderNumber] = useState('');
  const [trxId, setTrxId] = useState('');
  
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [copiedText, setCopiedText] = useState<string | null>(null);

  useEffect(() => {
    if (profile || user) {
      setName((prev) => prev || profile?.personal_name || '');
      setShopName((prev) => prev || profile?.business_name || profile?.shop_name || '');
      setWhatsapp((prev) => prev || profile?.whatsapp_number || profile?.mobile_number || profile?.phone || '');
      setEmail((prev) => prev || profile?.email || user?.email || '');
    }
  }, [profile, user]);

  useEffect(() => {
    loadData();
    const handleUpdate = () => loadData();
    window.addEventListener('bexo_video_payment_updated', handleUpdate);
    return () => window.removeEventListener('bexo_video_payment_updated', handleUpdate);
  }, [user]);

  const loadData = async () => {
    try {
      setLoading(true);
      const [courseSettings, methods, userCourseRequests] = await Promise.all([
        getCourseSettings(),
        getPaymentMethods(),
        user?.id ? getCourseRequests(user.id, 50) : Promise.resolve([])
      ]);
      setSettings(courseSettings);
      const activeMethods = methods.filter(m => m.is_active);
      setPaymentMethods(activeMethods);
      if (activeMethods.length > 0 && !selectedMethod) {
        setSelectedMethod(activeMethods[0]);
      }

      if (user?.id) {
        const filtered = userCourseRequests.filter(r =>
          r.user_id === user.id && (r.payment_method || '').startsWith('COURSE')
        );

        if (filtered.length > 0) {
          setHasApplied(true);
          setApplicationStatus(filtered[0]);
        } else {
          setHasApplied(false);
          setApplicationStatus(null);
        }
      } else {
        setHasApplied(false);
        setApplicationStatus(null);
      }
    } catch (err) {
      console.error('Failed to load course data:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedText(text);
    setTimeout(() => setCopiedText(null), 2000);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const cleanName = name.trim();
    const cleanShopName = shopName.trim();
    const cleanWhatsapp = whatsapp.trim();
    const cleanEmail = email.trim();
    const cleanSender = senderNumber.trim();
    const cleanTrx = trxId.trim().toUpperCase();

    if (!cleanName || !cleanShopName || !cleanWhatsapp || !cleanEmail) {
      setError('দয়া করে নাম, শপের নাম, হোয়াটসঅ্যাপ নাম্বার ও ইমেইল ঠিকানা সঠিকভাবে পূরণ করুন।');
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('সঠিক ইমেইল ঠিকানা প্রদান করুন (যেমন: example@gmail.com)।');
      return;
    }

    if (!user?.id) {
      setError('কোর্সে অ্যাপ্লাই করতে আগে লগইন করুন।');
      return;
    }

    if (!settings) {
      setError('কোর্স সেটিংস লোড হচ্ছে, অনুগ্রহ করে এক মুহূর্ত অপেক্ষা করুন।');
      return;
    }

    const isFreeCourse = settings.is_free || Number(settings.course_price) <= 0;

    if (!isFreeCourse) {
      if (!selectedMethod) {
        setError('পেমেন্ট মেথড নির্বাচন করুন।');
        return;
      }
      if (!cleanSender || !cleanTrx) {
        setError('পেমেন্ট নম্বর এবং ট্রানজেকশন আইডি দিন।');
        return;
      }
    }

    try {
      setIsSubmitting(true);

      await submitCourseRequest({
        user_id: user.id,
        user_name: cleanName,
        user_phone: cleanWhatsapp,
        user_email: encodeCourseApplicantMeta(cleanShopName, cleanEmail),
        payment_method: isFreeCourse ? 'COURSE_FREE' : `COURSE_${selectedMethod?.name || 'Manual'}`,
        payment_number: isFreeCourse ? '' : (selectedMethod?.number || ''),
        sender_number: isFreeCourse ? '' : cleanSender,
        trx_id: isFreeCourse ? '' : cleanTrx,
        amount: isFreeCourse ? 0 : Math.max(0, Number(settings.course_price) || 0),
      });

      setSenderNumber('');
      setTrxId('');
      setShowSuccessMessage(true);
      await loadData(); // Reload to show status
    } catch (err: any) {
      setError(err.message || 'রিকোয়েস্ট সাবমিট করতে সমস্যা হয়েছে।');
    } finally {
      setIsSubmitting(false);
    }
  };

  const content = (
    <div className="w-full max-w-5xl mx-auto py-6 sm:py-10 px-4 space-y-6">
      {/* Header & Back Button */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <GlassButton
          onClick={() => safeNavigateBack(navigate, user ? '/dashboard' : '/')}
          className="inline-flex w-fit items-center gap-2 px-3.5 py-2 text-sm font-medium text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-zinc-100 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[10px] transition-colors cursor-pointer"
         material="tinted" tint={0.5}>
          <ArrowLeft className="w-4 h-4" strokeWidth={1.5} />
          <span>পেছনে যান</span>
        </GlassButton>
        
        <div className="flex-1 flex flex-wrap items-center justify-end gap-3">
          {hasApplied && applicationStatus ? (
            <div className="flex flex-wrap items-center justify-end gap-2.5">
              <div className={`px-4 py-2 rounded-[10px] flex items-center gap-2 text-sm font-semibold border ${
                applicationStatus.status === 'approved' 
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-[#059669] dark:text-emerald-400 border-emerald-200 dark:border-emerald-800/60' 
                  : applicationStatus.status === 'rejected'
                  ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 border-rose-200 dark:border-rose-800/60'
                  : 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-800/60'
              }`}>
                {applicationStatus.status === 'approved' && <CheckCircle2 className="w-4 h-4" strokeWidth={1.5} />}
                {applicationStatus.status === 'rejected' && <X className="w-4 h-4" strokeWidth={1.5} />}
                {applicationStatus.status === 'pending' && <Clock className="w-4 h-4" strokeWidth={1.5} />}
                
                <span>
                  কোর্স স্ট্যাটাস: {
                    applicationStatus.status === 'approved' ? 'অনুমোদিত' 
                    : applicationStatus.status === 'rejected' ? 'বাতিল করা হয়েছে' 
                    : 'পেন্ডিং'
                  }
                </span>
              </div>

              {applicationStatus.status === 'rejected' && (
                <>
                  {applicationStatus.admin_note && (
                    <span className="text-xs text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/60 px-3 py-2 rounded-[10px] font-medium">
                      কারণ: {applicationStatus.admin_note}
                    </span>
                  )}
                  <GlassButton
                    type="button"
                    onClick={() => {
                      setError('');
                      setShowSuccessMessage(false);
                      setShowApplyModal(true);
                    }}
                    disabled={loading || !settings}
                    className="flex items-center gap-2 px-5 py-2.5 bg-[#c2410c] hover:bg-[#9a3412] text-white text-sm font-semibold rounded-[10px] transition-colors cursor-pointer disabled:opacity-50"
                   material="tinted" tint={0.5}>
                    <GraduationCap className="w-4 h-4" strokeWidth={1.5} />
                    <span>পুনরায় এপ্লাই করুন</span>
                  </GlassButton>
                </>
              )}
            </div>
          ) : (
            <GlassButton
              type="button"
              onClick={() => {
                setError('');
                setShowSuccessMessage(false);
                setShowApplyModal(true);
              }}
              disabled={loading || !settings}
              className="flex items-center gap-2 px-5 py-2.5 bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold text-sm rounded-[10px] transition-colors cursor-pointer disabled:opacity-60"
             material="tinted" tint={0.5}>
              <GraduationCap className="w-4 h-4" strokeWidth={1.5} />
              <span>ড্রপশিপিং বা রিসেলিং কোর্সের জন্য এপ্লাই করুন</span>
              {loading || !settings ? (
                <span className="ml-1.5 px-2 py-0.5 bg-white/20 rounded-md text-[11px]">লোড হচ্ছে...</span>
              ) : settings.is_free || Number(settings.course_price) <= 0 ? (
                <span className="ml-1.5 px-2 py-0.5 bg-white/20 rounded-md text-[11px] uppercase">Free</span>
              ) : (
                <span className="ml-1.5 px-2 py-0.5 bg-white/20 rounded-md text-[11px] tabular-nums">৳ {settings.course_price}</span>
              )}
            </GlassButton>
          )}
        </div>
      </div>

      {/* Guidelines Content */}
      <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden">
        <div className="p-4 sm:p-6 bg-zinc-50 dark:bg-zinc-900/60 border-b border-zinc-200 dark:border-zinc-800">
          <p className="text-sm sm:text-base font-semibold text-[#c2410c] dark:text-orange-400 text-center sm:text-left leading-relaxed">
            আমাদের অ্যাপসের প্রোডাক্ট নিয়ে অনলাইনে সেল করার ক্ষেত্রে অবশ্যই নিচের সেলস গাইডলাইন এবং নিয়ম গুলো ফলো করে আমাদের সাথে কাজ করার নির্দেশ এবং অনুরোধ করা হলো।
          </p>
        </div>

        <div className="p-4 sm:p-6 space-y-8">
          
          {/* Section 1: Product Quality */}
          <section className="space-y-4">
            <h2 className="text-lg font-bold text-zinc-900 dark:text-zinc-100 text-center sm:text-left">প্রোডাক্ট কোয়ালিটি এবং সতর্কতা</h2>
            <p className="text-sm text-zinc-700 dark:text-zinc-300 leading-relaxed">
              অনেক সময় আমরা প্রোডাক্টের অরিজিনাল ছবি দিতে পারি না যার কারনে ক্যাটালগ ছবি দেখে প্রোডাক্ট কোয়ালিটি আপনারা বুঝতে পারেন না। যার কারনে কাস্টমারের রিভিউ এবং আমাদের টিমের মাধ্যমে কোয়ালিটি যাচাই করে প্রোডাক্টগুলোকে ভেরিফাইড এবং রেটিং করে দেওয়া হয়েছে। কাস্টমার সন্তুষ্টি এবং আপনার পেজের রেপুটেশন ধরে রাখতে অবশ্যই ভেরিফাইড প্রোডাক্ট নিয়ে কাজ করার অনুরোধ করা হলো। ভেরিফাইড প্রোডাক্টের মধ্যে কোন রেটিং এর প্রোডাক্ট কেমন তা নিচে বিস্তারিত দেওয়া হলো:
            </p>
            
            <div className="space-y-3">
              <div>
                <p className="text-sm text-zinc-700 dark:text-zinc-300 leading-relaxed">
                  <span className="font-bold text-[#059669] dark:text-emerald-400">(*****) ফাইভ স্টারঃ</span> ফাইভ স্টারের প্রোডাক্ট গুলো চোখ বন্ধ করে সেল করবেন ১০০% ভালো রিভিউ পাবেন। মূলত কিছু স্পেশাল কোয়ালিটির প্রোডাক্ট গুলোতেই আমরা ফাইভ স্টার দিয়ে থাকি।
                </p>
              </div>
              <div>
                <p className="text-sm text-zinc-700 dark:text-zinc-300 leading-relaxed">
                  <span className="font-bold text-[#059669] dark:text-emerald-400">(****) ফোর স্টারঃ</span> ফোর স্টার ক্যাটাগরির প্রোডাক্ট গুলো অবশ্যই ভালো কোয়ালিটির প্রোডাক্ট। একজন কাস্টমার হাতে পেয়ে অবশ্যই সন্তুষ্ট হবে এবং ভালো রিভিউ দিবে। কোন রকম দ্বিধা ছাড়াই ফোর স্টার ক্যাটাগরির প্রোডাক্ট সেল করতে পারেন। কোয়ালিটি নিয়ে আপনাকে ভাবতে হবে না।
                </p>
              </div>
              <div>
                <p className="text-sm text-zinc-700 dark:text-zinc-300 leading-relaxed">
                  <span className="font-bold text-[#059669] dark:text-emerald-400">(***) থ্রি স্টারঃ</span> থ্রি স্টার ক্যাটাগরির প্রোডাক্ট গুলো সেল করলেও আপনারা ভালো রিভিউ পাবেন যদি প্রাইজ অ্যাডজাস্ট করে সেল করেন। এই প্রোডাক্ট গুলো প্রাইজ অনুযায়ী কোয়ালিটি ঠিক থাকবে। আমাদের সাজেস্টেড প্রাইসে অথবা সাজেস্টেড প্রাইসের নিচে সেল করবেন এগুলো। এই প্রোডাক্ট গুলো প্রাইজ অনুযায়ী কোয়ালিটি ঠিক আছে এই কথা কাস্টমারকে স্পষ্ট না জানিয়ে সেল করলে কাস্টমার ছবি দেখে ভাববে কম টাকাতেই এত ভালো প্রোডাক্ট পাওয়া যাচ্ছে সেই ক্ষেত্রে কাস্টমার প্রোডাক্ট হাতে পেয়ে সন্তুষ্ট হবে না। কারণ কাস্টমার এটা ভেবে রেখেছিল প্রোডাক্ট অনেক ভালো। অতএব আগে থেকেই কাস্টমারকে জানিয়ে রাখতে হবে স্যার/ম্যাম এই প্রোডাক্টগুলো প্রাইজ অনুযায়ী কোয়ালিটি ভালো পাবেন।
                </p>
              </div>
              <div>
                <p className="text-sm text-zinc-700 dark:text-zinc-300 leading-relaxed">
                  <span className="font-bold text-[#059669] dark:text-emerald-400">(**) টু স্টারঃ</span> কিছু প্রোডাক্ট আছে মার্কেটে চলে ভালো, কিছু কাস্টমার ভালো রিভিউ দিবে, কিছু কাস্টমার পছন্দ করবে না। এটা নির্ভর করে কাস্টমারের রুচি পছন্দের উপরে। আপনারা অনেকে ইতিমধ্যে খেয়াল করেছেন একই প্রোডাক্ট কেউ ভালো রিভিউ দিচ্ছে কেউ খারাপ রিভিউ দিচ্ছে। কারণ নিম্নবিত্ত, মধ্যবিত্ত এবং উচ্চবিত্ত ফ্যামিলির ছেলে/মেয়ের পছন্দ কখনই এক হবে না। তবে এই ক্যাটাগরির প্রোডাক্ট সেল করে খারাপ রিভিউ পেলে আমরা কোন কমপ্লেইন গ্রহণ করবো না। আপনার নিজ দায়িত্বে সেল করতে হবে।
                </p>
              </div>
              <div>
                <p className="text-sm text-zinc-700 dark:text-zinc-300 leading-relaxed">
                  <span className="font-bold text-rose-600 dark:text-rose-400">লো-বাজেটের প্রোডাক্টঃ</span> আপনারা অনেকেই আমাদের জিজ্ঞেস করে থাকেন এগুলো প্রোডাক্ট তো কম দামেই পাওয়া যায়, অনুরূপ ভাবে আপনাদের কাস্টমারও আপনাদের সেম প্রশ্ন করে থাকে এগুলো অনেক কম দামে পাওয়া যায়। মূলত তাদের প্রশ্নের উত্তর হিসেবেই আমাদের এই লো-বাজেটের প্রোডাক্ট। এগুলো মাক্সিমামই কপি প্রোডাক্ট। কাপড় কোয়ালিটি ভালো হয় না এগুলোর। এছাড়াও আরও কিছু কারনে এই প্রোডাক্ট গুলো আপাতত রাখা। ধীরে ধীরে এগুলো সরিয়ে ফেলা হবে। প্রতিযোগিতার মার্কেটে অনেকে এগুলো সেলও করে আবার কিনেও থাকে। তো এই প্রোডাক্ট নিয়ে কাজ করতে আমরা কাউকে সাজেস্ট করিনা। ক্ষেত্র বিশেষ সেল করতে পারেন, তবে রিভিউ ভালো না আসার সম্ভাবনাই বেশি।
                </p>
              </div>
              <div>
                <p className="text-sm text-zinc-700 dark:text-zinc-300 leading-relaxed">
                  <span className="font-bold text-[#059669] dark:text-emerald-400">রেগুলার পোস্টঃ</span> আমাদের রেগুলার যে পোস্টগুলো করা হয় সেগুলোর অনেক গুলোতেই সাথে সাথে ভেরিফাইড, স্টার রেটিং করে দেওয়া সম্ভব হয় না। একটু লেট হয় কারন কাস্টমারের রিভিউর জন্য অপেক্ষা করতে হয়। তবে আমরা ২-৩ দিনের মধ্যেই সেগুলো রেটিং করে দিয়ে থাকি।
                </p>
              </div>
              
              <div className="pt-2">
                <p className="text-sm font-semibold text-[#059669] dark:text-emerald-400 leading-relaxed text-center sm:text-left">
                  পরিশেষে আপনাদের কাছে রিকোয়েস্ট থাকবে অন্তত থ্রি স্টার প্রোডাক্ট নিয়ে কাজ করতে। ফোর স্টার এবং ফাইভ স্টার প্রোডাক্ট নিয়ে বেশি বেশি সেল করার ট্রাই করবেন, শতভাগ ভালো রিভিউ পাবেন।
                </p>
              </div>
            </div>
          </section>

          <hr className="border-zinc-200 dark:border-zinc-800" />

          {/* Section 2: Order Rules */}
          <section className="space-y-4">
            <h2 className="text-lg font-bold text-zinc-900 dark:text-zinc-100 text-center sm:text-left">অর্ডার সংক্রান্ত নিয়মাবলী</h2>
            
            <div className="space-y-3">
              <div>
                <p className="text-sm text-zinc-700 dark:text-zinc-300 leading-relaxed">
                  <span className="font-bold text-[#059669] dark:text-emerald-400">অর্ডার গ্রহনঃ</span> ফেসবুক বা অন্যান্য সোশ্যাল মিডিয়া থেকে পাওয়া অর্ডারগুলো আমাদের অ্যাপসে প্লেস করে দেওয়ার পূর্বে অবশ্যই কাস্টমারের ফোন নাম্বারে কল করে কথা বলে অর্ডার কনফার্ম করতে হবে। এতে করে ফেক অর্ডার কমে যাবে এবং রিটার্নও কমে যাবে।
                </p>
              </div>
              <div>
                <p className="text-sm text-zinc-700 dark:text-zinc-300 leading-relaxed">
                  <span className="font-bold text-[#059669] dark:text-emerald-400">ডেলিভারি চার্জঃ</span> নতুন সেলারের ক্ষেত্রে প্রথম ২ টি অর্ডারের ডেলিভারি চার্জ অগ্রিম দিতে হবে। দুইটি অর্ডার ডেলিভারি হলে তখন আর অগ্রিম দিতে হবে না। এছাড়া ফেক অর্ডার কমানোর জন্য সর্বোচ্চ চেষ্টা করবেন কাস্টমারের থেকে ডেলিভারি চার্জ অগ্রিম গ্রহণ করার এবং কাস্টমারের নিকট থেকে পাওয়া ডেলিভারি চার্জ গুলো অবশ্যই আমাদের পেমেন্ট করে অর্ডার প্লেস করবেন।
                </p>
              </div>
              <div>
                <p className="text-sm text-zinc-700 dark:text-zinc-300 leading-relaxed">
                  <span className="font-bold text-[#059669] dark:text-emerald-400">ডেলিভারি ও রিটার্ন পলিসিঃ</span> ডেলিভারি ম্যান দাঁড়িয়ে থাকা অবস্থায় (ডেলিভারি ম্যানের সামনেই) প্রোডাক্টটি চেক করে নিতে হবে। ডেলিভারি ম্যানের সামনে চেক করে কোনো সমস্যা হলে সাথে সাথে ফেরত দিয়ে দিতে হবে এবং আমাদের খরচে আমরা ওটা ফেরত নিয়ে আসবো। ডেলিভারি ম্যান চলে আসার পর এক্সচেঞ্জ করে নিতে চাইলে সে ক্ষেত্রে ডেলিভারি চার্জ আবার দিতে হবে।
                </p>
              </div>
              <div>
                <p className="text-sm text-zinc-700 dark:text-zinc-300 leading-relaxed">
                  <span className="font-bold text-[#059669] dark:text-emerald-400">অর্ডার ভেরিফিকেশনঃ</span> ডেলিভারি চার্জ ছাড়া যারা অর্ডার করবেন, সেই সকল কাস্টমারদের আমাদের অফিস থেকে আপনাদের হয়ে কল করে কথা বলে কনফার্ম করা হবে। সেক্ষেত্রে কাস্টমার থেকে চার্জ অগ্রিম নেওয়ার পরেও যারা আমাদের পেমেন্ট করবেন না তাদের বিরুদ্ধে যথাযথ ব্যবস্থা নেওয়া হবে।
                </p>
              </div>
              <div className="pt-2">
                <p className="text-sm font-semibold text-[#059669] dark:text-emerald-400 leading-relaxed text-center sm:text-left">
                  উপরের নিয়মগুলো ফলো করে সেল করলে অবশ্যই রিটার্ন কম আসবে। রিটার্ন কমে গেলে আপনাদের ইনকাম টাও ভালো হবে এবং আমাদেরও রিটার্ন সংক্রান্ত লস কম হবে।
                </p>
              </div>
            </div>
          </section>

          <hr className="border-zinc-200 dark:border-zinc-800" />

          {/* Section 3: Account Security */}
          <section className="space-y-4">
            <h2 className="text-lg font-bold text-zinc-900 dark:text-zinc-100 text-center sm:text-left">একাউন্টের সম্পর্কিত নিরাপত্তা</h2>
            
            <div className="space-y-3">
              <div>
                <p className="text-sm text-zinc-700 dark:text-zinc-300 leading-relaxed">
                  <span className="font-bold text-[#059669] dark:text-emerald-400">একাউন্টের নিরাপত্তাঃ</span> আপনার একাউন্টের পাসওয়ার্ড কোন অবস্থাতেই কাউকে শেয়ার করবেন না। একাউন্ট করার সাথে সাথে আপনার নগদ এবং বিকাশ নাম্বার অ্যাড করে ফেলবেন, তাহলে কেউ পাসওয়ার্ড পেয়ে গেলেও উইথড্র দিতে পারবে না। কোন ধরনের প্রবলেম হওয়ার সাথে সাথে বেক্সো বিডির সাপোর্ট নাম্বারে যোগাযোগ করবেন।
                </p>
              </div>
              <div>
                <p className="text-sm text-zinc-700 dark:text-zinc-300 leading-relaxed">
                  <span className="font-bold text-[#059669] dark:text-emerald-400">ফ্রী মেম্বারশিপঃ</span> আমাদের প্লাটফর্মে কাজ করার জন্য এবং সেলার কোড পাওয়ার জন্য কোন রকম টাকা বা ফীর প্রয়োজন নেই। আপনারা সুযোগ নিয়ে কারো কাছ থেকে কোন টাকা নিবেন না এবং দিবেন না।
                </p>
              </div>
              <div className="pt-2">
                <p className="text-sm font-semibold text-[#059669] dark:text-emerald-400 leading-relaxed text-center sm:text-left">
                  আপনারা যারা টিম লিডার রয়েছেন, গাইডলাইন গুলো আপনাদের মেম্বারদের সাথে শেয়ার করবেন। এই গাইডলাইন গুলো ফলো করে আমাদের প্লাটফর্মে কাজ করলে আশা করি আপনারা ভালো প্রফিট করতে পারবেন। শুভ হোক আপনাদের আগামী দিনের বিজনেস।
                </p>
              </div>
            </div>
          </section>

        </div>
      </div>

      {/* Course Application Modal */}
      {showApplyModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl w-full max-w-lg p-6 sm:p-8 shadow-xl relative max-h-[90vh] overflow-y-auto">
            <GlassButton 
              onClick={() => {
                setShowApplyModal(false);
                setShowSuccessMessage(false);
              }}
              className="absolute top-4 right-4 p-2 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-600 dark:text-zinc-300 rounded-[8px] transition-colors cursor-pointer"
             material="tinted" tint={0.5}>
              <X className="w-4 h-4" strokeWidth={1.5} />
            </GlassButton>
            
            {showSuccessMessage ? (
              <div className="text-center py-8">
                <div className="w-16 h-16 bg-emerald-50 dark:bg-emerald-950/40 text-[#059669] dark:text-emerald-400 rounded-[10px] flex items-center justify-center mx-auto mb-5 border border-emerald-200 dark:border-emerald-800/60">
                  <CheckCircle className="w-8 h-8" strokeWidth={1.5} />
                </div>
                <h2 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100 mb-2">এপ্লাই সাকসেস!</h2>
                <p className="text-zinc-500 dark:text-zinc-400 mb-8 font-medium">আমাদের টিম আপনার সাথে খুব শীঘ্রই যোগাযোগ করবে।</p>
                <GlassButton
                  onClick={() => {
                    setShowSuccessMessage(false);
                    setShowApplyModal(false);
                  }}
                  className="w-full py-3 bg-[#059669] hover:bg-[#047857] text-white font-semibold rounded-[10px] transition-colors cursor-pointer"
                 material="tinted" tint={0.5}>
                  ঠিক আছে
                </GlassButton>
              </div>
            ) : (
              <>
                <div className="text-center mb-6 pt-2">
                  <div className="w-14 h-14 bg-orange-50 dark:bg-orange-950/40 text-[#c2410c] dark:text-orange-400 rounded-[10px] flex items-center justify-center mx-auto mb-4 border border-orange-200 dark:border-orange-800/60">
                    <GraduationCap className="w-7 h-7" strokeWidth={1.5} />
                  </div>
                  <h2 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">কোর্স অ্যাপ্লিকেশন</h2>
                  <p className="text-zinc-500 dark:text-zinc-400 mt-1.5 text-sm">ড্রপশিপিং ও রিসেলিং কোর্সে অংশগ্রহণ করতে ফর্মটি পূরণ করুন</p>
                </div>

                <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-1">
                <label className="text-sm font-semibold text-zinc-700 dark:text-zinc-300">আপনার নাম</label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="সম্পূর্ণ নাম লিখুন"
                  required
                  className="w-full px-3.5 py-2.5 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] focus:outline-none focus:border-[#c2410c] text-zinc-900 dark:text-zinc-100"
                />
              </div>

              <div className="space-y-1">
                <label className="text-sm font-semibold text-zinc-700 dark:text-zinc-300">শপের নাম (Shop Name)</label>
                <input
                  type="text"
                  value={shopName}
                  onChange={(e) => setShopName(e.target.value)}
                  placeholder="আপনার পেজ বা শপের নাম"
                  required
                  className="w-full px-3.5 py-2.5 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] focus:outline-none focus:border-[#c2410c] text-zinc-900 dark:text-zinc-100"
                />
              </div>

              <div className="space-y-1">
                <label className="text-sm font-semibold text-zinc-700 dark:text-zinc-300">হোয়াটসঅ্যাপ নাম্বার</label>
                <input
                  type="text"
                  value={whatsapp}
                  onChange={(e) => setWhatsapp(e.target.value)}
                  placeholder="01XXXXXXXXX"
                  required
                  className="w-full px-3.5 py-2.5 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] focus:outline-none focus:border-[#c2410c] text-zinc-900 dark:text-zinc-100 font-mono tabular-nums"
                />
              </div>

              <div className="space-y-1">
                <label className="text-sm font-semibold text-zinc-700 dark:text-zinc-300">ইমেইল ঠিকানা (Email)</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="example@gmail.com"
                  required
                  className="w-full px-3.5 py-2.5 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] focus:outline-none focus:border-[#c2410c] text-zinc-900 dark:text-zinc-100"
                />
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">আবেদন অনুমোদিত হলে এই ইমেইলে কনফার্মেশন পাঠানো হবে।</p>
              </div>

              {/* Payment Section if not free */}
              {settings && !settings.is_free && Number(settings.course_price) > 0 && (
                <div className="mt-6 pt-6 border-t border-zinc-200 dark:border-zinc-800">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="font-bold text-zinc-900 dark:text-zinc-100">কোর্স ফি</h3>
                    <span className="px-3 py-1 bg-orange-50 dark:bg-orange-950/40 text-[#c2410c] dark:text-orange-400 font-bold rounded-md text-lg tabular-nums">
                      ৳ {settings.course_price}
                    </span>
                  </div>

                  <div className="space-y-4">
                    <div className="space-y-2">
                      <label className="text-sm font-semibold text-zinc-700 dark:text-zinc-300">পেমেন্ট মেথড সিলেক্ট করুন</label>
                      {paymentMethods.length === 0 ? (
                        <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-amber-700 dark:text-amber-300 rounded-[10px] text-xs font-medium">
                          বর্তমানে কোনো সক্রিয় পেমেন্ট মেথড পাওয়া যায়নি। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 gap-3">
                          {paymentMethods.map(method => (
                            <GlassButton
                              key={method.id}
                              type="button"
                              onClick={() => setSelectedMethod(method)}
                              className={`flex items-center gap-2 p-3 rounded-[10px] border text-sm font-semibold transition-colors cursor-pointer ${
                                selectedMethod?.id === method.id 
                                  ? 'bg-orange-50 dark:bg-orange-950/40 border-[#c2410c] text-[#c2410c] dark:text-orange-400'
                                  : 'bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-400 hover:border-zinc-300'
                              }`}
                             material="tinted" tint={0.5}>
                              <CreditCard className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                              {method.name}
                            </GlassButton>
                          ))}
                        </div>
                      )}
                    </div>

                    {selectedMethod && (
                      <div className="p-4 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] space-y-3">
                        <div className="flex items-center justify-between">
                          <div>
                            <p className="text-xs text-zinc-500 mb-1">{selectedMethod.name} ({selectedMethod.type})</p>
                            <p className="text-lg font-bold text-zinc-900 dark:text-zinc-100 font-mono tabular-nums">{selectedMethod.number}</p>
                          </div>
                          <GlassButton 
                            type="button"
                            onClick={() => handleCopy(selectedMethod.number)}
                            className="p-2 bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-[8px] text-zinc-500 hover:text-[#c2410c] transition-colors cursor-pointer"
                           material="tinted" tint={0.5}>
                            {copiedText === selectedMethod.number ? <CheckCircle className="w-4 h-4 text-[#059669]" strokeWidth={1.5} /> : <Copy className="w-4 h-4" strokeWidth={1.5} />}
                          </GlassButton>
                        </div>
                        {selectedMethod.instruction && (
                          <p className="text-[11px] p-2 bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-400 rounded-[8px]">
                            {selectedMethod.instruction}
                          </p>
                        )}
                      </div>
                    )}

                    {selectedMethod && (
                      <div className="space-y-4 pt-2">
                        <div className="space-y-1">
                          <label className="text-sm font-semibold text-zinc-700 dark:text-zinc-300">যে নাম্বার থেকে টাকা পাঠিয়েছেন</label>
                          <input
                            type="text"
                            value={senderNumber}
                            onChange={(e) => setSenderNumber(e.target.value)}
                            placeholder="যেমন: 018XXXXXXXX"
                            required
                            className="w-full px-3.5 py-2.5 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] focus:outline-none focus:border-[#c2410c] font-mono tabular-nums"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-sm font-semibold text-zinc-700 dark:text-zinc-300">ট্রানজেকশন আইডি (TrxID)</label>
                          <input
                            type="text"
                            value={trxId}
                            onChange={(e) => setTrxId(e.target.value)}
                            placeholder="যেমন: 8N7A6B5C4D"
                            required
                            className="w-full px-3.5 py-2.5 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] focus:outline-none focus:border-[#c2410c] font-mono tabular-nums"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {error && (
                <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-rose-600 dark:text-rose-400 rounded-[10px] text-sm font-medium flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.5} />
                  <p>{error}</p>
                </div>
              )}

              <GlassButton
                type="submit"
                disabled={isSubmitting || !settings || (!settings.is_free && Number(settings.course_price) > 0 && !selectedMethod)}
                className="w-full py-3 bg-[#c2410c] hover:bg-[#9a3412] disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold rounded-[10px] transition-colors cursor-pointer mt-4"
               material="tinted" tint={0.5}>
                {isSubmitting ? 'সাবমিট হচ্ছে...' : 'এপ্লাই করুন'}
              </GlassButton>
            </form>
            </>
            )}
          </div>
        </div>
      )}
    </div>
  );

  if (user) {
    return <DashboardLayout>{content}</DashboardLayout>;
  }

  return (
    <div className="min-h-screen bg-[#fafaf9] dark:bg-[#09090b]">
      {content}
    </div>
  );
}
