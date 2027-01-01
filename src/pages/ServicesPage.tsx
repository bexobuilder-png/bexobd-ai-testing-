import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Navbar from '../components/Navbar';
import Services from '../components/Services';
import Footer from '../components/Footer';
import SEO from '../components/SEO';
import { useInPublicLayout } from '../components/PublicLayout';
import { ROUTE_META_MAP, buildServicesSchemas } from '../data/seoRoutes';
import { SERVICES_DATA } from '../data/servicesData';
import {
  getCachedSiteSocialSettings,
  getSiteSocialSettings,
  type SiteSocialSettings,
} from '../lib/siteSettingsService';
import { ArrowRight, CheckCircle2 } from 'lucide-react';
import { GlassLayer } from '@/components/liquid-glass';

export default function ServicesPage() {
  const meta = ROUTE_META_MAP['/services'];
  const inPublicLayout = useInPublicLayout();
  const ContentTag = inPublicLayout ? 'div' : 'main';
  const [siteSettings, setSiteSettings] = useState<SiteSocialSettings>(() => getCachedSiteSocialSettings());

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

  const visibleServices = SERVICES_DATA.filter((service) => {
    if (service.id === 'custom-print' && !siteSettings.customize_print_enabled) return false;
    if (service.id === 'freelancing' && !siteSettings.freelance_marketplace_enabled) return false;
    return true;
  });

  const pageBody = (
    <>
      <SEO
        title={meta.title}
        description={meta.description}
        path={meta.path}
        lang={meta.lang}
        schema={buildServicesSchemas()}
      />
      <ContentTag className="flex-grow flex flex-col">
        <Services headingLevel="h1" />

        <section className="py-12 lg:py-16 bg-white dark:bg-[#09090b] border-b border-zinc-200 dark:border-zinc-800">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
            <div className="max-w-3xl space-y-3">
              <h2 className="text-2xl sm:text-3xl font-bold text-zinc-900 dark:text-white tracking-tight">
                সকল সার্ভিসের বিস্তারিত বিবরণ
              </h2>
              <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-300 leading-relaxed">
                বাংলাদেশে শূন্য বিনিয়োগে অনলাইন ব্যবসা (dropshipping Bangladesh ও reselling Bangladesh) পরিচালনা করার জন্য BexoBD এক ছাতার নিচে সমন্বিত ডিজিটাল ও লজিস্টিক সার্ভিস প্রদান করছে। নিচে প্রতিটি সক্রিয় সার্ভিসের বিস্তারিত সুবিধা তুলে ধরা হলো।
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {visibleServices.map((service) => (
                <article
                  key={service.id}
                  className="bg-[#fafaf9] dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-6 space-y-2.5"
                 data-glass-host="">
                  <GlassLayer tint={0.5} swell={false} />
                  <h3 className="text-lg font-semibold text-zinc-900 dark:text-white flex items-center gap-2">
                    <CheckCircle2 className="w-5 h-5 text-[#c2410c] dark:text-orange-400 shrink-0 stroke-[1.5]" />
                    <span>{service.modalTitle}</span>
                  </h3>
                  <p className="text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed">
                    {service.description}
                  </p>
                </article>
              ))}
            </div>

            <div className="rounded-2xl bg-[#fafaf9] dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h3 className="text-lg font-semibold text-zinc-900 dark:text-white">
                  আজই আপনার রিসেলিং বা ই-কমার্স যাত্রা শুরু করুন
                </h3>
                <p className="text-sm text-zinc-600 dark:text-zinc-300">
                  সারাদেশে ৬৪ জেলায় COD ডেলিভারি সুবিধা ও ওয়্যারহাউস সাপোর্টসহ ব্যবসা পরিচালনা করুন।
                </p>
              </div>
              <div className="flex flex-wrap gap-3">
                <Link
                  to="/register"
                  className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white text-sm font-semibold min-h-[44px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c] focus-visible:ring-offset-2"
                >
                  <span>রেজিস্ট্রেশন করুন</span>
                  <ArrowRight className="w-4 h-4 stroke-[1.5]" />
                </Link>
                <Link
                  to="/products"
                  className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-[10px] bg-white dark:bg-zinc-800 border border-zinc-300 dark:border-zinc-700 text-zinc-900 dark:text-zinc-100 text-sm font-semibold hover:border-[#c2410c] min-h-[44px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c]"
                >
                  <span>পণ্যসমূহ দেখুন</span>
                </Link>
                <Link
                  to="/contact"
                  className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-[10px] bg-white dark:bg-zinc-800 border border-zinc-300 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 text-sm font-medium hover:border-[#c2410c] min-h-[44px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c]"
                >
                  <span>যোগাযোগ করুন</span>
                </Link>
              </div>
            </div>
          </div>
        </section>
      </ContentTag>
    </>
  );

  if (inPublicLayout) {
    return pageBody;
  }

  return (
    <div className="min-h-screen flex flex-col font-sans w-full bg-[#fafaf9] dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 transition-colors duration-200">
      <Navbar />
      {pageBody}
      <Footer />
    </div>
  );
}

