import QRCode from 'qrcode';

export interface InvoiceFinancialSummary {
  productPrice: number;
  deliveryCharge: number;
  totalAmount: number;
  productAmountPaid: number;
  deliveryChargePaid: number;
  totalPaid: number;
  totalDue: number;
  isProductPaid: boolean;
  isDeliveryChargePaid: boolean;
  isFullyPaid: boolean;
  isPartiallyPaid: boolean;
  isRefunded: boolean;
  isFailed: boolean;
}

export interface InvoiceItemInput {
  id?: string;
  product_id?: string | null;
  code?: string;
  name: string;
  image?: string;
  customer_price: number;
  quantity: number;
  size?: string;
  color?: string;
  unit?: string;
}

export interface InvoiceOrderInput {
  id: string;
  orderNumber: string;
  userId?: string;
  resellerShopName?: string;
  resellerProviderName?: string;
  resellerLocation?: string;
  resellerDistrict?: string;
  resellerAddress?: string;
  resellerMobile?: string;
  resellerWhatsapp?: string;
  resellerEmail?: string;
  resellerAvatar?: string;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  cleanAddress?: string;
  district?: string;
  thana?: string;
  productName?: string;
  productImage?: string;
  quantity?: number;
  productSubtotal?: number;
  totalAmount?: number;
  sellingPrice?: number;
  deliveryCharge: number;
  status: 'pending' | 'processing' | 'shipped' | 'delivered' | 'returned' | 'cancelled' | string;
  paymentStatus: string;
  advancePaid?: boolean;
  notes?: string;
  createdAt?: string;
  rawCreatedAt?: string;
  paymentMethod?: string;
  verificationToken?: string;
  items?: InvoiceItemInput[];
}

/**
 * Generates a deterministic, permanently unique Invoice Number from the order.
 * Never regenerates a different number when the same order invoice is reopened.
 */
export function getDeterministicInvoiceNumber(
  orderNumber?: string | null,
  orderId?: string | null
): string {
  const cleanOrderNum = String(orderNumber || '').trim().replace(/^#/, '');
  if (cleanOrderNum) {
    return cleanOrderNum.toUpperCase().startsWith('INV-')
      ? cleanOrderNum.toUpperCase()
      : `INV-${cleanOrderNum}`;
  }
  const cleanId = String(orderId || '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 10).toUpperCase();
  return cleanId ? `INV-${cleanId}` : 'INV-ORDER';
}

/**
 * Strips invoice prefix back to the raw order_number for database lookup.
 */
export function extractOrderNumberFromInvoiceId(invoiceOrOrderId: string): string {
  const cleaned = String(invoiceOrOrderId || '').trim().replace(/^#/, '');
  if (cleaned.toUpperCase().startsWith('INV-')) {
    return cleaned.slice(4).trim();
  }
  return cleaned;
}

/**
 * Computes exact, consistent payment & due financials for an invoice.
 * Formulas:
 *   Total Amount = Product Price + Delivery Charge
 *   Total Paid   = Product Amount Paid + Delivery Charge Paid
 *   Total Due    = Total Amount - Total Paid
 */
export function computeInvoiceFinancials(
  order: Pick<
    InvoiceOrderInput,
    'items' | 'productSubtotal' | 'sellingPrice' | 'quantity' | 'deliveryCharge' | 'paymentStatus' | 'advancePaid'
  >,
  includeDeliveryCharge = true
): InvoiceFinancialSummary {
  const itemsSubtotal = Array.isArray(order.items) && order.items.length > 0
    ? order.items.reduce((sum, item) => {
        const price = Math.max(0, Number(item.customer_price) || 0);
        const qty = Math.max(1, Number(item.quantity) || 1);
        return sum + price * qty;
      }, 0)
    : 0;

  const fallbackSubtotal =
    Math.max(0, Number(order.productSubtotal) || 0) ||
    Math.max(0, (Number(order.sellingPrice) || 0) * Math.max(1, Number(order.quantity) || 1));

  const productPrice = itemsSubtotal > 0 ? itemsSubtotal : fallbackSubtotal;
  const deliveryCharge = includeDeliveryCharge ? Math.max(0, Number(order.deliveryCharge) || 0) : 0;
  const totalAmount = productPrice + deliveryCharge;

  const ps = String(order.paymentStatus || '').toLowerCase().trim();
  const isRefunded = ps === 'refunded';
  const isFailed = ps === 'failed';

  const isFullPaid = !isRefunded && !isFailed && (ps === 'paid' || ps === 'full paid' || ps === 'fully paid');
  const isProductPaid = isFullPaid || (!isRefunded && !isFailed && ps === 'product paid');
  const isDeliveryChargePaid =
    isFullPaid ||
    (!isRefunded &&
      !isFailed &&
      (ps === 'delivery charge paid' || ps.includes('delivery charge paid') || order.advancePaid === true));

  const productAmountPaid = isProductPaid ? productPrice : 0;
  const deliveryChargePaid = isDeliveryChargePaid ? deliveryCharge : 0;
  const totalPaid = Math.min(totalAmount, productAmountPaid + deliveryChargePaid);
  const totalDue = Math.max(0, totalAmount - totalPaid);

  const isFullyPaid =
    !isRefunded &&
    !isFailed &&
    totalDue === 0 &&
    isProductPaid &&
    (deliveryCharge === 0 || isDeliveryChargePaid);

  const isPartiallyPaid = !isFullyPaid && !isRefunded && !isFailed && totalPaid > 0 && totalDue > 0;

  return {
    productPrice,
    deliveryCharge,
    totalAmount,
    productAmountPaid,
    deliveryChargePaid,
    totalPaid,
    totalDue,
    isProductPaid,
    isDeliveryChargePaid,
    isFullyPaid,
    isPartiallyPaid,
    isRefunded,
    isFailed
  };
}

/**
 * Builds a clean verification URL containing the unique Invoice ID and unguessable verification token
 * (no sensitive customer PII, phone numbers, or payment credentials).
 */
export function getInvoiceVerificationUrl(invoiceNumber: string, verificationToken?: string): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://www.bexobd.online';
  const baseUrl = `${origin}/verify-invoice/${encodeURIComponent(invoiceNumber)}`;
  const cleanToken = String(verificationToken || '').trim();
  return cleanToken ? `${baseUrl}?token=${encodeURIComponent(cleanToken)}` : baseUrl;
}

/**
 * Generates a crisp high-resolution QR code Data URL for the invoice verification URL.
 */
export async function generateInvoiceQrDataUrl(verificationUrl: string): Promise<string> {
  return QRCode.toDataURL(verificationUrl, {
    width: 320,
    margin: 1,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#041f54',
      light: '#ffffff'
    }
  });
}

/**
 * Formats payment method cleanly for customer-facing invoice display without exposing internal wallet/trx tags.
 */
export function formatCustomerPaymentMethod(
  rawMethod?: string | null,
  financials?: InvoiceFinancialSummary
): string {
  const raw = String(rawMethod || '').trim();
  const lower = raw.toLowerCase();

  if (financials?.isFullyPaid) {
    if (lower.includes('bkash')) return 'bKash (Paid)';
    if (lower.includes('nagad')) return 'Nagad (Paid)';
    if (lower.includes('rocket')) return 'Rocket (Paid)';
    if (lower.includes('bank')) return 'Bank Transfer (Paid)';
    return 'Full Paid (Prepaid)';
  }

  if (!raw || lower.includes('cash on delivery') || lower.includes('wallet balance')) {
    if (financials?.isDeliveryChargePaid) {
      return 'Cash on Delivery (Delivery Paid)';
    }
    return 'Cash on Delivery';
  }

  // Strip any "(017... | TrxID: ...)" sensitive details if present
  const sanitized = raw.replace(/\s*\([^)]*TrxID:[^)]*\)/gi, '').replace(/\s*-\s*Advance Paid/gi, '').trim();
  return sanitized || 'Cash on Delivery';
}

export function formatInvoiceDate(rawIsoOrText?: string | null): string {
  if (!rawIsoOrText) return '-';
  const d = new Date(rawIsoOrText);
  if (Number.isNaN(d.getTime())) return String(rawIsoOrText);
  return d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });
}

export function getInvoiceOrderStatusMeta(status?: string | null): {
  labelBn: string;
  labelEn: string;
  badgeClass: string;
} {
  const s = String(status || 'pending').toLowerCase();
  if (s === 'delivered' || s === 'completed') {
    return {
      labelBn: 'ডেলিভারড',
      labelEn: 'Delivered',
      badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-300'
    };
  }
  if (s === 'shipped') {
    return {
      labelBn: 'শিপড',
      labelEn: 'Shipped',
      badgeClass: 'bg-cyan-50 text-cyan-700 border-cyan-300'
    };
  }
  if (s === 'processing' || s === 'confirmed') {
    return {
      labelBn: 'প্রসেসিং',
      labelEn: 'Processing',
      badgeClass: 'bg-blue-50 text-blue-700 border-blue-300'
    };
  }
  if (s === 'returned') {
    return {
      labelBn: 'রিটার্ন',
      labelEn: 'Returned',
      badgeClass: 'bg-purple-50 text-purple-700 border-purple-300'
    };
  }
  if (s === 'cancelled' || s === 'canceled') {
    return {
      labelBn: 'বাতিল',
      labelEn: 'Cancelled',
      badgeClass: 'bg-rose-50 text-rose-700 border-rose-300'
    };
  }
  return {
    labelBn: 'পেন্ডিং',
    labelEn: 'Pending',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-300'
  };
}
