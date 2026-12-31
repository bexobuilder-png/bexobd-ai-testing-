import { supabase } from './supabase';

export interface CreateOrderPayload {
  order_number: string;
  total_items: number;
  product_subtotal: number;
  wholesale_subtotal?: number;
  delivery_charge: number;
  total_amount: number;
  customer_name: string;
  customer_phone: string;
  customer_email: string;
  delivery_district: string;
  delivery_area?: string;
  delivery_address: string;
  payment_method: string;
  payment_status: string;
  order_status: string;
  delivery_status: string;
  profit: number;
  notes?: string; idempotency_key?: string;
  advance_delivery_charge?: boolean;
}

export interface CreateOrderItemPayload {
  product_id?: string | null;
  product_name: string;
  product_image?: string;
  category_name?: string;
  subcategory_name?: string;
  quantity: number;
  unit_price: number;
  subtotal: number;
  wholesale_price: number;
  selling_price: number;
  profit: number;
}

export interface OrderTimelineEvent {
  id: string;
  time: string; // e.g. "26 November - 09:26 PM"
  date?: string;
  rawTime?: string;
  author: 'Seller' | 'Admin' | 'Courier' | string;
  text: string;
}

export interface OrderParsedMetadata {
  cleanAddress: string;
  customerComment: string;
  adminNote: string;
  courierNote: string;
  trackingUrl: string;
  timeline: OrderTimelineEvent[];
}

/**
 * Formats a date into BexoBD official timeline format: "26 November - 09:26 PM"
 */
export function formatBexoBDTimelineDate(dateOrIso?: string | Date | null): string {
  if (!dateOrIso) return '';
  const d = typeof dateOrIso === 'string' ? new Date(dateOrIso) : dateOrIso;
  if (isNaN(d.getTime())) return String(dateOrIso);

  const day = d.getDate().toString().padStart(2, '0');
  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];
  const month = monthNames[d.getMonth()];

  let hours = d.getHours();
  const minutes = d.getMinutes().toString().padStart(2, '0');
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12;
  hours = hours ? hours : 12; // '00' in 12hr clock is 12
  const strHours = hours.toString().padStart(2, '0');

  return `${day} ${month} - ${strHours}:${minutes} ${ampm}`;
}

/**
 * Serializes order notes, admin instructions, courier note, tracking URL, and timeline
 * into a single unified string stored reliably in the Supabase `notes` column.
 */
export function sanitizeOrderCustomerComment(raw?: string | null): string {
  let clean = String(raw || '').trim();
  // Strip duplicated "(নোট:" prefixes, repeated inner "(নোট:", or stray closing parentheses left by legacy parsers
  clean = clean.replace(/\s*\(\s*নোট:\s*/gi, ' ').trim();
  for (let i = 0; i < 6; i++) {
    const before = clean;
    clean = clean
      .replace(/^\(\s*নোট:\s*/i, '')
      .replace(/^নোট:\s*/i, '')
      .trim();
    if (clean.endsWith(')') && !clean.includes('(')) {
      clean = clean.slice(0, -1).trim();
    }
    if (clean.startsWith('(') && clean.endsWith(')')) {
      clean = clean.slice(1, -1).trim();
    }
    if (clean === before) break;
  }
  return clean.replace(/\)\s*$/g, (m) => (clean.includes('(') ? m : '')).trim();
}

export function serializeOrderNotes(params: {
  customerComment?: string | null;
  adminNote?: string | null;
  trackingUrl?: string | null;
  courierNote?: string | null;
  timeline?: OrderTimelineEvent[] | null;
}): string {
  const parts: string[] = [];

  const cleanComment = sanitizeOrderCustomerComment(params.customerComment);
  if (cleanComment) {
    parts.push(`(নোট: ${cleanComment})`);
  }

  const cleanAdmin = (params.adminNote || '').trim();
  if (cleanAdmin) {
    parts.push(`[অ্যাডমিন নোট: ${cleanAdmin}]`);
  }

  const cleanTracking = (params.trackingUrl || '').trim();
  if (cleanTracking) {
    parts.push(`[TRACKING_URL: ${cleanTracking}]`);
  }

  const cleanCourierNote = (params.courierNote || '').trim();
  if (cleanCourierNote) {
    parts.push(`[COURIER_NOTE: ${cleanCourierNote}]`);
  }

  if (params.timeline && Array.isArray(params.timeline) && params.timeline.length > 0) {
    try {
      const sanitized = params.timeline.map((item, idx) => ({
        id: item.id || `tl-${idx}-${Date.now()}`,
        time: item.time || formatBexoBDTimelineDate(new Date()),
        rawTime: item.rawTime || new Date().toISOString(),
        author: item.author || 'Admin',
        text: item.text || ''
      }));
      parts.push(`[TIMELINE: ${JSON.stringify(sanitized)}]`);
    } catch (e) {
      console.warn('Failed to stringify timeline:', e);
    }
  }

  return parts.join(' ').trim();
}

/**
 * Formats delivery address while preserving customer optional comments and admin notes
 * inside the verified `delivery_address` column in Supabase `orders`.
 */
export function formatOrderAddressWithNotes(
  cleanAddress: string,
  customerComment?: string | null,
  adminNote?: string | null
): string {
  let base = (cleanAddress || '')
    .replace(/\s*\(নোট:\s*[\s\S]*?\)\s*(?=\[|$)/g, ' ')
    .replace(/\s*\(নোট:\s*[^)]*\)\s*/g, ' ')
    .replace(/\s*\[অ্যাডমিন নোট:\s*[\s\S]*?\]\s*/g, ' ')
    .replace(/\s*\[TRACKING_URL:\s*[\s\S]*?\]\s*/g, ' ')
    .replace(/\s*\[COURIER_NOTE:\s*[\s\S]*?\]\s*/g, ' ')
    .replace(/\s*\[TIMELINE:\s*[\s\S]*?\]\s*/g, ' ')
    .replace(/\s*\)\s*$/, '')
    .trim();

  const cleanComment = sanitizeOrderCustomerComment(customerComment);
  const cleanAdmin = (adminNote || '').trim();

  if (cleanComment) {
    base = `${base} (নোট: ${cleanComment})`;
  }
  if (cleanAdmin) {
    base = `${base} [অ্যাডমিন নোট: ${cleanAdmin}]`;
  }
  return base.trim();
}

/**
 * Comprehensive parser for order address, notes, courier tracking URL,
 * courier notes, admin notes, and real-time server-side timeline history.
 */
export function parseOrderMetadata(
  rawAddress?: string | null,
  rawNotesColumn?: string | null,
  fallbackOrder?: any
): OrderParsedMetadata {
  const addr = rawAddress || '';
  const notes = rawNotesColumn || '';
  const combined = `${addr} ${notes}`.trim();

  // 1. Customer Comment (extract from notes column first, then address, never capturing across multiple "(নোট:" tags)
  let customerComment = '';
  const extractCommentFromSource = (source: string): string => {
    if (!source) return '';
    const simpleMatch = source.match(/\(নোট:\s*([^()[\]]+?)\)/);
    if (simpleMatch && simpleMatch[1]) {
      return sanitizeOrderCustomerComment(simpleMatch[1]);
    }
    const bracketBounded = source.match(/\(নোট:\s*([^[\]]*?)\)(?=\s*\[|$)/);
    if (bracketBounded && bracketBounded[1]) {
      const parts = bracketBounded[1]
        .split(/\)\s*\(নোট:\s*/i)
        .map((p) => sanitizeOrderCustomerComment(p))
        .filter(Boolean);
      return parts[0] || '';
    }
    return '';
  };
  customerComment = extractCommentFromSource(notes) || extractCommentFromSource(addr);

  // 2. Admin Note
  let adminNote = '';
  const adminMatch = combined.match(/\[অ্যাডমিন নোট:\s*([\s\S]*?)\]/);
  if (adminMatch && adminMatch[1]) {
    adminNote = adminMatch[1].trim();
  }

  // 3. Tracking URL
  let trackingUrl = '';
  const trackingMatch = combined.match(/\[TRACKING_URL:\s*([\s\S]*?)\]/);
  if (trackingMatch && trackingMatch[1]) {
    trackingUrl = trackingMatch[1].trim();
  } else if (fallbackOrder?.tracking_url) {
    trackingUrl = String(fallbackOrder.tracking_url).trim();
  } else if (fallbackOrder?.trackingId || fallbackOrder?.tracking_id) {
    const tid = String(fallbackOrder.trackingId || fallbackOrder.tracking_id).trim();
    if (tid.startsWith('http://') || tid.startsWith('https://')) {
      trackingUrl = tid;
    } else {
      trackingUrl = `https://steadfast.com.bd/t/${tid}`;
    }
  }

  // 4. Courier Note
  let courierNote = '';
  const courierMatch = combined.match(/\[COURIER_NOTE:\s*([\s\S]*?)\]/);
  if (courierMatch && courierMatch[1]) {
    courierNote = courierMatch[1].trim();
  }

  // 5. Timeline Events
  let timeline: OrderTimelineEvent[] = [];
  const timelineMatch = combined.match(/\[TIMELINE:\s*(\[[\s\S]*?\])\s*\]/);
  if (timelineMatch && timelineMatch[1]) {
    try {
      const parsed = JSON.parse(timelineMatch[1]);
      if (Array.isArray(parsed) && parsed.length > 0) {
        timeline = parsed.map((item, idx) => ({
          id: item.id || `tl-${idx}`,
          time: item.time || formatBexoBDTimelineDate(item.rawTime),
          rawTime: item.rawTime,
          author: item.author || 'Admin',
          text: item.text || ''
        }));
      }
    } catch (e) {
      console.warn('Failed to parse timeline JSON from notes:', e);
    }
  }

  // If no saved timeline in DB yet, synthesize real timeline from the order's actual DB fields
  if (timeline.length === 0) {
    const createdAt = fallbackOrder?.created_at || fallbackOrder?.rawCreatedAt;
    const updatedAt = fallbackOrder?.updated_at;
    const formattedCreated = formatBexoBDTimelineDate(createdAt || new Date());
    const formattedUpdated = formatBexoBDTimelineDate(updatedAt || createdAt || new Date());

    // Event 1: Initial placement by seller
    timeline.push({
      id: `tl-init-${fallbackOrder?.id || Date.now()}`,
      time: formattedCreated,
      rawTime: createdAt ? new Date(createdAt).toISOString() : new Date().toISOString(),
      author: 'Seller',
      text: 'অর্ডার প্লেস করা হয়েছে'
    });

    const statusNorm = String(fallbackOrder?.order_status || fallbackOrder?.status || '').toLowerCase();

    // Event 2: Admin note if specified
    if (adminNote) {
      timeline.push({
        id: `tl-admin-${fallbackOrder?.id || Date.now()}`,
        time: formattedUpdated,
        rawTime: updatedAt ? new Date(updatedAt).toISOString() : new Date().toISOString(),
        author: 'Admin',
        text: adminNote
      });
    } else if (statusNorm === 'processing' || statusNorm === 'shipped' || statusNorm === 'delivered') {
      timeline.push({
        id: `tl-admin-proc-${fallbackOrder?.id || Date.now()}`,
        time: formattedUpdated,
        rawTime: updatedAt ? new Date(updatedAt).toISOString() : new Date().toISOString(),
        author: 'Admin',
        text: 'অর্ডার টি অ্যাপ্রুভ করা হয়েছে, বুকিং করে দেয়া হবে।'
      });
    }

    // Event 3: Courier dispatch if shipped
    if (statusNorm === 'shipped' || statusNorm === 'delivered') {
      timeline.push({
        id: `tl-admin-shipped-${fallbackOrder?.id || Date.now()}`,
        time: formattedUpdated,
        rawTime: updatedAt ? new Date(updatedAt).toISOString() : new Date().toISOString(),
        author: 'Admin',
        text: 'প্রোডাক্ট টি প্যাকিং সম্পন্ন করে কুরিয়ারে পাঠানো হয়েছে।'
      });
    }

    // Event 4: Courier update if courier note present
    if (courierNote) {
      timeline.push({
        id: `tl-courier-${fallbackOrder?.id || Date.now()}`,
        time: formattedUpdated,
        rawTime: updatedAt ? new Date(updatedAt).toISOString() : new Date().toISOString(),
        author: 'Courier',
        text: courierNote
      });
    }

    // Event 5: Delivered completion
    if (statusNorm === 'delivered') {
      const custName = fallbackOrder?.customer_name || fallbackOrder?.customerName || 'কাস্টমার';
      const prof = fallbackOrder?.profit ?? fallbackOrder?.reseller_profit ?? fallbackOrder?.resellerProfit ?? 0;
      timeline.push({
        id: `tl-deliv-${fallbackOrder?.id || Date.now()}`,
        time: formattedUpdated,
        rawTime: updatedAt ? new Date(updatedAt).toISOString() : new Date().toISOString(),
        author: 'Admin',
        text: `${custName} - ডেলিভারি হয়েছে, অর্ডার প্রফিট ${prof} টাকা।`
      });
    }
  }

  // 6. Clean Address extraction
  let cleanAddress = addr
    .replace(/\s*\(নোট:\s*[\s\S]*?\)(?=\s*\[|$)/g, '')
    .replace(/\s*\(নোট:\s*[^)]*\)/g, '')
    .replace(/\s*\[অ্যাডমিন নোট:\s*[\s\S]*?\]/g, '')
    .replace(/\s*\[TRACKING_URL:\s*[\s\S]*?\]/g, '')
    .replace(/\s*\[COURIER_NOTE:\s*[\s\S]*?\]/g, '')
    .replace(/\s*\[TIMELINE:\s*[\s\S]*?\]/g, '')
    .replace(/\s*\)\s*$/, '')
    .trim();

  const district = fallbackOrder?.delivery_district || fallbackOrder?.district;
  const area = fallbackOrder?.delivery_area || fallbackOrder?.thana;
  if (district && area && cleanAddress.startsWith(`${district} > ${area} >`)) {
    const stripped = cleanAddress.slice(`${district} > ${area} >`.length).trim();
    if (stripped) cleanAddress = stripped;
  } else if (district && cleanAddress.startsWith(`${district} >`)) {
    const parts = cleanAddress.split('>').map(p => p.trim()).filter(Boolean);
    if (parts.length >= 3) {
      cleanAddress = parts.slice(2).join(', ');
    } else if (parts.length === 2) {
      cleanAddress = parts[1];
    }
  }

  return {
    cleanAddress,
    customerComment,
    adminNote,
    courierNote,
    trackingUrl,
    timeline
  };
}

/**
 * Legacy wrapper for backward compatibility with existing components
 */
export function parseOrderAddressAndNotes(
  rawAddress?: string | null,
  rawNotesColumn?: string | null,
  district?: string | null,
  area?: string | null
): {
  cleanAddress: string;
  customerComment: string;
  adminNote: string;
} {
  const meta = parseOrderMetadata(rawAddress, rawNotesColumn, {
    delivery_district: district,
    delivery_area: area
  });
  return {
    cleanAddress: meta.cleanAddress,
    customerComment: meta.customerComment,
    adminNote: meta.adminNote
  };
}

const COMMON_SIZE_TOKENS = new Set([
  'xs', 's', 'm', 'l', 'xl', 'xxl', '2xl', '3xl', '4xl', 'free size', 'free', 'default'
]);

function isLikelySizeToken(val: string): boolean {
  const norm = val.trim().toLowerCase();
  if (!norm) return false;
  if (COMMON_SIZE_TOKENS.has(norm)) return true;
  if (/^(xs|s|m|l|xl|xxl|2xl|3xl|4xl)\b/i.test(norm) && norm.includes('chest')) return true;
  return false;
}

/**
 * Parses size, color, and product code saved in `order_items` and enriches with real `products` record from DB.
 */
export function parseItemVariantDetails(
  categoryName?: string | null,
  subcategoryName?: string | null,
  dbProduct?: {
    code?: string | null;
    sizes?: string[] | null;
    colors?: string[] | null;
    unit?: string | null;
  } | null
): {
  size: string;
  color: string;
  code: string;
  variantLabel: string;
} {
  const rawCat = (categoryName || '').trim();
  const rawSub = (subcategoryName || '').trim();

  let size = '';
  let color = '';
  let code = '';

  if (rawCat) {
    const sizeMatch = rawCat.match(/সাইজ:\s*([^|]+)/);
    const colorMatch = rawCat.match(/কালার:\s*([^|]+)/);
    if (sizeMatch && sizeMatch[1]) size = sizeMatch[1].trim();
    if (colorMatch && colorMatch[1]) color = colorMatch[1].trim();

    if (!size && !color && rawCat.toLowerCase() !== 'general' && rawCat.toLowerCase() !== 'default') {
      if (isLikelySizeToken(rawCat)) {
        size = rawCat;
      }
    }
  }

  // Handle subcategory_name: in newer orders it holds product code, in older orders it held size (e.g. 'M', 'XL')
  if (rawSub && rawSub.toLowerCase() !== 'default' && rawSub.toLowerCase() !== 'general') {
    if (isLikelySizeToken(rawSub)) {
      if (!size) size = rawSub;
    } else if (rawSub !== '32040' && rawSub !== 'PRD-32040') {
      code = rawSub;
    }
  }

  // Always prefer authoritative product code from the `products` table in Supabase when available
  if (dbProduct?.code && String(dbProduct.code).trim()) {
    code = String(dbProduct.code).trim();
  }

  // Clean out placeholder values
  if (size.toLowerCase() === 'default' || size.toLowerCase() === 'general') {
    size = '';
  }
  if (color.toLowerCase() === 'default' || color.toLowerCase() === 'general') {
    color = '';
  }

  // Enrich from real database product record if color or size wasn't explicitly stored on an older order item
  if (!color && dbProduct?.colors && Array.isArray(dbProduct.colors) && dbProduct.colors.length > 0) {
    const firstValidColor = dbProduct.colors.find(c => c && c.toLowerCase() !== 'default');
    if (firstValidColor) color = firstValidColor;
  }
  if (!size && dbProduct?.sizes && Array.isArray(dbProduct.sizes) && dbProduct.sizes.length === 1) {
    const onlySize = dbProduct.sizes[0];
    if (onlySize && onlySize.toLowerCase() !== 'default') size = onlySize;
  }

  const labelParts: string[] = [];
  if (color) labelParts.push(`কালার: ${color}`);
  if (size) labelParts.push(`সাইজ: ${size}`);

  return {
    size,
    color,
    code,
    variantLabel: labelParts.join(' | ')
  };
}

/**
 * Determines from database fields whether the order's delivery charge was paid in advance.
 */
export function isOrderAdvanceDeliveryPaid(order: {
  payment_status?: string | null;
  payment_method?: string | null;
  advance_delivery_charge?: boolean | null;
  advancePaid?: boolean | null;
}): boolean {
  if (!order) return false;
  if (order.advancePaid === true || order.advance_delivery_charge === true) return true;
  const ps = (order.payment_status || '').toLowerCase();
  const pm = (order.payment_method || '').toLowerCase();
  return (
    ps === 'delivery charge paid' ||
    ps === 'paid' ||
    ps.includes('delivery charge paid') ||
    ps.includes('advance') ||
    pm.includes('advance')
  );
}

export interface CreateSecureOrderResult {
  orderId: string;
  order_number: string;
  duplicate?: boolean;
  total_items?: number;
  product_subtotal?: number;
  wholesale_subtotal?: number;
  delivery_charge?: number;
  total_amount?: number;
  profit?: number;
}

export async function createSecureOrder(
  orderPayload: CreateOrderPayload,
  itemsPayload: CreateOrderItemPayload[]
): Promise<CreateSecureOrderResult> {
  // 1. Verify authenticated user
  const { data: authData, error: authErr } = await supabase.auth.getUser();
  if (authErr || !authData?.user) {
    throw new Error('Authentication required to create an order. Please log in.');
  }

  // 2. Validate line items before hitting RPC
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!Array.isArray(itemsPayload) || itemsPayload.length === 0) {
    throw new Error('অর্ডারে অন্তত একটি প্রোডাক্ট থাকা আবশ্যক।');
  }
  const rpcItems = itemsPayload.map((item) => {
    const productId = String(item.product_id || '').trim();
    if (!productId || !uuidRegex.test(productId)) {
      throw new Error(`সঠিক প্রোডাক্ট আইডি পাওয়া যায়নি (${item.product_name || 'Product'})। অনুগ্রহ করে প্রোডাক্ট পেজ থেকে পুনরায় অর্ডার করুন।`);
    }
    const qty = Number(item.quantity);
    if (!Number.isInteger(qty) || qty < 1 || qty > 1000) {
      throw new Error(`প্রোডাক্টের পরিমাণ সঠিক নয় (${item.product_name || 'Product'})।`);
    }
    const sellingPrice = Number(item.selling_price ?? item.unit_price);
    if (!Number.isFinite(sellingPrice) || sellingPrice <= 0) {
      throw new Error(`বিক্রয়মূল্য সঠিক নয় (${item.product_name || 'Product'})।`);
    }
    if (Number(item.wholesale_price) > 0 && sellingPrice < Number(item.wholesale_price)) {
      throw new Error(`বিক্রয়মূল্য পাইকারি মূল্যের কম হতে পারবে না (${item.product_name || 'Product'})।`);
    }
    return {
      product_id: productId,
      product_name: item.product_name,
      category_name: item.category_name || null,
      subcategory_name: item.subcategory_name || null,
      quantity: qty,
      selling_price: Math.round(sellingPrice * 100) / 100,
    };
  });

  // 3. Preserve customer notes + initial Seller timeline inside dedicated notes column
  const parsed = parseOrderAddressAndNotes(
    orderPayload.delivery_address,
    orderPayload.notes,
    orderPayload.delivery_district,
    orderPayload.delivery_area
  );
  const cleanComment = sanitizeOrderCustomerComment(orderPayload.notes) || parsed.customerComment;
  const formattedAddress = formatOrderAddressWithNotes(
    parsed.cleanAddress || orderPayload.delivery_address,
    cleanComment,
    parsed.adminNote
  );

  const initialTimeline: OrderTimelineEvent[] = [
    {
      id: `tl-init-${Date.now()}`,
      time: formatBexoBDTimelineDate(new Date()),
      rawTime: new Date().toISOString(),
      author: 'Seller',
      text: 'অর্ডার প্লেস করা হয়েছে',
    },
  ];
  const serializedInitialNotes = serializeOrderNotes({
    customerComment: cleanComment,
    timeline: initialTimeline,
  });

  // 4. Stable idempotency key (caller should keep one key stable across retries of the same checkout)
  const idempotencyKey = (orderPayload.idempotency_key || orderPayload.order_number || '').trim();
  if (!idempotencyKey) {
    throw new Error('Idempotency key পাওয়া যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।');
  }

  // 5. Single atomic, idempotent server-side RPC (server computes wholesale, subtotal, delivery charge, totals, profit & statuses)
  const { data, error } = await supabase.rpc('create_order_secure', {
    p_idempotency_key: idempotencyKey,
    p_order_number: orderPayload.order_number,
    p_customer_name: orderPayload.customer_name,
    p_customer_phone: orderPayload.customer_phone,
    p_customer_email: (orderPayload.customer_email || '').trim(),
    p_delivery_district: orderPayload.delivery_district,
    p_delivery_area: orderPayload.delivery_area || '',
    p_delivery_address: formattedAddress,
    p_notes: serializedInitialNotes || null,
    p_items: rpcItems,
  });

  if (error || !data) {
    console.error('Order creation RPC failed:', error);
    throw new Error(error?.message || 'অর্ডার তৈরি করতে সমস্যা হয়েছে।');
  }

  const res = data as Record<string, any>;
  const orderId = String(res.order_id || '');
  const orderNumber = String(res.order_number || orderPayload.order_number);
  if (!orderId) {
    throw new Error('অর্ডার আইডি পাওয়া যায়নি। অনুগ্রহ করে অর্ডার লিস্ট যাচাই করুন।');
  }

  return {
    orderId,
    order_number: orderNumber,
    duplicate: Boolean(res.duplicate),
    total_items: Number(res.total_items ?? orderPayload.total_items),
    product_subtotal: Number(res.product_subtotal ?? orderPayload.product_subtotal),
    wholesale_subtotal: Number(res.wholesale_subtotal ?? 0),
    delivery_charge: Number(res.delivery_charge ?? orderPayload.delivery_charge),
    total_amount: Number(res.total_amount ?? orderPayload.total_amount),
    profit: Number(res.profit ?? 0),
  };
}
