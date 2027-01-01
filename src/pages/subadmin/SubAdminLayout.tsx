import React, { Suspense, createContext, useContext, useState, useEffect, useMemo } from 'react';
import { Outlet, useNavigate, useLocation, Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import {
  LayoutDashboard,
  Package,
  Users,
  MessageSquareCode,
  LifeBuoy,
  Wrench,
  Bot,
  ChevronDown,
  ChevronRight,
  Menu,
  X,
  Search,
  LogOut,
  ShieldCheck,
  ShieldAlert,
  ArrowLeft,
  ShoppingBag,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import ThemeToggle from '../../components/ThemeToggle';
import { GlassButton } from '../../components/liquid-glass';
import { CorbelMesh, CorbelPalettePicker, useCorbelPalette } from '../../components/ui/corbel-primitives';
import { checkIsAdmin } from '../../lib/authUtils';
import { supabase } from '../../lib/supabase';
import {
  ALL_ADMIN_PERMISSIONS,
  DEFAULT_SUB_ADMIN_PERMISSIONS,
  SUB_ADMIN_PERMISSION_KEYS,
  extractSubAdminPermissionsRow,
  isSubAdminRouteAllowed,
  normalizeSubAdminPermissions,
  type SubAdminPermissions,
} from '../../../shared/subAdminPermissions';

export interface SubAdminPermissionsContextValue {
  permissions: SubAdminPermissions;
  isMainAdmin: boolean;
  loading: boolean;
}

export const SubAdminPermissionsContext = createContext<SubAdminPermissionsContextValue | null>(null);

export function useSubAdminPermissions(): SubAdminPermissionsContextValue | null {
  return useContext(SubAdminPermissionsContext);
}

interface SubAdminSubItem {
  id: string;
  label: string;
  route: string;
}

interface SubAdminNavItem {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  route: string;
  children?: SubAdminSubItem[];
}

interface SubAdminNavGroup {
  id: string;
  title: string;
  groupIcon: React.ComponentType<{ className?: string }>;
  items: SubAdminNavItem[];
}

export const SUB_ADMIN_NAV_GROUPS: SubAdminNavGroup[] = [
  {
    id: 'overview',
    title: 'ওভারভিউ',
    groupIcon: LayoutDashboard,
    items: [
      { id: 'dashboard', label: 'সাব অ্যাডমিন ড্যাশবোর্ড', icon: LayoutDashboard, route: '/sub-admin' },
    ],
  },
  {
    id: 'catalog',
    title: 'প্রোডাক্ট ম্যানেজমেন্ট',
    groupIcon: Package,
    items: [
      {
        id: 'products',
        label: 'প্রোডাক্ট ক্যাটালগ (পূর্ণ অ্যাক্সেস)',
        icon: Package,
        route: '/sub-admin/products',
        children: [
          { id: 'products_all', label: 'সকল প্রোডাক্ট', route: '/sub-admin/products' },
          { id: 'products_active', label: 'এক্টিভ প্রোডাক্ট', route: '/sub-admin/products?status=active' },
          { id: 'products_inactive', label: 'ইন-এক্টিভ প্রোডাক্ট', route: '/sub-admin/products?status=inactive' },
        ],
      },
      {
        id: 'sync',
        label: 'ক্যাটালগ সিঙ্ক (Sync)',
        icon: RefreshCw,
        route: '/sub-admin/sync',
      },
    ],
  },
  {
    id: 'orders_section',
    title: 'অর্ডার ডিরেক্টরি',
    groupIcon: ShoppingBag,
    items: [
      {
        id: 'orders',
        label: 'অর্ডার তালিকা (শুধুমাত্র ভিউ)',
        icon: ShoppingBag,
        route: '/sub-admin/orders',
      },
    ],
  },
  {
    id: 'users_section',
    title: 'ইউজার ডিরেক্টরি',
    groupIcon: Users,
    items: [
      {
        id: 'users',
        label: 'ইউজার খুঁজুন ও বিস্তারিত',
        icon: Users,
        route: '/sub-admin/users',
      },
    ],
  },
  {
    id: 'help_support',
    title: 'সাপোর্ট ও হেল্পিং সেকশন',
    groupIcon: LifeBuoy,
    items: [
      {
        id: 'support',
        label: 'সাপোর্ট টিকিট',
        icon: MessageSquareCode,
        route: '/sub-admin/support',
        children: [
          { id: 'support_all', label: 'সকল টিকিট', route: '/sub-admin/support' },
          { id: 'support_open', label: 'ওপেন টিকিট', route: '/sub-admin/support?status=open' },
          { id: 'support_pending', label: 'অপেক্ষমাণ উত্তর', route: '/sub-admin/support?status=needs_reply' },
        ],
      },
      { id: 'help_center', label: 'হেল্পিং গাইড ও রিসোর্স', icon: LifeBuoy, route: '/sub-admin/help' },
    ],
  },
  {
    id: 'custom_ai',
    title: 'কাস্টম ও এআই সেকশন',
    groupIcon: Wrench,
    items: [
      { id: 'custom_tools', label: 'কাস্টম ওয়ার্কস্পেস ও নোটস', icon: Wrench, route: '/sub-admin/custom' },
      { id: 'ai_agent', label: 'Muse AI প্রোডাক্ট এজেন্ট', icon: Bot, route: '/sub-admin/ai-agent' },
      { id: 'ai_support', label: 'AI Support (লাইভ চ্যাট)', icon: MessageSquareCode, route: '/sub-admin/ai-support' },
    ],
  },
];

export default function SubAdminLayout() {
  const { user, profile, signOut } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const { theme } = useTheme();
  const { palette, setPalette } = useCorbelPalette();
  const isMainAdmin = checkIsAdmin(user, profile);

  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [drawerSearchTerm, setDrawerSearchTerm] = useState('');
  const [logoFailed, setLogoFailed] = useState(false);
  const [expandedGroupId, setExpandedGroupId] = useState<string | null>('catalog');
  const [expandedItemId, setExpandedItemId] = useState<string | null>('products');
  const [permissions, setPermissions] = useState<SubAdminPermissions>(
    isMainAdmin ? ALL_ADMIN_PERMISSIONS : DEFAULT_SUB_ADMIN_PERMISSIONS
  );
  const [permissionsLoading, setPermissionsLoading] = useState(!isMainAdmin);

  useEffect(() => {
    let cancelled = false;
    if (isMainAdmin) {
      setPermissions(ALL_ADMIN_PERMISSIONS);
      setPermissionsLoading(false);
      return;
    }
    const loadPermissions = async () => {
      setPermissionsLoading(true);
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        const token = sessionData?.session?.access_token;
        if (token) {
          try {
            const resp = await fetch('/api/sub-admin/me/permissions', {
              headers: { Authorization: `Bearer ${token}` },
            });
            if (resp.ok) {
              const payload = await resp.json().catch(() => null);
              if (payload?.success && payload?.permissions) {
                if (!cancelled) {
                  setPermissions(normalizeSubAdminPermissions(payload.permissions));
                  setPermissionsLoading(false);
                }
                return;
              }
            }
          } catch {
            // Fall through to direct Supabase lookup
          }
        }
        if (user?.id) {
          let { data, error } = await supabase
            .from('sub_admin_permissions')
            .select('permissions')
            .eq('user_id', user.id)
            .maybeSingle();
          if (error && (error.code === '42703' || error.code === 'PGRST204' || /column.*permissions/i.test(String(error.message || '')))) {
            const fallback = await supabase
              .from('sub_admin_permissions')
              .select(SUB_ADMIN_PERMISSION_KEYS.join(','))
              .eq('user_id', user.id)
              .maybeSingle();
            data = fallback.data as any;
            error = fallback.error;
          }
          if (!cancelled) {
            if (!error && data) {
              setPermissions(extractSubAdminPermissionsRow(data));
            } else {
              setPermissions(DEFAULT_SUB_ADMIN_PERMISSIONS);
            }
          }
        }
      } catch {
        if (!cancelled) {
          setPermissions(DEFAULT_SUB_ADMIN_PERMISSIONS);
        }
      } finally {
        if (!cancelled) setPermissionsLoading(false);
      }
    };
    void loadPermissions();
    return () => {
      cancelled = true;
    };
  }, [isMainAdmin, user?.id]);

  const permissionsContextValue = useMemo<SubAdminPermissionsContextValue>(
    () => ({ permissions, isMainAdmin, loading: permissionsLoading }),
    [permissions, isMainAdmin, permissionsLoading]
  );

  const permittedNavGroups = useMemo(() => {
    return SUB_ADMIN_NAV_GROUPS.map((group) => {
      const items = group.items.filter((item) =>
        isMainAdmin ? true : isSubAdminRouteAllowed(item.route, permissions)
      );
      return items.length > 0 ? { ...group, items } : null;
    }).filter(Boolean) as SubAdminNavGroup[];
  }, [isMainAdmin, permissions]);

  const currentRouteAllowed = isMainAdmin || isSubAdminRouteAllowed(location.pathname, permissions);

  useEffect(() => {
    setIsDrawerOpen(false);
    const fullCurrentPath = location.pathname + location.search;
    for (const group of permittedNavGroups) {
      for (const item of group.items) {
        if (item.children) {
          const hasChild = item.children.some(
            (c) => c.route === fullCurrentPath || location.pathname === c.route.split('?')[0]
          );
          if (hasChild) {
            setExpandedGroupId(group.id);
            setExpandedItemId(item.id);
            return;
          }
        }
        if (location.pathname === item.route.split('?')[0]) {
          setExpandedGroupId(group.id);
          return;
        }
      }
    }
  }, [location.pathname, location.search, permittedNavGroups]);

  useEffect(() => {
    document.body.style.overflow = isDrawerOpen ? 'hidden' : '';
    return () => {
      document.body.style.overflow = '';
    };
  }, [isDrawerOpen]);

  const filteredNavGroups = useMemo(() => {
    const q = drawerSearchTerm.trim().toLowerCase();
    if (!q) return permittedNavGroups;
    return permittedNavGroups.map((group) => {
      const items = group.items.filter(
        (item) =>
          item.label.toLowerCase().includes(q) ||
          item.children?.some((c) => c.label.toLowerCase().includes(q))
      );
      return items.length > 0 ? { ...group, items } : null;
    }).filter(Boolean) as SubAdminNavGroup[];
  }, [drawerSearchTerm, permittedNavGroups]);

  const activeNavInfo = useMemo(() => {
    const fullPath = location.pathname + location.search;
    for (const group of SUB_ADMIN_NAV_GROUPS) {
      for (const item of group.items) {
        if (item.children) {
          const exactChild = item.children.find((c) => c.route === fullPath);
          if (exactChild) {
            return {
              groupTitle: group.title,
              groupRoute: group.items[0]?.route || '/sub-admin',
              itemLabel: exactChild.label,
              itemRoute: exactChild.route,
            };
          }
        }
        if (location.pathname === item.route.split('?')[0]) {
          return {
            groupTitle: group.title,
            groupRoute: group.items[0]?.route || '/sub-admin',
            itemLabel: item.label,
            itemRoute: item.route,
          };
        }
      }
    }
    return {
      groupTitle: 'ওভারভিউ',
      groupRoute: '/sub-admin',
      itemLabel: 'সাব অ্যাডমিন ড্যাশবোর্ড',
      itemRoute: '/sub-admin',
    };
  }, [location.pathname, location.search]);

  const handleLogout = async () => {
    await signOut();
    navigate('/login', { replace: true });
  };

  const renderNavGroupList = (isMobileView: boolean) => {
    if (filteredNavGroups.length === 0) {
      return (
        <div className="p-6 text-center text-zinc-500 dark:text-zinc-400 text-xs">
          কোনো মেনু আইটেম পাওয়া যায়নি।
        </div>
      );
    }

    return (
      <div className="space-y-3 select-none">
        {filteredNavGroups.map((group, groupIdx) => {
          const GroupIcon = group.groupIcon;
          const isGroupExpanded = expandedGroupId === group.id || drawerSearchTerm.trim().length > 0;

          return (
            <div
              key={group.id}
              className={groupIdx > 0 ? 'pt-3 border-t border-zinc-200/80 dark:border-zinc-800/80' : ''}
            >
              <GlassButton
                type="button"
                onClick={() => setExpandedGroupId((prev) => (prev === group.id ? null : group.id))}
                size="sm"
                material="tinted"
                pull={false}
                className={`!h-auto !min-h-[36px] !w-full !justify-between !px-2 !py-1.5 rounded-[8px] text-left ${
                  isGroupExpanded
                    ? 'bg-white/35 dark:bg-white/5 text-zinc-900 dark:text-zinc-100 font-semibold'
                    : 'bg-white/20 dark:bg-white/[0.03] text-zinc-500 dark:text-zinc-400 font-medium'
                }`}
                aria-expanded={isGroupExpanded}
               tint={0.5}>
                <div className="flex items-center gap-2 min-w-0">
                  <GroupIcon
                    className={`w-3.5 h-3.5 shrink-0 ${
                      isGroupExpanded ? 'text-[#104b98] dark:text-blue-400' : 'text-zinc-400 dark:text-zinc-500'
                    }`}
                  />
                  <span className="text-[11px] uppercase tracking-wider font-semibold truncate">{group.title}</span>
                </div>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform duration-150 ${
                    isGroupExpanded ? 'rotate-180 text-[#104b98] dark:text-blue-400' : 'text-zinc-400'
                  }`}
                />
              </GlassButton>

              <div
                className={`grid transition-all duration-150 ease-out ${
                  isGroupExpanded ? 'grid-rows-[1fr] opacity-100 mt-1' : 'grid-rows-[0fr] opacity-0 pointer-events-none'
                }`}
              >
                <div className="overflow-hidden space-y-0.5">
                  {group.items.map((item) => {
                    const ItemIcon = item.icon;
                    const isItemActive = location.pathname === item.route.split('?')[0];
                    const hasChildren = Boolean(item.children && item.children.length > 0);
                    const isSubOpen = expandedItemId === item.id;
                    const navItemClass = `w-full flex items-center justify-between px-2.5 py-1.5 rounded-[8px] text-xs transition-colors text-left cursor-pointer min-h-[38px] ${
                      isItemActive && !hasChildren
                        ? 'admin-nav-item-active bg-[#104b98]/10 text-[#104b98] dark:text-blue-400 font-semibold'
                        : isItemActive && hasChildren
                          ? 'bg-zinc-100 dark:bg-zinc-800/80 text-zinc-900 dark:text-zinc-100 font-semibold'
                          : 'text-zinc-700 dark:text-zinc-300 font-medium hover:bg-zinc-100/80 dark:hover:bg-zinc-800/60'
                    }`;

                    return (
                      <div key={item.id} className="space-y-0.5">
                        {hasChildren ? (
                          <GlassButton
                            type="button"
                            onClick={() => {
                              setExpandedItemId((prev) => (prev === item.id ? null : item.id));
                            }}
                            aria-expanded={isSubOpen}
                            size="sm"
                            material="tinted"
                            pull={false}
                            className={`${navItemClass} !h-auto !min-h-[38px] !px-2.5 !py-1.5`}
                           tint={0.5}>
                            <div className="flex items-center gap-2.5 min-w-0">
                              <ItemIcon
                                className={`w-4 h-4 shrink-0 ${
                                  isItemActive ? 'text-[#104b98] dark:text-blue-400' : 'text-zinc-400 dark:text-zinc-500'
                                }`}
                              />
                              <span className="truncate leading-normal">{item.label}</span>
                            </div>
                            <ChevronDown
                              className={`w-3.5 h-3.5 text-zinc-400 transition-transform duration-150 ${
                                isSubOpen ? 'rotate-180 text-[#104b98] dark:text-blue-400' : ''
                              }`}
                            />
                          </GlassButton>
                        ) : (
                          <GlassButton
                            asChild
                            size="sm"
                            material="tinted"
                            pull={false}
                            className={`${navItemClass} !h-auto !min-h-[38px] !px-2.5 !py-1.5`}
                           tint={0.5}>
                            <Link
                              to={item.route}
                              onClick={() => {
                                if (isMobileView) setIsDrawerOpen(false);
                              }}
                              className="!flex !h-auto !min-h-[38px] !w-full !items-center !justify-between !px-2.5 !py-1.5 rounded-[8px]"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <ItemIcon
                                  className={`w-4 h-4 shrink-0 ${
                                    isItemActive ? 'text-[#104b98] dark:text-blue-400' : 'text-zinc-400 dark:text-zinc-500'
                                  }`}
                                />
                                <span className="truncate leading-normal">{item.label}</span>
                              </div>
                            </Link>
                          </GlassButton>
                        )}

                        {hasChildren && (
                          <div
                            className={`grid transition-all duration-150 ease-out pl-3.5 ${
                              isSubOpen ? 'grid-rows-[1fr] opacity-100 py-0.5' : 'grid-rows-[0fr] opacity-0 pointer-events-none'
                            }`}
                          >
                            <div className="overflow-hidden space-y-0.5 border-l border-zinc-200 dark:border-zinc-800 pl-2.5">
                              {item.children!.map((child) => {
                                const isChildActive =
                                  location.pathname + location.search === child.route ||
                                  (child.route === item.route && location.pathname === item.route && !location.search);

                                return (
                                  <GlassButton
                                    key={child.id}
                                    asChild
                                    size="sm"
                                    material="tinted"
                                    pull={false}
                                    className={`!h-auto !min-h-[34px] !w-full !justify-between !px-2.5 !py-1.5 rounded-[8px] text-[11px] text-left ${
                                      isChildActive
                                        ? 'admin-nav-item-active bg-[#104b98]/10 text-[#104b98] dark:text-blue-400 font-semibold'
                                        : 'bg-white/20 dark:bg-white/[0.03] text-zinc-600 dark:text-zinc-400 font-medium'
                                    }`}
                                   tint={0.5}>
                                    <Link
                                      to={child.route}
                                      onClick={() => {
                                        if (isMobileView) setIsDrawerOpen(false);
                                      }}
                                      className="!flex !h-auto !min-h-[34px] !w-full !items-center !justify-between !px-2.5 !py-1.5 rounded-[8px]"
                                    >
                                      <span className="truncate leading-snug">{child.label}</span>
                                    </Link>
                                  </GlassButton>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <SubAdminPermissionsContext.Provider value={permissionsContextValue}>
    <div
      className="admin-panel-root cb min-h-screen flex flex-col font-sans select-none antialiased relative overflow-x-clip"
      data-theme={theme}
      data-palette={palette}
    >
      <CorbelMesh />
      <Helmet>
        <title>BexoBD Sub Admin Console</title>
        <meta name="robots" content="noindex, nofollow" />
      </Helmet>

      {/* STICKY HEADER */}
      <header className="h-14 bg-white dark:bg-[#111113] border-b border-zinc-200 dark:border-zinc-800 px-3 sm:px-5 flex items-center justify-between shrink-0 sticky top-0 z-40">
        <div className="flex items-center gap-2.5 sm:gap-3 shrink-0 min-w-0">
          <GlassButton
            type="button"
            onClick={() => setIsDrawerOpen(!isDrawerOpen)}
            size="sm"
            material="tinted"
            pull={false}
            className="lg:hidden !h-10 !w-10 !px-0 rounded-[8px] bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-700 dark:text-zinc-200"
            aria-label="Toggle Navigation Drawer"
           tint={0.5}>
            <Menu className="w-5 h-5" strokeWidth={1.5} />
          </GlassButton>

          <Link to="/sub-admin" className="flex items-center gap-2.5 group shrink-0">
            {logoFailed ? (
              <div className="h-8 w-8 rounded-[8px] bg-[#104b98] text-white font-bold text-sm flex items-center justify-center shrink-0">
                B
              </div>
            ) : (
              <img
                src="/assets/aistudio/bexo_logo_exact.png"
                alt="BexoBD Logo"
                className="h-8 w-auto object-contain shrink-0 rounded-[8px]"
                onError={(e) => {
                  const target = e.currentTarget as HTMLImageElement;
                  if (target.src.includes('bexo_logo_exact.png')) {
                    target.src = '/logo.png';
                  } else {
                    setLogoFailed(true);
                  }
                }}
              />
            )}
            <div className="flex flex-col justify-center leading-none">
              <span className="text-sm sm:text-[15px] font-bold text-zinc-900 dark:text-zinc-100 group-hover:text-[#104b98] transition-colors tracking-tight">
                <span className="sm:hidden">Sub Admin</span>
                <span className="hidden sm:inline">BexoBD Sub Admin</span>
              </span>
              <span className="hidden sm:block text-[10px] text-zinc-500 dark:text-zinc-400 font-medium mt-0.5">
                Limited Operations Console
              </span>
            </div>
          </Link>

          <nav aria-label="Breadcrumb" className="hidden lg:flex items-center gap-2 pl-3 ml-1 border-l border-zinc-200 dark:border-zinc-800 text-xs min-w-0">
            <Link
              to={activeNavInfo.groupRoute}
              className="text-zinc-400 dark:text-zinc-500 hover:text-[#104b98] dark:hover:text-blue-400 font-medium transition-colors"
            >
              {activeNavInfo.groupTitle}
            </Link>
            <ChevronRight className="w-3.5 h-3.5 text-zinc-400 shrink-0" strokeWidth={1.5} />
            <Link
              to={activeNavInfo.itemRoute}
              className="font-semibold text-zinc-900 dark:text-zinc-100 hover:text-[#104b98] dark:hover:text-blue-400 truncate transition-colors"
            >
              {activeNavInfo.itemLabel}
            </Link>
          </nav>
        </div>

        <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
          {isMainAdmin && (
            <Link
              to="/admin"
              className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 bg-orange-50 dark:bg-orange-950/30 hover:bg-orange-100 dark:hover:bg-orange-950/50 text-[#c2410c] dark:text-orange-400 border border-orange-200 dark:border-orange-900/60 rounded-[8px] text-xs font-semibold transition-colors min-h-[36px]"
            >
              <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span>মেইন অ্যাডমিন</span>
            </Link>
          )}

          <CorbelPalettePicker palette={palette} onChange={setPalette} compact className="hidden lg:inline-flex" />

          <ThemeToggle variant="compact" className="w-9 h-9 min-w-[36px] min-h-[36px]" />

          <div className="hidden md:flex flex-col text-right pl-2.5 border-l border-zinc-200 dark:border-zinc-800">
            <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate max-w-[140px]">
              {profile?.personal_name || profile?.email || 'Sub Admin'}
            </span>
            <span className="text-[10px] text-[#104b98] dark:text-blue-400 font-semibold leading-none">
              {isMainAdmin ? 'Super Admin (Preview)' : 'Sub Admin'}
            </span>
          </div>

            <GlassButton
              type="button"
              onClick={handleLogout}
              size="sm"
              material="tinted"
              pull={false}
              className="!h-9 rounded-[8px] bg-rose-50/75 dark:bg-rose-950/30 text-rose-700 dark:text-rose-400"
              title="লগআউট"
             tint={0.5}>
            <LogOut className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span className="hidden sm:inline">লগআউট</span>
            </GlassButton>
        </div>
      </header>

      {/* BODY */}
      <div className="flex flex-1 overflow-x-clip relative">
        {/* MOBILE DRAWER */}
        {isDrawerOpen && (
          <div className="lg:hidden fixed inset-0 z-50 flex">
            <div
              onClick={() => setIsDrawerOpen(false)}
              className="fixed inset-0 bg-zinc-950/50"
              aria-hidden="true"
            />
            <div className="relative w-[88%] max-w-[340px] bg-white dark:bg-[#111113] h-full z-10 flex flex-col border-r border-zinc-200 dark:border-zinc-800 overflow-hidden">
              <div className="p-3.5 bg-white dark:bg-[#111113] border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2.5">
                  <ShieldCheck className="w-5 h-5 text-[#104b98]" strokeWidth={1.5} />
                  <h3 className="font-bold text-xs text-zinc-900 dark:text-zinc-100">সাব অ্যাডমিন নেভিগেশন</h3>
                </div>
                <GlassButton
                  type="button"
                  onClick={() => setIsDrawerOpen(false)}
                  className="p-2 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-[8px] text-zinc-500 cursor-pointer"
                  aria-label="Close Drawer"
                 tint={0.5}>
                  <X className="w-5 h-5" strokeWidth={1.5} />
                </GlassButton>
              </div>
              <div className="flex-1 overflow-y-auto p-3.5 space-y-3.5">
                <div className="relative">
                  <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" strokeWidth={1.5} />
                  <input
                    type="text"
                    value={drawerSearchTerm}
                    onChange={(e) => setDrawerSearchTerm(e.target.value)}
                    placeholder="মেনু খুঁজুন..."
                    className="w-full pl-9 pr-8 py-2 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs font-medium text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-[#104b98] min-h-[38px]"
                  />
                </div>
                {renderNavGroupList(true)}
              </div>
              <div className="p-3 border-t border-zinc-200 dark:border-zinc-800 shrink-0 space-y-2.5">
                <div className="flex items-center justify-between gap-2 px-1">
                  <span className="text-[11px] font-semibold cb-faint">থিম প্যালেট</span>
                  <CorbelPalettePicker palette={palette} onChange={setPalette} compact />
                </div>
                <GlassButton
                  type="button"
                  onClick={handleLogout}
                  className="w-full flex items-center justify-center gap-2 py-2.5 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-400 rounded-[10px] font-semibold text-xs border border-rose-200 dark:border-rose-900/60 cursor-pointer min-h-[40px]"
                 material="tinted" tint={0.5}>
                  <LogOut className="w-4 h-4" strokeWidth={1.5} />
                  <span>লগআউট করুন</span>
                </GlassButton>
              </div>
            </div>
          </div>
        )}

        {/* DESKTOP SIDEBAR */}
        <aside className="w-68 xl:w-72 bg-white dark:bg-[#111113] border-r border-zinc-200 dark:border-zinc-800 hidden lg:flex flex-col shrink-0 overflow-hidden">
          <div className="p-3.5 space-y-3 flex-1 overflow-y-auto">
            <div className="p-3 rounded-[10px] bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200/80 dark:border-blue-900/60">
              <div className="flex items-center gap-2 text-[#104b98] dark:text-blue-400">
                <ShieldCheck className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                <span className="text-xs font-semibold">সাব অ্যাডমিন অ্যাক্সেস</span>
              </div>
              <p className="text-[11px] text-zinc-600 dark:text-zinc-400 mt-1 leading-relaxed">
                পূর্ণ প্রোডাক্ট ক্যাটালগ, পূর্ণ সাপোর্ট কন্ট্রোল, অর্ডার ও ইউজার ডিরেক্টরি (ভিউ) এবং কাস্টম সেকশন।
              </p>
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" strokeWidth={1.5} />
              <input
                type="text"
                value={drawerSearchTerm}
                onChange={(e) => setDrawerSearchTerm(e.target.value)}
                placeholder="মেনু খুঁজুন..."
                className="w-full pl-9 pr-8 py-2 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs font-medium text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:bg-white dark:focus:bg-zinc-950 focus:border-[#104b98] transition-colors min-h-[38px]"
              />
              {drawerSearchTerm && (
                <GlassButton
                  type="button"
                  onClick={() => setDrawerSearchTerm('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-zinc-600 cursor-pointer"
                 tint={0.5}>
                  <X className="w-3.5 h-3.5" strokeWidth={1.5} />
                </GlassButton>
              )}
            </div>

            {renderNavGroupList(false)}
          </div>
        </aside>

        {/* MAIN CONTENT */}
        <main className="bexo-admin-main flex-1 min-w-0 p-3.5 sm:p-5 md:p-6">
          <div className="w-full max-w-7xl mx-auto space-y-6">
            <Suspense
              fallback={
                <div className="min-h-[50vh] flex flex-col items-center justify-center gap-3 text-zinc-500 dark:text-zinc-400">
                  <div className="w-7 h-7 border-2 border-[#104b98] border-t-transparent rounded-full animate-spin" />
                  <span className="text-xs font-medium">পেজ লোড হচ্ছে...</span>
                </div>
              }
            >
              {permissionsLoading ? (
                <div className="min-h-[40vh] flex flex-col items-center justify-center gap-3 text-zinc-500 dark:text-zinc-400">
                  <div className="w-6 h-6 border-2 border-[#104b98] border-t-transparent rounded-full animate-spin" />
                  <span className="text-xs font-medium">অনুমতি যাচাই হচ্ছে...</span>
                </div>
              ) : currentRouteAllowed ? (
                <Outlet />
              ) : (
                <div className="max-w-lg mx-auto my-12 p-6 rounded-xl bg-white dark:bg-[#111113] border border-rose-200 dark:border-rose-900/60 text-center space-y-3">
                  <div className="w-11 h-11 mx-auto rounded-full bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 flex items-center justify-center">
                    <ShieldAlert className="w-5 h-5" strokeWidth={1.6} />
                  </div>
                  <h2 className="text-base font-bold text-zinc-900 dark:text-zinc-100">এই সেকশনে আপনার অনুমতি নেই</h2>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                    প্রধান অ্যাডমিন এই মডিউলটি আপনার অ্যাকাউন্টের জন্য বন্ধ রেখেছেন। প্রয়োজন হলে প্রধান অ্যাডমিনের সাথে যোগাযোগ করুন।
                  </p>
                  <Link
                    to="/sub-admin"
                    className="inline-flex items-center gap-1.5 h-9 px-4 rounded-[10px] bg-[#104b98] text-white text-xs font-semibold hover:bg-[#0d3d7d] transition-colors"
                  >
                    <span>ড্যাশবোর্ডে ফিরে যান</span>
                  </Link>
                </div>
              )}
            </Suspense>
          </div>
        </main>
      </div>
    </div>
    </SubAdminPermissionsContext.Provider>
  );
}
