import { useEffect, useState } from 'react';
import { ReceiptText, MessageSquareQuote, ShieldCheck } from 'lucide-react';
import {
  getCachedSiteSocialSettings,
  getSiteSocialSettings,
  SiteSocialSettings,
} from '../lib/siteSettingsService';
import { sanitizeExternalUrl } from '../lib/urlSafety';
import { getCategoryMediaUrl } from '../lib/imageOptimizer';

export default function Reviews() {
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

  const reviews = (siteSettings.verified_reviews || []).filter(
    (r) => r && r.name?.trim() && r.text?.trim()
  );
  const proofs = (siteSettings.payout_proofs || []).filter(
    (p) => p && p.title?.trim() && sanitizeExternalUrl(p.image_url || '', '')
  );

  // Do not display placeholder or fabricated review/payout slots when Admin has not added real entries
  if (reviews.length === 0 && proofs.length === 0) {
    return null;
  }

  return (
    <section className="py-14 sm:py-18 bg-white dark:bg-[#09090b] border-b border-zinc-200 dark:border-zinc-800">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center max-w-2xl mx-auto mb-10">
          <h2 className="text-2xl sm:text-3xl font-bold text-zinc-900 dark:text-white tracking-tight mb-2.5">
            রিসেলার পেআউট প্রমাণ ও রিভিউ
          </h2>
          <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-300 leading-relaxed">
            যাচাইকৃত রিসেলারদের প্রকৃত অভিজ্ঞতা ও পেআউট প্রমাণপত্র।
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
          {reviews.map((rev, idx) => (
            <div
              key={`review-${idx}`}
              className="bg-[#fafaf9] dark:bg-zinc-900 rounded-2xl p-5 sm:p-6 border border-zinc-200 dark:border-zinc-800 flex flex-col justify-between gap-4"
            >
              <div className="space-y-3">
                <div className="w-10 h-10 rounded-[10px] bg-orange-50 dark:bg-orange-950/40 border border-orange-200 dark:border-orange-800 flex items-center justify-center text-[#c2410c] dark:text-orange-400">
                  <MessageSquareQuote className="w-5 h-5 stroke-[1.5]" />
                </div>
                <div>
                  <h3 className="font-semibold text-zinc-900 dark:text-white text-base">
                    {rev.name}
                  </h3>
                  {(rev.shop_name || rev.date) && (
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                      {[rev.shop_name, rev.date].filter(Boolean).join(' · ')}
                    </p>
                  )}
                </div>
                <p className="text-xs sm:text-sm text-zinc-700 dark:text-zinc-300 leading-relaxed bg-white dark:bg-zinc-950/70 p-3 rounded-xl border border-zinc-200 dark:border-zinc-800">
                  {rev.text}
                </p>
              </div>
              <div className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-600 dark:text-zinc-400">
                <ShieldCheck className="w-4 h-4 shrink-0 text-[#c2410c] dark:text-orange-400 stroke-[1.5]" />
                <span>যাচাইকৃত রিসেলার রিভিউ</span>
              </div>
            </div>
          ))}

          {proofs.map((proof, idx) => {
            const rawImg = sanitizeExternalUrl(proof.image_url, '');
            const safeImg = rawImg ? getCategoryMediaUrl(rawImg) : '';
            return (
              <div
                key={`payout-proof-${idx}`}
                className="bg-[#fafaf9] dark:bg-zinc-900 rounded-2xl p-5 border border-zinc-200 dark:border-zinc-800 flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-[10px] bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 flex items-center justify-center text-[#c2410c] dark:text-orange-400 shrink-0">
                      <ReceiptText className="w-4 h-4 stroke-[1.5]" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="font-semibold text-zinc-900 dark:text-white text-sm truncate">
                        {proof.title}
                      </h3>
                      {(proof.method || proof.date) && (
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                          {[proof.method, proof.date].filter(Boolean).join(' · ')}
                        </p>
                      )}
                    </div>
                  </div>
                  {safeImg && (
                    <img
                      src={safeImg}
                      alt={proof.title}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-44 object-cover rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                    />
                  )}
                </div>
                <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[#c2410c] dark:text-orange-400">
                  <ShieldCheck className="w-4 h-4 shrink-0 stroke-[1.5]" />
                  <span>যাচাইকৃত পেআউট প্রুফ</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
