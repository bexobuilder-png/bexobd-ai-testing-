import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, HelpCircle } from 'lucide-react';
import SEO from '../components/SEO';
import { ROUTE_META_MAP, buildHomeSchemas } from '../data/seoRoutes';
import { buildDynamicFaqData } from '../data/faqData';
import { useAuth } from '../contexts/AuthContext';
import { checkIsAdmin, checkIsSubAdmin } from '../lib/authUtils';
import { extractOAuthErrorFromUrl } from '../lib/supabase';
import { getCachedSiteSocialSettings, getSiteSocialSettings, SiteSocialSettings } from '../lib/siteSettingsService';
import { sanitizeExternalUrl } from '../lib/urlSafety';
import Navbar from '../components/Navbar';
import Hero from '../components/Hero';
import About from '../components/About';
import Services from '../components/Services';
import Features from '../components/Features';
import Products from '../components/Products';
import PostsSection from '../components/posts/PostsSection';
import HowItWorks from '../components/HowItWorks';
import Reviews from '../components/Reviews';
import Experience from '../components/Experience';
import Contact from '../components/Contact';
import Footer from '../components/Footer';
import { useInPublicLayout } from '../components/PublicLayout';

export default function HomePage() {
  const inPublicLayout = useInPublicLayout();
  const { user, profile, loading } = useAuth();
  const navigate = useNavigate();
  const homeMeta = ROUTE_META_MAP['/'];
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
    window.addEventListener('bexo_delivery_settings_updated', load);
    return () => {
      active = false;
      window.removeEventListener('bexo_site_settings_updated', load);
      window.removeEventListener('bexo_delivery_settings_updated', load);
    };
  }, []);

  useEffect(() => {
    const oauthError = extractOAuthErrorFromUrl();
    const isPopup =
      new URLSearchParams(window.location.search).get('popup') === '1' ||
      window.name === 'supabase_oauth' ||
      localStorage.getItem('bexo_oauth_popup_active') === '1';

    if (oauthError) {
      navigate(`/complete-profile${window.location.search}${window.location.hash}`, { replace: true });
      return;
    }

    if (!loading && user) {
      if (isPopup) {
        navigate('/complete-profile?popup=1', { replace: true });
        return;
      }
      if (profile && checkIsAdmin(user, profile)) {
        navigate('/admin', { replace: true });
        return;
      }
      if (profile && checkIsSubAdmin(user, profile)) {
        navigate('/sub-admin', { replace: true });
        return;
      }

      const hasBasicInfo = Boolean(
        (profile?.personal_name && (profile?.mobile_number || profile?.phone)) ||
        (user?.user_metadata?.personal_name && (user?.user_metadata?.mobile_number || user?.user_metadata?.phone)) ||
        (user?.user_metadata?.full_name && (user?.user_metadata?.phone || user?.phone))
      );

      // Only redirect to /complete-profile if profile is proven to be incomplete from DB and not a network glitch
      if (
        profile &&
        profile.profile_completed === false &&
        !profile.profile_fetch_error &&
        !hasBasicInfo
      ) {
        navigate('/complete-profile', { replace: true });
        return;
      }
      // Allow explicit inspection of public homepage via /?public=1
      const allowPublicHome = new URLSearchParams(window.location.search).get('public') === '1';
      if (allowPublicHome) return;

      // If user is logged in, their homepage is the dashboard
      navigate('/dashboard', { replace: true });
    }
  }, [user, profile, loading, navigate]);

  const ContentTag = inPublicLayout ? 'div' : 'main';
  const faqPreviewItems = buildDynamicFaqData(siteSettings).slice(0, 4);

  return (
    <div className="min-h-screen flex flex-col font-sans w-full max-w-full bg-[#fafaf9] dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 overflow-x-hidden">
      <SEO
        title={homeMeta.title}
        description={homeMeta.description}
        path={homeMeta.path}
        lang={homeMeta.lang}
        schema={buildHomeSchemas({
          phone: siteSettings.call_center_phone.trim(),
          email: siteSettings.call_center_email.trim(),
          sameAs: [
            sanitizeExternalUrl(siteSettings.facebook_url, ''),
            sanitizeExternalUrl(siteSettings.youtube_url, ''),
            sanitizeExternalUrl(siteSettings.telegram_group_url, ''),
          ].filter(Boolean),
        })}
      />

      {!inPublicLayout && <Navbar />}

      <ContentTag className={`flex-grow w-full ${inPublicLayout ? '' : 'pb-16 lg:pb-0'}`}>
        <Hero />
        <HowItWorks />
        <Products />
        <PostsSection
          id="home-posts"
          initialLimit={6}
          showLoadMore={false}
          viewAllHref="/products#posts-feed"
          viewAllLabel="সকল পোস্ট দেখুন"
        />
        <About />
        <Services />
        <Features />
        <Experience />
        <Reviews />

        {/* FAQ Preview Section */}
        <section className="py-14 sm:py-16 bg-white dark:bg-[#09090b] border-b border-zinc-200 dark:border-zinc-800">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
              <div>
                <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#c2410c] dark:text-orange-400 mb-1.5">
                  <HelpCircle className="w-4 h-4 stroke-[1.5]" />
                  <span>সচরাচর জিজ্ঞাসা</span>
                </div>
                <h2 className="text-2xl sm:text-3xl font-bold text-zinc-900 dark:text-white tracking-tight">
                  ডেলিভারি, রিটার্ন ও পেআউট সম্পর্কিত প্রশ্নোত্তর
                </h2>
              </div>
              <Link
                to="/faq"
                className="min-h-[44px] inline-flex items-center gap-1.5 text-sm font-semibold text-[#c2410c] dark:text-orange-400 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c] rounded px-1 shrink-0"
              >
                <span>সকল প্রশ্ন দেখুন</span>
                <ArrowRight className="w-4 h-4 stroke-[1.5]" />
              </Link>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {faqPreviewItems.map((item, idx) => (
                <Link
                  key={idx}
                  to="/faq"
                  className="block bg-[#fafaf9] dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 hover:border-[#c2410c]/50 rounded-xl p-5 space-y-2 transition-colors group"
                >
                  <h3 className="text-sm sm:text-base font-semibold text-zinc-900 dark:text-white group-hover:text-[#c2410c] dark:group-hover:text-orange-400 transition-colors">
                    {item.q}
                  </h3>
                  <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed">
                    {item.a}
                  </p>
                </Link>
              ))}
            </div>
          </div>
        </section>

        {/* Final Registration Conversion CTA */}
        <section className="py-12 sm:py-14 bg-zinc-900 dark:bg-zinc-900 text-white border-b border-zinc-800">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col md:flex-row items-center justify-between gap-6 text-center md:text-left">
            <div className="space-y-2 max-w-xl">
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                নিজস্ব ব্র্যান্ডে ড্রপশিপিং শুরু করতে প্রস্তুত?
              </h2>
              <p className="text-sm sm:text-base text-zinc-300 leading-relaxed">
                বিনা পুঁজিতে রিসেলার অ্যাকাউন্ট তৈরি করে আজই ক্যাটালগ থেকে পণ্য নিয়ে অনলাইনে বিক্রি শুরু করুন। বিস্তারিত নিয়ম{' '}
                <Link to="/terms" className="underline font-semibold text-white hover:text-orange-300">
                  ব্যবহারের শর্তাবলী
                </Link>{' '}
                পেজে দেওয়া আছে।
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 shrink-0">
              <Link
                to="/register"
                className="min-h-[46px] px-6 py-2.5 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold text-sm sm:text-base transition-colors inline-flex items-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <span>রেজিস্ট্রেশন করুন</span>
                <ArrowRight className="w-4 h-4 stroke-[1.5]" />
              </Link>
              <Link
                to="/products"
                className="min-h-[46px] px-5 py-2.5 rounded-[10px] bg-white text-zinc-900 hover:bg-zinc-100 font-semibold text-sm sm:text-base transition-colors inline-flex items-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                পণ্যসমূহ দেখুন
              </Link>
            </div>
          </div>
        </section>

        <Contact />
      </ContentTag>

      {!inPublicLayout && <Footer />}
    </div>
  );
}
