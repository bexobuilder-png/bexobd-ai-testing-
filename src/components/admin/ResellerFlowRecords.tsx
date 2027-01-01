import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, ChevronLeft, ChevronRight, Disc, X } from 'lucide-react';
import UserFlowRecordCanvas from './UserFlowRecordCanvas';
import {
  formatFlowAmount,
  formatFlowDate,
  formatFlowDateTime,
  statusName,
  type ResellerFlowRecord,
} from '../../lib/userFlow';
import { GlassButton } from '@/components/liquid-glass';

const PREVIEW_COUNT = 8;

type Props = {
  records: ResellerFlowRecord[];
  newUsersCount: number;
  loading: boolean;
};

function accountStatusMeta(status: string): { label: string; tone: string } {
  const clean = status.toLowerCase();
  if (clean.includes('ban')) return { label: 'Banned', tone: 'cancelled' };
  if (clean.includes('suspend')) return { label: 'Suspended', tone: 'pending' };
  return { label: 'Active reseller', tone: 'delivered' };
}

function recordStatusLine(record: ResellerFlowRecord): string {
  const status = accountStatusMeta(record.status);
  if (record.lastOrderAt) {
    return `${status.label} · last order ${formatFlowDate(record.lastOrderAt)}`;
  }
  return `${status.label} · no orders in this window`;
}

export default function ResellerFlowRecords({ records, newUsersCount, loading }: Props) {
  const [expanded, setExpanded] = useState(false);
  const [activeUserId, setActiveUserId] = useState<string | null>(null);
  const drawerRef = useRef<HTMLElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);

  const activeIndex = activeUserId
    ? records.findIndex((record) => record.userId === activeUserId)
    : -1;
  const activeRecord = activeIndex >= 0 ? records[activeIndex] : null;
  const visibleRecords = expanded ? records : records.slice(0, PREVIEW_COUNT);

  const openRecord = (userId: string) => {
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setActiveUserId(userId);
  };

  const closeDrawer = () => {
    setActiveUserId(null);
  };

  const stepRecord = (direction: number) => {
    if (activeIndex < 0 || records.length === 0) return;
    const nextIndex = (activeIndex + direction + records.length) % records.length;
    setActiveUserId(records[nextIndex].userId);
  };

  useEffect(() => {
    if (activeUserId && !records.some((record) => record.userId === activeUserId)) {
      setActiveUserId(null);
    }
  }, [activeUserId, records]);

  useEffect(() => {
    if (!activeRecord) {
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        const previous = previousFocusRef.current;
        previousFocusRef.current = null;
        previous?.focus();
      }
      return;
    }

    wasOpenRef.current = true;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const focusTimer = window.setTimeout(() => drawerRef.current?.focus(), 0);

    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setActiveUserId(null);
        return;
      }
      if (event.key !== 'Tab') return;
      const drawer = drawerRef.current;
      if (!drawer) return;
      const focusable = Array.from(
        drawer.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      ).filter((element) => element.getClientRects().length > 0);
      if (focusable.length === 0) {
        event.preventDefault();
        drawer.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === drawer)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [activeRecord]);

  const drawer = activeRecord
    ? createPortal(
        <div
          className="bexo-flow-drawer-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeDrawer();
          }}
        >
          <aside
            ref={drawerRef}
            className="bexo-flow-drawer"
            role="dialog"
            aria-modal="true"
            aria-labelledby="bexo-flow-drawer-title"
            tabIndex={-1}
          >
            <header className="bexo-flow-drawer-head">
              <div>
                <div className="bexo-desk-panel-kicker">
                  FLOW RECORD · {String(activeIndex + 1).padStart(2, '0')} / {String(records.length).padStart(2, '0')}
                </div>
                <h2 id="bexo-flow-drawer-title">{activeRecord.name}</h2>
                <p>
                  {activeRecord.sellerCode}
                  {activeRecord.legalName && activeRecord.legalName !== activeRecord.name ? ` · ${activeRecord.legalName}` : ''}
                  {activeRecord.district ? ` · ${activeRecord.district}` : ''}
                </p>
              </div>
              <GlassButton
                type="button"
                className="bexo-flow-drawer-close"
                onClick={closeDrawer}
                aria-label="Close flow record"
               tint={0.5}>
                <X size={18} />
              </GlassButton>
            </header>

            <div className="bexo-flow-drawer-body">
              <div key={activeRecord.userId} className="bexo-flow-drawer-visual">
                <span className="bexo-flow-vinyl" aria-hidden="true" />
                <span className="bexo-flow-jacket">
                  <UserFlowRecordCanvas record={activeRecord} />
                </span>
              </div>

              <div className="bexo-flow-drawer-nav">
                <GlassButton type="button" onClick={() => stepRecord(-1)} aria-label="Show previous flow record" tint={0.5}>
                  <ChevronLeft size={15} /> Previous
                </GlassButton>
                <span>{activeIndex + 1} of {records.length}</span>
                <GlassButton type="button" onClick={() => stepRecord(1)} aria-label="Show next flow record" tint={0.5}>
                  Next <ChevronRight size={15} />
                </GlassButton>
              </div>

              <div className="bexo-flow-record-status">
                <span className={`bexo-desk-status ${accountStatusMeta(activeRecord.status).tone}`}>
                  {accountStatusMeta(activeRecord.status).label}
                </span>
                <span>{recordStatusLine(activeRecord).split(' · ').slice(1).join(' · ')}</span>
              </div>

              <dl className="bexo-flow-stats">
                <div>
                  <dt>Orders · 90D</dt>
                  <dd>{formatFlowAmount(activeRecord.orderCount)}</dd>
                </div>
                <div>
                  <dt>Sales · 90D</dt>
                  <dd>৳{formatFlowAmount(activeRecord.totalSales)}</dd>
                </div>
                <div>
                  <dt>Avg order</dt>
                  <dd>৳{formatFlowAmount(activeRecord.averageOrderValue)}</dd>
                </div>
                <div>
                  <dt>Delivered</dt>
                  <dd>
                    {formatFlowAmount(activeRecord.deliveredCount)}
                    <small> / {formatFlowAmount(activeRecord.orderCount)}</small>
                  </dd>
                </div>
                <div>
                  <dt>Active days</dt>
                  <dd>{formatFlowAmount(activeRecord.activeDays)}</dd>
                </div>
                <div>
                  <dt>In progress</dt>
                  <dd>{formatFlowAmount(activeRecord.inProgressCount)}</dd>
                </div>
              </dl>

              <section className="bexo-flow-rhythm" aria-labelledby="bexo-flow-rhythm-title">
                <div className="bexo-flow-subhead">
                  <h3 id="bexo-flow-rhythm-title">Monthly flow</h3>
                  <span>Orders per month · peak {activeRecord.peakMonthCount}</span>
                </div>
                <div
                  className="bexo-flow-bars"
                  role="img"
                  aria-label={`Monthly orders for ${activeRecord.name}: ${activeRecord.monthly
                    .map((month) => `${month.fullLabel}: ${month.count}`)
                    .join(', ')}`}
                >
                  {activeRecord.monthly.map((month) => {
                    const height = activeRecord.peakMonthCount > 0
                      ? Math.max(4, Math.round((month.count / activeRecord.peakMonthCount) * 100))
                      : 4;
                    const isPeak = month.count > 0 && month.count === activeRecord.peakMonthCount;
                    return (
                      <div
                        className="bexo-flow-bar"
                        key={month.key}
                        title={`${month.fullLabel}: ${month.count} orders · ৳${formatFlowAmount(month.amount)} sales`}
                      >
                        <span className="bexo-flow-bar-track">
                          <i className={isPeak ? 'is-peak' : ''} style={{ transform: `scaleY(${height / 100})` }} />
                        </span>
                        <b>{month.count}</b>
                        <small>{month.label}</small>
                      </div>
                    );
                  })}
                </div>
              </section>

              <section className="bexo-flow-orders" aria-labelledby="bexo-flow-orders-title">
                <div className="bexo-flow-subhead">
                  <h3 id="bexo-flow-orders-title">Recent orders</h3>
                  <span>
                    {activeRecord.orderCount > activeRecord.recentOrders.length
                      ? `Latest ${activeRecord.recentOrders.length} of ${formatFlowAmount(activeRecord.orderCount)}`
                      : `${formatFlowAmount(activeRecord.recentOrders.length)} orders`}
                  </span>
                </div>
                {activeRecord.recentOrders.length === 0 ? (
                  <p className="bexo-flow-order-empty">No orders in the last 90 days.</p>
                ) : (
                  <ul className="bexo-flow-order-list">
                    {activeRecord.recentOrders.map((order) => {
                      const status = statusName(order.order_status || order.delivery_status);
                      return (
                        <li className="bexo-flow-order-row" key={order.id}>
                          <span className="bexo-flow-order-main">
                            <Link
                              to={`/admin/orders?order=${encodeURIComponent(order.order_number || order.id)}`}
                              onClick={closeDrawer}
                            >
                              #{order.order_number || order.id.slice(0, 7)}
                            </Link>
                            <small>{formatFlowDateTime(order.created_at)}</small>
                          </span>
                          <span className={`bexo-desk-status ${status.toLowerCase()}`}>{status}</span>
                          <b className="bexo-flow-order-amount">৳{formatFlowAmount(Number(order.total_amount) || 0)}</b>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              <div className="bexo-flow-drawer-actions">
                <Link
                  className="bexo-desk-button bexo-desk-button-dark"
                  to={`/admin/users?user=${encodeURIComponent(activeRecord.userId)}`}
                  onClick={closeDrawer}
                >
                  Reseller 360 <ArrowUpRight size={14} />
                </Link>
                <Link
                  className="bexo-desk-button bexo-desk-button-quiet"
                  to="/admin/users/activity"
                  onClick={closeDrawer}
                >
                  Activity log <ArrowRight size={14} />
                </Link>
              </div>

              <p className="bexo-flow-drawer-foot">
                Artwork is generated locally from this reseller’s real order history. Contact:{' '}
                {activeRecord.email || activeRecord.phone || 'not shared'}.
              </p>
            </div>
          </aside>
        </div>,
        document.body
      )
    : null;

  return (
    <section className="bexo-flow-section" aria-labelledby="bexo-flow-heading">
      <div className="bexo-flow-heading">
        <div className="bexo-flow-heading-copy">
          <div className="bexo-desk-panel-kicker">RESELLER FLOW RECORDS</div>
          <h2 id="bexo-flow-heading">Every reseller leaves a rhythm.</h2>
          <p>
            Each 2D sleeve is drawn from one reseller’s recent order window. Open a record to explore
            their monthly flow, recent orders, and reseller profile.
          </p>
        </div>
        <div className="bexo-flow-heading-actions">
          <span className="bexo-flow-count">
            {loading
              ? 'Drawing records…'
              : `${records.length} ${records.length === 1 ? 'record' : 'records'} · ${formatFlowAmount(newUsersCount)} new ${newUsersCount === 1 ? 'user' : 'users'} · 90 days`}
          </span>
          {!loading && records.length > PREVIEW_COUNT && (
            <GlassButton
              type="button"
              className="bexo-flow-toggle"
              onClick={() => setExpanded((value) => !value)}
              aria-expanded={expanded}
             tint={0.5}>
              {expanded ? `Show top ${PREVIEW_COUNT}` : `Show all ${records.length}`}
            </GlassButton>
          )}
          <Link to="/admin/users" className="bexo-desk-text-link">
            All resellers <ArrowRight size={14} />
          </Link>
        </div>
      </div>

      {loading ? (
        <div className="bexo-flow-skeleton" aria-hidden="true">
          {[0, 1, 2, 3].map((item) => (
            <span className="bexo-flow-skeleton-card" key={item} />
          ))}
        </div>
      ) : records.length === 0 ? (
        <div className="bexo-flow-empty">
          <span className="bexo-flow-empty-icon"><Disc size={20} /></span>
          <div>
            <strong>No reseller orders in the last 90 days yet.</strong>
            <p>Flow records appear here as soon as resellers start placing orders.</p>
          </div>
          <Link to="/admin/orders" className="bexo-desk-text-link">
            Open order desk <ArrowRight size={14} />
          </Link>
        </div>
      ) : (
        <div className="bexo-flow-grid">
          {visibleRecords.map((record, index) => (
            <GlassButton
              type="button"
              className="bexo-flow-card"
              key={record.userId}
              onClick={() => openRecord(record.userId)}
              aria-label={`Open flow record for ${record.name}: ${record.orderCount} orders and ৳${formatFlowAmount(record.totalSales)} in sales`}
             tint={0.5}>
              <span className="bexo-flow-card-visual">
                <span className="bexo-flow-vinyl" aria-hidden="true" />
                <span className="bexo-flow-jacket">
                  <UserFlowRecordCanvas record={record} />
                </span>
                <span className="bexo-flow-card-index" aria-hidden="true">
                  {String(index + 1).padStart(2, '0')}
                </span>
              </span>
              <span className="bexo-flow-card-meta">
                <span className="bexo-flow-card-title">
                  <strong>{record.name}</strong>
                  <span>{record.sellerCode}</span>
                </span>
                <span className="bexo-flow-card-stats">
                  <span><b>{formatFlowAmount(record.orderCount)}</b> orders</span>
                  <span><b>৳{formatFlowAmount(record.totalSales)}</b> sales</span>
                </span>
              </span>
            </GlassButton>
          ))}
        </div>
      )}

      {drawer}
    </section>
  );
}
