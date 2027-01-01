import React, { useEffect, useState } from 'react';
import { useParams, useNavigate, useSearchParams, Link } from 'react-router-dom';
import {
  ShieldCheck,
  Search,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Store,
  Receipt,
  Calendar,
  ArrowLeft,
  Loader2,
  XCircle
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import {
  computeInvoiceFinancials,
  extractOrderNumberFromInvoiceId,
  formatInvoiceDate,
  getDeterministicInvoiceNumber,
  getInvoiceOrderStatusMeta
} from '../lib/invoiceUtils';
import SEO from '../components/SEO';
import { useInPublicLayout } from '../components/PublicLayout';
import { GlassButton } from '@/components/liquid-glass';

interface VerifiedInvoiceRecord {
  invoice_number: string;
  order_number: string;
  order_status: string;
  payment_status: string;
  created_at: string;
  shop_name: string;
  is_verified?: boolean;
  delivery_status?: string;
  advance_delivery_charge?: boolean;
  product_subtotal?: number;
  delivery_charge?: number;
  total_amount?: number;
}

export default function InvoiceVerificationPage() {
  const { invoiceId } = useParams<{ invoiceId?: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const inPublicLayout = useInPublicLayout();

  const urlToken = (searchParams.get('token') || '').trim();
  const [searchInput, setSearchInput] = useState(invoiceId || '');
  const [loading, setLoading] = useState(Boolean(invoiceId));
  const [verifiedData, setVerifiedData] = useState<VerifiedInvoiceRecord | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [requiresAuthOrRpc, setRequiresAuthOrRpc] = useState(false);

  const verifyInvoice = async (targetId: string, tokenValue = '') => {
    const cleanInput = targetId.trim();
    const cleanToken = tokenValue.trim();
    if (!cleanInput) {
      setErrorMsg('অনুগ্রহ করে একটি সঠিক ইনভয়েস নম্বর লিখুন।');
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    setRequiresAuthOrRpc(false);
    setVerifiedData(null);

    const rawOrderNum = extractOrderNumberFromInvoiceId(cleanInput);

    try {
      const {
        data: { session }
      } = await supabase.auth.getSession();

      // 1. Try backend verification API with token query param + optional owner/admin bearer token
      try {
        const apiUrl = cleanToken
          ? `/api/invoices/verify/${encodeURIComponent(cleanInput)}?token=${encodeURIComponent(cleanToken)}`
          : `/api/invoices/verify/${encodeURIComponent(cleanInput)}`;
        const headers: Record<string, string> = {};
        if (session?.access_token) {
          headers.Authorization = `Bearer ${session.access_token}`;
        }
        const resp = await fetch(apiUrl, { headers });
        const json = await resp.json().catch(() => null);
        if (resp.ok && json?.success && json?.invoice) {
          setVerifiedData(json.invoice);
          setLoading(false);
          return;
        }
        if (resp.status === 401 || resp.status === 403) {
          setRequiresAuthOrRpc(true);
          setErrorMsg('ইনভয়েস যাচাই করতে ইনভয়েসের QR কোড স্ক্যান করুন অথবা আপনার অ্যাকাউন্টে লগইন করুন।');
          setLoading(false);
          return;
        }
        if (resp.status === 404) {
          setErrorMsg('দুঃখিত! এই ইনভয়েস নম্বর বা ভেরিফিকেশন টোকেনটি সঠিক নয়।');
          setLoading(false);
          return;
        }
      } catch {
        // Proceed to Supabase RPC / authenticated session fallback
      }

      // 2. Try Supabase SECURITY DEFINER RPC (requires valid token or owner/admin auth)
      const { data: rpcRows, error: rpcErr } = await supabase.rpc('verify_invoice_public', {
        p_invoice_number: cleanInput,
        p_token: cleanToken || null
      });

      if (!rpcErr && Array.isArray(rpcRows)) {
        if (rpcRows.length === 0) {
          if (!cleanToken && !session?.user) {
            setRequiresAuthOrRpc(true);
            setErrorMsg('ইনভয়েস যাচাই করতে QR কোড স্ক্যান করুন অথবা আপনার অ্যাকাউন্টে লগইন করুন।');
          } else {
            setErrorMsg('দুঃখিত! এই ইনভয়েস নম্বর বা ভেরিফিকেশন টোকেনটি সঠিক নয়।');
          }
        } else {
          setVerifiedData(rpcRows[0]);
        }
        setLoading(false);
        return;
      }

      // 3. Authenticated owner/admin fallback (returns full order totals only to owner/admin)
      if (session?.user) {
        const { data: orderRow, error: orderErr } = await supabase
          .from('orders')
          .select(
            'order_number, user_id, order_status, delivery_status, payment_status, advance_delivery_charge, product_subtotal, delivery_charge, total_amount, created_at'
          )
          .eq('order_number', rawOrderNum)
          .maybeSingle();

        if (!orderErr && orderRow) {
          let shopName = 'Verified Online Shop';
          if (orderRow.user_id) {
            const { data: prof } = await supabase
              .from('profiles')
              .select('business_name, personal_name')
              .eq('id', orderRow.user_id)
              .maybeSingle();
            shopName = (prof?.business_name || prof?.personal_name || '').trim() || shopName;
          }

          setVerifiedData({
            invoice_number: getDeterministicInvoiceNumber(orderRow.order_number),
            order_number: orderRow.order_number,
            order_status: orderRow.order_status || 'Pending',
            delivery_status: orderRow.delivery_status || 'Not Processed',
            payment_status: orderRow.payment_status || 'Pending',
            advance_delivery_charge: Boolean(orderRow.advance_delivery_charge),
            product_subtotal: Number(orderRow.product_subtotal) || 0,
            delivery_charge: Number(orderRow.delivery_charge) || 0,
            total_amount: Number(orderRow.total_amount) || 0,
            created_at: orderRow.created_at,
            shop_name: shopName,
            is_verified: true
          });
          setLoading(false);
          return;
        }
      }

      setRequiresAuthOrRpc(true);
      setErrorMsg('ইনভয়েস যাচাই করতে QR কোড স্ক্যান করুন অথবা আপনার অ্যাকাউন্টে লগইন করুন।');
    } catch (err: any) {
      setErrorMsg(err?.message || 'ইনভয়েস যাচাই করতে সমস্যা হয়েছে।');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (invoiceId) {
      setSearchInput(invoiceId);
      verifyInvoice(invoiceId, urlToken);
    }
  }, [invoiceId, urlToken]);

  const handleSubmitLookup = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = searchInput.trim();
    if (!cleaned) return;
    const tokenSuffix = urlToken ? `?token=${encodeURIComponent(urlToken)}` : '';
    navigate(`/verify-invoice/${encodeURIComponent(cleaned)}${tokenSuffix}`);
  };

  const hasFinancialTotals =
    verifiedData !== null &&
    typeof verifiedData.product_subtotal === 'number' &&
    typeof verifiedData.total_amount === 'number';

  const financials = hasFinancialTotals && verifiedData
    ? computeInvoiceFinancials({
        productSubtotal: verifiedData.product_subtotal || 0,
        deliveryCharge: verifiedData.delivery_charge || 0,
        paymentStatus: verifiedData.payment_status,
        advancePaid: Boolean(verifiedData.advance_delivery_charge)
      })
    : null;

  const normalizedPaymentStatus = String(verifiedData?.payment_status || '').toLowerCase().trim();
  const isPaidMinimal = normalizedPaymentStatus === 'paid' || normalizedPaymentStatus === 'full paid' || normalizedPaymentStatus === 'fully paid';
  const isPartialMinimal = normalizedPaymentStatus.includes('delivery charge paid');
  const isRefundedMinimal = normalizedPaymentStatus === 'refunded';

  const statusMeta = verifiedData ? getInvoiceOrderStatusMeta(verifiedData.order_status) : null;

  return (
    <div className={`${inPublicLayout ? 'py-8' : 'min-h-screen py-8'} bg-[#fafaf9] dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 px-4`}>
      <SEO
        title="ইনভয়েস ভেরিফিকেশন | BexoBD Dropshipping"
        description="BexoBD Dropshipping ইনভয়েস ও অর্ডার পেমেন্ট স্ট্যাটাস যাচাই করুন।"
        path="/verify-invoice"
        noindex
      />
      <div className="max-w-xl mx-auto space-y-5">
        {/* Header Card */}
        <div className="rounded-xl overflow-hidden bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800">
          <div className="border-b border-zinc-200 dark:border-zinc-800 px-5 py-5 bg-white dark:bg-[#111113]">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-[10px] bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5 text-[#104b98] dark:text-sky-400" strokeWidth={1.5} />
              </div>
              <div>
                <h1 className="text-lg sm:text-xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
                  ইনভয়েস ভেরিফিকেশন — BexoBD Dropshipping
                </h1>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  ইনভয়েস নম্বর, অর্ডার স্ট্যাটাস এবং পেমেন্টের সত্যতা যাচাই করুন
                </p>
              </div>
            </div>
          </div>

          {/* Search Form */}
          <form onSubmit={handleSubmitLookup} className="p-4 sm:p-5 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/50">
            <label htmlFor="invoice-lookup-input" className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
              ইনভয়েস নম্বর লিখুন (Invoice ID)
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" strokeWidth={1.5} />
                <input
                  id="invoice-lookup-input"
                  type="text"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="যেমন: INV-20261115..."
                  className="w-full pl-9 pr-3 py-2.5 min-h-[44px] rounded-[10px] bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-xs sm:text-sm font-mono tabular-nums font-semibold text-zinc-900 dark:text-zinc-100 focus:outline-hidden focus:border-[#c2410c]"
                />
              </div>
              <GlassButton
                type="submit"
                disabled={loading || !searchInput.trim()}
                className="px-4 sm:px-5 py-2.5 min-h-[44px] rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white text-xs sm:text-sm font-semibold cursor-pointer disabled:opacity-50 shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c]"
               size="lg" material="tinted" tint={0.5}>
                {loading ? 'যাচাই হচ্ছে...' : 'যাচাই করুন'}
              </GlassButton>
            </div>
          </form>

          {/* Body Content */}
          <div className="p-5 sm:p-6">
            {loading ? (
              <div className="py-10 flex flex-col items-center justify-center text-center space-y-3">
                <Loader2 className="w-7 h-7 text-[#104b98] dark:text-sky-400 animate-spin" strokeWidth={1.5} />
                <p className="text-xs sm:text-sm font-medium text-zinc-600 dark:text-zinc-400">
                  ইনভয়েস তথ্য যাচাই করা হচ্ছে...
                </p>
              </div>
            ) : errorMsg ? (
              <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/60 text-center space-y-2.5">
                <XCircle className="w-8 h-8 text-rose-600 dark:text-rose-400 mx-auto" strokeWidth={1.5} />
                <p className="text-sm font-semibold text-rose-800 dark:text-rose-300">{errorMsg}</p>
                {requiresAuthOrRpc && (
                  <div className="pt-1">
                    <Link
                      to="/login"
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[42px] rounded-[10px] bg-[#104b98] text-white text-xs font-semibold hover:bg-[#0d3b7a] transition-colors"
                    >
                      লগইন করে যাচাই করুন
                    </Link>
                  </div>
                )}
              </div>
            ) : verifiedData && statusMeta ? (
              <div className="space-y-4">
                {/* Verified Authentic Banner */}
                <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 flex items-center gap-3">
                  <CheckCircle2 className="w-6 h-6 text-[#059669] dark:text-emerald-400 shrink-0" strokeWidth={1.5} />
                  <div>
                    <p className="text-sm font-bold text-emerald-900 dark:text-emerald-200">
                      যাচাইকৃত অফিসিয়াল ইনভয়েস (Verified Authentic)
                    </p>
                    <p className="text-xs text-emerald-700 dark:text-emerald-400">
                      এই ইনভয়েসটি ডাটাবেজে সংরক্ষিত একটি বৈধ অর্ডারের অন্তর্ভুক্ত।
                    </p>
                  </div>
                </div>

                {/* Minimal Invoice Authenticity Summary Rows */}
                <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/50 divide-y divide-zinc-200 dark:divide-zinc-800 text-xs sm:text-sm">
                  <div className="px-4 py-3 flex items-center justify-between gap-2">
                    <span className="text-zinc-600 dark:text-zinc-400 font-medium flex items-center gap-1.5">
                      <Store className="w-4 h-4 text-[#104b98] dark:text-sky-400" strokeWidth={1.5} />
                      <span>বিক্রেতা প্রতিষ্ঠান (Shop)</span>
                    </span>
                    <strong className="text-zinc-900 dark:text-zinc-100 font-bold text-right">
                      {verifiedData.shop_name}
                    </strong>
                  </div>

                  <div className="px-4 py-3 flex items-center justify-between gap-2">
                    <span className="text-zinc-600 dark:text-zinc-400 font-medium flex items-center gap-1.5">
                      <Receipt className="w-4 h-4 text-[#104b98] dark:text-sky-400" strokeWidth={1.5} />
                      <span>ইনভয়েস নম্বর</span>
                    </span>
                    <strong className="font-mono tabular-nums text-[#104b98] dark:text-sky-400 font-bold">
                      {verifiedData.invoice_number}
                    </strong>
                  </div>

                  <div className="px-4 py-3 flex items-center justify-between gap-2">
                    <span className="text-zinc-600 dark:text-zinc-400 font-medium">অর্ডার আইডি</span>
                    <strong className="font-mono tabular-nums text-zinc-900 dark:text-zinc-100 font-bold">
                      #{verifiedData.order_number}
                    </strong>
                  </div>

                  <div className="px-4 py-3 flex items-center justify-between gap-2">
                    <span className="text-zinc-600 dark:text-zinc-400 font-medium flex items-center gap-1.5">
                      <Calendar className="w-4 h-4 text-[#104b98] dark:text-sky-400" strokeWidth={1.5} />
                      <span>তারিখ</span>
                    </span>
                    <strong className="text-zinc-800 dark:text-zinc-200 font-semibold tabular-nums">
                      {formatInvoiceDate(verifiedData.created_at)}
                    </strong>
                  </div>

                  <div className="px-4 py-3 flex items-center justify-between gap-2">
                    <span className="text-zinc-600 dark:text-zinc-400 font-medium">অর্ডার স্ট্যাটাস</span>
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md border text-xs font-semibold ${statusMeta.badgeClass}`}
                    >
                      {statusMeta.labelBn} ({statusMeta.labelEn})
                    </span>
                  </div>

                  <div className="px-4 py-3 flex items-center justify-between gap-2">
                    <span className="text-zinc-600 dark:text-zinc-400 font-medium">পেমেন্ট স্ট্যাটাস</span>
                    {(financials ? financials.isFullyPaid : isPaidMinimal) ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 text-[#059669] dark:text-emerald-400 text-xs font-semibold">
                        <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                        সম্পূর্ণ পরিশোধিত (Fully Paid)
                      </span>
                    ) : (financials ? financials.isPartiallyPaid : isPartialMinimal) ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-amber-700 dark:text-amber-400 text-xs font-semibold">
                        <Clock className="w-3.5 h-3.5" strokeWidth={1.5} />
                        আংশিক পরিশোধিত (Partially Paid)
                      </span>
                    ) : (financials ? financials.isRefunded : isRefundedMinimal) ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 text-xs font-semibold">
                        রিফান্ডেড (Refunded)
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-rose-700 dark:text-rose-400 text-xs font-semibold">
                        <AlertTriangle className="w-3.5 h-3.5" strokeWidth={1.5} />
                        বকেয়া (Unpaid / COD)
                      </span>
                    )}
                  </div>
                </div>

                {/* Financial Totals Summary */}
                {financials && (
                  <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111113] p-4 space-y-2 text-xs sm:text-sm">
                    <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
                      <span>মোট বিল (Total Amount)</span>
                      <strong className="font-bold text-zinc-900 dark:text-zinc-100 tabular-nums">
                        ৳ {Math.round(financials.totalAmount).toLocaleString('en-US')}
                      </strong>
                    </div>
                    <div className="flex justify-between text-[#059669] dark:text-emerald-400">
                      <span>পরিশোধিত (Total Paid)</span>
                      <strong className="font-bold tabular-nums">
                        ৳ {Math.round(financials.totalPaid).toLocaleString('en-US')}
                      </strong>
                    </div>
                    <div
                      className={`flex justify-between pt-2 border-t border-zinc-200 dark:border-zinc-800 font-bold ${
                        financials.totalDue > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-[#059669] dark:text-emerald-400'
                      }`}
                    >
                      <span>বাকি টাকা (Total Due)</span>
                      <span className="tabular-nums">
                        ৳ {Math.round(financials.totalDue).toLocaleString('en-US')}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="py-8 text-center text-xs sm:text-sm text-zinc-500 dark:text-zinc-400">
                ইনভয়েসের QR কোড স্ক্যান করুন অথবা লগইন করে ইনভয়েস নম্বর দিয়ে যাচাই করুন।
              </div>
            )}
          </div>
        </div>

        <div className="text-center">
          <Link
            to="/"
            className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-4 rounded-[10px] text-xs font-semibold text-[#104b98] dark:text-sky-400 hover:underline"
          >
            <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span>হোম পাতায় ফিরে যান</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
