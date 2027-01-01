import React, { useState, useEffect } from 'react';
import {
  Search,
  ChevronDown,
  ChevronUp,
  HelpCircle,
  Plus,
  MessageSquare,
  PhoneCall,
  Clock,
} from 'lucide-react';
import {
  getSiteSocialSettings,
  DEFAULT_SITE_SETTINGS,
} from '../../lib/siteSettingsService';
import { GlassButton } from '@/components/liquid-glass';

interface FaqItem {
  id: string;
  category: string;
  question: string;
  answer: string;
}

const BASE_FAQ_DATA: FaqItem[] = [
  {
    id: 'faq-1',
    category: 'অর্ডার ও ডেলিভারি',
    question: 'অর্ডারের কুরিয়ার ট্র্যাকিং নম্বর কোথায় পাব?',
    answer:
      'আপনার অর্ডারটি কনফার্ম ও শিপড (Shipped) হওয়ার পর অর্ডার পেজে ট্র্যাকিং আইডি ও কুরিয়ার ট্র্যাকিং লিঙ্ক দৃশ্যমান হবে। এছাড়া কাস্টমারের কাছে স্বয়ংক্রিয়ভাবে ট্র্যাকিং এসএমএস চলে যাবে।',
  },
  {
    id: 'faq-2',
    category: 'অর্ডার ও ডেলিভারি',
    question: 'কাস্টমার পার্সেল রিসিভ করতে বিলম্ব করলে কী করতে হবে?',
    answer:
      'কুরিয়ার হাবে জরুরি রিকোয়েস্ট পাঠাতে সাপোর্ট টিকেটে Order & Delivery ক্যাটাগরি সিলেক্ট করে অর্ডার নম্বরসহ জানান। আমাদের টিম কুরিয়ার এজেন্টের সাথে যোগাযোগ করে দ্রুত রি-ডেলিভারির ব্যবস্থা করবে।',
  },
  {
    id: 'faq-3',
    category: 'পেমেন্ট ও উইথড্র',
    question: 'উইথড্রয়াল দেওয়ার পর টাকা আসতে কত সময় লাগে?',
    answer:
      'উইথড্র রিকোয়েস্ট দেওয়ার পর আমাদের অ্যাকাউন্টস টিম সর্বোচ্চ ২ থেকে ১২ ঘণ্টার মধ্যে বিকাশ, নগদ বা ব্যাংকের মাধ্যমে পেমেন্ট প্রসেস সম্পন্ন করে। যেকোনো বিলম্বে পেমেন্ট ক্যাটাগরিতে টিকেট সাবমিট করুন।',
  },
  {
    id: 'faq-4',
    category: 'পেমেন্ট ও উইথড্র',
    question: 'ক্যাশ অন ডেলিভারি (COD) এর টাকা কীভাবে ব্যালেন্সে যোগ হয়?',
    answer:
      'কুরিয়ার পার্সেল কাস্টমারকে সফলভাবে বুঝিয়ে দেওয়ার পর স্বয়ংক্রিয়ভাবে আপনার রিসেলার লাভের টাকা মেইন ওয়ালেট ব্যালেন্সে ক্রেডিট হয়ে যায়।',
  },
  {
    id: 'faq-5',
    category: 'প্রোডাক্ট সমস্যা',
    question: 'কাস্টমার যদি ভাঙা বা ভুল পণ্য পায় তবে করণীয় কী?',
    answer:
      'প্যাকেট খোলার আনবক্সিং ভিডিও বা ছবিসহ Product Issues ক্যাটাগরিতে টিকেট খুলুন। ৭২ ঘণ্টার মধ্যে বিনামূল্যে রিপ্লেসমেন্ট প্রদান করা হবে।',
  },
  {
    id: 'faq-6',
    category: 'রিসেলিং টিপস ও লাভ',
    question: 'প্রোডাক্টের দাম কি নিজের ইচ্ছামতো নির্ধারণ করতে পারি?',
    answer:
      'হ্যাঁ! বেক্সোবিডিতে রিসেলার প্রাইসের উপরে আপনি আপনার পছন্দমতো বিক্রয়মূল্য (Selling Price) নির্ধারণ করতে পারবেন। অতিরিক্ত অংশটুকু আপনার নিট মুনাফা (Profit) হিসেবে যুক্ত হবে।',
  },
  {
    id: 'faq-7',
    category: 'নিরাপত্তা ও একাউন্ট',
    question: 'মোবাইল নম্বর বা পাসওয়ার্ড কীভাবে পরিবর্তন করব?',
    answer:
      'ড্যাশবোর্ডের Settings > Security পেজ থেকে সহজেই পাসওয়ার্ড এবং Change Mobile অপশন থেকে ওটিপি ভেরিফিকেশনের মাধ্যমে মোবাইল নম্বর পরিবর্তন করা যায়।',
  },
];

interface SupportFaqSectionProps {
  onOpenCreateTicket: () => void;
  callCenterPhone?: string;
  callCenterPhoneSecondary?: string;
  callCenterHours?: string;
}

export default function SupportFaqSection({
  onOpenCreateTicket,
  callCenterPhone,
  callCenterPhoneSecondary,
  callCenterHours,
}: SupportFaqSectionProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<string>('all');
  const [openIds, setOpenIds] = useState<Set<string>>(new Set(['faq-1', 'faq-3', 'faq-8']));
  const [loadedSettings, setLoadedSettings] = useState({
    phone: callCenterPhone || DEFAULT_SITE_SETTINGS.call_center_phone,
    secondaryPhone: callCenterPhoneSecondary || DEFAULT_SITE_SETTINGS.call_center_phone_secondary,
    hours: callCenterHours || DEFAULT_SITE_SETTINGS.call_center_hours,
  });

  useEffect(() => {
    if (callCenterPhone || callCenterPhoneSecondary || callCenterHours) {
      setLoadedSettings((prev) => ({
        phone: callCenterPhone || prev.phone,
        secondaryPhone: callCenterPhoneSecondary || prev.secondaryPhone,
        hours: callCenterHours || prev.hours,
      }));
    }
  }, [callCenterPhone, callCenterPhoneSecondary, callCenterHours]);

  useEffect(() => {
    let active = true;
    getSiteSocialSettings()
      .then((data) => {
        if (!active || !data) return;
        setLoadedSettings({
          phone: callCenterPhone || data.call_center_phone || DEFAULT_SITE_SETTINGS.call_center_phone,
          secondaryPhone:
            callCenterPhoneSecondary ||
            data.call_center_phone_secondary ||
            DEFAULT_SITE_SETTINGS.call_center_phone_secondary,
          hours: callCenterHours || data.call_center_hours || DEFAULT_SITE_SETTINGS.call_center_hours,
        });
      })
      .catch(() => {});

    const handleSettingsUpdate = () => {
      getSiteSocialSettings()
        .then((data) => {
          if (!active || !data) return;
          setLoadedSettings({
            phone: data.call_center_phone || DEFAULT_SITE_SETTINGS.call_center_phone,
            secondaryPhone:
              data.call_center_phone_secondary || DEFAULT_SITE_SETTINGS.call_center_phone_secondary,
            hours: data.call_center_hours || DEFAULT_SITE_SETTINGS.call_center_hours,
          });
        })
        .catch(() => {});
    };

    window.addEventListener('bexo_site_settings_updated', handleSettingsUpdate);
    return () => {
      active = false;
      window.removeEventListener('bexo_site_settings_updated', handleSettingsUpdate);
    };
  }, [callCenterPhone, callCenterPhoneSecondary, callCenterHours]);

  const hotlineDisplay = (loadedSettings.phone || '').trim();
  const secondaryDisplay = (loadedSettings.secondaryPhone || '').trim();
  const supportHoursDisplay = loadedSettings.hours;

  const faqItems: FaqItem[] = [
    ...BASE_FAQ_DATA,
    {
      id: 'faq-8',
      category: 'সাধারণ জিজ্ঞাসা',
      question: 'কাস্টমার কেয়ার সাপোর্ট ও হটলাইন নম্বর কখন চালু থাকে?',
      answer: hotlineDisplay
        ? `বেক্সোবিডি লাইভ হেল্পডেস্ক টিম প্রতিদিন ${supportHoursDisplay} সক্রিয় থাকে। জরুরি প্রয়োজনে সরাসরি আমাদের হটলাইন নম্বরে কল করুন: ${hotlineDisplay}${
            secondaryDisplay && secondaryDisplay !== hotlineDisplay ? ` অথবা ${secondaryDisplay}` : ''
          }।`
        : `বেক্সোবিডি লাইভ হেল্পডেস্ক টিম প্রতিদিন ${supportHoursDisplay} সক্রিয় থাকে। যেকোনো জরুরি সহায়তার জন্য সরাসরি সাপোর্ট টিকেট খুলুন।`,
    },
  ];

  const categories = [
    'all',
    'অর্ডার ও ডেলিভারি',
    'পেমেন্ট ও উইথড্র',
    'প্রোডাক্ট সমস্যা',
    'নিরাপত্তা ও একাউন্ট',
  ];

  const toggleAccordion = (id: string) => {
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const filteredFaqs = faqItems.filter((item) => {
    const matchCategory = activeCategory === 'all' || item.category === activeCategory;
    const matchQuery =
      item.question.toLowerCase().includes(searchQuery.toLowerCase()) ||
      item.answer.toLowerCase().includes(searchQuery.toLowerCase());
    return matchCategory && matchQuery;
  });

  return (
    <div className="bg-white dark:bg-[#111113] rounded-2xl border border-zinc-200 dark:border-zinc-800 p-4 sm:p-6 space-y-4">
      {/* Title & Search */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h3 className="text-base sm:text-lg font-bold text-zinc-900 dark:text-white flex items-center gap-2">
            <HelpCircle className="w-5 h-5 text-[#c2410c]" strokeWidth={1.5} />
            <span>সচরাচর জিজ্ঞাসা ও সহায়তামূলক তথ্য (FAQ)</span>
          </h3>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
            সাধারণ প্রশ্ন, সমাধানের নির্দেশিকা ও হটলাইন সহায়তা
          </p>
        </div>

        {/* FAQ Search */}
        <div className="relative w-full md:w-72">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-2.5" strokeWidth={1.5} />
          <input
            type="text"
            placeholder="FAQ প্রশ্ন খুঁজুন..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3.5 py-2 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs text-zinc-900 dark:text-white placeholder:text-zinc-400 focus:outline-none focus:border-[#c2410c]"
          />
        </div>
      </div>

      {/* Hotline Number Card inside FAQ */}
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-[10px] bg-orange-50 dark:bg-orange-950/40 border border-orange-200/80 dark:border-orange-900/50 text-[#c2410c] flex items-center justify-center shrink-0">
            <PhoneCall className="w-5 h-5" strokeWidth={1.5} />
          </div>
          <div className="min-w-0">
            <div className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-white">
              সরাসরি হটলাইন সাপোর্ট
            </div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] sm:text-xs text-zinc-600 dark:text-zinc-400 mt-0.5">
              <span className="inline-flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-[#c2410c] shrink-0" strokeWidth={1.5} />
                <span>{supportHoursDisplay}</span>
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {hotlineDisplay ? (
            <a
              href={`tel:${hotlineDisplay.replace(/[^\d+]/g, '')}`}
              className="min-h-[40px] px-4 py-2 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold text-xs sm:text-sm inline-flex items-center gap-2 transition-colors tabular-nums"
            >
              <PhoneCall className="w-4 h-4 shrink-0" strokeWidth={1.5} />
              <span>হটলাইন: {hotlineDisplay}</span>
            </a>
          ) : null}

          {secondaryDisplay && secondaryDisplay !== hotlineDisplay && (
            <a
              href={`tel:${secondaryDisplay.replace(/[^\d+]/g, '')}`}
              className="min-h-[40px] px-3.5 py-2 rounded-[10px] bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-700 text-zinc-900 dark:text-zinc-200 hover:border-[#c2410c]/50 font-semibold text-xs sm:text-sm inline-flex items-center gap-1.5 transition-colors tabular-nums"
            >
              <PhoneCall className="w-3.5 h-3.5 text-[#c2410c] shrink-0" strokeWidth={1.5} />
              <span>{secondaryDisplay}</span>
            </a>
          )}

          {!hotlineDisplay && !secondaryDisplay && (
            <GlassButton
              type="button"
              onClick={onOpenCreateTicket}
              className="min-h-[40px] px-4 py-2 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold text-xs sm:text-sm inline-flex items-center gap-2 transition-colors cursor-pointer"
             material="tinted" tint={0.5}>
              <MessageSquare className="w-4 h-4 shrink-0" strokeWidth={1.5} />
              <span>টিকেট খুলুন</span>
            </GlassButton>
          )}
        </div>
      </div>

      {/* Category Filter Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto custom-scrollbar pb-1 text-xs">
        {categories.map((cat) => (
          <GlassButton
            key={cat}
            type="button"
            onClick={() => setActiveCategory(cat)}
            className={`px-3 py-1.5 rounded-[10px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              activeCategory === cat
                ? 'bg-[#c2410c] text-white'
                : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200 dark:hover:bg-zinc-700'
            }`}
           material="tinted" tint={0.5}>
            {cat === 'all' ? 'সব প্রশ্ন' : cat}
          </GlassButton>
        ))}
      </div>

      {/* FAQ Accordions */}
      <div className="space-y-2.5 pt-1">
        {filteredFaqs.length === 0 ? (
          <div className="py-8 text-center text-xs text-zinc-400">
            কোনো তথ্য পাওয়া যায়নি। সরাসরি টিকেট খুলে সাহায্য নিন।
          </div>
        ) : (
          filteredFaqs.map((item) => {
            const isOpen = openIds.has(item.id);
            return (
              <div
                key={item.id}
                className="rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden bg-zinc-50/40 dark:bg-zinc-900/40 transition-colors"
              >
                <GlassButton
                  type="button"
                  onClick={() => toggleAccordion(item.id)}
                  className="w-full p-3.5 sm:p-4 text-left flex items-center justify-between gap-3 cursor-pointer hover:bg-zinc-100/50 dark:hover:bg-zinc-800/50 transition-colors"
                 tint={0.5}>
                  <span className="font-semibold text-xs sm:text-sm text-zinc-900 dark:text-white">
                    {item.question}
                  </span>
                  <div className="w-7 h-7 rounded-lg bg-zinc-200/70 dark:bg-zinc-800 flex items-center justify-center text-zinc-600 dark:text-zinc-300 shrink-0">
                    {isOpen ? (
                      <ChevronUp className="w-4 h-4" strokeWidth={1.5} />
                    ) : (
                      <ChevronDown className="w-4 h-4" strokeWidth={1.5} />
                    )}
                  </div>
                </GlassButton>

                {isOpen && (
                  <div className="px-4 pb-4 pt-2 text-xs sm:text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed border-t border-zinc-200/70 dark:border-zinc-800">
                    {item.answer}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Didn't find answer? Contact support banner */}
      <div className="p-4 rounded-xl bg-zinc-50/80 dark:bg-zinc-900/50 border border-zinc-200 dark:border-zinc-800 flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="flex items-center gap-3 text-center sm:text-left">
          <div className="w-10 h-10 rounded-[10px] bg-orange-50 dark:bg-orange-950/40 border border-orange-200/80 dark:border-orange-900/50 text-[#c2410c] flex items-center justify-center shrink-0">
            <MessageSquare className="w-5 h-5" strokeWidth={1.5} />
          </div>
          <div>
            <h4 className="font-bold text-xs sm:text-sm text-zinc-900 dark:text-white">
              আপনার প্রশ্নের সঠিক উত্তর পাননি?
            </h4>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              আমাদের সাপোর্ট টিমকে বিস্তারিত জানিয়ে সরাসরি একটি টিকেট খুলুন
            </p>
          </div>
        </div>

        <GlassButton
          type="button"
          onClick={onOpenCreateTicket}
          className="px-4 py-2.5 bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold rounded-[10px] text-xs transition-colors cursor-pointer whitespace-nowrap shrink-0 flex items-center gap-1.5"
         material="tinted" tint={0.5}>
          <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
          <span>সাপোর্ট টিকেট খুলুন</span>
        </GlassButton>
      </div>
    </div>
  );
}
