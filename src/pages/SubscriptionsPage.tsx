import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import DashboardLayout from '../components/dashboard/DashboardLayout';
import { 
  Crown, 
  CheckCircle2, 
  Clock, 
  ChevronRight, 
  Video, 
  GraduationCap,
  ShieldCheck,
  AlertCircle,
  ArrowLeft
} from 'lucide-react';
import { getCourseRequests, getVipVideoRequests, PremiumVideoRequest } from '../lib/videoPaymentService';
import { safeNavigateBack } from '../lib/navigationUtils';
import { GlassButton } from '@/components/liquid-glass';

export default function SubscriptionsPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [subscriptions, setSubscriptions] = useState<PremiumVideoRequest[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (user?.id) {
      loadSubscriptions(user.id);
    } else {
      setSubscriptions([]);
      setLoading(false);
    }
  }, [user?.id]);

  const loadSubscriptions = async (userId: string) => {
    try {
      setLoading(true);
      const [courseReqs, videoReqs] = await Promise.all([
        getCourseRequests(userId, 50),
        getVipVideoRequests(userId, 50)
      ]);
      const combined = [...courseReqs, ...videoReqs]
        .filter(r => r.user_id === userId && r.status === 'approved')
        .sort((a, b) => new Date(b.approved_at || b.created_at).getTime() - new Date(a.approved_at || a.created_at).getTime());
      setSubscriptions(combined);
    } catch (err) {
      console.error('Failed to load subscriptions:', err);
    } finally {
      setLoading(false);
    }
  };

  const isCourse = (method: string) => (method || '').startsWith('COURSE');

  return (
    <DashboardLayout>
      <div className="max-w-4xl mx-auto py-6 sm:py-10 px-4">
        {/* Header */}
        <div className="flex items-center gap-4 mb-8">
          <GlassButton
            onClick={() => safeNavigateBack(navigate, '/dashboard')}
            className="p-2 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[10px] hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
           material="tinted" tint={0.5}>
            <ArrowLeft className="w-5 h-5" strokeWidth={1.5} />
          </GlassButton>
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-zinc-900 dark:text-white flex items-center gap-3">
              <Crown className="w-7 h-7 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />
              আমার সাবস্ক্রিপশন (My Subscriptions)
            </h1>
            <p className="text-zinc-500 dark:text-zinc-400 mt-1 text-sm">আপনার সক্রিয় সার্ভিস ও মেম্বারশিপ তালিকা</p>
          </div>
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-20">
            <div className="w-9 h-9 border-3 border-[#c2410c] border-t-transparent rounded-full animate-spin" />
          </div>
        ) : subscriptions.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {subscriptions.map((sub) => (
              <div 
                key={sub.id}
                className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-6 relative overflow-hidden group hover:border-zinc-300 dark:hover:border-zinc-700 transition-colors"
              >
                {/* Status Badge */}
                <div className="absolute top-4 right-4 px-2.5 py-1 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 rounded-md text-[10px] font-bold uppercase tracking-wider flex items-center gap-1 border border-emerald-200 dark:border-emerald-800/50">
                  <CheckCircle2 className="w-3 h-3" strokeWidth={1.5} />
                  Active
                </div>

                <div className="flex items-start gap-4 mb-6">
                  <div className={`p-3.5 rounded-[10px] shrink-0 ${isCourse(sub.payment_method) ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400' : 'bg-orange-50 dark:bg-orange-950/40 text-[#c2410c] dark:text-orange-400'}`}>
                    {isCourse(sub.payment_method) ? <GraduationCap className="w-7 h-7" strokeWidth={1.5} /> : <Video className="w-7 h-7" strokeWidth={1.5} />}
                  </div>
                  <div>
                    <h3 className="text-lg font-bold text-zinc-900 dark:text-white mb-1">
                      {isCourse(sub.payment_method) ? 'প্রিমিয়াম ড্রপশিপিং কোর্স' : 'প্রিমিয়াম ভিডিও মেম্বারশিপ'}
                    </h3>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 font-mono">
                      ID: {sub.id.toUpperCase().slice(0, 8)}
                    </p>
                  </div>
                </div>

                <div className="space-y-3 mb-6">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-zinc-500">শুরু হয়েছে:</span>
                    <span className="font-semibold text-zinc-700 dark:text-zinc-300 tabular-nums">
                      {new Date(sub.approved_at || sub.created_at).toLocaleDateString('bn-BD')}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-zinc-500">মেয়াদ:</span>
                    <span className="font-semibold text-emerald-700 dark:text-emerald-400">লাইফটাইম এক্সেস</span>
                  </div>
                </div>

                <GlassButton 
                  onClick={() => navigate(isCourse(sub.payment_method) ? '/dashboard/sales-guideline' : '/dashboard/learning-videos')}
                  className="w-full py-3 bg-[#c2410c] hover:bg-[#9a3412] text-white font-bold rounded-[10px] text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                 material="tinted" tint={0.5}>
                  সার্ভিসটি দেখুন
                  <ChevronRight className="w-4 h-4" strokeWidth={1.5} />
                </GlassButton>
              </div>
            ))}
          </div>
        ) : (
          <div className="bg-white dark:bg-[#111113] border border-dashed border-zinc-300 dark:border-zinc-800 rounded-xl p-10 text-center">
            <div className="w-16 h-16 bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl flex items-center justify-center mx-auto mb-4">
              <ShieldCheck className="w-8 h-8 text-zinc-400" strokeWidth={1.5} />
            </div>
            <h3 className="text-xl font-bold text-zinc-900 dark:text-white mb-2">আপনার কোনো সক্রিয় সাবস্ক্রিপশন নেই</h3>
            <p className="text-zinc-500 dark:text-zinc-400 mb-8 max-w-sm mx-auto text-sm">
              আমাদের প্রিমিয়াম কোর্স বা ভিডিও গ্রুপের এক্সেস নিতে কোর্স সেকশন বা লার্নিং ভিডিও পেজে ভিজিট করুন।
            </p>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
              <GlassButton 
                onClick={() => navigate('/dashboard/sales-guideline')}
                className="px-6 py-3 bg-[#c2410c] hover:bg-[#9a3412] text-white font-bold rounded-[10px] text-sm transition-colors cursor-pointer"
               material="tinted" tint={0.5}>
                কোর্স দেখুন
              </GlassButton>
              <GlassButton 
                onClick={() => navigate('/dashboard/learning-videos')}
                className="px-6 py-3 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200 font-bold rounded-[10px] text-sm transition-colors cursor-pointer"
               material="tinted" tint={0.5}>
                লার্নিং ভিডিও
              </GlassButton>
            </div>
          </div>
        )}

        {/* Benefits Card */}
        <div className="mt-10 p-6 sm:p-8 bg-zinc-900 dark:bg-[#111113] rounded-xl border border-zinc-800 text-white relative overflow-hidden">
          <div className="relative z-10">
            <h3 className="text-lg sm:text-xl font-bold mb-4 flex items-center gap-2">
              <Crown className="w-5 h-5 text-amber-400" strokeWidth={1.5} />
              প্রিমিয়াম মেম্বারশিপের সুবিধাসমূহ
            </h3>
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {[
                'এক্সক্লুসিভ মার্কেটিং গাইডলাইন',
                'প্রিমিয়াম ভিডিও এক্সেস',
                'সরাসরি মেন্টর সাপোর্ট',
                'হট সেলিং প্রোডাক্ট লিস্ট',
                'টেলিগ্রাম প্রিমিয়াম গ্রুপ',
                'ফ্রি ই-কমার্স টিপস'
              ].map((benefit, i) => (
                <li key={i} className="flex items-center gap-2 text-sm text-zinc-300">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" strokeWidth={1.5} />
                  {benefit}
                </li>
              ))}
            </ul>
          </div>
          <div className="absolute -bottom-10 -right-10 opacity-10">
            <Crown className="w-40 h-40" strokeWidth={1} />
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}
