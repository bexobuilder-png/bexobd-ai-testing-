import { useState, useEffect, useCallback, useMemo } from 'react';
import { supabase } from '../../lib/supabase';
import { queryClient, QUERY_KEYS, ADMIN_STATIC_STALE_TIME_MS } from '../../lib/queryClient';
import AdminDashboardCanvas from './AdminDashboardCanvas';
import {
  buildResellerFlowRecords,
  type DatedFlowRow,
  type FlowProfile,
} from './userFlow';

interface RecentOrderSummary {
  id: string;
  order_number: string;
  user_id?: string | null;
  customer_name: string;
  total_amount: number;
  order_status: string;
  delivery_status: string;
  created_at: string;
}

interface OrderCountsSummary {
  all: number;
  pending: number;
  processing: number;
  shipped: number;
  delivered: number;
  cancelled: number;
}

const DEFAULT_ORDER_COUNTS: OrderCountsSummary = {
  all: 0,
  pending: 0,
  processing: 0,
  shipped: 0,
  delivered: 0,
  cancelled: 0,
};

const PAGE_SIZE = 1000;
const ORDER_HISTORY_DAYS = 370;
const SPARK_ACTIVITY_DAYS = 83;
const PROFILE_SELECT =
  'id, personal_name, business_name, email, mobile_number, district, role, account_status, seller_code, created_at';
const PROFILE_SELECT_FALLBACK =
  'id, personal_name, business_name, email, mobile_number, district, role, account_status, created_at';

function getLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function isResellerProfile(profile: FlowProfile): boolean {
  const role = String(profile.role || '').toLowerCase().trim();
  return role !== 'admin' && role !== 'administrator' && role !== 'sub_admin' && role !== 'subadmin' && role !== 'sub-admin';
}

async function fetchOrdersPaged(sinceIso: string): Promise<RecentOrderSummary[]> {
  const rows: RecentOrderSummary[] = [];
  for (let page = 0; page < 6; page += 1) {
    const from = page * PAGE_SIZE;
    const { data, error } = await supabase
      .from('orders')
      .select('id, order_number, user_id, customer_name, total_amount, order_status, delivery_status, created_at')
      .gte('created_at', sinceIso)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, from + PAGE_SIZE - 1);
    if (error) break;
    const batch = (data || []) as RecentOrderSummary[];
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) break;
  }
  return rows;
}

async function fetchNewProfilesPaged(sinceIso: string): Promise<FlowProfile[]> {
  const rows: FlowProfile[] = [];
  let select = PROFILE_SELECT;
  for (let page = 0; page < 3; page += 1) {
    const from = page * PAGE_SIZE;
    let res: any = await supabase
      .from('profiles')
      .select(select)
      .gte('created_at', sinceIso)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, from + PAGE_SIZE - 1);
    if (res.error && select === PROFILE_SELECT) {
      select = PROFILE_SELECT_FALLBACK;
      res = await supabase
        .from('profiles')
        .select(select)
        .gte('created_at', sinceIso)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .range(from, from + PAGE_SIZE - 1);
    }
    if (res.error) break;
    const batch = (res.data || []) as FlowProfile[];
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) break;
  }
  return rows;
}

async function fetchProfilesByIds(ids: string[]): Promise<FlowProfile[]> {
  const rows: FlowProfile[] = [];
  for (let index = 0; index < ids.length; index += 80) {
    const chunk = ids.slice(index, index + 80);
    let res: any = await supabase.from('profiles').select(PROFILE_SELECT).in('id', chunk);
    if (res.error) {
      res = await supabase.from('profiles').select(PROFILE_SELECT_FALLBACK).in('id', chunk);
    }
    if (!res.error) rows.push(...((res.data || []) as FlowProfile[]));
  }
  return rows;
}

export default function AdminDashboardOverview() {
  const [stats, setStats] = useState({
    total: 0,
    active: 0,
    suspended: 0,
    banned: 0,
  });
  const [withdrawalStats, setWithdrawalStats] = useState({
    pendingCount: 0,
    pendingAmount: 0,
    completedCount: 0,
  });
  const [addBalanceStats, setAddBalanceStats] = useState({
    pendingCount: 0,
    pendingAmount: 0,
  });
  const [orderCounts, setOrderCounts] = useState<OrderCountsSummary>(DEFAULT_ORDER_COUNTS);
  const [recentOrders, setRecentOrders] = useState<RecentOrderSummary[]>([]);
  const [newUsers, setNewUsers] = useState<FlowProfile[]>([]);
  const [profilesById, setProfilesById] = useState<Record<string, FlowProfile>>({});
  const [withdrawalActivity, setWithdrawalActivity] = useState<DatedFlowRow[]>([]);
  const [ticketActivity, setTicketActivity] = useState<DatedFlowRow[]>([]);
  const [openTicketsCount, setOpenTicketsCount] = useState(0);
  const [totalProductsCount, setTotalProductsCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadStats = useCallback(async (forceRefresh = false) => {
    try {
      setLoading(true);
      setError(null);

      const historyStart = new Date();
      historyStart.setDate(historyStart.getDate() - ORDER_HISTORY_DAYS);
      historyStart.setHours(0, 0, 0, 0);

      const sparkStart = new Date();
      sparkStart.setDate(sparkStart.getDate() - SPARK_ACTIVITY_DAYS);
      sparkStart.setHours(0, 0, 0, 0);

      const result = await queryClient.fetchQuery({
        queryKey: QUERY_KEYS.adminOverviewStats,
        staleTime: forceRefresh ? 0 : ADMIN_STATIC_STALE_TIME_MS,
        queryFn: async () => {
          const loadCoreStats = async () => {
            const { data: rpcStats, error: rpcErr } = await supabase.rpc('get_admin_dashboard_overview_stats');
            if (!rpcErr && rpcStats && typeof rpcStats === 'object') {
              const r = rpcStats as any;
              return {
                stats: {
                  total: Number(r.total) || 0,
                  active: Number(r.active) || 0,
                  suspended: Number(r.suspended) || 0,
                  banned: Number(r.banned) || 0,
                },
                withdrawalStats: {
                  pendingCount: Number(r.pending_withdrawals_count) || 0,
                  pendingAmount: Number(r.pending_withdrawals_amount) || 0,
                  completedCount: Number(r.completed_withdrawals_count) || 0,
                },
                addBalanceStats: {
                  pendingCount: Number(r.pending_add_balance_count) || 0,
                  pendingAmount: Number(r.pending_add_balance_amount) || 0,
                },
              };
            }

            const [
              totalRes,
              activeRes,
              suspendedRes,
              bannedRes,
              wCompletedRes,
              wPendingRes,
              abPendingRes,
            ] = await Promise.all([
              supabase.from('profiles').select('id', { count: 'exact', head: true }).neq('role', 'admin'),
              supabase.from('profiles').select('id', { count: 'exact', head: true }).neq('role', 'admin').or('account_status.eq.active,account_status.is.null'),
              supabase.from('profiles').select('id', { count: 'exact', head: true }).neq('role', 'admin').eq('account_status', 'suspended'),
              supabase.from('profiles').select('id', { count: 'exact', head: true }).neq('role', 'admin').eq('account_status', 'banned'),
              supabase.from('withdrawals').select('id', { count: 'exact', head: true }).eq('status', 'Completed'),
              supabase.from('withdrawals').select('amount').eq('status', 'Pending').limit(500),
              supabase.from('premium_video_requests').select('amount').like('payment_method', 'ADD_BALANCE|%').eq('status', 'pending').limit(500),
            ]);

            if (totalRes.error) throw totalRes.error;

            const pendingWithdrawals = wPendingRes.data || [];
            const pendingAb = abPendingRes.data || [];

            return {
              stats: {
                total: totalRes.count || 0,
                active: activeRes.count || 0,
                suspended: suspendedRes.count || 0,
                banned: bannedRes.count || 0,
              },
              withdrawalStats: {
                pendingCount: pendingWithdrawals.length,
                pendingAmount: pendingWithdrawals.reduce((sum: number, w: any) => sum + (Number(w.amount) || 0), 0),
                completedCount: wCompletedRes.count || 0,
              },
              addBalanceStats: {
                pendingCount: pendingAb.length,
                pendingAmount: pendingAb.reduce((sum: number, r: any) => sum + (Number(r.amount) || 0), 0),
              },
            };
          };

          const loadOrderCounts = async (): Promise<OrderCountsSummary> => {
            try {
              const [allRes, pendingRes, processingRes, shippedRes, deliveredRes, cancelledRes] =
                await Promise.all([
                  supabase.from('orders').select('id', { count: 'exact', head: true }),
                  supabase.from('orders').select('id', { count: 'exact', head: true }).or('order_status.ilike.%pending%,order_status.is.null'),
                  supabase.from('orders').select('id', { count: 'exact', head: true }).or('order_status.ilike.%process%,order_status.ilike.%confirm%'),
                  supabase.from('orders').select('id', { count: 'exact', head: true }).or('order_status.ilike.%ship%,order_status.ilike.%transit%'),
                  supabase.from('orders').select('id', { count: 'exact', head: true }).or('order_status.ilike.%deliver%,order_status.ilike.%complete%,delivery_status.ilike.%deliver%'),
                  supabase.from('orders').select('id', { count: 'exact', head: true }).ilike('order_status', '%cancel%'),
                ]);
              return {
                all: allRes.count || 0,
                pending: pendingRes.count || 0,
                processing: processingRes.count || 0,
                shipped: shippedRes.count || 0,
                delivered: deliveredRes.count || 0,
                cancelled: cancelledRes.count || 0,
              };
            } catch {
              return DEFAULT_ORDER_COUNTS;
            }
          };

          const loadActivity = async (table: 'withdrawals' | 'support_tickets'): Promise<DatedFlowRow[]> => {
            try {
              const { data, error: activityError } = await supabase
                .from(table)
                .select('created_at, status')
                .gte('created_at', sparkStart.toISOString())
                .order('created_at', { ascending: false })
                .limit(500);
              if (activityError) return [];
              return (data || []) as DatedFlowRow[];
            } catch {
              return [];
            }
          };

          const [core, counts, orders, newProfiles, ticketsRes, productsRes, withdrawalsActivity, ticketsActivity] =
            await Promise.all([
              loadCoreStats(),
              loadOrderCounts(),
              fetchOrdersPaged(historyStart.toISOString()),
              fetchNewProfilesPaged(historyStart.toISOString()),
              supabase
                .from('support_tickets')
                .select('id', { count: 'exact', head: true })
                .in('status', ['open', 'in_progress']),
              supabase
                .from('products')
                .select('id', { count: 'exact', head: true }),
              loadActivity('withdrawals'),
              loadActivity('support_tickets'),
            ]);

          const profileMap: Record<string, FlowProfile> = {};
          newProfiles.forEach((profile) => {
            if (profile?.id) profileMap[profile.id] = profile;
          });

          const missingIds = Array.from(
            new Set(
              orders
                .map((order) => order.user_id)
                .filter((id): id is string => Boolean(id) && !profileMap[id as string])
            )
          );
          if (missingIds.length > 0) {
            const extraProfiles = await fetchProfilesByIds(missingIds);
            extraProfiles.forEach((profile) => {
              if (profile?.id) profileMap[profile.id] = profile;
            });
          }

          const resellerProfiles = newProfiles.filter(
            (profile) => Boolean(profile?.id && profile.created_at) && isResellerProfile(profile)
          );

          return {
            ...core,
            orderCounts: counts,
            recentOrders: orders,
            newUsers: resellerProfiles,
            profilesById: profileMap,
            withdrawalActivity: withdrawalsActivity,
            ticketActivity: ticketsActivity,
            openTicketsCount: ticketsRes.count || 0,
            totalProductsCount: productsRes.count || 0,
          };
        },
      });

      setStats(result.stats);
      setWithdrawalStats(result.withdrawalStats);
      setAddBalanceStats(result.addBalanceStats);
      setOrderCounts(result.orderCounts);
      setRecentOrders(result.recentOrders);
      setNewUsers(result.newUsers);
      setProfilesById(result.profilesById);
      setWithdrawalActivity(result.withdrawalActivity);
      setTicketActivity(result.ticketActivity);
      setOpenTicketsCount(result.openTicketsCount);
      setTotalProductsCount(result.totalProductsCount);
    } catch (err: any) {
      console.error('Error loading admin stats:', err);
      setError(err.message || 'ডাটা লোড করতে ব্যর্থ হয়েছে');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStats(false);
  }, [loadStats]);

  const flowRecords = useMemo(
    () => buildResellerFlowRecords(recentOrders, profilesById),
    [recentOrders, profilesById]
  );

  const handleExportReport = useCallback(() => {
    const thirtyDaysAgo = Date.now() - 30 * 24 * 60 * 60 * 1000;
    const newUsersLast30 = newUsers.filter((profile) => {
      const created = new Date(profile.created_at || '').getTime();
      return !Number.isNaN(created) && created >= thirtyDaysAgo;
    }).length;

    const rows: Array<Array<string | number>> = [
      ['BexoBD operations report', new Date().toLocaleString()],
      ['Metric', 'Value'],
      ['Total accounts', stats.total],
      ['Active resellers', stats.active],
      ['Suspended accounts', stats.suspended],
      ['New users (last 12 months)', newUsers.length],
      ['New users (last 30 days)', newUsersLast30],
      ['Orders', orderCounts.all],
      ['Pending orders', orderCounts.pending],
      ['Processing orders', orderCounts.processing],
      ['Shipped orders', orderCounts.shipped],
      ['Delivered orders', orderCounts.delivered],
      ['Cancelled orders', orderCounts.cancelled],
      ['Pending withdrawals', withdrawalStats.pendingCount],
      ['Pending withdrawal amount (BDT)', withdrawalStats.pendingAmount],
      ['Completed withdrawals', withdrawalStats.completedCount],
      ['Pending balance requests', addBalanceStats.pendingCount],
      ['Pending balance amount (BDT)', addBalanceStats.pendingAmount],
      [],
      ['Recent orders'],
      ['Order number', 'Customer', 'Status', 'Amount (BDT)', 'Created at'],
      ...recentOrders.slice(0, 50).map((order) => [
        order.order_number || order.id,
        order.customer_name || '',
        order.order_status || order.delivery_status || 'Pending',
        Number(order.total_amount) || 0,
        order.created_at,
      ]),
      [],
      ['Reseller flow records (last 12 months)'],
      ['Reseller', 'Seller code', 'Orders', 'Sales (BDT)', 'Delivered', 'In progress', 'Pending', 'Cancelled', 'Last order'],
      ...flowRecords.map((record) => [
        record.name,
        record.sellerCode,
        record.orderCount,
        record.totalSales,
        record.deliveredCount,
        record.inProgressCount,
        record.pendingCount,
        record.cancelledCount,
        record.lastOrderAt || '',
      ]),
    ];
    const escapeCell = (value: string | number) => `"${String(value).replaceAll('"', '""')}"`;
    const csv = rows.map((row) => row.map(escapeCell).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `bexobd-operations-${getLocalDateKey(new Date())}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  }, [stats, orderCounts, withdrawalStats, addBalanceStats, recentOrders, newUsers, flowRecords]);

  return (
    <AdminDashboardCanvas
      stats={stats}
      withdrawalStats={withdrawalStats}
      addBalanceStats={addBalanceStats}
      orderCounts={orderCounts}
      recentOrders={recentOrders}
      newUsers={newUsers}
      profilesById={profilesById}
      withdrawalActivity={withdrawalActivity}
      ticketActivity={ticketActivity}
      openTicketsCount={openTicketsCount}
      totalProductsCount={totalProductsCount}
      loading={loading}
      error={error}
      loadStats={loadStats}
      onExport={handleExportReport}
    />
  );
}
