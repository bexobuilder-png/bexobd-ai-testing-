import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Mail, MapPin, MessageCircle, MessageSquare, Phone } from 'lucide-react';
import Icon from './ui/Icon';
import {
  getCachedSiteSocialSettings,
  getSiteSocialSettings,
  SiteSocialSettings,
  getFormattedOfficeAddress,
  getSupportHours,
} from '../lib/siteSettingsService';
import { sanitizeExternalUrl } from '../lib/urlSafety';

function formatWhatsAppUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('http')) {
    return sanitizeExternalUrl(trimmed, '');
  }
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return '';
  const fullNumber = digits.startsWith('88') ? digits : digits.startsWith('0') ? `88${digits}` : `880${digits}`;
  return `https://wa.me/${fullNumber}`;
}

export default function Footer() {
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
  const telHref = phone ? `tel:${phone.replace(/[^\d+]/g, '')}` : '';
  const waUrl = formatWhatsAppUrl(siteSettings.call_center_whatsapp);
  const waDisplay = siteSettings.call_center_whatsapp.trim().startsWith('http')
    ? 'WhatsApp সাপোর্ট'
    : siteSettings.call_center_whatsapp.trim();
  const email = siteSettings.call_center_email.trim();
  const officeAddress = getFormattedOfficeAddress(siteSettings);
  const supportHours = getSupportHours(siteSettings);
  const hasAnyDirectContact = Boolean(phone || waUrl || email);

  return (
    <footer className="bg-zinc-900 dark:bg-[#09090b] border-t border-zinc-800 text-zinc-300 pt-16 pb-28 lg:pb-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-10 lg:gap-8 pb-12 border-b border-zinc-800">
          {/* Column 1: Brand & Description */}
          <div className="lg:col-span-4 space-y-4">
            <Link
              to="/"
              className="inline-flex items-center gap-2.5 group min-h-[44px] rounded-[10px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400"
            >
              <img
                src="/logo.png"
                width={40}
                height={40}
                loading="lazy"
                decoding="async"
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).src = '/assets/aistudio/bexo_logo_exact.png';
                }}
                alt="BexoBD Dropshipping Logo"
                className="w-10 h-10 rounded-[10px] object-contain bg-white p-1"
              />
              <div className="flex flex-col leading-tight">
                <span className="font-bold text-2xl tracking-tight text-white">
                  <span className="text-[#e51b23]">Bexo</span>
                  <span className="text-[#60a5fa]">BD</span>
                </span>
                <span className="text-[10.5px] text-zinc-400 font-medium tracking-normal">
                  Dropshipping
                </span>
              </div>
            </Link>

            <p className="text-sm text-zinc-400 max-w-sm leading-relaxed">
              বাংলাদেশের অন্যতম বিশ্বস্ত ড্রপশিপিং ও হোলসেল রিসেলিং প্ল্যাটফর্ম। বিনা পুঁজিতে আপনার অনলাইন ব্যবসা শুরু করুন সারা দেশে ক্যাশ অন ডেলিভারি সুবিধাসহ।
            </p>
          </div>

          {/* Column 2: Quick Links */}
          <div className="lg:col-span-3 space-y-2">
            <h2 className="font-semibold text-white text-sm mb-3 flex items-center gap-2">
              <Icon name="box" size={16} />
              <span>দ্রুত লিংক</span>
            </h2>
            <ul className="space-y-1 text-sm">
              <li>
                <Link
                  to="/"
                  className="inline-flex items-center gap-2 min-h-[44px] py-1 hover:text-orange-400 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 rounded"
                >
                  <Icon name="home" size={15} />
                  <span>হোম</span>
                </Link>
              </li>
              <li>
                <Link
                  to="/about"
                  className="inline-flex items-center gap-2 min-h-[44px] py-1 hover:text-orange-400 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 rounded"
                >
                  <Icon name="about" size={15} />
                  <span>আমাদের সম্পর্কে</span>
                </Link>
              </li>
              <li>
                <Link
                  to="/products"
                  className="inline-flex items-center gap-2 min-h-[44px] py-1 hover:text-orange-400 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 rounded"
                >
                  <Icon name="products" size={15} />
                  <span>পণ্যসমূহ</span>
                </Link>
              </li>
              <li>
                <Link
                  to="/services"
                  className="inline-flex items-center gap-2 min-h-[44px] py-1 hover:text-orange-400 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 rounded"
                >
                  <Icon name="services" size={15} />
                  <span>সার্ভিস</span>
                </Link>
              </li>
            </ul>
          </div>

          {/* Column 3: Resources & Legal */}
          <div className="lg:col-span-2 space-y-2">
            <h2 className="font-semibold text-white text-sm mb-3 flex items-center gap-2">
              <Icon name="about" size={16} />
              <span>সহায়তা ও নীতিমালা</span>
            </h2>
            <ul className="space-y-1 text-sm">
              <li>
                <Link
                  to="/faq"
                  className="inline-flex items-center gap-2 min-h-[44px] py-1 hover:text-orange-400 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 rounded"
                >
                  <span>সাধারণ জিজ্ঞাসা (FAQ)</span>
                </Link>
              </li>
              <li>
                <Link
                  to="/contact"
                  className="inline-flex items-center gap-2 min-h-[44px] py-1 hover:text-orange-400 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 rounded"
                >
                  <span>যোগাযোগ</span>
                </Link>
              </li>
              <li>
                <Link
                  to="/privacy-policy"
                  className="inline-flex items-center gap-2 min-h-[44px] py-1 hover:text-orange-400 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 rounded"
                >
                  <span>গোপনীয়তা নীতিমালা</span>
                </Link>
              </li>
              <li>
                <Link
                  to="/terms"
                  className="inline-flex items-center gap-2 min-h-[44px] py-1 hover:text-orange-400 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 rounded"
                >
                  <span>ব্যবহারের শর্তাবলী</span>
                </Link>
              </li>
              <li>
                <Link
                  to="/register"
                  className="inline-flex items-center gap-2 min-h-[44px] py-1 hover:text-orange-400 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 rounded font-medium text-orange-300"
                >
                  <span>রেজিস্ট্রেশন করুন</span>
                </Link>
              </li>
            </ul>
          </div>

          {/* Column 4: Direct Contact */}
          <div className="lg:col-span-3 space-y-2">
            <h2 className="font-semibold text-white text-sm mb-3 flex items-center gap-2">
              <Icon name="phone" size={16} />
              <span>যোগাযোগ ও সাপোর্ট</span>
            </h2>
            <ul className="space-y-2 text-sm text-zinc-300">
              {phone && (
                <li>
                  <a
                    href={telHref}
                    className="inline-flex items-center gap-2.5 min-h-[44px] hover:text-orange-400 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 rounded"
                  >
                    <Phone className="w-4 h-4 text-orange-400 shrink-0" strokeWidth={1.5} />
                    <span className="tabular-nums">হেল্পলাইন: {phone}</span>
                  </a>
                </li>
              )}
              {waUrl && (
                <li>
                  <a
                    href={waUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2.5 min-h-[44px] hover:text-orange-400 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 rounded"
                  >
                    <MessageCircle className="w-4 h-4 text-orange-400 shrink-0" strokeWidth={1.5} />
                    <span className="tabular-nums">WhatsApp: {waDisplay}</span>
                  </a>
                </li>
              )}
              {email && (
                <li>
                  <a
                    href={`mailto:${email}`}
                    className="inline-flex items-center gap-2.5 min-h-[44px] hover:text-orange-400 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 rounded"
                  >
                    <Mail className="w-4 h-4 text-sky-400 shrink-0" strokeWidth={1.5} />
                    <span>{email}</span>
                  </a>
                </li>
              )}
              {!hasAnyDirectContact && (
                <li>
                  <Link
                    to="/contact"
                    className="inline-flex items-center gap-2.5 min-h-[44px] hover:text-orange-400 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 rounded"
                  >
                    <MessageSquare className="w-4 h-4 text-orange-400 shrink-0" strokeWidth={1.5} />
                    <span>অনলাইন সাপোর্ট ও মেসেজ ফর্ম</span>
                  </Link>
                </li>
              )}
              <li className="inline-flex items-start gap-2.5 py-1 text-zinc-300">
                <MapPin className="w-4 h-4 text-orange-400 shrink-0 mt-0.5" strokeWidth={1.5} />
                <span>{officeAddress} · সাপোর্ট: {supportHours}</span>
              </li>
            </ul>
          </div>
        </div>

        {/* Bottom Copyright and Legal Bar */}
        <div className="pt-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs sm:text-sm text-zinc-300">
          <div>© ২০২৬ BexoBD Dropshipping। সর্বস্বত্ব সংরক্ষিত।</div>
          <div className="flex flex-wrap items-center gap-4">
            <Link to="/privacy-policy" className="min-h-[44px] inline-flex items-center hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 rounded px-1">
              গোপনীয়তা নীতিমালা
            </Link>
            <Link to="/terms" className="min-h-[44px] inline-flex items-center hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 rounded px-1">
              ব্যবহারের শর্তাবলী
            </Link>
            <span className="text-orange-400 font-semibold inline-flex items-center gap-1.5">
              BexoBD Dropshipping
            </span>
          </div>
        </div>
      </div>
    </footer>
  );
}
