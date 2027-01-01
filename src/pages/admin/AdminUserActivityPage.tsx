import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  Search,
  RefreshCw,
  Clock,
  Users,
  X,
  ChevronLeft,
  ChevronRight,
  AlertTriangle,
  ArrowLeft,
  Shield,
  CalendarClock,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { toBengaliNumber } from '../../data/categoryCatalog';
import {
  ACTIVITY_EVENT_META,
  formatDhakaDateTime,
  formatRelativeDhakaTime,
  type ActivityEventType,
} from '../../lib/activityLogService';
import { GlassButton } from '@/components/liquid-glass';

interface UserActivityRow {
  id: string;
  email: string;
  personal_name: string | null;
  business_name: string | null;
  mobile_number: string | null;
  avatar_url: string | null;
  role: string;
  account_status: string | null;
  order_count: number | null;
  wallet_balance: number | null;
  created_at: string;
  last_sign_in_at: string | null;
  last_active_at: string | null;
  total_count: number;
}

interface TimelineEventRow {
  id: string;
  event_type: ActivityEventType | string;
  meta: Record<string, any> | null;
  created_at: string;
  total_count?: number;
}

const PAGE_SIZE = 50;

function RelativeTimeBadge({ iso }: { iso?: string | null }) {
  const { text, tooltip, tone } = formatRelativeDhakaTime(iso);
  const toneClass =
    tone === 'emerald'
      ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border-emerald-200/80 dark:border-emerald-900/60'
      : tone === 'blue'
      ? 'bg-blue-50 dark:bg-blue-950/40 text-[#104b98] dark:text-blue-400 border-blue-200/80 dark:border-blue-900/60'
      : tone === 'amber'
      ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border-amber-200/80 dark:border-amber-900/60'
      : 'bg-zinc-100 dark:bg-zinc-800/80 text-zinc-600 dark:text-zinc-400 border-zinc-200 dark:border-zinc-700';

  return (
    <span
      title={tooltip}
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium border tabular-nums ${toneClass}`}
    >
      <Clock className="w-3 h-3 shrink-0" strokeWidth={1.5} />
      <span>{text}</span>
    </span>
  );
}

function summarizeEventMeta(eventType: string, meta?: Record<string, any> | null): string {
  if (!meta || typeof meta !== 'object') return '';
  if (eventType === 'order_placed') {
    const num = meta.order_number ? `#${meta.order_number}` : '';
    const amt = meta.total_amount !== undefined ? `৳${toBengaliNumber(meta.total_amount)}` : '';
    return [num, amt].filter(Boolean).join(' • ');
  }
  if (eventType === 'wallet_change') {
    const trx = meta.trx_type === 'debit' ? '-' : '+';
    const amt = meta.amount !== undefined ? `${trx}৳${toBengaliNumber(meta.amount)}` : '';
    const ref = meta.reference_type ? String(meta.reference_type) : '';
    return [amt, ref].filter(Boolean).join(' • ');
  }
  if (eventType === 'ticket_created') {
    const tNum = meta.ticket_number ? `#${meta.ticket_number}` : '';
    const prio = meta.priority ? String(meta.priority) : '';
    return [tNum, prio].filter(Boolean).join(' • ');
  }
  if (eventType === 'profile_updated') {
    const section = meta.section ? String(meta.section) : '';
    const fields = Array.isArray(meta.fields) ? meta.fields.join(', ') : '';
    return [section, fields].filter(Boolean).join(': ');
  }
  if (eventType === 'login' && meta.method) {
    return `মেথড: ${String(meta.method)}`;
  }
  return '';
}

function isRpcMissingError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return (
    code === '42883' ||
    code === 'PGRST202' ||
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('could not find the function') ||
    msg.includes('does not exist')
  );
}

export default function AdminUserActivityPage() {
  const [rows, setRows] = useState<UserActivityRow[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [migrationPending, setMigrationPending] = useState(false);

  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'reseller' | 'admin'>('all');
  const [activityFilter, setActivityFilter] = useState<'all' | 'today' | '7d' | 'inactive_30d'>('all');
  const [sortBy, setSortBy] = useState<'last_login_desc' | 'last_active_desc'>('last_login_desc');
  const [page, setPage] = useState(1);

  // Timeline modal state
  const [activeUser, setActiveUser] = useState<UserActivityRow | null>(null);
  const [timelineEvents, setTimelineEvents] = useState<TimelineEventRow[]>([]);
  const [timelinePage, setTimelinePage] = useState(1);
  const [timelineTotal, setTimelineTotal] = useState(0);
  const [timelineLoading, setTimelineLoading] = useState(false);
  const [timelineError, setTimelineError] = useState<string | null>(null);

  // 400ms debounced search
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 400);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const fetchActivityList = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    setMigrationPending(false);

    try {
      const { data, error } = await supabase.rpc('admin_get_users_activity', {
        p_search: debouncedSearch || null,
        p_role_filter: roleFilter,
        p_activity_filter: activityFilter,
        p_sort_by: sortBy,
        p_page: page,
      });

      if (error) {
        if (isRpcMissingError(error)) {
          setMigrationPending(true);
          setRows([]);
          setTotalCount(0);
        } else {
          setErrorMsg(error.message || 'ইউজার অ্যাক্টিভিটি ডেটা লোড করা যায়নি।');
        }
        return;
      }

      const list = Array.isArray(data) ? (data as UserActivityRow[]) : [];
      setRows(list);
      setTotalCount(list.length > 0 ? Number(list[0].total_count || list.length) : 0);
    } catch (err: any) {
      setErrorMsg(err?.message || 'নেটওয়ার্ক সমস্যার কারণে ডেটা লোড হয়নি।');
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, roleFilter, activityFilter, sortBy, page]);

  useEffect(() => {
    void fetchActivityList();
  }, [fetchActivityList]);

  const fetchUserTimeline = useCallback(async (targetUser: UserActivityRow, targetPage: number) => {
    setTimelineLoading(true);
    setTimelineError(null);

    try {
      const { data, error } = await supabase.rpc('admin_get_user_activity_timeline', {
        p_target_user_id: targetUser.id,
        p_page: targetPage,
      });

      if (!error) {
        const events = Array.isArray(data) ? (data as TimelineEventRow[]) : [];
        setTimelineEvents(events);
        setTimelineTotal(events.length > 0 ? Number(events[0].total_count || events.length) : 0);
        return;
      }

      // Fallback direct table query if timeline RPC missing but table exists
      const from = (targetPage - 1) * PAGE_SIZE;
      const to = from + PAGE_SIZE - 1;
      const { data: tableRows, count, error: tableErr } = await supabase
        .from('user_activity_log')
        .select('id, event_type, meta, created_at', { count: 'exact' })
        .eq('user_id', targetUser.id)
        .order('created_at', { ascending: false })
        .range(from, to);

      if (tableErr) {
        setTimelineError(
          isRpcMissingError(tableErr)
            ? 'অ্যাক্টিভিটি লগ টেবিল বা RPC এখনো কনফিগার করা হয়নি।'
            : tableErr.message
        );
        setTimelineEvents([]);
        setTimelineTotal(0);
        return;
      }

      setTimelineEvents((tableRows || []) as TimelineEventRow[]);
      setTimelineTotal(count || 0);
    } catch (err: any) {
      setTimelineError(err?.message || 'টাইমলাইন লোড করা যায়নি।');
    } finally {
      setTimelineLoading(false);
    }
  }, []);

  const handleOpenTimeline = (userRow: UserActivityRow) => {
    setActiveUser(userRow);
    setTimelinePage(1);
    void fetchUserTimeline(userRow, 1);
  };

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const timelineTotalPages = Math.max(1, Math.ceil(timelineTotal / PAGE_SIZE));

  return (
    <div className="space-y-5 pb-16">
      {/* PAGE HEADER */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 p-5 rounded-xl">
        <div className="flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-[10px] bg-orange-50 dark:bg-orange-950/50 border border-orange-200/80 dark:border-orange-900/60 text-[#c2410c] dark:text-orange-400 flex items-center justify-center shrink-0">
            <Activity className="w-5 h-5" strokeWidth={1.5} />
          </div>
          <div>
            <h1 className="text-lg font-bold text-zinc-900 dark:text-zinc-100 tracking-tight">
              ইউজার অ্যাক্টিভিটি ও লাস্ট লগইন
            </h1>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              রিসেলারদের শেষ লগইন, সর্বশেষ অ্যাক্টিভিটি (Asia/Dhaka) এবং বিস্তারিত ইভেন্ট টাইমলাইন
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Link
            to="/admin/users"
            className="h-9 px-3.5 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs font-medium transition-colors flex items-center gap-1.5"
          >
            <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span>ইউজার ৩৬০°</span>
          </Link>
          <GlassButton
            type="button"
            onClick={() => void fetchActivityList()}
            disabled={loading}
            className="h-9 px-3.5 bg-orange-50 dark:bg-orange-950/40 hover:bg-orange-100/80 dark:hover:bg-orange-950/60 text-[#c2410c] dark:text-orange-400 border border-orange-200/80 dark:border-orange-900/60 rounded-[10px] text-xs font-medium transition-colors flex items-center gap-2 cursor-pointer disabled:opacity-50"
           material="tinted" tint={0.5}>
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} strokeWidth={1.5} />
            <span>রিফ্রেশ</span>
          </GlassButton>
        </div>
      </div>

      {/* MIGRATION PENDING NOTICE */}
      {migrationPending && (
        <div className="p-4 bg-amber-50/90 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 rounded-xl flex items-start gap-3 text-xs text-amber-900 dark:text-amber-200">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" strokeWidth={1.5} />
          <div className="space-y-1">
            <p className="font-semibold">ডাটাবেজ মাইগ্রেশন এখনো রান করা হয়নি</p>
            <p className="text-amber-800/90 dark:text-amber-300/90 leading-relaxed">
              Supabase SQL Editor-এ <code className="font-mono px-1 py-0.5 rounded bg-amber-100 dark:bg-amber-900/50">user_activity_log</code> এবং{' '}
              <code className="font-mono px-1 py-0.5 rounded bg-amber-100 dark:bg-amber-900/50">admin_get_users_activity</code> RPC অনুমোদন করে রান করার পর এখানে সব ইউজারের লাস্ট লগইন ও অ্যাক্টিভিটি দেখতে পাবেন।
            </p>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="p-3.5 bg-rose-50/80 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-300 rounded-xl text-xs font-medium flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" strokeWidth={1.5} />
            <span>{errorMsg}</span>
          </div>
          <GlassButton
            type="button"
            onClick={() => void fetchActivityList()}
            className="px-2.5 py-1 rounded-[8px] bg-white dark:bg-zinc-900 border border-rose-200 dark:border-rose-800 text-xs font-semibold cursor-pointer"
           material="tinted" tint={0.5}>
            আবার চেষ্টা করুন
          </GlassButton>
        </div>
      )}

      {/* FILTER & SORT TOOLBAR */}
      <div className="flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 p-3 rounded-xl">
        <div className="relative w-full lg:w-80">
          <Search className="w-4 h-4 text-zinc-400 dark:text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" strokeWidth={1.5} />
          <input
            type="text"
            placeholder="ইমেইল, নাম বা শপের নাম দিয়ে খুঁজুন..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 text-xs rounded-[10px] pl-9 pr-3 focus:border-[#c2410c] focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={roleFilter}
            onChange={(e) => {
              setRoleFilter(e.target.value as 'all' | 'reseller' | 'admin');
              setPage(1);
            }}
            className="h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 text-xs font-medium rounded-[10px] px-3 focus:border-[#c2410c] focus:outline-none cursor-pointer"
          >
            <option value="all">সব রোল</option>
            <option value="reseller">Reseller</option>
            <option value="admin">Admin</option>
          </select>

          <select
            value={activityFilter}
            onChange={(e) => {
              setActivityFilter(e.target.value as 'all' | 'today' | '7d' | 'inactive_30d');
              setPage(1);
            }}
            className="h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 text-xs font-medium rounded-[10px] px-3 focus:border-[#c2410c] focus:outline-none cursor-pointer"
          >
            <option value="all">সব সময়</option>
            <option value="today">আজ সক্রিয়</option>
            <option value="7d">গত ৭ দিন</option>
            <option value="inactive_30d">৩০+ দিন নিষ্ক্রিয়</option>
          </select>

          <select
            value={sortBy}
            onChange={(e) => {
              setSortBy(e.target.value as 'last_login_desc' | 'last_active_desc');
              setPage(1);
            }}
            className="h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 text-xs font-medium rounded-[10px] px-3 focus:border-[#c2410c] focus:outline-none cursor-pointer"
          >
            <option value="last_login_desc">সর্বশেষ লগইন অনুযায়ী</option>
            <option value="last_active_desc">সর্বশেষ অ্যাক্টিভিটি অনুযায়ী</option>
          </select>
        </div>
      </div>

      {/* DATA TABLE / MOBILE LIST */}
      {loading ? (
        <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-10 text-center text-xs text-zinc-500 dark:text-zinc-400 flex items-center justify-center gap-2">
          <RefreshCw className="w-4 h-4 animate-spin text-[#c2410c]" strokeWidth={1.5} />
          <span>ইউজার অ্যাক্টিভিটি লোড হচ্ছে...</span>
        </div>
      ) : rows.length === 0 ? (
        <div className="p-12 text-center text-zinc-400 dark:text-zinc-500 text-xs bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl flex flex-col items-center gap-2">
          <Users className="w-8 h-8 text-zinc-300 dark:text-zinc-700" strokeWidth={1.5} />
          <span>কোনো ইউজার পাওয়া যায়নি।</span>
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden md:block bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-zinc-50 dark:bg-zinc-900/70 border-b border-zinc-200 dark:border-zinc-800 text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                    <th className="py-3 px-4">ইউজার ও শপ</th>
                    <th className="py-3 px-3">রোল ও স্ট্যাটাস</th>
                    <th className="py-3 px-3 text-right">অর্ডার</th>
                    <th className="py-3 px-4">LAST LOGIN</th>
                    <th className="py-3 px-4">LAST ACTIVE</th>
                    <th className="py-3 px-4 text-right">টাইমলাইন</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
                  {rows.map((row) => (
                    <tr
                      key={row.id}
                      onClick={() => handleOpenTimeline(row)}
                      className="hover:bg-orange-50/40 dark:hover:bg-orange-950/15 transition-colors cursor-pointer"
                    >
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-9 h-9 rounded-[8px] bg-orange-50 dark:bg-orange-950/50 border border-orange-200/80 dark:border-orange-900/60 text-[#c2410c] dark:text-orange-400 font-semibold flex items-center justify-center shrink-0 overflow-hidden">
                            {row.avatar_url ? (
                              <img
                                src={row.avatar_url}
                                alt=""
                                width={36}
                                height={36}
                                loading="lazy"
                                decoding="async"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              row.personal_name?.charAt(0)?.toUpperCase() || 'U'
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                              {row.personal_name || 'নাম নেই'}
                              {row.business_name ? (
                                <span className="text-zinc-400 dark:text-zinc-500 font-normal"> • {row.business_name}</span>
                              ) : null}
                            </p>
                            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate tabular-nums">
                              {row.email}
                              {row.mobile_number ? ` • ${row.mobile_number}` : ''}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="flex items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold uppercase bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300">
                            {row.role || 'reseller'}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-medium ${
                              (row.account_status || 'active') === 'active'
                                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400'
                                : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400'
                            }`}
                          >
                            {row.account_status || 'active'}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-semibold text-zinc-800 dark:text-zinc-200 tabular-nums">
                        {toBengaliNumber(row.order_count || 0)}
                      </td>
                      <td className="py-3 px-4">
                        <div className="space-y-1">
                          <RelativeTimeBadge iso={row.last_sign_in_at} />
                          {row.last_sign_in_at && (
                            <p className="text-[10px] text-zinc-400 dark:text-zinc-500 tabular-nums">
                              {formatDhakaDateTime(row.last_sign_in_at)}
                            </p>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="space-y-1">
                          <RelativeTimeBadge iso={row.last_active_at} />
                          {row.last_active_at && (
                            <p className="text-[10px] text-zinc-400 dark:text-zinc-500 tabular-nums">
                              {formatDhakaDateTime(row.last_active_at)}
                            </p>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[8px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-[11px] font-medium text-zinc-700 dark:text-zinc-300">
                          <CalendarClock className="w-3.5 h-3.5 text-[#c2410c]" strokeWidth={1.5} />
                          দেখুন
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Cards */}
          <div className="grid grid-cols-1 gap-3 md:hidden">
            {rows.map((row) => (
              <GlassButton
                key={row.id}
                type="button"
                onClick={() => handleOpenTimeline(row)}
                className="w-full text-left p-4 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl space-y-3 cursor-pointer hover:border-[#c2410c]/50 transition-colors"
               material="tinted" tint={0.5}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h4 className="font-semibold text-sm text-zinc-900 dark:text-zinc-100 truncate">
                      {row.personal_name || 'নাম নেই'}
                    </h4>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                      {row.email}
                    </p>
                  </div>
                  <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold uppercase bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 shrink-0">
                    {row.role || 'reseller'}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-zinc-100 dark:border-zinc-800/80 text-xs">
                  <div>
                    <span className="text-[10px] text-zinc-400 dark:text-zinc-500 block uppercase mb-1">LAST LOGIN</span>
                    <RelativeTimeBadge iso={row.last_sign_in_at} />
                  </div>
                  <div>
                    <span className="text-[10px] text-zinc-400 dark:text-zinc-500 block uppercase mb-1">LAST ACTIVE</span>
                    <RelativeTimeBadge iso={row.last_active_at} />
                  </div>
                </div>
              </GlassButton>
            ))}
          </div>
        </>
      )}

      {/* PAGINATION (50 PER PAGE) */}
      {totalPages > 1 && (
        <div className="p-4 border border-zinc-200 dark:border-zinc-800 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-[#111113] text-xs">
          <span className="text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
            মোট {toBengaliNumber(totalCount)} জন ইউজারের মধ্যে {toBengaliNumber((page - 1) * PAGE_SIZE + 1)}–{toBengaliNumber(Math.min(page * PAGE_SIZE, totalCount))} দেখাচ্ছে (পৃষ্ঠা {toBengaliNumber(page)} / {toBengaliNumber(totalPages)})
          </span>
          <div className="flex items-center gap-2">
            <GlassButton
              type="button"
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="h-8 px-3 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 rounded-[8px] disabled:opacity-50 text-xs font-medium cursor-pointer transition-colors flex items-center gap-1"
             size="sm" material="tinted" tint={0.5}>
              <ChevronLeft className="w-3.5 h-3.5" strokeWidth={1.5} />
              আগে
            </GlassButton>
            <GlassButton
              type="button"
              disabled={page >= totalPages || loading}
              onClick={() => setPage((p) => p + 1)}
              className="h-8 px-3 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 rounded-[8px] disabled:opacity-50 text-xs font-medium cursor-pointer transition-colors flex items-center gap-1"
             size="sm" material="tinted" tint={0.5}>
              পরে
              <ChevronRight className="w-3.5 h-3.5" strokeWidth={1.5} />
            </GlassButton>
          </div>
        </div>
      )}

      {/* USER ACTIVITY TIMELINE MODAL */}
      {activeUser && (
        <div className="fixed inset-0 bg-zinc-950/50 z-50 flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl w-full max-w-2xl shadow-sm overflow-hidden my-auto max-h-[88vh] flex flex-col">
            <div className="p-4 sm:p-5 bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-base font-bold text-zinc-900 dark:text-zinc-100 truncate">
                    {activeUser.personal_name || 'ইউজার'} — অ্যাক্টিভিটি টাইমলাইন
                  </h3>
                  <span className="px-2 py-0.5 text-[10px] font-semibold uppercase rounded-md bg-zinc-200/70 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300">
                    {activeUser.role}
                  </span>
                </div>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 truncate tabular-nums">
                  {activeUser.email} • শেষ লগইন: {formatDhakaDateTime(activeUser.last_sign_in_at)}
                </p>
              </div>

              <GlassButton
                type="button"
                onClick={() => setActiveUser(null)}
                className="p-2 hover:bg-zinc-200/60 dark:hover:bg-zinc-800 rounded-[8px] text-zinc-500 dark:text-zinc-400 cursor-pointer"
                aria-label="বন্ধ করুন"
               tint={0.5}>
                <X className="w-4 h-4" strokeWidth={1.5} />
              </GlassButton>
            </div>

            <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-2.5 text-xs">
              {timelineLoading ? (
                <div className="py-10 text-center text-zinc-500 dark:text-zinc-400 flex items-center justify-center gap-2">
                  <RefreshCw className="w-4 h-4 animate-spin text-[#c2410c]" strokeWidth={1.5} />
                  <span>টাইমলাইন লোড হচ্ছে...</span>
                </div>
              ) : timelineError ? (
                <div className="p-4 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 rounded-xl text-rose-700 dark:text-rose-300">
                  {timelineError}
                </div>
              ) : timelineEvents.length === 0 ? (
                <div className="py-10 text-center text-zinc-400 dark:text-zinc-500 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl flex flex-col items-center gap-2">
                  <Shield className="w-7 h-7 text-zinc-300 dark:text-zinc-700" strokeWidth={1.5} />
                  <span>এই ইউজারের এখনো কোনো লগড অ্যাক্টিভিটি ইভেন্ট নেই।</span>
                </div>
              ) : (
                timelineEvents.map((ev) => {
                  const evMeta = ACTIVITY_EVENT_META[ev.event_type as ActivityEventType] || {
                    label: ev.event_type,
                    badgeClass: 'bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700',
                  };
                  const summary = summarizeEventMeta(ev.event_type, ev.meta);
                  return (
                    <div
                      key={ev.id}
                      className="p-3 bg-zinc-50/70 dark:bg-zinc-900/60 border border-zinc-200/80 dark:border-zinc-800 rounded-[10px] flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className={`px-2 py-0.5 rounded-md text-[11px] font-semibold border shrink-0 ${evMeta.badgeClass}`}>
                          {evMeta.label}
                        </span>
                        {summary ? (
                          <span className="text-zinc-700 dark:text-zinc-300 truncate">{summary}</span>
                        ) : (
                          <span className="text-zinc-400 dark:text-zinc-500">—</span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <RelativeTimeBadge iso={ev.created_at} />
                        <span className="text-[10px] text-zinc-400 dark:text-zinc-500 tabular-nums">
                          {formatDhakaDateTime(ev.created_at)}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {timelineTotalPages > 1 && (
              <div className="p-3.5 bg-zinc-50 dark:bg-zinc-900 border-t border-zinc-200 dark:border-zinc-800 flex items-center justify-between text-xs shrink-0">
                <span className="text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
                  পৃষ্ঠা {toBengaliNumber(timelinePage)} / {toBengaliNumber(timelineTotalPages)}
                </span>
                <div className="flex items-center gap-2">
                  <GlassButton
                    type="button"
                    disabled={timelinePage <= 1 || timelineLoading}
                    onClick={() => {
                      const next = Math.max(1, timelinePage - 1);
                      setTimelinePage(next);
                      void fetchUserTimeline(activeUser, next);
                    }}
                    className="h-8 px-3 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[8px] disabled:opacity-50 cursor-pointer"
                   size="sm" material="tinted" tint={0.5}>
                    আগে
                  </GlassButton>
                  <GlassButton
                    type="button"
                    disabled={timelinePage >= timelineTotalPages || timelineLoading}
                    onClick={() => {
                      const next = timelinePage + 1;
                      setTimelinePage(next);
                      void fetchUserTimeline(activeUser, next);
                    }}
                    className="h-8 px-3 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[8px] disabled:opacity-50 cursor-pointer"
                   size="sm" material="tinted" tint={0.5}>
                    পরে
                  </GlassButton>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
