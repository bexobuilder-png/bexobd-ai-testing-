import React, { createContext, useContext, useEffect, useState, useRef, useCallback } from 'react';
import { useLocation } from 'react-router-dom';
import { supabase, isSupabaseConfigured } from './supabase';
import { clearProductQueryCaches, fetchPublicProducts } from './productsService';
import { loadCategoriesFromSupabase } from './catalogHierarchyService';
import {
  walletLedgerService,
  invalidateWalletLedgerCache,
  type WalletCursor,
} from './walletLedgerService';
import { getLearningVideos } from './learningVideoService';
import { useAuth } from '../contexts/AuthContext';
import {
  applyRealtimeCacheVersionUpdate,
  getAggregateCacheVersion,
  getLastProductsMutationAt,
  getRemoteCacheVersions,
  invalidateVersionedCache,
  isRealtimeSyncPaused,
} from './versionedCache';
import { invalidateLearningVideoBatchCache } from './videoSettingsBatchService';
import { queryClient, QUERY_KEYS } from './queryClient';
import {
  parseOrderMetadata,
  parseOrderAddressAndNotes,
  parseItemVariantDetails,
  isOrderAdvanceDeliveryPaid,
} from './orderCreationService';

export function isSyntheticDemoOrder(ord: any): boolean {
  const num = String(ord?.order_number ?? ord?.orderNumber ?? '').toUpperCase();
  const name = String(ord?.customer_name ?? ord?.customerName ?? '').trim().toLowerCase();
  const notes = String(ord?.notes || '').toLowerCase();
  const addr = String(ord?.delivery_address ?? ord?.customerAddress ?? '').toLowerCase();
  if (num.startsWith('TEST') || num.startsWith('DEMO')) return true;
  if (/^(test|demo)\b/i.test(name)) return true;
  if (notes.includes('[demo]') || notes.includes('demo_test') || addr.includes('demo test')) return true;
  return false;
}

export type NormalizedOrderStatus =
  | 'pending'
  | 'processing'
  | 'shipped'
  | 'delivered'
  | 'returned'
  | 'cancelled';

export function normalizeOrderStatus(
  orderStatus?: string | null,
  deliveryStatus?: string | null
): NormalizedOrderStatus {
  const s = String(orderStatus || '').toLowerCase().trim();
  const ds = String(deliveryStatus || '').toLowerCase().trim();

  // Prioritize explicit primary order_status terminal states over potentially stale delivery_status
  if (s.includes('return')) return 'returned';
  if (s.includes('cancel')) return 'cancelled';
  if (s.includes('deliver') || s.includes('complete')) return 'delivered';

  // Fallback to delivery_status terminal states when order_status is non-terminal or empty
  if (ds.includes('return')) return 'returned';
  if (ds.includes('cancel')) return 'cancelled';
  if (ds.includes('deliver') || ds.includes('complete')) return 'delivered';

  if (s.includes('ship') || s.includes('transit') || ds.includes('ship') || ds.includes('transit')) {
    return 'shipped';
  }
  if (s.includes('process') || s.includes('confirm') || ds.includes('process') || ds.includes('confirm')) {
    return 'processing';
  }
  return 'pending';
}

export function computeOrderProfitMetrics(ord: any): {
  pieces: number;
  wholesale: number;
  selling: number;
  profit: number;
  rawProfit: number;
  earnedProfit: number;
  potentialProfit: number;
  effectiveProfit: number;
  isProfitEarned: boolean;
  isCancelledOrReturned: boolean;
  normalizedStatus: NormalizedOrderStatus;
} {
  const lineItems = Array.isArray(ord?.order_items)
    ? ord.order_items
    : Array.isArray(ord?.items)
    ? ord.items
    : [];

  const pieces =
    Number(ord?.total_items ?? ord?.quantity) ||
    lineItems.reduce((acc: number, item: any) => acc + (Number(item?.quantity) || 1), 0) ||
    1;

  let selling = Number(ord?.productSubtotal ?? ord?.product_subtotal) || 0;
  if (selling === 0 && lineItems.length > 0) {
    selling = lineItems.reduce(
      (acc: number, item: any) => {
        const unit = Number(item?.customer_price ?? item?.selling_price ?? item?.unit_price ?? 0);
        const qty = Number(item?.quantity) || 1;
        return acc + (unit > 0 ? unit * qty : Number(item?.subtotal) || 0);
      },
      0
    );
  }
  if (selling === 0 && Number(ord?.sellingPrice) > 0) {
    selling = Number(ord.sellingPrice) * pieces;
  }
  if (selling === 0 && Number(ord?.totalAmount ?? ord?.total_amount) > 0) {
    const rawTotal = Number(ord?.totalAmount ?? ord?.total_amount) || 0;
    const delCharge = Number(ord?.deliveryCharge ?? ord?.delivery_charge) || 0;
    const payStatus = String(ord?.paymentStatus ?? ord?.payment_status ?? '').toLowerCase();
    const advPaid = Boolean(
      ord?.advancePaid ?? ord?.advance_delivery_charge ?? payStatus === 'delivery charge paid'
    );
    selling = Math.max(0, rawTotal - (advPaid ? 0 : delCharge));
  }

  let wholesale = Number(ord?.wholesaleSubtotal ?? ord?.wholesale_subtotal) || 0;
  if (wholesale === 0 && lineItems.length > 0) {
    wholesale = lineItems.reduce(
      (acc: number, item: any) =>
        acc + (Number(item?.wholesale_price ?? 0) * (Number(item?.quantity) || 1)),
      0
    );
  }
  if (wholesale === 0 && Number(ord?.resellerPrice) > 0) {
    wholesale = Number(ord.resellerPrice) * pieces;
  }

  let rawProfit = Number(ord?.resellerProfit ?? ord?.reseller_profit ?? ord?.profit ?? 0);
  if (rawProfit === 0 && lineItems.length > 0) {
    rawProfit = lineItems.reduce((acc: number, item: any) => acc + (Number(item?.profit) || 0), 0);
  }

  if (wholesale === 0 && rawProfit > 0 && selling >= rawProfit) {
    wholesale = selling - rawProfit;
  }
  if (rawProfit === 0 && selling > wholesale && wholesale > 0) {
    rawProfit = Math.max(0, selling - wholesale);
  }

  const normalizedStatus: NormalizedOrderStatus = ord?.status
    ? normalizeOrderStatus(ord.status, ord.delivery_status ?? ord.deliveryStatus)
    : normalizeOrderStatus(ord?.order_status, ord?.delivery_status);

  const isProfitEarned = normalizedStatus === 'delivered';
  const isCancelledOrReturned =
    normalizedStatus === 'cancelled' || normalizedStatus === 'returned';
  const earnedProfit = isProfitEarned ? rawProfit : 0;
  const potentialProfit = !isProfitEarned && !isCancelledOrReturned ? rawProfit : 0;
  const effectiveProfit = isCancelledOrReturned ? 0 : rawProfit;

  return {
    pieces,
    wholesale,
    selling,
    profit: rawProfit,
    rawProfit,
    earnedProfit,
    potentialProfit,
    effectiveProfit,
    isProfitEarned,
    isCancelledOrReturned,
    normalizedStatus,
  };
}

export type SectionKey = 'products' | 'wallet' | 'orders' | 'video';

interface SectionCacheState<T = any> {
  data: T | null;
  isLoading: boolean;
  isUpdating: boolean;
  error: string | null;
  lastFetched: number;
}

interface CacheContextType {
  useSectionData: <T = any>(sectionKey: SectionKey) => {
    data: T | null;
    isLoading: boolean;
    isUpdating: boolean;
    error: string | null;
    refetch: () => Promise<void>;
  };
  cacheVersion: number | null;
  refreshGlobalCache: () => Promise<void>;
  clearCacheAndLogout: () => void;
}

const CacheContext = createContext<CacheContextType | null>(null);

// IndexedDB helper for public shared data (products, video)
const IDB_NAME = 'bexo_realtime_cache_db';
const IDB_STORE = 'public_cache';
const IDB_VERSION = 2; // bumped to drop product lists cached without prices

function openIndexedDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      return reject(new Error('IndexedDB not supported'));
    }
    const request = indexedDB.open(IDB_NAME, IDB_VERSION);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
    request.onupgradeneeded = (event: any) => {
      const db = event.target.result;
      if (event.oldVersion === 1 && db.objectStoreNames.contains(IDB_STORE)) {
        db.deleteObjectStore(IDB_STORE);
      }
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
  });
}

async function getStoredPublicCache(key: string): Promise<{ data: any; version: number; savedAt?: number } | null> {
  try {
    const db = await openIndexedDB();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

async function setStoredPublicCache(key: string, data: any, version: number): Promise<void> {
  try {
    const db = await openIndexedDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      const req = store.put({ data, version, savedAt: Date.now() }, key);
      req.onsuccess = () => resolve(undefined);
      req.onerror = () => reject(req.error);
    });
  } catch {
    // ignore quota error
  }
}

async function clearStoredPublicCache(key: string): Promise<void> {
  try {
    const db = await openIndexedDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      const req = store.delete(key);
      req.onsuccess = () => resolve(undefined);
      req.onerror = () => reject(req.error);
    });
  } catch {
    // ignore errors
  }
}

const CACHE_AGGREGATE_VERSION_KEY = 'bexo_cache_versions_aggregate_v1';

function readStoredAppConfigVersion(): number | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(CACHE_AGGREGATE_VERSION_KEY);
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

function writeStoredAppConfigVersion(version: number): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(CACHE_AGGREGATE_VERSION_KEY, String(version));
  } catch {
    // ignore storage errors
  }
}

const CORE_ORDER_COLUMNS_LIST = [
  'id',
  'user_id',
  'order_number',
  'customer_name',
  'customer_phone',
  'customer_email',
  'delivery_district',
  'delivery_area',
  'delivery_address',
  'total_items',
  'product_subtotal',
  'wholesale_subtotal',
  'delivery_charge',
  'total_amount',
  'profit',
  'reseller_profit',
  'order_status',
  'delivery_status',
  'payment_status',
  'payment_method',
  'verification_token',
  'notes',
  'advance_delivery_charge',
  'created_at',
  'updated_at',
];

const CORE_ORDER_ITEM_COLUMNS_LIST = [
  'id',
  'product_id',
  'product_name',
  'product_image',
  'category_name',
  'subcategory_name',
  'quantity',
  'unit_price',
  'subtotal',
  'selling_price',
  'wholesale_price',
  'profit',
];

let activeOrderCols = [...CORE_ORDER_COLUMNS_LIST];
let activeOrderItemCols = [...CORE_ORDER_ITEM_COLUMNS_LIST];

function buildRealtimeOrdersSelect(orderCols: string[], itemCols: string[]): string {
  return `${orderCols.join(', ')}, order_items ( ${itemCols.join(', ')} )`;
}

const AUTH_ROUTES = [
  '/login',
  '/register',
  '/complete-profile',
  '/forgot-password',
  '/reset-password',
  '/auth/callback',
];

function isAuthPathname(pathname: string): boolean {
  return AUTH_ROUTES.some((route) => pathname === route || pathname.startsWith(`${route}/`));
}

const REALTIME_DEBOUNCE_MS = 2000;

export function CacheProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const location = useLocation();
  const userId = user?.id;
  const isAuthRoute = isAuthPathname(location.pathname);

  const [cache, setCache] = useState<Record<SectionKey, SectionCacheState>>({
    products: { data: null, isLoading: false, isUpdating: false, error: null, lastFetched: 0 },
    wallet: { data: null, isLoading: false, isUpdating: false, error: null, lastFetched: 0 },
    orders: { data: null, isLoading: false, isUpdating: false, error: null, lastFetched: 0 },
    video: { data: null, isLoading: false, isUpdating: false, error: null, lastFetched: 0 },
  });

  const [appCacheVersion, setAppCacheVersion] = useState<number | null>(() => readStoredAppConfigVersion());

  const mountedSectionsRef = useRef<Map<SectionKey, number>>(new Map());
  const channelsRef = useRef<any[]>([]);
  const appConfigVersionRef = useRef<number | null>(readStoredAppConfigVersion());
  const inFlightGlobalRefreshRef = useRef<Promise<void> | null>(null);
  const pendingQueuedVersionRef = useRef<number | null>(null);
  const inFlightSectionFetchesRef = useRef<Map<SectionKey, Promise<any>>>(new Map());

  // Fetchers for each section (deduplicated per sectionKey while in flight)
  const fetchSectionData = useCallback(async (sectionKey: SectionKey, isBackgroundUpdate = false): Promise<any> => {
    const existingInFlight = inFlightSectionFetchesRef.current.get(sectionKey);
    if (existingInFlight) {
      return existingInFlight;
    }

    setCache(prev => ({
      ...prev,
      [sectionKey]: {
        ...prev[sectionKey],
        isLoading: !prev[sectionKey].data && !isBackgroundUpdate,
        isUpdating: Boolean(prev[sectionKey].data) || isBackgroundUpdate,
        error: null,
      },
    }));

    const taskPromise = (async () => {
    try {
      let resultData: any = null;
      const activeAppVer = appConfigVersionRef.current ?? 1;

      if (sectionKey === 'products') {
        const { products, error } = await fetchPublicProducts(isBackgroundUpdate);
        if (error && !products.length) throw new Error(error);
        resultData = products;
        if (products.length > 0 && products.every((p) => Number(p.reseller_price) > 0)) {
          await setStoredPublicCache('products', products, activeAppVer);
        } else {
          await clearStoredPublicCache('products');
        }
      } else if (sectionKey === 'video') {
        const videos = await getLearningVideos(isBackgroundUpdate);
        resultData = videos;
        await setStoredPublicCache('video', videos, activeAppVer);
      } else if (sectionKey === 'wallet') {
        if (!userId) {
          resultData = { transactions: [], balance: 0, hasMore: false, nextCursor: null as WalletCursor | null };
        } else {
          const [pageRes, balance] = await Promise.all([
            walletLedgerService.getUserTransactionsPage(userId, { limit: 50, cursor: null, includePassive: false }),
            walletLedgerService.getUserBalance(userId),
          ]);
          resultData = {
            transactions: pageRes.transactions,
            balance,
            hasMore: pageRes.hasMore,
            nextCursor: pageRes.nextCursor,
          };
        }
      } else if (sectionKey === 'orders') {
        if (!userId) {
          resultData = [];
        } else {
          let dbOrders: any[] | null = null;
          let ordersErr: any = null;

          for (let attempt = 0; attempt < 8; attempt++) {
            const selectClause = buildRealtimeOrdersSelect(activeOrderCols, activeOrderItemCols);
            const res = await supabase
              .from('orders')
              .select(selectClause)
              .eq('user_id', userId)
              .order('created_at', { ascending: false })
              .limit(1000);
            dbOrders = res.data as any[] | null;
            ordersErr = res.error;
            if (!ordersErr) break;

            const isMissingColErr =
              ordersErr.code === '42703' ||
              ordersErr.code === 'PGRST204' ||
              /column .* does not exist/i.test(String(ordersErr.message || ''));
            if (!isMissingColErr) break;

            const errMsg = String(ordersErr.message || '');
            const missingMatch =
              errMsg.match(/column\s+(?:[a-zA-Z0-9_]+\.)?"?([a-zA-Z0-9_]+)"?\s+does not exist/i) ||
              errMsg.match(/'([a-zA-Z0-9_]+)'\s+column/i);
            const missingCol = missingMatch?.[1];
            if (!missingCol) break;

            if (errMsg.includes('order_items')) {
              activeOrderItemCols = activeOrderItemCols.filter((c) => c !== missingCol);
            } else if (errMsg.includes('orders')) {
              activeOrderCols = activeOrderCols.filter((c) => c !== missingCol);
            } else {
              activeOrderCols = activeOrderCols.filter((c) => c !== missingCol);
              activeOrderItemCols = activeOrderItemCols.filter((c) => c !== missingCol);
            }

            const nextSelectClause = buildRealtimeOrdersSelect(activeOrderCols, activeOrderItemCols);
            if (nextSelectClause === selectClause) break;
          }

          if (ordersErr) throw ordersErr;

          const mapped = (dbOrders || []).map((db: any) => {
            const rawItems = Array.isArray(db.order_items) ? db.order_items : [];
            const firstItem = rawItems[0];
            const mappedItems = rawItems.map((it: any, idx: number) => {
              const parsedVariant = parseItemVariantDetails(it.category_name || '', it.subcategory_name || '');
              return {
                id: it.id || `it-${idx}`,
                product_id: it.product_id || null,
                code: parsedVariant.code || '',
                name: it.product_name || '',
                image: it.product_image || '',
                customer_price: Number(it.unit_price ?? it.selling_price) || 0,
                wholesale_price: Number(it.wholesale_price) || 0,
                quantity: Number(it.quantity) || 1,
                size: parsedVariant.size || '',
                color: parsedVariant.color || '',
              };
            });
            const qty = Number(db.total_items) || mappedItems.reduce((sum: number, i: any) => sum + i.quantity, 0) || 1;
            const subtotal = Number(db.product_subtotal) || 0;
            const wholesaleSub = Number(db.wholesale_subtotal) || mappedItems.reduce((sum: number, i: any) => sum + (i.wholesale_price * i.quantity), 0);
            const charge = Number(db.delivery_charge) || 0;
            const unitPrice = qty > 0 ? subtotal / qty : 0;
            const unitWholesale = qty > 0 ? wholesaleSub / qty : 0;
            const profit = Number(db.profit ?? db.reseller_profit ?? firstItem?.profit) || 0;

            const parsedAddr = parseOrderAddressAndNotes(db.delivery_address);
            const meta = parseOrderMetadata(db.delivery_address, db.notes, db);
            const courierMatch = (meta.courierNote || '').match(/\[কুরিয়ার:\s*([^\]]+)\]/);
            const consignmentMatch = (meta.courierNote || '').match(/\[কনসাইনমেন্ট আইডি:\s*([^\]]+)\]/);
            const resolvedCourierName = db.courier_name || (courierMatch ? courierMatch[1].trim() : '') || '';
            const resolvedTrackingId = db.tracking_id || (consignmentMatch ? consignmentMatch[1].trim() : '') || '';

            const statusNorm = normalizeOrderStatus(db.order_status, db.delivery_status);

            return {
              id: db.id,
              userId: db.user_id,
              orderNumber: db.order_number || '',
              customerName: db.customer_name || '',
              customerPhone: db.customer_phone || '',
              customerEmail: db.customer_email || '',
              customerAddress: parsedAddr.cleanAddress || db.delivery_address || '',
              cleanAddress: parsedAddr.cleanAddress || db.delivery_address || '',
              district: db.delivery_district || '',
              thana: db.delivery_area || '',
              productName: mappedItems[0]?.name || '',
              productImage: mappedItems[0]?.image || '',
              quantity: qty,
              productSubtotal: subtotal,
              wholesaleSubtotal: wholesaleSub,
              totalAmount: Number(db.total_amount) || 0,
              resellerPrice: unitWholesale,
              sellingPrice: unitPrice,
              deliveryCharge: charge,
              resellerProfit: profit,
              courierName: resolvedCourierName,
              trackingId: resolvedTrackingId,
              trackingUrl: meta.trackingUrl || '',
              courierNote: meta.courierNote || '',
              rawOrderStatus: db.order_status || 'Pending',
              rawDeliveryStatus: db.delivery_status || 'Not Processed',
              status: statusNorm,
              paymentStatus: db.payment_status || 'Pending',
              advancePaid: isOrderAdvanceDeliveryPaid(db),
              notes: meta.customerComment || parsedAddr.customerComment || '',
              adminNote: meta.adminNote || parsedAddr.adminNote || '',
              createdAt: new Date(db.created_at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }),
              rawCreatedAt: db.created_at,
              paymentMethod: db.payment_method || 'Cash on Delivery',
              verificationToken: db.verification_token || '',
              timeline: meta.timeline || [],
              items: mappedItems
            };
          });
          resultData = mapped;
        }
      }

      setCache(prev => ({
        ...prev,
        [sectionKey]: {
          data: resultData,
          isLoading: false,
          isUpdating: false,
          error: null,
          lastFetched: Date.now(),
        },
      }));

      return resultData;
    } catch (err: any) {
      console.error(`Error fetching section ${sectionKey}:`, err);
      setCache(prev => ({
        ...prev,
        [sectionKey]: {
          ...prev[sectionKey],
          isLoading: false,
          isUpdating: false,
          lastFetched: Date.now(),
          error: err.message || 'Failed to load data',
        },
      }));
      return null;
    } finally {
      inFlightSectionFetchesRef.current.delete(sectionKey);
    }
    })();

    inFlightSectionFetchesRef.current.set(sectionKey, taskPromise);
    return taskPromise;
  }, [userId]);

  const triggerGlobalStateRefetch = useCallback(async (nextVersion?: number): Promise<void> => {
    if (typeof nextVersion === 'number' && Number.isFinite(nextVersion) && nextVersion > 0) {
      appConfigVersionRef.current = nextVersion;
      writeStoredAppConfigVersion(nextVersion);
      setAppCacheVersion(nextVersion);
    }

    if (inFlightGlobalRefreshRef.current) {
      if (typeof nextVersion === 'number' && Number.isFinite(nextVersion)) {
        pendingQueuedVersionRef.current = nextVersion;
      }
      return inFlightGlobalRefreshRef.current;
    }

    const runRefresh = (async () => {
      try {
        invalidateVersionedCache('categories');
        invalidateVersionedCache('products');
        invalidateVersionedCache('banners');
        invalidateVersionedCache('delivery');
        invalidateVersionedCache('video_settings');
        invalidateLearningVideoBatchCache();
        clearProductQueryCaches();

        await Promise.all([
          clearStoredPublicCache('products'),
          clearStoredPublicCache('video'),
        ]);

        void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.homeSliders });
        void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.siteAnnouncement });
        void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.siteSocialSettings });
        void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.categories });
        void queryClient.invalidateQueries({ queryKey: ['admin', 'category_counts'] });
        void queryClient.invalidateQueries({ queryKey: ['admin', 'products'] });

        setCache(prev => ({
          ...prev,
          products:
            (mountedSectionsRef.current.get('products') || 0) > 0
              ? prev.products
              : { data: null, isLoading: false, isUpdating: false, error: null, lastFetched: 0 },
          video:
            (mountedSectionsRef.current.get('video') || 0) > 0
              ? prev.video
              : { data: null, isLoading: false, isUpdating: false, error: null, lastFetched: 0 },
        }));

        await loadCategoriesFromSupabase(true);

        const tasks: Promise<any>[] = [];
        if ((mountedSectionsRef.current.get('products') || 0) > 0) {
          tasks.push(fetchSectionData('products', true));
        }
        if ((mountedSectionsRef.current.get('video') || 0) > 0) {
          tasks.push(fetchSectionData('video', true));
        }
        if (tasks.length > 0) {
          await Promise.allSettled(tasks);
        }

        if (typeof window !== 'undefined') {
          window.dispatchEvent(new Event('bexo_products_updated'));
          window.dispatchEvent(
            new CustomEvent('bexo_cache_versions_updated', {
              detail: { cacheVersion: appConfigVersionRef.current },
            })
          );
        }
      } catch (err) {
        console.warn('[CacheProvider] Global cache refresh error:', err);
      } finally {
        inFlightGlobalRefreshRef.current = null;
        const queued = pendingQueuedVersionRef.current;
        pendingQueuedVersionRef.current = null;
        if (queued !== null && queued !== appConfigVersionRef.current) {
          void triggerGlobalStateRefetch(queued);
        }
      }
    })();

    inFlightGlobalRefreshRef.current = runRefresh;
    return runRefresh;
  }, [fetchSectionData]);

  // Initial load from IndexedDB for public data on non-auth routes
  useEffect(() => {
    if (isAuthRoute) return;
    let cancelled = false;
    (async () => {
      const knownVersion = appConfigVersionRef.current;
      const lastMutationAt = getLastProductsMutationAt();
      const cachedProd = await getStoredPublicCache('products');
      if (
        !cancelled &&
        cachedProd &&
        cachedProd.data &&
        (cachedProd.savedAt ?? 0) >= lastMutationAt &&
        (knownVersion === null || cachedProd.version === knownVersion)
      ) {
        setCache(prev => ({
          ...prev,
          products: prev.products.data
            ? prev.products
            : { ...prev.products, data: cachedProd.data, lastFetched: Date.now() },
        }));
      }
      const cachedVideo = await getStoredPublicCache('video');
      if (
        !cancelled &&
        cachedVideo &&
        cachedVideo.data &&
        (knownVersion === null || cachedVideo.version === knownVersion)
      ) {
        setCache(prev => ({
          ...prev,
          video: prev.video.data
            ? prev.video
            : { ...prev.video, data: cachedVideo.data, lastFetched: Date.now() },
        }));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isAuthRoute]);

  useEffect(() => {
    setCache(prev => ({
      ...prev,
      wallet: { data: null, isLoading: false, isUpdating: false, error: null, lastFetched: 0 },
      orders: { data: null, isLoading: false, isUpdating: false, error: null, lastFetched: 0 },
    }));
  }, [userId]);

  const fetchSectionDataRef = useRef(fetchSectionData);
  fetchSectionDataRef.current = fetchSectionData;

  // Realtime subscriptions setup: subscribe once, clean up cleanly, debounce events by 2000ms
  useEffect(() => {
    if (!isSupabaseConfigured() || isAuthRoute) return;

    // Sync initial version display once (uses 60s TTL cache)
    void getRemoteCacheVersions(false).then((remote) => {
      const maxVer = getAggregateCacheVersion(remote);
      if (maxVer && maxVer !== appConfigVersionRef.current) {
        appConfigVersionRef.current = maxVer;
        writeStoredAppConfigVersion(maxVer);
        setAppCacheVersion(maxVer);
      }
    });

    const pendingKeys = new Map<string, number>();
    let cacheFlushTimer: ReturnType<typeof setTimeout> | null = null;
    let walletTimer: ReturnType<typeof setTimeout> | null = null;
    let ordersTimer: ReturnType<typeof setTimeout> | null = null;

    const processUpdatedVersionKeys = () => {
      cacheFlushTimer = null;
      if (isRealtimeSyncPaused()) {
        pendingKeys.clear();
        return;
      }

      const entries = Array.from(pendingKeys.entries());
      pendingKeys.clear();
      if (entries.length === 0) return;

      let maxSeen = appConfigVersionRef.current || 0;
      for (const [updatedKey, newVersion] of entries) {
        if (newVersion > maxSeen) maxSeen = newVersion;
        const changed = applyRealtimeCacheVersionUpdate(updatedKey, newVersion);
        if (!changed) continue;

        if (updatedKey === 'products') {
          clearProductQueryCaches();
          if ((mountedSectionsRef.current.get('products') || 0) > 0) {
            void fetchSectionDataRef.current('products', true);
          }
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new Event('bexo_products_updated'));
          }
        } else if (updatedKey === 'categories') {
          invalidateVersionedCache('categories');
          void loadCategoriesFromSupabase(true);
        } else if (updatedKey === 'video_settings' || updatedKey === 'video') {
          invalidateVersionedCache('video_settings');
          invalidateLearningVideoBatchCache();
          if ((mountedSectionsRef.current.get('video') || 0) > 0) {
            void fetchSectionDataRef.current('video', true);
          }
        } else if (updatedKey === 'banners' || updatedKey === 'delivery') {
          invalidateVersionedCache(updatedKey);
        }
      }

      if (maxSeen > (appConfigVersionRef.current || 0)) {
        appConfigVersionRef.current = maxSeen;
        writeStoredAppConfigVersion(maxSeen);
        setAppCacheVersion(maxSeen);
      }
    };

    let privateChannel: any = null;
    if (userId) {
      const publicChannel = supabase
        .channel('public_cache_versions_channel')
        .on(
          'postgres_changes',
          { event: 'UPDATE', schema: 'public', table: 'cache_versions' },
          (payload) => {
            if (isRealtimeSyncPaused()) return;
            const updatedKey = payload.new?.key;
            const newVersion = Number(payload.new?.version) || 0;
            if (!updatedKey) return;

            const prevQueued = pendingKeys.get(updatedKey) || 0;
            if (newVersion > prevQueued) {
              pendingKeys.set(updatedKey, newVersion);
            }

            if (cacheFlushTimer) clearTimeout(cacheFlushTimer);
            cacheFlushTimer = setTimeout(processUpdatedVersionKeys, REALTIME_DEBOUNCE_MS);
          }
        )
        .subscribe();

      channelsRef.current.push(publicChannel);

      privateChannel = supabase
        .channel(`private_user_cache_${userId}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'wallet_transactions', filter: `user_id=eq.${userId}` },
          () => {
            if (isRealtimeSyncPaused()) return;
            invalidateWalletLedgerCache(userId);
            if ((mountedSectionsRef.current.get('wallet') || 0) === 0) return;
            if (walletTimer) clearTimeout(walletTimer);
            walletTimer = setTimeout(() => {
              void fetchSectionDataRef.current('wallet', true);
            }, REALTIME_DEBOUNCE_MS);
          }
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'orders', filter: `user_id=eq.${userId}` },
          () => {
            if (isRealtimeSyncPaused()) return;
            if ((mountedSectionsRef.current.get('orders') || 0) === 0) return;
            if (ordersTimer) clearTimeout(ordersTimer);
            ordersTimer = setTimeout(() => {
              void fetchSectionDataRef.current('orders', true);
            }, REALTIME_DEBOUNCE_MS);
          }
        )
        .subscribe();

      channelsRef.current.push(privateChannel);
    }

    const handleVideoUpdate = () => {
      if ((mountedSectionsRef.current.get('video') || 0) > 0) {
        void fetchSectionDataRef.current('video', true);
      }
    };
    window.addEventListener('bexo_learning_videos_updated', handleVideoUpdate);

    const handleWalletSyncEvent = () => {
      if (!userId) return;
      invalidateWalletLedgerCache(userId);
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.walletBalance(userId) });
      if ((mountedSectionsRef.current.get('wallet') || 0) > 0) {
        void fetchSectionDataRef.current('wallet', true);
      } else {
        setCache(prev => ({
          ...prev,
          wallet: { ...prev.wallet, data: null, lastFetched: 0 },
        }));
      }
    };

    const handleOrdersSyncEvent = () => {
      if (!userId) return;
      invalidateWalletLedgerCache(userId);
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.walletBalance(userId) });
      if ((mountedSectionsRef.current.get('orders') || 0) > 0) {
        void fetchSectionDataRef.current('orders', true);
      } else {
        setCache(prev => ({
          ...prev,
          orders: { ...prev.orders, data: null, lastFetched: 0 },
        }));
      }
      if ((mountedSectionsRef.current.get('wallet') || 0) > 0) {
        void fetchSectionDataRef.current('wallet', true);
      } else {
        setCache(prev => ({
          ...prev,
          wallet: { ...prev.wallet, data: null, lastFetched: 0 },
        }));
      }
    };

    const handleProductsInvalidationEvent = () => {
      void clearStoredPublicCache('products');
      if ((mountedSectionsRef.current.get('products') || 0) > 0) {
        void fetchSectionDataRef.current('products', true);
      } else {
        setCache(prev => ({
          ...prev,
          products: { ...prev.products, data: null, lastFetched: 0 },
        }));
      }
    };

    const handleVersionedInvalidationEvent = (ev: Event) => {
      const key = (ev as CustomEvent)?.detail?.key;
      if (key === 'products') {
        handleProductsInvalidationEvent();
      }
    };

    window.addEventListener('bexo_wallet_updated', handleWalletSyncEvent);
    window.addEventListener('bexo_add_balance_updated', handleWalletSyncEvent);
    window.addEventListener('bexo_orders_updated', handleOrdersSyncEvent);
    window.addEventListener('bexo_order_placed', handleOrdersSyncEvent);
    window.addEventListener('bexo_products_updated', handleProductsInvalidationEvent);
    window.addEventListener('bexo_versioned_cache_invalidated', handleVersionedInvalidationEvent);

    // Check cache_versions at most once every 15 minutes on focus/visibility; only refetch changed keys
    let lastFocusCheck = Date.now();
    const checkVersionUpdatesOnFocus = async () => {
      if (isRealtimeSyncPaused()) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (now - lastFocusCheck < 15 * 60 * 1000) return;
      lastFocusCheck = now;

      const remote = await getRemoteCacheVersions(false);
      if (!remote) return;

      const maxVer = getAggregateCacheVersion(remote);
      if (maxVer && maxVer !== appConfigVersionRef.current) {
        appConfigVersionRef.current = maxVer;
        writeStoredAppConfigVersion(maxVer);
        setAppCacheVersion(maxVer);
      }

      if (typeof remote.categories === 'number' && applyRealtimeCacheVersionUpdate('categories', remote.categories)) {
        invalidateVersionedCache('categories');
        void loadCategoriesFromSupabase(true);
      }
      if (typeof remote.products === 'number' && applyRealtimeCacheVersionUpdate('products', remote.products)) {
        clearProductQueryCaches();
        if ((mountedSectionsRef.current.get('products') || 0) > 0) {
          void fetchSectionDataRef.current('products', true);
        }
        window.dispatchEvent(new Event('bexo_products_updated'));
      }
      if (typeof remote.video_settings === 'number' && applyRealtimeCacheVersionUpdate('video_settings', remote.video_settings)) {
        invalidateVersionedCache('video_settings');
        invalidateLearningVideoBatchCache();
        if ((mountedSectionsRef.current.get('video') || 0) > 0) {
          void fetchSectionDataRef.current('video', true);
        }
      }
      if (typeof remote.banners === 'number' && applyRealtimeCacheVersionUpdate('banners', remote.banners)) {
        invalidateVersionedCache('banners');
      }
      if (typeof remote.delivery === 'number' && applyRealtimeCacheVersionUpdate('delivery', remote.delivery)) {
        invalidateVersionedCache('delivery');
      }
    };

    window.addEventListener('focus', checkVersionUpdatesOnFocus);
    document.addEventListener('visibilitychange', checkVersionUpdatesOnFocus);

    return () => {
      if (cacheFlushTimer) clearTimeout(cacheFlushTimer);
      if (walletTimer) clearTimeout(walletTimer);
      if (ordersTimer) clearTimeout(ordersTimer);
      window.removeEventListener('bexo_learning_videos_updated', handleVideoUpdate);
      window.removeEventListener('bexo_wallet_updated', handleWalletSyncEvent);
      window.removeEventListener('bexo_add_balance_updated', handleWalletSyncEvent);
      window.removeEventListener('bexo_orders_updated', handleOrdersSyncEvent);
      window.removeEventListener('bexo_order_placed', handleOrdersSyncEvent);
      window.removeEventListener('bexo_products_updated', handleProductsInvalidationEvent);
      window.removeEventListener('bexo_versioned_cache_invalidated', handleVersionedInvalidationEvent);
      window.removeEventListener('focus', checkVersionUpdatesOnFocus);
      document.removeEventListener('visibilitychange', checkVersionUpdatesOnFocus);
      channelsRef.current.forEach(ch => {
        supabase.removeChannel(ch);
      });
      channelsRef.current = [];
    };
  }, [userId, isAuthRoute]);

  // Clear cache and unsubscribe all channels on logout
  const clearCacheAndLogout = useCallback(() => {
    channelsRef.current.forEach(ch => {
      supabase.removeChannel(ch);
    });
    channelsRef.current = [];
    setCache({
      products: { data: null, isLoading: false, isUpdating: false, error: null, lastFetched: 0 },
      wallet: { data: null, isLoading: false, isUpdating: false, error: null, lastFetched: 0 },
      orders: { data: null, isLoading: false, isUpdating: false, error: null, lastFetched: 0 },
      video: { data: null, isLoading: false, isUpdating: false, error: null, lastFetched: 0 },
    });
  }, []);

  const useSectionData = <T = any>(sectionKey: SectionKey) => {
    const sectionState = cache[sectionKey];

    useEffect(() => {
      const currentCount = mountedSectionsRef.current.get(sectionKey) || 0;
      mountedSectionsRef.current.set(sectionKey, currentCount + 1);
      return () => {
        const nextCount = (mountedSectionsRef.current.get(sectionKey) || 1) - 1;
        if (nextCount <= 0) {
          mountedSectionsRef.current.delete(sectionKey);
        } else {
          mountedSectionsRef.current.set(sectionKey, nextCount);
        }
      };
    }, [sectionKey]);

    useEffect(() => {
      const now = Date.now();
      const isPrivateSection = sectionKey === 'wallet' || sectionKey === 'orders';
      if (isPrivateSection && !userId) return;
      const isStale = (now - sectionState.lastFetched) > 300000; // 5 minute client cache TTL
      if (!sectionState.data && !sectionState.isLoading && !sectionState.error && (isStale || sectionState.lastFetched === 0)) {
        fetchSectionData(sectionKey);
      }
    }, [sectionKey, sectionState.data, sectionState.isLoading, sectionState.error, sectionState.lastFetched, userId, fetchSectionData]);

    const refetch = useCallback(async () => {
      await fetchSectionData(sectionKey, true);
    }, [sectionKey, fetchSectionData]);

    return {
      data: sectionState.data as T | null,
      isLoading: sectionState.isLoading,
      isUpdating: sectionState.isUpdating,
      error: sectionState.error,
      refetch,
    };
  };

  const refreshGlobalCache = useCallback(async () => {
    await triggerGlobalStateRefetch();
  }, [triggerGlobalStateRefetch]);

  return (
    <CacheContext.Provider
      value={{
        useSectionData,
        cacheVersion: appCacheVersion,
        refreshGlobalCache,
        clearCacheAndLogout,
      }}
    >
      {children}
    </CacheContext.Provider>
  );
}

export function useRealtimeCache() {
  const context = useContext(CacheContext);
  if (!context) {
    throw new Error('useRealtimeCache must be used within a CacheProvider');
  }
  return context;
}
