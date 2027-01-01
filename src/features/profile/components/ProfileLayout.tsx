import React from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  User,
  Store,
  MapPin,
  ShieldCheck,
  Lock,
  Bell,
  ChevronLeft,
  ChevronRight,
  LifeBuoy,
  LogOut,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import DashboardLayout from '../../../components/dashboard/DashboardLayout';
import { useAuth } from '../../../contexts/AuthContext';
import { GlassButton } from '@/components/liquid-glass';

interface ProfileLayoutProps {
  children: React.ReactNode;
  title?: string;
  subtitle?: string;
  showBack?: boolean;
  backTo?: string;
  actionButton?: React.ReactNode;
}

export function ProfileLayout({
  children,
  title,
  subtitle,
  showBack = false,
  backTo = '/dashboard/settings/profile',
  actionButton,
}: ProfileLayoutProps) {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const { profile, signOut } = useAuth();

  const handleLogout = async () => {
    await signOut();
    navigate('/login', { replace: true });
  };

  const navItems = [
    {
      id: 'personal',
      label: t('categories.personal_title'),
      subtitle: t('categories.personal_desc'),
      path: '/dashboard/settings/profile/personal',
      icon: User,
      iconClass: 'bg-sky-50 text-[#104b98] dark:bg-sky-950/60 dark:text-sky-400',
    },
    {
      id: 'business',
      label: t('categories.business_title'),
      subtitle: t('categories.business_desc'),
      path: '/dashboard/settings/profile/business',
      icon: Store,
      iconClass: 'bg-orange-50 text-[#c2410c] dark:bg-orange-950/60 dark:text-orange-400',
    },
    {
      id: 'address',
      label: t('categories.address_title'),
      subtitle: t('categories.address_desc'),
      path: '/dashboard/settings/profile/address',
      icon: MapPin,
      iconClass: 'bg-sky-50 text-[#104b98] dark:bg-sky-950/60 dark:text-sky-400',
    },
    {
      id: 'seller',
      label: t('categories.seller_title'),
      subtitle: t('categories.seller_desc'),
      path: '/dashboard/settings/profile/seller',
      icon: ShieldCheck,
      iconClass: 'bg-emerald-50 text-[#059669] dark:bg-emerald-950/60 dark:text-emerald-400',
    },
    {
      id: 'security',
      label: t('categories.security_title'),
      subtitle: t('categories.security_desc'),
      path: '/dashboard/settings/profile/security',
      icon: Lock,
      iconClass: 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300',
    },
    {
      id: 'notifications',
      label: t('categories.notifications_title'),
      subtitle: t('categories.notifications_desc'),
      path: '/dashboard/settings/profile/notifications',
      icon: Bell,
      iconClass: 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-400',
    },
  ];

  const isCurrentActive = (itemPath: string) => {
    return (
      location.pathname === itemPath ||
      location.pathname.startsWith(`${itemPath}/`)
    );
  };

  return (
    <DashboardLayout>
      <div className="-mx-2 min-[360px]:-mx-3 -mt-2.5 sm:mx-0 sm:mt-0 w-auto sm:w-full max-w-5xl sm:mx-auto pb-12 font-sans text-zinc-900 dark:text-zinc-100">
        <div className="bg-[#fafaf9] dark:bg-[#09090b] sm:rounded-xl px-3 pt-3 pb-6 sm:p-5">
          {/* Navy Top App Bar on Sub-Pages */}
          {showBack ? (
            <div className="rounded-xl bg-[#104b98] text-white px-3.5 py-3 sm:px-5 sm:py-3.5 mb-4 sm:mb-5 border border-[#0d3d7d] flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 sm:gap-3.5 min-w-0">
                <Link
                  to={backTo}
                  className="w-9 h-9 sm:w-10 sm:h-10 rounded-[8px] bg-white text-zinc-900 hover:bg-zinc-100 flex items-center justify-center shrink-0 transition-transform active:scale-95"
                  aria-label={t('nav.back')}
                  title={t('nav.back')}
                >
                  <ChevronLeft className="w-5 h-5" strokeWidth={1.75} />
                </Link>

                {title && (
                  <div className="min-w-0">
                    <h1 className="text-sm sm:text-lg font-bold text-white truncate leading-tight">
                      {title}
                    </h1>
                    {subtitle && (
                      <p className="text-[11px] sm:text-xs text-sky-100/90 truncate mt-0.5">
                        {subtitle}
                      </p>
                    )}
                  </div>
                )}
              </div>

              {actionButton && (
                <div className="shrink-0">{actionButton}</div>
              )}
            </div>
          ) : (
            <div className="flex items-center justify-between gap-3 mb-4 min-h-[36px] px-1">
              <div className="flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
                <Link
                  to="/dashboard"
                  className="hover:text-zinc-900 dark:hover:text-zinc-200 font-medium"
                >
                  {t('nav.dashboard')}
                </Link>
                <ChevronRight className="w-3.5 h-3.5 text-[#104b98] dark:text-sky-400" strokeWidth={1.5} />
                <span className="font-bold text-zinc-900 dark:text-zinc-200">
                  {t('nav.my_account')}
                </span>
              </div>
              {actionButton && <div className="shrink-0">{actionButton}</div>}
            </div>
          )}

          {/* Desktop Responsive 2-Column Shell */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-start">
            {/* Desktop Left Navigation Menu */}
            <aside className="hidden lg:block lg:col-span-4 space-y-3.5 sticky top-4">
              {/* Quick Profile Summary Badge */}
              <div className="bg-white dark:bg-[#111113] rounded-xl border border-zinc-200 dark:border-zinc-800 p-3.5 space-y-3">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-full border-2 border-zinc-200 dark:border-zinc-700 overflow-hidden bg-zinc-100 dark:bg-zinc-800 shrink-0">
                    {profile?.avatar_url ? (
                      <img
                        src={profile.avatar_url}
                        alt={profile.personal_name || 'Seller'}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full text-zinc-800 dark:text-zinc-200 flex items-center justify-center font-bold text-sm">
                        {(profile?.personal_name || profile?.email || 'B')
                          .slice(0, 2)
                          .toUpperCase()}
                      </div>
                    )}
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-bold text-xs sm:text-sm text-zinc-900 dark:text-zinc-100 truncate">
                      {profile?.personal_name ||
                        profile?.email?.split('@')[0] ||
                        t('nav.my_account')}
                    </h3>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                      {profile?.business_name || profile?.email || ''}
                    </p>
                  </div>
                </div>

                <Link
                  to="/dashboard/settings/profile"
                  className="w-full py-2 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-[10px] text-xs font-semibold text-[#104b98] dark:text-sky-400 text-center block transition-colors border border-zinc-200 dark:border-zinc-800 active:scale-98"
                >
                  {t('nav.profile_overview')}
                </Link>
              </div>

              {/* Navigation Category Rows */}
              <nav className="bg-white dark:bg-[#111113] rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden divide-y divide-zinc-200 dark:divide-zinc-800">
                {navItems.map((item) => {
                  const IconComponent = item.icon;
                  const active = isCurrentActive(item.path);

                  return (
                    <Link
                      key={item.id}
                      to={item.path}
                      className={`flex items-center justify-between p-3.5 transition-colors cursor-pointer group min-h-[52px] ${
                        active
                          ? 'bg-sky-50/70 dark:bg-sky-950/30 text-zinc-900 dark:text-white font-bold'
                          : 'hover:bg-zinc-50 dark:hover:bg-zinc-900/60 text-zinc-700 dark:text-zinc-300'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-8 h-8 rounded-[8px] flex items-center justify-center shrink-0 ${item.iconClass}`}
                        >
                          <IconComponent className="w-4 h-4" strokeWidth={1.5} />
                        </div>
                        <div className="min-w-0">
                          <span className="text-xs sm:text-sm block truncate">
                            {item.label}
                          </span>
                        </div>
                      </div>

                      <ChevronRight
                        className={`w-4 h-4 shrink-0 transition-transform ${
                          active
                            ? 'text-[#104b98] dark:text-sky-400 translate-x-0.5'
                            : 'text-zinc-400 group-hover:text-[#104b98] dark:group-hover:text-sky-400'
                        }`}
                        strokeWidth={1.5}
                      />
                    </Link>
                  );
                })}
              </nav>

              {/* Support & Logout Section */}
              <div className="bg-white dark:bg-[#111113] rounded-xl border border-zinc-200 dark:border-zinc-800 p-2 space-y-1">
                <Link
                  to="/dashboard/support/tickets"
                  className="flex items-center gap-2.5 p-2.5 rounded-[8px] hover:bg-zinc-50 dark:hover:bg-zinc-900 text-xs font-semibold text-zinc-900 dark:text-zinc-200 transition-colors active:scale-98"
                >
                  <div className="w-7 h-7 rounded-[8px] bg-sky-50 text-[#104b98] dark:bg-sky-950/60 dark:text-sky-400 flex items-center justify-center shrink-0">
                    <LifeBuoy className="w-3.5 h-3.5" strokeWidth={1.5} />
                  </div>
                  <span>{t('nav.support')}</span>
                </Link>
                <GlassButton
                  type="button"
                  onClick={handleLogout}
                  className="w-full flex items-center gap-2.5 p-2.5 rounded-[8px] hover:bg-rose-50 dark:hover:bg-rose-950/30 text-xs font-semibold text-rose-600 dark:text-rose-400 transition-colors cursor-pointer active:scale-98"
                 tint={0.5}>
                  <div className="w-7 h-7 rounded-[8px] bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400 flex items-center justify-center shrink-0">
                    <LogOut className="w-3.5 h-3.5" strokeWidth={1.5} />
                  </div>
                  <span>{t('nav.logout')}</span>
                </GlassButton>
              </div>
            </aside>

            {/* Right Main Content (Details or Form) */}
            <main className="col-span-1 lg:col-span-8 min-w-0 w-full">
              {children}
            </main>
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}
