import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { MapPin, Users, Headphones, ShieldCheck, ExternalLink } from 'lucide-react';
import {
  getCachedSiteSocialSettings,
  getSiteSocialSettings,
  SiteSocialSettings,
  getFormattedOfficeAddress,
  getSupportHours,
} from '../lib/siteSettingsService';
import { sanitizeExternalUrl } from '../lib/urlSafety';
import { getCategoryMediaUrl } from '../lib/imageOptimizer';

export default function Experience() {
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

  const phone = siteSettings.call_center_phone.trim();
  const whatsapp = siteSettings.call_center_whatsapp.trim();
  const email = siteSettings.call_center_email.trim();
  const hours = getSupportHours(siteSettings);
  const address = getFormattedOfficeAddress(siteSettings);
  const mapUrl = sanitizeExternalUrl(siteSettings.office_map_url || '', '');
  const founderName = (siteSettings.founder_name || '').trim();
  const founderRole = (siteSettings.founder_role || '').trim();
  const rawFounderPhoto = sanitizeExternalUrl(siteSettings.founder_photo_url || '', '');
  const founderPhoto = rawFounderPhoto ? getCategoryMediaUrl(rawFounderPhoto) : '';
  const founderBio = (siteSettings.founder_bio || '').trim();
  const tradeLicence = (siteSettings.trade_licence_number || '').trim();
  const dbidNumber = (siteSettings.dbid_number || '').trim();
  const legalLines = [
    tradeLicence ? `ট্রেড লাইসেন্স নম্বর: ${tradeLicence}` : '',
    dbidNumber ? `DBID নম্বর: ${dbidNumber}` : '',
  ].filter(Boolean);

  const trustBlocks: Array<{
    icon: any;
    title: string;
    body: string;
    meta: string;
    mapHref?: string;
    photoUrl?: string;
  }> = [
    {
      icon: MapPin,
      title: 'অফিস ও ওয়্যারহাউস ঠিকানা',
      body: address,
      meta: 'কেন্দ্রীয় ওয়্যারহাউস ও ডিসপ্যাচ',
      mapHref: mapUrl || undefined,
    },
    ...(founderName
      ? [
          {
            icon: Users,
            title: founderName,
            body: `${founderRole ? `${founderRole} — ` : ''}${founderBio || 'অর্ডার ভেরিফিকেশন ও সরাসরি কুরিয়ার অপারেশন তত্ত্বাবধান।'}`,
            meta: 'প্রতিষ্ঠাতা ও অপারেশন টিম',
            photoUrl: founderPhoto || undefined,
          },
        ]
      : []),
    {
      icon: Headphones,
      title: 'সরাসরি হেল্পলাইন ও সাপোর্ট সময়',
      body: `${hours}${phone ? ` · হেল্পলাইন: ${phone}` : ''}${whatsapp ? ` · WhatsApp: ${whatsapp}` : ''}${email ? ` · ${email}` : ''}`,
      meta: 'সাপোর্ট ও নীতিমালা সহায়তা',
    },
    {
      icon: ShieldCheck,
      title: 'স্বচ্ছ ক্যাশ অন ডেলিভারি ও চেকিং',
      body: 'কাস্টমার কুরিয়ারের সামনে পণ্য যাচাই করে নিতে পারবেন। পণ্য ত্রুটিপূর্ণ হলে সম্পূর্ণ অগ্রিম ডেলিভারি চার্জ ওয়ালেটে রিফান্ড করা হয়।',
      meta: 'রিসেলার সুরক্ষা ও পরিষ্কার নীতিমালা',
    },
    ...(legalLines.length > 0
      ? [
          {
            icon: ShieldCheck,
            title: 'নিবন্ধন ও ভেরিফিকেশন তথ্য',
            body: legalLines.join(' · '),
            meta: 'ব্যবসায়িক অনুমোদন তথ্য',
          },
        ]
      : []),
  ];

  return (
    <section className="py-14 sm:py-18 bg-[#fafaf9] dark:bg-[#09090b] border-b border-zinc-200 dark:border-zinc-800">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Header */}
        <div className="text-center max-w-2xl mx-auto mb-10">
          <h2 className="text-2xl sm:text-3xl font-bold text-zinc-900 dark:text-white tracking-tight mb-2.5">
            ব্যবসায়িক স্বচ্ছতা ও আস্থার তথ্য
          </h2>
          <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-300 leading-relaxed">
            আমাদের অফিস লোকেশন, সরাসরি হেল্পলাইন, সাপোর্ট সময়সূচি এবং অর্ডার ও রিটার্ন নীতিমালার স্পষ্ট বিবরণ।
          </p>
        </div>

        {/* Trust Blocks Grid */}
        <div className={`grid grid-cols-1 sm:grid-cols-2 ${trustBlocks.length >= 4 ? 'lg:grid-cols-4' : 'lg:grid-cols-3'} gap-5`}>
          {trustBlocks.map((item, idx) => {
            const BlockIcon = item.icon;
            return (
              <div
                key={idx}
                className="bg-white dark:bg-zinc-900 rounded-2xl p-6 border border-zinc-200 dark:border-zinc-800 hover:border-[#c2410c]/50 flex flex-col justify-between gap-4 transition-colors"
              >
                <div className="space-y-3">
                  {item.photoUrl ? (
                    <img
                      src={item.photoUrl}
                      alt={item.title}
                      width={56}
                      height={56}
                      loading="lazy"
                      className="w-12 h-12 rounded-[10px] object-cover border border-zinc-200 dark:border-zinc-700"
                    />
                  ) : (
                    <div className="w-11 h-11 rounded-[10px] bg-orange-50 dark:bg-orange-500/10 border border-orange-200 dark:border-orange-500/20 flex items-center justify-center text-[#c2410c] dark:text-orange-400">
                      <BlockIcon className="w-5 h-5 stroke-[1.5]" />
                    </div>
                  )}
                  <h3 className="text-base sm:text-lg font-semibold text-zinc-900 dark:text-white">
                    {item.title}
                  </h3>
                  <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed">
                    {item.body}
                  </p>
                  {item.mapHref && (
                    <a
                      href={item.mapHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#c2410c] dark:text-orange-400 hover:underline"
                    >
                      <span>Google Maps-এ দেখুন</span>
                      <ExternalLink className="w-3.5 h-3.5 stroke-[1.5]" />
                    </a>
                  )}
                </div>
                <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800 text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  {item.meta}
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-8 text-center">
          <Link
            to="/contact"
            className="min-h-[44px] inline-flex items-center justify-center px-5 py-2.5 rounded-[10px] border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm font-semibold text-zinc-800 dark:text-zinc-200 hover:border-[#c2410c] hover:text-[#c2410c] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c]"
          >
            যোগাযোগ ও অফিস লোকেশন বিস্তারিত দেখুন →
          </Link>
        </div>
      </div>
    </section>
  );
}
