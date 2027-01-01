/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { lazy, Suspense, useEffect, useRef, useState, type ComponentType } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from './lib/queryClient';
import {
  BrowserRouter,
  Navigate,
  Outlet,
  matchRoutes,
  useLocation,
  useNavigate,
  useParams,
  useRoutes,
  type RouteMatch,
  type RouteObject,
} from 'react-router-dom';
import { AuthProvider } from './contexts/AuthContext';
import { ThemeProvider } from './contexts/ThemeContext';
import { CacheProvider } from './lib/realtimeCache';
import ScrollToTop from './components/ScrollToTop';
import ScrollRevealObserver from './components/ui/ScrollRevealObserver';
import MobileBottomNav from './components/MobileBottomNav';
import AnnouncementPopup from './components/AnnouncementPopup';
import OfflineOverlay from './components/OfflineOverlay';
import HomePage from './pages/HomePage';
import AboutPage from './pages/AboutPage';
import PublicProductsPage from './pages/PublicProductsPage';
import ProductDetailsPage from './pages/ProductDetailsPage';
import ServicesPage from './pages/ServicesPage';
import ContactPage from './pages/ContactPage';
import PrivacyPolicyPage from './pages/PrivacyPolicyPage';
import TermsPage from './pages/TermsPage';
import CustomizePrintPage from './pages/CustomizePrintPage';
import FaqPage from './pages/FaqPage';
import InvoiceVerificationPage from './pages/InvoiceVerificationPage';
import NotFoundPage from './pages/NotFoundPage';
import LoginPage from './pages/LoginPage';
import RegisterPage from './pages/RegisterPage';
import DashboardPage from './pages/DashboardPage';
import ProductsPage from './pages/ProductsPage';
import PublicLayout from './components/PublicLayout';
import ProtectedRoute from './components/ProtectedRoute';
import AdminProtectedRoute from './components/admin/AdminProtectedRoute';
import SubAdminProtectedRoute from './components/admin/SubAdminProtectedRoute';
import ErrorBoundary from './components/ErrorBoundary';
import { GlassSurfaceProvider } from '@/components/liquid-glass';

const CHUNK_RELOAD_STATE_KEY = 'bexo_chunk_reload_state';
const CHUNK_ROUTE_SNAPSHOT_KEY = 'bexo_chunk_reload_route_snapshot';
const WINDOW_NAME_RELOAD_PREFIX = '__bexo_chunk_reload__:';
const CHUNK_RELOAD_COOLDOWN_MS = 15_000;
const CHUNK_RELOAD_WINDOW_MS = 60_000;
const MAX_CONSECUTIVE_CHUNK_RELOADS = 1;
const ROUTE_SNAPSHOT_TTL_MS = 30_000;
const NORMALIZE_HTML_ROUTES = new Set([
  '/about',
  '/products',
  '/services',
  '/customize-print',
  '/contact',
  '/faq',
  '/privacy-policy',
  '/terms',
  '/verify-invoice',
  '/login',
  '/register',
  '/complete-profile',
  '/forgot-password',
  '/reset-password',
  '/admin',
  '/sub-admin',
  '/dashboard',
]);

export interface PathNormalizationReport {
  rawPathname: string;
  normalizedPathname: string;
  hadMultipleSlashes: boolean;
  hadTrailingSlash: boolean;
  strippedIndexHtmlArtifact: boolean;
  strippedAppShellArtifact: boolean;
  strippedHtmlExtension: boolean;
  wasModified: boolean;
}

export interface WaterfallSnapshot {
  navigationType: string;
  documentUrl: string;
  documentTransferSize: number | null;
  documentEncodedBodySize: number | null;
  servedFromCacheLikely: boolean;
  domInteractiveMs: number | null;
  domContentLoadedMs: number | null;
  scriptResourceCount: number;
  cssResourceCount: number;
  failedScriptResourceCount: number;
  documentTitleAtCheck: string;
}

export interface RouteDiagnosticRecord {
  phase: 'hydrate' | 'route-change' | 'pre-404';
  timestamp: string;
  rawWindowPathname: string;
  routerPathname: string;
  normalizedPathname: string;
  normalization: PathNormalizationReport;
  manifestMatched: boolean;
  windowManifestMatched: boolean;
  routerManifestMatched: boolean;
  matchedRouteChain: string[];
  didHydrateInitialClientRouting: boolean;
  historyReplacedBeforeRouterMount: boolean;
  willRenderFallback404: boolean;
  reason: string;
  waterfall: WaterfallSnapshot | null;
}

declare global {
  interface Window {
    __BEXO_CHUNK_RELOAD_IN_PROGRESS__?: boolean;
    __BEXO_LAST_ROUTE_DIAGNOSTIC__?: RouteDiagnosticRecord;
  }
}

function isDynamicImportError(err: unknown): boolean {
  const name = err instanceof Error ? err.name : '';
  const msg = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
  return (
    name === 'ChunkLoadError' ||
    msg.includes('failed to fetch dynamically imported module') ||
    msg.includes('importing a module script failed') ||
    msg.includes('error loading dynamically imported module') ||
    msg.includes('loading chunk') ||
    msg.includes('loading css chunk') ||
    msg.includes('unable to preload css') ||
    msg.includes('expected a javascript module script') ||
    msg.includes('text/html')
  );
}

function readReloadState(): { ts: number; count: number } | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(CHUNK_RELOAD_STATE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { ts?: number; count?: number };
      if (typeof parsed?.ts === 'number') {
        return {
          ts: parsed.ts,
          count: typeof parsed.count === 'number' && parsed.count > 0 ? parsed.count : 1,
        };
      }
    }
  } catch {}

  try {
    if (typeof window.name === 'string' && window.name.startsWith(WINDOW_NAME_RELOAD_PREFIX)) {
      const rawTail = window.name.slice(WINDOW_NAME_RELOAD_PREFIX.length);
      const [tsPart, countPart] = rawTail.split(':');
      const ts = Number(tsPart);
      const count = countPart ? Number(countPart) : 1;
      if (Number.isFinite(ts) && ts > 0) {
        return { ts, count: Number.isFinite(count) && count > 0 ? count : 1 };
      }
    }
  } catch {}

  return null;
}

function clearReloadState(): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.removeItem(CHUNK_RELOAD_STATE_KEY);
  } catch {}
  try {
    if (typeof window.name === 'string' && window.name.startsWith(WINDOW_NAME_RELOAD_PREFIX)) {
      window.name = '';
    }
  } catch {}
}

function tryRecordReloadAttempt(): boolean {
  if (typeof window === 'undefined') return false;
  const now = Date.now();
  const prev = readReloadState();
  if (prev !== null) {
    if (now - prev.ts < CHUNK_RELOAD_COOLDOWN_MS) {
      return false;
    }
    if (now - prev.ts < CHUNK_RELOAD_WINDOW_MS && prev.count >= MAX_CONSECUTIVE_CHUNK_RELOADS) {
      return false;
    }
  }

  const nextCount = prev !== null && now - prev.ts < CHUNK_RELOAD_WINDOW_MS ? prev.count + 1 : 1;
  let persisted = false;
  try {
    sessionStorage.setItem(
      CHUNK_RELOAD_STATE_KEY,
      JSON.stringify({ ts: now, count: nextCount, href: getCurrentRelativeUrl() })
    );
    persisted = true;
  } catch {}

  try {
    if (!persisted && typeof window.name === 'string') {
      window.name = `${WINDOW_NAME_RELOAD_PREFIX}${now}:${nextCount}`;
      persisted = true;
    }
  } catch {}

  // Never trigger reload if no persistence mechanism succeeded (avoids infinite reload loops)
  return persisted;
}

function saveRouteStateSnapshot(): string {
  if (typeof window === 'undefined') return '/';
  const relativeHref = getCurrentRelativeUrl();
  let safeUsr: unknown = null;
  try {
    const rawUsr = window.history.state?.usr ?? null;
    if (rawUsr !== null && rawUsr !== undefined) {
      safeUsr = JSON.parse(JSON.stringify(rawUsr));
    }
  } catch {
    safeUsr = null;
  }

  try {
    sessionStorage.setItem(
      CHUNK_ROUTE_SNAPSHOT_KEY,
      JSON.stringify({
        href: relativeHref,
        usr: safeUsr,
        ts: Date.now(),
      })
    );
  } catch {}

  return relativeHref;
}

let activeChunkReloadPromise: Promise<void> | null = null;

async function performCacheBustedFullRefresh(): Promise<void> {
  if (typeof window === 'undefined') return;
  if (activeChunkReloadPromise) return activeChunkReloadPromise;

  activeChunkReloadPromise = (async () => {
    window.__BEXO_CHUNK_RELOAD_IN_PROGRESS__ = true;
    const normalizedHref = saveRouteStateSnapshot();

    // Ensure the active browser URL is stripped of trailing slashes or cached HTML artifacts before reloading
    try {
      const currentRelative = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      if (normalizedHref !== currentRelative) {
        const currentState =
          window.history.state && typeof window.history.state === 'object'
            ? window.history.state
            : { idx: 0, key: 'default', usr: null };
        window.history.replaceState(currentState, '', normalizedHref);
      }
    } catch {}

    // Force the browser HTTP cache to revalidate the active HTML shell before reloading
    try {
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timeoutId = controller ? window.setTimeout(() => controller.abort(), 2000) : null;
      await fetch(window.location.href, {
        cache: 'no-store',
        credentials: 'same-origin',
        headers: {
          Accept: 'text/html',
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          Pragma: 'no-cache',
        },
        signal: controller?.signal,
      }).catch(() => {});
      if (timeoutId !== null) window.clearTimeout(timeoutId);
    } catch {}

    window.location.reload();
  })();

  return activeChunkReloadPromise;
}

if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return;
    }
    if (tryRecordReloadAttempt()) {
      void performCacheBustedFullRefresh();
    }
  });
}

function lazyWithRetry<T extends ComponentType<any>>(
  importer: () => Promise<{ default: T }>
) {
  return lazy(async () => {
    const maxTransientAttempts = 2;
    let lastError: unknown;

    for (let attempt = 0; attempt <= maxTransientAttempts; attempt++) {
      try {
        return await importer();
      } catch (err) {
        lastError = err;
        if (!isDynamicImportError(err)) {
          throw err;
        }
        if (attempt < maxTransientAttempts) {
          await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
        }
      }
    }

    if (
      typeof window !== 'undefined' &&
      (typeof navigator === 'undefined' || navigator.onLine !== false) &&
      tryRecordReloadAttempt()
    ) {
      void performCacheBustedFullRefresh();
      // Keep Suspense fallback mounted cleanly while reloading fresh modules
      return new Promise<{ default: T }>(() => {});
    }

    throw lastError;
  });
}

// Lazy-loaded Secondary Auth & Feature Pages
const ForgotPasswordPage = lazyWithRetry(() => import('./pages/ForgotPasswordPage'));
const ResetPasswordPage = lazyWithRetry(() => import('./pages/ResetPasswordPage'));
const CompleteProfilePage = lazyWithRetry(() => import('./pages/CompleteProfilePage'));

// Lazy-loaded Dashboard Secondary Feature Pages
const OrdersPage = lazyWithRetry(() => import('./pages/OrdersPage'));
const CartPage = lazyWithRetry(() => import('./pages/CartPage'));
const SalesProfitPage = lazyWithRetry(() => import('./pages/SalesProfitPage'));
const BalanceStatementPage = lazyWithRetry(() => import('./pages/BalanceStatementPage'));
const PassiveIncomePage = lazyWithRetry(() => import('./pages/PassiveIncomePage'));
const PassiveIncomeDashboardPage = lazyWithRetry(() => import('./pages/PassiveIncomeDashboardPage'));
const AdAccountPage = lazyWithRetry(() => import('./pages/AdAccountPage'));
const WithdrawPage = lazyWithRetry(() => import('./pages/WithdrawPage'));
const AddBalancePage = lazyWithRetry(() => import('./pages/AddBalancePage'));
const MobileRechargePage = lazyWithRetry(() => import('./pages/MobileRechargePage'));
const SupportLandingPage = lazyWithRetry(() => import('./pages/SupportLandingPage'));
const SupportCenterPage = lazyWithRetry(() => import('./pages/SupportCenterPage'));
const SupportTicketsListPage = lazyWithRetry(() => import('./pages/SupportTicketsListPage'));
const CreateSupportTicketPage = lazyWithRetry(() => import('./pages/CreateSupportTicketPage'));
const SupportTicketDetailPage = lazyWithRetry(() => import('./pages/SupportTicketDetailPage'));
const SalesGuidelinePage = lazyWithRetry(() => import('./pages/SalesGuidelinePage'));
const SubscriptionsPage = lazyWithRetry(() => import('./pages/SubscriptionsPage'));
const LearningVideosPage = lazyWithRetry(() => import('./pages/LearningVideosPage'));
const FreelanceMarketplacePage = lazyWithRetry(() => import('./pages/FreelanceMarketplacePage'));
const FreelanceServiceDetailsPage = lazyWithRetry(() => import('./pages/FreelanceServiceDetailsPage'));
const FreelanceInstructionsPage = lazyWithRetry(() => import('./pages/FreelanceInstructionsPage'));
const EcommerceWebsitePage = lazyWithRetry(() => import('./pages/EcommerceWebsitePage'));
const EcommercePackageDetailsPage = lazyWithRetry(() => import('./pages/EcommercePackageDetailsPage'));

// Lazy-loaded Profile Pages
const ProfileOverview = lazyWithRetry(() => import('./features/profile/pages/ProfileOverview').then(m => ({ default: m.ProfileOverview })));
const PersonalDetails = lazyWithRetry(() => import('./features/profile/pages/PersonalDetails').then(m => ({ default: m.PersonalDetails })));
const BusinessDetails = lazyWithRetry(() => import('./features/profile/pages/BusinessDetails').then(m => ({ default: m.BusinessDetails })));
const AddressDetails = lazyWithRetry(() => import('./features/profile/pages/AddressDetails').then(m => ({ default: m.AddressDetails })));
const SellerDetails = lazyWithRetry(() => import('./features/profile/pages/SellerDetails').then(m => ({ default: m.SellerDetails })));
const SecuritySettings = lazyWithRetry(() => import('./features/profile/pages/SecuritySettings').then(m => ({ default: m.SecuritySettings })));
const NotificationSettings = lazyWithRetry(() => import('./features/profile/pages/NotificationSettings').then(m => ({ default: m.NotificationSettings })));
const EditPersonalPage = lazyWithRetry(() => import('./features/profile/pages/EditPersonalPage').then(m => ({ default: m.EditPersonalPage })));
const EditBusinessPage = lazyWithRetry(() => import('./features/profile/pages/EditBusinessPage').then(m => ({ default: m.EditBusinessPage })));
const EditAddressPage = lazyWithRetry(() => import('./features/profile/pages/EditAddressPage').then(m => ({ default: m.EditAddressPage })));
const ChangePasswordPage = lazyWithRetry(() => import('./features/profile/pages/ChangePasswordPage').then(m => ({ default: m.ChangePasswordPage })));
const ChangeMobilePage = lazyWithRetry(() => import('./features/profile/pages/ChangeMobilePage').then(m => ({ default: m.ChangeMobilePage })));
const ChangeEmailPage = lazyWithRetry(() => import('./features/profile/pages/ChangeEmailPage').then(m => ({ default: m.ChangeEmailPage })));
const EditNotificationsPage = lazyWithRetry(() => import('./features/profile/pages/EditNotificationsPage').then(m => ({ default: m.EditNotificationsPage })));

// Lazy-loaded Admin Panel Pages
const AdminLayout = lazyWithRetry(() => import('./pages/admin/AdminLayout'));
const AdminDashboardOverview = lazyWithRetry(() => import('./pages/admin/AdminDashboardOverview'));
const AdminOrdersPage = lazyWithRetry(() => import('./pages/admin/AdminOrdersPage'));
const AdminManagerPage = lazyWithRetry(() => import('./pages/admin/AdminManagerPage'));
const AdminDeliverySettingsPage = lazyWithRetry(() => import('./pages/admin/AdminDeliverySettingsPage'));
const AdminProductsPage = lazyWithRetry(() => import('./pages/admin/AdminProductsPage'));
const AdminUserManagement = lazyWithRetry(() => import('./pages/admin/AdminUserManagement'));
const AdminUserActivityPage = lazyWithRetry(() => import('./pages/admin/AdminUserActivityPage'));
const AdminWithdrawalsPage = lazyWithRetry(() => import('./pages/admin/AdminWithdrawalsPage'));
const AdminAddBalancePage = lazyWithRetry(() => import('./pages/admin/AdminAddBalancePage'));
const AdminSupportTicketsPage = lazyWithRetry(() => import('./pages/admin/AdminSupportTicketsPage'));
const AdminSlidersPage = lazyWithRetry(() => import('./pages/admin/AdminSlidersPage'));
const AdminEntryPopupPage = lazyWithRetry(() => import('./pages/admin/AdminEntryPopupPage'));
const AdminSocialSettingsPage = lazyWithRetry(() => import('./pages/admin/AdminSocialSettingsPage'));
const AdminPaymentMethodsPage = lazyWithRetry(() => import('./pages/admin/AdminPaymentMethodsPage'));
const AdminAddAccountOptionsPage = lazyWithRetry(() => import('./pages/admin/AdminAddAccountOptionsPage'));
const AdminApiManagementPage = lazyWithRetry(() => import('./pages/admin/AdminApiManagementPage'));
const AdminVideoSettingsPage = lazyWithRetry(() => import('./pages/admin/AdminVideoSettingsPage'));
const AdminCoursePage = lazyWithRetry(() => import('./pages/admin/AdminCoursePage'));
const AdminLearningVideosPage = lazyWithRetry(() => import('./pages/admin/AdminLearningVideosPage'));
const AdminFreelanceMarketplacePage = lazyWithRetry(() => import('./pages/admin/AdminFreelanceMarketplacePage'));
const AdminEcommerceWebsitePage = lazyWithRetry(() => import('./pages/admin/AdminEcommerceWebsitePage'));
const AdminMobileRechargePage = lazyWithRetry(() => import('./pages/admin/AdminMobileRechargePage'));
const AdminPassiveIncomePage = lazyWithRetry(() => import('./pages/admin/AdminPassiveIncomePage'));
const AdminNotificationsSendPage = lazyWithRetry(() => import('./pages/admin/AdminNotificationsSendPage'));
const AdminSendEmailPage = lazyWithRetry(() => import('./pages/admin/AdminSendEmailPage'));
const AdminSyncLogsPage = lazyWithRetry(() => import('./pages/admin/AdminSyncLogsPage'));

// Lazy-loaded Sub Admin Panel Pages
const SubAdminLayout = lazyWithRetry(() => import('./pages/subadmin/SubAdminLayout'));
const SubAdminDashboardPage = lazyWithRetry(() => import('./pages/subadmin/SubAdminDashboardPage'));
const SubAdminUsersPage = lazyWithRetry(() => import('./pages/subadmin/SubAdminUsersPage'));
const SubAdminOrdersPage = lazyWithRetry(() => import('./pages/subadmin/SubAdminOrdersPage'));
const SubAdminHelpPage = lazyWithRetry(() => import('./pages/subadmin/SubAdminHelpPage'));
const SubAdminCustomPage = lazyWithRetry(() => import('./pages/subadmin/SubAdminCustomPage'));
const SubAdminAiAgentPage = lazyWithRetry(() => import('./pages/subadmin/SubAdminAiAgentPage'));
const SubAdminAiSupportPage = lazyWithRetry(() => import('./pages/subadmin/SubAdminAiSupportPage'));
const SubAdminSyncPage = lazyWithRetry(() => import('./pages/subadmin/SubAdminSyncPage'));
const AiAssistantPage = lazyWithRetry(() => import('./pages/AiAssistantPage'));

function OrderAliasRedirect() {
  const { id } = useParams<{ id: string }>();
  const target = id ? `/dashboard/orders?openInvoice=${encodeURIComponent(id)}` : '/dashboard/orders';
  return <Navigate to={target} replace />;
}

// Single authoritative React Router manifest (declared before routing helpers to prevent TDZ issues)
const APP_ROUTES_MANIFEST: RouteObject[] = [
  // Persistent Public Shell Routes (Navbar & Footer stay mounted across navigations and lazy loads)
  {
    element: <PublicLayout />,
    children: [
      { path: '/', element: <HomePage /> },
      { path: '/index.html', element: <Navigate to="/" replace /> },
      { path: '/app-shell', element: <Navigate to="/" replace /> },
      { path: '/app-shell.html', element: <Navigate to="/" replace /> },
      { path: '/about', element: <AboutPage /> },
      { path: '/products', element: <PublicProductsPage /> },
      { path: '/products/:productSlug', element: <ProductDetailsPage /> },
      { path: '/services', element: <ServicesPage /> },
      { path: '/customize-print', element: <CustomizePrintPage /> },
      { path: '/contact', element: <ContactPage /> },
      { path: '/faq', element: <FaqPage /> },
      { path: '/privacy-policy', element: <PrivacyPolicyPage /> },
      { path: '/terms', element: <TermsPage /> },
      { path: '/verify-invoice', element: <InvoiceVerificationPage /> },
      { path: '/verify-invoice/:invoiceId', element: <InvoiceVerificationPage /> },
    ],
  },
  { path: '/vendor-zone', element: <Navigate to="/dashboard?modal=vendor-zone" replace /> },
  {
    path: '/ai-assistant',
    element: (
      <Suspense fallback={<RouteLoadingFallback />}>
        <AiAssistantPage />
      </Suspense>
    ),
  },

  // Auth Pages (localized Suspense)
  {
    element: <AuthSuspenseWrapper />,
    children: [
      { path: '/login', element: <LoginPage /> },
      { path: '/register', element: <RegisterPage /> },
      { path: '/complete-profile', element: <CompleteProfilePage /> },
      { path: '/auth/callback', element: <CompleteProfilePage /> },
      { path: '/forgot-password', element: <ForgotPasswordPage /> },
      { path: '/reset-password', element: <ResetPasswordPage /> },
    ],
  },

  // Protected Admin Routes
  {
    element: <AdminProtectedRoute />,
    children: [
      { path: '/admin/dashboard', element: <Navigate to="/admin" replace /> },
      {
        path: '/admin',
        element: (
          <Suspense fallback={<RouteLoadingFallback />}>
            <AdminLayout />
          </Suspense>
        ),
        children: [
          { index: true, element: <AdminDashboardOverview /> },
          { path: 'orders', element: <AdminOrdersPage /> },
          { path: 'manager', element: <AdminManagerPage /> },
          { path: 'delivery-settings', element: <AdminDeliverySettingsPage /> },
          { path: 'products', element: <AdminProductsPage /> },
          { path: 'users', element: <AdminUserManagement /> },
          { path: 'users/activity', element: <AdminUserActivityPage /> },
          { path: 'withdrawals', element: <AdminWithdrawalsPage /> },
          { path: 'add-balance', element: <AdminAddBalancePage /> },
          { path: 'support', element: <AdminSupportTicketsPage /> },
          { path: 'sliders', element: <AdminSlidersPage /> },
          { path: 'entry-popup', element: <AdminEntryPopupPage /> },
          { path: 'social-settings', element: <AdminSocialSettingsPage /> },
          { path: 'payment-methods', element: <AdminPaymentMethodsPage /> },
          { path: 'add-account-options', element: <AdminAddAccountOptionsPage /> },
          { path: 'api-management', element: <AdminApiManagementPage /> },
          { path: 'video-settings', element: <AdminVideoSettingsPage /> },
          { path: 'course-settings', element: <AdminCoursePage /> },
          { path: 'learning-videos', element: <AdminLearningVideosPage /> },
          { path: 'freelance-marketplace', element: <AdminFreelanceMarketplacePage /> },
          { path: 'ecommerce-website', element: <AdminEcommerceWebsitePage /> },
          { path: 'mobile-recharge', element: <AdminMobileRechargePage /> },
          { path: 'passive-income', element: <AdminPassiveIncomePage /> },
          { path: 'send-notifications', element: <AdminNotificationsSendPage /> },
          { path: 'send-email', element: <AdminSendEmailPage /> },
          { path: 'sync-logs', element: <AdminSyncLogsPage /> },
        ],
      },
    ],
  },

  // Protected Sub Admin Routes (limited panel: full products, read-only users, help, support, custom, AI agent slot)
  {
    element: <SubAdminProtectedRoute />,
    children: [
      { path: '/sub-admin/dashboard', element: <Navigate to="/sub-admin" replace /> },
      {
        path: '/sub-admin',
        element: (
          <Suspense fallback={<RouteLoadingFallback />}>
            <SubAdminLayout />
          </Suspense>
        ),
        children: [
          { index: true, element: <SubAdminDashboardPage /> },
          { path: 'products', element: <AdminProductsPage /> },
          { path: 'sync', element: <SubAdminSyncPage /> },
          { path: 'orders', element: <SubAdminOrdersPage /> },
          { path: 'users', element: <SubAdminUsersPage /> },
          { path: 'support', element: <AdminSupportTicketsPage /> },
          { path: 'help', element: <SubAdminHelpPage /> },
          { path: 'custom', element: <SubAdminCustomPage /> },
          { path: 'ai-agent', element: <SubAdminAiAgentPage /> },
          { path: 'ai-support', element: <SubAdminAiSupportPage /> },
        ],
      },
    ],
  },

  // Protected Dashboard Routes & Top-Level Aliases (localized Suspense keeps shell stable)
  {
    element: <ProtectedRoute />,
    children: [
      {
        element: <AuthSuspenseWrapper />,
        children: [
          { path: '/dashboard', element: <DashboardPage /> },
          { path: '/dashboard/products', element: <ProductsPage /> },
          { path: '/dashboard/products/:productSlug', element: <ProductDetailsPage /> },
          { path: '/dashboard/orders', element: <OrdersPage /> },
          { path: '/dashboard/cart', element: <CartPage /> },
          { path: '/dashboard/checkout', element: <CartPage /> },
          { path: '/dashboard/reports/sales', element: <SalesProfitPage /> },
          { path: '/dashboard/sales', element: <SalesProfitPage /> },
          { path: '/dashboard/reports/balance', element: <BalanceStatementPage /> },
          { path: '/dashboard/balance-statement', element: <BalanceStatementPage /> },
          { path: '/dashboard/passive-income', element: <PassiveIncomePage /> },
          { path: '/dashboard/passive-income/dashboard', element: <PassiveIncomeDashboardPage /> },
          { path: '/dashboard/ad-account', element: <AdAccountPage /> },
          { path: '/dashboard/withdraw', element: <WithdrawPage /> },
          { path: '/dashboard/add-balance', element: <AddBalancePage /> },
          { path: '/dashboard/mobile-recharge', element: <MobileRechargePage /> },
          { path: '/dashboard/bexo-pay', element: <MobileRechargePage /> },
          { path: '/dashboard/bexopay', element: <MobileRechargePage /> },
          { path: '/dashboard/support', element: <SupportLandingPage /> },
          { path: '/dashboard/support-center', element: <SupportCenterPage /> },
          { path: '/dashboard/support/tickets', element: <SupportTicketsListPage /> },
          { path: '/dashboard/support/tickets/new', element: <CreateSupportTicketPage /> },
          { path: '/dashboard/support/tickets/:id', element: <SupportTicketDetailPage /> },
          { path: '/dashboard/customize-print', element: <CustomizePrintPage /> },
          { path: '/dashboard/sales-guideline', element: <SalesGuidelinePage /> },
          { path: '/dashboard/learning-videos', element: <LearningVideosPage /> },
          { path: '/dashboard/faq', element: <FaqPage /> },
          { path: '/dashboard/subscriptions', element: <SubscriptionsPage /> },
          { path: '/dashboard/freelance', element: <FreelanceMarketplacePage /> },
          { path: '/dashboard/freelance-instructions', element: <FreelanceInstructionsPage /> },
          { path: '/dashboard/freelance/:id', element: <FreelanceServiceDetailsPage /> },
          { path: '/dashboard/ecommerce-website', element: <EcommerceWebsitePage /> },
          { path: '/dashboard/ecommerce-website/package/:packageId', element: <EcommercePackageDetailsPage /> },
          { path: '/dashboard/settings', element: <ProfileOverview /> },
          { path: '/dashboard/settings/profile', element: <ProfileOverview /> },
          { path: '/dashboard/settings/profile/personal', element: <PersonalDetails /> },
          { path: '/dashboard/settings/profile/personal/edit', element: <EditPersonalPage /> },
          { path: '/dashboard/settings/profile/business', element: <BusinessDetails /> },
          { path: '/dashboard/settings/profile/business/edit', element: <EditBusinessPage /> },
          { path: '/dashboard/settings/profile/address', element: <AddressDetails /> },
          { path: '/dashboard/settings/profile/address/edit', element: <EditAddressPage /> },
          { path: '/dashboard/settings/profile/seller', element: <SellerDetails /> },
          { path: '/dashboard/settings/profile/security', element: <SecuritySettings /> },
          { path: '/dashboard/settings/profile/security/password', element: <ChangePasswordPage /> },
          { path: '/dashboard/settings/profile/security/mobile', element: <ChangeMobilePage /> },
          { path: '/dashboard/settings/profile/security/email', element: <ChangeEmailPage /> },
          { path: '/dashboard/settings/profile/notifications', element: <NotificationSettings /> },
          { path: '/dashboard/settings/profile/notifications/edit', element: <EditNotificationsPage /> },

          // Root Level Route Aliases for Direct Browsing / Browser Refresh
          { path: '/withdraw', element: <WithdrawPage /> },
          { path: '/withdrawals', element: <WithdrawPage /> },
          { path: '/cashout', element: <WithdrawPage /> },
          { path: '/cash-out', element: <WithdrawPage /> },
          { path: '/cashput', element: <WithdrawPage /> },
          { path: '/payout', element: <WithdrawPage /> },

          { path: '/add-balance', element: <AddBalancePage /> },
          { path: '/addbalance', element: <AddBalancePage /> },
          { path: '/recharge', element: <AddBalancePage /> },
          { path: '/mobile-recharge', element: <MobileRechargePage /> },
          { path: '/bexo-pay', element: <MobileRechargePage /> },
          { path: '/bexopay', element: <MobileRechargePage /> },

          { path: '/orders', element: <OrdersPage /> },
          { path: '/orders/:id', element: <OrderAliasRedirect /> },
          { path: '/my-orders', element: <OrdersPage /> },

          { path: '/cart', element: <CartPage /> },
          { path: '/checkout', element: <CartPage /> },
          { path: '/settings', element: <ProfileOverview /> },
          { path: '/profile', element: <ProfileOverview /> },
          { path: '/profile/personal', element: <Navigate to="/dashboard/settings/profile/personal" replace /> },
          { path: '/profile/business', element: <Navigate to="/dashboard/settings/profile/business" replace /> },
          { path: '/profile/address', element: <Navigate to="/dashboard/settings/profile/address" replace /> },
          { path: '/profile/seller', element: <Navigate to="/dashboard/settings/profile/seller" replace /> },
          { path: '/profile/security', element: <Navigate to="/dashboard/settings/profile/security" replace /> },
          { path: '/profile/notifications', element: <Navigate to="/dashboard/settings/profile/notifications" replace /> },
          { path: '/passive-income', element: <PassiveIncomePage /> },
          { path: '/passive-income/dashboard', element: <PassiveIncomeDashboardPage /> },
          { path: '/ad-account', element: <AdAccountPage /> },
          { path: '/balance-statement', element: <BalanceStatementPage /> },
          { path: '/wallet', element: <Navigate to="/dashboard/balance-statement" replace /> },
          { path: '/sales-profit', element: <SalesProfitPage /> },
          { path: '/sales', element: <SalesProfitPage /> },

          // Dedicated Support Page Aliases
          { path: '/support', element: <SupportLandingPage /> },
          { path: '/support/:id', element: <SupportTicketDetailPage /> },
          { path: '/support-center', element: <SupportCenterPage /> },
          { path: '/support/tickets', element: <SupportTicketsListPage /> },
          { path: '/tickets', element: <SupportTicketsListPage /> },
          { path: '/support/tickets/new', element: <CreateSupportTicketPage /> },
          { path: '/support/tickets/:id', element: <SupportTicketDetailPage /> },
          { path: '/subscriptions', element: <SubscriptionsPage /> },
          { path: '/sales-guideline', element: <SalesGuidelinePage /> },
          { path: '/ecommerce-website', element: <EcommerceWebsitePage /> },
          { path: '/ecommerce-website/package/:packageId', element: <EcommercePackageDetailsPage /> },
        ],
      },
    ],
  },
];

export function inspectAndNormalizePathname(rawPathname: string): PathNormalizationReport {
  const input = rawPathname || '/';
  let current = input.replace(/\/{2,}/g, '/');
  const hadMultipleSlashes = current !== input;
  const hadTrailingSlash = current.length > 1 && /\/+$/.test(current);

  if (current.length > 1) {
    current = current.replace(/\/+$/, '') || '/';
  }

  let strippedAppShellArtifact = false;
  const appShellPrefixMatch = current.match(/^\/app-shell(?:\.html)?(?:\/(.*))?$/i);
  if (appShellPrefixMatch) {
    strippedAppShellArtifact = true;
    current = appShellPrefixMatch[1] ? `/${appShellPrefixMatch[1]}` : '/';
  } else if (/\/app-shell(?:\.html)?$/i.test(current)) {
    strippedAppShellArtifact = true;
    current = current.replace(/\/app-shell(?:\.html)?$/i, '') || '/';
  }

  let strippedIndexHtmlArtifact = false;
  const indexHtmlPrefixMatch = current.match(/^\/index\.html(?:\/(.*))?$/i);
  if (indexHtmlPrefixMatch) {
    strippedIndexHtmlArtifact = true;
    current = indexHtmlPrefixMatch[1] ? `/${indexHtmlPrefixMatch[1]}` : '/';
  } else if (/\/index\.html$/i.test(current)) {
    strippedIndexHtmlArtifact = true;
    current = current.replace(/\/index\.html$/i, '') || '/';
  }

  if (current.length > 1) {
    current = current.replace(/\/+$/, '') || '/';
  }

  let strippedHtmlExtension = false;
  if (current.toLowerCase().endsWith('.html')) {
    const withoutHtml = (current.slice(0, -5) || '/').replace(/\/+$/, '') || '/';
    const isKnownStaticHtml = NORMALIZE_HTML_ROUTES.has(withoutHtml.toLowerCase());
    const matchesManifest =
      Boolean(matchRoutes(APP_ROUTES_MANIFEST, withoutHtml)) ||
      Boolean(matchRoutes(APP_ROUTES_MANIFEST, withoutHtml.toLowerCase()));
    if (isKnownStaticHtml || matchesManifest) {
      strippedHtmlExtension = true;
      current = withoutHtml;
    }
  }

  const normalizedPathname = current || '/';
  return {
    rawPathname: input,
    normalizedPathname,
    hadMultipleSlashes,
    hadTrailingSlash,
    strippedIndexHtmlArtifact,
    strippedAppShellArtifact,
    strippedHtmlExtension,
    wasModified: normalizedPathname !== input,
  };
}

export function normalizeClientPathname(rawPathname: string): string {
  return inspectAndNormalizePathname(rawPathname).normalizedPathname;
}

function getCurrentRelativeUrl(): string {
  if (typeof window === 'undefined') return '/';
  const normalizedPath = normalizeClientPathname(window.location.pathname);
  return `${normalizedPath}${window.location.search}${window.location.hash}`;
}

function formatMatchedRouteChain(matches: RouteMatch[] | null): string[] {
  if (!matches || matches.length === 0) return [];
  return matches
    .map((m) => (m.route.index ? '(index)' : m.route.path || ''))
    .filter(Boolean);
}

export function matchPathAgainstManifest(rawPathname: string): {
  matched: boolean;
  resolvedPathname: string;
  matchedRouteChain: string[];
  normalization: PathNormalizationReport;
} {
  const normalization = inspectAndNormalizePathname(rawPathname);
  const normalized = normalization.normalizedPathname;
  const directMatches = matchRoutes(APP_ROUTES_MANIFEST, normalized);
  if (directMatches && directMatches.length > 0) {
    return {
      matched: true,
      resolvedPathname: normalized,
      matchedRouteChain: formatMatchedRouteChain(directMatches),
      normalization,
    };
  }

  const lower = normalized.toLowerCase();
  if (lower !== normalized) {
    const lowerMatches = matchRoutes(APP_ROUTES_MANIFEST, lower);
    if (lowerMatches && lowerMatches.length > 0) {
      return {
        matched: true,
        resolvedPathname: lower,
        matchedRouteChain: formatMatchedRouteChain(lowerMatches),
        normalization,
      };
    }
  }

  return {
    matched: false,
    resolvedPathname: normalized,
    matchedRouteChain: [],
    normalization,
  };
}

function captureWaterfallSnapshot(): WaterfallSnapshot | null {
  if (typeof window === 'undefined' || typeof performance === 'undefined') return null;
  try {
    const navEntries = performance.getEntriesByType('navigation') as Array<
      PerformanceNavigationTiming & { responseStatus?: number }
    >;
    const nav = navEntries[0];
    const resources = performance.getEntriesByType('resource') as Array<
      PerformanceResourceTiming & { responseStatus?: number }
    >;
    const scriptResources = resources.filter((r) => r.initiatorType === 'script');
    const cssResources = resources.filter(
      (r) => r.initiatorType === 'link' || /\.css(\?|$)/i.test(r.name)
    );
    const failedScriptResourceCount = scriptResources.filter(
      (r) => typeof r.responseStatus === 'number' && r.responseStatus >= 400
    ).length;

    const transferSize = typeof nav?.transferSize === 'number' ? nav.transferSize : null;
    const encodedBodySize = typeof nav?.encodedBodySize === 'number' ? nav.encodedBodySize : null;

    return {
      navigationType: nav?.type || 'unknown',
      documentUrl: nav?.name || window.location.href,
      documentTransferSize: transferSize,
      documentEncodedBodySize: encodedBodySize,
      servedFromCacheLikely:
        transferSize !== null &&
        transferSize === 0 &&
        encodedBodySize !== null &&
        encodedBodySize > 0,
      domInteractiveMs:
        typeof nav?.domInteractive === 'number' ? Math.round(nav.domInteractive) : null,
      domContentLoadedMs:
        typeof nav?.domContentLoadedEventEnd === 'number'
          ? Math.round(nav.domContentLoadedEventEnd)
          : null,
      scriptResourceCount: scriptResources.length,
      cssResourceCount: cssResources.length,
      failedScriptResourceCount,
      documentTitleAtCheck: typeof document !== 'undefined' ? document.title : '',
    };
  } catch {
    return null;
  }
}

let didHydrateInitialClientRouting = false;
let initialHistoryReplacedBeforeMount = false;

function recordRouteDiagnostic(entry: RouteDiagnosticRecord, emitLog: boolean): void {
  if (typeof window !== 'undefined') {
    window.__BEXO_LAST_ROUTE_DIAGNOSTIC__ = entry;
  }
  if (!emitLog) return;

  const prefix = `[RouterDiagnostic:${entry.phase}]`;
  if (entry.phase === 'pre-404' || !entry.manifestMatched || entry.normalization.wasModified) {
    console.warn(prefix, entry);
  } else if (import.meta.env.DEV) {
    console.info(prefix, entry);
  }
}

function hydrateClientRoutingState(): boolean {
  if (typeof window === 'undefined') return false;
  if (didHydrateInitialClientRouting) return true;

  // Clean up window.name fallback marker after cooldown has elapsed
  try {
    if (typeof window.name === 'string' && window.name.startsWith(WINDOW_NAME_RELOAD_PREFIX)) {
      const tsPart = window.name.slice(WINDOW_NAME_RELOAD_PREFIX.length).split(':')[0];
      const ts = Number(tsPart);
      if (!Number.isFinite(ts) || Date.now() - ts >= CHUNK_RELOAD_WINDOW_MS) {
        window.name = '';
      }
    }
  } catch {}

  const rawPathname = window.location.pathname || '/';
  const manifestCheck = matchPathAgainstManifest(rawPathname);
  const normalizedPathname = manifestCheck.matched
    ? manifestCheck.resolvedPathname
    : manifestCheck.normalization.normalizedPathname;
  const targetRelativeUrl = `${normalizedPathname}${window.location.search}${window.location.hash}`;

  let restoredUsr: unknown = undefined;
  try {
    const rawSnapshot = sessionStorage.getItem(CHUNK_ROUTE_SNAPSHOT_KEY);
    if (rawSnapshot) {
      sessionStorage.removeItem(CHUNK_ROUTE_SNAPSHOT_KEY);
      const parsed = JSON.parse(rawSnapshot) as { href?: string; usr?: unknown; ts?: number };
      if (
        parsed &&
        typeof parsed.ts === 'number' &&
        Date.now() - parsed.ts < ROUTE_SNAPSHOT_TTL_MS &&
        parsed.href === targetRelativeUrl &&
        parsed.usr != null &&
        window.history.state?.usr == null
      ) {
        restoredUsr = parsed.usr;
      }
    }
  } catch {}

  const pathChanged = normalizedPathname !== rawPathname;
  if (pathChanged || restoredUsr !== undefined) {
    try {
      const currentState =
        window.history.state && typeof window.history.state === 'object'
          ? window.history.state
          : { idx: 0, key: 'default', usr: null };
      const nextState =
        restoredUsr !== undefined ? { ...currentState, usr: restoredUsr } : currentState;
      window.history.replaceState(nextState, '', targetRelativeUrl);
      initialHistoryReplacedBeforeMount = pathChanged;
    } catch {}
  }

  didHydrateInitialClientRouting = true;

  recordRouteDiagnostic(
    {
      phase: 'hydrate',
      timestamp: new Date().toISOString(),
      rawWindowPathname: rawPathname,
      routerPathname: normalizedPathname,
      normalizedPathname,
      normalization: manifestCheck.normalization,
      manifestMatched: manifestCheck.matched,
      windowManifestMatched: manifestCheck.matched,
      routerManifestMatched: manifestCheck.matched,
      matchedRouteChain: manifestCheck.matchedRouteChain,
      didHydrateInitialClientRouting,
      historyReplacedBeforeRouterMount: initialHistoryReplacedBeforeMount,
      willRenderFallback404: false,
      reason: pathChanged
        ? 'stripped_url_artifact_before_router_mount'
        : manifestCheck.matched
        ? 'manifest_matched_on_initial_hydration'
        : 'initial_pathname_unmatched_in_manifest',
      waterfall: captureWaterfallSnapshot(),
    },
    true
  );

  return true;
}

function RouteDiagnosticListener() {
  const location = useLocation();
  const navigate = useNavigate();
  const lastLoggedKeyRef = useRef<string>('');

  useEffect(() => {
    const rawWindowPathname =
      typeof window !== 'undefined' ? window.location.pathname || '/' : location.pathname;
    const windowCheck = matchPathAgainstManifest(rawWindowPathname);
    const routerCheck = matchPathAgainstManifest(location.pathname);

    // Ensure any post-mount navigation containing trailing slash or cached index.html/app-shell artifacts is cleaned immediately
    if (routerCheck.normalization.wasModified || (routerCheck.matched && routerCheck.resolvedPathname !== location.pathname)) {
      const cleanPathname = routerCheck.matched
        ? routerCheck.resolvedPathname
        : routerCheck.normalization.normalizedPathname;
      const cleanTarget = `${cleanPathname}${location.search}${location.hash}`;

      recordRouteDiagnostic(
        {
          phase: 'route-change',
          timestamp: new Date().toISOString(),
          rawWindowPathname,
          routerPathname: location.pathname,
          normalizedPathname: cleanPathname,
          normalization: routerCheck.normalization,
          manifestMatched: routerCheck.matched,
          windowManifestMatched: windowCheck.matched,
          routerManifestMatched: routerCheck.matched,
          matchedRouteChain: routerCheck.matchedRouteChain,
          didHydrateInitialClientRouting,
          historyReplacedBeforeRouterMount: initialHistoryReplacedBeforeMount,
          willRenderFallback404: false,
          reason: 'normalized_post_mount_url_artifacts',
          waterfall: captureWaterfallSnapshot(),
        },
        true
      );

      if (cleanPathname !== location.pathname) {
        navigate(cleanTarget, { replace: true });
      }
      return;
    }

    const logKey = `${location.pathname}${location.search}|${rawWindowPathname}|${routerCheck.matched}`;
    if (lastLoggedKeyRef.current !== logKey) {
      lastLoggedKeyRef.current = logKey;
      recordRouteDiagnostic(
        {
          phase: 'route-change',
          timestamp: new Date().toISOString(),
          rawWindowPathname,
          routerPathname: location.pathname,
          normalizedPathname: routerCheck.normalization.normalizedPathname,
          normalization: routerCheck.normalization,
          manifestMatched: routerCheck.matched || windowCheck.matched,
          windowManifestMatched: windowCheck.matched,
          routerManifestMatched: routerCheck.matched,
          matchedRouteChain:
            routerCheck.matchedRouteChain.length > 0
              ? routerCheck.matchedRouteChain
              : windowCheck.matchedRouteChain,
          didHydrateInitialClientRouting,
          historyReplacedBeforeRouterMount: initialHistoryReplacedBeforeMount,
          willRenderFallback404: false,
          reason: routerCheck.matched
            ? 'manifest_matched_active_route'
            : 'route_unmatched_awaiting_guard_evaluation',
          waterfall: captureWaterfallSnapshot(),
        },
        !routerCheck.matched || windowCheck.normalization.wasModified
      );
    }
  }, [location.pathname, location.search, location.hash, navigate]);

  return null;
}

function RouteLoadingFallback() {
  return (
    <div
      className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-[#020617] px-4"
      aria-busy="true"
    >
      <div className="flex flex-col items-center gap-3 text-slate-600 dark:text-slate-300">
        <div className="w-8 h-8 border-2 border-[#104b98] border-t-transparent rounded-full animate-spin" />
        <span className="text-xs font-medium">লোড হচ্ছে...</span>
      </div>
    </div>
  );
}

function AuthSuspenseWrapper() {
  return (
    <Suspense fallback={<RouteLoadingFallback />}>
      <Outlet />
    </Suspense>
  );
}

function GuardedNotFoundRoute() {
  const location = useLocation();
  const navigate = useNavigate();
  const lastPre404LogRef = useRef<string>('');
  const [routingHydrated, setRoutingHydrated] = useState<boolean>(() =>
    didHydrateInitialClientRouting ? true : hydrateClientRoutingState()
  );
  // Require at least one committed post-mount render tick before NotFoundPage (and its 404 title) can mount
  const [hydrationCommitSettled, setHydrationCommitSettled] = useState<boolean>(false);

  useEffect(() => {
    if (!routingHydrated) {
      const hydrated = hydrateClientRoutingState();
      if (hydrated) {
        setRoutingHydrated(true);
      }
    }
    setHydrationCommitSettled(true);
  }, [routingHydrated]);

  const currentWindowPathname =
    typeof window !== 'undefined' ? window.location.pathname || '/' : location.pathname;
  const windowManifestCheck = matchPathAgainstManifest(currentWindowPathname);
  const routerManifestCheck = matchPathAgainstManifest(location.pathname);
  const normalizedPathname = routerManifestCheck.normalization.normalizedPathname;

  const isChunkReloadInProgress =
    typeof window !== 'undefined' && Boolean(window.__BEXO_CHUNK_RELOAD_IN_PROGRESS__);

  let evaluationReason = 'no_manifest_match_confirmed';
  let willRenderFallback404 = true;

  if (!routingHydrated || !didHydrateInitialClientRouting || !hydrationCommitSettled) {
    willRenderFallback404 = false;
    evaluationReason = 'waiting_for_initial_client_routing_hydration';
  } else if (isChunkReloadInProgress) {
    willRenderFallback404 = false;
    evaluationReason = 'chunk_recovery_reload_in_progress';
  } else if (windowManifestCheck.matched) {
    willRenderFallback404 = false;
    evaluationReason =
      location.pathname !== windowManifestCheck.resolvedPathname
        ? 'window_location_matched_manifest_redirecting'
        : 'window_location_matched_manifest_prevented_404';
  } else if (
    routerManifestCheck.matched &&
    routerManifestCheck.resolvedPathname !== location.pathname
  ) {
    willRenderFallback404 = false;
    evaluationReason = 'router_location_matched_manifest_after_normalization';
  } else if (normalizedPathname !== location.pathname) {
    willRenderFallback404 = false;
    evaluationReason = 'stripping_url_artifacts_before_404';
  }

  useEffect(() => {
    const dedupeKey = `${currentWindowPathname}|${location.pathname}|${evaluationReason}|${willRenderFallback404}`;
    if (lastPre404LogRef.current !== dedupeKey) {
      lastPre404LogRef.current = dedupeKey;
      recordRouteDiagnostic(
        {
          phase: 'pre-404',
          timestamp: new Date().toISOString(),
          rawWindowPathname: currentWindowPathname,
          routerPathname: location.pathname,
          normalizedPathname,
          normalization: routerManifestCheck.normalization,
          manifestMatched: windowManifestCheck.matched || routerManifestCheck.matched,
          windowManifestMatched: windowManifestCheck.matched,
          routerManifestMatched: routerManifestCheck.matched,
          matchedRouteChain:
            windowManifestCheck.matchedRouteChain.length > 0
              ? windowManifestCheck.matchedRouteChain
              : routerManifestCheck.matchedRouteChain,
          didHydrateInitialClientRouting,
          historyReplacedBeforeRouterMount: initialHistoryReplacedBeforeMount,
          willRenderFallback404,
          reason: evaluationReason,
          waterfall: captureWaterfallSnapshot(),
        },
        true
      );
    }

    if (!routingHydrated || typeof window === 'undefined' || isChunkReloadInProgress) return;

    if (windowManifestCheck.matched && location.pathname !== windowManifestCheck.resolvedPathname) {
      const targetUrl = `${windowManifestCheck.resolvedPathname}${window.location.search}${window.location.hash}`;
      navigate(targetUrl, { replace: true });
    }
  }, [
    routingHydrated,
    isChunkReloadInProgress,
    currentWindowPathname,
    location.pathname,
    normalizedPathname,
    evaluationReason,
    willRenderFallback404,
    windowManifestCheck.matched,
    windowManifestCheck.resolvedPathname,
    routerManifestCheck.matched,
    routerManifestCheck.normalization,
    windowManifestCheck.matchedRouteChain,
    routerManifestCheck.matchedRouteChain,
    navigate,
  ]);

  // Never permit NotFoundPage before initial client routing hydration is verified and settled
  if (!routingHydrated || !didHydrateInitialClientRouting || !hydrationCommitSettled) {
    return null;
  }

  // Never flash or mount 404 UI/title while a chunk-recovery reload is underway
  if (isChunkReloadInProgress) {
    return null;
  }

  // If the current window.location or router location exists in the React Router manifest,
  // prevent NotFoundPage from mounting and synchronize to the canonical manifest route.
  if (windowManifestCheck.matched) {
    const search = typeof window !== 'undefined' ? window.location.search : location.search;
    const hash = typeof window !== 'undefined' ? window.location.hash : location.hash;
    const targetUrl = `${windowManifestCheck.resolvedPathname}${search}${hash}`;
    if (location.pathname !== windowManifestCheck.resolvedPathname) {
      return <Navigate to={targetUrl} replace />;
    }
    return null;
  }

  if (routerManifestCheck.matched && routerManifestCheck.resolvedPathname !== location.pathname) {
    return (
      <Navigate
        to={`${routerManifestCheck.resolvedPathname}${location.search}${location.hash}`}
        replace
      />
    );
  }

  if (normalizedPathname !== location.pathname) {
    return (
      <Navigate
        to={`${normalizedPathname}${location.search}${location.hash}`}
        replace
      />
    );
  }

  return <NotFoundPage />;
}

const APP_ROUTER_ROUTES: RouteObject[] = [
  ...APP_ROUTES_MANIFEST,
  {
    element: <PublicLayout />,
    children: [{ path: '*', element: <GuardedNotFoundRoute /> }],
  },
];

function AppRoutes() {
  return useRoutes(APP_ROUTER_ROUTES);
}

export default function App() {
  const initialHydrationRef = useRef(false);
  if (!initialHydrationRef.current) {
    initialHydrationRef.current = true;
    hydrateClientRoutingState();
  }

  useEffect(() => {
    const timer = window.setTimeout(() => {
      clearReloadState();
    }, CHUNK_RELOAD_WINDOW_MS);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider>
          <GlassSurfaceProvider surface="hybrid">
            <AuthProvider>
              <BrowserRouter>
                <CacheProvider>
                  <RouteDiagnosticListener />
                  <ScrollToTop />
                  <ScrollRevealObserver />
                  <AppRoutes />
                  <MobileBottomNav />
                  <AnnouncementPopup />
                  <OfflineOverlay />
                </CacheProvider>
              </BrowserRouter>
            </AuthProvider>
          </GlassSurfaceProvider>
        </ThemeProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
