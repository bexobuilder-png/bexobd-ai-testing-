import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { X, ArrowRight, Phone, Clock, MessageSquare, CheckCircle2, LifeBuoy } from 'lucide-react';
import { getSiteSocialSettings, SiteSocialSettings, DEFAULT_SITE_SETTINGS } from '../lib/siteSettingsService';
import { useAuth } from '../contexts/AuthContext';
import supportAgentImg from '../assets/images/support_agent_1793311773256.jpg';
import { safeOpenExternal, safeOpenTel } from '../lib/urlSafety';
import { GlassButton } from '@/components/liquid-glass';

interface ContactSupportModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function ContactSupportModal({ isOpen, onClose }: ContactSupportModalProps) {
  const navigate = useNavigate();
  const { session } = useAuth();
  const [settings, setSettings] = useState<SiteSocialSettings>(DEFAULT_SITE_SETTINGS);
  const [copiedPhone, setCopiedPhone] = useState(false);

  useEffect(() => {
    if (isOpen) {
      getSiteSocialSettings().then((data) => {
        if (data) setSettings(data);
      }).catch(console.error);
      setCopiedPhone(false);
    }
  }, [isOpen]);

  // Handle ESC key to close
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    if (isOpen) {
      window.addEventListener('keydown', handleKeyDown);
      document.body.style.overflow = 'hidden';
    }
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = 'unset';
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleHelpSupportClick = () => {
    onClose();
    if (session) {
      navigate('/dashboard/support/tickets');
    } else {
      navigate('/contact');
    }
  };

  const rawWhatsApp = settings.call_center_whatsapp.trim();
  const callPhone = settings.call_center_phone.trim();

  const handleWhatsAppClick = () => {
    if (!rawWhatsApp) return;
    if (rawWhatsApp.startsWith('http')) {
      safeOpenExternal(rawWhatsApp);
    } else {
      const cleanNumber = rawWhatsApp.replace(/\D/g, '');
      if (!cleanNumber) return;
      const fullNumber = cleanNumber.startsWith('88') ? cleanNumber : `88${cleanNumber}`;
      safeOpenExternal(`https://wa.me/${fullNumber}?text=${encodeURIComponent('Hello BexoBd Support, আমি একটি বিষয়ে জানতে চাই।')}`);
    }
  };

  const handleAiAssistantClick = () => {
    onClose();
    navigate('/ai-assistant');
  };

  const handleDirectCall = () => {
    if (!callPhone) return;
    safeOpenTel(callPhone);
  };

  const copyPhoneNumber = () => {
    if (!callPhone) return;
    navigator.clipboard.writeText(callPhone);
    setCopiedPhone(true);
    setTimeout(() => setCopiedPhone(false), 2500);
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div
        className="fixed inset-0 bg-zinc-950/60"
        onClick={onClose}
      />

      {/* Main Modal Card */}
      <div
        className="relative w-full max-w-[420px] bg-[#fdfbf7] dark:bg-[#161513] text-zinc-900 dark:text-zinc-100 rounded-xl shadow-xl border border-black/[0.08] dark:border-white/[0.08] overflow-hidden z-10 select-none my-auto max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Scrollable container for smaller screens */}
        <div className="overflow-y-auto flex-1 custom-scrollbar">

          {/* Top Header Bar */}
          <div className="flex items-center justify-between px-5 py-3 border-b border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#1c1a18]">
            <div className="flex items-center tracking-tight">
              <span className="text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
                Bexo<span className="text-[#c2410c]">Bd</span>
              </span>
            </div>

            <GlassButton
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-lg bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 flex items-center justify-center transition-colors cursor-pointer"
              aria-label="বন্ধ করুন"
             size="sm" material="tinted" tint={0.5}>
              <X className="w-4 h-4" strokeWidth={1.5} />
            </GlassButton>
          </div>

          {/* Modal Top Content: Title + Support Agent Photo */}
          <div className="px-5 pt-4 pb-3">
            <div className="grid grid-cols-12 items-center gap-3">
              {/* Left Content */}
              <div className="col-span-7 pr-1">
                <span className="inline-block text-[11px] font-medium text-[#c2410c] dark:text-orange-400 mb-1">
                  কাস্টমার সাপোর্ট
                </span>

                <h2 className="text-xl font-semibold text-zinc-900 dark:text-zinc-100 leading-tight mb-1.5 tracking-tight">
                  Help Support
                </h2>

                <p className="text-xs text-zinc-600 dark:text-zinc-400 font-normal leading-relaxed">
                  যেকোনো প্রশ্ন বা সহায়তার জন্য নিচের মাধ্যম বেছে নিন
                </p>
              </div>

              {/* Right Character: Support Agent with Headset */}
              <div className="col-span-5 flex justify-end">
                <div className="relative w-24 h-24 rounded-xl overflow-hidden border border-black/[0.08] dark:border-white/[0.08] bg-zinc-100 dark:bg-zinc-800">
                  <img
                    src={supportAgentImg}
                    alt="BexoBd Customer Support"
                    className="w-full h-full object-cover object-top"
                  />
                  <div className="absolute bottom-1.5 right-1.5 w-2.5 h-2.5 bg-[#059669] border-2 border-white dark:border-zinc-900 rounded-full" title="অনলাইন" />
                </div>
              </div>
            </div>
          </div>

          {/* Action Cards Container */}
          <div className="px-5 space-y-3 pb-4">
            {/* 1. AI Assistant Card */}
            <GlassButton
              type="button"
              onClick={handleAiAssistantClick}
              className="w-full bg-white dark:bg-[#1c1a18] hover:border-[#c2410c]/50 border border-black/[0.08] dark:border-white/[0.08] rounded-xl p-4 flex items-center justify-between text-left transition-colors cursor-pointer group"
             material="tinted" tint={0.5}>
              <div className="flex items-center gap-3 min-w-0 pr-2">
                <div className="w-10 h-10 rounded-lg bg-orange-50 dark:bg-orange-500/10 border border-orange-200/80 dark:border-orange-500/20 flex items-center justify-center text-[#c2410c] dark:text-orange-400 shrink-0 group-hover:bg-[#c2410c] group-hover:text-white group-hover:border-[#c2410c] transition-colors">
                  <MessageSquare className="w-4 h-4" strokeWidth={1.5} />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="font-semibold text-zinc-900 dark:text-zinc-100 text-sm leading-tight">
                      AI Assistant
                    </h3>
                    <span className="text-[11px] font-medium text-[#c2410c] dark:text-orange-400">
                      সরাসরি চ্যাট
                    </span>
                  </div>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 font-normal leading-snug">
                    সরাসরি চ্যাট করে তাৎক্ষণিক উত্তর নিন
                  </p>
                </div>
              </div>

              <div className="w-8 h-8 rounded-lg bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center text-zinc-600 dark:text-zinc-300 shrink-0 group-hover:bg-[#c2410c] group-hover:text-white transition-colors">
                <ArrowRight className="w-4 h-4" strokeWidth={1.5} />
              </div>
            </GlassButton>

            {/* 2. Help Support Card */}
            <GlassButton
              type="button"
              onClick={handleHelpSupportClick}
              className="w-full bg-white dark:bg-[#1c1a18] hover:border-zinc-400 dark:hover:border-zinc-600 border border-black/[0.08] dark:border-white/[0.08] rounded-xl p-4 flex items-center justify-between text-left transition-colors cursor-pointer group"
             material="tinted" tint={0.5}>
              <div className="flex items-center gap-3 min-w-0 pr-2">
                <div className="w-10 h-10 rounded-lg bg-zinc-100 dark:bg-zinc-800 border border-black/[0.06] dark:border-white/[0.06] flex items-center justify-center text-zinc-700 dark:text-zinc-300 shrink-0">
                  <LifeBuoy className="w-4 h-4" strokeWidth={1.5} />
                </div>
                <div className="min-w-0">
                  <h3 className="font-semibold text-zinc-900 dark:text-zinc-100 text-sm leading-tight">
                    Help Support
                  </h3>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 font-normal leading-snug line-clamp-2">
                    সাপোর্ট টিকেট বা সাধারণ জিজ্ঞাসা পাঠান
                  </p>
                </div>
              </div>

              <div className="w-8 h-8 rounded-lg bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center text-zinc-600 dark:text-zinc-300 shrink-0 group-hover:bg-zinc-900 group-hover:text-white dark:group-hover:bg-zinc-100 dark:group-hover:text-zinc-900 transition-colors">
                <ArrowRight className="w-4 h-4" strokeWidth={1.5} />
              </div>
            </GlassButton>

            {/* 3. WhatsApp Card */}
            {rawWhatsApp && (
              <GlassButton
                type="button"
                onClick={handleWhatsAppClick}
                className="w-full bg-white dark:bg-[#1c1a18] hover:border-[#059669]/50 border border-black/[0.08] dark:border-white/[0.08] rounded-xl p-4 flex items-center justify-between text-left transition-colors cursor-pointer group"
               material="tinted" tint={0.5}>
                <div className="flex items-center gap-3 min-w-0 pr-2">
                  <div className="w-10 h-10 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200/80 dark:border-emerald-900/60 flex items-center justify-center text-[#059669] dark:text-emerald-400 shrink-0 group-hover:bg-[#059669] group-hover:text-white group-hover:border-[#059669] transition-colors">
                    <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24">
                      <path d="M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.587-5.946.003-6.556 5.338-11.891 11.893-11.891 3.181.001 6.167 1.24 8.413 3.488 2.245 2.248 3.481 5.236 3.48 8.414-.003 6.557-5.338 11.892-11.893 11.892-1.99-.001-3.951-.5-5.688-1.448l-6.305 1.654zm6.597-3.807c1.676.995 3.276 1.591 5.392 1.592 5.448 0 9.886-4.434 9.889-9.885.002-5.462-4.415-9.89-9.881-9.892-5.452 0-9.887 4.434-9.889 9.884-.001 2.225.651 3.891 1.746 5.634l-.999 3.648 3.742-.981zm11.387-5.464c-.074-.124-.272-.198-.57-.347-.297-.149-1.758-.868-2.031-.967-.272-.099-.47-.149-.669.149-.198.297-.768.967-.941 1.165-.173.198-.347.223-.644.074-.297-.149-1.255-.462-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.297-.347.446-.521.151-.172.2-.296.3-.495.099-.198.05-.372-.025-.521-.075-.148-.669-1.611-.916-2.206-.242-.579-.487-.501-.669-.51l-.57-.01c-.198 0-.52.074-.792.372s-1.04 1.016-1.04 2.479 1.065 2.876 1.213 3.074c.149.198 2.095 3.2 5.076 4.487.709.306 1.263.489 1.694.626.712.226 1.36.194 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.695.248-1.29.173-1.414z"/>
                    </svg>
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-semibold text-zinc-900 dark:text-zinc-100 text-sm leading-tight">
                      WhatsApp
                    </h3>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 font-normal leading-snug">
                      সরাসরি হোয়াটসঅ্যাপে কথা বলুন
                    </p>
                  </div>
                </div>

                <div className="w-8 h-8 rounded-lg bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center text-zinc-600 dark:text-zinc-300 shrink-0 group-hover:bg-[#059669] group-hover:text-white transition-colors">
                  <ArrowRight className="w-4 h-4" strokeWidth={1.5} />
                </div>
              </GlassButton>
            )}

            {/* 4. Live Call Center Status & Direct Calling */}
            <div className="mt-2 pt-3 border-t border-black/[0.08] dark:border-white/[0.08] flex items-center justify-between px-1">
              <div className="flex items-center gap-2">
                <span className="inline-flex rounded-full h-2 w-2 bg-[#059669]" />
                <div className="flex flex-col">
                  <span className="text-xs font-medium text-zinc-800 dark:text-zinc-200 tabular-nums">
                    {callPhone ? `হেল্পলাইন (${callPhone})` : 'সাপোর্ট অনলাইন'}
                  </span>
                  <span className="text-[11px] text-zinc-500 dark:text-zinc-400 flex items-center gap-1 tabular-nums">
                    <Clock className="w-3 h-3 text-zinc-400" strokeWidth={1.5} />
                    <span>{settings.call_center_hours || 'সকাল ৯:০০ - রাত ১১:০০'}</span>
                  </span>
                </div>
              </div>

              {callPhone ? (
                <div className="flex items-center gap-2">
                  <GlassButton
                    type="button"
                    onClick={handleDirectCall}
                    title="সরাসরি কল করুন"
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-[#059669] dark:text-emerald-400 hover:bg-emerald-100 text-xs font-medium transition-colors cursor-pointer border border-emerald-200 dark:border-emerald-800"
                   material="tinted" tint={0.5}>
                    <Phone className="w-3.5 h-3.5" strokeWidth={1.5} />
                    <span>কল</span>
                  </GlassButton>

                  <GlassButton
                    type="button"
                    onClick={copyPhoneNumber}
                    title="নম্বর কপি করুন"
                    className="px-2 py-1.5 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-xs transition-colors cursor-pointer"
                   material="tinted" tint={0.5}>
                    {copiedPhone ? <CheckCircle2 className="w-3.5 h-3.5 text-[#059669]" strokeWidth={1.5} /> : <span className="text-[11px] font-medium">কপি</span>}
                  </GlassButton>
                </div>
              ) : (
                <GlassButton
                  type="button"
                  onClick={handleHelpSupportClick}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-xs font-medium transition-colors cursor-pointer"
                 material="tinted" tint={0.5}>
                  <span>টিকেট খুলুন</span>
                </GlassButton>
              )}
            </div>
          </div>
        </div>

        {/* Modal Bottom Footer Brand */}
        <div className="py-3 bg-white dark:bg-[#1c1a18] border-t border-black/[0.08] dark:border-white/[0.08] text-center relative z-10 flex items-center justify-center gap-2 shrink-0">
          <span className="text-xs font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
            Bexo<span className="text-[#c2410c]">Bd</span>
          </span>
          <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
            কাস্টমার কেয়ার
          </span>
        </div>
      </div>
    </div>
  );
}

