import { useState, useEffect } from 'react';
import { 
  RefreshCw, 
  Boxes, 
  Printer, 
  Store, 
  Wallet, 
  Laptop, 
  UserCheck, 
  Smartphone, 
  Megaphone, 
  Rocket, 
  Code2, 
  Globe2,
  ArrowRight,
  Package,
  X
} from 'lucide-react';

import { SERVICES_DATA, type ServiceDataItem } from '../data/servicesData';
import {
  getCachedSiteSocialSettings,
  getSiteSocialSettings,
  type SiteSocialSettings,
} from '../lib/siteSettingsService';
import { GlassButton } from '@/components/liquid-glass';

interface ServiceItem extends ServiceDataItem {
  icon: any;
}

const SERVICE_ICONS: Record<string, any> = {
  reselling: RefreshCw,
  wholesale: Boxes,
  'custom-print': Printer,
  supplier: Store,
  leadership: Wallet,
  freelancing: Laptop,
  'micro-jobs': UserCheck,
  'mobile-recharge': Smartphone,
  'digital-marketing': Megaphone,
  boosting: Rocket,
  'ecommerce-site': Code2,
  'dropshipping-site': Globe2,
};

const ALL_SERVICES: ServiceItem[] = SERVICES_DATA.map((item) => ({
  ...item,
  icon: SERVICE_ICONS[item.id] || Store,
}));

export default function Services({ headingLevel = 'h2' }: { headingLevel?: 'h1' | 'h2' }) {
  const [selectedService, setSelectedService] = useState<ServiceItem | null>(null);
  const [siteSettings, setSiteSettings] = useState<SiteSocialSettings>(() => getCachedSiteSocialSettings());
  const HeadingTag = headingLevel;

  useEffect(() => {
    let active = true;
    const load = () => {
      getSiteSocialSettings()
        .then((data) => {
          if (active && data) {
            setSiteSettings((prev) => (prev.updated_at === data.updated_at ? prev : data));
          }
        })
        .catch(() => {});
    };
    load();
    window.addEventListener('bexo_site_settings_updated', load);
    return () => {
      active = false;
      window.removeEventListener('bexo_site_settings_updated', load);
    };
  }, []);

  const services = ALL_SERVICES.filter((item) => {
    if (item.id === 'custom-print' && !siteSettings.customize_print_enabled) return false;
    if (item.id === 'freelancing' && !siteSettings.freelance_marketplace_enabled) return false;
    return true;
  });

  // Close modal on Escape key and prevent background scroll when open
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedService(null);
      }
    };

    if (selectedService) {
      document.body.style.overflow = 'hidden';
      window.addEventListener('keydown', handleKeyDown);
    } else {
      document.body.style.overflow = '';
    }

    return () => {
      document.body.style.overflow = '';
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [selectedService]);

  return (
    <section id="services" className="py-12 lg:py-18 bg-[#fafaf9] dark:bg-[#09090b] border-b border-zinc-200 dark:border-zinc-800">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Section Header */}
        <div className="text-center max-w-2xl mx-auto mb-8 lg:mb-10">
          <HeadingTag className="text-2xl sm:text-3xl font-bold text-zinc-900 dark:text-white tracking-tight mb-2">
            আমাদের সার্ভিস সমূহ
          </HeadingTag>
          <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-400">
            আমাদের এই প্ল্যাটফর্মের মাধ্যমে আপনি পাচ্ছেন অসংখ্য বিজনেস এবং ইনকাম করার সুযোগ।
          </p>
        </div>

        {/* Visible Services Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {services.map((service) => {
            const ServiceIcon = service.icon;
            return (
              <GlassButton
                key={service.id}
                type="button"
                onClick={() => setSelectedService(service)}
                className={`w-full text-left bg-white dark:bg-zinc-900 rounded-xl p-4 sm:p-5 min-h-[72px] border transition-colors flex items-center justify-between group cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c] ${
                  service.highlighted
                    ? 'border-[#c2410c] bg-orange-50/40 dark:bg-zinc-900'
                    : 'border-zinc-200 dark:border-zinc-800 hover:border-[#c2410c]/60 dark:hover:border-orange-500/60'
                }`}
                aria-haspopup="dialog"
                aria-label={`${service.title} বিস্তারিত দেখুন`}
               material="tinted" tint={0.5}>
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-[10px] bg-orange-50 dark:bg-orange-500/10 border border-orange-200 dark:border-orange-500/20 flex items-center justify-center text-[#c2410c] dark:text-orange-400 shrink-0 group-hover:bg-[#c2410c] group-hover:text-white transition-colors">
                    <ServiceIcon className="w-5 h-5 stroke-[1.5]" />
                  </div>
                  <span className="font-semibold text-zinc-800 dark:text-zinc-200 text-sm sm:text-[15px] truncate group-hover:text-[#c2410c] dark:group-hover:text-orange-400 transition-colors">
                    {service.title}
                  </span>
                </div>

                <div className="w-8 h-8 rounded-lg border border-zinc-200 dark:border-zinc-700 flex items-center justify-center text-zinc-500 dark:text-zinc-400 group-hover:border-[#c2410c] group-hover:bg-[#c2410c] group-hover:text-white shrink-0 transition-colors ml-2">
                  <ArrowRight className="w-4 h-4 stroke-[1.5]" />
                </div>
              </GlassButton>
            );
          })}
        </div>
      </div>

      {/* Service Details Modal Popup */}
      {selectedService && (
        <div 
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-zinc-950/60 transition-opacity duration-200"
          onClick={() => setSelectedService(null)}
          role="presentation"
        >
          <div 
            className="relative w-full max-w-lg bg-white dark:bg-zinc-900 rounded-2xl shadow-xl border border-zinc-200 dark:border-zinc-800 p-6 sm:p-7 max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="service-modal-title"
          >
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-4 border-b border-zinc-100 dark:border-zinc-800 pb-3 sm:pb-4 mb-5">
              <h3 
                id="service-modal-title" 
                className="text-xl sm:text-2xl font-bold text-zinc-900 dark:text-white tracking-tight leading-snug"
              >
                {selectedService.modalTitle}
              </h3>
              <GlassButton
                type="button"
                onClick={() => setSelectedService(null)}
                className="text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 w-10 h-10 flex items-center justify-center rounded-[10px] transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c]"
                aria-label="বন্ধ করুন"
               tint={0.5}>
                <X className="w-5 h-5 stroke-[1.5]" />
              </GlassButton>
            </div>

            {/* Package Icon */}
            <div className="mb-4 flex items-center">
              <div className="w-11 h-11 rounded-[10px] bg-orange-50 dark:bg-orange-500/10 border border-orange-200 dark:border-orange-500/20 flex items-center justify-center text-[#c2410c] dark:text-orange-400">
                <Package className="w-5 h-5 stroke-[1.5]" />
              </div>
            </div>

            {/* Modal Body Message */}
            <p className="text-zinc-600 dark:text-zinc-300 text-sm sm:text-base leading-relaxed text-left mb-6 whitespace-pre-line font-normal">
              {selectedService.description}
            </p>

            {/* "বন্ধ করুন" Close Action Button */}
            <GlassButton
              type="button"
              onClick={() => setSelectedService(null)}
              className="w-full min-h-[46px] py-2.5 px-6 rounded-[10px] font-semibold text-white text-sm sm:text-base bg-[#c2410c] hover:bg-[#9a3412] transition-colors cursor-pointer text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c] focus-visible:ring-offset-2"
             size="lg" material="tinted" tint={0.5}>
              বন্ধ করুন
            </GlassButton>
          </div>
        </div>
      )}
    </section>
  );
}
