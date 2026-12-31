import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import {
  Activity,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  BellRing,
  Boxes,
  CircleDollarSign,
  Clock3,
  Download,
  HandCoins,
  Headphones,
  Moon,
  PackageCheck,
  RefreshCw,
  Search,
  ShoppingBag,
  Sun,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTheme } from '../../contexts/ThemeContext';
import ResellerFlowRecords from './ResellerFlowRecords';
import {
  buildBucketCountSeries,
  buildChartWindow,
  buildResellerFlowRecords,
  buildSparkPath,
  CHART_GRANULARITIES,
  GRANULARITY_LABEL,
  GRANULARITY_RANGES,
  RANGE_SUFFIX,
  smoothPath,
  type ChartGranularity,
  type DatedFlowRow,
  type FlowProfile,
  type OrderFlowRow,
} from './userFlow';
import './admin-dashboard.css';

type OrderStatusSummary = {
  all: number;
  pending: number;
  processing: number;
  shipped: number;
  delivered: number;
  cancelled: number;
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

const formatCurrency = (amount: number) =>
  new Intl.NumberFormat('en-BD', { maximumFractionDigits: 0 }).format(amount);

function statusName(status: string) {
  const value = status.toLowerCase();
  if (value.includes('deliver') || value.includes('complete')) return 'Delivered';
  if (value.includes('ship') || value.includes('transit')) return 'Shipped';
  if (value.includes('process') || value.includes('confirm')) return 'Processing';
  if (value.includes('cancel') || value.includes('return')) return 'Cancelled';
  return 'Pending';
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
  const { theme, toggleTheme } = useTheme();
  const [granularity, setGranularity] = useState<ChartGranularity>('day');
  const [range, setRange] = useState<number>(GRANULARITY_RANGES.day[0]);
  const [selectedPoint, setSelectedPoint] = useState<number | null>(null);
  const [chartFocused, setChartFocused] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const previousFocus = useRef<HTMLElement | null>(null);
  const searchInput = useRef<HTMLInputElement | null>(null);
  const searchTrigger = useRef<HTMLButtonElement | null>(null);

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
  const previousBuckets = chartWindow.previous;
  const newUserBuckets = newUserWindow.current;
  const currentTotal = chartWindow.currentOrders;
  const previousTotal = chartWindow.previousOrders;
  const delta = chartWindow.changePercent;
  const newUsersCurrent = newUserWindow.currentOrders;
  const newUsersDelta = newUserWindow.changePercent;
  const rangeUnit = granularity === 'day' ? 'days' : granularity === 'week' ? 'weeks' : 'months';
  const comparisonLabel = `vs previous ${range} ${rangeUnit}`;
  const newUsersTone = newUsersDelta === null
    ? (newUsersCurrent > 0 ? 'positive' : 'neutral')
    : newUsersDelta >= 0 ? 'positive' : 'negative';
  const newUsersChangeText = newUsersDelta === null
    ? (newUsersCurrent > 0 ? 'new this period' : 'none yet')
    : `${newUsersDelta >= 0 ? '+' : ''}${newUsersDelta}%`;
  const bucketNoun = granularity === 'day' ? 'day' : granularity === 'week' ? 'week' : 'month';
  const newUsersNoun = newUsersCurrent === 1 ? 'user' : 'users';

  const chart = useMemo(() => {
    const width = 720;
    const height = 220;
    const left = 12;
    const right = width - 12;
    const top = 16;
    const bottom = height - 24;
    const max = Math.max(
      1,
      ...currentBuckets.map((bucket) => bucket.count),
      ...previousBuckets.map((bucket) => bucket.count),
      ...newUserBuckets.map((bucket) => bucket.count),
      ...newUserWindow.previous.map((bucket) => bucket.count)
    );
    const xFor = (index: number) => currentBuckets.length <= 1
      ? width / 2
      : left + (index / (currentBuckets.length - 1)) * (right - left);
    const yFor = (value: number) => bottom - (value / max) * (bottom - top);
    const currentPoints = currentBuckets.map((bucket, index) => ({ x: xFor(index), y: yFor(bucket.count) }));
    const previousPoints = previousBuckets.map((bucket, index) => ({ x: xFor(index), y: yFor(bucket.count) }));
    const newUserPoints = newUserBuckets.map((bucket, index) => ({ x: xFor(index), y: yFor(bucket.count) }));
    return {
      currentPoints,
      previousPoints,
      newUserPoints,
      currentPath: smoothPath(currentPoints),
      previousPath: smoothPath(previousPoints),
      newUserPath: smoothPath(newUserPoints),
      areaPath: `${smoothPath(currentPoints)} L ${right} ${bottom} L ${left} ${bottom} Z`,
      bottom,
      width,
      height,
    };
  }, [currentBuckets, previousBuckets, newUserBuckets, newUserWindow]);

  const chooseNearestPoint = (event: PointerEvent<SVGSVGElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    const viewX = ((event.clientX - bounds.left) / bounds.width) * chart.width;
    const nearest = chart.currentPoints.reduce((best, point, index) =>
      Math.abs(point.x - viewX) < Math.abs(chart.currentPoints[best].x - viewX) ? index : best, 0);
    setSelectedPoint(nearest);
  };

  const moveSelection = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      event.preventDefault();
      setSelectedPoint((value) => Math.min(currentBuckets.length - 1, (value ?? 0) + 1));
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      event.preventDefault();
      setSelectedPoint((value) => Math.max(0, (value ?? currentBuckets.length - 1) - 1));
    } else if (event.key === 'Home') {
      event.preventDefault();
      setSelectedPoint(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      setSelectedPoint(currentBuckets.length - 1);
    }
  };

  const changeGranularity = (next: ChartGranularity) => {
    setGranularity(next);
    setRange(GRANULARITY_RANGES[next][0]);
    setSelectedPoint(null);
  };

  const changeRange = (next: number) => {
    setRange(next);
    setSelectedPoint(null);
  };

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
    ...searchPages.filter((item) => !normalizedSearch || `${item.title} ${item.category}`.toLowerCase().includes(normalizedSearch)),
    ...recentOrders
      .filter((order) => normalizedSearch && `${order.order_number} ${order.customer_name}`.toLowerCase().includes(normalizedSearch))
      .slice(0, 5)
      .map((order) => ({
        title: `Order #${order.order_number || order.id.slice(0, 7)}`,
        category: order.customer_name || 'Order',
        route: `/admin/orders?order=${encodeURIComponent(order.order_number || order.id)}`,
      })),
    ...flowRecords
      .filter((record) =>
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

  const cards = [
    {
      label: 'Active resellers',
      value: formatCurrency(stats.active),
      note: `${formatCurrency(stats.total)} total accounts`,
      icon: Users,
      tone: 'lime',
      route: '/admin/users',
      series: newUserSeries,
    },
    {
      label: 'Orders in the pipeline',
      value: formatCurrency(orderCounts.all),
      note: `${formatCurrency(orderCounts.pending)} need attention`,
      icon: ShoppingBag,
      tone: 'violet',
      route: '/admin/orders',
      series: orderSeries,
    },
    {
      label: 'Pending withdrawals',
      value: `৳${formatCurrency(withdrawalStats.pendingAmount)}`,
      note: `${formatCurrency(withdrawalStats.pendingCount)} requests waiting`,
      icon: HandCoins,
      tone: 'peach',
      route: '/admin/withdrawals',
      series: withdrawalSeries,
    },
    {
      label: 'Open support tickets',
      value: formatCurrency(openTicketsCount),
      note: `${formatCurrency(totalProductsCount)} products listed`,
      icon: Headphones,
      tone: 'blue',
      route: '/admin/support',
      series: ticketSeries,
    },
  ];

  return (
    <div className="bexo-desk">
      <div className="bexo-desk-heading">
        <div>
          <div className="bexo-desk-eyebrow"><span /> BEXOBD · OPERATIONS DESK</div>
          <h1>Good morning, let’s get to work.</h1>
          <p>Your store at a glance. Here’s what’s happening across the platform today.</p>
        </div>
        <div className="bexo-desk-heading-actions">
          <button
            ref={searchTrigger}
            className="bexo-desk-button bexo-desk-search-trigger"
            type="button"
            onClick={openSearch}
            aria-label="Search pages and orders"
          >
            <Search size={15} /> Search <kbd>Ctrl K</kbd>
          </button>
          <button
            className="bexo-desk-button bexo-desk-theme-button"
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          >
            {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
          </button>
          <button className="bexo-desk-button bexo-desk-button-quiet" type="button" onClick={onExport}>
            <Download size={15} /> Export report
          </button>
          <button
            className="bexo-desk-button bexo-desk-button-dark"
            type="button"
            onClick={() => void loadStats(true)}
            disabled={loading}
          >
            <RefreshCw size={15} className={loading ? 'bexo-spinning' : ''} /> Refresh data
          </button>
        </div>
      </div>

      {error && (
        <div className="bexo-desk-error" role="alert">
          <span>{error}</span>
          <button type="button" onClick={() => void loadStats(true)}>Try again</button>
        </div>
      )}

      <section className="bexo-desk-kpis" aria-label="Platform summary">
        {cards.map(({ label, value, note, icon: Icon, tone, route, series }) => (
          <Link className="bexo-desk-kpi" to={route} key={label}>
            <div className="bexo-desk-kpi-top">
              <span>{label}</span>
              <span className={`bexo-desk-kpi-icon ${tone}`}><Icon size={17} strokeWidth={1.8} /></span>
            </div>
            <div className="bexo-desk-kpi-value">{loading ? <i /> : value}</div>
            <div className="bexo-desk-kpi-bottom">
              <span>{note}</span>
              <svg viewBox="0 0 76 28" aria-hidden="true">
                <path d={buildSparkPath(series, 76, 28)} />
              </svg>
            </div>
          </Link>
        ))}
      </section>

      <section className="bexo-desk-main-grid">
        <div className="bexo-desk-chart-panel">
          <div className="bexo-desk-chart-heading">
            <div>
              <div className="bexo-desk-panel-kicker">STORE PERFORMANCE</div>
              <h2>Order flow</h2>
              <p>Orders and new users compared with the previous period</p>
            </div>
            <div className="bexo-desk-chart-controls">
              <div className="bexo-desk-period" role="group" aria-label="Chart granularity">
                {CHART_GRANULARITIES.map((option) => (
                  <button
                    key={option}
                    type="button"
                    className={granularity === option ? 'selected' : ''}
                    aria-pressed={granularity === option}
                    onClick={() => changeGranularity(option)}
                  >
                    {GRANULARITY_LABEL[option]}
                  </button>
                ))}
              </div>
              <div className="bexo-desk-period bexo-desk-period-range" role="group" aria-label="Chart range">
                {GRANULARITY_RANGES[granularity].map((option) => (
                  <button
                    key={option}
                    type="button"
                    className={range === option ? 'selected' : ''}
                    aria-pressed={range === option}
                    onClick={() => changeRange(option)}
                  >
                    {option}{RANGE_SUFFIX[granularity]}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="bexo-desk-chart-summary">
            <strong>{loading ? '—' : formatCurrency(currentTotal)}</strong>
            <span className={`bexo-desk-change ${delta === null || delta >= 0 ? 'positive' : 'negative'}`}>
              {delta === null || delta >= 0 ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />}
              {delta === null ? (currentTotal > 0 ? 'New' : '—') : `${Math.abs(delta)}%`}
              <span>{delta === null ? 'no previous orders' : comparisonLabel}</span>
            </span>
            <span
              className="bexo-desk-newusers-stat"
              title={`${formatCurrency(newUsersCurrent)} new users joined in this period (${formatCurrency(newUserWindow.previousOrders)} in the previous ${range} ${rangeUnit})`}
            >
              <UserPlus size={14} />
              <b>{loading ? '—' : formatCurrency(newUsersCurrent)}</b> new {newUsersNoun}
              <em className={newUsersTone}>{newUsersChangeText}</em>
            </span>
          </div>

          <div
            className={`bexo-desk-chart ${chartFocused ? 'is-focused' : ''}`}
            role="application"
            aria-label={`Interactive order flow chart. Lime line shows orders this period, violet dashed line shows orders in the previous period, peach line shows new users. Use arrow keys to inspect each ${bucketNoun}.`}
            tabIndex={0}
            onKeyDown={moveSelection}
            onFocus={() => setChartFocused(true)}
            onBlur={() => setChartFocused(false)}
          >
            <svg
              viewBox={`0 0 ${chart.width} ${chart.height}`}
              preserveAspectRatio="none"
              onPointerMove={chooseNearestPoint}
              onPointerLeave={() => setSelectedPoint(null)}
              aria-hidden="true"
            >
              <defs>
                <linearGradient id="bexoChartFill" x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0%" stopColor="#d9fa70" stopOpacity=".24" />
                  <stop offset="100%" stopColor="#d9fa70" stopOpacity="0" />
                </linearGradient>
              </defs>
              {[0, 1, 2, 3].map((line) => {
                const y = 16 + line * ((chart.bottom - 16) / 3);
                return <line key={line} x1="12" x2="708" y1={y} y2={y} className="bexo-chart-grid-line" />;
              })}
              <path d={chart.areaPath} fill="url(#bexoChartFill)" />
              <path d={chart.previousPath} className="bexo-chart-previous" />
              <path
                key={`new-users-${granularity}-${range}`}
                d={chart.newUserPath}
                className="bexo-chart-newusers"
              />
              <path
                key={`orders-${granularity}-${range}`}
                d={chart.currentPath}
                className="bexo-chart-current"
              />
              {selectedPoint !== null && chart.currentPoints[selectedPoint] && (
                <>
                  <line
                    x1={chart.currentPoints[selectedPoint].x}
                    x2={chart.currentPoints[selectedPoint].x}
                    y1="12"
                    y2={chart.bottom}
                    className="bexo-chart-guide"
                  />
                  {chart.newUserPoints[selectedPoint] && (
                    <circle
                      cx={chart.newUserPoints[selectedPoint].x}
                      cy={chart.newUserPoints[selectedPoint].y}
                      r="4"
                      className="bexo-chart-point-new"
                    />
                  )}
                  <circle
                    cx={chart.currentPoints[selectedPoint].x}
                    cy={chart.currentPoints[selectedPoint].y}
                    r="5"
                    className="bexo-chart-point"
                  />
                </>
              )}
            </svg>
            {selectedPoint !== null && currentBuckets[selectedPoint] && (
              <div
                className="bexo-desk-tooltip"
                style={{ left: `${Math.min(86, Math.max(4, (selectedPoint / Math.max(1, currentBuckets.length - 1)) * 100))}%` }}
              >
                <span>{currentBuckets[selectedPoint].fullLabel}</span>
                <strong>{formatCurrency(currentBuckets[selectedPoint].count)} orders</strong>
                <small>৳{formatCurrency(currentBuckets[selectedPoint].amount)} sales</small>
                <small className="bexo-desk-tooltip-users">
                  <UserPlus size={11} /> {formatCurrency(newUserBuckets[selectedPoint]?.count ?? 0)} new{' '}
                  {(newUserBuckets[selectedPoint]?.count ?? 0) === 1 ? 'user' : 'users'}
                </small>
              </div>
            )}
          </div>

          <div className="bexo-desk-chart-labels">
            {currentBuckets.map((bucket, index) => (
              <button
                type="button"
                key={bucket.key}
                className={selectedPoint === index ? 'active' : ''}
                onFocus={() => setSelectedPoint(index)}
                onClick={() => setSelectedPoint(selectedPoint === index ? null : index)}
              >
                {granularity === 'day' && range > 7 ? bucket.compactLabel : bucket.label}
              </button>
            ))}
          </div>
          <div className="bexo-desk-legend">
            <span><i className="lime-dot" />Orders · this period</span>
            <span><i className="violet-dot" />Orders · previous period</span>
            <span><i className="peach-dot" />New users</span>
            <span className="bexo-desk-chart-footnote"><Activity size={13} /> Live platform data</span>
          </div>
        </div>

        <aside className="bexo-desk-side-panel">
          <div className="bexo-desk-side-cover">
            <div className="bexo-desk-cover-copy">
              <span>BEXOBD / DAILY BRIEF</span>
              <strong>Today<br />in motion.</strong>
              <small>THE OPERATIONS EDITION · VOL. 01</small>
            </div>
            <div className="bexo-desk-orbit orbit-one" />
            <div className="bexo-desk-orbit orbit-two" />
            <div className="bexo-desk-orbit orbit-three" />
            <div className="bexo-desk-cover-stamp">BD<br /><b>24</b></div>
          </div>
          <div className="bexo-desk-side-content">
            <div className="bexo-desk-side-title">
              <div>
                <span className="bexo-desk-panel-kicker">NEEDS YOUR ATTENTION</span>
                <h2>Today’s queue</h2>
              </div>
              <span className="bexo-desk-queue-count">{formatCurrency(orderCounts.pending + withdrawalStats.pendingCount + addBalanceStats.pendingCount)}</span>
            </div>
            <Link to="/admin/orders?status=pending" className="bexo-desk-queue-row">
              <span className="bexo-desk-queue-icon orders"><ShoppingBag size={16} /></span>
              <span><strong>Orders to review</strong><small>Pending order confirmation</small></span>
              <b>{formatCurrency(orderCounts.pending)}</b>
              <ArrowRight size={15} />
            </Link>
            <Link to="/admin/withdrawals" className="bexo-desk-queue-row">
              <span className="bexo-desk-queue-icon payout"><Wallet size={16} /></span>
              <span><strong>Withdrawal requests</strong><small>Awaiting payout approval</small></span>
              <b>{formatCurrency(withdrawalStats.pendingCount)}</b>
              <ArrowRight size={15} />
            </Link>
            <Link to="/admin/add-balance" className="bexo-desk-queue-row">
              <span className="bexo-desk-queue-icon balance"><CircleDollarSign size={16} /></span>
              <span><strong>Balance top-ups</strong><small>Verify payment details</small></span>
              <b>{formatCurrency(addBalanceStats.pendingCount)}</b>
              <ArrowRight size={15} />
            </Link>
            <Link to="/admin/support" className="bexo-desk-view-queue">
              View support desk <ArrowRight size={14} />
            </Link>
          </div>
        </aside>
      </section>

      <section className="bexo-desk-lower-grid">
        <div className="bexo-desk-table-panel">
          <div className="bexo-desk-section-heading">
            <div>
              <div className="bexo-desk-panel-kicker">LATEST ACTIVITY</div>
              <h2>Recent orders</h2>
            </div>
            <Link to="/admin/orders" className="bexo-desk-text-link">All orders <ArrowRight size={14} /></Link>
          </div>
          <div className="bexo-desk-table-scroll">
            <table>
              <thead>
                <tr><th>ORDER</th><th>CUSTOMER</th><th>STATUS</th><th>AMOUNT</th><th>DATE</th></tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan={5} className="bexo-desk-empty">Loading recent orders…</td></tr>
                ) : recentOrders.slice(0, 5).length === 0 ? (
                  <tr><td colSpan={5} className="bexo-desk-empty">No recent orders to show.</td></tr>
                ) : recentOrders.slice(0, 5).map((order) => {
                  const status = statusName(order.order_status || order.delivery_status);
                  return (
                    <tr key={order.id}>
                      <td><Link to={`/admin/orders?order=${encodeURIComponent(order.order_number || order.id)}`}>#{order.order_number || order.id.slice(0, 7)}</Link></td>
                      <td><span className="bexo-desk-customer">{order.customer_name || 'Customer'}</span></td>
                      <td><span className={`bexo-desk-status ${status.toLowerCase()}`}>{status}</span></td>
                      <td className="bexo-desk-amount">৳{formatCurrency(Number(order.total_amount) || 0)}</td>
                      <td className="bexo-desk-date">{new Date(order.created_at).toLocaleDateString('en-US', { day: 'numeric', month: 'short' })}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bexo-desk-health-panel">
          <div className="bexo-desk-section-heading">
            <div>
              <div className="bexo-desk-panel-kicker">PLATFORM SNAPSHOT</div>
              <h2>Everything in sync</h2>
            </div>
            <span className="bexo-desk-live-dot"><i /> LIVE</span>
          </div>
          <div className="bexo-desk-health-item">
            <span className="bexo-desk-health-icon"><PackageCheck size={17} /></span>
            <div><strong>Product catalog</strong><small>{formatCurrency(totalProductsCount)} active listings</small></div>
            <span className="bexo-desk-health-state">Ready</span>
          </div>
          <div className="bexo-desk-health-item">
            <span className="bexo-desk-health-icon violet"><BellRing size={17} /></span>
            <div><strong>Order pipeline</strong><small>{formatCurrency(orderCounts.processing)} orders processing</small></div>
            <span className="bexo-desk-health-state">Running</span>
          </div>
          <div className="bexo-desk-health-item">
            <span className="bexo-desk-health-icon peach"><Clock3 size={17} /></span>
            <div><strong>Reseller accounts</strong><small>{formatCurrency(stats.suspended)} suspended · {formatCurrency(stats.banned)} blocked</small></div>
            <span className="bexo-desk-health-state">Review</span>
          </div>
          <Link className="bexo-desk-all-tools" to="/admin/products">
            Open operations tools <Boxes size={15} />
          </Link>
        </div>
      </section>

      <ResellerFlowRecords records={flowRecords} newUsersCount={newUsers.length} loading={loading} />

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
              <button type="button" aria-label="Close search" onClick={() => setSearchOpen(false)}><X size={16} /></button>
            </div>
            <div className="bexo-desk-search-results">
              <span className="bexo-desk-search-label">{normalizedSearch ? 'SEARCH RESULTS' : 'QUICK JUMP'}</span>
              {searchResults.length === 0 ? (
                <p className="bexo-desk-search-empty">No pages, recent orders, or resellers match that search.</p>
              ) : searchResults.map((result) => (
                <Link
                  key={`${result.route}-${result.title}`}
                  to={result.route}
                  onClick={() => setSearchOpen(false)}
                  className="bexo-desk-search-result"
                >
                  <span><strong>{result.title}</strong><small>{result.category}</small></span>
                  <ArrowRight size={15} />
                </Link>
              ))}
              <div className="bexo-desk-search-hint">Search pages, recent orders, and resellers · Press <kbd>Ctrl K</kbd> to open</div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
