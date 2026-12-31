export type ChartGranularity = 'day' | 'week' | 'month';

export type OrderStatusName = 'Delivered' | 'Shipped' | 'Processing' | 'Cancelled' | 'Pending';

export type OrderFlowRow = {
  id: string;
  order_number?: string | null;
  user_id?: string | null;
  customer_name?: string | null;
  total_amount?: number | string | null;
  order_status?: string | null;
  delivery_status?: string | null;
  created_at: string;
};

export type FlowProfile = {
  id: string;
  personal_name?: string | null;
  business_name?: string | null;
  email?: string | null;
  mobile_number?: string | null;
  district?: string | null;
  role?: string | null;
  account_status?: string | null;
  seller_code?: string | null;
  created_at?: string | null;
};

export type DatedFlowRow = {
  created_at?: string | null;
  status?: string | null;
};

export type FlowBucket = {
  key: string;
  label: string;
  compactLabel: string;
  fullLabel: string;
  startDate: string;
  count: number;
  amount: number;
  userCount: number;
};

export type ChartWindow = {
  granularity: ChartGranularity;
  range: number;
  current: FlowBucket[];
  previous: FlowBucket[];
  currentOrders: number;
  previousOrders: number;
  currentSales: number;
  previousSales: number;
  changePercent: number | null;
};

export type DashboardPeriodSummary = {
  granularity: ChartGranularity;
  range: number;
  currentOrders: number;
  previousOrders: number;
  currentSales: number;
  changePercent: number | null;
};

export type ResellerFlowRecord = {
  userId: string;
  name: string;
  legalName: string;
  businessName: string;
  email: string;
  phone: string;
  status: string;
  role: string;
  sellerCode: string;
  district: string;
  joinedAt: string | null;
  orderCount: number;
  deliveredCount: number;
  inProgressCount: number;
  pendingCount: number;
  cancelledCount: number;
  totalSales: number;
  averageOrderValue: number;
  activeDays: number;
  firstOrderAt: string | null;
  lastOrderAt: string | null;
  monthly: FlowBucket[];
  peakMonthCount: number;
  variant: 0 | 1 | 2 | 3;
  seed: number;
  recentOrders: OrderFlowRow[];
};

export const CHART_GRANULARITIES: ChartGranularity[] = ['day', 'week', 'month'];

export const GRANULARITY_LABEL: Record<ChartGranularity, string> = {
  day: 'Days',
  week: 'Weeks',
  month: 'Months',
};

export const GRANULARITY_RANGES: Record<ChartGranularity, number[]> = {
  day: [7, 14],
  week: [4, 8],
  month: [3, 6],
};

export const RANGE_SUFFIX: Record<ChartGranularity, string> = {
  day: 'D',
  week: 'W',
  month: 'M',
};

const amountFormatter = new Intl.NumberFormat('en-BD', { maximumFractionDigits: 0 });

export function formatFlowAmount(amount: number): string {
  const value = Number.isFinite(amount) ? amount : 0;
  return amountFormatter.format(value);
}

export function formatCompactAmount(amount: number): string {
  const value = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  const compact = (scaled: number, suffix: string) => `${scaled.toFixed(1).replace(/\.0$/, '')}${suffix}`;
  if (value >= 10_000_000) return compact(value / 10_000_000, 'Cr');
  if (value >= 100_000) return compact(value / 100_000, 'L');
  if (value >= 1_000) return compact(value / 1_000, 'K');
  return String(Math.round(value));
}

export function formatFlowDate(iso?: string | null, options?: Intl.DateTimeFormatOptions): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-US', options ?? { day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatFlowDateTime(iso?: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-US', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function statusName(status?: string | null): OrderStatusName {
  const value = String(status || '').toLowerCase();
  if (value.includes('deliver') || value.includes('complete')) return 'Delivered';
  if (value.includes('ship') || value.includes('transit')) return 'Shipped';
  if (value.includes('process') || value.includes('confirm')) return 'Processing';
  if (value.includes('cancel') || value.includes('return')) return 'Cancelled';
  return 'Pending';
}

export function hashString(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function startOfDay(date: Date): Date {
  const copy = new Date(date);
  copy.setHours(0, 0, 0, 0);
  return copy;
}

function addDays(date: Date, days: number): Date {
  const copy = new Date(date);
  copy.setDate(copy.getDate() + days);
  return copy;
}

function startOfWeek(date: Date): Date {
  const copy = startOfDay(date);
  copy.setDate(copy.getDate() - copy.getDay());
  return copy;
}

function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function monthKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function bucketKeyForDate(date: Date, granularity: ChartGranularity): string {
  if (granularity === 'day') return localDateKey(date);
  if (granularity === 'week') return localDateKey(startOfWeek(date));
  return monthKey(date);
}

function createBucket(start: Date, granularity: ChartGranularity): FlowBucket {
  if (granularity === 'day') {
    return {
      key: localDateKey(start),
      label: start.toLocaleDateString('en-US', { day: 'numeric', month: 'short' }),
      compactLabel: String(start.getDate()),
      fullLabel: start.toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }),
      startDate: localDateKey(start),
      count: 0,
      amount: 0,
      userCount: 0,
    };
  }

  if (granularity === 'week') {
    const label = start.toLocaleDateString('en-US', { day: 'numeric', month: 'short' });
    return {
      key: localDateKey(start),
      label,
      compactLabel: label,
      fullLabel: `Week of ${start.toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' })}`,
      startDate: localDateKey(start),
      count: 0,
      amount: 0,
      userCount: 0,
    };
  }

  return {
    key: monthKey(start),
    label: start.toLocaleDateString('en-US', { month: 'short' }),
    compactLabel: start.toLocaleDateString('en-US', { month: 'short' }),
    fullLabel: start.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
    startDate: localDateKey(start),
    count: 0,
    amount: 0,
    userCount: 0,
  };
}

function buildBuckets(
  granularity: ChartGranularity,
  count: number,
  offsetFromEnd: number,
  today: Date
): FlowBucket[] {
  const buckets: FlowBucket[] = [];
  for (let index = count - 1; index >= 0; index -= 1) {
    const shift = offsetFromEnd + index;
    let start: Date;
    if (granularity === 'day') {
      start = addDays(startOfDay(today), -shift);
    } else if (granularity === 'week') {
      start = addDays(startOfWeek(today), -7 * shift);
    } else {
      start = new Date(today.getFullYear(), today.getMonth() - shift, 1);
    }
    buckets.push(createBucket(start, granularity));
  }
  return buckets;
}

export function buildChartWindow(
  orders: OrderFlowRow[],
  granularity: ChartGranularity,
  range: number,
  today: Date = new Date()
): ChartWindow {
  const current = buildBuckets(granularity, range, 0, today);
  const previous = buildBuckets(granularity, range, range, today);
  const currentByKey = new Map(current.map((bucket) => [bucket.key, bucket]));
  const previousByKey = new Map(previous.map((bucket) => [bucket.key, bucket]));
  const userSets = new Map<string, Set<string>>();

  [...current, ...previous].forEach((bucket) => userSets.set(bucket.key, new Set<string>()));

  orders.forEach((order) => {
    const date = new Date(order.created_at);
    if (Number.isNaN(date.getTime())) return;
    const key = bucketKeyForDate(date, granularity);
    const bucket = currentByKey.get(key) || previousByKey.get(key);
    if (!bucket) return;
    bucket.count += 1;
    bucket.amount += Number(order.total_amount) || 0;
    if (order.user_id) userSets.get(key)?.add(order.user_id);
  });

  [...current, ...previous].forEach((bucket) => {
    bucket.userCount = userSets.get(bucket.key)?.size ?? 0;
  });

  const currentOrders = current.reduce((sum, bucket) => sum + bucket.count, 0);
  const previousOrders = previous.reduce((sum, bucket) => sum + bucket.count, 0);
  const currentSales = current.reduce((sum, bucket) => sum + bucket.amount, 0);
  const previousSales = previous.reduce((sum, bucket) => sum + bucket.amount, 0);
  const changePercent = previousOrders === 0
    ? null
    : Math.round(((currentOrders - previousOrders) / previousOrders) * 100);

  return {
    granularity,
    range,
    current,
    previous,
    currentOrders,
    previousOrders,
    currentSales,
    previousSales,
    changePercent,
  };
}

export function buildBucketCountSeries(
  rows: DatedFlowRow[],
  granularity: ChartGranularity,
  range: number,
  options?: { statusIncludes?: string; today?: Date }
): number[] {
  const buckets = buildBuckets(granularity, range, 0, options?.today ?? new Date());
  const indexByKey = new Map(buckets.map((bucket, index) => [bucket.key, index]));
  const series = buckets.map(() => 0);
  const statusFilter = options?.statusIncludes?.toLowerCase();

  rows.forEach((row) => {
    const date = new Date(row?.created_at || '');
    if (Number.isNaN(date.getTime())) return;
    const index = indexByKey.get(bucketKeyForDate(date, granularity));
    if (index === undefined) return;
    if (statusFilter && !String(row.status || '').toLowerCase().includes(statusFilter)) return;
    series[index] += 1;
  });

  return series;
}

export function smoothPath(points: Array<{ x: number; y: number }>): string {
  if (!points.length) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  return points.reduce((path, point, index) => {
    if (index === 0) return `M ${point.x} ${point.y}`;
    const previous = points[index - 1];
    const midpoint = (previous.x + point.x) / 2;
    return `${path} C ${midpoint} ${previous.y}, ${midpoint} ${point.y}, ${point.x} ${point.y}`;
  }, '');
}

export function buildSparkPath(values: number[], width = 76, height = 28): string {
  if (!values.length) return '';
  const max = Math.max(1, ...values);
  const padX = 4;
  const top = 5;
  const bottom = height - 4;
  const points = values.map((value, index) => ({
    x: values.length === 1 ? width / 2 : padX + (index / (values.length - 1)) * (width - padX * 2),
    y: bottom - (Math.max(0, value) / max) * (bottom - top),
  }));
  return smoothPath(points);
}

export function buildResellerFlowRecords(
  orders: OrderFlowRow[],
  profilesById: Record<string, FlowProfile>,
  today: Date = new Date()
): ResellerFlowRecord[] {
  const monthlyBuckets = buildBuckets('month', 12, 0, today);
  const monthIndexByKey = new Map(monthlyBuckets.map((bucket, index) => [bucket.key, index]));
  const groups = new Map<string, OrderFlowRow[]>();

  orders.forEach((order) => {
    const userId = String(order.user_id || '').trim();
    if (!userId) return;
    const date = new Date(order.created_at);
    if (Number.isNaN(date.getTime())) return;
    const list = groups.get(userId);
    if (list) list.push(order);
    else groups.set(userId, [order]);
  });

  const records: ResellerFlowRecord[] = [];

  groups.forEach((groupOrders, userId) => {
    const sortedOrders = [...groupOrders].sort(
      (left, right) => new Date(right.created_at).getTime() - new Date(left.created_at).getTime()
    );
    const profile = profilesById[userId];
    const monthlyCounts = monthlyBuckets.map(() => ({ count: 0, amount: 0 }));
    const activeDays = new Set<string>();
    let orderCount = 0;
    let totalSales = 0;
    let deliveredCount = 0;
    let inProgressCount = 0;
    let pendingCount = 0;
    let cancelledCount = 0;

    sortedOrders.forEach((order) => {
      const date = new Date(order.created_at);
      const amount = Math.max(0, Number(order.total_amount) || 0);
      orderCount += 1;
      totalSales += amount;
      activeDays.add(localDateKey(date));
      const monthIndex = monthIndexByKey.get(monthKey(date));
      if (monthIndex !== undefined) {
        monthlyCounts[monthIndex].count += 1;
        monthlyCounts[monthIndex].amount += amount;
      }
      const status = statusName(order.order_status || order.delivery_status);
      if (status === 'Delivered') deliveredCount += 1;
      else if (status === 'Cancelled') cancelledCount += 1;
      else if (status === 'Pending') pendingCount += 1;
      else inProgressCount += 1;
    });

    const monthly = monthlyBuckets.map((bucket, index) => ({
      ...bucket,
      count: monthlyCounts[index].count,
      amount: monthlyCounts[index].amount,
      userCount: monthlyCounts[index].count > 0 ? 1 : 0,
    }));

    const businessName = String(profile?.business_name || '').trim();
    const legalName = String(profile?.personal_name || '').trim();
    const email = String(profile?.email || '').trim();
    const emailName = email ? email.split('@')[0] : '';
    const fallbackName = `Reseller ${userId.slice(0, 6)}`;
    const name = businessName || legalName || emailName || fallbackName;
    const sellerCode = (String(profile?.seller_code || '').trim() || `BX-${userId.slice(0, 6)}`).toUpperCase();
    const hash = hashString(userId);
    const peakMonthCount = monthly.reduce((peak, bucket) => Math.max(peak, bucket.count), 0);
    const firstOrder = sortedOrders[sortedOrders.length - 1];
    const lastOrder = sortedOrders[0];

    records.push({
      userId,
      name,
      legalName,
      businessName,
      email,
      phone: String(profile?.mobile_number || '').trim(),
      status: String(profile?.account_status || 'active').trim().toLowerCase() || 'active',
      role: String(profile?.role || 'reseller').trim().toLowerCase() || 'reseller',
      sellerCode,
      district: String(profile?.district || '').trim(),
      joinedAt: profile?.created_at || null,
      orderCount,
      deliveredCount,
      inProgressCount,
      pendingCount,
      cancelledCount,
      totalSales,
      averageOrderValue: orderCount > 0 ? Math.round(totalSales / orderCount) : 0,
      activeDays: activeDays.size,
      firstOrderAt: firstOrder?.created_at || null,
      lastOrderAt: lastOrder?.created_at || null,
      monthly,
      peakMonthCount,
      variant: (hash % 4) as 0 | 1 | 2 | 3,
      seed: hashString(`${userId}:flow`),
      recentOrders: sortedOrders.slice(0, 5),
    });
  });

  return records
    .sort(
      (left, right) =>
        right.orderCount - left.orderCount ||
        right.totalSales - left.totalSales ||
        left.name.localeCompare(right.name)
    )
    .map((record, index) => ({
      ...record,
      variant: ((record.variant + index) % 4) as 0 | 1 | 2 | 3,
    }));
}
