import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import {
  AnimatePresence,
  MotionConfig,
  motion,
  useReducedMotion,
} from 'motion/react';
import {
  ArrowRight,
  BellRing,
  Boxes,
  Check,
  CircleDollarSign,
  Clock,
  Clock3,
  Download,
  PackageCheck,
  RefreshCw,
  Search,
  ShoppingBag,
  UserPlus,
  Wallet,
  X,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import ResellerFlowRecords from './ResellerFlowRecords';
import {
  CORBEL_BACK,
  CORBEL_EXPO,
  CORBEL_IN_OUT,
  CorbelCount,
  CorbelDelta,
  CorbelEqualiser,
  CorbelGauge,
  CorbelInfoDot,
  CorbelKpiTile,
  CorbelLand,
  CorbelMiniBars,
  CorbelMiniRing,
  CorbelSegmented,
  CorbelSpark,
} from '../ui/corbel-primitives';
import {
  buildBucketCountSeries,
  buildChartWindow,
  buildResellerFlowRecords,
  CHART_GRANULARITIES,
  GRANULARITY_LABEL,
  GRANULARITY_RANGES,
  RANGE_SUFFIX,
  type ChartGranularity,
  type DatedFlowRow,
  type FlowProfile,
  type OrderFlowRow,
} from '../../lib/userFlow';
import { classifyAdminOrderBucket } from '../../lib/productScopeFilter';
import '../../styles/admin-dashboard.css';
import { GlassButton } from '@/components/liquid-glass';

type OrderStatusSummary = {
  all: number;
  pending: number;
  processing: number;
  shipped: number;
  delivered: number;
  cancelled: number;
  returned: number;
};

type DashboardOrder = {
  id: string;
  order_number: string;
  user_id?: string | null;
  customer_name: string;
  total_amount: number;
  order_status: string;
  delivery_status: string;
  created_at: string;
};

type Props = {
  stats: { total: number; active: number; suspended: number; banned: number };
  withdrawalStats: { pendingCount: number; pendingAmount: number; completedCount: number };
  addBalanceStats: { pendingCount: number; pendingAmount: number };
  orderCounts: OrderStatusSummary;
  recentOrders: DashboardOrder[];
  newUsers: FlowProfile[];
  profilesById: Record<string, FlowProfile>;
  withdrawalActivity: DatedFlowRow[];
  ticketActivity: DatedFlowRow[];
  openTicketsCount: number;
  totalProductsCount: number;
  loading: boolean;
  error: string | null;
  loadStats: (forceRefresh?: boolean) => Promise<void>;
  onExport: () => void;
};

const formatNumber = (amount: number) =>
  new Intl.NumberFormat('en-BD', { maximumFractionDigits: 0 }).format(Math.round(amount));

const formatMoney = (amount: number) => `৳${formatNumber(amount)}`;

function statusName(status: string, deliveryStatus?: string | null) {
  const bucket = classifyAdminOrderBucket(status, deliveryStatus);
  if (bucket === 'delivered') return 'Delivered';
  if (bucket === 'shipped') return 'Shipped';
  if (bucket === 'processing') return 'Processing';
  if (bucket === 'returned') return 'Returned';
  if (bucket === 'cancelled') return 'Cancelled';
  return 'Pending';
}

const HEAT_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const HEAT_DAYPARTS = ['12 AM – 8 AM', '8 AM – 12 PM', '12 PM – 4 PM', '4 PM – 12 AM'];
const HEAT_SHORT = ['12–8a', '8a–12p', '12–4p', '4p–12a'];

function fillY(v: number, max: number) {
  return (1 - Math.min(1, max > 0 ? v / max : 0)) * 100;
}

export default function AdminDashboardCanvas({
  stats,
  withdrawalStats,
  addBalanceStats,
  orderCounts,
  recentOrders,
  newUsers,
  profilesById,
  withdrawalActivity,
  ticketActivity,
  openTicketsCount,
  totalProductsCount,
  loading,
  error,
  loadStats,
  onExport,
}: Props) {
  const reduce = useReducedMotion();
  const [granularity, setGranularity] = useState<ChartGranularity>('day');
  const [range, setRange] = useState<number>(GRANULARITY_RANGES.day[0]);
  const [pinnedIdx, setPinnedIdx] = useState<number | null>(null);
  const [shownIdx, setShownIdx] = useState<number>(0);
  const [capKey, setCapKey] = useState(0);
  const [exported, setExported] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [donutFocus, setDonutFocus] = useState(-1);
  const [hotCell, setHotCell] = useState<{ r: number; c: number; x: number; y: number } | null>(null);

  const previousFocus = useRef<HTMLElement | null>(null);
  const searchInput = useRef<HTMLInputElement | null>(null);
  const searchTrigger = useRef<HTMLButtonElement | null>(null);
  const colsRef = useRef<HTMLDivElement>(null);
  const heatCardRef = useRef<HTMLDivElement>(null);
  const plotRef = useRef<HTMLDivElement>(null);
  const [plotHeight, setPlotHeight] = useState(232);

  useEffect(() => {
    const el = plotRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      if (entry && entry.contentRect.height > 0) setPlotHeight(entry.contentRect.height);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const chartWindow = useMemo(
    () => buildChartWindow(recentOrders, granularity, range),
    [recentOrders, granularity, range]
  );

  const newUserRows = useMemo<OrderFlowRow[]>(
    () =>
      newUsers
        .filter((profile) => Boolean(profile?.id && profile.created_at))
        .map((profile) => ({
          id: profile.id,
          user_id: profile.id,
          created_at: profile.created_at as string,
          total_amount: 0,
        })),
    [newUsers]
  );

  const newUserWindow = useMemo(
    () => buildChartWindow(newUserRows, granularity, range),
    [newUserRows, granularity, range]
  );

  const currentBuckets = chartWindow.current;
  const newUserBuckets = newUserWindow.current;
  const currentTotal = chartWindow.currentOrders;
  const delta = chartWindow.changePercent;
  const newUsersCurrent = newUserWindow.currentOrders;
  const newUsersDelta = newUserWindow.changePercent;
  const activeBarCount = Math.max(1, currentBuckets.length);

  // Keep active lens index within range and defaulting to latest bucket
  useEffect(() => {
    const fallbackIdx = Math.max(0, currentBuckets.length - 1);
    setPinnedIdx(fallbackIdx);
    setShownIdx(fallbackIdx);
  }, [granularity, range, currentBuckets.length]);

  const safeShownIdx = Math.max(0, Math.min(activeBarCount - 1, shownIdx));
  const safePinnedIdx = pinnedIdx === null ? safeShownIdx : Math.max(0, Math.min(activeBarCount - 1, pinnedIdx));

  const maxBarValue = useMemo(
    () => Math.max(4, ...currentBuckets.map((b) => b.count)),
    [currentBuckets]
  );
  const avgOrders = useMemo(
    () => currentBuckets.reduce((sum, b) => sum + b.count, 0) / activeBarCount,
    [currentBuckets, activeBarCount]
  );
  const totalPeriodSales = useMemo(
    () => currentBuckets.reduce((sum, b) => sum + b.amount, 0),
    [currentBuckets]
  );

  const activeBucket = currentBuckets[safeShownIdx];
  const activeNewUsers = newUserBuckets[safeShownIdx]?.count ?? 0;
  const barTop = (plotHeight * fillY(activeBucket?.count ?? 0, maxBarValue)) / 100;
  const tipY = Math.max(-8, barTop - 102);

  // Spark/bar/equaliser series derived strictly from real records
  const orderSeries = useMemo(() => buildBucketCountSeries(recentOrders, 'week', 7), [recentOrders]);
  const newUserSeries = useMemo(() => buildBucketCountSeries(newUsers, 'week', 7), [newUsers]);
  const withdrawalSeries = useMemo(
    () => buildBucketCountSeries(withdrawalActivity, 'week', 7),
    [withdrawalActivity]
  );
  const ticketSeries = useMemo(() => buildBucketCountSeries(ticketActivity, 'week', 7), [ticketActivity]);
  const flowRecords = useMemo(
    () => buildResellerFlowRecords(recentOrders, profilesById),
    [recentOrders, profilesById]
  );

  // Real order activity heatmap by weekday x daypart
  const heatGrid = useMemo(() => {
    const grid = Array.from({ length: 4 }, () => Array(7).fill(0));
    for (const order of recentOrders) {
      if (!order.created_at) continue;
      const dt = new Date(order.created_at);
      if (Number.isNaN(dt.getTime())) continue;
      const dayIdx = (dt.getDay() + 6) % 7; // Mon=0 .. Sun=6
      const hr = dt.getHours();
      const partIdx = hr < 8 ? 0 : hr < 12 ? 1 : hr < 16 ? 2 : 3;
      grid[partIdx][dayIdx] += 1;
    }
    return grid;
  }, [recentOrders]);

  const heatMax = useMemo(() => Math.max(0, ...heatGrid.flat()), [heatGrid]);
  const heatLevel = (v: number) => (v <= 0 || heatMax === 0 ? 0 : Math.max(1, Math.ceil((v / heatMax) * 4)));
  const busiestSlot = useMemo(() => {
    let best = { v: 0, r: 0, c: 0 };
    heatGrid.forEach((row, r) =>
      row.forEach((v, c) => {
        if (v > best.v) best = { v, r, c };
      })
    );
    return best;
  }, [heatGrid]);

  // Real Order Status Donut breakdown (exhaustive across all 6 mutually-exclusive buckets)
  const donutParts = useMemo(
    () => [
      { label: 'Delivered', value: orderCounts.delivered, color: 'var(--cb-c3)' },
      { label: 'Shipped', value: orderCounts.shipped, color: 'var(--cb-c1)' },
      { label: 'Processing', value: orderCounts.processing, color: 'var(--cb-c2)' },
      { label: 'Pending', value: orderCounts.pending, color: 'var(--cb-c5)' },
      { label: 'Cancelled', value: orderCounts.cancelled, color: 'var(--cb-c4)' },
      { label: 'Returned', value: orderCounts.returned, color: '#ec4899' },
    ],
    [orderCounts]
  );

  const donutTotal = useMemo(
    () => donutParts.reduce((s, p) => s + p.value, 0),
    [donutParts]
  );

  const donutSegs = useMemo(() => {
    if (donutTotal <= 0) return [];
    let acc = 0;
    return donutParts.map((p) => {
      const len = (p.value / donutTotal) * 100;
      const seg = { ...p, start: acc, len };
      acc += len;
      return seg;
    });
  }, [donutParts, donutTotal]);

  const dominantDonutIdx = useMemo(() => {
    if (donutTotal <= 0) return 0;
    return donutParts.reduce((best, p, i) => (p.value > donutParts[best].value ? i : best), 0);
  }, [donutParts, donutTotal]);

  const activeDonutIdx = donutFocus < 0 ? dominantDonutIdx : donutFocus;
  const activeDonutPart = donutParts[activeDonutIdx];

  // Real operations score computed from order pipeline (excluding cancelled/returned)
  const opsScore = useMemo(() => {
    const activeTotal = Math.max(0, orderCounts.all - orderCounts.cancelled - orderCounts.returned);
    if (activeTotal === 0) return 0;
    const weighted =
      orderCounts.delivered * 1 +
      orderCounts.shipped * 0.85 +
      orderCounts.processing * 0.65 +
      orderCounts.pending * 0.3;
    return Math.round(Math.max(0, Math.min(100, (weighted / activeTotal) * 100)));
  }, [orderCounts]);

  const opsNote = useMemo(() => {
    if (orderCounts.all === 0) {
      return {
        title: 'Waiting for orders',
        desc: 'No orders recorded in the current pipeline yet.',
      };
    }
    if (opsScore >= 75) {
      return {
        title: 'Strong fulfillment pace',
        desc: `${formatNumber(orderCounts.delivered)} delivered and ${formatNumber(orderCounts.shipped)} in transit across your pipeline.`,
      };
    }
    if (opsScore >= 50) {
      return {
        title: 'Pipeline moving steadily',
        desc: `${formatNumber(orderCounts.pending)} pending and ${formatNumber(orderCounts.processing)} processing orders need follow-up.`,
      };
    }
    return {
      title: 'Attention needed in queue',
      desc: `${formatNumber(orderCounts.pending)} orders are waiting confirmation right now.`,
    };
  }, [orderCounts, opsScore]);

  const payoutCompletionShare = useMemo(() => {
    const total = withdrawalStats.completedCount + withdrawalStats.pendingCount;
    return total > 0 ? withdrawalStats.completedCount / total : 0;
  }, [withdrawalStats]);

  const totalQueueCount = orderCounts.pending + withdrawalStats.pendingCount + addBalanceStats.pendingCount;

  const nearestBar = (clientX: number) => {
    const box = colsRef.current?.getBoundingClientRect();
    if (!box || !box.width) return safeShownIdx;
    return Math.max(0, Math.min(activeBarCount - 1, Math.floor(((clientX - box.left) / box.width) * activeBarCount)));
  };

  const handleBarKey = (idx: number) => (e: ReactKeyboardEvent<HTMLButtonElement>) => {
    const next =
      e.key === 'ArrowRight'
        ? idx + 1
        : e.key === 'ArrowLeft'
          ? idx - 1
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? activeBarCount - 1
              : -1;
    if (next < 0 || next >= activeBarCount) return;
    e.preventDefault();
    setPinnedIdx(next);
    setShownIdx(next);
    colsRef.current?.querySelectorAll('button')[next]?.focus();
  };

  const changeGranularity = (next: ChartGranularity) => {
    setGranularity(next);
    setRange(GRANULARITY_RANGES[next][0]);
  };

  const handleExportClick = () => {
    onExport();
    setExported(true);
    window.setTimeout(() => setExported(false), 1600);
  };

  const showHeatTooltip = (r: number, c: number, el: HTMLElement) => {
    const card = heatCardRef.current?.getBoundingClientRect();
    const rc = el.getBoundingClientRect();
    if (!card) return;
    setHotCell({ r, c, x: rc.left - card.left + rc.width / 2, y: rc.top - card.top });
  };

  const openSearch = useCallback(() => {
    previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setSearchOpen(true);
  }, []);

  useEffect(() => {
    const handleShortcut = (event: globalThis.KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        openSearch();
      } else if (event.key === 'Escape') {
        setSearchOpen(false);
      }
    };
    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, [openSearch]);

  useEffect(() => {
    if (!searchOpen) {
      previousFocus.current?.focus();
      return;
    }
    searchInput.current?.focus();
  }, [searchOpen]);

  const searchPages = [
    { title: 'Dashboard overview', category: 'Workspace', route: '/admin' },
    { title: 'Order management', category: 'Sales', route: '/admin/orders' },
    { title: 'Reseller accounts', category: 'People', route: '/admin/users' },
    { title: 'Product catalog', category: 'Catalog', route: '/admin/products' },
    { title: 'Withdrawals and payouts', category: 'Finance', route: '/admin/withdrawals' },
    { title: 'Balance requests', category: 'Finance', route: '/admin/add-balance' },
    { title: 'Support tickets', category: 'Support', route: '/admin/support' },
    { title: 'Payment methods', category: 'Settings', route: '/admin/payment-methods' },
  ];
  const normalizedSearch = searchTerm.trim().toLowerCase();
  const searchResults = [
    ...searchPages.filter(
      (item) => !normalizedSearch || `${item.title} ${item.category}`.toLowerCase().includes(normalizedSearch)
    ),
    ...recentOrders
      .filter(
        (order) =>
          normalizedSearch &&
          `${order.order_number} ${order.customer_name}`.toLowerCase().includes(normalizedSearch)
      )
      .slice(0, 5)
      .map((order) => ({
        title: `Order #${order.order_number || order.id.slice(0, 7)}`,
        category: order.customer_name || 'Order',
        route: `/admin/orders?order=${encodeURIComponent(order.order_number || order.id)}`,
      })),
    ...flowRecords
      .filter(
        (record) =>
          normalizedSearch &&
          `${record.name} ${record.legalName} ${record.sellerCode} ${record.email} ${record.phone}`
            .toLowerCase()
            .includes(normalizedSearch)
      )
      .slice(0, 4)
      .map((record) => ({
        title: record.name,
        category: `Reseller · ${record.sellerCode}`,
        route: `/admin/users?user=${encodeURIComponent(record.userId)}`,
      })),
  ].slice(0, normalizedSearch ? 10 : 6);

  const glide = reduce ? { duration: 0 } : { duration: 0.5, ease: CORBEL_EXPO };
  const todayLabel = new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  const rangeUnit = granularity === 'day' ? 'days' : granularity === 'week' ? 'weeks' : 'months';

  return (
    <MotionConfig reducedMotion="user">
      <div className="bexo-desk flex flex-col gap-4 pb-8">
        {/* Corbel Top Action Bar */}
        <motion.div
          className="flex flex-wrap items-center justify-between gap-3"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: CORBEL_EXPO }}
        >
          <div className="min-w-0">
            <h1 className="text-[28px] font-semibold tracking-[-0.03em] leading-tight">Sales Analytics</h1>
            <p className="cb-faint flex items-center gap-1.5 text-[12.5px] mt-1">
              <Clock size={14} aria-hidden="true" />
              <span>{todayLabel} · Live BexoBD operations</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 max-sm:w-full">
            <GlassButton
              ref={searchTrigger}
              type="button"
              onClick={openSearch}
              className="cb-btn max-sm:flex-1"
              aria-label="Search pages and orders"
             tint={0.5}>
              <Search size={15} aria-hidden="true" />
              <span>Search</span>
              <kbd className="hidden md:inline-block ml-1 rounded-md border border-[var(--cb-line-2)] bg-[var(--cb-well)] px-1.5 py-0.5 text-[10px] font-semibold cb-faint">
                Ctrl K
              </kbd>
            </GlassButton>

            <GlassButton
              type="button"
              onClick={() => void loadStats(true)}
              disabled={loading}
              className="cb-btn"
              title="Refresh data"
             tint={0.5}>
              <RefreshCw size={15} className={loading ? 'bexo-spinning' : ''} aria-hidden="true" />
              <span className="hidden sm:inline">Refresh</span>
            </GlassButton>

            <Link to="/admin/orders" className="cb-btn">
              <ShoppingBag size={15} aria-hidden="true" />
              <span>Open orders</span>
            </Link>

            <GlassButton
              type="button"
              onClick={handleExportClick}
              className="cb-btn cb-btn-ink"
             tint={0.5}>
              <motion.span
                key={String(exported)}
                initial={{ scale: 0.72 }}
                animate={{ scale: 1 }}
                transition={{ duration: 0.45, ease: CORBEL_BACK }}
                className="inline-flex"
              >
                {exported ? <Check size={15} aria-hidden="true" /> : <Download size={15} aria-hidden="true" />}
              </motion.span>
              <span>{exported ? 'Exported' : 'Export'}</span>
            </GlassButton>
          </div>
        </motion.div>

        {error && (
          <div className="bexo-desk-error" role="alert">
            <span>{error}</span>
            <GlassButton type="button" onClick={() => void loadStats(true)} tint={0.5}>Try again</GlassButton>
          </div>
        )}

        {/* Row 1: 4 Corbel solid KPI Tiles */}
        <section aria-label="Key figures" className="grid grid-cols-2 gap-4 max-sm:gap-2.5 xl:grid-cols-4">
          <CorbelKpiTile
            i={0}
            tone="sky"
            label="Active resellers"
            tip="Currently active reseller accounts across BexoBD."
            loading={loading}
            valueDisplay={<CorbelCount value={stats.active} format={formatNumber} delay={0.18} />}
            delta={<CorbelDelta value={newUsersDelta} neutralLabel={`${formatNumber(newUsersCurrent)} new`} />}
            meta={`${formatNumber(stats.total)} total`}
            to="/admin/users"
            footerLabel="Manage resellers"
          >
            <CorbelMiniBars values={newUserSeries.slice(-4)} delay={0.28} />
          </CorbelKpiTile>

          <CorbelKpiTile
            i={1}
            tone="mint"
            label="Orders in pipeline"
            tip="Total orders tracked across all order statuses."
            loading={loading}
            valueDisplay={<CorbelCount value={orderCounts.all} format={formatNumber} delay={0.22} />}
            delta={<CorbelDelta value={delta} neutralLabel={`${formatNumber(currentTotal)} in view`} />}
            meta={`${formatNumber(orderCounts.pending)} pending`}
            to="/admin/orders"
            footerLabel="See orders"
          >
            <CorbelSpark values={orderSeries} delay={0.32} />
          </CorbelKpiTile>

          <CorbelKpiTile
            i={2}
            tone="lemon"
            label="Pending withdrawals"
            tip="Total amount currently waiting for payout approval."
            loading={loading}
            valueDisplay={<CorbelCount value={withdrawalStats.pendingAmount} format={formatMoney} delay={0.26} />}
            delta={<CorbelDelta value={null} neutralLabel={`${formatNumber(withdrawalStats.pendingCount)} waiting`} />}
            meta="payout queue"
            to="/admin/withdrawals"
            footerLabel="Review payouts"
          >
            <CorbelMiniRing share={payoutCompletionShare} delay={0.36} />
          </CorbelKpiTile>

          <CorbelKpiTile
            i={3}
            tone="coral"
            label="Open tickets"
            tip="Unresolved support tickets waiting for response."
            loading={loading}
            valueDisplay={<CorbelCount value={openTicketsCount} format={formatNumber} delay={0.3} />}
            delta={<CorbelDelta value={null} neutralLabel={`${formatNumber(totalProductsCount)} items`} />}
            meta="catalog live"
            to="/admin/support"
            footerLabel="Open support desk"
          >
            <CorbelEqualiser values={ticketSeries.length ? ticketSeries : [1, 1, 1, 1, 1, 1, 1]} delay={0.4} />
          </CorbelKpiTile>
        </section>

        {/* Row 2: Ocean Gauge + Travelling-Lens Order Flow Bar Chart */}
        <div className="grid grid-cols-12 gap-4">
          <CorbelLand
            i={1}
            className="cb-ocean col-span-12 flex flex-col p-5 max-sm:p-4 md:grid md:grid-cols-2 md:items-center md:gap-x-6 xl:col-span-4 xl:flex"
            label="Fulfillment performance"
          >
            <header className="mb-3 flex min-h-8 items-center md:col-span-2">
              <h2 className="flex items-center gap-1.5 text-[15px] font-semibold">
                Fulfillment performance
                <CorbelInfoDot text="Score out of 100 calculated from delivered, shipped, processing, and pending orders." />
              </h2>
            </header>

            <CorbelGauge
              score={opsScore}
              label="Fulfillment score"
              deltaLabel={orderCounts.all > 0 ? `${formatNumber(totalQueueCount)} in queue` : undefined}
              deltaDown={orderCounts.pending > orderCounts.delivered && orderCounts.all > 0}
              caption="of 100 points"
            />

            <div className="flex flex-col xl:contents">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={opsNote.title}
                  className="mt-4 grid gap-1"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.35, ease: CORBEL_BACK }}
                >
                  <h3 className="text-sm font-semibold">{opsNote.title}</h3>
                  <p className="cb-muted text-[12.5px] leading-relaxed">{opsNote.desc}</p>
                </motion.div>
              </AnimatePresence>

              <Link
                to="/admin/orders?status=pending"
                className="mt-auto inline-flex items-center gap-1.5 self-start pt-4 text-[12.5px] font-semibold underline decoration-[var(--cb-line-2)] underline-offset-[3px] hover:decoration-current"
              >
                Review pending queue <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </div>
          </CorbelLand>

          <CorbelLand i={2} className="cb-pane col-span-12 p-5 max-sm:p-4 xl:col-span-8" label="Order flow">
            <header className="mb-4 flex min-h-8 flex-wrap items-center justify-between gap-2.5">
              <div className="min-w-0">
                <h2 className="flex items-center gap-1.5 text-[15px] font-semibold">
                  Order flow
                  <CorbelInfoDot text="Recent order volume and sales across the selected window with new reseller signups." />
                </h2>
                <p className="cb-faint text-[12.5px] mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <strong className="text-[var(--cb-text)] font-semibold">
                    {loading ? '—' : formatNumber(currentTotal)} orders
                  </strong>
                  <span>· {formatMoney(totalPeriodSales)} sales</span>
                  <CorbelDelta value={delta} />
                  <span>vs prev {range} {rangeUnit}</span>
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <CorbelSegmented
                  small
                  label="Chart granularity"
                  items={CHART_GRANULARITIES.map((id) => ({ id, label: GRANULARITY_LABEL[id] }))}
                  value={granularity}
                  onChange={changeGranularity}
                />
                <CorbelSegmented
                  small
                  label="Chart range"
                  items={GRANULARITY_RANGES[granularity].map((r) => ({
                    id: String(r),
                    label: `${r}${RANGE_SUFFIX[granularity]}`,
                  }))}
                  value={String(range)}
                  onChange={(val) => setRange(Number(val))}
                />
              </div>
            </header>

            <div className="relative pb-7 pt-2">
              <div ref={plotRef} className="relative h-[232px] max-sm:h-[205px]">
                {/* Horizontal dashed grid lines */}
                <div className="absolute inset-0 flex flex-col justify-between" aria-hidden="true">
                  {Array.from({ length: 5 }, (_, i) => (
                    <div key={i} className="relative h-0 pl-10 max-sm:pl-8">
                      <motion.i
                        className="block origin-left border-t border-dashed border-[var(--cb-line-2)]"
                        initial={{ scaleX: 0 }}
                        animate={{ scaleX: 1 }}
                        transition={{ duration: 0.9, ease: CORBEL_EXPO, delay: 0.15 + i * 0.05 }}
                      />
                      <span className="cb-faint absolute left-0 -top-2 w-8 text-right text-[11px] tabular-nums">
                        {Math.round(maxBarValue * (1 - i / 4))}
                      </span>
                    </div>
                  ))}
                </div>

                {/* Dashed average line */}
                <motion.div
                  className="pointer-events-none absolute left-10 right-0 top-0 z-[2] h-0 border-t-[1.5px] border-dashed border-[var(--cb-c4)] max-sm:left-8"
                  initial={{ opacity: 0, y: plotHeight }}
                  animate={{ opacity: 1, y: plotHeight * (1 - Math.min(1, avgOrders / maxBarValue)) }}
                  transition={{ duration: 0.75, ease: CORBEL_EXPO }}
                  aria-hidden="true"
                >
                  <span className="absolute -top-[21px] right-0 rounded-md bg-[var(--cb-sea-soft)] px-[7px] py-px text-[11px] font-semibold text-[var(--cb-sea)]">
                    avg {avgOrders.toFixed(1)}
                  </span>
                </motion.div>

                {/* Interactive columns + sliding lens */}
                <div
                  ref={colsRef}
                  role="group"
                  aria-label="Order flow bars. Use arrow keys to inspect each period."
                  className="absolute inset-y-0 left-10 right-0 grid max-sm:left-8"
                  style={{ gridTemplateColumns: `repeat(${activeBarCount}, minmax(0, 1fr))` }}
                  onPointerMove={(e) => {
                    if (e.pointerType === 'mouse') {
                      const i = nearestBar(e.clientX);
                      if (i !== safeShownIdx) setShownIdx(i);
                    }
                  }}
                  onPointerLeave={(e) => {
                    if (e.pointerType === 'mouse') setShownIdx(safePinnedIdx);
                  }}
                  onClick={(e) => {
                    const i = nearestBar(e.clientX);
                    setPinnedIdx(i);
                    setShownIdx(i);
                    setCapKey((k) => k + 1);
                  }}
                >
                  {/* Sliding highlight lens */}
                  <motion.div
                    className="pointer-events-none absolute inset-y-0 left-0 z-[1] flex justify-center"
                    style={{ width: `calc(100% / ${activeBarCount})` }}
                    initial={false}
                    animate={{ x: `${safeShownIdx * 100}%`, opacity: 1 }}
                    transition={{ x: glide }}
                    aria-hidden="true"
                  >
                    <span className="relative h-full w-[min(32px,68%)] overflow-hidden rounded-full">
                      <motion.span
                        className="cb-lens absolute inset-0 rounded-full"
                        initial={{ y: '100%' }}
                        animate={{ y: `${fillY(activeBucket?.count ?? 0, maxBarValue)}%` }}
                        transition={{ duration: 0.55, ease: CORBEL_EXPO }}
                      >
                        <motion.span
                          key={capKey}
                          className="absolute left-1/2 top-[7px] -ml-[5px] h-2.5 w-2.5 rounded-full bg-white shadow-[0_0_0_4px_rgba(255,255,255,.3)]"
                          initial={{ scale: capKey ? 1.7 : 1 }}
                          animate={{ scale: 1 }}
                          transition={{ duration: 0.5, ease: CORBEL_BACK }}
                        />
                      </motion.span>
                    </span>
                  </motion.div>

                  {currentBuckets.map((bucket, i) => (
                    <GlassButton
                      key={bucket.key}
                      type="button"
                      tabIndex={i === safePinnedIdx ? 0 : -1}
                      aria-label={`${bucket.fullLabel}: ${bucket.count} orders, ${formatMoney(bucket.amount)} sales`}
                      onFocus={() => setShownIdx(i)}
                      onBlur={() => setShownIdx(safePinnedIdx)}
                      onKeyDown={handleBarKey(i)}
                      className="relative flex h-full justify-center rounded-[10px] cursor-pointer focus-visible:outline-offset-[-2px]"
                     tint={0.5}>
                      <span className="relative h-full w-[min(32px,68%)] overflow-hidden rounded-full">
                        <motion.span
                          className="cb-hatch absolute inset-0 rounded-full"
                          initial={{ y: '100%' }}
                          animate={{ y: `${fillY(bucket.count, maxBarValue)}%` }}
                          transition={{ duration: 0.72, ease: CORBEL_EXPO, delay: 0.04 + i * 0.025 }}
                        />
                      </span>
                      <span
                        className={`absolute -bottom-[24px] whitespace-nowrap text-[10.5px] transition-colors ${
                          i === safeShownIdx ? 'font-semibold text-[var(--cb-text)]' : 'cb-faint'
                        }`}
                      >
                        {granularity === 'day' && range > 7 ? bucket.compactLabel : bucket.label}
                      </span>
                    </GlassButton>
                  ))}

                  {/* Floating tooltip riding with the active bar */}
                  {activeBucket && (
                    <motion.div
                      className="pointer-events-none absolute left-0 top-0 z-[3]"
                      style={{ width: `calc(100% / ${activeBarCount})` }}
                      initial={false}
                      animate={{ x: `${safeShownIdx * 100}%`, y: tipY, opacity: 1 }}
                      transition={{ x: glide, y: glide }}
                      aria-hidden="true"
                    >
                      <motion.div
                        className="cb-tip absolute left-1/2 top-0 min-w-[162px] rounded-xl px-3 py-2.5 text-xs"
                        initial={false}
                        animate={{
                          x: `-${12 + (safeShownIdx / Math.max(1, activeBarCount - 1)) * 76}%`,
                        }}
                        transition={glide}
                      >
                        <p className="mb-1.5 font-semibold truncate">{activeBucket.fullLabel}</p>
                        <dl className="m-0 grid gap-1">
                          <div className="flex justify-between gap-4">
                            <dt className="opacity-70">Orders</dt>
                            <dd className="m-0 font-semibold tabular-nums">{formatNumber(activeBucket.count)}</dd>
                          </div>
                          <div className="flex justify-between gap-4">
                            <dt className="opacity-70">Sales</dt>
                            <dd className="m-0 font-semibold tabular-nums">{formatMoney(activeBucket.amount)}</dd>
                          </div>
                          <div className="flex justify-between gap-4">
                            <dt className="opacity-70 flex items-center gap-1">
                              <UserPlus size={11} /> New users
                            </dt>
                            <dd className="m-0 font-semibold is-up tabular-nums">{formatNumber(activeNewUsers)}</dd>
                          </div>
                        </dl>
                      </motion.div>
                    </motion.div>
                  )}
                </div>
              </div>
            </div>
          </CorbelLand>
        </div>

        {/* Row 3: Order Activity Heatmap + Order Status Donut */}
        <div className="grid grid-cols-12 gap-4">
          <CorbelLand i={3} className="cb-pane col-span-12 p-5 max-sm:p-4 xl:col-span-7" label="Order activity by time">
            <div ref={heatCardRef} className="relative">
              <header className="mb-3.5 flex min-h-8 items-center gap-2.5">
                <h2 className="flex items-center gap-1.5 text-[15px] font-semibold">
                  Order activity by time
                  <CorbelInfoDot text="Distribution of recent orders across weekdays and time of day." />
                </h2>
                <div className="cb-faint ml-auto flex items-center gap-1 text-[11px]" aria-hidden="true">
                  <span className="mx-1">0</span>
                  {[0, 1, 2, 3, 4].map((l) => (
                    <i
                      key={l}
                      className={`h-3.5 w-3.5 rounded ${l >= 3 ? 'max-sm:hidden' : ''}`}
                      style={{ background: `var(--cb-heat-${l})` }}
                    />
                  ))}
                  <span className="mx-1">{heatMax}</span>
                </div>
              </header>

              <div
                className="grid grid-cols-[98px_repeat(7,minmax(0,1fr))] items-center gap-[7px] max-md:grid-cols-[52px_repeat(7,minmax(0,1fr))] max-md:gap-[5px]"
                role="img"
                aria-label={
                  busiestSlot.v > 0
                    ? `Busiest slot: ${HEAT_DAYS[busiestSlot.c]} ${HEAT_DAYPARTS[busiestSlot.r]} with ${busiestSlot.v} orders.`
                    : 'No recent order timestamps to display.'
                }
                onPointerLeave={() => setHotCell(null)}
              >
                <span />
                {HEAT_DAYS.map((d) => (
                  <span key={d} className="cb-faint text-center text-[11px] font-medium">
                    {d}
                  </span>
                ))}
                {heatGrid.map((row, r) => (
                  <div key={r} className="contents">
                    <span className="cb-faint whitespace-nowrap text-[11px]">
                      <span className="max-md:hidden">{HEAT_DAYPARTS[r]}</span>
                      <span className="md:hidden">{HEAT_SHORT[r]}</span>
                    </span>
                    {row.map((val, c) => (
                      <span
                        key={c}
                        className="h-8 max-md:h-[26px]"
                        onPointerEnter={(e) => showHeatTooltip(r, c, e.currentTarget)}
                      >
                        <motion.i
                          className="block h-full rounded-[10px] max-md:rounded-[7px]"
                          style={{
                            background: `var(--cb-heat-${heatLevel(val)})`,
                            boxShadow:
                              hotCell && hotCell.r === r && hotCell.c === c
                                ? '0 0 0 2px var(--cb-surface), 0 0 0 3.5px var(--cb-primary)'
                                : undefined,
                            transition: 'background-color .3s, box-shadow .18s',
                          }}
                          initial={{ scale: 0.55, opacity: 0.3 }}
                          animate={{ scale: 1, opacity: 1 }}
                          transition={{ duration: 0.55, ease: CORBEL_BACK, delay: 0.1 + (r * 7 + c) * 0.015 }}
                        />
                      </span>
                    ))}
                  </div>
                ))}
              </div>

              <AnimatePresence>
                {hotCell && (
                  <motion.div
                    className="cb-tip pointer-events-none absolute left-0 top-0 z-[3] grid gap-px whitespace-nowrap rounded-[10px] px-3 py-1.5 text-xs"
                    initial={{ opacity: 0, scale: 0.94, x: hotCell.x, y: hotCell.y - 50 }}
                    animate={{ opacity: 1, scale: 1, x: hotCell.x, y: hotCell.y - 50 }}
                    exit={{ opacity: 0, scale: 0.94 }}
                    transition={{ duration: 0.2, ease: CORBEL_BACK }}
                    style={{ translateX: '-50%' }}
                    aria-hidden="true"
                  >
                    <b className="font-semibold">
                      {formatNumber(heatGrid[hotCell.r]?.[hotCell.c] ?? 0)} orders
                    </b>
                    <span className="opacity-70">
                      {HEAT_DAYS[hotCell.c]}, {HEAT_DAYPARTS[hotCell.r]}
                    </span>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </CorbelLand>

          <CorbelLand i={4} className="cb-pane col-span-12 p-5 max-sm:p-4 xl:col-span-5" label="Order status breakdown">
            <header className="mb-3.5 flex min-h-8 items-center">
              <h2 className="flex items-center gap-1.5 text-[15px] font-semibold">
                Order status split
                <CorbelInfoDot text="Live distribution of all orders by fulfillment status." />
              </h2>
            </header>

            <div className="grid grid-cols-[minmax(0,1fr)_160px] items-center gap-4 max-sm:grid-cols-1">
              <div className="min-w-0">
                <p className="text-[26px] font-semibold leading-[1.1] tracking-[-0.025em] tabular-nums">
                  <CorbelCount value={donutTotal} format={formatNumber} duration={1} />
                </p>
                <p className="cb-faint mt-1 text-[12px]">total orders tracked</p>
                <ul className="m-0 mt-3 grid list-none gap-0.5 p-0">
                  {donutParts.map((part, i) => (
                    <li key={part.label}>
                      <GlassButton
                        type="button"
                        aria-pressed={donutFocus === i}
                        onPointerEnter={() => setDonutFocus(i)}
                        onPointerLeave={() => setDonutFocus(-1)}
                        onFocus={() => setDonutFocus(i)}
                        onBlur={() => setDonutFocus(-1)}
                        onClick={() => setDonutFocus((f) => (f === i ? -1 : i))}
                        className={`-ml-2 flex w-full items-center gap-2 rounded-[10px] px-2 py-1.5 text-left transition-[background-color,opacity] cursor-pointer hover:bg-[var(--cb-well)] ${
                          donutFocus >= 0 && donutFocus !== i ? 'opacity-40' : ''
                        }`}
                       tint={0.5}>
                        <i className="h-2.5 w-2.5 flex-none rounded-[3px]" style={{ background: part.color }} />
                        <span className="cb-muted flex-1 text-[12.5px]">{part.label}</span>
                        <b className="text-[12.5px] font-semibold tabular-nums">{formatNumber(part.value)}</b>
                      </GlassButton>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="relative aspect-square w-[160px] max-sm:row-start-1 max-sm:justify-self-center">
                <svg viewBox="0 0 160 160" className="block h-full w-full overflow-visible" role="img" aria-label="Order status donut chart">
                  <circle cx="80" cy="80" r="62" fill="none" stroke="var(--cb-well)" strokeWidth={20} />
                  {donutSegs.map((s, i) => (
                    <motion.circle
                      key={s.label}
                      cx="80"
                      cy="80"
                      r="62"
                      fill="none"
                      strokeWidth={20}
                      stroke={s.color}
                      className="cursor-pointer"
                      onPointerEnter={() => setDonutFocus(i)}
                      onPointerLeave={() => setDonutFocus(-1)}
                      initial={{ pathLength: 0, rotate: -90 }}
                      animate={{
                        pathLength: Math.max(0, s.len - 1.2) / 100,
                        rotate: -90 + (s.start + 0.6) * 3.6,
                        opacity: donutFocus < 0 || donutFocus === i ? 1 : 0.3,
                        scale: donutFocus === i ? 1.05 : 1,
                      }}
                      transition={{
                        pathLength: { duration: 0.9, ease: CORBEL_IN_OUT, delay: 0.25 + i * 0.1 },
                        rotate: { duration: 0.9, ease: CORBEL_IN_OUT, delay: 0.25 + i * 0.1 },
                        default: { duration: 0.3, ease: CORBEL_BACK },
                      }}
                      style={{ originX: '50%', originY: '50%' }}
                    />
                  ))}
                </svg>
                <div className="pointer-events-none absolute inset-0 grid place-content-center text-center">
                  <b className="text-[24px] font-semibold leading-[1.1] tracking-[-0.03em] tabular-nums">
                    {donutTotal > 0 && activeDonutPart
                      ? `${Math.round((activeDonutPart.value / donutTotal) * 100)}%`
                      : '0%'}
                  </b>
                  <small className="cb-faint text-[11px]">{activeDonutPart?.label ?? 'Orders'}</small>
                </div>
              </div>
            </div>
          </CorbelLand>
        </div>

        {/* Row 4: Recent Orders Table + Today's Queue & Platform Sync */}
        <div className="grid grid-cols-12 gap-4">
          <CorbelLand i={5} className="cb-pane col-span-12 overflow-hidden xl:col-span-7" label="Recent orders">
            <div className="flex items-center justify-between gap-3 px-5 py-4 max-sm:px-4">
              <div>
                <div className="bexo-desk-panel-kicker">Latest activity</div>
                <h2 className="text-[17px] font-semibold mt-0.5">Recent orders</h2>
              </div>
              <Link to="/admin/orders" className="cb-btn cb-btn-sm">
                All orders <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </div>
            <div className="cb-scroll overflow-x-auto">
              <table className="w-full min-w-[520px] border-collapse text-[13px]">
                <thead>
                  <tr>
                    <th scope="col">Order</th>
                    <th scope="col">Customer</th>
                    <th scope="col">Status</th>
                    <th scope="col" className="text-right">Amount</th>
                    <th scope="col" className="text-right">Date</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr>
                      <td colSpan={5} className="text-center py-8 cb-muted">Loading recent orders…</td>
                    </tr>
                  ) : recentOrders.slice(0, 6).length === 0 ? (
                    <tr>
                      <td colSpan={5} className="text-center py-8 cb-muted">No recent orders to show.</td>
                    </tr>
                  ) : (
                    recentOrders.slice(0, 6).map((order) => {
                      const status = statusName(order.order_status, order.delivery_status);
                      return (
                        <tr key={order.id} className="cb-row">
                          <td>
                            <Link
                              to={`/admin/orders?order=${encodeURIComponent(order.order_number || order.id)}`}
                              className="font-semibold hover:underline"
                            >
                              #{order.order_number || order.id.slice(0, 7)}
                            </Link>
                          </td>
                          <td className="cb-muted max-w-[180px] truncate">{order.customer_name || 'Customer'}</td>
                          <td>
                            <span className={`bexo-desk-status ${status.toLowerCase()}`}>{status}</span>
                          </td>
                          <td className="text-right font-semibold tabular-nums">
                            {formatMoney(Number(order.total_amount) || 0)}
                          </td>
                          <td className="text-right cb-faint tabular-nums">
                            {new Date(order.created_at).toLocaleDateString('en-US', { day: 'numeric', month: 'short' })}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </CorbelLand>

          <CorbelLand i={6} className="cb-pane col-span-12 p-5 max-sm:p-4 xl:col-span-5 flex flex-col gap-3" label="Today's queue">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--cb-line)]">
              <div>
                <div className="bexo-desk-panel-kicker">Needs attention</div>
                <h2 className="text-[17px] font-semibold mt-0.5">Today’s queue</h2>
              </div>
              <span className="inline-flex h-8 min-w-8 items-center justify-center rounded-full bg-[var(--cb-pill)] px-2.5 text-xs font-semibold text-[var(--cb-on-pill)] tabular-nums">
                {formatNumber(totalQueueCount)}
              </span>
            </div>

            <div className="flex flex-col divide-y divide-[var(--cb-line)]">
              <Link to="/admin/orders?status=pending" className="cb-row -mx-2 px-2 py-3 rounded-xl flex items-center gap-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[var(--cb-warn-soft)] text-[var(--cb-warn)]">
                  <ShoppingBag size={16} />
                </span>
                <span className="min-w-0 flex-1">
                  <strong className="block text-[13px] font-semibold">Orders to review</strong>
                  <small className="block text-[11.5px] cb-faint">Pending order confirmation</small>
                </span>
                <b className="text-sm font-semibold tabular-nums">{formatNumber(orderCounts.pending)}</b>
                <ArrowRight size={15} className="cb-faint" />
              </Link>

              <Link to="/admin/withdrawals" className="cb-row -mx-2 px-2 py-3 rounded-xl flex items-center gap-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[var(--cb-primary-soft)] text-[var(--cb-primary-ink)]">
                  <Wallet size={16} />
                </span>
                <span className="min-w-0 flex-1">
                  <strong className="block text-[13px] font-semibold">Withdrawal requests</strong>
                  <small className="block text-[11.5px] cb-faint">{formatMoney(withdrawalStats.pendingAmount)} waiting</small>
                </span>
                <b className="text-sm font-semibold tabular-nums">{formatNumber(withdrawalStats.pendingCount)}</b>
                <ArrowRight size={15} className="cb-faint" />
              </Link>

              <Link to="/admin/add-balance" className="cb-row -mx-2 px-2 py-3 rounded-xl flex items-center gap-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[var(--cb-up-soft)] text-[var(--cb-up)]">
                  <CircleDollarSign size={16} />
                </span>
                <span className="min-w-0 flex-1">
                  <strong className="block text-[13px] font-semibold">Balance top-ups</strong>
                  <small className="block text-[11.5px] cb-faint">{formatMoney(addBalanceStats.pendingAmount)} to verify</small>
                </span>
                <b className="text-sm font-semibold tabular-nums">{formatNumber(addBalanceStats.pendingCount)}</b>
                <ArrowRight size={15} className="cb-faint" />
              </Link>

              <Link to="/admin/products" className="cb-row -mx-2 px-2 py-3 rounded-xl flex items-center gap-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[var(--cb-sea-soft)] text-[var(--cb-sea)]">
                  <PackageCheck size={16} />
                </span>
                <span className="min-w-0 flex-1">
                  <strong className="block text-[13px] font-semibold">Product catalog</strong>
                  <small className="block text-[11.5px] cb-faint">{formatNumber(totalProductsCount)} active listings</small>
                </span>
                <span className="text-[11px] font-semibold cb-muted">Ready</span>
              </Link>

              <div className="px-0 py-3 flex items-center gap-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[var(--cb-well)] cb-muted">
                  <Clock3 size={16} />
                </span>
                <span className="min-w-0 flex-1">
                  <strong className="block text-[13px] font-semibold">Reseller accounts</strong>
                  <small className="block text-[11.5px] cb-faint">
                    {formatNumber(stats.suspended)} suspended · {formatNumber(stats.banned)} blocked
                  </small>
                </span>
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--cb-up)]">
                  <BellRing size={13} /> Live
                </span>
              </div>
            </div>

            <Link to="/admin/products" className="cb-btn cb-btn-ink mt-auto w-full justify-between">
              <span>Open operations tools</span>
              <Boxes size={15} />
            </Link>
          </CorbelLand>
        </div>

        {/* Row 5: Reseller Flow Records (styled with Corbel tokens) */}
        <ResellerFlowRecords records={flowRecords} newUsersCount={newUsers.length} loading={loading} />

        {/* Ctrl+K Search Dialog */}
        {searchOpen && (
          <div
            className="bexo-desk-search-backdrop"
            role="presentation"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) setSearchOpen(false);
            }}
          >
            <section className="bexo-desk-search-dialog" role="dialog" aria-modal="true" aria-label="Search the admin workspace">
              <div className="bexo-desk-search-field">
                <Search size={17} />
                <input
                  ref={searchInput}
                  value={searchTerm}
                  onChange={(event) => setSearchTerm(event.target.value)}
                  placeholder="Search pages, orders, or resellers…"
                  aria-label="Search pages, orders, or resellers"
                />
                <kbd>ESC</kbd>
                <GlassButton type="button" aria-label="Close search" onClick={() => setSearchOpen(false)} tint={0.5}>
                  <X size={16} />
                </GlassButton>
              </div>
              <div className="bexo-desk-search-results">
                <span className="bexo-desk-search-label">{normalizedSearch ? 'SEARCH RESULTS' : 'QUICK JUMP'}</span>
                {searchResults.length === 0 ? (
                  <p className="bexo-desk-search-empty">No pages, recent orders, or resellers match that search.</p>
                ) : (
                  searchResults.map((result) => (
                    <Link
                      key={`${result.route}-${result.title}`}
                      to={result.route}
                      onClick={() => setSearchOpen(false)}
                      className="bexo-desk-search-result"
                    >
                      <span>
                        <strong>{result.title}</strong>
                        <small>{result.category}</small>
                      </span>
                      <ArrowRight size={15} />
                    </Link>
                  ))
                )}
                <div className="bexo-desk-search-hint">
                  Search pages, recent orders, and resellers · Press <kbd>Ctrl K</kbd> to open
                </div>
              </div>
            </section>
          </div>
        )}
      </div>
    </MotionConfig>
  );
}
