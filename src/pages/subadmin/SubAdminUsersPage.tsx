import { useState, useEffect, useCallback } from 'react';
import {
  Search,
  RefreshCw,
  Users,
  User as UserIcon,
  X,
  Phone,
  MessageSquare,
  AlertTriangle,
  ShieldCheck,
  Clock,
  CheckCircle,
  Ban,
  ListOrdered,
  ShoppingBag,
  ArrowUpRight,
  Eye,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { toBengaliNumber } from '../../data/categoryCatalog';
import { normalizeUserRole } from '../../lib/authUtils';
import { GlassButton } from '@/components/liquid-glass';

const USER_SELECT_COLUMNS =
  'id, email, personal_name, business_name, mobile_number, whatsapp_number, district, address, avatar_url, role, account_status, profile_completed, referral_code, referred_by_code, created_at';

function sanitizeSearchTerm(raw: string): string {
  return raw.trim().replace(/[,()*%]/g, ' ').replace(/\s+/g, ' ').trim();
}

export default function SubAdminUsersPage() {
  const [users, setUsers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [totalCount, setTotalCount] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 20;

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selectedUser, setSelectedUser] = useState<any | null>(null);
  const [activeTab, setActiveTab] = useState<'profile' | 'orders' | 'referrals'>('profile');
  const [userOrders, setUserOrders] = useState<any[]>([]);
  const [userReferrals, setUserReferrals] = useState<any[]>([]);
  const [loadingDetails, setLoadingDetails] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 250);
    return () => clearTimeout(t);
  }, [search]);

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    setLoadError(null);

    try {
      // Try server-side scoped read endpoint first
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData?.session?.access_token;
      if (accessToken) {
        const params = new URLSearchParams({
          page: String(page),
          pageSize: String(pageSize),
          role: roleFilter,
          status: statusFilter,
        });
        if (debouncedSearch.trim()) params.set('q', debouncedSearch.trim());

        try {
          const resp = await fetch(`/api/sub-admin/users?${params.toString()}`, {
            headers: { Authorization: `Bearer ${accessToken}` },
          });
          if (resp.ok) {
            const payload = await resp.json();
            if (payload?.success && Array.isArray(payload.users)) {
              setUsers(payload.users);
              setTotalCount(Number(payload.totalCount) || payload.users.length);
              setLoading(false);
              return;
            }
          }
        } catch {
          // Fall back to direct Supabase query below
        }
      }

      const from = (page - 1) * pageSize;
      const to = from + pageSize - 1;
      let query = supabase
        .from('profiles')
        .select(USER_SELECT_COLUMNS, { count: 'exact' });

      const cleanSearch = sanitizeSearchTerm(debouncedSearch);
      if (cleanSearch) {
        query = query.or(
          `email.ilike.%${cleanSearch}%,personal_name.ilike.%${cleanSearch}%,business_name.ilike.%${cleanSearch}%,mobile_number.ilike.%${cleanSearch}%,referral_code.ilike.%${cleanSearch}%,district.ilike.%${cleanSearch}%`
        );
      }

      if (roleFilter !== 'all') {
        query = query.eq('role', roleFilter);
      }

      if (statusFilter !== 'all') {
        if (statusFilter === 'active') {
          query = query.or('account_status.eq.active,account_status.is.null');
        } else {
          query = query.eq('account_status', statusFilter);
        }
      }

      const { data, count, error } = await query
        .order('created_at', { ascending: false })
        .range(from, to);

      if (error) {
        setLoadError(`ইউজার তালিকা লোড করতে ব্যর্থ হয়েছে: ${error.message}`);
      } else {
        setUsers(data || []);
        setTotalCount(count ?? (data?.length || 0));
      }
    } catch (err: any) {
      setLoadError(`ইউজার তালিকা লোড করতে ব্যর্থ হয়েছে: ${err?.message || 'অজানা ত্রুটি'}`);
    } finally {
      setLoading(false);
    }
  }, [page, debouncedSearch, roleFilter, statusFilter]);

  useEffect(() => {
    void fetchUsers();
  }, [fetchUsers]);

  const loadUserDetails = useCallback(async (targetUser: any) => {
    setLoadingDetails(true);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData?.session?.access_token;
      if (accessToken) {
        try {
          const resp = await fetch(`/api/sub-admin/users/${encodeURIComponent(targetUser.id)}`, {
            headers: { Authorization: `Bearer ${accessToken}` },
          });
          if (resp.ok) {
            const payload = await resp.json();
            if (payload?.success) {
              setUserOrders(Array.isArray(payload.orders) ? payload.orders : []);
              setUserReferrals(Array.isArray(payload.referrals) ? payload.referrals : []);
              setLoadingDetails(false);
              return;
            }
          }
        } catch {
          // Fall back to direct Supabase queries below
        }
      }

      const { data: orders } = await supabase
        .from('orders')
        .select('id, order_number, order_status, delivery_status, customer_name, customer_phone, total_amount, reseller_profit, created_at')
        .eq('user_id', targetUser.id)
        .order('created_at', { ascending: false })
        .limit(50);
      setUserOrders(orders || []);

      if (targetUser.referral_code) {
        const { data: refs } = await supabase
          .from('profiles')
          .select('id, personal_name, email, mobile_number, created_at, role')
          .eq('referred_by_code', targetUser.referral_code)
          .order('created_at', { ascending: false });
        setUserReferrals(refs || []);
      } else {
        setUserReferrals([]);
      }
    } finally {
      setLoadingDetails(false);
    }
  }, []);

  useEffect(() => {
    if (selectedUser?.id) {
      void loadUserDetails(selectedUser);
    }
  }, [selectedUser, loadUserDetails]);

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const rangeStart = totalCount === 0 ? 0 : (page - 1) * pageSize + 1;
  const rangeEnd = Math.min(page * pageSize, totalCount);

  const deliveredCount = userOrders.filter(
    (o) =>
      String(o.order_status || '').toLowerCase() === 'delivered' ||
      String(o.delivery_status || '').toLowerCase() === 'delivered'
  ).length;
  const totalProfit = userOrders.reduce((sum, o) => sum + (Number(o.reseller_profit) || 0), 0);

  return (
    <div className="space-y-5 pb-14">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 p-5 rounded-xl">
        <div className="flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-[10px] bg-blue-50 dark:bg-blue-950/50 border border-blue-200/80 dark:border-blue-900/60 text-[#104b98] dark:text-blue-400 flex items-center justify-center shrink-0">
            <Users className="w-5 h-5" strokeWidth={1.5} />
          </div>
          <div>
            <h1 className="text-lg font-bold text-zinc-900 dark:text-zinc-100 tracking-tight">ইউজার ডিরেক্টরি ও বিস্তারিত</h1>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 flex items-center gap-1.5">
              <Eye className="w-3.5 h-3.5 text-[#104b98]" strokeWidth={1.5} />
              <span>সাব অ্যাডমিন ভিউ-অনলি অ্যাক্সেস — ইউজার খুঁজুন ও সম্পূর্ণ প্রোফাইল দেখুন</span>
            </p>
          </div>
        </div>
        <GlassButton
          type="button"
          onClick={() => void fetchUsers()}
          disabled={loading}
          className="h-9 px-3.5 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs font-medium flex items-center gap-2 cursor-pointer shrink-0 disabled:opacity-50"
         material="tinted" tint={0.5}>
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-[#104b98]' : ''}`} strokeWidth={1.5} />
          <span>রিফ্রেশ তালিকা</span>
        </GlassButton>
      </div>

      {loadError && (
        <div className="p-3.5 bg-rose-50/80 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-300 rounded-xl text-xs font-medium flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" strokeWidth={1.5} />
          <span>{loadError}</span>
        </div>
      )}

      {/* Search & Filters */}
      <div className="flex flex-col lg:flex-row gap-3 items-center justify-between bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 p-3 rounded-xl">
        <div className="relative w-full lg:w-96">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" strokeWidth={1.5} />
          <input
            type="text"
            placeholder="নাম, শপ, মোবাইল, জেলা বা ইমেইল দিয়ে খুঁজুন..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 text-xs rounded-[10px] pl-9 pr-3 focus:border-[#104b98] focus:outline-none"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
          <select
            value={roleFilter}
            onChange={(e) => {
              setRoleFilter(e.target.value);
              setPage(1);
            }}
            className="h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 text-xs font-medium rounded-[10px] px-3 focus:border-[#104b98] focus:outline-none cursor-pointer"
          >
            <option value="all">সব রোল</option>
            <option value="reseller">Reseller</option>
            <option value="sub_admin">Sub Admin</option>
            <option value="admin">Admin</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 text-xs font-medium rounded-[10px] px-3 focus:border-[#104b98] focus:outline-none cursor-pointer"
          >
            <option value="all">সব স্ট্যাটাস</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
            <option value="banned">Banned</option>
          </select>
        </div>
      </div>

      {/* User Grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="h-44 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800" />
          ))}
        </div>
      ) : users.length === 0 ? (
        <div className="p-12 text-center text-zinc-400 text-xs bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl">
          কোনো ইউজার পাওয়া যায়নি।
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {users.map((u) => (
            <div
              key={u.id}
              className="p-4 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700 rounded-xl flex flex-col justify-between transition-colors"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-[10px] bg-blue-50 dark:bg-blue-950/50 text-[#104b98] dark:text-blue-400 border border-blue-200/80 dark:border-blue-900/60 flex items-center justify-center font-semibold text-sm shrink-0 overflow-hidden">
                      {u.avatar_url ? (
                        <img src={u.avatar_url} alt="" width={40} height={40} loading="lazy" className="w-full h-full object-cover" />
                      ) : (
                        u.personal_name?.charAt(0)?.toUpperCase() || 'U'
                      )}
                    </div>
                    <div className="min-w-0">
                      <h4 className="font-semibold text-zinc-900 dark:text-zinc-100 text-sm truncate">{u.personal_name || 'নাম নেই'}</h4>
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">{u.email}</p>
                    </div>
                  </div>
                  <StatusBadge status={u.account_status || 'active'} />
                </div>

                <div className="mt-3.5 pt-3 border-t border-zinc-100 dark:border-zinc-800/80 grid grid-cols-2 gap-2.5 text-xs">
                  <div>
                    <span className="text-[10px] text-zinc-400 font-medium block uppercase">শপ নাম</span>
                    <span className="font-medium text-zinc-800 dark:text-zinc-200 truncate block">{u.business_name || 'N/A'}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-zinc-400 font-medium block uppercase">মোবাইল</span>
                    <span className="font-mono text-zinc-800 dark:text-zinc-200 truncate block tabular-nums">{u.mobile_number || 'N/A'}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-zinc-400 font-medium block uppercase">জেলা</span>
                    <span className="text-zinc-700 dark:text-zinc-300 truncate block">{u.district || 'N/A'}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-zinc-400 font-medium block uppercase">রোল</span>
                    <span className="capitalize font-semibold text-[#104b98] dark:text-blue-400 block">
                      {normalizeUserRole(u.role).replace('_', ' ')}
                    </span>
                  </div>
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-zinc-100 dark:border-zinc-800/80">
                <GlassButton
                  type="button"
                  onClick={() => {
                    setSelectedUser(u);
                    setActiveTab('profile');
                  }}
                  className="w-full h-8 px-3 bg-blue-50 dark:bg-blue-950/40 hover:bg-blue-100/80 dark:hover:bg-blue-950/60 text-[#104b98] dark:text-blue-400 border border-blue-200/80 dark:border-blue-900/60 text-xs font-medium rounded-[8px] transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                 size="sm" material="tinted" tint={0.5}>
                  <UserIcon className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>বিস্তারিত দেখুন</span>
                </GlassButton>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Pagination */}
      {!loading && totalCount > 0 && (
        <div className="p-4 border border-zinc-200 dark:border-zinc-800 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-[#111113] text-xs">
          <span className="text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
            মোট {totalCount} টি ইউজারের মধ্যে {rangeStart} থেকে {rangeEnd} দেখাচ্ছে
          </span>
          {totalPages > 1 && (
            <div className="flex items-center gap-1.5">
              <GlassButton
                disabled={page === 1}
                onClick={() => setPage((p) => p - 1)}
                className="h-8 px-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[8px] disabled:opacity-50 cursor-pointer"
               size="sm" material="tinted" tint={0.5}>
                আগে
              </GlassButton>
              <span className="px-2 font-mono tabular-nums text-zinc-600 dark:text-zinc-300">
                {page} / {totalPages}
              </span>
              <GlassButton
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="h-8 px-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[8px] disabled:opacity-50 cursor-pointer"
               size="sm" material="tinted" tint={0.5}>
                পরে
              </GlassButton>
            </div>
          )}
        </div>
      )}

      {/* Read-only User Detail Modal */}
      {selectedUser && (
        <div className="fixed inset-0 bg-zinc-950/50 z-50 flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl w-full max-w-3xl overflow-hidden my-auto max-h-[90vh] flex flex-col">
            <div className="p-4 sm:p-5 bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-[10px] bg-blue-50 dark:bg-blue-950/50 border border-blue-200/80 text-[#104b98] dark:text-blue-400 flex items-center justify-center font-bold shrink-0 overflow-hidden">
                  {selectedUser.avatar_url ? (
                    <img src={selectedUser.avatar_url} alt="" className="w-full h-full object-cover" />
                  ) : (
                    selectedUser.personal_name?.charAt(0)?.toUpperCase() || 'U'
                  )}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-base font-bold text-zinc-900 dark:text-zinc-100 truncate">
                      {selectedUser.personal_name || 'N/A'}
                    </h3>
                    <StatusBadge status={selectedUser.account_status || 'active'} />
                  </div>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">{selectedUser.email}</p>
                </div>
              </div>
              <GlassButton
                type="button"
                onClick={() => setSelectedUser(null)}
                className="p-2 hover:bg-zinc-200/60 dark:hover:bg-zinc-800 rounded-[8px] text-zinc-500 cursor-pointer"
               tint={0.5}>
                <X className="w-4 h-4" strokeWidth={1.5} />
              </GlassButton>
            </div>

            <div className="grid grid-cols-3 gap-3 p-4 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 shrink-0 text-xs">
              <div className="bg-white dark:bg-[#111113] p-3 rounded-[10px] border border-zinc-200 dark:border-zinc-800">
                <div className="flex items-center justify-between text-zinc-500 mb-1">
                  <span className="text-[10px] uppercase">মোট অর্ডার</span>
                  <ShoppingBag className="w-3.5 h-3.5 text-[#104b98]" strokeWidth={1.5} />
                </div>
                <div className="text-base font-bold font-mono tabular-nums">{toBengaliNumber(userOrders.length)}</div>
              </div>
              <div className="bg-white dark:bg-[#111113] p-3 rounded-[10px] border border-zinc-200 dark:border-zinc-800">
                <div className="flex items-center justify-between text-zinc-500 mb-1">
                  <span className="text-[10px] uppercase">ডেলিভার্ড</span>
                  <CheckCircle className="w-3.5 h-3.5 text-emerald-600" strokeWidth={1.5} />
                </div>
                <div className="text-base font-bold font-mono tabular-nums text-emerald-600">{toBengaliNumber(deliveredCount)}</div>
              </div>
              <div className="bg-white dark:bg-[#111113] p-3 rounded-[10px] border border-zinc-200 dark:border-zinc-800">
                <div className="flex items-center justify-between text-zinc-500 mb-1">
                  <span className="text-[10px] uppercase">সেলস প্রফিট</span>
                  <ArrowUpRight className="w-3.5 h-3.5 text-[#c2410c]" strokeWidth={1.5} />
                </div>
                <div className="text-base font-bold font-mono tabular-nums">৳{toBengaliNumber(totalProfit)}</div>
              </div>
            </div>

            <div className="flex items-center gap-2 border-b border-zinc-200 dark:border-zinc-800 px-4 text-xs shrink-0">
              {[
                { id: 'profile', label: 'প্রোফাইল তথ্য', icon: UserIcon },
                { id: 'orders', label: `অর্ডার (${userOrders.length})`, icon: ListOrdered },
                { id: 'referrals', label: `রেফারেল (${userReferrals.length})`, icon: Users },
              ].map((tab) => {
                const Icon = tab.icon;
                return (
                  <GlassButton
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id as any)}
                    className={`py-3 px-3 font-semibold border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                      activeTab === tab.id
                        ? 'border-[#104b98] text-[#104b98] dark:text-blue-400'
                        : 'border-transparent text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200'
                    }`}
                   tint={0.5}>
                    <Icon className="w-4 h-4" strokeWidth={1.5} />
                    <span>{tab.label}</span>
                  </GlassButton>
                );
              })}
            </div>

            <div className="p-5 overflow-y-auto flex-1 text-xs space-y-4">
              {loadingDetails ? (
                <div className="py-10 text-center text-zinc-400 flex items-center justify-center gap-2">
                  <RefreshCw className="w-4 h-4 animate-spin text-[#104b98]" /> লোড হচ্ছে...
                </div>
              ) : activeTab === 'profile' ? (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                    <InfoBox label="বিজনেস / শপ নাম" value={selectedUser.business_name || 'N/A'} />
                    <InfoBox label="মোবাইল নম্বর" value={selectedUser.mobile_number || 'N/A'} />
                    <InfoBox label="হোয়াটসঅ্যাপ" value={selectedUser.whatsapp_number || 'N/A'} />
                    <InfoBox label="জেলা" value={selectedUser.district || 'N/A'} />
                    <InfoBox label="রোল" value={normalizeUserRole(selectedUser.role).replace('_', ' ')} />
                    <InfoBox label="প্রোফাইল" value={selectedUser.profile_completed ? 'সম্পন্ন' : 'অসম্পূর্ণ'} />
                    <InfoBox label="রেফারেল কোড" value={selectedUser.referral_code || 'N/A'} />
                    <InfoBox label="রেফারার কোড" value={selectedUser.referred_by_code || 'সরাসরি'} />
                    <InfoBox
                      label="রেজিস্ট্রেশন"
                      value={selectedUser.created_at ? new Date(selectedUser.created_at).toLocaleDateString('bn-BD') : 'N/A'}
                    />
                    <InfoBox label="ঠিকানা" value={selectedUser.address || 'N/A'} className="sm:col-span-2 md:col-span-3" />
                  </div>
                  <div className="flex flex-wrap gap-2 pt-3 border-t border-zinc-100 dark:border-zinc-800">
                    {selectedUser.mobile_number && (
                      <a
                        href={`tel:${selectedUser.mobile_number}`}
                        className="h-9 px-4 bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] font-medium flex items-center gap-1.5"
                      >
                        <Phone className="w-3.5 h-3.5 text-emerald-600" strokeWidth={1.5} />
                        <span>কল দিন</span>
                      </a>
                    )}
                    {selectedUser.whatsapp_number && (
                      <a
                        href={`https://wa.me/88${String(selectedUser.whatsapp_number).replace(/[^0-9]/g, '')}`}
                        target="_blank"
                        rel="noreferrer"
                        className="h-9 px-4 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/60 rounded-[10px] font-medium flex items-center gap-1.5"
                      >
                        <MessageSquare className="w-3.5 h-3.5" strokeWidth={1.5} />
                        <span>হোয়াটসঅ্যাপ</span>
                      </a>
                    )}
                  </div>
                </>
              ) : activeTab === 'orders' ? (
                userOrders.length === 0 ? (
                  <div className="p-8 text-center text-zinc-400 bg-zinc-50 dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800">
                    কোনো অর্ডার পাওয়া যায়নি।
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {userOrders.map((ord) => (
                      <div key={ord.id} className="p-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl flex items-center justify-between gap-3">
                        <div>
                          <div className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                            #{ord.order_number || String(ord.id).slice(0, 8)}
                          </div>
                          <div className="text-[11px] text-zinc-500 mt-0.5">
                            {ord.customer_name || 'N/A'} • {ord.order_status || ord.delivery_status || 'Pending'}
                          </div>
                        </div>
                        <div className="text-right font-mono tabular-nums">
                          <div className="font-bold">৳{toBengaliNumber(ord.total_amount || 0)}</div>
                          <div className="text-[11px] text-emerald-600">প্রফিট: ৳{toBengaliNumber(ord.reseller_profit || 0)}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )
              ) : userReferrals.length === 0 ? (
                <div className="p-8 text-center text-zinc-400 bg-zinc-50 dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800">
                  কোনো রেফারেল ইউজার পাওয়া যায়নি।
                </div>
              ) : (
                <div className="space-y-2.5">
                  {userReferrals.map((r) => (
                    <div key={r.id} className="p-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl flex items-center justify-between gap-3">
                      <div>
                        <div className="font-semibold text-zinc-900 dark:text-zinc-100">{r.personal_name || 'N/A'}</div>
                        <div className="text-[11px] text-zinc-500">{r.mobile_number || r.email}</div>
                      </div>
                      <span className="text-[11px] text-zinc-400 tabular-nums">
                        {r.created_at ? new Date(r.created_at).toLocaleDateString('bn-BD') : ''}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function InfoBox({ label, value, className = '' }: { label: string; value: string; className?: string }) {
  return (
    <div className={`bg-zinc-50 dark:bg-zinc-900 p-3 rounded-[10px] border border-zinc-200 dark:border-zinc-800 ${className}`}>
      <p className="text-[10px] text-zinc-400 font-medium uppercase mb-0.5">{label}</p>
      <p className="text-xs text-zinc-800 dark:text-zinc-200 font-medium">{value}</p>
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  if (status === 'suspended') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium rounded-md bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-400 border border-amber-200/80 dark:border-amber-900/60 shrink-0">
        <AlertTriangle className="w-3 h-3" strokeWidth={1.5} />
        Suspended
      </span>
    );
  }
  if (status === 'banned') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium rounded-md bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-400 border border-rose-200/80 dark:border-rose-900/60 shrink-0">
        <Ban className="w-3 h-3" strokeWidth={1.5} />
        Banned
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium rounded-md bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 border border-emerald-200/80 dark:border-emerald-900/60 shrink-0">
      <ShieldCheck className="w-3 h-3" strokeWidth={1.5} />
      Active
    </span>
  );
}
