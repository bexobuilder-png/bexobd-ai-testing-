import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Briefcase, CheckCircle2, ChevronRight } from 'lucide-react';
import DashboardLayout from '../components/dashboard/DashboardLayout';
import { getFreelanceServices, FreelanceService } from '../lib/freelanceService';
import { getThumbnailProductImageUrl } from '../lib/imageOptimizer';
import {
  getCachedSiteSocialSettings,
  getSiteSocialSettings,
  type SiteSocialSettings,
} from '../lib/siteSettingsService';
import { GlassButton } from '@/components/liquid-glass';

export default function FreelanceMarketplacePage() {
  const [services, setServices] = useState<FreelanceService[]>([]);
  const [loading, setLoading] = useState(true);
  const [siteSettings, setSiteSettings] = useState<SiteSocialSettings>(() => getCachedSiteSocialSettings());
  const navigate = useNavigate();

  useEffect(() => {
    let active = true;
    const loadSettings = () => {
      getSiteSocialSettings()
        .then((data) => {
          if (active && data) setSiteSettings(data);
        })
        .catch(() => {});
    };
    loadSettings();
    window.addEventListener('bexo_site_settings_updated', loadSettings);
    return () => {
      active = false;
      window.removeEventListener('bexo_site_settings_updated', loadSettings);
    };
  }, []);

  useEffect(() => {
    loadServices();
  }, []);

  const loadServices = async () => {
    try {
      const data = await getFreelanceServices();
      setServices(data);
    } catch (error) {
      console.error(error);
    } finally {
      setLoading(false);
    }
  };

  return (
    <DashboardLayout>
      <div className="max-w-7xl mx-auto space-y-6 sm:space-y-8 pb-10 relative">
        
        {/* Banner */}
        <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-6 sm:p-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="max-w-2xl">
            <h1 className="text-2xl sm:text-3xl font-bold text-zinc-900 dark:text-white mb-2.5 flex items-center gap-3">
              <span className="w-10 h-10 rounded-[10px] bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <Briefcase className="w-5 h-5" strokeWidth={1.5} />
              </span>
              SmartWork || Freelancing Marketplace
            </h1>
            <p className="text-zinc-600 dark:text-zinc-300 text-sm sm:text-base leading-relaxed">
              আপনাদের বিজনেস এবং ডিজিটাল মার্কেটিং রিলেটেড সকল ধরনের সার্ভিস পাচ্ছেন এই প্ল্যাটফর্ম থেকে। এখানে পাচ্ছেন দক্ষ ফ্রিল্যান্সারদের মাধ্যমে প্রফেশনাল লেভেলের কাজ করিয়ে নেওয়ার সুযোগ।
            </p>
          </div>
          
          <div className="flex flex-wrap gap-3 shrink-0">
            <GlassButton 
              onClick={() => navigate('/dashboard/freelance-instructions')}
              className="px-5 py-2.5 bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-100 hover:bg-zinc-200 dark:hover:bg-zinc-800 font-semibold rounded-[10px] transition-colors cursor-pointer text-sm"
             material="tinted" tint={0.5}>
              নির্দেশনা সমূহ
            </GlassButton>
            <GlassButton
              onClick={() => navigate('/dashboard/support/tickets')}
              className="px-5 py-2.5 bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold rounded-[10px] transition-colors cursor-pointer text-sm"
             material="tinted" tint={0.5}>
              Join as Expert
            </GlassButton>
          </div>
        </div>

        {/* Services Grid */}
        {!siteSettings.freelance_marketplace_enabled ? (
          <div className="text-center py-20 bg-white dark:bg-[#111113] rounded-xl border border-zinc-200 dark:border-zinc-800 px-4">
            <Briefcase className="w-14 h-14 text-zinc-300 dark:text-zinc-700 mx-auto mb-4" strokeWidth={1.5} />
            <h2 className="text-xl font-bold text-zinc-900 dark:text-zinc-100">শীঘ্রই আসছে</h2>
            <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-2 max-w-md mx-auto">
              ফ্রিল্যান্সিং মার্কেটপ্লেসে নতুন সার্ভিস যুক্ত হলেই এখানে দেখতে পাবেন।
            </p>
          </div>
        ) : loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div key={`serv-skel-${idx}`} className="bg-white dark:bg-[#111113] rounded-xl overflow-hidden border border-zinc-200 dark:border-zinc-800 p-4 space-y-3">
                <div className="aspect-[4/3] w-full bg-zinc-200 dark:bg-zinc-800 rounded-[10px]" />
                <div className="h-4 w-3/4 bg-zinc-200 dark:bg-zinc-800 rounded" />
                <div className="h-3 w-1/2 bg-zinc-200 dark:bg-zinc-800 rounded" />
                <div className="h-10 w-full bg-zinc-200 dark:bg-zinc-800 rounded-[10px]" />
              </div>
            ))}
          </div>
        ) : services.length === 0 ? (
          <div className="text-center py-20 bg-white dark:bg-[#111113] rounded-xl border border-zinc-200 dark:border-zinc-800 px-4">
            <Briefcase className="w-14 h-14 text-zinc-300 dark:text-zinc-700 mx-auto mb-4" strokeWidth={1.5} />
            <h2 className="text-xl font-bold text-zinc-900 dark:text-zinc-200">শীঘ্রই আসছে</h2>
            <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-2">
              এখনো কোনো ফ্রিল্যান্স সার্ভিস পোস্ট করা হয়নি। শীঘ্রই সার্ভিস যুক্ত করা হবে।
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {services.map((service) => (
              <div key={service.id} className="bg-white dark:bg-[#111113] rounded-xl overflow-hidden border border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700 transition-colors flex flex-col">
                <div className="aspect-[4/3] w-full bg-zinc-100 dark:bg-zinc-900 relative overflow-hidden">
                  {service.image_url ? (
                    <img src={getThumbnailProductImageUrl(service.image_url, 400)} alt={service.title} width={400} height={300} loading="lazy" decoding="async" className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-zinc-400">No Image</div>
                  )}
                  <div className="absolute top-3 left-3 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 px-3 py-1.5 rounded-md text-xs font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                    <Briefcase className="w-3.5 h-3.5" strokeWidth={1.5} />
                    {service.title.substring(0, 30)}{service.title.length > 30 ? '...' : ''}
                  </div>
                </div>
                
                <div className="p-5 flex-1 flex flex-col">
                  <div className="flex items-center gap-1.5 mb-4 text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 flex-wrap tabular-nums">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" strokeWidth={1.5} />
                    <span className="font-semibold text-zinc-900 dark:text-zinc-100">{service.author_name}</span>
                    <span className="text-zinc-300 dark:text-zinc-600">|</span>
                    <span>{service.author_level}</span>
                    <span className="text-zinc-300 dark:text-zinc-600">|</span>
                    <span>TK <span className="text-[#c2410c] dark:text-orange-400 font-bold">{service.price}</span> {service.price_type}</span>
                  </div>
                  
                  <div className="mt-auto pt-3">
                    <GlassButton 
                      onClick={() => navigate(`/dashboard/freelance/${service.id}`)}
                      className="w-full py-2.5 bg-[#c2410c] hover:bg-[#9a3412] text-white text-sm font-bold rounded-[10px] transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                     material="tinted" tint={0.5}>
                      Service details <ChevronRight className="w-4 h-4" strokeWidth={1.5} />
                    </GlassButton>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
