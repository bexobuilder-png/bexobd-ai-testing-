import React, { useEffect, useState } from 'react';
import {
  User,
  MapPin,
  Phone,
  Mail,
  MessageCircle,
  CheckCircle2,
  Package,
  Truck,
  Banknote,
  Info,
  Check,
  ShoppingCart,
  ShieldCheck,
  Clock
} from 'lucide-react';
import { getHdProductImageUrl, handleHdImageError } from '../../lib/imageOptimizer';
import {
  computeInvoiceFinancials,
  formatCustomerPaymentMethod,
  formatInvoiceDate,
  generateInvoiceQrDataUrl,
  getDeterministicInvoiceNumber,
  getInvoiceOrderStatusMeta,
  getInvoiceVerificationUrl,
  type InvoiceOrderInput
} from '../../lib/invoiceUtils';

export interface ResellerBrandInfo {
  shopName: string;
  ownerName: string;
  location: string;
  mobile: string;
  whatsapp: string;
  email: string;
  avatarUrl?: string;
  tagline?: string;
}

interface ResellerInvoiceCardProps {
  order: InvoiceOrderInput;
  reseller: ResellerBrandInfo;
  imageMap?: Record<string, string>;
  showDeliveryCharge?: boolean;
  cardRef?: React.RefObject<HTMLDivElement | null>;
}

/**
 * Fallback brand bag icon matching the reference invoice aesthetic
 * (Used only when reseller has not uploaded a custom shop logo)
 */
function DefaultShopBagLogo() {
  return (
    <svg
      viewBox="0 0 80 80"
      className="w-12 h-12 sm:w-14 sm:h-14 shrink-0 drop-shadow-xs"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <linearGradient id="invBagGrad" x1="12" y1="18" x2="68" y2="72" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1e88ff" />
          <stop offset="100%" stopColor="#053894" />
        </linearGradient>
      </defs>
      {/* Bag handle */}
      <path
        d="M27 24V19C27 12.373 32.373 7 39 7C45.627 7 51 12.373 51 19V24"
        stroke="#0a4ab8"
        strokeWidth="4.5"
        strokeLinecap="round"
      />
      {/* Bag body */}
      <path
        d="M15 24H63L68 68C68.4 71.3 65.8 74 62.5 74H15.5C12.2 74 9.6 71.3 10 68L15 24Z"
        fill="url(#invBagGrad)"
      />
      {/* Orange swoosh accent */}
      <path
        d="M10 63C22 72 48 75 69 57"
        stroke="#f97316"
        strokeWidth="4.5"
        strokeLinecap="round"
      />
      {/* White shopping cart inside bag */}
      <path
        d="M26 37H31L34.5 52H50.5L54 41H33"
        stroke="#ffffff"
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="36.5" cy="57.5" r="2.3" fill="#ffffff" />
      <circle cx="48.5" cy="57.5" r="2.3" fill="#ffffff" />
    </svg>
  );
}

/**
 * Red tilted double-bordered PAID seal matching reference image
 */
function PaidStampSeal() {
  return (
    <span
      className="inline-flex items-center justify-center px-2.5 py-0.5 rounded-[5px] border-2 border-[#dc2626] bg-[#fff5f5] text-[#dc2626] font-bold text-[11px] sm:text-xs tracking-wider uppercase -rotate-6 select-none leading-none"
    >
      PAID
    </span>
  );
}

function UnpaidTagBadge() {
  return (
    <span className="inline-flex items-center justify-center px-2 py-0.5 rounded-md bg-zinc-100 border border-zinc-300 text-zinc-600 font-bold text-[10px] sm:text-[11px] tracking-wide uppercase select-none leading-none">
      Unpaid
    </span>
  );
}

export default function ResellerInvoiceCard({
  order,
  reseller,
  imageMap = {},
  showDeliveryCharge = true,
  cardRef
}: ResellerInvoiceCardProps) {
  const invoiceNumber = getDeterministicInvoiceNumber(order.orderNumber, order.id);
  const verificationUrl = getInvoiceVerificationUrl(invoiceNumber, order.verificationToken);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');

  useEffect(() => {
    let active = true;
    generateInvoiceQrDataUrl(verificationUrl)
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [verificationUrl]);

  const financials = computeInvoiceFinancials(order, showDeliveryCharge);
  const statusMeta = getInvoiceOrderStatusMeta(order.status);
  const paymentMethodLabel = formatCustomerPaymentMethod(order.paymentMethod, financials);
  const invoiceDateText = formatInvoiceDate(order.rawCreatedAt || order.createdAt);

  const shopTitle = reseller.shopName || reseller.ownerName || 'Online Shop';
  const shopTagline = reseller.tagline || 'Your Style, Our Priority';
  const shopAvatarSrc = reseller.avatarUrl
    ? imageMap[reseller.avatarUrl] || reseller.avatarUrl
    : '';

  const itemsList =
    Array.isArray(order.items) && order.items.length > 0
      ? order.items
      : [
          {
            id: order.id,
            name: order.productName || 'Ordered Product',
            image: order.productImage || '',
            customer_price:
              financials.productPrice / Math.max(1, Number(order.quantity) || 1),
            quantity: Math.max(1, Number(order.quantity) || 1),
            size: '',
            color: ''
          }
        ];

  const supportContactLine =
    [reseller.mobile, reseller.whatsapp && reseller.whatsapp !== reseller.mobile ? reseller.whatsapp : '', reseller.email]
      .filter(Boolean)
      .join(' | ') || 'শপ কাস্টমার কেয়ার';

  const formatTk = (amount: number) => `৳ ${Math.round(amount).toLocaleString('en-US')}`;

  return (
    <div
      id="printable-invoice"
      ref={cardRef}
      className="relative w-full max-w-[820px] mx-auto rounded-xl overflow-hidden bg-white border border-zinc-200 shadow-sm text-zinc-900 font-sans text-left"
    >
      {/* Top crisp brand accent stripe */}
      <div className="h-1.5 w-full bg-[#104b98]" />

      {/* ===================================================================== */}
      {/* 1. HEADER: RESELLER SHOP BRANDING + OWNER CONTACTS + REAL QR CODE     */}
      {/* ===================================================================== */}
      <div className="inv-header-row relative z-10 px-4 pt-5 pb-4 sm:px-7 sm:pt-6 sm:pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-zinc-100">
        {/* Left: Reseller Logo & Shop Name */}
        <div className="flex items-center gap-3 min-w-0">
          {shopAvatarSrc ? (
            <img
              src={shopAvatarSrc}
              alt={shopTitle}
              className="w-13 h-13 sm:w-15 sm:h-15 rounded-xl object-cover border border-zinc-200 bg-white shrink-0"
              referrerPolicy="no-referrer"
              onError={handleHdImageError}
            />
          ) : (
            <DefaultShopBagLogo />
          )}

          <div className="min-w-0 space-y-1">
            <h1 className="text-xl sm:text-2xl font-bold text-[#104b98] tracking-tight leading-tight break-words">
              {shopTitle}
            </h1>
            <p className="text-[11px] sm:text-xs font-medium italic text-zinc-600 leading-tight break-words">
              {shopTagline}
            </p>
            <div className="pt-0.5">
              <span className="inline-block px-2.5 py-0.5 rounded-md bg-blue-50 border border-blue-200 text-[#104b98] text-[10px] font-semibold tracking-wide">
                A Trusted Online Shop
              </span>
            </div>
          </div>
        </div>

        {/* Vertical Separator on Desktop */}
        <div className="inv-header-divider hidden sm:block w-px self-stretch bg-zinc-200 shrink-0" />

        {/* Middle + Right Wrapper (keeps Owner Info & QR side-by-side even on mobile) */}
        <div className="inv-header-contacts flex items-center justify-between gap-3 pt-2 border-t border-blue-100 sm:border-t-0 sm:pt-0 flex-1 min-w-0">
          {/* Owner & Contact Details */}
          <div className="space-y-1 text-[11px] sm:text-xs text-[#1e293b] min-w-0 flex-1">
            {reseller.ownerName && (
              <div className="flex items-start gap-1.5">
                <User className="w-3.5 h-3.5 text-[#062c6e] shrink-0 mt-0.5" />
                <span className="font-semibold text-[#0f172a] break-words">
                  Proprietor: <strong className="font-bold">{reseller.ownerName}</strong>
                </span>
              </div>
            )}

            {reseller.location && (
              <div className="flex items-start gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-[#062c6e] shrink-0 mt-0.5" />
                <span className="text-[#334155] leading-snug break-words">{reseller.location}</span>
              </div>
            )}

            {reseller.mobile && (
              <div className="flex items-center gap-1.5">
                <Phone className="w-3.5 h-3.5 text-[#0b5ed7] shrink-0" />
                <span className="font-bold text-[#0f172a] tabular-nums break-all">
                  {reseller.mobile}
                </span>
              </div>
            )}

            {reseller.whatsapp && reseller.whatsapp !== reseller.mobile && (
              <div className="flex items-center gap-1.5">
                <MessageCircle className="w-3.5 h-3.5 text-[#16a34a] shrink-0" />
                <span className="font-bold text-[#0f172a] tabular-nums break-all">
                  {reseller.whatsapp}
                </span>
              </div>
            )}

            {reseller.mobile && (!reseller.whatsapp || reseller.whatsapp === reseller.mobile) && (
              <div className="flex items-center gap-1.5">
                <MessageCircle className="w-3.5 h-3.5 text-[#16a34a] shrink-0" />
                <span className="text-[#334155] font-semibold tabular-nums break-all">
                  WhatsApp: {reseller.mobile}
                </span>
              </div>
            )}

            {reseller.email && (
              <div className="flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5 text-[#062c6e] shrink-0" />
                <span className="text-[#334155] font-medium break-all">{reseller.email}</span>
              </div>
            )}
          </div>

          {/* Right: Real Scannable QR Code Verification Box */}
          <a
            href={verificationUrl}
            target="_blank"
            rel="noopener noreferrer"
            title={`Verify Invoice ${invoiceNumber}`}
            className="shrink-0 bg-white border border-[#bfd6f8] rounded-xl p-1.5 sm:p-2 shadow-xs flex flex-col items-center justify-center hover:border-[#0a5cd8] transition-colors"
          >
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt={`QR Verification ${invoiceNumber}`}
                className="w-16 h-16 sm:w-20 sm:h-20 object-contain block"
              />
            ) : (
              <div className="w-16 h-16 sm:w-20 sm:h-20 bg-zinc-100 rounded-[8px] flex items-center justify-center text-[10px] text-zinc-400">
                QR
              </div>
            )}
            <span className="text-[9px] sm:text-[10px] font-bold text-[#072a6b] mt-1 leading-tight text-center">
              Scan to Verify
            </span>
          </a>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* 2. CENTER INVOICE TITLE BAR                                           */}
      {/* ===================================================================== */}
      <div className="inv-body-pad relative z-10 px-4 sm:px-7 py-3 flex items-center gap-3">
        <div className="flex-1 h-px bg-zinc-200" />

        <div className="inline-flex items-center gap-2.5 px-6 sm:px-8 py-1.5 sm:py-2 rounded-[10px] bg-[#104b98] text-white shrink-0">
          <svg viewBox="0 0 28 28" className="w-6 h-6 sm:w-7 sm:h-7 shrink-0" fill="none">
            <rect x="4" y="3" width="16" height="21" rx="3" fill="#ffffff" />
            <path d="M8 9H16M8 13H14M8 17H11" stroke="#104b98" strokeWidth="2" strokeLinecap="round" />
            <circle cx="20" cy="20" r="5.5" fill="#c2410c" stroke="#ffffff" strokeWidth="1.6" />
            <path d="M17.8 20L19.4 21.5L22.4 18.5" stroke="#ffffff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <div className="leading-none text-center">
            <div className="text-base sm:text-lg font-bold tracking-wide">ইনভয়েস</div>
            <div className="text-[10px] sm:text-[11px] font-semibold tracking-[0.18em] text-blue-100 uppercase mt-0.5">
              Invoice
            </div>
          </div>
        </div>

        <div className="flex-1 h-px bg-zinc-200" />
      </div>

      {/* ===================================================================== */}
      {/* 3. CUSTOMER INFO & INVOICE INFO CARDS                                 */}
      {/* ===================================================================== */}
      <div className="inv-body-pad relative z-10 px-4 sm:px-7 pt-2 space-y-4">
        <div className="inv-info-grid grid grid-cols-1 md:grid-cols-2 gap-3.5 sm:gap-4">
          {/* Left: Customer Information Card */}
          <div className="rounded-xl border border-zinc-200 bg-white overflow-hidden">
            <div className="bg-[#104b98] px-3.5 py-2 flex items-center gap-2 text-white">
              <div className="w-6 h-6 rounded-[6px] bg-white text-[#104b98] flex items-center justify-center shrink-0">
                <User className="w-3.5 h-3.5" strokeWidth={1.5} />
              </div>
              <span className="text-xs sm:text-sm font-bold tracking-wide">
                কাস্টমারের তথ্য (Customer Info)
              </span>
            </div>

            <div className="p-3.5 space-y-1.5 text-xs sm:text-[13px]">
              <div className="grid grid-cols-[78px_10px_1fr] items-start gap-1">
                <span className="font-bold text-[#072a6b]">নাম</span>
                <span className="font-bold text-[#072a6b]">:</span>
                <span className="font-bold text-[#0f172a] break-words">{order.customerName}</span>
              </div>

              <div className="grid grid-cols-[78px_10px_1fr] items-start gap-1">
                <span className="font-bold text-[#072a6b]">মোবাইল</span>
                <span className="font-bold text-[#072a6b]">:</span>
                <span className="font-bold text-[#0f172a] font-mono tabular-nums break-all">
                  {order.customerPhone}
                </span>
              </div>

              {(order.district || order.thana) && (
                <div className="grid grid-cols-[78px_10px_1fr] items-start gap-1">
                  <span className="font-bold text-[#072a6b]">জেলা ও থানা</span>
                  <span className="font-bold text-[#072a6b]">:</span>
                  <span className="font-semibold text-[#1e293b] break-words">
                    {[order.district, order.thana].filter(Boolean).join(', ')}
                  </span>
                </div>
              )}

              <div className="grid grid-cols-[78px_10px_1fr] items-start gap-1">
                <span className="font-bold text-[#072a6b]">ঠিকানা</span>
                <span className="font-bold text-[#072a6b]">:</span>
                <span className="font-medium text-[#1e293b] leading-snug break-words">
                  {order.cleanAddress || order.customerAddress}
                </span>
              </div>

              {order.notes && (
                <div className="grid grid-cols-[78px_10px_1fr] items-start gap-1 pt-1 border-t border-zinc-100">
                  <span className="font-bold text-amber-800">নোট</span>
                  <span className="font-bold text-amber-800">:</span>
                  <span className="font-medium text-amber-900 break-words">{order.notes}</span>
                </div>
              )}
            </div>
          </div>

          {/* Right: Invoice Information Card */}
          <div className="rounded-xl border border-zinc-200 bg-white overflow-hidden">
            <div className="bg-[#104b98] px-3.5 py-2 flex items-center gap-2 text-white">
              <div className="w-6 h-6 rounded-[6px] bg-white text-[#104b98] flex items-center justify-center shrink-0">
                <ShieldCheck className="w-3.5 h-3.5" strokeWidth={1.5} />
              </div>
              <span className="text-xs sm:text-sm font-bold tracking-wide">
                ইনভয়েস তথ্য (Invoice Info)
              </span>
            </div>

            <div className="p-3.5 space-y-1.5 text-xs sm:text-[13px]">
              <div className="grid grid-cols-[92px_10px_1fr] items-center gap-1">
                <span className="font-bold text-[#072a6b]">ইনভয়েস নং</span>
                <span className="font-bold text-[#072a6b]">:</span>
                <span className="font-mono font-bold text-[#104b98] break-all">
                  {invoiceNumber}
                </span>
              </div>

              <div className="grid grid-cols-[92px_10px_1fr] items-center gap-1">
                <span className="font-bold text-[#072a6b]">অর্ডার আইডি</span>
                <span className="font-bold text-[#072a6b]">:</span>
                <span className="font-mono font-bold text-zinc-900 break-all">
                  #{order.orderNumber}
                </span>
              </div>

              <div className="grid grid-cols-[92px_10px_1fr] items-center gap-1">
                <span className="font-bold text-[#072a6b]">তারিখ</span>
                <span className="font-bold text-[#072a6b]">:</span>
                <span className="font-semibold text-zinc-800">{invoiceDateText}</span>
              </div>

              <div className="grid grid-cols-[92px_10px_1fr] items-center gap-1">
                <span className="font-bold text-[#072a6b]">পেমেন্ট পদ্ধতি</span>
                <span className="font-bold text-[#072a6b]">:</span>
                <span className="inline-flex items-center gap-1.5 font-bold text-zinc-900 break-words">
                  <Banknote className="w-3.5 h-3.5 text-emerald-600 shrink-0" strokeWidth={1.5} />
                  <span>{paymentMethodLabel}</span>
                </span>
              </div>

              <div className="grid grid-cols-[92px_10px_1fr] items-center gap-1">
                <span className="font-bold text-[#072a6b]">অর্ডার স্ট্যাটাস</span>
                <span className="font-bold text-[#072a6b]">:</span>
                <div>
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-bold ${statusMeta.badgeClass}`}
                  >
                    <span>
                      {statusMeta.labelBn} ({statusMeta.labelEn})
                    </span>
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* ===================================================================== */}
        {/* 4. PRODUCT DETAILS TABLE (Desktop & Export + Clean Android Mobile)    */}
        {/* ===================================================================== */}
        <div className="rounded-xl border border-zinc-200 bg-white overflow-hidden">
          {/* Desktop & Export Image Table */}
          <div className="inv-desktop-table hidden sm:block">
            <table className="w-full border-collapse text-xs sm:text-[13px]">
              <thead>
                <tr className="bg-[#104b98] text-white">
                  <th className="py-2.5 px-3 text-center font-bold w-10 border-r border-white/15">
                    #
                  </th>
                  <th className="py-2.5 px-3 text-left font-bold border-r border-white/15">
                    পণ্যের বিবরণ (Product Details)
                  </th>
                  <th className="py-2.5 px-3 text-center font-bold w-20 border-r border-white/15">
                    পরিমাণ
                  </th>
                  <th className="py-2.5 px-3 text-right font-bold w-28 border-r border-white/15">
                    একক মূল্য
                  </th>
                  <th className="py-2.5 px-3 text-right font-bold w-28">
                    মোট মূল্য
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200">
                {itemsList.map((item, idx) => {
                  const unitPrice = Math.max(0, Number(item.customer_price) || 0);
                  const qty = Math.max(1, Number(item.quantity) || 1);
                  const lineTotal = unitPrice * qty;
                  const rawImg = getHdProductImageUrl(item.image || '');
                  const imgSrc =
                    (rawImg && imageMap[rawImg]) ||
                    (item.image && imageMap[item.image]) ||
                    rawImg;

                  return (
                    <tr key={item.id || idx} className="bg-white hover:bg-blue-50/30">
                      <td className="py-3 px-3 text-center font-bold text-[#072a6b] border-r border-[#e2ecfc] tabular-nums">
                        {idx + 1}
                      </td>
                      <td className="py-2.5 px-3 border-r border-[#e2ecfc]">
                        <div className="flex items-center gap-3">
                          <div className="w-13 h-13 rounded-[8px] border border-zinc-200 bg-zinc-50 overflow-hidden flex items-center justify-center shrink-0">
                            {imgSrc ? (
                              <img
                                src={imgSrc}
                                alt={item.name}
                                className="w-full h-full object-cover"
                                referrerPolicy="no-referrer"
                                onError={handleHdImageError}
                              />
                            ) : (
                              <Package className="w-5 h-5 text-zinc-400" strokeWidth={1.5} />
                            )}
                          </div>
                          <div className="min-w-0 space-y-1">
                            <p className="font-bold text-[#072255] leading-snug break-words">
                              {item.name}
                            </p>
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-zinc-600">
                              <span className="px-1.5 py-0.5 rounded bg-blue-50 border border-blue-200 font-semibold text-[#104b98]">
                                Size: <strong>{item.size || 'Standard'}</strong>
                              </span>
                              <span className="px-1.5 py-0.5 rounded bg-blue-50 border border-blue-200 font-semibold text-[#104b98]">
                                Color: <strong>{item.color || 'As Shown'}</strong>
                              </span>
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-3 text-center font-bold text-zinc-900 border-r border-zinc-200 tabular-nums">
                        {qty}
                      </td>
                      <td className="py-3 px-3 text-right font-bold text-zinc-800 border-r border-zinc-200 tabular-nums whitespace-nowrap">
                        {formatTk(unitPrice)}
                      </td>
                      <td className="py-3 px-3 text-right font-bold text-[#104b98] tabular-nums whitespace-nowrap">
                        {formatTk(lineTotal)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Responsive Product Rows (No horizontal clipping on small Android phones) */}
          <div className="inv-mobile-table sm:hidden">
            <div className="bg-[#104b98] text-white px-3 py-2 flex items-center justify-between text-xs font-bold">
              <span># পণ্যের বিবরণ (Products)</span>
              <span>মোট মূল্য</span>
            </div>
            <div className="divide-y divide-zinc-200">
              {itemsList.map((item, idx) => {
                const unitPrice = Math.max(0, Number(item.customer_price) || 0);
                const qty = Math.max(1, Number(item.quantity) || 1);
                const lineTotal = unitPrice * qty;
                const rawImg = getHdProductImageUrl(item.image || '');
                const imgSrc =
                  (rawImg && imageMap[rawImg]) ||
                  (item.image && imageMap[item.image]) ||
                  rawImg;

                return (
                  <div key={item.id || idx} className="p-3 bg-white space-y-2">
                    <div className="flex items-start gap-2.5">
                      <span className="w-5 h-5 rounded-md bg-[#104b98] text-white text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                        {idx + 1}
                      </span>
                      <div className="w-14 h-14 rounded-[8px] border border-zinc-200 bg-zinc-50 overflow-hidden flex items-center justify-center shrink-0">
                        {imgSrc ? (
                          <img
                            src={imgSrc}
                            alt={item.name}
                            className="w-full h-full object-cover"
                            referrerPolicy="no-referrer"
                            onError={handleHdImageError}
                          />
                        ) : (
                          <Package className="w-5 h-5 text-zinc-400" strokeWidth={1.5} />
                        )}
                      </div>
                      <div className="flex-1 min-w-0 space-y-1">
                        <p className="text-xs font-bold text-[#072255] leading-snug break-words">
                          {item.name}
                        </p>
                        <div className="flex flex-wrap gap-1.5 text-[10px]">
                          <span className="px-1.5 py-0.5 rounded bg-blue-50 border border-blue-200 font-semibold text-[#104b98]">
                            Size: <strong>{item.size || 'Standard'}</strong>
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-blue-50 border border-blue-200 font-semibold text-[#104b98]">
                            Color: <strong>{item.color || 'As Shown'}</strong>
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-1.5 pt-1.5 border-t border-zinc-100 text-[11px] bg-zinc-50 rounded-[8px] px-2.5 py-1.5">
                      <div>
                        <span className="text-zinc-500 block text-[10px]">পরিমাণ</span>
                        <strong className="font-bold text-zinc-900 tabular-nums">{qty}</strong>
                      </div>
                      <div className="text-center">
                        <span className="text-zinc-500 block text-[10px]">একক মূল্য</span>
                        <strong className="font-bold text-zinc-800 tabular-nums">
                          {formatTk(unitPrice)}
                        </strong>
                      </div>
                      <div className="text-right">
                        <span className="text-zinc-500 block text-[10px]">মোট মূল্য</span>
                        <strong className="font-bold text-[#104b98] tabular-nums">
                          {formatTk(lineTotal)}
                        </strong>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* ===================================================================== */}
        {/* 5. PAYMENT BREAKDOWN (PAID SEALS) & HIGHLIGHTED DUE CARD              */}
        {/* ===================================================================== */}
        <div className="inv-payment-grid grid grid-cols-1 md:grid-cols-12 gap-3.5 sm:gap-4">
          {/* Left: Payment Summary Card */}
          <div className="inv-payment-left md:col-span-7 rounded-xl border border-zinc-200 bg-white overflow-hidden flex flex-col">
            <div className="bg-[#104b98] px-3.5 py-2 flex items-center gap-2 text-white">
              <div className="w-6 h-6 rounded-[6px] bg-white text-[#104b98] flex items-center justify-center shrink-0">
                <Check className="w-3.5 h-3.5" strokeWidth={2} />
              </div>
              <span className="text-xs sm:text-sm font-bold tracking-wide">
                পেমেন্টের বিবরণ (Payment Summary)
              </span>
            </div>

            <div className="p-3.5 sm:p-4 space-y-2.5 flex-1 flex flex-col justify-between">
              {/* Main Items & Seals */}
              <div className="space-y-2.5">
                {/* Product Price Row */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-7 h-7 rounded-[8px] bg-blue-50 border border-blue-200 text-[#104b98] flex items-center justify-center shrink-0">
                      <Package className="w-4 h-4" strokeWidth={1.5} />
                    </div>
                    <span className="text-xs sm:text-sm font-bold text-zinc-900">
                      পণ্যের মূল্য <span className="text-[11px] font-medium text-zinc-500">(Product Price)</span>
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    {financials.isProductPaid ? <PaidStampSeal /> : <UnpaidTagBadge />}
                    <span className="text-sm sm:text-base font-bold text-zinc-900 tabular-nums min-w-[68px] text-right">
                      {formatTk(financials.productPrice)}
                    </span>
                  </div>
                </div>

                {/* Delivery Charge Row */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-7 h-7 rounded-[8px] bg-blue-50 border border-blue-200 text-[#104b98] flex items-center justify-center shrink-0">
                      <Truck className="w-4 h-4" strokeWidth={1.5} />
                    </div>
                    <span className="text-xs sm:text-sm font-bold text-zinc-900">
                      ডেলিভারি চার্জ <span className="text-[11px] font-medium text-zinc-500">(Delivery Charge)</span>
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    {financials.isDeliveryChargePaid ? <PaidStampSeal /> : <UnpaidTagBadge />}
                    <span className="text-sm sm:text-base font-bold text-zinc-900 tabular-nums min-w-[68px] text-right">
                      {formatTk(financials.deliveryCharge)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Complete Breakdown Totals */}
              <div className="pt-2.5 border-t border-zinc-200 space-y-1.5 text-xs">
                <div className="flex items-center justify-between text-[#104b98] font-bold">
                  <span>মোট মূল্য (Total Amount)</span>
                  <span className="text-sm font-bold text-[#104b98] tabular-nums">
                    {formatTk(financials.totalAmount)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-zinc-600">
                  <span>পরিশোধিত পণ্যের মূল্য (Product Amount Paid)</span>
                  <span className="font-bold text-zinc-800 tabular-nums">
                    {formatTk(financials.productAmountPaid)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-zinc-600">
                  <span>পরিশোধিত ডেলিভারি চার্জ (Delivery Charge Paid)</span>
                  <span className="font-bold text-zinc-800 tabular-nums">
                    {formatTk(financials.deliveryChargePaid)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[#059669] font-bold pt-1 border-t border-dashed border-zinc-200">
                  <span>মোট পরিশোধিত (Total Paid)</span>
                  <span className="font-bold tabular-nums">{formatTk(financials.totalPaid)}</span>
                </div>
                <div
                  className={`flex items-center justify-between font-bold ${
                    financials.totalDue > 0 ? 'text-[#dc2626]' : 'text-[#059669]'
                  }`}
                >
                  <span>মোট বাকি (Total Due)</span>
                  <span className="font-bold text-sm tabular-nums">
                    {formatTk(financials.totalDue)}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Right: Total Due / Payment Status Card */}
          <div
            className={`inv-payment-right md:col-span-5 rounded-xl overflow-hidden flex flex-col justify-between ${
              financials.totalDue > 0
                ? 'border-2 border-[#dc2626] bg-rose-50/40'
                : 'border border-emerald-300 bg-emerald-50/30'
            }`}
          >
            <div className={`px-3.5 py-2 flex items-center justify-center gap-2 text-white ${financials.totalDue > 0 ? 'bg-[#dc2626]' : 'bg-[#059669]'}`}>
              <Banknote className="w-4 h-4 shrink-0" strokeWidth={1.5} />
              <span className="text-xs sm:text-sm font-bold tracking-wide">
                বাকি টাকা (Total Due)
              </span>
            </div>

            <div className="p-4 flex-1 flex flex-col items-center justify-center text-center space-y-2.5">
              <div
                className={`text-3xl sm:text-4xl font-bold tracking-tight tabular-nums ${
                  financials.totalDue > 0 ? 'text-[#dc2626]' : 'text-[#059669]'
                }`}
              >
                {formatTk(financials.totalDue)}
              </div>

              {/* Payment Status Badge */}
              {financials.isFullyPaid ? (
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-[#059669] text-white text-xs sm:text-sm font-bold">
                  <CheckCircle2 className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                  <span>সম্পূর্ণ পরিশোধিত (Fully Paid)</span>
                </div>
              ) : financials.isRefunded ? (
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-purple-100 border border-purple-300 text-purple-800 text-xs font-bold">
                  <span>রিফান্ডেড (Refunded)</span>
                </div>
              ) : financials.isPartiallyPaid ? (
                <div className="space-y-1">
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-[#dc2626] text-white text-xs font-bold">
                    <Clock className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                    <span>আংশিক পরিশোধিত (Partially Paid)</span>
                  </div>
                  <p className="text-[11px] font-semibold text-[#b91c1c] tabular-nums">
                    ডেলিভারির সময় বাকি {formatTk(financials.totalDue)} পরিশোধযোগ্য
                  </p>
                </div>
              ) : (
                <div className="space-y-1">
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-[#dc2626] text-white text-xs font-bold">
                    <Clock className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                    <span>বকেয়া (Unpaid / COD)</span>
                  </div>
                  <p className="text-[11px] font-semibold text-[#b91c1c] tabular-nums">
                    ডেলিভারির সময় {formatTk(financials.totalDue)} পরিশোধযোগ্য
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* ===================================================================== */}
        {/* 6. IMPORTANT NOTE, SUPPORT INFO & THANK YOU SECTION                   */}
        {/* ===================================================================== */}
        <div className="inv-bottom-grid grid grid-cols-1 md:grid-cols-12 gap-4 items-center pt-1 pb-2">
          {/* Left: Important Note & Customer Support */}
          <div className="inv-bottom-note md:col-span-7 rounded-xl border border-zinc-200 bg-zinc-50 p-3.5 space-y-2">
            <div className="flex items-center gap-2 text-[#104b98] font-bold text-xs sm:text-sm">
              <div className="w-5 h-5 rounded-[6px] bg-[#104b98] text-white flex items-center justify-center shrink-0">
                <Info className="w-3.5 h-3.5" strokeWidth={1.5} />
              </div>
              <span>বিশেষ দ্রষ্টব্য ও কাস্টমার সাপোর্ট:</span>
            </div>
            <ul className="space-y-1 text-[11px] sm:text-xs text-zinc-700 font-medium">
              <li className="flex items-start gap-1.5">
                <Check className="w-3.5 h-3.5 text-[#059669] shrink-0 mt-0.5" strokeWidth={2} />
                <span>ডেলিভারি ম্যানের উপস্থিতিতে অর্ডারের তথ্য ও পণ্য সঠিকভাবে যাচাই করে নিন।</span>
              </li>
              <li className="flex items-start gap-1.5">
                <Check className="w-3.5 h-3.5 text-[#059669] shrink-0 mt-0.5" strokeWidth={2} />
                <span className="break-words tabular-nums">
                  সাপোর্ট ও যেকোনো প্রয়োজনে যোগাযোগ করুন: <strong className="text-[#104b98]">{supportContactLine}</strong>
                </span>
              </li>
              <li className="flex items-start gap-1.5">
                <Check className="w-3.5 h-3.5 text-[#059669] shrink-0 mt-0.5" strokeWidth={2} />
                <span>ধন্যবাদ, {shopTitle}-এর সাথে থাকার জন্য!</span>
              </li>
            </ul>
          </div>

          {/* Right: Thank You & Shop Branding */}
          <div className="inv-bottom-thanks md:col-span-5 flex flex-col items-center justify-center text-center py-2 px-3">
            <span
              className="text-3xl sm:text-4xl font-bold italic text-[#104b98] tracking-tight block leading-none"
              style={{ fontFamily: "'Plus Jakarta Sans', Georgia, serif" }}
            >
              Thank You!
            </span>
            <p className="text-[11px] sm:text-xs font-bold text-zinc-900 mt-2 tracking-wide">
              — For Shopping With Us —
            </p>
            <p className="text-[11px] font-bold text-[#c2410c] mt-0.5 truncate max-w-full">
              {shopTitle}
            </p>
          </div>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* 7. BOTTOM NAVY FOOTER (RESELLER ONLY)                                 */}
      {/* ===================================================================== */}
      <div className="relative z-10 mt-2 border-t-2 border-[#c2410c]">
        <div className="bg-[#104b98] text-white px-4 py-2.5 sm:py-3 flex items-center justify-center gap-2 text-xs sm:text-sm font-bold tracking-wide">
          <ShoppingCart className="w-4 h-4 text-blue-200 shrink-0" strokeWidth={1.5} />
          <span className="truncate">
            {shopTitle} &bull; Shop Smart &bull; Shop Better
          </span>
        </div>
      </div>
    </div>
  );
}
