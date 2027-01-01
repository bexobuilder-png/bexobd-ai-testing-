import React, { useState, useEffect, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { 
  Search, Filter, ShieldAlert, CheckCircle, Ban, AlertTriangle, X, Loader2, 
  User as UserIcon, Calendar, Mail, Phone, MapPin, RefreshCw, Wallet, 
  ShoppingBag, ListOrdered, ArrowUpRight, ArrowDownLeft, Plus, Minus, 
  Users, MessageSquare, ExternalLink, ShieldCheck, Copy, Check, Clock
} from 'lucide-react';
import { ADMIN_PRIMARY_EMAIL, isAuthorizedAdminEmail, normalizeUserRole } from '../../lib/authUtils';
import { toBengaliNumber } from '../../data/categoryCatalog';
import { walletLedgerService } from '../../lib/walletLedgerService';
import { notifyChangeEvent } from '../../lib/changeNotificationService';
import {
  DEFAULT_SUB_ADMIN_PERMISSIONS,
  SUB_ADMIN_PERMISSION_KEYS,
  SUB_ADMIN_PERMISSION_META,
  extractSubAdminPermissionsRow,
  normalizeSubAdminPermissions,
  type SubAdminPermissionKey,
  type SubAdminPermissions,
} from '../../../shared/subAdminPermissions';
import { GlassButton } from '@/components/liquid-glass';

const ADMIN_USER_SELECT =
  'id, email, personal_name, business_name, mobile_number, whatsapp_number, district, address, avatar_url, role, account_status, profile_completed, referral_code, referred_by_code, created_at';

function sanitizeSearchTerm(raw: string): string {
  return raw.trim().replace(/[,()*%]/g, ' ').replace(/\s+/g, ' ').trim();
}

export default function AdminUserManagement() {
  const [searchParams] = useSearchParams();
  const [users, setUsers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [totalCount, setTotalCount] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number | 'all'>(20);

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [profileStatusFilter, setProfileStatusFilter] = useState<'all' | 'complete' | 'incomplete'>('all');

  const [selectedUser, setSelectedUser] = useState<any | null>(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [newUserId, setNewUserId] = useState<string | null>(null);
  const [banConfirmUser, setBanConfirmUser] = useState<any | null>(null);
  const [roleConfirmState, setRoleConfirmState] = useState<{ user: any; nextRole: 'reseller' | 'sub_admin' } | null>(null);
  const [roleActionLoading, setRoleActionLoading] = useState(false);
  const [roleFeedback, setRoleFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [subAdminPerms, setSubAdminPerms] = useState<SubAdminPermissions>(DEFAULT_SUB_ADMIN_PERMISSIONS);
  const [subAdminPermsLoading, setSubAdminPermsLoading] = useState(false);
  const [subAdminPermsSaving, setSubAdminPermsSaving] = useState(false);
  const [subAdminPermsFeedback, setSubAdminPermsFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // User 360 Details State
  const [userDetailsTab, setUserDetailsTab] = useState<'profile' | 'orders' | 'transactions' | 'referrals'>('profile');
  const [userOrders, setUserOrders] = useState<any[]>([]);
  const [userTransactions, setUserTransactions] = useState<any[]>([]);
  const [userReferrals, setUserReferrals] = useState<any[]>([]);
  const [userLiveBalance, setUserLiveBalance] = useState<number>(0);
  const [userStats, setUserStats] = useState({
    totalOrders: 0,
    deliveredOrders: 0,
    totalSpent: 0,
    totalProfit: 0,
    totalWithdrawn: 0
  });
  const [loadingUserDetails, setLoadingUserDetails] = useState(false);

  // Manual Balance Adjustment Modal
  const [isBalanceModalOpen, setIsBalanceModalOpen] = useState(false);
  const [balanceActionType, setBalanceActionType] = useState<'credit' | 'debit'>('credit');
  const [adjustAmount, setAdjustAmount] = useState<number | string>('');
  const [adjustNote, setAdjustNote] = useState('');
  const [adjustingBalance, setAdjustingBalance] = useState(false);
  const [adjustFeedback, setAdjustFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
    }, 250);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setSubAdminPermsFeedback(null);
    if (!selectedUser?.id || normalizeUserRole(selectedUser.role) !== 'sub_admin') {
      setSubAdminPerms(DEFAULT_SUB_ADMIN_PERMISSIONS);
      setSubAdminPermsLoading(false);
      return;
    }
    let cancelled = false;
    const loadTargetPerms = async () => {
      setSubAdminPermsLoading(true);
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        const token = sessionData?.session?.access_token;
        if (token) {
          try {
            const resp = await fetch(`/api/admin/users/${encodeURIComponent(selectedUser.id)}/permissions`, {
              headers: { Authorization: `Bearer ${token}` },
            });
            if (resp.ok) {
              const payload = await resp.json().catch(() => null);
              if (!cancelled && payload?.success && payload?.permissions) {
                setSubAdminPerms(normalizeSubAdminPermissions(payload.permissions));
                setSubAdminPermsLoading(false);
                return;
              }
            }
          } catch {
            // Fall through to direct Supabase lookup
          }
        }
        let { data, error } = await supabase
          .from('sub_admin_permissions')
          .select('permissions')
          .eq('user_id', selectedUser.id)
          .maybeSingle();
        if (error && (error.code === '42703' || error.code === 'PGRST204' || /column.*permissions/i.test(String(error.message || '')))) {
          const fallback = await supabase
            .from('sub_admin_permissions')
            .select(SUB_ADMIN_PERMISSION_KEYS.join(','))
            .eq('user_id', selectedUser.id)
            .maybeSingle();
          data = fallback.data as any;
          error = fallback.error;
        }
        if (!cancelled) {
          if (!error && data) {
            setSubAdminPerms(extractSubAdminPermissionsRow(data));
          } else {
            setSubAdminPerms(DEFAULT_SUB_ADMIN_PERMISSIONS);
          }
        }
      } catch {
        if (!cancelled) setSubAdminPerms(DEFAULT_SUB_ADMIN_PERMISSIONS);
      } finally {
        if (!cancelled) setSubAdminPermsLoading(false);
      }
    };
    void loadTargetPerms();
    return () => {
      cancelled = true;
    };
  }, [selectedUser?.id, selectedUser?.role]);

  const handleToggleSubAdminPerm = (key: SubAdminPermissionKey) => {
    setSubAdminPermsFeedback(null);
    setSubAdminPerms((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleSaveSubAdminPerms = async () => {
    if (!selectedUser?.id || subAdminPermsSaving) return;
    setSubAdminPermsSaving(true);
    setSubAdminPermsFeedback(null);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData?.session?.access_token;
      if (token) {
        const resp = await fetch(`/api/admin/users/${encodeURIComponent(selectedUser.id)}/permissions`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ permissions: subAdminPerms }),
        });
        const payload = await resp.json().catch(() => ({}));
        if (resp.ok && payload?.success) {
          setSubAdminPerms(normalizeSubAdminPermissions(payload.permissions || subAdminPerms));
          setSubAdminPermsFeedback({ type: 'success', text: 'সাব অ্যাডমিন অনুমতি সফলভাবে সংরক্ষণ করা হয়েছে।' });
          return;
        }
        throw new Error(payload?.error || `HTTP ${resp.status}`);
      }
      throw new Error('অ্যাডমিন সেশন পাওয়া যায়নি।');
    } catch (err: any) {
      setSubAdminPermsFeedback({
        type: 'error',
        text: err?.message || 'অনুমতি সংরক্ষণ করতে ব্যর্থ হয়েছে।',
      });
    } finally {
      setSubAdminPermsSaving(false);
    }
  };

  useEffect(() => {
    const roleParam = searchParams.get('role');
    const statusParam = searchParams.get('status');
    const profileParam = searchParams.get('profile');
    if (roleParam === 'admin' || roleParam === 'sub_admin' || roleParam === 'reseller' || roleParam === 'all') {
      setRoleFilter(roleParam);
    }
    if (statusParam === 'active' || statusParam === 'suspended' || statusParam === 'banned' || statusParam === 'all') {
      setStatusFilter(statusParam);
    }
    if (profileParam === 'complete' || profileParam === 'incomplete' || profileParam === 'all') {
      setProfileStatusFilter(profileParam);
    }
  }, [searchParams]);

  useEffect(() => {
    const userParam = searchParams.get('user');
    if (!userParam) return;
    const found = users.find(u => u.id === userParam);
    if (found) {
      setSelectedUser(found);
    } else {
      supabase
        .from('profiles')
        .select(ADMIN_USER_SELECT)
        .eq('id', userParam)
        .maybeSingle()
        .then(({ data }) => {
          if (data) setSelectedUser(data);
        });
    }
  }, [searchParams, users]);

  useEffect(() => {
    fetchUsers();

    const channel = supabase.channel('admin_users_realtime')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'profiles' }, payload => {
        setTotalCount(prev => prev + 1);
        const row = payload.new as any;
        const matchesRole = roleFilter === 'all' || row.role === roleFilter;
        const matchesStatus =
          statusFilter === 'all' ||
          (statusFilter === 'active' ? !row.account_status || row.account_status === 'active' : row.account_status === statusFilter);
        const matchesProfile =
          profileStatusFilter === 'all' ||
          (profileStatusFilter === 'complete' ? row.profile_completed === true : !row.profile_completed);
        if (page === 1 && !debouncedSearch.trim() && matchesRole && matchesStatus && matchesProfile) {
          setUsers(prev => (prev.some(u => u.id === row.id) ? prev : [row, ...prev]));
        }
        setNewUserId(row.id);
        setTimeout(() => setNewUserId(null), 2500);
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'profiles' }, payload => {
        const updated = payload.new as any;
        setUsers(prev => prev.map(u => u.id === updated.id ? { ...u, ...updated } : u));
        setSelectedUser((curr: any) => (curr?.id === updated.id ? { ...curr, ...updated } : curr));
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [page, pageSize, debouncedSearch, roleFilter, statusFilter, profileStatusFilter]);

  const applyFilters = (query: any) => {
    let q = query;
    const cleanSearch = sanitizeSearchTerm(debouncedSearch);
    if (cleanSearch) {
      q = q.or(
        `email.ilike.%${cleanSearch}%,personal_name.ilike.%${cleanSearch}%,business_name.ilike.%${cleanSearch}%,mobile_number.ilike.%${cleanSearch}%,referral_code.ilike.%${cleanSearch}%,district.ilike.%${cleanSearch}%`
      );
    }

    if (roleFilter !== 'all') {
      q = q.eq('role', roleFilter);
    }

    if (statusFilter !== 'all') {
      if (statusFilter === 'active') {
        q = q.or('account_status.eq.active,account_status.is.null');
      } else {
        q = q.eq('account_status', statusFilter);
      }
    }

    if (profileStatusFilter === 'complete') {
      q = q.eq('profile_completed', true);
    } else if (profileStatusFilter === 'incomplete') {
      q = q.or('profile_completed.eq.false,profile_completed.is.null');
    }

    return q;
  };

  const userPageCursorsRef = useRef<Map<number, { created_at: string; id: string }>>(new Map());
  const prevUserFilterKeyRef = useRef<string>('');

  const fetchUsers = async () => {
    setLoading(true);
    setStatusError(null);

    try {
      const filterKey = `${pageSize}|${debouncedSearch}|${roleFilter}|${statusFilter}|${profileStatusFilter}`;
      if (prevUserFilterKeyRef.current !== filterKey) {
        prevUserFilterKeyRef.current = filterKey;
        userPageCursorsRef.current.clear();
      }

      if (pageSize === 'all') {
        const batchSize = 1000;
        let lastCreatedAt: string | null = null;
        let lastId: string | null = null;
        let collected: any[] = [];
        let exactTotal: number | null = null;
        const seenIds = new Set<string>();

        while (true) {
          let batchQuery = applyFilters(
            supabase
              .from('profiles')
              .select(ADMIN_USER_SELECT, lastId === null ? { count: 'exact' } : undefined)
          )
            .order('created_at', { ascending: false })
            .order('id', { ascending: true })
            .limit(batchSize);

          if (lastCreatedAt && lastId) {
            const caVal = `"${lastCreatedAt.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
            const idVal = `"${lastId.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
            batchQuery = batchQuery.or(`created_at.lt.${caVal},and(created_at.eq.${caVal},id.gt.${idVal})`);
          }

          const { data, count, error } = await batchQuery;
          if (error) {
            setStatusError(`ইউজার তালিকা লোড করতে ব্যর্থ হয়েছে: ${error.message}`);
            setLoading(false);
            return;
          }
          if (lastId === null && count !== null) {
            exactTotal = count;
          }
          const rows = data || [];
          for (const row of rows) {
            const rid = String(row?.id || '');
            if (rid && !seenIds.has(rid)) {
              seenIds.add(rid);
              collected.push(row);
            }
          }
          if (rows.length < batchSize) break;
          const tail = rows[rows.length - 1];
          if (!tail?.created_at || !tail?.id || String(tail.id) === lastId) break;
          lastCreatedAt = String(tail.created_at);
          lastId = String(tail.id);
        }

        setUsers(collected);
        setTotalCount(exactTotal ?? collected.length);
      } else {
        const pageCursor = page > 1 ? userPageCursorsRef.current.get(page) : undefined;
        let query = applyFilters(
          supabase
            .from('profiles')
            .select(ADMIN_USER_SELECT, page === 1 || !pageCursor ? { count: 'exact' } : undefined)
        )
          .order('created_at', { ascending: false })
          .order('id', { ascending: true });

        if (page > 1 && pageCursor?.created_at && pageCursor?.id) {
          const caVal = `"${pageCursor.created_at.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
          const idVal = `"${pageCursor.id.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
          query = query.or(`created_at.lt.${caVal},and(created_at.eq.${caVal},id.gt.${idVal})`).limit(pageSize);
        } else {
          const from = (page - 1) * pageSize;
          const to = from + pageSize - 1;
          query = query.range(from, to);
        }

        const { data, count, error } = await query;
        if (error) {
          setStatusError(`ইউজার তালিকা লোড করতে ব্যর্থ হয়েছে: ${error.message}`);
        } else if (data) {
          setUsers(data);
          if (data.length === pageSize) {
            const tail = data[data.length - 1];
            if (tail?.created_at && tail?.id) {
              userPageCursorsRef.current.set(page + 1, {
                created_at: String(tail.created_at),
                id: String(tail.id),
              });
            }
          }
          if (count !== null) setTotalCount(count);
        }
      }
    } catch (err: any) {
      setStatusError(`ইউজার তালিকা লোড করতে ব্যর্থ হয়েছে: ${err?.message || 'অজানা ত্রুটি'}`);
    } finally {
      setLoading(false);
    }
  };

  // Fetch full details whenever selectedUser changes
  useEffect(() => {
    if (selectedUser?.id) {
      loadUserCompleteData(selectedUser.id);
    }
  }, [selectedUser?.id]);

  const loadUserCompleteData = async (userId: string) => {
    setLoadingUserDetails(true);
    try {
      // 1. Live Wallet Balance
      const bal = await walletLedgerService.getUserBalance(userId);
      setUserLiveBalance(bal);

      // 2. Orders for this user
      const { data: orders } = await supabase
        .from('orders')
        .select('id, order_number, order_status, delivery_status, customer_name, customer_phone, total_amount, reseller_profit, profit, created_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(100);

      const ordList = orders || [];
      setUserOrders(ordList);

      const delivered = ordList.filter(o => 
        (o.order_status || '').toLowerCase() === 'delivered' || 
        (o.delivery_status || '').toLowerCase() === 'delivered'
      );
      const spent = ordList.reduce((sum, o) => sum + (Number(o.total_amount) || 0), 0);
      const profit = ordList.reduce((sum, o) => sum + (Number(o.reseller_profit || o.profit) || 0), 0);

      // 3. Transactions for this user
      const txs = await walletLedgerService.getUserTransactions(userId, true);
      setUserTransactions(txs || []);

      const withdrawn = (txs || [])
        .filter(t => t.trx_type === 'debit' && t.reference_type === 'withdrawal' && t.status === 'completed')
        .reduce((sum, t) => sum + Number(t.amount || 0), 0);

      setUserStats({
        totalOrders: ordList.length,
        deliveredOrders: delivered.length,
        totalSpent: spent,
        totalProfit: profit,
        totalWithdrawn: withdrawn
      });

      // 4. Referrals
      if (selectedUser?.referral_code) {
        const { data: refs, error: refsErr } = await supabase
          .from('profiles')
          .select('id, personal_name, email, mobile_number, created_at, role')
          .eq('referred_by_code', selectedUser.referral_code)
          .order('created_at', { ascending: false });
        setUserReferrals(!refsErr && refs ? refs : []);
      } else {
        setUserReferrals([]);
      }
    } catch (err) {
      console.warn('Error loading user complete data:', err);
    } finally {
      setLoadingUserDetails(false);
    }
  };

  const executeStatusUpdate = async (userId: string, newStatus: string) => {
    setActionLoading(true);
    setStatusError(null);
    const { error } = await supabase
      .from('profiles')
      .update({ account_status: newStatus })
      .eq('id', userId);

    setActionLoading(false);
    setBanConfirmUser(null);

    if (!error) {
      if (selectedUser?.id === userId) {
        setSelectedUser({ ...selectedUser, account_status: newStatus });
      }
      setUsers(prev => prev.map(u => u.id === userId ? { ...u, account_status: newStatus } : u));
      void notifyChangeEvent({
        eventType: 'account_status_changed',
        targetUserId: userId,
        metadata: {
          action: 'status_changed',
          newStatus,
        },
        idempotencyKey: `account_status:${userId}:${newStatus}:${Math.floor(Date.now() / 15_000)}`,
      });
    } else {
      console.error('Status Update Error:', error);
      setStatusError(`স্ট্যাটাস আপডেট ব্যর্থ হয়েছে: ${error.message}`);
    }
  };

  const handleUpdateStatus = async (userObj: any, newStatus: string) => {
    if (newStatus === 'banned') {
      setBanConfirmUser(userObj);
      return;
    }
    await executeStatusUpdate(userObj.id, newStatus);
  };

  const requestRoleChange = (userObj: any, nextRole: string) => {
    if (!userObj || isAuthorizedAdminEmail(userObj.email)) return;
    const normalizedNext = nextRole === 'sub_admin' ? 'sub_admin' : 'reseller';
    const currentRole = normalizeUserRole(userObj.role);
    if (currentRole === normalizedNext) return;
    setStatusError(null);
    setRoleFeedback(null);
    setRoleConfirmState({ user: userObj, nextRole: normalizedNext });
  };

  const executeRoleChange = async () => {
    if (!roleConfirmState) return;
    const { user: targetUser, nextRole } = roleConfirmState;
    if (isAuthorizedAdminEmail(targetUser.email)) {
      setRoleConfirmState(null);
      return;
    }

    setRoleActionLoading(true);
    setStatusError(null);
    setRoleFeedback(null);

    try {
      let updatedRole: 'reseller' | 'sub_admin' | null = null;
      let serverErrorMessage: string | null = null;
      let serverAlreadyNotified = false;
      const previousRole = normalizeUserRole(targetUser.role);

      // Try main-admin-only server endpoint first (supports service role key when configured)
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData?.session?.access_token;
      if (accessToken) {
        try {
          const resp = await fetch(`/api/admin/users/${encodeURIComponent(targetUser.id)}/role`, {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${accessToken}`,
            },
            body: JSON.stringify({ role: nextRole }),
          });
          const payload = await resp.json().catch(() => null);
          if (resp.ok && payload?.success) {
            updatedRole = nextRole;
            serverAlreadyNotified = Boolean(payload?.notified);
          } else if (resp.status >= 400 && payload?.error) {
            serverErrorMessage = String(payload.error);
          }
        } catch {
          // Fall through to direct Supabase update below
        }
      }

      if (!updatedRole) {
        const { error: supaError } = await supabase
          .from('profiles')
          .update({ role: nextRole })
          .eq('id', targetUser.id);

        if (supaError) {
          throw new Error(serverErrorMessage || supaError.message);
        }
        updatedRole = nextRole;
      }

      if (!serverAlreadyNotified && previousRole !== updatedRole) {
        void notifyChangeEvent({
          eventType: 'account_status_changed',
          targetUserId: targetUser.id,
          metadata: {
            action: 'role_changed',
            oldRole: previousRole,
            newRole: updatedRole,
          },
          idempotencyKey: `role_changed:${targetUser.id}:${updatedRole}:${Math.floor(Date.now() / 15_000)}`,
        });
      }

      setUsers(prev => prev.map(u => u.id === targetUser.id ? { ...u, role: updatedRole } : u));
      setSelectedUser((curr: any) => (curr?.id === targetUser.id ? { ...curr, role: updatedRole } : curr));
      setRoleFeedback({
        type: 'success',
        text:
          updatedRole === 'sub_admin'
            ? `${targetUser.personal_name || targetUser.email} এখন Sub Admin হিসেবে নির্ধারিত হয়েছেন। পরবর্তী লগইনে তিনি সাব অ্যাডমিন প্যানেলে রিডাইরেক্ট হবেন।`
            : `${targetUser.personal_name || targetUser.email} পুনরায় Reseller হিসেবে নির্ধারিত হয়েছেন।`,
      });
      setRoleConfirmState(null);
      setTimeout(() => setRoleFeedback(null), 5000);
    } catch (err: any) {
      const msg = err?.message || 'অজানা ত্রুটি';
      setStatusError(`রোল আপডেট ব্যর্থ হয়েছে: ${msg}`);
      setRoleConfirmState(null);
    } finally {
      setRoleActionLoading(false);
    }
  };

  const handleExecuteBalanceAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUser?.id) return;
    const numAmt = Number(adjustAmount);
    if (!numAmt || numAmt <= 0) {
      setAdjustFeedback({ type: 'error', text: 'অনুগ্রহ করে সঠিক টাকার পরিমাণ দিন।' });
      return;
    }

    setAdjustingBalance(true);
    setAdjustFeedback(null);

    try {
      const noteText = adjustNote.trim() || (balanceActionType === 'credit' ? 'অ্যাডমিন ব্যালেন্স ক্রেডিট' : 'অ্যাডমিন ব্যালেন্স কর্তন');
      
      await walletLedgerService.createTransaction({
        userId: selectedUser.id,
        trxType: balanceActionType,
        amount: numAmt,
        title: balanceActionType === 'credit' ? 'অ্যাডমিন ক্রেডিট' : 'অ্যাডমিন ডেবিট',
        details: noteText,
        referenceType: 'admin_adjustment',
        referenceId: `ADM-${balanceActionType.toUpperCase()}-${Date.now()}`
      });

      setAdjustFeedback({ 
        type: 'success', 
        text: `সফলভাবে ৳${toBengaliNumber(numAmt)} ${balanceActionType === 'credit' ? 'যোগ' : 'কর্তন'} করা হয়েছে!` 
      });
      setAdjustAmount('');
      setAdjustNote('');
      
      // Refresh live data
      await loadUserCompleteData(selectedUser.id);
      setTimeout(() => {
        setIsBalanceModalOpen(false);
        setAdjustFeedback(null);
      }, 1500);
    } catch (err: any) {
      console.error('Balance adjust error:', err);
      setAdjustFeedback({ type: 'error', text: err.message || 'ব্যালেন্স আপডেট করতে ব্যর্থ হয়েছে।' });
    } finally {
      setAdjustingBalance(false);
    }
  };

  const handleCopy = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const totalPages = pageSize === 'all' ? 1 : Math.max(1, Math.ceil(totalCount / pageSize));
  const rangeStart = totalCount === 0 ? 0 : pageSize === 'all' ? 1 : (page - 1) * pageSize + 1;
  const rangeEnd = pageSize === 'all' ? users.length : Math.min(page * pageSize, totalCount);

  return (
    <div className="space-y-5 pb-16">
      {/* PAGE HEADER */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 p-5 rounded-xl">
        <div className="flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-[10px] bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-[#c2410c] dark:text-orange-400 flex items-center justify-center shrink-0">
            <Users className="w-5 h-5" strokeWidth={1.5} />
          </div>
          <div>
            <h1 className="text-lg font-bold text-zinc-900 dark:text-zinc-100 tracking-tight">ইউজার ৩৬০° ম্যানেজমেন্ট</h1>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              প্ল্যাটফর্মের সকল রিসেলারের সম্পূর্ণ প্রোফাইল, ওয়ালেট ব্যালেন্স, অর্ডার হিস্ট্রি ও ট্রানজ্যাকশন কন্ট্রোল
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Link
            to="/admin/users/activity"
            className="h-9 px-3.5 bg-white dark:bg-[#111113] hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs font-semibold transition-colors flex items-center gap-1.5"
          >
            <Clock className="w-3.5 h-3.5 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />
            <span>অ্যাক্টিভিটি ও লগইন</span>
          </Link>
          <GlassButton
            onClick={fetchUsers}
            disabled={loading}
            className="h-9 px-3.5 bg-zinc-900 dark:bg-white hover:bg-zinc-800 dark:hover:bg-zinc-200 text-white dark:text-zinc-900 rounded-[10px] text-xs font-semibold transition-colors flex items-center gap-2 cursor-pointer disabled:opacity-50"
           material="tinted" tint={0.5}>
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} strokeWidth={1.5} />
            <span>রিফ্রেশ তালিকা</span>
          </GlassButton>
        </div>
      </div>

      {roleFeedback && (
        <div
          className={`p-3.5 rounded-xl text-xs font-medium flex items-center justify-between gap-3 border ${
            roleFeedback.type === 'success'
              ? 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/60 text-emerald-800 dark:text-emerald-300'
              : 'bg-rose-50/80 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-300'
          }`}
        >
          <div className="flex items-center gap-2">
            {roleFeedback.type === 'success' ? (
              <CheckCircle className="w-4 h-4 shrink-0" strokeWidth={1.5} />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" strokeWidth={1.5} />
            )}
            <span>{roleFeedback.text}</span>
          </div>
          <GlassButton onClick={() => setRoleFeedback(null)} className="p-1 hover:bg-black/5 dark:hover:bg-white/10 rounded-lg cursor-pointer" tint={0.5}>
            <X className="w-3.5 h-3.5" strokeWidth={1.5} />
          </GlassButton>
        </div>
      )}

      {statusError && (
        <div className="p-3.5 bg-rose-50/80 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-300 rounded-xl text-xs font-medium flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" strokeWidth={1.5} />
            <span>{statusError}</span>
          </div>
          <GlassButton onClick={() => setStatusError(null)} className="p-1 hover:bg-rose-100 dark:hover:bg-rose-900/40 rounded-lg cursor-pointer" tint={0.5}>
            <X className="w-3.5 h-3.5" strokeWidth={1.5} />
          </GlassButton>
        </div>
      )}

      {/* TOOLBAR & FILTERS */}
      <div className="flex flex-col lg:flex-row gap-3 items-center justify-between bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 p-3 rounded-xl">
        <div className="relative w-full lg:w-80">
          <Search className="w-4 h-4 text-zinc-400 dark:text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" strokeWidth={1.5} />
          <input
            type="text"
            placeholder="নাম, শপ, মোবাইল, জেলা বা ইমেইল দিয়ে খুঁজুন..."
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 text-xs rounded-[10px] pl-9 pr-3 focus:border-[#c2410c] focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
          <select
            value={profileStatusFilter}
            onChange={(e) => { setProfileStatusFilter(e.target.value as 'all' | 'complete' | 'incomplete'); setPage(1); }}
            className="h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 text-xs font-medium rounded-[10px] px-3 focus:border-[#c2410c] focus:outline-none cursor-pointer"
          >
            <option value="all">সব প্রোফাইল</option>
            <option value="complete">প্রোফাইল সম্পন্ন</option>
            <option value="incomplete">প্রোফাইল অসম্পূর্ণ</option>
          </select>

          <select
            value={roleFilter}
            onChange={(e) => { setRoleFilter(e.target.value); setPage(1); }}
            className="h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 text-xs font-medium rounded-[10px] px-3 focus:border-[#c2410c] focus:outline-none cursor-pointer"
          >
            <option value="all">সব রোল</option>
            <option value="reseller">Reseller</option>
            <option value="sub_admin">Sub Admin</option>
            <option value="admin">Admin</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
            className="h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 text-xs font-medium rounded-[10px] px-3 focus:border-[#c2410c] focus:outline-none cursor-pointer"
          >
            <option value="all">সব স্ট্যাটাস</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
            <option value="banned">Banned</option>
          </select>

          <select
            value={pageSize === 'all' ? 'all' : String(pageSize)}
            onChange={(e) => {
              const val = e.target.value;
              setPageSize(val === 'all' ? 'all' : Number(val));
              setPage(1);
            }}
            aria-label="প্রতি পেজে ইউজার সংখ্যা"
            className="h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 text-xs font-medium rounded-[10px] px-3 focus:border-[#c2410c] focus:outline-none cursor-pointer"
          >
            <option value="20">২০ টি / পেজ</option>
            <option value="50">৫০ টি / পেজ</option>
            <option value="100">১০০ টি / পেজ</option>
            <option value="all">সব ইউজার</option>
          </select>
        </div>
      </div>

      {/* USER LIST CARDS */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="h-52 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 animate-pulse" />
          ))}
        </div>
      ) : users.length === 0 ? (
        <div className="p-12 text-center text-zinc-400 dark:text-zinc-500 text-xs bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl">
          কোনো ইউজার পাওয়া যায়নি।
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {users.map(u => (
            <div
              key={u.id}
              className={`p-4 bg-white dark:bg-[#111113] border rounded-xl transition-colors flex flex-col justify-between ${
                newUserId === u.id
                  ? 'border-emerald-500 dark:border-emerald-500 bg-emerald-50/40 dark:bg-emerald-950/20'
                  : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-[10px] bg-zinc-100 dark:bg-zinc-900 text-[#c2410c] dark:text-orange-400 border border-zinc-200 dark:border-zinc-800 flex items-center justify-center font-bold text-sm shrink-0 overflow-hidden">
                      {u.avatar_url ? (
                        <img src={u.avatar_url} alt="" width={40} height={40} loading="lazy" decoding="async" className="w-full h-full object-cover" />
                      ) : (
                        u.personal_name?.charAt(0)?.toUpperCase() || 'U'
                      )}
                    </div>
                    <div className="min-w-0">
                      <h4 className="font-semibold text-zinc-900 dark:text-zinc-100 text-sm truncate">{u.personal_name || 'নাম নেই'}</h4>
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">{u.email}</p>
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <StatusBadge status={u.account_status || 'active'} />
                    <ProfileCompletionBadge completed={Boolean(u.profile_completed)} />
                  </div>
                </div>

                <div className="mt-3.5 pt-3 border-t border-zinc-100 dark:border-zinc-800 grid grid-cols-2 gap-2.5 text-xs">
                  <div>
                    <span className="text-[10px] text-zinc-400 dark:text-zinc-500 font-medium block uppercase">শপ নাম</span>
                    <span className="font-medium text-zinc-800 dark:text-zinc-200 truncate block">{u.business_name || 'N/A'}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-zinc-400 dark:text-zinc-500 font-medium block uppercase">মোবাইল</span>
                    <span className="font-mono text-zinc-800 dark:text-zinc-200 truncate block tabular-nums">{u.mobile_number || 'N/A'}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-zinc-400 dark:text-zinc-500 font-medium block uppercase">জেলা</span>
                    <span className="text-zinc-700 dark:text-zinc-300 truncate block">{u.district || 'N/A'}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-zinc-400 dark:text-zinc-500 font-medium block uppercase">রোল</span>
                    {isAuthorizedAdminEmail(u.email) ? (
                      <RoleBadge role="admin" />
                    ) : (
                      <div className="mt-0.5">
                        <select
                          aria-label={`${u.personal_name || u.email} রোল পরিবর্তন`}
                          value={normalizeUserRole(u.role) === 'sub_admin' ? 'sub_admin' : 'reseller'}
                          onChange={(e) => requestRoleChange(u, e.target.value)}
                          disabled={roleActionLoading}
                          className="h-7 w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 text-[11px] font-semibold rounded-[8px] px-2 focus:border-[#c2410c] focus:outline-none cursor-pointer disabled:opacity-50"
                        >
                          <option value="reseller">Reseller</option>
                          <option value="sub_admin">Sub Admin</option>
                        </select>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="mt-4 pt-3 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-2">
                <GlassButton
                  onClick={() => {
                    setSelectedUser(u);
                    setUserDetailsTab('profile');
                  }}
                  className="flex-1 h-8 px-2.5 bg-zinc-900 dark:bg-white hover:bg-zinc-800 dark:hover:bg-zinc-200 text-white dark:text-zinc-900 text-xs font-semibold rounded-[8px] transition-colors text-center cursor-pointer flex items-center justify-center gap-1.5"
                 size="sm" material="tinted" tint={0.5}>
                  <UserIcon className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>প্রোফাইল (360°)</span>
                </GlassButton>

                <Link
                  to={`/admin/send-email?userId=${encodeURIComponent(u.id)}&email=${encodeURIComponent(u.email || '')}&name=${encodeURIComponent(u.personal_name || u.business_name || '')}`}
                  className="h-8 px-2.5 bg-violet-50 dark:bg-violet-950/40 hover:bg-violet-100/80 dark:hover:bg-violet-950/60 border border-violet-200/80 dark:border-violet-900/60 text-violet-700 dark:text-violet-300 text-xs font-semibold rounded-[8px] transition-colors cursor-pointer shrink-0 flex items-center gap-1.5"
                  title="এই ইউজারকে ইমেইল পাঠান"
                >
                  <Mail className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>ইমেইল</span>
                </Link>

                {u.email?.toLowerCase().trim() !== ADMIN_PRIMARY_EMAIL && (
                  <>
                    {(!u.account_status || u.account_status === 'active') && (
                      <GlassButton
                        onClick={() => handleUpdateStatus(u, 'banned')}
                        className="h-8 px-2.5 bg-white dark:bg-[#111113] hover:bg-rose-50 dark:hover:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 text-xs font-semibold rounded-[8px] transition-colors cursor-pointer shrink-0"
                        title="ইউজারকে সাময়িক বা স্থায়ীভাবে ব্যান করুন"
                       size="sm" material="tinted" tint={0.5}>
                        ব্যান
                      </GlassButton>
                    )}
                    {u.account_status === 'banned' && (
                      <GlassButton
                        onClick={() => handleUpdateStatus(u, 'active')}
                        className="h-8 px-2.5 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100/80 dark:hover:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-900/60 text-emerald-700 dark:text-emerald-400 text-xs font-semibold rounded-[8px] transition-colors cursor-pointer shrink-0"
                       size="sm" material="tinted" tint={0.5}>
                        আনবান
                      </GlassButton>
                    )}
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* PAGINATION */}
      {!loading && totalCount > 0 && (
        <div className="p-4 border border-zinc-200 dark:border-zinc-800 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-[#111113] text-xs">
          <span className="text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
            মোট {totalCount} টি ইউজারের মধ্যে {rangeStart} থেকে {rangeEnd} দেখাচ্ছে
          </span>
          {pageSize !== 'all' && totalPages > 1 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <GlassButton
                disabled={page === 1}
                onClick={() => setPage(1)}
                className="h-8 px-2.5 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 rounded-[8px] disabled:opacity-50 text-xs font-medium cursor-pointer transition-colors"
               size="sm" material="tinted" tint={0.5}>
                প্রথম
              </GlassButton>
              <GlassButton
                disabled={page === 1}
                onClick={() => setPage(page - 1)}
                className="h-8 px-3 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 rounded-[8px] disabled:opacity-50 text-xs font-medium cursor-pointer transition-colors"
               size="sm" material="tinted" tint={0.5}>
                আগে
              </GlassButton>
              {Array.from({ length: totalPages }, (_, i) => i + 1)
                .filter(p => p === 1 || p === totalPages || Math.abs(p - page) <= 1)
                .reduce<(number | 'ellipsis')[]>((acc, p, idx, arr) => {
                  if (idx > 0 && p - arr[idx - 1] > 1) acc.push('ellipsis');
                  acc.push(p);
                  return acc;
                }, [])
                .map((item, idx) =>
                  item === 'ellipsis' ? (
                    <span key={`el-${idx}`} className="px-1.5 text-zinc-400">...</span>
                  ) : (
                    <GlassButton
                      key={item}
                      onClick={() => setPage(item)}
                      className={`h-8 min-w-[32px] px-2 rounded-[8px] text-xs font-mono font-semibold cursor-pointer transition-colors border ${
                        page === item
                          ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 border-zinc-900 dark:border-white'
                          : 'bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300'
                      }`}
                     size="sm" material="tinted" tint={0.5}>
                      {item}
                    </GlassButton>
                  )
                )}
              <GlassButton
                disabled={page >= totalPages}
                onClick={() => setPage(page + 1)}
                className="h-8 px-3 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 rounded-[8px] disabled:opacity-50 text-xs font-medium cursor-pointer transition-colors"
               size="sm" material="tinted" tint={0.5}>
                পরে
              </GlassButton>
              <GlassButton
                disabled={page >= totalPages}
                onClick={() => setPage(totalPages)}
                className="h-8 px-2.5 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 rounded-[8px] disabled:opacity-50 text-xs font-medium cursor-pointer transition-colors"
               size="sm" material="tinted" tint={0.5}>
                শেষ
              </GlassButton>
            </div>
          )}
        </div>
      )}

      {/* ======================================================== */}
      {/* USER 360° COMPLETE MANAGEMENT DRAWER / MODAL             */}
      {/* ======================================================== */}
      {selectedUser && (
        <div className="fixed inset-0 bg-zinc-950/50 z-50 flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-2xl w-full max-w-4xl shadow-lg overflow-hidden my-auto max-h-[92vh] flex flex-col">

            {/* Modal Header */}
            <div className="p-4 sm:p-5 bg-zinc-50 dark:bg-zinc-900/60 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-[10px] bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-center justify-center text-[#c2410c] dark:text-orange-400 font-bold text-base overflow-hidden shrink-0">
                  {selectedUser.avatar_url ? (
                    <img src={selectedUser.avatar_url} alt="" width={44} height={44} loading="lazy" decoding="async" className="w-full h-full object-cover" />
                  ) : (
                    selectedUser.personal_name?.charAt(0)?.toUpperCase() || 'U'
                  )}
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-base sm:text-lg font-bold text-zinc-900 dark:text-zinc-100 tracking-tight">{selectedUser.personal_name || 'N/A'}</h3>
                    <StatusBadge status={selectedUser.account_status || 'active'} />
                    <ProfileCompletionBadge completed={Boolean(selectedUser.profile_completed)} />
                    <RoleBadge role={isAuthorizedAdminEmail(selectedUser.email) ? 'admin' : selectedUser.role} />
                  </div>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 flex items-center gap-2 tabular-nums">
                    <span>{selectedUser.email}</span>
                    <span>•</span>
                    <span>{selectedUser.mobile_number || 'মোবাইল নেই'}</span>
                  </p>
                </div>
              </div>

              <GlassButton
                onClick={() => setSelectedUser(null)}
                className="p-2 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-[10px] text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors cursor-pointer"
               tint={0.5}>
                <X className="w-4 h-4" strokeWidth={1.5} />
              </GlassButton>
            </div>

            {/* Quick Wallet & Key Metrics Bar */}
            <div className="bg-zinc-50/80 dark:bg-zinc-900/40 border-b border-zinc-200 dark:border-zinc-800 p-4 sm:p-5 grid grid-cols-2 sm:grid-cols-4 gap-3 shrink-0">
              <div className="bg-white dark:bg-[#111113] p-3 rounded-xl border border-zinc-200 dark:border-zinc-800">
                <div className="flex items-center justify-between text-zinc-500 dark:text-zinc-400 mb-1">
                  <span className="text-[10px] font-medium uppercase">বর্তমান ওয়ালেট ব্যালেন্স</span>
                  <Wallet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" strokeWidth={1.5} />
                </div>
                <div className="text-lg font-bold text-zinc-900 dark:text-zinc-100 font-mono tabular-nums">
                  ৳{toBengaliNumber(userLiveBalance)}
                </div>
                <div className="mt-2 flex gap-1.5">
                  <GlassButton
                    onClick={() => {
                      setBalanceActionType('credit');
                      setIsBalanceModalOpen(true);
                    }}
                    className="flex-1 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[10px] font-medium text-center cursor-pointer transition-colors"
                   material="tinted" tint={0.5}>
                    + ব্যালেন্স যোগ
                  </GlassButton>
                  <GlassButton
                    onClick={() => {
                      setBalanceActionType('debit');
                      setIsBalanceModalOpen(true);
                    }}
                    className="flex-1 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-[10px] font-medium text-center cursor-pointer transition-colors"
                   material="tinted" tint={0.5}>
                    - কর্তন
                  </GlassButton>
                </div>
              </div>

              <div className="bg-white dark:bg-[#111113] p-3 rounded-xl border border-zinc-200 dark:border-zinc-800">
                <div className="flex items-center justify-between text-zinc-500 dark:text-zinc-400 mb-1">
                  <span className="text-[10px] font-medium uppercase">মোট সেলস প্রফিট</span>
                  <ArrowUpRight className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" strokeWidth={1.5} />
                </div>
                <div className="text-lg font-bold text-emerald-700 dark:text-emerald-400 font-mono tabular-nums">
                  ৳{toBengaliNumber(userStats.totalProfit)}
                </div>
                <span className="text-[10px] text-zinc-400 dark:text-zinc-500 mt-2 block">অর্ডারের নেট কমিশন</span>
              </div>

              <div className="bg-white dark:bg-[#111113] p-3 rounded-xl border border-zinc-200 dark:border-zinc-800">
                <div className="flex items-center justify-between text-zinc-500 dark:text-zinc-400 mb-1">
                  <span className="text-[10px] font-medium uppercase">মোট অর্ডার সংখ্যা</span>
                  <ShoppingBag className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400" strokeWidth={1.5} />
                </div>
                <div className="text-lg font-bold text-zinc-900 dark:text-zinc-100 font-mono tabular-nums">
                  {toBengaliNumber(userStats.totalOrders)} টি
                </div>
                <span className="text-[10px] text-emerald-700 dark:text-emerald-400 mt-2 block font-medium tabular-nums">
                  {toBengaliNumber(userStats.deliveredOrders)} টি ডেলিভার্ড
                </span>
              </div>

              <div className="bg-white dark:bg-[#111113] p-3 rounded-xl border border-zinc-200 dark:border-zinc-800">
                <div className="flex items-center justify-between text-zinc-500 dark:text-zinc-400 mb-1">
                  <span className="text-[10px] font-medium uppercase">মোট ক্যাশআউট (উইথড্র)</span>
                  <ArrowDownLeft className="w-3.5 h-3.5 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />
                </div>
                <div className="text-lg font-bold text-[#c2410c] dark:text-orange-400 font-mono tabular-nums">
                  ৳{toBengaliNumber(userStats.totalWithdrawn)}
                </div>
                <span className="text-[10px] text-zinc-400 dark:text-zinc-500 mt-2 block">উত্তোলন সম্পন্ন</span>
              </div>
            </div>

            {/* Navigation Tabs */}
            <div className="flex items-center gap-2 border-b border-zinc-200 dark:border-zinc-800 px-4 sm:px-6 bg-white dark:bg-[#111113] shrink-0 overflow-x-auto text-xs">
              <GlassButton
                onClick={() => setUserDetailsTab('profile')}
                className={`py-3 px-3 font-semibold border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                  userDetailsTab === 'profile'
                    ? 'border-[#c2410c] text-[#c2410c] dark:border-orange-400 dark:text-orange-400'
                    : 'border-transparent text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                }`}
               tint={0.5}>
                <UserIcon className="w-4 h-4" strokeWidth={1.5} />
                <span>মৌলিক প্রোফাইল</span>
              </GlassButton>

              <GlassButton
                onClick={() => setUserDetailsTab('orders')}
                className={`py-3 px-3 font-semibold border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap tabular-nums ${
                  userDetailsTab === 'orders'
                    ? 'border-[#c2410c] text-[#c2410c] dark:border-orange-400 dark:text-orange-400'
                    : 'border-transparent text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                }`}
               tint={0.5}>
                <ListOrdered className="w-4 h-4" strokeWidth={1.5} />
                <span>অর্ডার হিস্ট্রি ({userOrders.length})</span>
              </GlassButton>

              <GlassButton
                onClick={() => setUserDetailsTab('transactions')}
                className={`py-3 px-3 font-semibold border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap tabular-nums ${
                  userDetailsTab === 'transactions'
                    ? 'border-[#c2410c] text-[#c2410c] dark:border-orange-400 dark:text-orange-400'
                    : 'border-transparent text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                }`}
               tint={0.5}>
                <Wallet className="w-4 h-4" strokeWidth={1.5} />
                <span>লেনদেন লেজার ({userTransactions.length})</span>
              </GlassButton>

              <GlassButton
                onClick={() => setUserDetailsTab('referrals')}
                className={`py-3 px-3 font-semibold border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap tabular-nums ${
                  userDetailsTab === 'referrals'
                    ? 'border-[#c2410c] text-[#c2410c] dark:border-orange-400 dark:text-orange-400'
                    : 'border-transparent text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                }`}
               tint={0.5}>
                <Users className="w-4 h-4" strokeWidth={1.5} />
                <span>রেফারেল নেটওয়ার্ক ({userReferrals.length})</span>
              </GlassButton>
            </div>

            {/* Tab Body Content */}
            <div className="p-5 sm:p-6 overflow-y-auto flex-1 text-xs">
              {loadingUserDetails ? (
                <div className="py-12 text-center text-zinc-400 dark:text-zinc-500 flex items-center justify-center gap-2">
                  <RefreshCw className="w-4 h-4 animate-spin text-[#c2410c]" strokeWidth={1.5} /> ইউজারের ডাটাবেজ রেকর্ড লোড হচ্ছে...
                </div>
              ) : (
                <>
                  {/* TAB 1: BASIC PROFILE */}
                  {userDetailsTab === 'profile' && (
                    <div className="space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                        <InfoItem label="বিজনেস / শপ নাম" value={selectedUser.business_name || 'N/A'} />
                        <InfoItem label="মোবাইল নম্বর" value={selectedUser.mobile_number || 'N/A'} isPhone />
                        <InfoItem label="হোয়াটসঅ্যাপ নম্বর" value={selectedUser.whatsapp_number || 'N/A'} isWhatsapp />
                        <InfoItem label="জেলা" value={selectedUser.district || 'N/A'} />
                        <InfoItem label="প্রোফাইল স্ট্যাটাস" value={selectedUser.profile_completed ? 'সম্পন্ন (Completed)' : 'অসম্পূর্ণ (Incomplete)'} />
                        <InfoItem label="রেজিস্ট্রেশন তারিখ" value={new Date(selectedUser.created_at).toLocaleString('bn-BD')} />
                        <InfoItem label="রেফারেল কোড" value={selectedUser.referral_code || 'N/A'} />
                        <InfoItem label="যাঁর রেফারেলে জয়েন করেছেন" value={selectedUser.referred_by_code || 'সরাসরি (Direct)'} />
                        <InfoItem label="ঠিকানা" value={selectedUser.address || 'N/A'} className="sm:col-span-2 md:col-span-3" />
                      </div>

                      {/* Role Assignment Panel (Main Admin Only, never for primary admin accounts) */}
                      {!isAuthorizedAdminEmail(selectedUser.email) && (
                        <div className="p-4 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="space-y-0.5">
                            <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-1.5">
                              <ShieldCheck className="w-4 h-4 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />
                              <span>অ্যাকাউন্ট রোল ম্যানেজমেন্ট (Role)</span>
                            </p>
                            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
                              Sub Admin করলে এই ইউজার লগইন করার পর সরাসরি সীমিত সাব অ্যাডমিন প্যানেলে (পূর্ণ প্রোডাক্ট ম্যানেজমেন্ট, ইউজার তালিকা ও হেল্প সেকশন) রিডাইরেক্ট হবেন।
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <GlassButton
                              type="button"
                              disabled={roleActionLoading || normalizeUserRole(selectedUser.role) === 'reseller'}
                              onClick={() => requestRoleChange(selectedUser, 'reseller')}
                              className={`h-8 px-3 rounded-[8px] text-xs font-semibold border transition-colors cursor-pointer disabled:cursor-default ${
                                normalizeUserRole(selectedUser.role) !== 'sub_admin'
                                  ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 border-zinc-900 dark:border-white'
                                  : 'bg-white dark:bg-[#111113] text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                              }`}
                             size="sm" material="tinted" tint={0.5}>
                              Reseller
                            </GlassButton>
                            <GlassButton
                              type="button"
                              disabled={roleActionLoading || normalizeUserRole(selectedUser.role) === 'sub_admin'}
                              onClick={() => requestRoleChange(selectedUser, 'sub_admin')}
                              className={`h-8 px-3 rounded-[8px] text-xs font-semibold border transition-colors cursor-pointer disabled:cursor-default ${
                                normalizeUserRole(selectedUser.role) === 'sub_admin'
                                  ? 'bg-violet-600 text-white border-violet-600'
                                  : 'bg-white dark:bg-[#111113] text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800 hover:bg-violet-50 dark:hover:bg-violet-950/30'
                              }`}
                             size="sm" material="tinted" tint={0.5}>
                              Sub Admin
                            </GlassButton>
                          </div>
                        </div>
                      )}

                      {/* Granular Sub-Admin Permissions Editor */}
                      {!isAuthorizedAdminEmail(selectedUser.email) && normalizeUserRole(selectedUser.role) === 'sub_admin' && (
                        <div className="p-4 rounded-xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 space-y-3">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div>
                              <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                                সাব অ্যাডমিন অনুমতিসমূহ (Server-Enforced Permissions)
                              </p>
                              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                                প্রতিটি অনুমতি সার্ভারে যাচাই করা হয়। বাল্ক ইমপোর্ট ও ডিলিট ডিফল্টভাবে বন্ধ থাকে।
                              </p>
                            </div>
                            <GlassButton
                              type="button"
                              disabled={subAdminPermsSaving || subAdminPermsLoading}
                              onClick={() => void handleSaveSubAdminPerms()}
                              className="h-8 px-3.5 rounded-[8px] bg-[#c2410c] hover:bg-[#9a3412] text-white text-xs font-semibold cursor-pointer disabled:opacity-50 shrink-0"
                             size="sm" material="tinted" tint={0.5}>
                              {subAdminPermsSaving ? 'সংরক্ষণ হচ্ছে...' : 'অনুমতি সেভ করুন'}
                            </GlassButton>
                          </div>

                          {subAdminPermsFeedback && (
                            <div
                              className={`px-3 py-2 rounded-[8px] text-[11px] font-medium border ${
                                subAdminPermsFeedback.type === 'success'
                                  ? 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900/60'
                                  : 'bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-900/60'
                              }`}
                            >
                              {subAdminPermsFeedback.text}
                            </div>
                          )}

                          {subAdminPermsLoading ? (
                            <p className="text-[11px] text-zinc-500">অনুমতি লোড হচ্ছে...</p>
                          ) : (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              {SUB_ADMIN_PERMISSION_KEYS.map((key) => {
                                const meta = SUB_ADMIN_PERMISSION_META[key];
                                const checked = subAdminPerms[key] === true;
                                return (
                                  <label
                                    key={key}
                                    className="flex items-start gap-2.5 p-2.5 rounded-[8px] border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/60 cursor-pointer"
                                  >
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() => handleToggleSubAdminPerm(key)}
                                      className="mt-0.5 rounded border-zinc-300 text-[#c2410c] focus:ring-[#c2410c]"
                                    />
                                    <span className="min-w-0">
                                      <span className="block text-xs font-medium text-zinc-900 dark:text-zinc-100">
                                        {meta.label}
                                      </span>
                                      <span className="block text-[10px] text-zinc-500 dark:text-zinc-400 leading-snug">
                                        {meta.description}
                                      </span>
                                    </span>
                                  </label>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Direct Quick Actions */}
                      <div className="pt-4 border-t border-zinc-200 dark:border-zinc-800 flex flex-wrap gap-2">
                        {selectedUser.mobile_number && (
                          <a
                            href={`tel:${selectedUser.mobile_number}`}
                            className="h-9 px-4 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200 font-medium rounded-[10px] flex items-center gap-1.5 cursor-pointer transition-colors"
                          >
                            <Phone className="w-3.5 h-3.5 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />
                            <span>সরাসরি কল দিন</span>
                          </a>
                        )}
                        {selectedUser.whatsapp_number && (
                          <a
                            href={`https://wa.me/88${selectedUser.whatsapp_number.replace(/[^0-9]/g, '')}`}
                            target="_blank"
                            rel="noreferrer"
                            className="h-9 px-4 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100/80 dark:hover:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/60 font-medium rounded-[10px] flex items-center gap-1.5 cursor-pointer transition-colors"
                          >
                            <MessageSquare className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" strokeWidth={1.5} />
                            <span>হোয়াটসঅ্যাপ মেসেজ</span>
                          </a>
                        )}
                        {selectedUser.email && (
                          <Link
                            to={`/admin/send-email?userId=${encodeURIComponent(selectedUser.id)}&email=${encodeURIComponent(selectedUser.email || '')}&name=${encodeURIComponent(selectedUser.personal_name || selectedUser.business_name || '')}`}
                            onClick={() => setSelectedUser(null)}
                            className="h-9 px-4 bg-violet-50 dark:bg-violet-950/40 hover:bg-violet-100/80 dark:hover:bg-violet-950/60 text-violet-700 dark:text-violet-300 border border-violet-200 dark:border-violet-900/60 font-medium rounded-[10px] flex items-center gap-1.5 cursor-pointer transition-colors"
                          >
                            <Mail className="w-3.5 h-3.5 text-violet-700 dark:text-violet-300" strokeWidth={1.5} />
                            <span>ইমেইল পাঠান (Send Email)</span>
                          </Link>
                        )}
                      </div>
                    </div>
                  )}

                  {/* TAB 2: ORDER HISTORY */}
                  {userDetailsTab === 'orders' && (
                    <div className="space-y-3">
                      {userOrders.length === 0 ? (
                        <div className="p-8 text-center text-zinc-400 dark:text-zinc-500 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl">
                          এই ইউজার এখনও কোনো অর্ডার প্লেস করেননি।
                        </div>
                      ) : (
                        userOrders.map((ord: any) => (
                          <div
                            key={ord.id}
                            className="p-3.5 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:border-zinc-300 dark:hover:border-zinc-700 transition-colors"
                          >
                            <div className="space-y-1">
                              <div className="flex items-center gap-2">
                                <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100 text-sm tabular-nums">
                                  #{ord.order_number || ord.id.substring(0, 8)}
                                </span>
                                <OrderStatusBadge status={ord.order_status || ord.delivery_status || 'Pending'} />
                              </div>
                              <p className="text-zinc-500 dark:text-zinc-400 text-[11px]">
                                কাস্টমার: <span className="font-medium text-zinc-800 dark:text-zinc-200">{ord.customer_name || 'N/A'}</span> ({ord.customer_phone || ''})
                              </p>
                              <p className="text-[10px] text-zinc-400 dark:text-zinc-500 tabular-nums">
                                তারিখ: {new Date(ord.created_at).toLocaleString('bn-BD')}
                              </p>
                            </div>

                            <div className="sm:text-right shrink-0 bg-zinc-50 dark:bg-zinc-900 p-2.5 rounded-[10px] border border-zinc-200 dark:border-zinc-800 tabular-nums">
                              <div className="text-zinc-900 dark:text-zinc-100 font-bold text-sm font-mono">
                                ৳{toBengaliNumber(ord.total_amount || 0)}
                              </div>
                              <div className="text-emerald-700 dark:text-emerald-400 font-semibold text-[11px]">
                                প্রফিট: ৳{toBengaliNumber(ord.reseller_profit || ord.profit || 0)}
                              </div>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {/* TAB 3: TRANSACTIONS LEDGER */}
                  {userDetailsTab === 'transactions' && (
                    <div className="space-y-2">
                      {userTransactions.length === 0 ? (
                        <div className="p-8 text-center text-zinc-400 dark:text-zinc-500 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl">
                          এই ইউজারের কোনো ওয়ালেট লেনদেনের হিস্ট্রি পাওয়া যায়নি।
                        </div>
                      ) : (
                        userTransactions.map((tx: any) => (
                          <div
                            key={tx.id}
                            className="p-3 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl flex items-center justify-between gap-3"
                          >
                            <div className="flex items-center gap-3">
                              <div className={`w-8 h-8 rounded-[8px] flex items-center justify-center shrink-0 ${
                                tx.trx_type === 'credit'
                                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/60'
                                  : 'bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-900/60'
                              }`}>
                                {tx.trx_type === 'credit' ? <ArrowUpRight className="w-4 h-4" strokeWidth={1.5} /> : <ArrowDownLeft className="w-4 h-4" strokeWidth={1.5} />}
                              </div>
                              <div>
                                <h5 className="font-semibold text-zinc-800 dark:text-zinc-200 text-xs">{tx.title || 'লেনদেন'}</h5>
                                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">{tx.details || tx.reference_type || ''}</p>
                                <span className="text-[10px] text-zinc-400 dark:text-zinc-500 tabular-nums">{new Date(tx.created_at).toLocaleString('bn-BD')}</span>
                              </div>
                            </div>

                            <div className="text-right shrink-0 tabular-nums">
                              <span className={`font-mono font-bold text-sm ${
                                tx.trx_type === 'credit' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                              }`}>
                                {tx.trx_type === 'credit' ? '+' : '-'}৳{toBengaliNumber(tx.amount || 0)}
                              </span>
                              <span className="block text-[10px] text-zinc-400 dark:text-zinc-500">
                                ব্যালেন্স: ৳{toBengaliNumber(tx.running_balance || 0)}
                              </span>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {/* TAB 4: REFERRAL TEAM */}
                  {userDetailsTab === 'referrals' && (
                    <div className="space-y-3">
                      <div className="p-3 bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-900/60 rounded-xl flex items-center justify-between">
                        <div>
                          <span className="text-zinc-600 dark:text-zinc-400 text-xs">ইউজারের নিজস্ব রেফারেল কোড:</span>
                          <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 text-sm ml-2">{selectedUser.referral_code || 'N/A'}</span>
                        </div>
                        <GlassButton
                          onClick={() => handleCopy(selectedUser.referral_code || '', 'ref-code')}
                          className="h-7 px-2.5 bg-white dark:bg-[#111113] border border-emerald-200 dark:border-emerald-900/60 text-emerald-700 dark:text-emerald-400 rounded-lg text-xs font-medium cursor-pointer"
                         size="sm" material="tinted" tint={0.5}>
                          {copiedId === 'ref-code' ? 'কপি হয়েছে' : 'কপি করুন'}
                        </GlassButton>
                      </div>

                      {userReferrals.length === 0 ? (
                        <div className="p-8 text-center text-zinc-400 dark:text-zinc-500 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl">
                          এই ইউজারের রেফারেলে এখনও কোনো ইউজার যুক্ত হননি।
                        </div>
                      ) : (
                        userReferrals.map((refUser: any) => (
                          <div
                            key={refUser.id}
                            className="p-3 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl flex items-center justify-between gap-3"
                          >
                            <div className="flex items-center gap-2.5">
                              <div className="w-8 h-8 rounded-[8px] bg-zinc-100 dark:bg-zinc-900 flex items-center justify-center font-semibold text-zinc-700 dark:text-zinc-300">
                                {refUser.personal_name?.charAt(0) || 'U'}
                              </div>
                              <div>
                                <h5 className="font-semibold text-zinc-800 dark:text-zinc-200 text-xs">{refUser.personal_name || 'N/A'}</h5>
                                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">{refUser.mobile_number || refUser.email}</p>
                              </div>
                            </div>
                            <span className="text-[11px] text-zinc-400 dark:text-zinc-500 tabular-nums">
                              {new Date(refUser.created_at).toLocaleDateString('bn-BD')}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* MANUAL WALLET ADJUSTMENT MODAL (ADD / DEDUCT BALANCE)     */}
      {/* ======================================================== */}
      {isBalanceModalOpen && selectedUser && (
        <div className="fixed inset-0 bg-zinc-950/50 z-[60] flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl w-full max-w-md p-6 shadow-lg">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-200 dark:border-zinc-800 mb-4">
              <h3 className="font-semibold text-zinc-900 dark:text-zinc-100 text-base flex items-center gap-2">
                <Wallet className="w-5 h-5 text-emerald-600 dark:text-emerald-400" strokeWidth={1.5} />
                <span>
                  {balanceActionType === 'credit' ? 'ব্যালেন্স যোগ করুন (Credit)' : 'ব্যালেন্স কর্তন করুন (Debit)'}
                </span>
              </h3>
              <GlassButton
                onClick={() => setIsBalanceModalOpen(false)}
                className="p-1.5 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-lg text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"
               tint={0.5}>
                <X className="w-4 h-4" strokeWidth={1.5} />
              </GlassButton>
            </div>

            <form onSubmit={handleExecuteBalanceAdjustment} className="space-y-4">
              <div className="p-3 bg-zinc-50 dark:bg-zinc-900 rounded-[10px] border border-zinc-200 dark:border-zinc-800 text-xs space-y-1">
                <div className="text-zinc-600 dark:text-zinc-400">ইউজার: <span className="font-semibold text-zinc-900 dark:text-zinc-100">{selectedUser.personal_name}</span></div>
                <div className="text-zinc-600 dark:text-zinc-400">বর্তমান ওয়ালেট ব্যালেন্স: <span className="font-semibold text-emerald-700 dark:text-emerald-400 font-mono tabular-nums">৳{toBengaliNumber(userLiveBalance)}</span></div>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                  টাকার পরিমাণ (৳)
                </label>
                <input
                  type="number"
                  min="1"
                  step="any"
                  required
                  placeholder="যেমন: ৫০০"
                  value={adjustAmount}
                  onChange={(e) => setAdjustAmount(e.target.value)}
                  className="w-full h-10 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-sm font-semibold text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c] font-mono tabular-nums"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                  কারণ / রেফারেন্স নোট
                </label>
                <input
                  type="text"
                  placeholder="যেমন: স্পেশাল বোনাস, অর্ডার রিফান্ড, ইত্যাদি"
                  value={adjustNote}
                  onChange={(e) => setAdjustNote(e.target.value)}
                  className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                />
              </div>

              {adjustFeedback && (
                <div className={`p-3 rounded-[10px] text-xs font-medium border ${
                  adjustFeedback.type === 'success'
                    ? 'bg-emerald-50/80 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900/60'
                    : 'bg-rose-50/80 dark:bg-rose-950/30 text-rose-800 dark:text-rose-300 border-rose-200 dark:border-rose-900/60'
                }`}>
                  {adjustFeedback.text}
                </div>
              )}

              <div className="pt-2 flex gap-2">
                <GlassButton
                  type="button"
                  onClick={() => setIsBalanceModalOpen(false)}
                  className="flex-1 h-9 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 text-xs font-medium rounded-[10px] transition-colors cursor-pointer"
                 material="tinted" tint={0.5}>
                  বাতিল
                </GlassButton>
                <GlassButton
                  type="submit"
                  disabled={adjustingBalance}
                  className={`flex-1 h-9 text-white text-xs font-medium rounded-[10px] transition-colors cursor-pointer disabled:opacity-50 ${
                    balanceActionType === 'credit'
                      ? 'bg-emerald-600 hover:bg-emerald-700'
                      : 'bg-rose-600 hover:bg-rose-700'
                  }`}
                 material="tinted" tint={0.5}>
                  {adjustingBalance ? 'আপডেট হচ্ছে...' : balanceActionType === 'credit' ? 'টাকা যোগ করুন' : 'টাকা কর্তন করুন'}
                </GlassButton>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* BAN CONFIRMATION MODAL */}
      {banConfirmUser && (
        <div className="fixed inset-0 bg-zinc-950/50 z-[65] flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl w-full max-w-md p-6 shadow-lg space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-[10px] bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                <Ban className="w-5 h-5" strokeWidth={1.5} />
              </div>
              <div>
                <h3 className="font-semibold text-zinc-900 dark:text-zinc-100 text-base">ইউজার ব্যান নিশ্চিত করুন</h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">ব্যান করলে এই ইউজার সিস্টেমে লগইন করতে পারবেন না।</p>
              </div>
            </div>
            <div className="p-3 bg-zinc-50 dark:bg-zinc-900 rounded-[10px] border border-zinc-200 dark:border-zinc-800 text-xs">
              <p className="font-semibold text-zinc-900 dark:text-zinc-100">{banConfirmUser.personal_name || 'ইউজার'}</p>
              <p className="text-zinc-500 dark:text-zinc-400 mt-0.5">{banConfirmUser.email || banConfirmUser.mobile_number}</p>
            </div>
            <div className="flex gap-2 pt-1">
              <GlassButton
                type="button"
                onClick={() => setBanConfirmUser(null)}
                disabled={actionLoading}
                className="flex-1 h-9 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 text-xs font-medium rounded-[10px] cursor-pointer"
               material="tinted" tint={0.5}>
                বাতিল
              </GlassButton>
              <GlassButton
                type="button"
                onClick={() => executeStatusUpdate(banConfirmUser.id, 'banned')}
                disabled={actionLoading}
                className="flex-1 h-9 bg-rose-600 hover:bg-rose-700 text-white text-xs font-medium rounded-[10px] cursor-pointer disabled:opacity-50"
               material="tinted" tint={0.5}>
                {actionLoading ? 'প্রসেস হচ্ছে...' : 'হ্যাঁ, ব্যান করুন'}
              </GlassButton>
            </div>
          </div>
        </div>
      )}
      {/* ROLE CHANGE CONFIRMATION MODAL */}
      {roleConfirmState && (
        <div className="fixed inset-0 bg-zinc-950/50 z-[70] flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl w-full max-w-md p-6 shadow-lg space-y-4">
            <div className="flex items-center gap-3">
              <div className={`w-10 h-10 rounded-[10px] border flex items-center justify-center shrink-0 ${
                roleConfirmState.nextRole === 'sub_admin'
                  ? 'bg-violet-50 dark:bg-violet-950/40 border-violet-200 dark:border-violet-900/60 text-violet-700 dark:text-violet-300'
                  : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900/60 text-emerald-700 dark:text-emerald-400'
              }`}>
                <ShieldCheck className="w-5 h-5" strokeWidth={1.5} />
              </div>
              <div>
                <h3 className="font-semibold text-zinc-900 dark:text-zinc-100 text-base">
                  রোল পরিবর্তন নিশ্চিত করুন
                </h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  {roleConfirmState.nextRole === 'sub_admin'
                    ? 'ইউজার পরবর্তী লগইনে সাব অ্যাডমিন প্যানেলে প্রবেশ করতে পারবেন।'
                    : 'ইউজার পুনরায় সাধারণ রিসেলার ড্যাশবোর্ডে ফিরে যাবেন।'}
                </p>
              </div>
            </div>
            <div className="p-3 bg-zinc-50 dark:bg-zinc-900 rounded-[10px] border border-zinc-200 dark:border-zinc-800 text-xs space-y-1">
              <p className="font-semibold text-zinc-900 dark:text-zinc-100">{roleConfirmState.user.personal_name || 'ইউজার'}</p>
              <p className="text-zinc-500 dark:text-zinc-400">{roleConfirmState.user.email || roleConfirmState.user.mobile_number}</p>
              <p className="text-zinc-600 dark:text-zinc-300 pt-1">
                নতুন রোল:{' '}
                <span className="font-semibold text-violet-700 dark:text-violet-300">
                  {roleConfirmState.nextRole === 'sub_admin' ? 'Sub Admin' : 'Reseller'}
                </span>
              </p>
            </div>
            <div className="flex gap-2 pt-1">
              <GlassButton
                type="button"
                onClick={() => setRoleConfirmState(null)}
                disabled={roleActionLoading}
                className="flex-1 h-9 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 text-xs font-medium rounded-[10px] cursor-pointer"
               material="tinted" tint={0.5}>
                বাতিল
              </GlassButton>
              <GlassButton
                type="button"
                onClick={executeRoleChange}
                disabled={roleActionLoading}
                className={`flex-1 h-9 text-white text-xs font-medium rounded-[10px] cursor-pointer disabled:opacity-50 ${
                  roleConfirmState.nextRole === 'sub_admin'
                    ? 'bg-violet-600 hover:bg-violet-700'
                    : 'bg-emerald-600 hover:bg-emerald-700'
                }`}
               material="tinted" tint={0.5}>
                {roleActionLoading ? 'আপডেট হচ্ছে...' : 'হ্যাঁ, পরিবর্তন করুন'}
              </GlassButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function RoleBadge({ role }: { role?: string | null }) {
  const normalized = normalizeUserRole(role);
  if (normalized === 'admin') {
    return (
      <span className="inline-flex items-center px-2 py-0.5 text-[10px] font-semibold uppercase rounded-md bg-orange-50 dark:bg-orange-950/50 text-[#c2410c] dark:text-orange-300 border border-orange-200/80 dark:border-orange-900/60">
        Admin
      </span>
    );
  }
  if (normalized === 'sub_admin') {
    return (
      <span className="inline-flex items-center px-2 py-0.5 text-[10px] font-semibold uppercase rounded-md bg-violet-50 dark:bg-violet-950/50 text-violet-700 dark:text-violet-300 border border-violet-200/80 dark:border-violet-900/60">
        Sub Admin
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-2 py-0.5 text-[10px] font-semibold uppercase rounded-md bg-zinc-100 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-800">
      Reseller
    </span>
  );
}

function StatusBadge({ status }: { status: string }) {
  if (status === 'suspended') return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium rounded-md bg-orange-50 dark:bg-orange-950/50 text-[#c2410c] dark:text-orange-300 border border-orange-200/80 dark:border-orange-900/60">
      <AlertTriangle className="w-3 h-3" strokeWidth={1.5} />
      <span>Suspended</span>
    </span>
  );
  if (status === 'banned') return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium rounded-md bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-400 border border-rose-200/80 dark:border-rose-900/60">
      <Ban className="w-3 h-3" strokeWidth={1.5} />
      <span>Banned</span>
    </span>
  );
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium rounded-md bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 border border-emerald-200/80 dark:border-emerald-900/60">
      <CheckCircle className="w-3 h-3" strokeWidth={1.5} />
      <span>Active</span>
    </span>
  );
}

function ProfileCompletionBadge({ completed }: { completed: boolean }) {
  if (completed) {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium rounded-md bg-lime-100/80 dark:bg-lime-950/40 text-lime-800 dark:text-lime-300 border border-lime-300/80 dark:border-lime-900/60">
        <ShieldCheck className="w-3 h-3" strokeWidth={1.5} />
        <span>সম্পন্ন</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium rounded-md bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-400 border border-amber-200/80 dark:border-amber-900/60">
      <Clock className="w-3 h-3" strokeWidth={1.5} />
      <span>অসম্পূর্ণ</span>
    </span>
  );
}

function OrderStatusBadge({ status }: { status: string }) {
  const s = status.toLowerCase();
  if (s.includes('deliver') || s.includes('complete')) {
    return <span className="px-2 py-0.5 text-[10px] font-semibold rounded-md bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 border border-emerald-200/80 dark:border-emerald-900/60">Delivered</span>;
  }
  if (s.includes('process') || s.includes('ship')) {
    return <span className="px-2 py-0.5 text-[10px] font-semibold rounded-md bg-violet-50 dark:bg-violet-950/50 text-violet-700 dark:text-violet-300 border border-violet-200/80 dark:border-violet-900/60">Processing</span>;
  }
  if (s.includes('cancel')) {
    return <span className="px-2 py-0.5 text-[10px] font-semibold rounded-md bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-400 border border-rose-200/80 dark:border-rose-900/60">Cancelled</span>;
  }
  if (s.includes('return')) {
    return <span className="px-2 py-0.5 text-[10px] font-semibold rounded-md bg-orange-50 dark:bg-orange-950/50 text-[#c2410c] dark:text-orange-300 border border-orange-200/80 dark:border-orange-900/60">Returned</span>;
  }
  return <span className="px-2 py-0.5 text-[10px] font-semibold rounded-md bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200/80 dark:border-amber-900/60">Pending</span>;
}

function InfoItem({ label, value, className = "", isPhone = false, isWhatsapp = false }: any) {
  return (
    <div className={`bg-zinc-50 dark:bg-zinc-900 p-3 rounded-[10px] border border-zinc-200 dark:border-zinc-800 ${className}`}>
      <p className="text-[10px] text-zinc-400 dark:text-zinc-500 font-medium uppercase mb-0.5">{label}</p>
      {isPhone && value !== 'N/A' ? (
        <a href={`tel:${value}`} className="text-xs text-[#c2410c] dark:text-orange-400 font-mono font-semibold hover:underline tabular-nums">
          {value}
        </a>
      ) : isWhatsapp && value !== 'N/A' ? (
        <a href={`https://wa.me/88${String(value).replace(/[^0-9]/g, '')}`} target="_blank" rel="noreferrer" className="text-xs text-emerald-700 dark:text-emerald-400 font-mono font-semibold hover:underline tabular-nums">
          {value}
        </a>
      ) : (
        <p className="text-xs text-zinc-800 dark:text-zinc-200 font-medium">{value}</p>
      )}
    </div>
  );
}
