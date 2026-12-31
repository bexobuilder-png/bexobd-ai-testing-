import { useState, useEffect, useCallback, useMemo } from 'react';
import { supabase } from '../../lib/supabase';
import { queryClient, QUERY_KEYS, ADMIN_STATIC_STALE_TIME_MS } from '../../lib/queryClient';
import { downloadCsvFile } from '../../lib/adminCsv';
import AdminDashboardCanvas from '../../components/admin/AdminDashboardCanvas';
import {
  buildResellerFlowRecords,
  type DatedFlowRow,
  type FlowProfile,
} from '../../lib/userFlow';

import {
  DEFAULT_ADMIN_ORDER_COUNTS,
  fetchCanonicalAdminOrderCounts,
  type CanonicalAdminOrderCounts,
} from '../../lib/adminOrderScope';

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

type OrderCountsSummary = CanonicalAdminOrderCounts;

const DEFAULT_ORDER_COUNTS: OrderCountsSummary = DEFAULT_ADMIN_ORDER_COUNTS;

const ORDER_HISTORY_DAYS = 89;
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

async function fetchRecentProfilesCapped(): Promise<FlowProfile[]> {
  let res: any = await supabase
    .from('profiles')
    .select(PROFILE_SELECT)
    .neq('role', 'admin')
    .order('created_at', { ascending: false })
    .limit(50);

  if (res.error) {
    res = await supabase
      .from('profiles')
      .select(PROFILE_SELECT_FALLBACK)
      .neq('role', 'admin')
      .order('created_at', { ascending: false })
      .limit(50);
  }

  if (res.error) return [];
  return (res.data || []) as FlowProfile[];
}

async function fetchMissingOrderProfilesCapped(ids: string[]): Promise<FlowProfile[]> {
  const boundedIds = ids.slice(0, 50);
  if (boundedIds.length === 0) return [];
  let res: any = await supabase.from('profiles').select(PROFILE_SELECT).in('id', boundedIds);
  if (res.error) {
    res = await supabase.from('profiles').select(PROFILE_SELECT_FALLBACK).in('id', boundedIds);
  }
  if (res.error) return [];
  return (res.data || []) as FlowProfile[];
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

      // Egress-safe <=90-day window capped at 2000 orders & 50 profiles, scalar columns only
      const ninetyDaysAgo = new Date();
      ninetyDaysAgo.setDate(ninetyDaysAgo.getDate() - ORDER_HISTORY_DAYS);
      ninetyDaysAgo.setHours(0, 0, 0, 0);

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
              const r = rpcStats as Record<string, unknown>;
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
                pendingAmount: pendingWithdrawals.reduce((sum: number, w: { amount?: number | null }) => sum + (Number(w.amount) || 0), 0),
                completedCount: wCompletedRes.count || 0,
              },
              addBalanceStats: {
                pendingCount: pendingAb.length,
                pendingAmount: pendingAb.reduce((sum: number, r: { amount?: number | null }) => sum + (Number(r.amount) || 0), 0),
              },
            };
          };

          const loadOrderCounts = async (): Promise<OrderCountsSummary> => {
            try {
              return await fetchCanonicalAdminOrderCounts();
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
                .limit(200);
              if (activityError) return [];
              return (data || []) as DatedFlowRow[];
            } catch {
              return [];
            }
          };

          const [core, counts, ordersRes, recentProfiles, ticketsRes, productsRes, withdrawalsActivity, ticketsActivity] =
            await Promise.all([
              loadCoreStats(),
              loadOrderCounts(),
              supabase
                .from('orders')
                .select('id, order_number, user_id, customer_name, total_amount, order_status, delivery_status, created_at')
                .gte('created_at', ninetyDaysAgo.toISOString())
                .order('created_at', { ascending: false })
                .limit(2000),
              fetchRecentProfilesCapped(),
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

          const orders = (ordersRes.data || []) as RecentOrderSummary[];
          const profileMap: Record<string, FlowProfile> = {};
          recentProfiles.forEach((profile) => {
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
            const extraProfiles = await fetchMissingOrderProfilesCapped(missingIds);
            extraProfiles.forEach((profile) => {
              if (profile?.id) profileMap[profile.id] = profile;
            });
          }

          const resellerProfiles = recentProfiles.filter(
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
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'ডাটা লোড করতে ব্যর্থ হয়েছে';
      console.error('Error loading admin stats:', err);
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStats(false);
    const handleOrderChange = () => {
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.adminOverviewStats });
      void loadStats(true);
    };
    window.addEventListener('bexo_orders_updated', handleOrderChange);
    window.addEventListener('bexo_order_placed', handleOrderChange);
    return () => {
      window.removeEventListener('bexo_orders_updated', handleOrderChange);
      window.removeEventListener('bexo_order_placed', handleOrderChange);
    };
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

    const rows: unknown[][] = [
      ['Metric', 'Value'],
      ['Generated at', new Date().toLocaleString()],
      ['Total accounts', stats.total],
      ['Active resellers', stats.active],
      ['Suspended accounts', stats.suspended],
      ['Recent resellers (capped latest 50)', newUsers.length],
      ['New resellers in sample (last 30 days)', newUsersLast30],
      ['Orders (total)', orderCounts.all],
      ['Pending orders', orderCounts.pending],
      ['Processing orders', orderCounts.processing],
      ['Shipped orders', orderCounts.shipped],
      ['Delivered orders', orderCounts.delivered],
      ['Cancelled orders', orderCounts.cancelled],
      ['Returned orders', orderCounts.returned],
      ['Pending withdrawals', withdrawalStats.pendingCount],
      ['Pending withdrawal amount (BDT)', withdrawalStats.pendingAmount],
      ['Completed withdrawals', withdrawalStats.completedCount],
      ['Pending balance requests', addBalanceStats.pendingCount],
      ['Pending balance amount (BDT)', addBalanceStats.pendingAmount],
      [],
      ['Recent orders (last 90 days snapshot)'],
      ['Order number', 'Customer', 'Status', 'Amount (BDT)', 'Created at'],
      ...recentOrders.slice(0, 50).map((order) => [
        order.order_number || order.id,
        order.customer_name || '',
        order.order_status || order.delivery_status || 'Pending',
        Number(order.total_amount) || 0,
        order.created_at,
      ]),
      [],
      ['Reseller flow records (last 90 days)'],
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

    downloadCsvFile(
      `bexobd-operations-${getLocalDateKey(new Date())}.csv`,
      ['BexoBD operations report', ''],
      rows
    );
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
