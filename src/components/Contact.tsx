import { useState, useEffect, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { MapPin, Phone, Mail, CheckCircle2, ArrowRight, MessageSquare, Play, SendHorizontal } from 'lucide-react';
import Icon from './ui/Icon';
import { supabase } from '../lib/supabase';
import { createSupportTicket } from '../lib/supportTicketService';
import {
  getCachedSiteSocialSettings,
  getSiteSocialSettings,
  SiteSocialSettings,
  getFormattedOfficeAddress,
  getSupportHours,
} from '../lib/siteSettingsService';
import { sanitizeExternalUrl } from '../lib/urlSafety';
import { useAuth } from '../contexts/AuthContext';
import TurnstileWidget, { isTurnstileConfigured } from './ui/TurnstileWidget';
import { GlassButton } from '@/components/liquid-glass';

export default function Contact({ headingLevel = 'h2' }: { headingLevel?: 'h1' | 'h2' }) {
  const HeadingTag = headingLevel;
  const SubHeadingTag = headingLevel === 'h1' ? 'h2' : 'h3';
  const InnerHeadingTag = headingLevel === 'h1' ? 'h3' : 'h4';
  const [siteSettings, setSiteSettings] = useState<SiteSocialSettings>(() => getCachedSiteSocialSettings());
  const [formData, setFormData] = useState({
    name: '',
    phone: '',
    email: '',
    message: '',
  });
  const { session } = useAuth();
  const isGuest = !session?.user;
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const [serverTurnstileRequired, setServerTurnstileRequired] = useState<boolean | null>(null);

  const requiresTurnstile = isGuest && isTurnstileConfigured() && serverTurnstileRequired !== false;

  const resetTurnstile = () => {
    setTurnstileToken('');
    setTurnstileResetKey((k) => k + 1);
  };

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
    if (isGuest) {
      fetch('/api/auth/registration-status')
        .then((r) => r.json())
        .then((data) => {
          if (active && typeof data?.turnstileRequired === 'boolean') {
            setServerTurnstileRequired(data.turnstileRequired);
          }
        })
        .catch(() => {});
    }
    return () => {
      active = false;
      window.removeEventListener('bexo_site_settings_updated', load);
    };
  }, [isGuest]);

  const phone = siteSettings.call_center_phone.trim();
  const email = siteSettings.call_center_email.trim();
  const officeAddress = getFormattedOfficeAddress(siteSettings);
  const supportHours = getSupportHours(siteSettings);
  const mapUrl = sanitizeExternalUrl(siteSettings.office_map_url || '', '');
  const facebookUrl = sanitizeExternalUrl(siteSettings.facebook_url, '');
  const youtubeUrl = sanitizeExternalUrl(siteSettings.youtube_url, '');
  const telegramUrl = sanitizeExternalUrl(siteSettings.telegram_group_url, '');
  const hasSocialLinks = Boolean(facebookUrl || youtubeUrl || telegramUrl);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (!formData.name.trim()) {
      setErrorMsg('অনুগ্রহ করে আপনার নাম লিখুন।');
      return;
    }
    if (!formData.phone.trim() || formData.phone.trim().length < 11) {
      setErrorMsg('অনুগ্রহ করে একটি সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।');
      return;
    }
    if (!formData.message.trim()) {
      setErrorMsg('অনুগ্রহ করে আপনার মেসেজ বা জিজ্ঞাসা লিখুন।');
      return;
    }

    setIsSubmitting(true);

    const payload = {
      name: formData.name.trim(),
      phone: formData.phone.trim(),
      email: formData.email.trim(),
      message: formData.message.trim(),
    };

    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const authUser = sessionData?.session?.user;

      if (authUser) {
        // Logged-in user: create a real Support Ticket (which also notifies Admin in real-time)
        await createSupportTicket({
          userId: authUser.id,
          subject: `যোগাযোগ ফর্ম: ${payload.name} (${payload.phone})`,
          category: 'অন্যান্য সহায়তা',
          priority: 'medium',
          message: `নাম: ${payload.name}\nফোন: ${payload.phone}${payload.email ? `\nইমেইল: ${payload.email}` : ''}\n\nবার্তা:\n${payload.message}`,
        });
      } else {
        if (requiresTurnstile && !turnstileToken) {
          setErrorMsg('অনুগ্রহ করে নিরাপত্তা যাচাই সম্পন্ন করুন।');
          setIsSubmitting(false);
          return;
        }
        // Public visitor: send to server endpoint with Turnstile token to record in admin_notifications
        const res = await fetch('/api/contact', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...payload, turnstileToken }),
        });
        resetTurnstile();
        if (!res.ok) {
          const errJson = await res.json().catch(() => ({}));
          throw new Error(errJson.error || 'সার্ভারে মেসেজ পাঠাতে সমস্যা হয়েছে।');
        }
      }

      setIsSubmitted(true);
      setFormData({ name: '', phone: '', email: '', message: '' });
    } catch (err: any) {
      if (isGuest) resetTurnstile();
      setErrorMsg(err?.message || 'মেসেজ পাঠাতে সমস্যা হয়েছে। অনুগ্রহ করে হেল্পলাইনে যোগাযোগ করুন।');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <section id="contact" className="py-14 sm:py-20 bg-[#fafaf9] dark:bg-[#09090b] border-b border-zinc-200 dark:border-zinc-800 relative scroll-mt-20">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
          
          {/* Left Column: Contact Details & Social Links */}
          <div className="lg:col-span-6 space-y-6">
            <div>
              <HeadingTag className="text-2xl sm:text-3xl font-bold text-zinc-900 dark:text-white tracking-tight mb-2.5">
                যোগাযোগের ঠিকানা
              </HeadingTag>
              <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-300 leading-relaxed max-w-lg">
                যেকোনো বিষয়ে সাপোর্টের জন্য ডান পাশের ফর্মের মাধ্যমে মেসেজ পাঠান অথবা আমাদের অফিসিয়াল সাপোর্ট চ্যানেলে যোগাযোগ করুন।
              </p>
            </div>

            {/* Contact Details List */}
            <div className="space-y-3.5 pt-1">
              {/* Live AI Assistant Chatbot */}
              <Link
                to="/ai-assistant"
                className="flex items-center justify-between gap-4 p-4 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 hover:border-[#c2410c]/40 transition-colors group"
              >
                <div className="flex items-center gap-4 min-w-0">
                  <div className="w-11 h-11 rounded-[10px] bg-orange-50 dark:bg-orange-500/10 border border-orange-200 dark:border-orange-500/20 flex items-center justify-center text-[#c2410c] dark:text-orange-400 shrink-0 group-hover:bg-[#c2410c] group-hover:text-white group-hover:border-[#c2410c] transition-colors">
                    <MessageSquare className="w-5 h-5" strokeWidth={1.5} />
                  </div>
                  <div className="min-w-0">
                    <SubHeadingTag className="text-sm sm:text-base font-semibold text-zinc-900 dark:text-white leading-tight group-hover:text-[#c2410c] dark:group-hover:text-orange-400 transition-colors">
                      AI সাপোর্ট চ্যাট
                    </SubHeadingTag>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 leading-snug">
                      যেকোনো প্রশ্ন করুন এবং সরাসরি উত্তর নিন
                    </p>
                  </div>
                </div>
                <span className="w-8 h-8 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 group-hover:bg-[#c2410c] group-hover:text-white flex items-center justify-center shrink-0 transition-colors">
                  <ArrowRight className="w-4 h-4" strokeWidth={1.5} />
                </span>
              </Link>

              {/* Address */}
              <div className="flex items-start gap-4 p-4 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 hover:border-[#c2410c]/40 transition-colors">
                <div className="w-11 h-11 rounded-[10px] bg-orange-50 dark:bg-orange-500/10 border border-orange-200 dark:border-orange-500/20 flex items-center justify-center text-[#c2410c] dark:text-orange-400 shrink-0">
                  <MapPin className="w-5 h-5 stroke-[1.5]" />
                </div>
                <div className="pt-0.5 space-y-1">
                  <SubHeadingTag className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">
                    অফিসের ঠিকানা ও সময়সূচি
                  </SubHeadingTag>
                  <p className="text-sm sm:text-base font-medium text-zinc-800 dark:text-zinc-200 leading-relaxed">
                    {officeAddress} (সাপোর্ট: {supportHours})
                  </p>
                  {mapUrl && (
                    <a
                      href={mapUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#c2410c] dark:text-orange-400 hover:underline pt-0.5"
                    >
                      <span>Google Maps লোকেশন দেখুন</span>
                      <ArrowRight className="w-3.5 h-3.5 stroke-[1.5]" />
                    </a>
                  )}
                </div>
              </div>

              {/* Phone */}
              {phone && (
                <a
                  href={`tel:${phone.replace(/[^\d+]/g, '')}`}
                  className="flex items-start gap-4 p-4 min-h-[60px] rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 hover:border-[#c2410c]/40 transition-colors group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c]"
                >
                  <div className="w-11 h-11 rounded-[10px] bg-orange-50 dark:bg-orange-500/10 border border-orange-200 dark:border-orange-500/20 flex items-center justify-center text-[#c2410c] dark:text-orange-400 shrink-0 group-hover:bg-[#c2410c] group-hover:text-white transition-colors">
                    <Phone className="w-5 h-5 stroke-[1.5]" />
                  </div>
                  <div className="pt-0.5">
                    <SubHeadingTag className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 mb-0.5">
                      হেল্পলাইন নম্বর ({supportHours})
                    </SubHeadingTag>
                    <p className="text-base sm:text-lg font-semibold text-zinc-900 dark:text-white tabular-nums group-hover:text-[#c2410c] dark:group-hover:text-orange-400 transition-colors">
                      {phone}
                    </p>
                  </div>
                </a>
              )}

              {/* Email */}
              {email && (
                <a
                  href={`mailto:${email}`}
                  className="flex items-start gap-4 p-4 min-h-[60px] rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 hover:border-[#c2410c]/40 transition-colors group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c]"
                >
                  <div className="w-11 h-11 rounded-[10px] bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 flex items-center justify-center text-zinc-700 dark:text-zinc-300 shrink-0 group-hover:bg-[#c2410c] group-hover:text-white group-hover:border-[#c2410c] transition-colors">
                    <Mail className="w-5 h-5 stroke-[1.5]" />
                  </div>
                  <div className="pt-0.5">
                    <SubHeadingTag className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 mb-0.5">
                      অফিসিয়াল ইমেইল
                    </SubHeadingTag>
                    <p className="text-sm sm:text-base font-semibold text-zinc-800 dark:text-zinc-200 group-hover:text-[#c2410c] dark:group-hover:text-orange-400 transition-colors">
                      {email}
                    </p>
                  </div>
                </a>
              )}
            </div>

            {/* Social Media Buttons (Facebook, Youtube, Telegram) */}
            {hasSocialLinks && (
              <div className="pt-1">
                <SubHeadingTag className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 mb-3">
                  আমাদের সাথে যুক্ত থাকুন
                </SubHeadingTag>
                <div className="flex flex-wrap gap-2.5">
                  {facebookUrl && (
                    <a
                      href={facebookUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 rounded-[10px] bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 hover:border-[#1877F2] text-zinc-800 dark:text-zinc-200 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#104b98]"
                    >
                      <MessageSquare className="w-4 h-4 text-[#1877F2] stroke-[1.5]" />
                      <span>Facebook</span>
                      <ArrowRight className="w-3.5 h-3.5 text-zinc-400 stroke-[1.5]" />
                    </a>
                  )}

                  {youtubeUrl && (
                    <a
                      href={youtubeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 rounded-[10px] bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 hover:border-[#c2410c] text-zinc-800 dark:text-zinc-200 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c]"
                    >
                      <Play className="w-4 h-4 text-[#c2410c] stroke-[1.5]" />
                      <span>YouTube</span>
                      <ArrowRight className="w-3.5 h-3.5 text-zinc-400 stroke-[1.5]" />
                    </a>
                  )}

                  {telegramUrl && (
                    <a
                      href={telegramUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 rounded-[10px] bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 hover:border-[#0284c7] text-zinc-800 dark:text-zinc-200 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0284c7]"
                    >
                      <SendHorizontal className="w-4 h-4 text-[#0284c7] stroke-[1.5]" />
                      <span>Telegram</span>
                      <ArrowRight className="w-3.5 h-3.5 text-zinc-400 stroke-[1.5]" />
                    </a>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Right Column: Message Form */}
          <div className="lg:col-span-6">
            <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6 sm:p-8 shadow-sm relative">
              <div className="mb-6">
                <SubHeadingTag className="text-xl font-bold text-zinc-900 dark:text-white mb-1 flex items-center gap-2">
                  <Icon name="message" size={20} />
                  <span>মেসেজ পাঠান</span>
                </SubHeadingTag>
                <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400">
                  নিচের ফর্মটি পূরণ করে আপনার যেকোনো প্রশ্ন বা মতামত আমাদের জানান।
                </p>
              </div>

              {isSubmitted ? (
                <div className="p-6 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/50 text-center space-y-4 animate-fadeIn">
                  <div className="w-12 h-12 bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-400 rounded-xl flex items-center justify-center mx-auto">
                    <CheckCircle2 className="w-6 h-6 stroke-[1.5]" />
                  </div>
                  <InnerHeadingTag className="text-lg font-semibold text-zinc-900 dark:text-white">মেসেজ পাঠানো সফল হয়েছে</InnerHeadingTag>
                  <p className="text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed max-w-sm mx-auto">
                    ধন্যবাদ। আপনার বার্তাটি আমাদের সিস্টেমে সংরক্ষিত হয়েছে। আমাদের কাস্টমার সাপোর্ট টিম দ্রুত আপনার সাথে যোগাযোগ করবে।
                  </p>
                  <GlassButton
                    type="button"
                    onClick={() => setIsSubmitted(false)}
                    className="inline-flex items-center justify-center px-5 py-2.5 min-h-[44px] rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c] cursor-pointer"
                   size="lg" material="tinted" tint={0.5}>
                    আরেকটি মেসেজ পাঠান
                  </GlassButton>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-4">
                  {errorMsg && (
                    <div className="p-3 rounded-[10px] bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-500/50 text-red-700 dark:text-red-300 text-xs font-medium">
                      {errorMsg}
                    </div>
                  )}

                  {/* Name input */}
                  <div>
                    <label htmlFor="contact-name" className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                      আপনার নাম <span className="text-[#c2410c]">*</span>
                    </label>
                    <div className="relative flex items-center">
                      <div className="absolute left-3.5 pointer-events-none text-zinc-400">
                        <Icon name="user" size={16} />
                      </div>
                      <input
                        id="contact-name"
                        type="text"
                        placeholder="আপনার নাম লিখুন"
                        value={formData.name}
                        onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                        className="w-full min-h-[44px] bg-[#fafaf9] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 rounded-[10px] pl-10 pr-4 py-2.5 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-500 dark:placeholder:text-zinc-400 focus:outline-none focus:border-[#c2410c] focus:ring-2 focus:ring-[#c2410c]/20 transition-colors"
                        required
                      />
                    </div>
                  </div>

                  {/* Two fields row: Phone & Email */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="contact-phone" className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                        মোবাইল নম্বর <span className="text-[#c2410c]">*</span>
                      </label>
                      <div className="relative flex items-center">
                        <div className="absolute left-3.5 pointer-events-none text-zinc-400">
                          <Icon name="phone" size={16} />
                        </div>
                        <input
                          id="contact-phone"
                          type="tel"
                          placeholder="017XXXXXXXX"
                          value={formData.phone}
                          onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                          className="w-full min-h-[44px] bg-[#fafaf9] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 rounded-[10px] pl-10 pr-4 py-2.5 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-500 dark:placeholder:text-zinc-400 focus:outline-none focus:border-[#c2410c] focus:ring-2 focus:ring-[#c2410c]/20 transition-colors tabular-nums"
                          required
                        />
                      </div>
                    </div>

                    <div>
                      <label htmlFor="contact-email" className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                        ইমেইল (ঐচ্ছিক)
                      </label>
                      <div className="relative flex items-center">
                        <div className="absolute left-3.5 pointer-events-none text-zinc-400">
                          <Icon name="mail" size={16} />
                        </div>
                        <input
                          id="contact-email"
                          type="email"
                          placeholder="example@mail.com"
                          value={formData.email}
                          onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                          className="w-full min-h-[44px] bg-[#fafaf9] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 rounded-[10px] pl-10 pr-4 py-2.5 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-500 dark:placeholder:text-zinc-400 focus:outline-none focus:border-[#c2410c] focus:ring-2 focus:ring-[#c2410c]/20 transition-colors"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Message Textarea */}
                  <div>
                    <label htmlFor="contact-message" className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                      মেসেজ লিখুন <span className="text-[#c2410c]">*</span>
                    </label>
                    <textarea
                      id="contact-message"
                      rows={4}
                      placeholder="আপনার প্রশ্ন বা মতামত বিস্তারিত লিখুন..."
                      value={formData.message}
                      onChange={(e) => setFormData({ ...formData, message: e.target.value })}
                      className="w-full bg-[#fafaf9] dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 rounded-[10px] px-4 py-3 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-500 dark:placeholder:text-zinc-400 focus:outline-none focus:border-[#c2410c] focus:ring-2 focus:ring-[#c2410c]/20 transition-colors resize-none"
                      required
                    />
                  </div>

                  {requiresTurnstile && (
                    <TurnstileWidget
                      onTokenChange={setTurnstileToken}
                      resetKey={turnstileResetKey}
                      enabled={requiresTurnstile}
                    />
                  )}

                  {/* Submit Button */}
                  <GlassButton
                    id="btn-submit-contact-message"
                    type="submit"
                    disabled={isSubmitting || (requiresTurnstile && !turnstileToken)}
                    className="w-full sm:w-auto px-7 py-2.5 min-h-[46px] rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c] focus-visible:ring-offset-2"
                   size="lg" material="tinted" tint={0.5}>
                    <span>{isSubmitting ? 'পাঠানো হচ্ছে...' : 'মেসেজ পাঠান'}</span>
                    <ArrowRight className="w-4 h-4 stroke-[1.5]" />
                  </GlassButton>
                </form>
              )}
            </div>
          </div>

        </div>
      </div>
    </section>
  );
}
