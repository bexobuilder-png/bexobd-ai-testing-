import { useState, useEffect, useRef, useMemo } from 'react';
import { supabase } from '../lib/supabase';
import { notifyChangeEvent } from '../lib/changeNotificationService';
import { 
  Search, 
  Package, 
  Truck, 
  Clock, 
  CheckCircle2, 
  XCircle, 
  RotateCcw, 
  Eye, 
  Download,
  Plus, 
  ArrowLeft,
  Trash2,
  AlertTriangle,
  X,
  Info,
  Store,
  Phone,
  MapPin,
  User,
  Mail,
  Pencil,
  Check,
  RefreshCw,
  Copy,
  CreditCard,
  Wallet,
  CheckSquare,
  ListFilter,
  Ban,
  BarChart3,
  Calendar,
  Filter,
  TrendingUp,
  Headphones,
  MessageSquare,
  ExternalLink,
  Loader2,
  AlertCircle,
  Send,
  Zap,
  Settings,
  ArrowRight,
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
  MoreHorizontal,
  ClipboardList
} from 'lucide-react';
import { useSearchParams, Link, useNavigate } from 'react-router-dom';
import DashboardLayout from '../components/dashboard/DashboardLayout';
import { useAuth } from '../contexts/AuthContext';
import { TableSkeleton } from '../components/ui/Skeleton';
import { toBengaliNumber } from '../data/categoryCatalog';
import { useRealtimeCache, computeOrderProfitMetrics, isSyntheticDemoOrder } from '../lib/realtimeCache';
import {
  parseOrderAddressAndNotes,
  parseOrderMetadata,
  serializeOrderNotes,
  formatBexoBDTimelineDate,
  parseItemVariantDetails,
  isOrderAdvanceDeliveryPaid,
  type OrderTimelineEvent
} from '../lib/orderCreationService';
import { walletLedgerService } from '../lib/walletLedgerService';
import { getPaymentMethods, type PaymentMethod } from '../lib/videoPaymentService';
import {
  downloadInvoiceImage,
  shareInvoiceImage,
  preloadInvoiceImagesAsDataUrls,
  type InvoiceImageFormat
} from '../lib/invoicePdfService';
import {
  getDeterministicInvoiceNumber,
  getInvoiceVerificationUrl
} from '../lib/invoiceUtils';
import ResellerInvoiceCard from '../components/invoice/ResellerInvoiceCard';
import UserOrderInvoiceSection from '../components/orders/UserOrderInvoiceSection';
import {
  canResellerModifyOrder,
  cancelResellerOrder,
  checkOrderCancellationEligibility,
  computeOrderCodAmount
} from '../lib/resellerOrderActionsService';
import { getHdProductImageUrl, getThumbnailProductImageUrl, handleHdImageError } from '../lib/imageOptimizer';
import { getSiteSocialSettings, DEFAULT_SITE_SETTINGS, type SiteSocialSettings } from '../lib/siteSettingsService';
import { GlassButton } from '@/components/liquid-glass';

export type TimelineEvent = OrderTimelineEvent;

interface OrderItem {
  id: string;
  orderNumber: string;
  userId?: string;
  resellerShopName?: string;
  resellerProviderName?: string;
  resellerLocation?: string;
  resellerDistrict?: string;
  resellerAddress?: string;
  resellerMobile?: string;
  resellerWhatsapp?: string;
  resellerEmail?: string;
  resellerAvatar?: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  customerAddress: string;
  cleanAddress?: string;
  district: string;
  thana?: string;
  productName: string;
  productImage: string;
  quantity: number;
  productSubtotal?: number;
  wholesaleSubtotal?: number;
  totalAmount?: number;
  resellerPrice: number;
  sellingPrice: number;
  deliveryCharge: number;
  resellerProfit: number;
  courierName: string;
  trackingId: string;
  trackingUrl?: string;
  courierNote?: string;
  rawOrderStatus?: string;
  rawDeliveryStatus?: string;
  status: 'pending' | 'processing' | 'shipped' | 'delivered' | 'returned' | 'cancelled';
  paymentStatus: 'Pending' | 'Verification Pending' | 'Delivery Charge Paid' | 'Paid' | 'Failed' | 'Refunded';
  advancePaid: boolean;
  notes?: string;
  adminNote?: string;
  createdAt: string;
  rawCreatedAt?: string;
  paymentMethod: string;
  verificationToken?: string;
  timeline: TimelineEvent[];
  items?: Array<{
    id: string;
    product_id?: string | null;
    code?: string;
    name: string;
    image: string;
    customer_price: number;
    wholesale_price: number;
    quantity: number;
    size: string;
    color?: string;
    unit?: string;
  }>;
}

const DEMO_PLACEHOLDER_NAMES = new Set([
  'bexo bd official admin',
  'bexo builder admin',
  'bexo admin',
  'bba bazar bari ai',
  'bba seller',
  'reseller shop',
  'bexo bd partner',
  'dhaka, bangladesh',
  'mohammadpur, dhaka, bangladesh',
  '+880 1613-071344'
]);

function cleanProfileValue(val?: string | null): string {
  if (!val) return '';
  const trimmed = String(val).trim();
  if (DEMO_PLACEHOLDER_NAMES.has(trimmed.toLowerCase())) return '';
  return trimmed;
}

function formatOrderDateBengaliYMD(isoOrText?: string): string {
  if (!isoOrText) return '';
  const d = new Date(isoOrText);
  if (!Number.isNaN(d.getTime())) {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return toBengaliNumber(`${year}-${month}-${day}`);
  }
  return toBengaliNumber(isoOrText.slice(0, 10));
}

function parseLocalDateBound(dateStr: string, endOfDay = false): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return new Date(dateStr);
  return endOfDay
    ? new Date(y, m - 1, d, 23, 59, 59, 999)
    : new Date(y, m - 1, d, 0, 0, 0, 0);
}

export default function OrdersPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { profile, user, refreshProfile, updateProfileState } = useAuth();
  const activeUserId = user?.id || profile?.id || '';

  const tabParam = searchParams.get('tab') || searchParams.get('view') || '';
  const filterParam = searchParams.get('status') || searchParams.get('filter') || 'all';
  const targetInvoiceQuery = searchParams.get('openInvoice') || searchParams.get('order') || searchParams.get('id') || searchParams.get('search');

  const currentTab: 'list' | 'report' | 'sales' | 'active' = 
    tabParam === 'report' ? 'report' : 
    tabParam === 'sales' ? 'sales' : 
    tabParam === 'active' || filterParam === 'active' ? 'active' : 'list';

  const { useSectionData } = useRealtimeCache();
  const { data: ordersCache, isLoading: loadingOrders, isUpdating, refetch: refetchOrders } = useSectionData<OrderItem[]>('orders');
  const realOrders = useMemo(
    () => (ordersCache || []).filter((order) => !isSyntheticDemoOrder(order)),
    [ordersCache]
  );
  const [profilesMap, setProfilesMap] = useState<Record<string, any>>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [showListFilterPanel, setShowListFilterPanel] = useState(false);
  const [listPaymentFilter, setListPaymentFilter] = useState<'all' | 'paid' | 'advance' | 'pending'>('all');
  const [listDateFrom, setListDateFrom] = useState('');
  const [listDateTo, setListDateTo] = useState('');
  const [listSortBy, setListSortBy] = useState<'newest' | 'oldest' | 'highest_profit'>('newest');
  const subParamRaw = (searchParams.get('sub') || 'all').toLowerCase();
  const activeSubFilter: 'all' | 'pending' | 'processing' | 'shipped' =
    subParamRaw === 'pending' || subParamRaw === 'processing' || subParamRaw === 'shipped'
      ? subParamRaw
      : 'all';
  const updateActiveSubFilter = (nextSub: 'all' | 'pending' | 'processing' | 'shipped') => {
    setSearchParams(params => {
      const next = new URLSearchParams(params);
      next.set('tab', 'active');
      next.set('status', 'active');
      if (nextSub === 'all') {
        next.delete('sub');
      } else {
        next.set('sub', nextSub);
      }
      return next;
    });
  };
  const [dismissedCompletedCard, setDismissedCompletedCard] = useState(false);
  const [copiedOrderNumber, setCopiedOrderNumber] = useState<string | null>(null);
  const [liveWalletBalance, setLiveWalletBalance] = useState<number>(0);
  const [dbPaymentMethods, setDbPaymentMethods] = useState<PaymentMethod[]>([]);
  
  // Dedicated Invoice View Order Object
  const [activeInvoiceOrder, setActiveInvoiceOrder] = useState<OrderItem | null>(null);
  const [invoiceImageMap, setInvoiceImageMap] = useState<Record<string, string>>({});
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);
  const [showDeliveryChargeInPdf, setShowDeliveryChargeInPdf] = useState(true);
  const invoiceCardRef = useRef<HTMLDivElement | null>(null);

  // Email invoice state & prompt
  const [sendingEmailOrder, setSendingEmailOrder] = useState<string | null>(null);
  const [emailSuccessOrder, setEmailSuccessOrder] = useState<string | null>(null);
  const [showEmailPromptModal, setShowEmailPromptModal] = useState<boolean>(false);
  const [manualCustomerEmailInput, setManualCustomerEmailInput] = useState<string>('');

  // Order Report Filter State (Screenshot 1 & 2: Order Status, Customer Mobile, Order ID, From, To)
  const [reportStatus, setReportStatus] = useState<string>('all');
  const [reportCustomerMobile, setReportCustomerMobile] = useState<string>('');
  const [reportOrderId, setReportOrderId] = useState<string>('');
  const [reportFromDate, setReportFromDate] = useState<string>('');
  const [reportToDate, setReportToDate] = useState<string>('');
  const [reportPageSize, setReportPageSize] = useState<number>(100);
  const [reportCurrentPage, setReportCurrentPage] = useState<number>(1);
  const [reportAppliedFilters, setReportAppliedFilters] = useState<{
    status: string;
    mobile: string;
    orderId: string;
    fromDate: string;
    toDate: string;
  }>({
    status: 'all',
    mobile: '',
    orderId: '',
    fromDate: '',
    toDate: ''
  });
  const [reportSortField, setReportSortField] = useState<'date' | 'orderId' | 'status'>('date');
  const [reportSortOrder, setReportSortOrder] = useState<'asc' | 'desc'>('desc');

  const formatReportDateTime = (isoOrText?: string) => {
    if (!isoOrText) return { date: '-', time: '' };
    const d = new Date(isoOrText);
    if (isNaN(d.getTime())) return { date: String(isoOrText).slice(0, 10), time: '' };
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const hours = String(d.getHours()).padStart(2, '0');
    const mins = String(d.getMinutes()).padStart(2, '0');
    const secs = String(d.getSeconds()).padStart(2, '0');
    return {
      date: `${year}-${month}-${day}`,
      time: `${hours}:${mins}:${secs}`
    };
  };

  // Sales Dashboard Filter State (Screenshot 3 & 4: Date range filter bar)
  const [salesFromDate, setSalesFromDate] = useState<string>('');
  const [salesToDate, setSalesToDate] = useState<string>('');
  const [salesActivePeriod, setSalesActivePeriod] = useState<'all' | 'today' | '7days' | 'month' | 'custom'>('all');
  const [salesAppliedFilters, setSalesAppliedFilters] = useState<{
    fromDate: string;
    toDate: string;
  }>({
    fromDate: '',
    toDate: ''
  });

  const handleApplyReportFilters = () => {
    setReportAppliedFilters({
      status: reportStatus,
      mobile: reportCustomerMobile,
      orderId: reportOrderId,
      fromDate: reportFromDate,
      toDate: reportToDate
    });
    setReportCurrentPage(1);
  };

  const handleResetReportFilters = () => {
    setReportStatus('all');
    setReportCustomerMobile('');
    setReportOrderId('');
    setReportFromDate('');
    setReportToDate('');
    setReportAppliedFilters({
      status: 'all',
      mobile: '',
      orderId: '',
      fromDate: '',
      toDate: ''
    });
    setReportCurrentPage(1);
  };

  const handleApplySalesFilters = () => {
    setSalesActivePeriod(salesFromDate || salesToDate ? 'custom' : 'all');
    setSalesAppliedFilters({
      fromDate: salesFromDate,
      toDate: salesToDate
    });
  };

  const handleResetSalesFilters = () => {
    setSalesFromDate('');
    setSalesToDate('');
    setSalesActivePeriod('all');
    setSalesAppliedFilters({
      fromDate: '',
      toDate: ''
    });
  };

  const handleQuickSalesFilter = (period: 'today' | '7days' | 'month' | 'all') => {
    setSalesActivePeriod(period);
    const now = new Date();
    const toStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    
    if (period === 'all') {
      setSalesFromDate('');
      setSalesToDate('');
      setSalesAppliedFilters({ fromDate: '', toDate: '' });
      return;
    }

    let from = new Date();
    if (period === 'today') {
      // today
    } else if (period === '7days') {
      from.setDate(now.getDate() - 7);
    } else if (period === 'month') {
      from = new Date(now.getFullYear(), now.getMonth(), 1);
    }

    const fromStr = `${from.getFullYear()}-${String(from.getMonth() + 1).padStart(2, '0')}-${String(from.getDate()).padStart(2, '0')}`;
    setSalesFromDate(fromStr);
    setSalesToDate(toStr);
    setSalesAppliedFilters({ fromDate: fromStr, toDate: toStr });
  };

  // Inline Reseller Brand / User Info Editor State (Saves directly to Supabase `profiles`)
  const [isEditingUserInfo, setIsEditingUserInfo] = useState(false);
  const [editBusinessName, setEditBusinessName] = useState('');
  const [editPersonalName, setEditPersonalName] = useState('');
  const [editMobileNumber, setEditMobileNumber] = useState('');
  const [editWhatsappNumber, setEditWhatsappNumber] = useState('');
  const [editDistrict, setEditDistrict] = useState('');
  const [editAddress, setEditAddress] = useState('');
  const [isSavingUserInfo, setIsSavingUserInfo] = useState(false);

  // Quick Payment Modal State
  const [showPaymentModal, setShowPaymentModal] = useState<{
    isOpen: boolean;
    type: 'delivery_charge' | 'full_payment' | 'partial_payment';
    amount: number;
  }>({
    isOpen: false,
    type: 'delivery_charge',
    amount: 0
  });

  const [selectedGateway, setSelectedGateway] = useState<string | null>(null);
  const [gatewayAccountNumber, setGatewayAccountNumber] = useState('');
  const [gatewayTrxId, setGatewayTrxId] = useState('');
  const [isProcessingPayment, setIsProcessingPayment] = useState(false);
  const [paymentErrorMessage, setPaymentErrorMessage] = useState<string | null>(null);
  const [actionSuccessMessage, setActionSuccessMessage] = useState<string | null>(null);
  const [actionFeedbackIsError, setActionFeedbackIsError] = useState<boolean>(false);

  // Cancel Order Modal & Permission State
  const [showCancelModal, setShowCancelModal] = useState<{
    isOpen: boolean;
    order: OrderItem | null;
    reason: string;
    customReason: string;
    refundType: 'faulty' | 'no_reason';
  }>({
    isOpen: false,
    order: null,
    reason: 'কাস্টমার অর্ডার বাতিল করতে চেয়েছে (Customer Request)',
    customReason: '',
    refundType: 'no_reason'
  });
  const [isCancellingOrder, setIsCancellingOrder] = useState(false);
  const [cancelModalError, setCancelModalError] = useState<string | null>(null);
  const [cancelProhibitedNotice, setCancelProhibitedNotice] = useState<string | null>(null);

  // Contact Support Modal State when order is accepted/processed
  const [showContactSupportModal, setShowContactSupportModal] = useState<{
    isOpen: boolean;
    order: OrderItem | null;
  }>({
    isOpen: false,
    order: null
  });
  const [siteSocialSettings, setSiteSocialSettings] = useState<SiteSocialSettings>(DEFAULT_SITE_SETTINGS);

  const loadWalletAndMethods = async () => {
    try {
      const [bal, methods, social] = await Promise.all([
        activeUserId ? walletLedgerService.getUserBalance(activeUserId) : Promise.resolve(0),
        getPaymentMethods(),
        getSiteSocialSettings().catch(() => DEFAULT_SITE_SETTINGS)
      ]);
      setLiveWalletBalance(bal);
      setDbPaymentMethods((methods || []).filter(m => m.is_active));
      if (social) setSiteSocialSettings(social);
    } catch (e) {
      console.warn('Wallet/methods load note:', e);
    }
  };

  useEffect(() => {
    loadWalletAndMethods();

    const handleSync = () => {
      fetchUserOrders(true);
      loadWalletAndMethods();
    };
    window.addEventListener('bexo_order_placed', handleSync);
    window.addEventListener('bexo_orders_updated', handleSync);
    window.addEventListener('bexo_wallet_updated', handleSync);

    return () => {
      window.removeEventListener('bexo_order_placed', handleSync);
      window.removeEventListener('bexo_orders_updated', handleSync);
      window.removeEventListener('bexo_wallet_updated', handleSync);
    };
  }, [activeUserId, profile?.role]);

  // If URL has target invoice param (openInvoice, order, id, search), automatically open that order's invoice; close it on Back when removed
  useEffect(() => {
    if (targetInvoiceQuery && targetInvoiceQuery.trim()) {
      if (realOrders.length > 0) {
        const cleanTarget = targetInvoiceQuery.trim().toLowerCase().replace(/^#/, '');
        const match = realOrders.find(o => {
          const cleanNum = o.orderNumber.toLowerCase().replace(/^#/, '');
          const cleanId = o.id.toLowerCase();
          return cleanNum === cleanTarget || cleanId === cleanTarget || cleanNum.includes(cleanTarget) || cleanTarget.includes(cleanNum);
        });
        if (match) {
          setActiveInvoiceOrder(match);
        }
      }
    } else {
      setActiveInvoiceOrder(null);
      setIsEditingUserInfo(false);
    }
  }, [targetInvoiceQuery, realOrders]);

  // Preload invoice product & shop images as base64 data URLs and ensure latest reseller profile data
  useEffect(() => {
    if (!activeInvoiceOrder) {
      return;
    }

    let cancelled = false;

    // Fetch latest reseller profile from Supabase so profile edits immediately reflect on invoices
    if (activeInvoiceOrder.userId) {
      const targetUid = activeInvoiceOrder.userId;
      void (async () => {
        try {
          const { data: freshProf } = await supabase
            .from('profiles')
            .select('id, email, personal_name, business_name, mobile_number, whatsapp_number, district, address, avatar_url')
            .eq('id', targetUid)
            .maybeSingle();
          if (!cancelled && freshProf) {
            setProfilesMap((prev) => ({
              ...prev,
              [freshProf.id]: { ...(prev[freshProf.id] || {}), ...freshProf }
            }));
            if (freshProf.avatar_url) {
              const avatarMap = await preloadInvoiceImagesAsDataUrls([freshProf.avatar_url]);
              if (!cancelled && Object.keys(avatarMap).length > 0) {
                setInvoiceImageMap((prev) => ({ ...prev, ...avatarMap }));
              }
            }
          }
        } catch {
          // ignore network errors during background profile refresh
        }
      })();
    }

    const urlsToPreload: (string | undefined | null)[] = [
      activeInvoiceOrder.productImage,
      activeInvoiceOrder.resellerAvatar,
      profile?.avatar_url,
      ...(activeInvoiceOrder.items || []).flatMap((it) => [
        it.image,
        getHdProductImageUrl(it.image)
      ])
    ];

    preloadInvoiceImagesAsDataUrls(urlsToPreload)
      .then((loadedMap) => {
        if (!cancelled && Object.keys(loadedMap).length > 0) {
          setInvoiceImageMap((prev) => ({ ...prev, ...loadedMap }));
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [activeInvoiceOrder, profile?.avatar_url]);

  const handleDownloadInvoice = async (format: InvoiceImageFormat = 'png') => {
    if (!activeInvoiceOrder || !invoiceCardRef.current || isDownloadingPdf) return;
    setIsDownloadingPdf(true);
    try {
      const invoiceNumber = getDeterministicInvoiceNumber(activeInvoiceOrder.orderNumber, activeInvoiceOrder.id);
      await downloadInvoiceImage(invoiceCardRef.current, invoiceNumber, format);
      setActionSuccessMessage(
        `ইনভয়েস (${invoiceNumber}) হাই-রেজোলিউশন ${format.toUpperCase()} ইমেজ হিসেবে ডাউনলোড হয়েছে!`
      );
      setTimeout(() => setActionSuccessMessage(null), 4000);
    } catch (err) {
      console.error('Invoice image download error:', err);
      setActionSuccessMessage('ইনভয়েস ইমেজ ডাউনলোড করতে সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।');
      setTimeout(() => setActionSuccessMessage(null), 4000);
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  const [copiedTrackingLink, setCopiedTrackingLink] = useState(false);
  const handleCopyTrackingLink = (url?: string) => {
    const targetUrl = url || activeInvoiceOrder?.trackingUrl || (activeInvoiceOrder?.trackingId ? (activeInvoiceOrder.trackingId.startsWith('http') ? activeInvoiceOrder.trackingId : `https://steadfast.com.bd/t/${activeInvoiceOrder.trackingId}`) : '');
    if (!targetUrl) return;
    navigator.clipboard.writeText(targetUrl);
    setCopiedTrackingLink(true);
    setTimeout(() => setCopiedTrackingLink(false), 2500);
  };

  const handleDownloadAndShareInvoice = async () => {
    if (!activeInvoiceOrder || !invoiceCardRef.current || isDownloadingPdf) return;
    setIsDownloadingPdf(true);
    try {
      const invoiceNumber = getDeterministicInvoiceNumber(activeInvoiceOrder.orderNumber, activeInvoiceOrder.id);
      const verificationUrl = getInvoiceVerificationUrl(invoiceNumber, activeInvoiceOrder.verificationToken);
      await shareInvoiceImage(
        invoiceCardRef.current,
        invoiceNumber,
        activeInvoiceOrder.customerName,
        verificationUrl
      );
      setActionSuccessMessage('ইনভয়েস ইমেজ ডাউনলোড হয়েছে!');
      setTimeout(() => setActionSuccessMessage(null), 4000);
    } catch (err) {
      console.error('Invoice Image Download & Share error:', err);
      setActionSuccessMessage('ইনভয়েস ইমেজ ডাউনলোড করতে সমস্যা হয়েছে।');
      setTimeout(() => setActionSuccessMessage(null), 4000);
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  const fetchUserOrders = async (_silent = false) => {
    await refetchOrders();
  };

  const handleCopyOrderNumber = (orderNum: string) => {
    navigator.clipboard.writeText(orderNum);
    setCopiedOrderNumber(orderNum);
    setTimeout(() => setCopiedOrderNumber(null), 2000);
  };

  // Save customer email & launch real mailto invoice draft
  const handleSendInvoiceEmail = async (targetOrder: OrderItem, emailOverride?: string) => {
    const finalEmail = (emailOverride || targetOrder.customerEmail || manualCustomerEmailInput || '').trim();

    if (!finalEmail || !finalEmail.includes('@')) {
      setManualCustomerEmailInput(targetOrder.customerEmail || '');
      setShowEmailPromptModal(true);
      return;
    }

    setSendingEmailOrder(targetOrder.id);
    setEmailSuccessOrder(null);

    try {
      if (finalEmail !== targetOrder.customerEmail) {
        const { error: emailSaveErr } = await supabase
          .from('orders')
          .update({ customer_email: finalEmail })
          .eq('id', targetOrder.id);

        if (emailSaveErr) throw emailSaveErr;
        targetOrder.customerEmail = finalEmail;
      }

      const subject = encodeURIComponent(`ইনভয়েস #${targetOrder.orderNumber} - ${targetOrder.resellerShopName || 'BexoBD'}`);
      const body = encodeURIComponent(
        `প্রিয় ${targetOrder.customerName},\n\nআপনার অর্ডার #${targetOrder.orderNumber}-এর সারসংক্ষেপ:\n` +
        `পণ্য: ${targetOrder.productName} (${targetOrder.quantity} পিস)\n` +
        `সর্বমোট বিল: ৳${Number(targetOrder.totalAmount || 0)}\n` +
        `ঠিকানা: ${targetOrder.cleanAddress || targetOrder.customerAddress}\n\nধন্যবাদান্তে,\n${targetOrder.resellerShopName || 'BexoBD'}`
      );
      const a = document.createElement('a');
      a.href = `mailto:${finalEmail}?subject=${subject}&body=${body}`;
      a.click();

      setEmailSuccessOrder(targetOrder.id);
      setShowEmailPromptModal(false);
      setManualCustomerEmailInput('');
      setActionSuccessMessage(`কাস্টমারের ইমেইল (${finalEmail}) সংরক্ষণ করা হয়েছে এবং ইমেইল ড্রাফট খোলা হয়েছে!`);
      setTimeout(() => {
        setEmailSuccessOrder(null);
        setActionSuccessMessage(null);
      }, 5000);
    } catch (err: any) {
      setActionSuccessMessage('ইমেইল সংরক্ষণ করতে সমস্যা হয়েছে: ' + (err.message || 'Error'));
      setTimeout(() => setActionSuccessMessage(null), 4000);
    } finally {
      setSendingEmailOrder(null);
    }
  };

  // Open inline editor for Reseller / User Brand Info on the invoice
  const handleStartEditUserInfo = (targetProfile: any) => {
    setEditBusinessName(cleanProfileValue(targetProfile?.business_name) || activeInvoiceOrder?.resellerShopName || '');
    setEditPersonalName(cleanProfileValue(targetProfile?.personal_name) || activeInvoiceOrder?.resellerProviderName || '');
    setEditMobileNumber(cleanProfileValue(targetProfile?.mobile_number) || activeInvoiceOrder?.resellerMobile || '');
    setEditWhatsappNumber(cleanProfileValue(targetProfile?.whatsapp_number) || activeInvoiceOrder?.resellerWhatsapp || '');
    setEditDistrict(cleanProfileValue(targetProfile?.district) || activeInvoiceOrder?.resellerDistrict || '');
    setEditAddress(cleanProfileValue(targetProfile?.address) || activeInvoiceOrder?.resellerAddress || '');
    setIsEditingUserInfo(true);
  };

  // Save Reseller / User Brand Info directly to Supabase `profiles` table
  const handleSaveUserInfoToDb = async () => {
    const targetUserId = activeInvoiceOrder?.userId || user?.id || profile?.id;
    if (!targetUserId) return;

    setIsSavingUserInfo(true);
    try {
      const updatedProfilePayload = {
        id: targetUserId,
        email: profile?.email || user?.email || activeInvoiceOrder?.resellerEmail || '',
        business_name: editBusinessName.trim(),
        personal_name: editPersonalName.trim(),
        mobile_number: editMobileNumber.trim(),
        whatsapp_number: editWhatsappNumber.trim() || editMobileNumber.trim(),
        district: editDistrict.trim(),
        address: editAddress.trim(),
        role: profile?.role || 'reseller',
        profile_completed: true,
        updated_at: new Date().toISOString()
      };

      const { error } = await supabase.from('profiles').upsert(updatedProfilePayload);
      if (error) {
        await supabase.from('profiles').update(updatedProfilePayload).eq('id', targetUserId);
      }

      if (targetUserId === (user?.id || profile?.id)) {
        await supabase.auth.updateUser({
          data: {
            business_name: updatedProfilePayload.business_name,
            personal_name: updatedProfilePayload.personal_name,
            mobile_number: updatedProfilePayload.mobile_number,
            whatsapp_number: updatedProfilePayload.whatsapp_number,
            district: updatedProfilePayload.district,
            address: updatedProfilePayload.address
          }
        });
        void notifyChangeEvent({
          eventType: 'profile_updated',
          metadata: {
            section: 'invoice_sender',
            fields: ['business_name', 'personal_name', 'mobile_number', 'whatsapp_number', 'district', 'address'],
          },
        });
      }

      setProfilesMap(prev => ({
        ...prev,
        [targetUserId]: {
          ...(prev[targetUserId] || {}),
          ...updatedProfilePayload
        }
      }));

      if (targetUserId === (user?.id || profile?.id)) {
        updateProfileState(updatedProfilePayload);
        await refreshProfile();
      }

      if (activeInvoiceOrder) {
        const updatedLocation =
          editAddress.trim() && editDistrict.trim() && !editAddress.trim().includes(editDistrict.trim())
            ? `${editAddress.trim()}, ${editDistrict.trim()}`
            : editAddress.trim() || editDistrict.trim();

        setActiveInvoiceOrder({
          ...activeInvoiceOrder,
          resellerShopName: editBusinessName.trim(),
          resellerProviderName: editPersonalName.trim(),
          resellerMobile: editMobileNumber.trim(),
          resellerWhatsapp: editWhatsappNumber.trim() || editMobileNumber.trim(),
          resellerDistrict: editDistrict.trim(),
          resellerAddress: editAddress.trim(),
          resellerLocation: updatedLocation
        });
      }

      setIsEditingUserInfo(false);
      setActionSuccessMessage('আপনার ব্র্যান্ড ও প্রোফাইল তথ্য সফলভাবে ডাটাবেজে সংরক্ষিত হয়েছে!');
      setTimeout(() => setActionSuccessMessage(null), 4000);
    } catch (err: any) {
      setActionSuccessMessage('তথ্য সংরক্ষণ করতে সমস্যা হয়েছে: ' + (err.message || 'Database Error'));
      setTimeout(() => setActionSuccessMessage(null), 4000);
    } finally {
      setIsSavingUserInfo(false);
    }
  };

  const showActionFeedback = (message: string, isError = false, durationMs = 4500) => {
    setActionFeedbackIsError(isError);
    setActionSuccessMessage(message);
    setTimeout(() => setActionSuccessMessage(null), durationMs);
  };

  // Strict Pending/Processing gate + live DB re-check before opening Cancel confirmation dialog
  const handleInitiateCancel = async (order: OrderItem) => {
    if (!canResellerModifyOrder(order)) {
      showActionFeedback('অর্ডারটি ইতিমধ্যে পরবর্তী ধাপে নেওয়া হয়েছে, তাই এখান থেকে ক্যানসেল করা যাবে না।', true);
      await refetchOrders();
      return;
    }

    setCancelModalError(null);

    if (activeUserId) {
      const eligibility = await checkOrderCancellationEligibility(order.id, activeUserId);
      if (!eligibility.allowed) {
        await refetchOrders();
        showActionFeedback(
          eligibility.reason || 'অর্ডারটি এখান থেকে ক্যানসেল করা যাবে না। অনুগ্রহ করে এডমিন বা সাপোর্টে যোগাযোগ করুন।',
          true,
          5500
        );
        return;
      }
    }

    setShowCancelModal({
      isOpen: true,
      order,
      reason: 'কাস্টমার অর্ডার বাতিল করতে চেয়েছে (Customer Request)',
      customReason: '',
      refundType: 'no_reason'
    });
  };

  // Confirm cancellation via atomic server-side RPC (strict status + payment safety check)
  const handleConfirmCancelOrder = async () => {
    if (!showCancelModal.order) return;
    const order = showCancelModal.order;
    const finalReason = showCancelModal.reason === 'অন্যান্য কারণ' && showCancelModal.customReason.trim()
      ? showCancelModal.customReason.trim()
      : showCancelModal.reason;

    setCancelModalError(null);
    setIsCancellingOrder(true);
    try {
      const cancelResult = await cancelResellerOrder({
        order,
        userId: activeUserId,
        reason: finalReason,
        refundType: showCancelModal.refundType
      });

      const cancelTimelineEvent: TimelineEvent = {
        id: 'tl-cancel-' + Date.now(),
        time: formatBexoBDTimelineDate(new Date()),
        rawTime: new Date().toISOString(),
        author: 'Seller',
        text: `অর্ডার বাতিল করা হয়েছে। (কারণ: ${finalReason})`
      };
      const updatedTimeline = [cancelTimelineEvent, ...(order.timeline || [])];

      const serializedNotes = serializeOrderNotes({
        customerComment: order.notes,
        adminNote: order.adminNote,
        trackingUrl: order.trackingUrl,
        courierNote: order.courierNote,
        timeline: updatedTimeline
      });

      // Persist timeline note best-effort (core status & refund are already committed atomically)
      try {
        await supabase
          .from('orders')
          .update({ notes: serializedNotes, updated_at: new Date().toISOString() })
          .eq('id', order.id);
      } catch (noteErr) {
        console.warn('Cancel timeline note save warning:', noteErr);
      }

      const resultPaymentStatus = (cancelResult.paymentStatus || order.paymentStatus) as OrderItem['paymentStatus'];
      const refundedAmt = Number(cancelResult.refundedAmount || 0);

      const updatedOrder: OrderItem = {
        ...order,
        status: 'cancelled',
        rawOrderStatus: 'Cancelled',
        rawDeliveryStatus: 'Cancelled',
        paymentStatus: resultPaymentStatus,
        timeline: updatedTimeline
      };

      if (activeInvoiceOrder && activeInvoiceOrder.orderNumber === order.orderNumber) {
        setActiveInvoiceOrder(updatedOrder);
      }
      await Promise.all([refetchOrders(), loadWalletAndMethods()]);
      window.dispatchEvent(new CustomEvent('bexo_wallet_updated', { detail: { userId: activeUserId } }));
      window.dispatchEvent(new Event('bexo_orders_updated'));
      setShowCancelModal({
        isOpen: false,
        order: null,
        reason: 'কাস্টমার অর্ডার বাতিল করতে চেয়েছে (Customer Request)',
        customReason: '',
        refundType: 'no_reason'
      });

      showActionFeedback(
        refundedAmt > 0
          ? `অর্ডারটি ক্যানসেল হয়েছে এবং অগ্রিম ডেলিভারি চার্জ ৳${toBengaliNumber(refundedAmt)} ওয়ালেটে রিফান্ড করা হয়েছে।`
          : 'অর্ডারটি সফলভাবে ক্যানসেল করা হয়েছে।',
        false,
        5000
      );
    } catch (err: any) {
      const msg = err?.message || 'ক্যানসেল করতে সমস্যা হয়েছে।';
      setCancelModalError(msg);
      if (/পরবর্তী ধাপে|অ্যাডমিন|নেওয়া হয়েছে/i.test(msg)) {
        await refetchOrders();
      }
    } finally {
      setIsCancellingOrder(false);
    }
  };

  // Payment Execution (Atomic Wallet RPC or Pending Admin Verification MFS Submission)
  const handleExecutePayment = async (paymentMethodName: string = 'ব্যালান্স') => {
    if (!activeInvoiceOrder) return;
    setPaymentErrorMessage(null);
    setIsProcessingPayment(true);

    try {
      const paymentAmount = Number(showPaymentModal.amount) || 0;
      const sqlPaymentType = showPaymentModal.type === 'full_payment' ? 'full_order' : 'delivery_charge';
      const isWallet = paymentMethodName === 'ব্যালান্স' || paymentMethodName === 'Wallet Balance';

      if (isWallet) {
        const freshBal = activeUserId ? await walletLedgerService.getUserBalance(activeUserId) : 0;
        setLiveWalletBalance(freshBal);
        if (freshBal < paymentAmount) {
          setPaymentErrorMessage(
            `আপনার ওয়ালেটে পর্যাপ্ত ব্যালান্স নেই (বর্তমান ব্যালান্স: ৳${toBengaliNumber(freshBal)}, প্রয়োজন: ৳${toBengaliNumber(paymentAmount)})। অনুগ্রহ করে ব্যালান্স অ্যাড করুন অথবা অনলাইন পেমেন্ট নির্বাচন করুন।`
          );
          setIsProcessingPayment(false);
          return;
        }

        const { data: rpcRes, error: rpcErr } = await supabase.rpc('pay_order_advance_wallet_secure', {
          p_order_number: activeInvoiceOrder.orderNumber,
          p_amount: paymentAmount,
          p_payment_type: sqlPaymentType
        });

        if (rpcErr) throw rpcErr;

        const resData: any = rpcRes || {};
        const newBal = Number(resData.new_balance ?? Math.max(0, freshBal - paymentAmount));
        const newPaymentStatus = (resData.payment_status ||
          (sqlPaymentType === 'full_order' ? 'Paid' : 'Delivery Charge Paid')) as OrderItem['paymentStatus'];
        const methodSummary =
          sqlPaymentType === 'full_order'
            ? 'Wallet Balance (Full Order Paid)'
            : 'Cash on Delivery (Advance Delivery Paid via Wallet)';

        setLiveWalletBalance(newBal);

        const payTimelineEvent: TimelineEvent = {
          id: 'tl-pay-' + Date.now(),
          time: new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }) + ' - ' + new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
          author: 'Seller',
          text: `${showPaymentModal.type === 'delivery_charge' ? 'ডেলিভারি চার্জ' : 'অর্ডার পেমেন্ট'} ৳${paymentAmount} (ওয়ালেট) সফলভাবে পরিশোধ করা হয়েছে।`
        };

        setActiveInvoiceOrder({
          ...activeInvoiceOrder,
          paymentStatus: newPaymentStatus,
          advancePaid: true,
          paymentMethod: methodSummary,
          timeline: [payTimelineEvent, ...(activeInvoiceOrder.timeline || [])]
        });

        setActionSuccessMessage('ওয়ালেট থেকে পেমেন্ট সফল হয়েছে এবং ডাটাবেজে আপডেট হয়েছে।');
      } else {
        if (!gatewayAccountNumber.trim() || gatewayAccountNumber.trim().length < 11) {
          setPaymentErrorMessage('অনুগ্রহ করে সঠিক ১১ ডিজিটের প্রেরক মোবাইল নম্বর দিন।');
          setIsProcessingPayment(false);
          return;
        }
        if (!gatewayTrxId.trim() || gatewayTrxId.trim().length < 4) {
          setPaymentErrorMessage('অনুগ্রহ করে পেমেন্টের সঠিক ট্রানজেকশন আইডি (TrxID) লিখুন।');
          setIsProcessingPayment(false);
          return;
        }

        const { error: extErr } = await supabase.rpc('submit_order_external_payment_secure', {
          p_order_number: activeInvoiceOrder.orderNumber,
          p_amount: paymentAmount,
          p_method: paymentMethodName,
          p_sender_number: gatewayAccountNumber.trim(),
          p_trx_id: gatewayTrxId.trim(),
          p_payment_type: sqlPaymentType
        });

        if (extErr) throw extErr;

        const methodSummary = `${paymentMethodName} (${gatewayAccountNumber.trim()} | TrxID: ${gatewayTrxId.trim()} - যাচাইয়ের অপেক্ষায়)`;

        const payTimelineEvent: TimelineEvent = {
          id: 'tl-pay-' + Date.now(),
          time: new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }) + ' - ' + new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
          author: 'Seller',
          text: `${showPaymentModal.type === 'delivery_charge' ? 'ডেলিভারি চার্জ' : 'অর্ডার পেমেন্ট'} ৳${paymentAmount} (${paymentMethodName} · TrxID: ${gatewayTrxId.trim()}) অ্যাডমিন যাচাইয়ের জন্য জমা দেওয়া হয়েছে।`
        };

        setActiveInvoiceOrder({
          ...activeInvoiceOrder,
          paymentStatus: 'Verification Pending',
          advancePaid: false,
          paymentMethod: methodSummary,
          timeline: [payTimelineEvent, ...(activeInvoiceOrder.timeline || [])]
        });

        setActionSuccessMessage(`পেমেন্ট তথ্য জমা হয়েছে (${paymentMethodName})। অ্যাডমিন যাচাই করার পর পেমেন্ট স্ট্যাটাস কনফার্ম হবে।`);
      }

      refetchOrders();
      setShowPaymentModal({ isOpen: false, type: 'delivery_charge', amount: 0 });
      setSelectedGateway(null);
      setGatewayAccountNumber('');
      setGatewayTrxId('');

      window.dispatchEvent(new Event('bexo_wallet_updated'));
      window.dispatchEvent(new Event('bexo_order_placed'));

      setTimeout(() => setActionSuccessMessage(null), 5000);
    } catch (err: any) {
      setPaymentErrorMessage('পেমেন্ট করতে সমস্যা হয়েছে: ' + (err.message || 'Database Error'));
    } finally {
      setIsProcessingPayment(false);
    }
  };

  // Real-time Status Counts from DB
  const statusCounts = useMemo(() => {
    let pending = 0;
    let processing = 0;
    let shipped = 0;
    let delivered = 0;
    let returned = 0;
    let cancelled = 0;

    realOrders.forEach(o => {
      if (o.status === 'pending') pending++;
      else if (o.status === 'processing') processing++;
      else if (o.status === 'shipped') shipped++;
      else if (o.status === 'delivered') delivered++;
      else if (o.status === 'returned') returned++;
      else if (o.status === 'cancelled') cancelled++;
    });

    return {
      all: realOrders.length,
      active: pending + processing + shipped,
      pending,
      processing,
      shipped,
      delivered,
      returned,
      cancelled,
    };
  }, [realOrders]);

  const formatBnCount = (n: number) => toBengaliNumber(String(n).padStart(2, '0'));

  const filteredOrders = useMemo(() => {
    const list = realOrders.filter(order => {
      if (currentTab === 'active' || filterParam === 'active') {
        if (order.status !== 'pending' && order.status !== 'processing' && order.status !== 'shipped') return false;
        if (activeSubFilter !== 'all' && order.status !== activeSubFilter) return false;
      } else if (filterParam === 'processing') {
        if (order.status !== 'processing') return false;
      } else if (filterParam === 'shipped') {
        if (order.status !== 'shipped') return false;
      } else if (filterParam === 'complete' || filterParam === 'delivered') {
        if (order.status !== 'delivered') return false;
      } else if (filterParam === 'cancelled' || filterParam === 'canceled') {
        if (order.status !== 'cancelled' && (order as any).status !== 'canceled') return false;
      } else if (filterParam === 'returned') {
        if (order.status !== 'returned') return false;
      } else if (filterParam !== 'all' && order.status !== filterParam) {
        return false;
      }

      if (listPaymentFilter !== 'all') {
        const isFullPaid = order.paymentStatus === 'Paid';
        const isAdvPaid = order.advancePaid || order.paymentStatus === 'Delivery Charge Paid';
        if (listPaymentFilter === 'paid' && !isFullPaid) return false;
        if (listPaymentFilter === 'advance' && !isAdvPaid) return false;
        if (listPaymentFilter === 'pending' && (isFullPaid || isAdvPaid)) return false;
      }

      if (listDateFrom) {
        const orderDate = new Date(order.rawCreatedAt || order.createdAt);
        const from = parseLocalDateBound(listDateFrom, false);
        if (orderDate < from) return false;
      }
      if (listDateTo) {
        const orderDate = new Date(order.rawCreatedAt || order.createdAt);
        const to = parseLocalDateBound(listDateTo, true);
        if (orderDate > to) return false;
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchNumber = order.orderNumber.toLowerCase().includes(q);
        const matchName = order.customerName.toLowerCase().includes(q);
        const matchPhone = order.customerPhone.includes(q);
        const matchDistrict = (order.district || '').toLowerCase().includes(q);
        const matchProduct = order.productName.toLowerCase().includes(q);
        const matchCode = (order.items || []).some(it => (it.code || '').toLowerCase().includes(q));
        if (!matchNumber && !matchName && !matchPhone && !matchDistrict && !matchProduct && !matchCode) return false;
      }

      return true;
    });

    if (listSortBy === 'oldest') {
      list.sort((a, b) => new Date(a.rawCreatedAt || a.createdAt).getTime() - new Date(b.rawCreatedAt || b.createdAt).getTime());
    } else if (listSortBy === 'highest_profit') {
      list.sort((a, b) => {
        const profA = computeOrderProfitMetrics(a).effectiveProfit;
        const profB = computeOrderProfitMetrics(b).effectiveProfit;
        return profB - profA;
      });
    } else {
      list.sort((a, b) => new Date(b.rawCreatedAt || b.createdAt).getTime() - new Date(a.rawCreatedAt || a.createdAt).getTime());
    }

    return list;
  }, [realOrders, currentTab, filterParam, activeSubFilter, searchQuery, listPaymentFilter, listDateFrom, listDateTo, listSortBy]);

  const listTotals = useMemo(() => {
    let totalSelling = 0;
    let totalProfit = 0;
    let earnedProfit = 0;
    filteredOrders.forEach(order => {
      const metrics = computeOrderProfitMetrics(order);
      if (!metrics.isCancelledOrReturned) {
        totalSelling += metrics.selling;
        totalProfit += metrics.effectiveProfit;
      }
      earnedProfit += metrics.earnedProfit;
    });
    return {
      count: filteredOrders.length,
      totalSelling,
      totalProfit,
      earnedProfit,
    };
  }, [filteredOrders]);

  const hasExtraListFilters = listPaymentFilter !== 'all' || Boolean(listDateFrom) || Boolean(listDateTo) || listSortBy !== 'newest';

  // Order Report Filtered Data (100% Real-time Database Driven)
  const filteredReportOrders = useMemo(() => {
    const list = realOrders.filter(order => {
      // 1. Status Filter (strict 1:1 matching so Cancelled and Returned are never mixed)
      if (reportAppliedFilters.status !== 'all') {
        const orderSt = (order.status || '').toLowerCase();
        const targetSt = reportAppliedFilters.status.toLowerCase();
        if (orderSt !== targetSt) {
          return false;
        }
      }
      // 2. Customer Mobile Filter
      if (reportAppliedFilters.mobile.trim()) {
        const searchMob = reportAppliedFilters.mobile.trim().toLowerCase();
        const orderMob = (order.customerPhone || '').toLowerCase();
        if (!orderMob.includes(searchMob)) return false;
      }
      // 3. Order ID Filter
      if (reportAppliedFilters.orderId.trim()) {
        const searchId = reportAppliedFilters.orderId.trim().toLowerCase();
        const orderNum = (order.orderNumber || '').toLowerCase();
        const id = (order.id || '').toLowerCase();
        if (!orderNum.includes(searchId) && !id.includes(searchId)) return false;
      }
      // 4. Date Range Filter (local day bounds)
      if (reportAppliedFilters.fromDate) {
        const orderDate = new Date(order.rawCreatedAt || order.createdAt);
        const from = parseLocalDateBound(reportAppliedFilters.fromDate, false);
        if (orderDate < from) return false;
      }
      if (reportAppliedFilters.toDate) {
        const orderDate = new Date(order.rawCreatedAt || order.createdAt);
        const to = parseLocalDateBound(reportAppliedFilters.toDate, true);
        if (orderDate > to) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (reportSortField === 'date') {
        const dateA = new Date(a.rawCreatedAt || a.createdAt).getTime();
        const dateB = new Date(b.rawCreatedAt || b.createdAt).getTime();
        return reportSortOrder === 'asc' ? dateA - dateB : dateB - dateA;
      } else if (reportSortField === 'orderId') {
        const idA = a.orderNumber || a.id || '';
        const idB = b.orderNumber || b.id || '';
        return reportSortOrder === 'asc' ? idA.localeCompare(idB) : idB.localeCompare(idA);
      } else if (reportSortField === 'status') {
        const stA = a.status || '';
        const stB = b.status || '';
        return reportSortOrder === 'asc' ? stA.localeCompare(stB) : stB.localeCompare(stA);
      }
      return 0;
    });

    return list;
  }, [realOrders, reportAppliedFilters, reportSortField, reportSortOrder]);

  const paginatedReportOrders = useMemo(() => {
    const start = (reportCurrentPage - 1) * reportPageSize;
    return filteredReportOrders.slice(start, start + reportPageSize);
  }, [filteredReportOrders, reportCurrentPage, reportPageSize]);

  // Order Report Aggregated Summary Metrics (Status-aware: earned vs potential vs cancelled/returned 0)
  const reportTotals = useMemo(() => {
    let totalWholesale = 0;
    let totalSelling = 0;
    let totalProfit = 0;
    let totalQty = 0;
    let totalDelivered = 0;
    let deliveredQty = 0;
    let deliveredSelling = 0;
    let deliveredProfit = 0;
    let totalPending = 0;
    let pendingQty = 0;
    let pendingSelling = 0;
    let pendingPotentialProfit = 0;
    let totalReturned = 0;
    let returnedQty = 0;
    let totalCancelled = 0;
    let cancelledQty = 0;

    filteredReportOrders.forEach(order => {
      const {
        pieces: qty,
        wholesale: buyAmount,
        selling: sellAmount,
        earnedProfit,
        potentialProfit,
        normalizedStatus,
      } = computeOrderProfitMetrics(order);

      totalQty += qty;

      if (normalizedStatus === 'delivered') {
        totalDelivered++;
        deliveredQty += qty;
        deliveredSelling += sellAmount;
        deliveredProfit += earnedProfit;
        totalWholesale += buyAmount;
        totalSelling += sellAmount;
        totalProfit += earnedProfit;
      } else if (normalizedStatus === 'returned') {
        totalReturned++;
        returnedQty += qty;
      } else if (normalizedStatus === 'cancelled') {
        totalCancelled++;
        cancelledQty += qty;
      } else {
        totalPending++;
        pendingQty += qty;
        pendingSelling += sellAmount;
        pendingPotentialProfit += potentialProfit;
      }
    });

    return {
      count: filteredReportOrders.length,
      totalQty,
      totalWholesale,
      totalSelling,
      totalProfit,
      totalDelivered,
      deliveredQty,
      deliveredSelling,
      deliveredProfit,
      totalPending,
      pendingQty,
      pendingSelling,
      pendingPotentialProfit,
      totalReturned,
      returnedQty,
      totalCancelled,
      cancelledQty,
    };
  }, [filteredReportOrders]);

  // Sales Dashboard Stats (100% Real-time Database Driven for Screenshot 3 & 4)
  const salesDashboardStats = useMemo(() => {
    const filtered = realOrders.filter(order => {
      if (salesAppliedFilters.fromDate) {
        const orderDate = new Date(order.rawCreatedAt || order.createdAt);
        const from = parseLocalDateBound(salesAppliedFilters.fromDate, false);
        if (orderDate < from) return false;
      }
      if (salesAppliedFilters.toDate) {
        const orderDate = new Date(order.rawCreatedAt || order.createdAt);
        const to = parseLocalDateBound(salesAppliedFilters.toDate, true);
        if (orderDate > to) return false;
      }
      return true;
    });

    let totalQty = 0;
    let totalProfit = 0;

    let pendingCount = 0;
    let pendingQty = 0;
    let pendingProfit = 0;

    let processingCount = 0;
    let processingQty = 0;
    let processingProfit = 0;

    let deliveredCount = 0;
    let deliveredQty = 0;
    let deliveredProfit = 0;

    let returnedCount = 0;
    let returnedQty = 0;
    let returnedCharge = 0;

    filtered.forEach(order => {
      const { pieces: qty, earnedProfit, potentialProfit, normalizedStatus } =
        computeOrderProfitMetrics(order);
      const charge = Number(order.deliveryCharge) || 0;

      totalQty += qty;

      if (normalizedStatus === 'pending') {
        pendingCount++;
        pendingQty += qty;
        pendingProfit += potentialProfit;
      } else if (normalizedStatus === 'processing' || normalizedStatus === 'shipped') {
        processingCount++;
        processingQty += qty;
        processingProfit += potentialProfit;
      } else if (normalizedStatus === 'delivered') {
        deliveredCount++;
        deliveredQty += qty;
        deliveredProfit += earnedProfit;
        totalProfit += earnedProfit;
      } else if (normalizedStatus === 'returned' || normalizedStatus === 'cancelled') {
        returnedCount++;
        returnedQty += qty;
        returnedCharge += charge;
      }
    });

    return {
      totalOrderCount: filtered.length,
      totalQty,
      totalProfit,
      pendingCount,
      pendingQty,
      pendingProfit,
      processingCount,
      processingQty,
      processingProfit,
      deliveredCount,
      deliveredQty,
      deliveredProfit,
      returnedCount,
      returnedQty,
      returnedCharge
    };
  }, [realOrders, salesAppliedFilters]);

  // Sales Dashboard Delivered Records (100% Real-time Database Driven)
  const salesDeliveredRecords = useMemo(() => {
    const delivered = realOrders.filter(order => {
      const isDelivered = (order.status || '').toLowerCase() === 'delivered';
      if (!isDelivered) return false;

      // Date range filters
      if (salesAppliedFilters.fromDate) {
        const orderDate = new Date(order.rawCreatedAt || order.createdAt);
        const from = parseLocalDateBound(salesAppliedFilters.fromDate, false);
        if (orderDate < from) return false;
      }
      if (salesAppliedFilters.toDate) {
        const orderDate = new Date(order.rawCreatedAt || order.createdAt);
        const to = parseLocalDateBound(salesAppliedFilters.toDate, true);
        if (orderDate > to) return false;
      }
      return true;
    });

    return delivered.map(ord => {
      const {
        pieces,
        wholesale: buyAmount,
        selling: sellAmount,
        earnedProfit: profitAmount
      } = computeOrderProfitMetrics(ord);

      return {
        id: ord.id,
        orderNumber: ord.orderNumber,
        date: formatOrderDateBengaliYMD(ord.rawCreatedAt || ord.createdAt),
        pieces,
        wholesale: buyAmount,
        selling: sellAmount,
        profit: profitAmount,
        customerName: ord.customerName,
        productName: ord.productName,
        productImage: ord.productImage,
        rawOrder: ord
      };
    });
  }, [realOrders, salesAppliedFilters]);

  // Sales Dashboard Aggregated Totals
  const salesTotals = useMemo(() => {
    let totalPieces = 0;
    let totalWholesale = 0;
    let totalSelling = 0;
    let totalProfit = 0;

    salesDeliveredRecords.forEach(r => {
      totalPieces += r.pieces;
      totalWholesale += r.wholesale;
      totalSelling += r.selling;
      totalProfit += r.profit;
    });

    return {
      count: salesDeliveredRecords.length,
      totalPieces,
      totalWholesale,
      totalSelling,
      totalProfit
    };
  }, [salesDeliveredRecords]);

  const getCatalogStatusLabel = (status: OrderItem['status']) => {
    switch (status) {
      case 'delivered':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] sm:text-xs font-bold bg-[#ecfdf5] dark:bg-emerald-950/50 text-[#15803d] dark:text-emerald-400 border border-[#bbf7d0] dark:border-emerald-800/60">
            <CheckCircle2 className="w-3.5 h-3.5 text-[#16a34a]" strokeWidth={1.5} />
            <span>Delivered</span>
          </span>
        );
      case 'cancelled':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] sm:text-xs font-bold bg-[#fef2f2] dark:bg-red-950/50 text-[#dc2626] dark:text-red-400 border border-[#fecaca] dark:border-red-800/60">
            <XCircle className="w-3.5 h-3.5 text-[#ef4444]" strokeWidth={1.5} />
            <span>Cancelled</span>
          </span>
        );
      case 'pending':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] sm:text-xs font-bold bg-[#fff3e0] dark:bg-orange-950/50 text-[#c2410c] dark:text-orange-400 border border-[#fed7aa] dark:border-orange-800/60">
            <Clock className="w-3.5 h-3.5 text-[#c2410c]" strokeWidth={1.5} />
            <span>Pending</span>
          </span>
        );
      case 'processing':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] sm:text-xs font-bold bg-[#eff6ff] dark:bg-blue-950/50 text-[#104b98] dark:text-sky-400 border border-[#bfdbfe] dark:border-blue-800/60">
            <Settings className="w-3.5 h-3.5 text-[#104b98] dark:text-sky-400" strokeWidth={1.5} />
            <span>Processing</span>
          </span>
        );
      case 'shipped':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] sm:text-xs font-bold bg-[#ecfeff] dark:bg-cyan-950/50 text-[#0e7490] dark:text-cyan-400 border border-[#a5f3fc] dark:border-cyan-800/60">
            <Truck className="w-3.5 h-3.5 text-[#0891b2]" strokeWidth={1.5} />
            <span>Shipped</span>
          </span>
        );
      case 'returned':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] sm:text-xs font-bold bg-[#fff1f2] dark:bg-rose-950/50 text-[#be123c] dark:text-rose-400 border border-[#fecdd3] dark:border-rose-800/60">
            <RotateCcw className="w-3.5 h-3.5 text-[#e11d48]" strokeWidth={1.5} />
            <span>Returned</span>
          </span>
        );
    }
  };

  const getStatusBadge = (status: OrderItem['status']) => {
    switch (status) {
      case 'delivered':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-bold bg-emerald-600 text-white">
            <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={1.5} /> ডেলিভারড
          </span>
        );
      case 'shipped':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-bold bg-cyan-700 text-white">
            <Truck className="w-3.5 h-3.5" strokeWidth={1.5} /> শিপড
          </span>
        );
      case 'processing':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-bold bg-[#104b98] text-white">
            <Clock className="w-3.5 h-3.5" strokeWidth={1.5} /> প্রসেসিং
          </span>
        );
      case 'pending':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-bold bg-[#c2410c] text-white">
            <Clock className="w-3.5 h-3.5" strokeWidth={1.5} /> পেন্ডিং
          </span>
        );
      case 'returned':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-bold bg-rose-600 text-white">
            <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.5} /> রিটার্ন
          </span>
        );
      case 'cancelled':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-bold bg-zinc-600 text-white">
            <XCircle className="w-3.5 h-3.5" strokeWidth={1.5} /> ক্যানসেল
          </span>
        );
    }
  };

  // Close active invoice view
  const handleCloseInvoiceView = () => {
    setActiveInvoiceOrder(null);
    setIsEditingUserInfo(false);
    setSearchParams(params => {
      const next = new URLSearchParams(params);
      next.delete('openInvoice');
      next.delete('order');
      next.delete('id');
      return next;
    });
  };

  return (
    <DashboardLayout>
      <div className="w-full max-w-6xl mx-auto py-1 sm:py-2 font-sans text-zinc-800 dark:text-zinc-200">
        
        {/* Toast Feedback message */}
        {actionSuccessMessage && (
          <div className={`fixed top-4 right-4 left-4 sm:left-auto z-50 ${actionFeedbackIsError ? 'bg-rose-600' : 'bg-[#15803d]'} text-white px-4 py-3 rounded-[10px] shadow-sm dark:shadow-none flex items-center gap-2 text-xs sm:text-sm font-medium animate-in slide-in-from-top-4`}>
            {actionFeedbackIsError ? (
              <AlertTriangle className="w-4 h-4 shrink-0" strokeWidth={1.5} />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0" strokeWidth={1.5} />
            )}
            <span>{actionSuccessMessage}</span>
          </div>
        )}

        {/* ========================================================================= */}
        {/* DEDICATED PUBLIC CUSTOMER INVOICE VIEW                                    */}
        {/* ========================================================================= */}
        {activeInvoiceOrder ? (
          <div className="space-y-3.5 sm:space-y-4 animate-in fade-in duration-200">
            
            {(() => {
              const orderResellerProfile = (activeInvoiceOrder.userId && profilesMap[activeInvoiceOrder.userId]) || null;
              const targetProfile = (profile?.role === 'admin' && orderResellerProfile && activeInvoiceOrder.userId !== user?.id)
                ? orderResellerProfile
                : (profile || orderResellerProfile);

              // Strictly extract real User (Reseller/Dropshipper) info from Supabase `profiles`
              const currentShopName = cleanProfileValue(targetProfile?.business_name) || cleanProfileValue(activeInvoiceOrder.resellerShopName);
              const currentProviderName = cleanProfileValue(targetProfile?.personal_name) || cleanProfileValue(activeInvoiceOrder.resellerProviderName);
              const currentDistrict = cleanProfileValue(targetProfile?.district) || cleanProfileValue(activeInvoiceOrder.resellerDistrict);
              const currentAddress = cleanProfileValue(targetProfile?.address) || cleanProfileValue(activeInvoiceOrder.resellerAddress);
              const currentShopLocation = currentAddress && currentDistrict && !currentAddress.includes(currentDistrict)
                ? `${currentAddress}, ${currentDistrict}`
                : (currentAddress || currentDistrict || cleanProfileValue(activeInvoiceOrder.resellerLocation));
              const currentShopMobile = cleanProfileValue(targetProfile?.mobile_number) || cleanProfileValue(activeInvoiceOrder.resellerMobile);
              const currentShopWhatsapp = cleanProfileValue(targetProfile?.whatsapp_number) || cleanProfileValue(activeInvoiceOrder.resellerWhatsapp) || currentShopMobile;
              const currentShopEmail = cleanProfileValue(targetProfile?.email) || cleanProfileValue(activeInvoiceOrder.resellerEmail) || (activeInvoiceOrder.userId === user?.id ? (user?.email || '') : '');
              const currentShopAvatar = targetProfile?.avatar_url || activeInvoiceOrder.resellerAvatar || '';

              const subtotal = (activeInvoiceOrder.items || []).reduce((acc: number, item: any) => {
                return acc + ((Number(item.customer_price) || 0) * (Number(item.quantity) || 1));
              }, 0) || Number(activeInvoiceOrder.productSubtotal) || ((Number(activeInvoiceOrder.sellingPrice) || 0) * (Number(activeInvoiceOrder.quantity) || 1));

              const rawDeliveryCharge = Number(activeInvoiceOrder.deliveryCharge) || 0;
              const isFullPaid = activeInvoiceOrder.paymentStatus === 'Paid';
              const isDeliveryChargePaid = activeInvoiceOrder.advancePaid || activeInvoiceOrder.paymentStatus === 'Delivery Charge Paid' || isFullPaid;

              return (
                <>
                  {/* Top Control Bar (Strictly hidden during HD Image Download) */}
                  <div className="no-print print:hidden bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 p-3 sm:p-4 rounded-xl space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2.5">
                      <GlassButton
                        type="button"
                        onClick={handleCloseInvoiceView}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-900 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-xs sm:text-sm font-bold text-zinc-700 dark:text-zinc-200 hover:text-[#c2410c] transition-colors cursor-pointer"
                       material="tinted" tint={0.5}>
                        <ArrowLeft className="w-4 h-4" strokeWidth={1.5} />
                        <span>সকল অর্ডারে ফিরে যান</span>
                      </GlassButton>

                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <GlassButton
                          type="button"
                          onClick={() => handleCopyOrderNumber(activeInvoiceOrder.orderNumber)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[8px] bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 font-mono font-bold hover:bg-zinc-200 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                          title="অর্ডার আইডি কপি করুন"
                         material="tinted" tint={0.5}>
                          <span>#{activeInvoiceOrder.orderNumber}</span>
                          {copiedOrderNumber === activeInvoiceOrder.orderNumber ? (
                            <Check className="w-3.5 h-3.5 text-emerald-600" strokeWidth={1.5} />
                          ) : (
                            <Copy className="w-3.5 h-3.5 text-zinc-400" strokeWidth={1.5} />
                          )}
                        </GlassButton>

                        {getStatusBadge(activeInvoiceOrder.status)}

                        {/* Delivery Charge in Invoice Toggle Button */}
                        <GlassButton
                          type="button"
                          onClick={() => setShowDeliveryChargeInPdf(!showDeliveryChargeInPdf)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] text-xs font-bold transition-colors cursor-pointer border ${
                            showDeliveryChargeInPdf
                              ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 border-amber-300 dark:border-amber-700'
                              : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 border-zinc-200 dark:border-zinc-800'
                          }`}
                          title="ইনভয়েসে ডেলিভারি চার্জ দেখাবেন কি না তা সুইচ করুন"
                         material="tinted" tint={0.5}>
                          <Truck className="w-3.5 h-3.5" strokeWidth={1.5} />
                          <span>ইনভয়েসে চার্জ: {showDeliveryChargeInPdf ? 'দেখাচ্ছে (ON)' : 'বন্ধ (OFF)'}</span>
                        </GlassButton>

                        <GlassButton
                          type="button"
                          onClick={() => handleDownloadInvoice('png')}
                          disabled={isDownloadingPdf}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[10px] bg-[#104b98] hover:bg-[#0d3c7a] text-white font-bold transition-colors cursor-pointer disabled:opacity-60"
                         material="tinted" tint={0.5}>
                          {isDownloadingPdf ? (
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
                          ) : (
                            <Download className="w-3.5 h-3.5" strokeWidth={1.5} />
                          )}
                          <span>{isDownloadingPdf ? 'ইমেজ তৈরি হচ্ছে...' : 'ইনভয়েস ডাউনলোড (HD PNG)'}</span>
                        </GlassButton>

                        <GlassButton
                          type="button"
                          onClick={() => handleDownloadInvoice('jpg')}
                          disabled={isDownloadingPdf}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] bg-emerald-700 hover:bg-emerald-800 text-white font-bold transition-colors cursor-pointer disabled:opacity-60"
                         material="tinted" tint={0.5}>
                          <Download className="w-3.5 h-3.5" strokeWidth={1.5} />
                          <span>JPG</span>
                        </GlassButton>
                      </div>
                    </div>

                    {/* Secondary Management Actions (Edit Brand, Payment) */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-zinc-200 dark:border-zinc-800 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <GlassButton
                          type="button"
                          onClick={() => handleStartEditUserInfo(targetProfile)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] font-bold bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-900 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-800 transition-colors cursor-pointer"
                         material="tinted" tint={0.5}>
                          <Pencil className="w-3.5 h-3.5 text-emerald-600" strokeWidth={1.5} />
                          <span>স্টোর তথ্য এডিট</span>
                        </GlassButton>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {activeInvoiceOrder.status !== 'cancelled' && activeInvoiceOrder.paymentStatus === 'Verification Pending' && !isDeliveryChargePaid && (
                          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 font-bold text-xs">
                            <Clock className="w-3.5 h-3.5" strokeWidth={1.5} />
                            <span>পেমেন্ট যাচাই অপেক্ষমাণ</span>
                          </span>
                        )}

                        {activeInvoiceOrder.status !== 'cancelled' && activeInvoiceOrder.paymentStatus !== 'Verification Pending' && !isDeliveryChargePaid && (
                          <>
                            <GlassButton
                              type="button"
                              onClick={() => {
                                setPaymentErrorMessage(null);
                                setShowPaymentModal({
                                  isOpen: true,
                                  type: 'delivery_charge',
                                  amount: activeInvoiceOrder.deliveryCharge
                                });
                              }}
                              className="bg-[#c2410c] hover:bg-[#9a3412] text-white font-bold py-1.5 px-3.5 rounded-[10px] inline-flex items-center gap-1.5 transition-colors cursor-pointer tabular-nums"
                             material="tinted" tint={0.5}>
                              <Wallet className="w-3.5 h-3.5" strokeWidth={1.5} />
                              <span>ডেলিভারি চার্জ পেমেন্ট (৳{toBengaliNumber(activeInvoiceOrder.deliveryCharge)})</span>
                            </GlassButton>

                            <GlassButton
                              type="button"
                              onClick={() => {
                                setPaymentErrorMessage(null);
                                setShowPaymentModal({
                                  isOpen: true,
                                  type: 'full_payment',
                                  amount: subtotal + rawDeliveryCharge
                                });
                              }}
                              className="bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-900 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 font-bold py-1.5 px-3 rounded-[10px] inline-flex items-center gap-1 transition-colors cursor-pointer border border-zinc-200 dark:border-zinc-800"
                             material="tinted" tint={0.5}>
                              <span>ফুল পেমেন্ট</span>
                            </GlassButton>
                          </>
                        )}
                      </div>
                    </div>

                    {cancelProhibitedNotice && (
                      <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 p-3 rounded-[10px] text-xs font-semibold flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" strokeWidth={1.5} />
                        <span>{cancelProhibitedNotice}</span>
                      </div>
                    )}

                    {/* Inline Store Info Editor (Outside #printable-invoice) */}
                    {isEditingUserInfo && (
                      <div className="p-4 bg-zinc-50 dark:bg-zinc-900 border border-emerald-300 dark:border-emerald-800 rounded-[10px] space-y-3 text-left">
                        <div className="flex items-center justify-between">
                          <h4 className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-white flex items-center gap-1.5">
                            <Store className="w-4 h-4 text-emerald-600 shrink-0" strokeWidth={1.5} />
                            <span>স্টোর ব্র্যান্ড ও প্রতিনিধির তথ্য (ডাটাবেজে সেভ হবে এবং ইনভয়েসে প্রিন্ট হবে)</span>
                          </h4>
                          <GlassButton
                            type="button"
                            onClick={() => setIsEditingUserInfo(false)}
                            className="text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 cursor-pointer"
                           tint={0.5}>
                            <X className="w-4 h-4" strokeWidth={1.5} />
                          </GlassButton>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                          <div>
                            <label className="block font-bold text-zinc-700 dark:text-zinc-300 mb-1">
                              স্টোর / ব্র্যান্ডের নাম
                            </label>
                            <input
                              type="text"
                              value={editBusinessName}
                              onChange={e => setEditBusinessName(e.target.value)}
                              placeholder="যেমন: Binance Store"
                              className="w-full px-3 py-2 rounded-[8px] bg-white dark:bg-[#111113] border border-zinc-300 dark:border-zinc-700 text-zinc-900 dark:text-white focus:outline-hidden focus:border-emerald-600"
                            />
                          </div>
                          <div>
                            <label className="block font-bold text-zinc-700 dark:text-zinc-300 mb-1">
                              অনুমোদিত প্রতিনিধি / নাম
                            </label>
                            <input
                              type="text"
                              value={editPersonalName}
                              onChange={e => setEditPersonalName(e.target.value)}
                              placeholder="আপনার নাম লিখুন"
                              className="w-full px-3 py-2 rounded-[8px] bg-white dark:bg-[#111113] border border-zinc-300 dark:border-zinc-700 text-zinc-900 dark:text-white focus:outline-hidden focus:border-emerald-600"
                            />
                          </div>
                          <div>
                            <label className="block font-bold text-zinc-700 dark:text-zinc-300 mb-1">
                              হটলাইন / মোবাইল নম্বর
                            </label>
                            <input
                              type="tel"
                              value={editMobileNumber}
                              onChange={e => setEditMobileNumber(e.target.value)}
                              placeholder="01XXXXXXXXX"
                              className="w-full px-3 py-2 rounded-[8px] bg-white dark:bg-[#111113] border border-zinc-300 dark:border-zinc-700 text-zinc-900 dark:text-white font-mono focus:outline-hidden focus:border-emerald-600"
                            />
                          </div>
                          <div>
                            <label className="block font-bold text-zinc-700 dark:text-zinc-300 mb-1">
                              হোয়াটসঅ্যাপ নম্বর
                            </label>
                            <input
                              type="tel"
                              value={editWhatsappNumber}
                              onChange={e => setEditWhatsappNumber(e.target.value)}
                              placeholder="01XXXXXXXXX"
                              className="w-full px-3 py-2 rounded-[8px] bg-white dark:bg-[#111113] border border-zinc-300 dark:border-zinc-700 text-zinc-900 dark:text-white font-mono focus:outline-hidden focus:border-emerald-600"
                            />
                          </div>
                          <div>
                            <label className="block font-bold text-zinc-700 dark:text-zinc-300 mb-1">
                              জেলা
                            </label>
                            <input
                              type="text"
                              value={editDistrict}
                              onChange={e => setEditDistrict(e.target.value)}
                              placeholder="জেলা লিখুন"
                              className="w-full px-3 py-2 rounded-[8px] bg-white dark:bg-[#111113] border border-zinc-300 dark:border-zinc-700 text-zinc-900 dark:text-white focus:outline-hidden focus:border-emerald-600"
                            />
                          </div>
                          <div>
                            <label className="block font-bold text-zinc-700 dark:text-zinc-300 mb-1">
                              স্টোরের ঠিকানা
                            </label>
                            <input
                              type="text"
                              value={editAddress}
                              onChange={e => setEditAddress(e.target.value)}
                              placeholder="আপনার শপের ঠিকানা লিখুন"
                              className="w-full px-3 py-2 rounded-[8px] bg-white dark:bg-[#111113] border border-zinc-300 dark:border-zinc-700 text-zinc-900 dark:text-white focus:outline-hidden focus:border-emerald-600"
                            />
                          </div>
                        </div>

                        <div className="flex justify-end gap-2 pt-1">
                          <GlassButton
                            type="button"
                            onClick={() => setIsEditingUserInfo(false)}
                            className="px-3 py-1.5 rounded-[8px] text-xs font-semibold bg-zinc-200 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 cursor-pointer"
                           material="tinted" tint={0.5}>
                            বাতিল
                          </GlassButton>
                          <GlassButton
                            type="button"
                            onClick={handleSaveUserInfoToDb}
                            disabled={isSavingUserInfo}
                            className="px-4 py-1.5 rounded-[8px] text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                           material="tinted" tint={0.5}>
                            <Check className="w-3.5 h-3.5" strokeWidth={1.5} />
                            <span>{isSavingUserInfo ? 'সেভ হচ্ছে...' : 'সেভ করুন'}</span>
                          </GlassButton>
                        </div>
                      </div>
                    )}

                  </div>

                  {/* ================= USER ORDER SUMMARY HEADER + CLEAN INVOICE CARD ================= */}
                  <UserOrderInvoiceSection
                    order={activeInvoiceOrder}
                    userId={activeUserId}
                    shopName={currentShopName || currentProviderName || ''}
                    shopAddress={currentShopLocation || ''}
                    onOrderEdited={async (updated) => {
                      setActiveInvoiceOrder((prev) =>
                        prev
                          ? {
                              ...prev,
                              customerName: updated.customerName,
                              customerPhone: updated.customerPhone,
                              customerAddress: updated.deliveryAddress,
                              cleanAddress: updated.deliveryAddress,
                              totalAmount: updated.totalAmount,
                            }
                          : prev
                      );
                      await refetchOrders();
                    }}
                    onRequestCancel={handleInitiateCancel}
                    onStatusConflictRefresh={async () => {
                      await refetchOrders();
                    }}
                    onNotify={(msg, isError) => showActionFeedback(msg, Boolean(isError))}
                  />

                  {/* ================= OFFICIAL RESELLER INVOICE CARD ================= */}
                  <ResellerInvoiceCard
                    order={activeInvoiceOrder}
                    reseller={{
                      shopName: currentShopName || currentProviderName || 'Online Shop',
                      ownerName: currentProviderName || '',
                      location: currentShopLocation || '',
                      mobile: currentShopMobile || '',
                      whatsapp: currentShopWhatsapp || '',
                      email: currentShopEmail || '',
                      avatarUrl: currentShopAvatar || '',
                      tagline: (targetProfile as any)?.business_description || ''
                    }}
                    imageMap={invoiceImageMap}
                    showDeliveryCharge={showDeliveryChargeInPdf}
                    cardRef={invoiceCardRef}
                  />

                  {/* ========================================================================= */}
                  {/* 6. DELIVERY STATUS & TRACKING TIMELINE (User Requested Design) */}
                  {/* ========================================================================= */}
                  <div className="p-5 sm:p-8 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl space-y-6 text-left no-print">
                    
                    {/* Action Button: Download & Share */}
                    <div className="flex flex-col items-center justify-center space-y-4">
                      <GlassButton 
                        onClick={handleDownloadAndShareInvoice}
                        disabled={isDownloadingPdf}
                        className="inline-flex items-center gap-2 px-6 py-2.5 rounded-[10px] border border-emerald-600 text-emerald-700 dark:text-emerald-400 font-bold hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition-colors disabled:opacity-50 cursor-pointer"
                       tint={0.5}>
                        <Download className="w-5 h-5" strokeWidth={1.5} />
                        <span>ডাউনলোড অ্যান্ড শেয়ার ইনভয়েস</span>
                      </GlassButton>

                      {/* Courier Link Section directly below Download Option */}
                      <div className="w-full max-w-md bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 text-center space-y-2.5">
                        <span className="text-[11px] font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider block">কুরিয়ার ট্র্যাকিং ও পার্সেল আপডেট লিংক</span>
                        {(activeInvoiceOrder.trackingUrl || activeInvoiceOrder.trackingId) ? (
                          <div className="space-y-2">
                            <div className="flex justify-center">
                              <a 
                                href={activeInvoiceOrder.trackingUrl || (activeInvoiceOrder.trackingId.startsWith('http') ? activeInvoiceOrder.trackingId : `https://steadfast.com.bd/t/${activeInvoiceOrder.trackingId}`)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-xs sm:text-sm text-[#104b98] dark:text-sky-400 font-medium hover:underline break-all"
                              >
                                {activeInvoiceOrder.trackingUrl || (activeInvoiceOrder.trackingId.startsWith('http') ? activeInvoiceOrder.trackingId : `https://steadfast.com.bd/t/${activeInvoiceOrder.trackingId}`)}
                              </a>
                            </div>
                            <div className="flex justify-center">
                              <GlassButton 
                                onClick={() => handleCopyTrackingLink()}
                                className="inline-flex items-center gap-2 px-4 py-1.5 rounded-[8px] border border-emerald-600 bg-white dark:bg-zinc-900 text-emerald-700 dark:text-emerald-400 text-xs font-bold hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition-colors cursor-pointer"
                               material="tinted" tint={0.5}>
                                <Copy className="w-3.5 h-3.5" strokeWidth={1.5} />
                                <span>{copiedTrackingLink ? 'লিংক কপি হয়েছে!' : 'ট্র্যাকিং লিংক কপি করুন'}</span>
                              </GlassButton>
                            </div>
                          </div>
                        ) : (
                          <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-[8px] text-amber-800 dark:text-amber-200 text-xs font-medium leading-relaxed">
                            অল্প কিছু সময়ের মধ্যে আপনার কুরিয়ার ট্র্যাকিং লিংকটি এখানে অ্যাড হয়ে যাবে। কুরিয়ারে পার্সেল হ্যান্ডওভার করার সাথে সাথেই আপডেট দেখতে পাবেন।
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Delivery Status Title */}
                    <div className="text-center py-2">
                      <h2 className="text-xl sm:text-2xl font-bold text-[#104b98] dark:text-sky-400 tracking-tight">Delivery Status Details</h2>
                    </div>

                    {/* Compact Professional Email Notification Notice with Instant Send Button */}
                    <div className="px-4 py-3.5 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl text-xs text-zinc-700 dark:text-zinc-300 space-y-3">
                      <div className="flex items-start gap-2.5">
                        <div className="p-2 bg-[#104b98] text-white rounded-[8px] shrink-0 mt-0.5">
                          <Mail className="w-4 h-4" strokeWidth={1.5} />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="font-bold text-zinc-900 dark:text-zinc-100 text-xs sm:text-sm">
                            ইমেইল আপডেট নোটিফিকেশন:
                          </p>
                          <p className="text-zinc-600 dark:text-zinc-300 leading-relaxed mt-0.5 font-medium">
                            অর্ডার কনফার্মেশন, ডিজিটাল ইনভয়েস ও কুরিয়ার লাইভ ট্র্যাকিং আপডেট স্বয়ংক্রিয়ভাবে কাস্টমারের ইমেইল ঠিকানায় পাঠানো হয়।
                          </p>
                          {activeInvoiceOrder.customerEmail ? (
                            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 text-[11px] font-mono mt-1.5 font-bold border border-emerald-200 dark:border-emerald-800/60">
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" strokeWidth={1.5} />
                              <span>নিবন্ধিত কাস্টমার ইমেইল: {activeInvoiceOrder.customerEmail}</span>
                            </div>
                          ) : (
                            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 text-[11px] mt-1.5 font-medium border border-amber-200 dark:border-amber-800/60">
                              <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" strokeWidth={1.5} />
                              <span>কাস্টমারের ইমেইল যুক্ত নেই (ম্যানুয়ালি ইমেইল পাঠাতে বাটনটি ব্যবহার করুন)</span>
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="pt-2.5 border-t border-zinc-200 dark:border-zinc-800 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                          ম্যানুয়ালি কাস্টমারের ইমেইলে ইনভয়েস কপি ও কনফার্মেশন আপডেট পাঠাতে চাপুন:
                        </p>
                        <GlassButton
                          type="button"
                          onClick={() => handleSendInvoiceEmail(activeInvoiceOrder)}
                          disabled={sendingEmailOrder === activeInvoiceOrder.id}
                          className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-[10px] bg-[#104b98] hover:bg-[#0d3c7a] text-white text-xs font-bold transition-colors cursor-pointer disabled:opacity-60 shrink-0"
                         material="tinted" tint={0.5}>
                          {sendingEmailOrder === activeInvoiceOrder.id ? (
                            <>
                              <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} />
                              <span>ইনভয়েস ইমেইল হচ্ছে...</span>
                            </>
                          ) : emailSuccessOrder === activeInvoiceOrder.id ? (
                            <>
                              <CheckCircle2 className="w-4 h-4 text-emerald-300" strokeWidth={1.5} />
                              <span>ইমেইল সফলভাবে পাঠানো হয়েছে</span>
                            </>
                          ) : (
                            <>
                              <Mail className="w-4 h-4" strokeWidth={1.5} />
                              <span>কাস্টমারের ইমেইলে ইনভয়েস পাঠান</span>
                            </>
                          )}
                        </GlassButton>
                      </div>
                    </div>

                    {/* Admin / Seller Order Placement Instruction */}
                    <div className="px-4 py-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl text-xs text-zinc-700 dark:text-zinc-300 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                        <span>সেলার কর্তৃক অর্ডার সফলভাবে প্লেস ও সাবমিট করা হয়েছে।</span>
                      </div>
                      <span className="text-[11px] text-zinc-500 font-mono">ID: #{activeInvoiceOrder.orderNumber}</span>
                    </div>

                    {/* Courier Note Box */}
                    {activeInvoiceOrder.courierNote && (
                      <div className="flex justify-center">
                        <div className="inline-flex flex-col items-center gap-2 p-4 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl max-w-sm w-full">
                          <span className="px-3 py-1 rounded-md bg-emerald-600 text-white text-[10px] font-bold uppercase tracking-wider">Courier Note</span>
                          <p className="text-xs sm:text-sm text-zinc-700 dark:text-zinc-200 font-medium text-center">
                            {activeInvoiceOrder.courierNote}
                          </p>
                        </div>
                      </div>
                    )}

                    {/* Vertical Event Timeline */}
                    <div className="pt-4 max-w-2xl mx-auto">
                      <div className="space-y-0 relative">
                        {/* The vertical timeline line */}
                        <div className="absolute left-[105px] sm:left-[137px] top-4 bottom-4 w-0.5 bg-[#104b98]/20 dark:bg-sky-400/20" />

                        {/* Timeline Events in reverse chronological order (newest at top) */}
                        {[...(activeInvoiceOrder.timeline || [])].reverse().map((event, idx, arr) => (
                          <div key={idx} className="flex gap-4 sm:gap-6 relative group">
                            {/* Left: Date & Time */}
                            <div className="w-24 sm:w-32 pt-0.5 shrink-0 text-right tabular-nums">
                              <p className="text-[10px] sm:text-xs font-bold text-zinc-500 dark:text-zinc-400 leading-tight">
                                {formatBexoBDTimelineDate(event.date || event.time || event.rawTime || '')}
                              </p>
                            </div>

                            {/* Middle: Circle Node */}
                            <div className="relative flex flex-col items-center shrink-0">
                              <div className="w-3.5 h-3.5 sm:w-4 sm:h-4 rounded-full border-2 border-[#104b98] dark:border-sky-400 bg-white dark:bg-[#111113] z-10" />
                            </div>

                            {/* Right: Message Content */}
                            <div className={`flex-1 pb-8 ${idx === arr.length - 1 ? 'pb-2' : ''}`}>
                              <div className="bg-zinc-50 dark:bg-zinc-900 p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 group-hover:bg-zinc-100/80 dark:group-hover:bg-zinc-800/60 transition-colors">
                                <p className="text-xs sm:text-sm text-zinc-700 dark:text-zinc-200 leading-relaxed">
                                  <span className={`font-bold uppercase tracking-tight ${
                                    event.author === 'Admin' ? 'text-[#104b98] dark:text-sky-400' : 
                                    event.author === 'Courier' ? 'text-emerald-700 dark:text-emerald-400' : 
                                    event.author === 'Seller' ? 'text-zinc-800 dark:text-zinc-200' :
                                    'text-zinc-600 dark:text-zinc-400'
                                  }`}>
                                    {event.author} &raquo;
                                  </span>{' '}
                                  <span className="font-medium">{event.text}</span>
                                </p>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Summary Instruction */}
                    <div className="pt-4 text-center">
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400 italic">
                        অর্ডার কনফার্ম করার পর থেকে ডেলিভারি পর্যন্ত সর্বশেষ আপডেট এখানে দেখা যাবে।
                      </p>
                    </div>

                    {/* Courier Link Section */}
                    <div className="py-3 px-4 border-t border-zinc-200 dark:border-zinc-800 text-center">
                      {activeInvoiceOrder.trackingUrl ? (
                        <a
                          href={activeInvoiceOrder.trackingUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#104b98] hover:bg-[#0d3c7a] text-white rounded-[10px] text-xs font-bold transition-colors"
                        >
                          <Truck className="w-4 h-4" strokeWidth={1.5} />
                          <span>কুরিয়ার ট্র্যাকিং লিংক দেখুন</span>
                        </a>
                      ) : (
                        <p className="text-xs text-zinc-500 dark:text-zinc-400 italic p-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[8px]">
                          অল্প কিছু সময়ের মধ্যে আপনার কুরিয়ার লিংকটি ওখানে অ্যাড হয়ে যাবে।
                        </p>
                      )}
                    </div>

                    {/* Compact SMS Notification Notice */}
                    <div className="px-4 pb-4">
                      <div className="p-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 rounded-[8px] flex items-start gap-3">
                        <div className="shrink-0 p-1 bg-amber-100 dark:bg-amber-900 rounded-md">
                          <MessageSquare className="w-4 h-4 text-amber-600 dark:text-amber-300" strokeWidth={1.5} />
                        </div>
                        <p className="text-xs text-amber-900 dark:text-amber-200 leading-relaxed font-medium">
                          আপনার অর্ডারের সর্বশেষ আপডেট পেতে আমাদের কাস্টমার সাপোর্ট টিমের সাথে সরাসরি যোগাযোগ রাখতে পারেন।
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Bottom Direct Image Download Buttons (PNG & JPG Only — No PDF) */}
                  <div className="flex flex-wrap items-center justify-center gap-3 py-2 no-print">
                    <GlassButton
                      type="button"
                      onClick={() => handleDownloadInvoice('png')}
                      disabled={isDownloadingPdf}
                      className="w-full sm:w-auto bg-[#104b98] hover:bg-[#0d3c7a] text-white text-xs sm:text-sm font-bold py-3 px-7 rounded-[10px] inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
                     material="tinted" tint={0.5}>
                      {isDownloadingPdf ? (
                        <RefreshCw className="w-4 h-4 animate-spin" strokeWidth={1.5} />
                      ) : (
                        <Download className="w-4 h-4" strokeWidth={1.5} />
                      )}
                      <span>
                        {isDownloadingPdf
                          ? 'HD ইনভয়েস ইমেজ তৈরি হচ্ছে...'
                          : 'ইনভয়েস ডাউনলোড করুন (HD PNG Image)'}
                      </span>
                    </GlassButton>

                    <GlassButton
                      type="button"
                      onClick={() => handleDownloadInvoice('jpg')}
                      disabled={isDownloadingPdf}
                      className="w-full sm:w-auto bg-emerald-700 hover:bg-emerald-800 text-white text-xs sm:text-sm font-bold py-3 px-6 rounded-[10px] inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
                     material="tinted" tint={0.5}>
                      <Download className="w-4 h-4" strokeWidth={1.5} />
                      <span>JPG ইমেজ ডাউনলোড (JPG)</span>
                    </GlassButton>
                  </div>
                </>
              );
            })()}

          </div>
        ) : (
          
          /* ========================================================================= */
          /* UNIFIED ROYAL-BLUE & ICY-SKY ORDERS SUITE (LIST / REPORT / SALES / ACTIVE)*/
          /* ========================================================================= */
          <div className="space-y-3.5 sm:space-y-4">
            
            {/* 1. Top 4 Navigation Cards */}
            <div className="rounded-xl p-1.5 sm:p-2 bg-zinc-100/80 dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800">
              <div className="grid grid-cols-4 gap-1.5 sm:gap-2">
                <GlassButton
                  type="button"
                  onClick={() => {
                    setSearchParams(params => {
                      const next = new URLSearchParams(params);
                      next.set('tab', 'list');
                      next.delete('status');
                      next.delete('filter');
                      next.delete('sub');
                      return next;
                    });
                  }}
                  className={`flex flex-col items-center justify-center gap-1 sm:gap-1.5 py-2.5 px-1 sm:px-3 rounded-[10px] border transition-colors cursor-pointer ${
                    currentTab === 'list'
                      ? 'bg-[#c2410c] text-white border-[#c2410c]'
                      : 'bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border-zinc-200 dark:border-zinc-800'
                  }`}
                 material="tinted" tint={0.5}>
                  <ClipboardList className={`w-5 h-5 shrink-0 ${currentTab === 'list' ? 'text-white' : 'text-[#104b98] dark:text-sky-400'}`} strokeWidth={1.5} />
                  <span className="text-[10px] min-[380px]:text-[11px] sm:text-xs md:text-[13px] font-bold leading-tight whitespace-nowrap truncate max-w-full">
                    অর্ডার লিস্ট
                  </span>
                </GlassButton>

                <GlassButton
                  type="button"
                  onClick={() => {
                    setSearchParams(params => {
                      const next = new URLSearchParams(params);
                      next.set('tab', 'report');
                      next.delete('status');
                      next.delete('filter');
                      next.delete('sub');
                      return next;
                    });
                  }}
                  className={`flex flex-col items-center justify-center gap-1 sm:gap-1.5 py-2.5 px-1 sm:px-3 rounded-[10px] border transition-colors cursor-pointer ${
                    currentTab === 'report'
                      ? 'bg-[#c2410c] text-white border-[#c2410c]'
                      : 'bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border-zinc-200 dark:border-zinc-800'
                  }`}
                 material="tinted" tint={0.5}>
                  <BarChart3 className={`w-5 h-5 shrink-0 ${currentTab === 'report' ? 'text-white' : 'text-[#104b98] dark:text-sky-400'}`} strokeWidth={1.5} />
                  <span className="text-[10px] min-[380px]:text-[11px] sm:text-xs md:text-[13px] font-bold leading-tight whitespace-nowrap truncate max-w-full">
                    অর্ডার রিপোর্ট
                  </span>
                </GlassButton>

                <GlassButton
                  type="button"
                  onClick={() => {
                    setSearchParams(params => {
                      const next = new URLSearchParams(params);
                      next.set('tab', 'sales');
                      next.delete('status');
                      next.delete('filter');
                      next.delete('sub');
                      return next;
                    });
                  }}
                  className={`flex flex-col items-center justify-center gap-1 sm:gap-1.5 py-2.5 px-1 sm:px-3 rounded-[10px] border transition-colors cursor-pointer ${
                    currentTab === 'sales'
                      ? 'bg-[#c2410c] text-white border-[#c2410c]'
                      : 'bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border-zinc-200 dark:border-zinc-800'
                  }`}
                 material="tinted" tint={0.5}>
                  <TrendingUp className={`w-5 h-5 shrink-0 ${currentTab === 'sales' ? 'text-white' : 'text-[#104b98] dark:text-sky-400'}`} strokeWidth={1.5} />
                  <span className="text-[10px] min-[380px]:text-[11px] sm:text-xs md:text-[13px] font-bold leading-tight whitespace-nowrap truncate max-w-full">
                    সেলস ড্যাশবোর্ড
                  </span>
                </GlassButton>

                <GlassButton
                  type="button"
                  onClick={() => {
                    setSearchParams(params => {
                      const next = new URLSearchParams(params);
                      next.set('tab', 'active');
                      next.set('status', 'active');
                      next.delete('sub');
                      return next;
                    });
                  }}
                  className={`flex flex-col items-center justify-center gap-1 sm:gap-1.5 py-2.5 px-1 sm:px-3 rounded-[10px] border transition-colors cursor-pointer ${
                    currentTab === 'active'
                      ? 'bg-[#c2410c] text-white border-[#c2410c]'
                      : 'bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border-zinc-200 dark:border-zinc-800'
                  }`}
                 material="tinted" tint={0.5}>
                  <Zap className={`w-5 h-5 shrink-0 ${currentTab === 'active' ? 'text-white' : 'text-[#104b98] dark:text-sky-400'}`} strokeWidth={1.5} />
                  <span className="text-[10px] min-[380px]:text-[11px] sm:text-xs md:text-[13px] font-bold leading-tight whitespace-nowrap truncate max-w-full">
                    অ্যাক্টিভ অর্ডারস
                  </span>
                </GlassButton>
              </div>
            </div>

            {/* ===================================================================== */}
            {/* VIEW 1: DEDICATED ORDER REPORT                                        */}
            {/* ===================================================================== */}
            {currentTab === 'report' ? (
              <div className="space-y-3.5 sm:space-y-4">
                {/* 1. Filter Panel */}
                <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 sm:p-5 space-y-3.5">
                  <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-zinc-100 dark:border-zinc-800">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-[8px] bg-[#104b98] text-white flex items-center justify-center shrink-0">
                        <BarChart3 className="w-4 h-4" strokeWidth={1.5} />
                      </div>
                      <h2 className="text-sm sm:text-base font-bold text-zinc-900 dark:text-white">
                        অর্ডার রিপোর্ট ফিল্টার
                      </h2>
                    </div>
                    <GlassButton
                      type="button"
                      onClick={handleResetReportFilters}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#c2410c] dark:text-orange-400 hover:underline cursor-pointer"
                     tint={0.5}>
                      <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.5} />
                      <span>রিসেট</span>
                    </GlassButton>
                  </div>

                  {/* Row 1: Order Status & Customer Mobile */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block">
                        অর্ডার স্ট্যাটাস (Order Status)
                      </label>
                      <select
                        value={reportStatus}
                        onChange={(e) => {
                          const nextStatus = e.target.value;
                          setReportStatus(nextStatus);
                          setReportAppliedFilters(prev => ({
                            ...prev,
                            status: nextStatus,
                          }));
                          setReportCurrentPage(1);
                        }}
                        className="w-full h-10 px-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs sm:text-sm text-zinc-900 dark:text-zinc-100 focus:outline-hidden focus:border-[#c2410c]"
                      >
                        <option value="all">সকল স্ট্যাটাস (All)</option>
                        <option value="pending">Pending (পেন্ডিং)</option>
                        <option value="processing">Processing (প্রসেসিং)</option>
                        <option value="shipped">Shipped (শিপড)</option>
                        <option value="delivered">Delivered (কমপ্লিট)</option>
                        <option value="returned">Returned (রিটার্ন)</option>
                        <option value="cancelled">Cancelled (ক্যানসেল)</option>
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block">
                        কাস্টমার মোবাইল (Customer Mobile)
                      </label>
                      <input
                        type="text"
                        placeholder="01XXXXXXXXX"
                        value={reportCustomerMobile}
                        onChange={(e) => setReportCustomerMobile(e.target.value)}
                        className="w-full h-10 px-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs sm:text-sm text-zinc-900 dark:text-zinc-100 tabular-nums focus:outline-hidden focus:border-[#c2410c]"
                      />
                    </div>
                  </div>

                  {/* Row 2: Order ID, From, To */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block">
                        অর্ডার আইডি (Order ID)
                      </label>
                      <input
                        type="text"
                        placeholder="#BEXO-..."
                        value={reportOrderId}
                        onChange={(e) => setReportOrderId(e.target.value)}
                        className="w-full h-10 px-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs sm:text-sm text-zinc-900 dark:text-zinc-100 focus:outline-hidden focus:border-[#c2410c]"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block">
                        শুরুর তারিখ (From)
                      </label>
                      <input
                        type="date"
                        value={reportFromDate}
                        onChange={(e) => setReportFromDate(e.target.value)}
                        className="w-full h-10 px-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs sm:text-sm text-zinc-900 dark:text-zinc-100 focus:outline-hidden focus:border-[#c2410c]"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 block">
                        শেষ তারিখ (To)
                      </label>
                      <input
                        type="date"
                        value={reportToDate}
                        onChange={(e) => setReportToDate(e.target.value)}
                        className="w-full h-10 px-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs sm:text-sm text-zinc-900 dark:text-zinc-100 focus:outline-hidden focus:border-[#c2410c]"
                      />
                    </div>
                  </div>

                  {/* Search Button */}
                  <div className="pt-1 flex items-center gap-2.5">
                    <GlassButton
                      type="button"
                      onClick={handleApplyReportFilters}
                      className="px-5 py-2.5 bg-[#c2410c] hover:bg-[#9a3412] text-white font-bold rounded-[10px] text-xs sm:text-sm inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                     material="tinted" tint={0.5}>
                      <Search className="w-4 h-4" strokeWidth={1.5} />
                      <span>রিপোর্ট খুঁজুন (Search)</span>
                    </GlassButton>
                  </div>
                </div>

                {/* Quick Report KPI Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="rounded-xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 p-3.5 text-center">
                    <span className="text-xs font-semibold text-[#104b98] dark:text-sky-400 block">মোট অর্ডার</span>
                    <span className="mt-1.5 inline-block px-2.5 py-0.5 rounded-md bg-[#104b98] text-white text-xs sm:text-sm font-bold tabular-nums">
                      {toBengaliNumber(reportTotals.count)}
                    </span>
                  </div>
                  <div className="rounded-xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 p-3.5 text-center">
                    <span className="text-xs font-semibold text-[#c2410c] dark:text-orange-400 block">মোট পিস (Qty)</span>
                    <span className="mt-1.5 inline-block px-2.5 py-0.5 rounded-md bg-[#c2410c] text-white text-xs sm:text-sm font-bold tabular-nums">
                      {toBengaliNumber(reportTotals.totalQty)}
                    </span>
                  </div>
                  <div className="rounded-xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 p-3.5 text-center">
                    <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 block">সফল বিক্রয় (ডেলিভার্ড)</span>
                    <span className="mt-1.5 inline-block px-2.5 py-0.5 rounded-md bg-emerald-700 text-white text-xs sm:text-sm font-bold tabular-nums">
                      {toBengaliNumber(reportTotals.deliveredSelling.toLocaleString('en-US'))}৳
                    </span>
                    {reportTotals.pendingSelling > 0 && (
                      <span className="block text-[10px] font-medium text-emerald-700 dark:text-emerald-300 mt-1 tabular-nums">
                        চলমান: {toBengaliNumber(reportTotals.pendingSelling.toLocaleString('en-US'))}৳
                      </span>
                    )}
                  </div>
                  <div className="rounded-xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 p-3.5 text-center">
                    <span className="text-xs font-semibold text-rose-700 dark:text-rose-400 block">অর্জিত প্রফিট</span>
                    <span className="mt-1.5 inline-block px-2.5 py-0.5 rounded-md bg-rose-700 text-white text-xs sm:text-sm font-bold tabular-nums">
                      {toBengaliNumber(reportTotals.deliveredProfit.toLocaleString('en-US'))}৳
                    </span>
                    {reportTotals.pendingPotentialProfit > 0 && (
                      <span className="block text-[10px] font-medium text-amber-700 dark:text-amber-300 mt-1 tabular-nums">
                        সম্ভাব্য: {toBengaliNumber(reportTotals.pendingPotentialProfit.toLocaleString('en-US'))}৳
                      </span>
                    )}
                  </div>
                </div>

                {/* Status-wise Profit Breakdown (Delivered vs Active vs Returned vs Cancelled) */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div className="rounded-xl bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/50 px-3 py-2 flex items-center justify-between gap-2 text-[11px] sm:text-xs">
                    <div className="min-w-0">
                      <span className="font-bold text-emerald-800 dark:text-emerald-400 block truncate">ডেলিভারি কনফার্ম</span>
                      <span className="text-[10px] font-medium text-emerald-700/80 dark:text-emerald-300/80">
                        প্রফিট হয়েছে
                      </span>
                    </div>
                    <div className="text-right shrink-0 tabular-nums">
                      <span className="font-bold text-emerald-700 dark:text-emerald-400 block">
                        +{toBengaliNumber(reportTotals.deliveredProfit)}৳
                      </span>
                      <span className="text-[10px] text-zinc-500 font-medium">
                        {toBengaliNumber(reportTotals.totalDelivered)} টি
                      </span>
                    </div>
                  </div>

                  <div className="rounded-xl bg-orange-50/60 dark:bg-orange-950/20 border border-orange-200 dark:border-orange-900/50 px-3 py-2 flex items-center justify-between gap-2 text-[11px] sm:text-xs">
                    <div className="min-w-0">
                      <span className="font-bold text-[#c2410c] dark:text-orange-400 block truncate">অপেক্ষমাণ (অ্যাক্টিভ)</span>
                      <span className="text-[10px] font-medium text-orange-700/80 dark:text-orange-300/80">
                        সম্ভাব্য প্রফিট
                      </span>
                    </div>
                    <div className="text-right shrink-0 tabular-nums">
                      <span className="font-bold text-[#c2410c] dark:text-orange-400 block">
                        {toBengaliNumber(reportTotals.pendingPotentialProfit)}৳
                      </span>
                      <span className="text-[10px] text-zinc-500 font-medium">
                        {toBengaliNumber(reportTotals.totalPending)} টি
                      </span>
                    </div>
                  </div>

                  <div className="rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 px-3 py-2 flex items-center justify-between gap-2 text-[11px] sm:text-xs">
                    <div className="min-w-0">
                      <span className="font-bold text-zinc-800 dark:text-zinc-200 block truncate">রিটার্ন অর্ডার</span>
                      <span className="text-[10px] font-medium text-zinc-500 dark:text-zinc-400">
                        প্রফিট হয়নি
                      </span>
                    </div>
                    <div className="text-right shrink-0 tabular-nums">
                      <span className="font-bold text-zinc-700 dark:text-zinc-300 block">
                        ০৳
                      </span>
                      <span className="text-[10px] text-zinc-500 font-medium">
                        {toBengaliNumber(reportTotals.totalReturned)} টি
                      </span>
                    </div>
                  </div>

                  <div className="rounded-xl bg-rose-50/60 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-900/50 px-3 py-2 flex items-center justify-between gap-2 text-[11px] sm:text-xs">
                    <div className="min-w-0">
                      <span className="font-bold text-rose-700 dark:text-rose-400 block truncate">ক্যানসেল অর্ডার</span>
                      <span className="text-[10px] font-medium text-rose-700/80 dark:text-rose-300/80">
                        প্রফিট হয়নি
                      </span>
                    </div>
                    <div className="text-right shrink-0 tabular-nums">
                      <span className="font-bold text-rose-700 dark:text-rose-400 block">
                        ০৳
                      </span>
                      <span className="text-[10px] text-zinc-500 font-medium">
                        {toBengaliNumber(reportTotals.totalCancelled)} টি
                      </span>
                    </div>
                  </div>
                </div>

                {/* 2. Order Report Table */}
                <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden p-2 sm:p-3.5">
                  <div className="w-full overflow-x-hidden rounded-[10px] border border-zinc-200 dark:border-zinc-800">
                    <table className="w-full table-fixed border-collapse text-left text-[10px] sm:text-xs md:text-sm">
                      <thead>
                        <tr className="bg-zinc-100/80 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 text-[10px] sm:text-xs font-bold border-b border-zinc-200 dark:border-zinc-800">
                          <th
                            onClick={() => {
                              if (reportSortField === 'date') {
                                setReportSortOrder(o => o === 'asc' ? 'desc' : 'asc');
                              } else {
                                setReportSortField('date');
                                setReportSortOrder('desc');
                              }
                            }}
                            className="table-cell-header w-[22%] px-1.5 py-2.5 sm:px-3 text-left whitespace-nowrap border-r border-zinc-200 dark:border-zinc-800 cursor-pointer select-none hover:bg-zinc-200/60 dark:hover:bg-zinc-800"
                          >
                            <div className="flex items-center justify-between gap-0.5">
                              <span>তারিখ (Date)</span>
                              <span className="text-[#104b98] dark:text-sky-400 text-[9px] sm:text-[10px] leading-none">↑↓</span>
                            </div>
                          </th>

                          <th
                            onClick={() => {
                              if (reportSortField === 'orderId') {
                                setReportSortOrder(o => o === 'asc' ? 'desc' : 'asc');
                              } else {
                                setReportSortField('orderId');
                                setReportSortOrder('asc');
                              }
                            }}
                            className="table-cell-header w-[27%] px-1.5 py-2.5 sm:px-3 text-left whitespace-nowrap border-r border-zinc-200 dark:border-zinc-800 cursor-pointer select-none hover:bg-zinc-200/60 dark:hover:bg-zinc-800"
                          >
                            <div className="flex items-center justify-between gap-0.5">
                              <span>অর্ডার আইডি</span>
                              <span className="text-[#104b98] dark:text-sky-400 text-[9px] sm:text-[10px] leading-none">↑↓</span>
                            </div>
                          </th>

                          <th className="table-cell-header w-[9%] px-0.5 py-2.5 sm:px-2 text-center whitespace-nowrap border-r border-zinc-200 dark:border-zinc-800">
                            Qty
                          </th>

                          <th className="table-cell-header w-[13%] px-0.5 py-2.5 sm:px-2 text-center whitespace-nowrap border-r border-zinc-200 dark:border-zinc-800">
                            প্রফিট
                          </th>

                          <th
                            onClick={() => {
                              if (reportSortField === 'status') {
                                setReportSortOrder(o => o === 'asc' ? 'desc' : 'asc');
                              } else {
                                setReportSortField('status');
                                setReportSortOrder('asc');
                              }
                            }}
                            className="table-cell-header w-[18%] px-0.5 py-2.5 sm:px-2 text-center whitespace-nowrap border-r border-zinc-200 dark:border-zinc-800 cursor-pointer select-none hover:bg-zinc-200/60 dark:hover:bg-zinc-800"
                          >
                            <div className="flex items-center justify-center gap-0.5">
                              <span>স্ট্যাটাস</span>
                              <span className="text-[#104b98] dark:text-sky-400 text-[9px] sm:text-[10px] leading-none">↑↓</span>
                            </div>
                          </th>

                          <th className="table-cell-header w-[11%] px-0.5 py-2.5 sm:px-2 text-center whitespace-nowrap">
                            দেখুন
                          </th>
                        </tr>
                      </thead>

                      <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                        {loadingOrders ? (
                          <tr>
                            <td colSpan={6} className="p-6 text-center text-zinc-500">
                              <div className="w-5 h-5 border-2 border-[#c2410c] border-t-transparent rounded-full animate-spin mx-auto mb-2" />
                              <p className="text-xs">ডাটাবেজ থেকে লোড হচ্ছে...</p>
                            </td>
                          </tr>
                        ) : paginatedReportOrders.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="p-8 text-center text-zinc-500 text-xs">
                              কোন রেকর্ড পাওয়া যায়নি
                            </td>
                          </tr>
                        ) : (
                          paginatedReportOrders.map((order) => {
                            const {
                              pieces: qty,
                              earnedProfit,
                              potentialProfit,
                              isProfitEarned,
                              isCancelledOrReturned,
                              normalizedStatus,
                            } = computeOrderProfitMetrics(order);
                            const dt = formatReportDateTime(order.rawCreatedAt || order.createdAt);
                            const displayProfit = isProfitEarned
                              ? earnedProfit
                              : isCancelledOrReturned
                              ? 0
                              : potentialProfit;

                            return (
                              <tr key={order.id} className="odd:bg-zinc-50/60 even:bg-white dark:odd:bg-zinc-900/40 dark:even:bg-[#111113] hover:bg-zinc-100/70 dark:hover:bg-zinc-800/60 transition-colors">
                                <td className="px-1.5 py-2 sm:px-3 sm:py-2.5 text-left border-r border-zinc-100 dark:border-zinc-800 align-top tabular-nums">
                                  <div className="leading-tight text-[10px] sm:text-xs font-semibold text-zinc-800 dark:text-zinc-200 tracking-tight">
                                    <div className="whitespace-nowrap">{dt.date}</div>
                                    <div className="text-[9px] sm:text-[11px] font-normal text-zinc-500 dark:text-zinc-400 mt-0.5 whitespace-nowrap">{dt.time}</div>
                                  </div>
                                </td>

                                <td className="px-1.5 py-2 sm:px-3 sm:py-2.5 text-left border-r border-zinc-100 dark:border-zinc-800 align-top">
                                  <div className="leading-tight text-[10px] sm:text-xs text-zinc-800 dark:text-zinc-200 tracking-tight">
                                    <div className="truncate font-bold text-[#104b98] dark:text-sky-400 font-mono">#{order.orderNumber}</div>
                                    <div className="text-[9px] sm:text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 whitespace-nowrap tabular-nums">{order.customerPhone}</div>
                                  </div>
                                </td>

                                <td className="px-0.5 py-2 sm:px-2 sm:py-2.5 text-center border-r border-zinc-100 dark:border-zinc-800 align-top text-[10px] sm:text-xs font-bold text-zinc-800 dark:text-zinc-200 whitespace-nowrap tabular-nums">
                                  {toBengaliNumber(qty)}
                                </td>

                                <td className="px-0.5 py-2 sm:px-2 sm:py-2.5 text-center border-r border-zinc-100 dark:border-zinc-800 align-top whitespace-nowrap tabular-nums">
                                  {isProfitEarned ? (
                                    <div className="leading-tight">
                                      <span className="text-[10px] sm:text-xs font-bold text-[#16a34a] dark:text-emerald-400 block">
                                        +{toBengaliNumber(displayProfit)}৳
                                      </span>
                                      <span className="text-[8.5px] sm:text-[10px] font-semibold text-[#15803d] dark:text-emerald-300 block">
                                        প্রফিট হয়েছে
                                      </span>
                                    </div>
                                  ) : isCancelledOrReturned ? (
                                    <div className="leading-tight">
                                      <span className="text-[10px] sm:text-xs font-bold text-zinc-400 dark:text-zinc-500 block">
                                        ০৳
                                      </span>
                                      <span className={`text-[8.5px] sm:text-[10px] font-semibold block ${
                                        normalizedStatus === 'returned'
                                          ? 'text-[#7e22ce] dark:text-purple-400'
                                          : 'text-[#dc2626] dark:text-rose-400'
                                      }`}>
                                        হয়নি ({normalizedStatus === 'returned' ? 'রিটার্ন' : 'ক্যানসেল'})
                                      </span>
                                    </div>
                                  ) : (
                                    <div className="leading-tight">
                                      <span className="text-[10px] sm:text-xs font-bold text-[#c2410c] dark:text-orange-400 block">
                                        {toBengaliNumber(displayProfit)}৳
                                      </span>
                                      <span className="text-[8.5px] sm:text-[10px] font-semibold text-amber-700/80 dark:text-amber-300/80 block">
                                        সম্ভাব্য
                                      </span>
                                    </div>
                                  )}
                                </td>

                                <td className="px-0.5 py-2 sm:px-2 sm:py-2.5 text-center border-r border-zinc-100 dark:border-zinc-800 align-top">
                                  <span className={`inline-block px-1.5 py-0.5 rounded-md text-[9px] sm:text-[11px] font-bold capitalize truncate max-w-full ${
                                    normalizedStatus === 'delivered' ? 'bg-[#ecfdf5] dark:bg-emerald-950/50 text-[#15803d] dark:text-emerald-400' :
                                    normalizedStatus === 'returned' ? 'bg-[#faf5ff] dark:bg-purple-950/50 text-[#7e22ce] dark:text-purple-400' :
                                    normalizedStatus === 'cancelled' ? 'bg-[#fef2f2] dark:bg-red-950/50 text-[#dc2626] dark:text-red-400' :
                                    normalizedStatus === 'processing' ? 'bg-[#eff6ff] dark:bg-blue-950/50 text-[#104b98] dark:text-sky-400' :
                                    normalizedStatus === 'shipped' ? 'bg-[#ecfeff] dark:bg-cyan-950/50 text-[#0e7490] dark:text-cyan-400' :
                                    'bg-[#fff7ed] dark:bg-orange-950/50 text-[#c2410c] dark:text-orange-400'
                                  }`}>
                                    {normalizedStatus === 'delivered' ? 'ডেলিভার্ড' :
                                     normalizedStatus === 'returned' ? 'রিটার্ন' :
                                     normalizedStatus === 'cancelled' ? 'ক্যানসেল' :
                                     normalizedStatus === 'processing' ? 'প্রসেসিং' :
                                     normalizedStatus === 'shipped' ? 'শিপড' :
                                     'পেন্ডিং'}
                                  </span>
                                </td>

                                <td className="px-0.5 py-2 sm:px-2 sm:py-2.5 text-center align-top">
                                  <GlassButton
                                    type="button"
                                    onClick={() => {
                                      setActiveInvoiceOrder(order);
                                      setSearchParams(params => {
                                        const next = new URLSearchParams(params);
                                        next.set('openInvoice', order.orderNumber);
                                        return next;
                                      });
                                    }}
                                    className="w-7 h-6 sm:w-8 sm:h-7 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[8px] inline-flex items-center justify-center cursor-pointer transition-colors"
                                    title="ইনভয়েস দেখুন (View Invoice)"
                                    aria-label="View Invoice"
                                   material="tinted" tint={0.5}>
                                    <Eye className="w-3.5 h-3.5 sm:w-4 sm:h-4" strokeWidth={1.5} />
                                  </GlassButton>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>

                      {filteredReportOrders.length > 0 && (
                        <tfoot>
                          <tr className="bg-zinc-100/80 dark:bg-zinc-900 border-t border-zinc-200 dark:border-zinc-800 font-bold text-[10px] sm:text-xs">
                            <td className="px-1.5 py-2.5 sm:px-3 text-[#104b98] dark:text-sky-400 font-bold">
                              সর্বমোট (অর্জিত)
                            </td>
                            <td className="px-1.5 py-2.5 sm:px-3 border-r border-zinc-200 dark:border-zinc-800"></td>
                            <td className="px-0.5 py-2.5 sm:px-2 text-center text-zinc-900 dark:text-white font-bold border-r border-zinc-200 dark:border-zinc-800 tabular-nums">
                              {toBengaliNumber(reportTotals.totalQty)}
                            </td>
                            <td className="px-0.5 py-2.5 sm:px-2 text-center text-[#16a34a] dark:text-emerald-400 font-bold border-r border-zinc-200 dark:border-zinc-800 tabular-nums">
                              {toBengaliNumber(reportTotals.deliveredProfit)}৳
                            </td>
                            <td className="px-0.5 py-2.5 sm:px-2 border-r border-zinc-200 dark:border-zinc-800"></td>
                            <td className="px-0.5 py-2.5 sm:px-2"></td>
                          </tr>
                        </tfoot>
                      )}
                    </table>
                  </div>

                  {/* Pagination Bar */}
                  <div className="pt-3 flex flex-col sm:flex-row items-center justify-between gap-2.5 text-xs text-zinc-700 dark:text-zinc-300">
                    <div className="flex items-center justify-center gap-1.5">
                      <span>দেখান</span>
                      <select
                        value={reportPageSize}
                        onChange={(e) => {
                          setReportPageSize(Number(e.target.value));
                          setReportCurrentPage(1);
                        }}
                        className="border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 rounded-[8px] px-2.5 py-1 text-xs font-semibold"
                      >
                        <option value={10}>10</option>
                        <option value={25}>25</option>
                        <option value={50}>50</option>
                        <option value={100}>100</option>
                      </select>
                      <span>এন্ট্রি</span>
                    </div>

                    <div className="flex flex-wrap items-center justify-between sm:justify-end gap-3">
                      <span className="text-[11px] sm:text-xs text-zinc-500 tabular-nums">
                        {filteredReportOrders.length > 0 ? (reportCurrentPage - 1) * reportPageSize + 1 : 0} - {Math.min(reportCurrentPage * reportPageSize, filteredReportOrders.length)} (মোট {filteredReportOrders.length})
                      </span>

                      <div className="flex items-center border border-zinc-200 dark:border-zinc-700 rounded-[10px] overflow-hidden text-[11px] sm:text-xs">
                        <GlassButton
                          type="button"
                          disabled={reportCurrentPage <= 1}
                          onClick={() => setReportCurrentPage(p => Math.max(1, p - 1))}
                          className="px-3 py-1.5 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-50 disabled:cursor-not-allowed border-r border-zinc-200 dark:border-zinc-700 cursor-pointer"
                         material="tinted" tint={0.5}>
                          পূর্ববর্তী
                        </GlassButton>
                        <span className="px-3.5 py-1.5 bg-[#c2410c] text-white font-bold tabular-nums">
                          {reportCurrentPage}
                        </span>
                        <GlassButton
                          type="button"
                          disabled={reportCurrentPage * reportPageSize >= filteredReportOrders.length}
                          onClick={() => setReportCurrentPage(p => p + 1)}
                          className="px-3 py-1.5 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-50 disabled:cursor-not-allowed border-l border-zinc-200 dark:border-zinc-700 cursor-pointer"
                         material="tinted" tint={0.5}>
                          পরবর্তী
                        </GlassButton>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Bottom Summary Bar */}
                <div className="bg-zinc-50 dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl px-4 py-3 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs sm:text-sm font-semibold text-zinc-800 dark:text-zinc-200">
                  <BarChart3 className="w-4 h-4 text-[#104b98] dark:text-sky-400 shrink-0" strokeWidth={1.5} />
                  <span>
                    মোট অর্ডার: <strong className="tabular-nums">{toBengaliNumber(reportTotals.count)}</strong>
                  </span>
                  <span className="text-zinc-300 dark:text-zinc-700">|</span>
                  <span>
                    সফল বিক্রয় (ডেলিভার্ড): <strong className="text-[#104b98] dark:text-sky-400 tabular-nums">{toBengaliNumber(reportTotals.deliveredSelling.toLocaleString('en-US'))}৳</strong>
                  </span>
                  <span className="text-zinc-300 dark:text-zinc-700">|</span>
                  <span>
                    অর্জিত প্রফিট: <strong className="text-emerald-700 dark:text-emerald-400 tabular-nums">{toBengaliNumber(reportTotals.deliveredProfit.toLocaleString('en-US'))}৳</strong>
                  </span>
                  {(reportTotals.totalReturned > 0 || reportTotals.totalCancelled > 0) && (
                    <>
                      <span className="text-zinc-300 dark:text-zinc-700">|</span>
                      <span className="text-rose-700 dark:text-rose-400">
                        রিটার্ন/ক্যানসেল: <strong className="tabular-nums">{toBengaliNumber(reportTotals.totalReturned + reportTotals.totalCancelled)}টি (প্রফিট ০৳)</strong>
                      </span>
                    </>
                  )}
                </div>
              </div>
            ) : currentTab === 'sales' ? (
              /* ===================================================================== */
              /* VIEW 2: DEDICATED SALES DASHBOARD                                     */
              /* ===================================================================== */
              <div className="space-y-3.5 sm:space-y-4">
                {/* Date Filter Card */}
                <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-3.5 sm:p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <div className="w-7 h-7 rounded-[8px] bg-[#104b98] text-white flex items-center justify-center shrink-0">
                        <TrendingUp className="w-4 h-4" strokeWidth={1.5} />
                      </div>
                      <h2 className="text-sm sm:text-base font-bold text-zinc-900 dark:text-white">
                        সেলস &amp; প্রফিট ড্যাশবোর্ড
                      </h2>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <GlassButton
                        type="button"
                        onClick={() => handleQuickSalesFilter('all')}
                        className={`px-2.5 py-1 text-[11px] sm:text-xs font-semibold rounded-[8px] border transition-colors cursor-pointer ${
                          salesActivePeriod === 'all' && !salesAppliedFilters.fromDate && !salesAppliedFilters.toDate
                            ? 'bg-[#c2410c] text-white border-[#c2410c]'
                            : 'bg-zinc-50 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                        }`}
                       material="tinted" tint={0.5}>
                        সকল সময়
                      </GlassButton>
                      <GlassButton
                        type="button"
                        onClick={() => handleQuickSalesFilter('today')}
                        className={`px-2.5 py-1 text-[11px] sm:text-xs font-semibold rounded-[8px] border transition-colors cursor-pointer ${
                          salesActivePeriod === 'today'
                            ? 'bg-[#c2410c] text-white border-[#c2410c]'
                            : 'bg-zinc-50 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                        }`}
                       material="tinted" tint={0.5}>
                        আজ
                      </GlassButton>
                      <GlassButton
                        type="button"
                        onClick={() => handleQuickSalesFilter('7days')}
                        className={`px-2.5 py-1 text-[11px] sm:text-xs font-semibold rounded-[8px] border transition-colors cursor-pointer ${
                          salesActivePeriod === '7days'
                            ? 'bg-[#c2410c] text-white border-[#c2410c]'
                            : 'bg-zinc-50 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                        }`}
                       material="tinted" tint={0.5}>
                        গত ৭ দিন
                      </GlassButton>
                      <GlassButton
                        type="button"
                        onClick={() => handleQuickSalesFilter('month')}
                        className={`px-2.5 py-1 text-[11px] sm:text-xs font-semibold rounded-[8px] border transition-colors cursor-pointer ${
                          salesActivePeriod === 'month'
                            ? 'bg-[#c2410c] text-white border-[#c2410c]'
                            : 'bg-zinc-50 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                        }`}
                       material="tinted" tint={0.5}>
                        এই মাস
                      </GlassButton>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="date"
                      value={salesFromDate}
                      onChange={(e) => setSalesFromDate(e.target.value)}
                      className="flex-1 min-w-[130px] h-9 px-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs sm:text-sm text-zinc-900 dark:text-zinc-100 focus:outline-hidden focus:border-[#c2410c]"
                    />
                    <input
                      type="date"
                      value={salesToDate}
                      onChange={(e) => setSalesToDate(e.target.value)}
                      className="flex-1 min-w-[130px] h-9 px-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs sm:text-sm text-zinc-900 dark:text-zinc-100 focus:outline-hidden focus:border-[#c2410c]"
                    />
                    <GlassButton
                      type="button"
                      onClick={handleApplySalesFilters}
                      className="h-9 px-4 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] shrink-0 inline-flex items-center gap-1.5 text-xs font-bold cursor-pointer transition-colors"
                      title="খুঁজুন"
                     material="tinted" tint={0.5}>
                      <Search className="w-3.5 h-3.5" strokeWidth={1.5} />
                      <span>ফিল্টার</span>
                    </GlassButton>
                    {(salesAppliedFilters.fromDate || salesAppliedFilters.toDate) && (
                      <GlassButton
                        type="button"
                        onClick={handleResetSalesFilters}
                        className="h-9 px-3 bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 rounded-[10px] text-xs font-semibold hover:bg-zinc-200 dark:hover:bg-zinc-700 cursor-pointer"
                       material="tinted" tint={0.5}>
                        রিসেট
                      </GlassButton>
                    )}
                  </div>
                </div>

                {/* 5 Status Summary Cards */}
                <div className="space-y-2.5">
                  {/* 1. TOTAL ORDER */}
                  <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-3.5 sm:p-4 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3.5">
                      <div className="w-10 h-10 rounded-[10px] bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-center justify-center shrink-0">
                        <Package className="w-5 h-5 text-[#104b98] dark:text-sky-400" strokeWidth={1.5} />
                      </div>
                      <div>
                        <h4 className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-white">
                          মোট অর্ডার (Total Order)
                        </h4>
                        <p className="text-[11px] sm:text-xs text-zinc-600 dark:text-zinc-400 font-medium mt-0.5 tabular-nums">
                          পরিমাণ: {toBengaliNumber(salesDashboardStats.totalQty)} পিস · অর্জিত প্রফিট: <span className="text-emerald-700 dark:text-emerald-400 font-bold">৳{toBengaliNumber(salesDashboardStats.totalProfit)}</span>
                          {(salesDashboardStats.pendingProfit + salesDashboardStats.processingProfit) > 0 && (
                            <span className="text-zinc-500"> · সম্ভাব্য: ৳{toBengaliNumber(salesDashboardStats.pendingProfit + salesDashboardStats.processingProfit)}</span>
                          )}
                        </p>
                      </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-md bg-[#104b98] text-white text-xs sm:text-sm font-bold tabular-nums">
                      {formatBnCount(salesDashboardStats.totalOrderCount)}
                    </span>
                  </div>

                  {/* 2. PENDING */}
                  <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-3.5 sm:p-4 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3.5">
                      <div className="w-10 h-10 rounded-[10px] bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-900/50 text-[#c2410c] dark:text-orange-400 flex items-center justify-center shrink-0">
                        <Clock className="w-5 h-5" strokeWidth={1.5} />
                      </div>
                      <div>
                        <h4 className="text-xs sm:text-sm font-bold text-[#c2410c] dark:text-orange-300">
                          পেন্ডিং অর্ডার (Pending)
                        </h4>
                        <p className="text-[11px] sm:text-xs text-zinc-600 dark:text-zinc-400 font-medium mt-0.5 tabular-nums">
                          পরিমাণ: {toBengaliNumber(salesDashboardStats.pendingQty)} পিস · সম্ভাব্য প্রফিট: ৳{toBengaliNumber(salesDashboardStats.pendingProfit)}
                        </p>
                      </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-md bg-[#c2410c] text-white text-xs sm:text-sm font-bold tabular-nums">
                      {formatBnCount(salesDashboardStats.pendingCount)}
                    </span>
                  </div>

                  {/* 3. PROCESSING & SHIPPED */}
                  <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-3.5 sm:p-4 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3.5">
                      <div className="w-10 h-10 rounded-[10px] bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-900/50 text-[#104b98] dark:text-sky-400 flex items-center justify-center shrink-0">
                        <Truck className="w-5 h-5" strokeWidth={1.5} />
                      </div>
                      <div>
                        <h4 className="text-xs sm:text-sm font-bold text-[#104b98] dark:text-sky-300">
                          প্রসেসিং ও শিপড (Processing)
                        </h4>
                        <p className="text-[11px] sm:text-xs text-zinc-600 dark:text-zinc-400 font-medium mt-0.5 tabular-nums">
                          পরিমাণ: {toBengaliNumber(salesDashboardStats.processingQty)} পিস · সম্ভাব্য প্রফিট: ৳{toBengaliNumber(salesDashboardStats.processingProfit)}
                        </p>
                      </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-md bg-[#104b98] text-white text-xs sm:text-sm font-bold tabular-nums">
                      {formatBnCount(salesDashboardStats.processingCount)}
                    </span>
                  </div>

                  {/* 4. DELIVERED */}
                  <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-3.5 sm:p-4 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3.5">
                      <div className="w-10 h-10 rounded-[10px] bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                        <CheckCircle2 className="w-5 h-5" strokeWidth={1.5} />
                      </div>
                      <div>
                        <h4 className="text-xs sm:text-sm font-bold text-emerald-800 dark:text-emerald-300">
                          কমপ্লিট / ডেলিভারড (Delivered)
                        </h4>
                        <p className="text-[11px] sm:text-xs text-zinc-600 dark:text-zinc-400 font-medium mt-0.5 tabular-nums">
                          পরিমাণ: {toBengaliNumber(salesDashboardStats.deliveredQty)} পিস · অর্জিত প্রফিট: <span className="text-emerald-700 dark:text-emerald-400 font-bold">৳{toBengaliNumber(salesDashboardStats.deliveredProfit)}</span>
                        </p>
                      </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-md bg-emerald-700 text-white text-xs sm:text-sm font-bold tabular-nums">
                      {formatBnCount(salesDashboardStats.deliveredCount)}
                    </span>
                  </div>

                  {/* 5. RETURNED / CANCELLED */}
                  <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-3.5 sm:p-4 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3.5">
                      <div className="w-10 h-10 rounded-[10px] bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 text-rose-700 dark:text-rose-400 flex items-center justify-center shrink-0">
                        <RotateCcw className="w-5 h-5" strokeWidth={1.5} />
                      </div>
                      <div>
                        <h4 className="text-xs sm:text-sm font-bold text-rose-700 dark:text-rose-300">
                          ক্যানসেল ও রিটার্ন (Returned / Cancelled)
                        </h4>
                        <p className="text-[11px] sm:text-xs text-zinc-600 dark:text-zinc-400 font-medium mt-0.5 tabular-nums">
                          পরিমাণ: {toBengaliNumber(salesDashboardStats.returnedQty)} পিস · ডেলিভারি চার্জ: ৳{toBengaliNumber(salesDashboardStats.returnedCharge)}
                        </p>
                      </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-md bg-rose-700 text-white text-xs sm:text-sm font-bold tabular-nums">
                      {formatBnCount(salesDashboardStats.returnedCount)}
                    </span>
                  </div>
                </div>

                {/* Delivered Orders Profit List */}
                {salesDeliveredRecords.length > 0 && (
                  <div className="space-y-2.5 pt-1">
                    <div className="flex items-center justify-between px-1">
                      <h3 className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-zinc-200">
                        সফল ডেলিভারি ও প্রফিট বিবরণী ({toBengaliNumber(salesDeliveredRecords.length)} টি)
                      </h3>
                    </div>
                    {salesDeliveredRecords.map(rec => (
                      <div
                        key={rec.id}
                        className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl px-3.5 py-3 sm:px-4 sm:py-3.5 flex items-center justify-between gap-3 hover:border-zinc-300 dark:hover:border-zinc-700 transition-colors"
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-[8px] overflow-hidden bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-center justify-center shrink-0">
                            {rec.productImage ? (
                              <img
                                src={getThumbnailProductImageUrl(rec.productImage, 200)}
                                alt={rec.productName}
                                width={56}
                                height={56}
                                loading="lazy"
                                decoding="async"
                                className="w-full h-full object-cover"
                                referrerPolicy="no-referrer"
                                onError={handleHdImageError}
                              />
                            ) : (
                              <Package className="w-5 h-5 text-zinc-400" strokeWidth={1.5} />
                            )}
                          </div>
                          <div className="min-w-0 space-y-0.5">
                            <p className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-white truncate tabular-nums">
                              অর্ডার: {rec.date} <span className="text-[11px] font-mono text-zinc-400 ml-1">#{rec.orderNumber}</span>
                            </p>
                            <p className="text-xs text-zinc-600 dark:text-zinc-400 truncate">
                              {rec.customerName} · {toBengaliNumber(rec.pieces)} পিস
                            </p>
                            <div className="pt-0.5 flex items-center gap-2">
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-semibold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60">
                                <CheckCircle2 className="w-3 h-3" strokeWidth={1.5} /> Delivered
                              </span>
                              <GlassButton
                                type="button"
                                onClick={() => {
                                  setActiveInvoiceOrder(rec.rawOrder);
                                  setSearchParams(params => {
                                    const next = new URLSearchParams(params);
                                    next.set('openInvoice', rec.orderNumber);
                                    return next;
                                  });
                                }}
                                className="px-2 py-0.5 rounded-[8px] border border-zinc-300 dark:border-zinc-700 text-[#104b98] dark:text-sky-400 hover:bg-[#104b98] hover:text-white hover:border-[#104b98] text-[11px] font-semibold transition-colors cursor-pointer"
                               tint={0.5}>
                                বিস্তারিত »
                              </GlassButton>
                            </div>
                          </div>
                        </div>

                        <div className="shrink-0 text-right border-l border-zinc-200 dark:border-zinc-800 pl-3 space-y-0.5 text-xs tabular-nums">
                          <p className="text-zinc-600 dark:text-zinc-300">
                            ক্রয়: <span className="text-emerald-700 dark:text-emerald-400 font-bold">{toBengaliNumber(rec.wholesale)}</span>
                          </p>
                          <p className="text-zinc-600 dark:text-zinc-300">
                            বিক্রয়: <span className="text-zinc-900 dark:text-white font-bold">{toBengaliNumber(rec.selling)}</span>
                          </p>
                          <p className="text-zinc-600 dark:text-zinc-300">
                            প্রফিট: <span className="text-rose-700 dark:text-rose-400 font-bold">{toBengaliNumber(rec.profit)}</span>
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Bottom Summary Bar */}
                <div className="bg-zinc-50 dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl px-4 py-3 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs sm:text-sm font-semibold text-zinc-800 dark:text-zinc-200">
                  <TrendingUp className="w-4 h-4 text-[#104b98] dark:text-sky-400 shrink-0" strokeWidth={1.5} />
                  <span>
                    সফল ডেলিভারি: <strong className="tabular-nums">{toBengaliNumber(salesTotals.count)}</strong>
                  </span>
                  <span className="text-zinc-300 dark:text-zinc-700">|</span>
                  <span>
                    মোট বিক্রয়: <strong className="text-[#104b98] dark:text-sky-400 tabular-nums">{toBengaliNumber(salesTotals.totalSelling.toLocaleString('en-US'))}৳</strong>
                  </span>
                  <span className="text-zinc-300 dark:text-zinc-700">|</span>
                  <span>
                    অর্জিত প্রফিট: <strong className="text-rose-700 dark:text-rose-400 tabular-nums">{toBengaliNumber(salesTotals.totalProfit.toLocaleString('en-US'))}৳</strong>
                  </span>
                </div>
              </div>
            ) : (
              /* ===================================================================== */
              /* VIEW 3 & 4: ORDER LIST & ACTIVE ORDERS (MATCHING REFERENCE DESIGN)    */
              /* ===================================================================== */
              <div className="space-y-3.5 sm:space-y-4">
                
                {/* 2. Status Filter Card ("অর্ডার স্ট্যাটাস অনুযায়ী দেখুন") */}
                <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-3 sm:p-4">
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <div className="flex items-center gap-2">
                      <div className="w-7 h-7 rounded-[8px] bg-[#104b98] text-white flex items-center justify-center shrink-0">
                        <ClipboardList className="w-4 h-4" strokeWidth={1.5} />
                      </div>
                      <h2 className="text-xs sm:text-sm md:text-[15px] font-bold text-zinc-900 dark:text-white">
                        {currentTab === 'active' ? 'অ্যাক্টিভ অর্ডার স্ট্যাটাস অনুযায়ী দেখুন' : 'অর্ডার স্ট্যাটাস অনুযায়ী দেখুন'}
                      </h2>
                    </div>

                    {(currentTab === 'active' ? activeSubFilter !== 'all' : filterParam !== 'all') && (
                      <GlassButton
                        type="button"
                        onClick={() => {
                          if (currentTab === 'active') {
                            updateActiveSubFilter('all');
                          } else {
                            setSearchParams(params => {
                              const next = new URLSearchParams(params);
                              next.delete('status');
                              next.delete('filter');
                              return next;
                            });
                          }
                        }}
                        className="text-[11px] sm:text-xs font-semibold text-[#c2410c] dark:text-orange-400 hover:underline cursor-pointer shrink-0"
                       tint={0.5}>
                        সব দেখুন
                      </GlassButton>
                    )}
                  </div>

                  {currentTab === 'active' ? (
                    /* Active Orders 4-Card Status Grid */
                    <div
                      role="radiogroup"
                      aria-label="অ্যাক্টিভ অর্ডার স্ট্যাটাস ফিল্টার"
                      className="grid grid-cols-4 gap-1.5 sm:gap-2"
                    >
                      <GlassButton
                        type="button"
                        role="radio"
                        aria-checked={activeSubFilter === 'all'}
                        onClick={() => updateActiveSubFilter('all')}
                        className={`flex flex-col items-center justify-center gap-1 py-2.5 px-1 rounded-[10px] border transition-colors cursor-pointer ${
                          activeSubFilter === 'all'
                            ? 'bg-[#c2410c] border-[#c2410c] text-white'
                            : 'bg-zinc-50 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700 text-zinc-900 dark:text-zinc-100'
                        }`}
                       material="tinted" tint={0.5}>
                        <div
                          className={`w-7 h-7 sm:w-8 sm:h-8 rounded-[8px] flex items-center justify-center shrink-0 transition-colors ${
                            activeSubFilter === 'all'
                              ? 'bg-white/20 text-white'
                              : 'bg-[#c2410c]/10 text-[#c2410c] dark:text-orange-400'
                          }`}
                        >
                          <Zap className="w-4 h-4" strokeWidth={1.5} />
                        </div>
                        <span className={`text-[10.5px] sm:text-xs font-semibold whitespace-nowrap ${
                          activeSubFilter === 'all' ? 'text-white' : 'text-zinc-800 dark:text-zinc-200'
                        }`}>
                          সব অ্যাক্টিভ
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] sm:text-xs font-bold tabular-nums leading-tight transition-colors ${
                            activeSubFilter === 'all'
                              ? 'bg-white text-[#c2410c]'
                              : 'bg-[#c2410c] text-white'
                          }`}
                        >
                          {formatBnCount(statusCounts.active)}
                        </span>
                      </GlassButton>

                      <GlassButton
                        type="button"
                        role="radio"
                        aria-checked={activeSubFilter === 'pending'}
                        onClick={() => updateActiveSubFilter(activeSubFilter === 'pending' ? 'all' : 'pending')}
                        className={`flex flex-col items-center justify-center gap-1 py-2.5 px-1 rounded-[10px] border transition-colors cursor-pointer ${
                          activeSubFilter === 'pending'
                            ? 'bg-[#c2410c] border-[#c2410c] text-white'
                            : 'bg-zinc-50 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700 text-zinc-900 dark:text-zinc-100'
                        }`}
                       material="tinted" tint={0.5}>
                        <div
                          className={`w-7 h-7 sm:w-8 sm:h-8 rounded-[8px] flex items-center justify-center shrink-0 transition-colors ${
                            activeSubFilter === 'pending'
                              ? 'bg-white/20 text-white'
                              : 'bg-amber-500/15 text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          <Clock className="w-4 h-4" strokeWidth={1.5} />
                        </div>
                        <span className={`text-[10.5px] sm:text-xs font-semibold whitespace-nowrap ${
                          activeSubFilter === 'pending' ? 'text-white' : 'text-amber-700 dark:text-amber-400'
                        }`}>
                          পেন্ডিং
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] sm:text-xs font-bold tabular-nums leading-tight transition-colors ${
                            activeSubFilter === 'pending'
                              ? 'bg-white text-[#c2410c]'
                              : 'bg-amber-600 text-white'
                          }`}
                        >
                          {formatBnCount(statusCounts.pending)}
                        </span>
                      </GlassButton>

                      <GlassButton
                        type="button"
                        role="radio"
                        aria-checked={activeSubFilter === 'processing'}
                        onClick={() => updateActiveSubFilter(activeSubFilter === 'processing' ? 'all' : 'processing')}
                        className={`flex flex-col items-center justify-center gap-1 py-2.5 px-1 rounded-[10px] border transition-colors cursor-pointer ${
                          activeSubFilter === 'processing'
                            ? 'bg-[#104b98] border-[#104b98] text-white'
                            : 'bg-zinc-50 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700 text-zinc-900 dark:text-zinc-100'
                        }`}
                       material="tinted" tint={0.5}>
                        <div
                          className={`w-7 h-7 sm:w-8 sm:h-8 rounded-[8px] flex items-center justify-center shrink-0 transition-colors ${
                            activeSubFilter === 'processing'
                              ? 'bg-white/20 text-white'
                              : 'bg-[#104b98]/10 text-[#104b98] dark:text-sky-400'
                          }`}
                        >
                          <Settings className="w-4 h-4" strokeWidth={1.5} />
                        </div>
                        <span className={`text-[10.5px] sm:text-xs font-semibold whitespace-nowrap ${
                          activeSubFilter === 'processing' ? 'text-white' : 'text-[#104b98] dark:text-sky-400'
                        }`}>
                          প্রসেসিং
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] sm:text-xs font-bold tabular-nums leading-tight transition-colors ${
                            activeSubFilter === 'processing'
                              ? 'bg-white text-[#104b98]'
                              : 'bg-[#104b98] text-white'
                          }`}
                        >
                          {formatBnCount(statusCounts.processing)}
                        </span>
                      </GlassButton>

                      <GlassButton
                        type="button"
                        role="radio"
                        aria-checked={activeSubFilter === 'shipped'}
                        onClick={() => updateActiveSubFilter(activeSubFilter === 'shipped' ? 'all' : 'shipped')}
                        className={`flex flex-col items-center justify-center gap-1 py-2.5 px-1 rounded-[10px] border transition-colors cursor-pointer ${
                          activeSubFilter === 'shipped'
                            ? 'bg-emerald-700 border-emerald-700 text-white'
                            : 'bg-zinc-50 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700 text-zinc-900 dark:text-zinc-100'
                        }`}
                       material="tinted" tint={0.5}>
                        <div
                          className={`w-7 h-7 sm:w-8 sm:h-8 rounded-[8px] flex items-center justify-center shrink-0 transition-colors ${
                            activeSubFilter === 'shipped'
                              ? 'bg-white/20 text-white'
                              : 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-400'
                          }`}
                        >
                          <Truck className="w-4 h-4" strokeWidth={1.5} />
                        </div>
                        <span className={`text-[10.5px] sm:text-xs font-semibold whitespace-nowrap ${
                          activeSubFilter === 'shipped' ? 'text-white' : 'text-cyan-700 dark:text-cyan-400'
                        }`}>
                          শিপড
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] sm:text-xs font-bold tabular-nums leading-tight transition-colors ${
                            activeSubFilter === 'shipped'
                              ? 'bg-white text-emerald-700'
                              : 'bg-cyan-700 text-white'
                          }`}
                        >
                          {formatBnCount(statusCounts.shipped)}
                        </span>
                      </GlassButton>
                    </div>
                  ) : (
                    /* Order List 6-Card Status Grid */
                    <div className="grid grid-cols-6 gap-1 min-[400px]:gap-1.5 sm:gap-2">
                      {/* 1. পেন্ডিং */}
                      <GlassButton
                        type="button"
                        onClick={() => {
                          setSearchParams(params => {
                            const next = new URLSearchParams(params);
                            next.set('tab', 'list');
                            next.delete('sub');
                            if (filterParam === 'pending') {
                              next.delete('status');
                              next.delete('filter');
                            } else {
                              next.set('status', 'pending');
                            }
                            return next;
                          });
                        }}
                        className={`flex flex-col items-center justify-center gap-1 py-2 sm:py-2.5 px-0.5 sm:px-1 rounded-[10px] border transition-colors cursor-pointer min-w-0 ${
                          filterParam === 'pending'
                            ? 'bg-orange-50 dark:bg-orange-950/40 border-[#c2410c]'
                            : 'bg-zinc-50 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 hover:bg-orange-50/50'
                        }`}
                       material="tinted" tint={0.5}>
                        <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-[8px] bg-[#c2410c] text-white flex items-center justify-center shrink-0">
                          <Clock className="w-3.5 h-3.5 sm:w-4 sm:h-4" strokeWidth={1.5} />
                        </div>
                        <span className="text-[9px] min-[380px]:text-[10px] sm:text-xs font-semibold text-[#c2410c] dark:text-orange-400 whitespace-nowrap truncate max-w-full">
                          পেন্ডিং
                        </span>
                        <span className="px-1.5 sm:px-2 py-0.5 rounded-md bg-[#c2410c] text-white text-[9px] sm:text-[11px] font-bold tabular-nums leading-tight">
                          {formatBnCount(statusCounts.pending)}
                        </span>
                      </GlassButton>

                      {/* 2. প্রসেসিং */}
                      <GlassButton
                        type="button"
                        onClick={() => {
                          setSearchParams(params => {
                            const next = new URLSearchParams(params);
                            next.set('tab', 'list');
                            next.delete('sub');
                            if (filterParam === 'processing') {
                              next.delete('status');
                              next.delete('filter');
                            } else {
                              next.set('status', 'processing');
                            }
                            return next;
                          });
                        }}
                        className={`flex flex-col items-center justify-center gap-1 py-2 sm:py-2.5 px-0.5 sm:px-1 rounded-[10px] border transition-colors cursor-pointer min-w-0 ${
                          filterParam === 'processing'
                            ? 'bg-sky-50 dark:bg-sky-950/40 border-[#104b98]'
                            : 'bg-zinc-50 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 hover:bg-sky-50/50'
                        }`}
                       material="tinted" tint={0.5}>
                        <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-[8px] bg-[#104b98]/10 text-[#104b98] dark:text-sky-400 flex items-center justify-center shrink-0">
                          <Settings className="w-3.5 h-3.5 sm:w-4 sm:h-4" strokeWidth={1.5} />
                        </div>
                        <span className="text-[9px] min-[380px]:text-[10px] sm:text-xs font-semibold text-[#104b98] dark:text-sky-400 whitespace-nowrap truncate max-w-full">
                          প্রসেসিং
                        </span>
                        <span className="px-1.5 sm:px-2 py-0.5 rounded-md bg-[#104b98] text-white text-[9px] sm:text-[11px] font-bold tabular-nums leading-tight">
                          {formatBnCount(statusCounts.processing)}
                        </span>
                      </GlassButton>

                      {/* 3. শিপিং */}
                      <GlassButton
                        type="button"
                        onClick={() => {
                          setSearchParams(params => {
                            const next = new URLSearchParams(params);
                            next.set('tab', 'list');
                            next.delete('sub');
                            if (filterParam === 'shipped') {
                              next.delete('status');
                              next.delete('filter');
                            } else {
                              next.set('status', 'shipped');
                            }
                            return next;
                          });
                        }}
                        className={`flex flex-col items-center justify-center gap-1 py-2 sm:py-2.5 px-0.5 sm:px-1 rounded-[10px] border transition-colors cursor-pointer min-w-0 ${
                          filterParam === 'shipped'
                            ? 'bg-cyan-50 dark:bg-cyan-950/40 border-cyan-700'
                            : 'bg-zinc-50 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 hover:bg-cyan-50/50'
                        }`}
                       material="tinted" tint={0.5}>
                        <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-[8px] bg-cyan-700/15 text-cyan-700 dark:text-cyan-400 flex items-center justify-center shrink-0">
                          <Truck className="w-3.5 h-3.5 sm:w-4 sm:h-4" strokeWidth={1.5} />
                        </div>
                        <span className="text-[9px] min-[380px]:text-[10px] sm:text-xs font-semibold text-cyan-700 dark:text-cyan-400 whitespace-nowrap truncate max-w-full">
                          শিপিং
                        </span>
                        <span className="px-1.5 sm:px-2 py-0.5 rounded-md bg-cyan-700 text-white text-[9px] sm:text-[11px] font-bold tabular-nums leading-tight">
                          {formatBnCount(statusCounts.shipped)}
                        </span>
                      </GlassButton>

                      {/* 4. কমপ্লিট */}
                      <GlassButton
                        type="button"
                        onClick={() => {
                          setSearchParams(params => {
                            const next = new URLSearchParams(params);
                            next.set('tab', 'list');
                            next.delete('sub');
                            if (filterParam === 'delivered' || filterParam === 'complete') {
                              next.delete('status');
                              next.delete('filter');
                            } else {
                              next.set('status', 'delivered');
                            }
                            return next;
                          });
                        }}
                        className={`flex flex-col items-center justify-center gap-1 py-2 sm:py-2.5 px-0.5 sm:px-1 rounded-[10px] border transition-colors cursor-pointer min-w-0 ${
                          filterParam === 'delivered' || filterParam === 'complete'
                            ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-700'
                            : 'bg-zinc-50 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 hover:bg-emerald-50/50'
                        }`}
                       material="tinted" tint={0.5}>
                        <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-[8px] bg-emerald-700 text-white flex items-center justify-center shrink-0">
                          <Check className="w-3.5 h-3.5 sm:w-4 sm:h-4" strokeWidth={2} />
                        </div>
                        <span className="text-[9px] min-[380px]:text-[10px] sm:text-xs font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap truncate max-w-full">
                          কমপ্লিট
                        </span>
                        <span className="px-1.5 sm:px-2 py-0.5 rounded-md bg-emerald-700 text-white text-[9px] sm:text-[11px] font-bold tabular-nums leading-tight">
                          {formatBnCount(statusCounts.delivered)}
                        </span>
                      </GlassButton>

                      {/* 5. ক্যানসেল */}
                      <GlassButton
                        type="button"
                        onClick={() => {
                          setSearchParams(params => {
                            const next = new URLSearchParams(params);
                            next.set('tab', 'list');
                            next.delete('sub');
                            if (filterParam === 'cancelled' || filterParam === 'canceled') {
                              next.delete('status');
                              next.delete('filter');
                            } else {
                              next.set('status', 'cancelled');
                            }
                            return next;
                          });
                        }}
                        className={`flex flex-col items-center justify-center gap-1 py-2 sm:py-2.5 px-0.5 sm:px-1 rounded-[10px] border transition-colors cursor-pointer min-w-0 ${
                          filterParam === 'cancelled' || filterParam === 'canceled'
                            ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-700'
                            : 'bg-zinc-50 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 hover:bg-rose-50/50'
                        }`}
                       material="tinted" tint={0.5}>
                        <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-[8px] bg-rose-700 text-white flex items-center justify-center shrink-0">
                          <X className="w-3.5 h-3.5 sm:w-4 sm:h-4" strokeWidth={2} />
                        </div>
                        <span className="text-[9px] min-[380px]:text-[10px] sm:text-xs font-semibold text-rose-700 dark:text-rose-400 whitespace-nowrap truncate max-w-full">
                          ক্যানসেল
                        </span>
                        <span className="px-1.5 sm:px-2 py-0.5 rounded-md bg-rose-700 text-white text-[9px] sm:text-[11px] font-bold tabular-nums leading-tight">
                          {formatBnCount(statusCounts.cancelled)}
                        </span>
                      </GlassButton>

                      {/* 6. রিটার্ন */}
                      <GlassButton
                        type="button"
                        onClick={() => {
                          setSearchParams(params => {
                            const next = new URLSearchParams(params);
                            next.set('tab', 'list');
                            next.delete('sub');
                            if (filterParam === 'returned') {
                              next.delete('status');
                              next.delete('filter');
                            } else {
                              next.set('status', 'returned');
                            }
                            return next;
                          });
                        }}
                        className={`flex flex-col items-center justify-center gap-1 py-2 sm:py-2.5 px-0.5 sm:px-1 rounded-[10px] border transition-colors cursor-pointer min-w-0 ${
                          filterParam === 'returned'
                            ? 'bg-zinc-200 dark:bg-zinc-800 border-zinc-600'
                            : 'bg-zinc-50 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                        }`}
                       material="tinted" tint={0.5}>
                        <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-[8px] bg-zinc-700/15 text-zinc-700 dark:text-zinc-300 flex items-center justify-center shrink-0">
                          <RotateCcw className="w-3.5 h-3.5 sm:w-4 sm:h-4" strokeWidth={1.5} />
                        </div>
                        <span className="text-[9px] min-[380px]:text-[10px] sm:text-xs font-semibold text-zinc-700 dark:text-zinc-300 whitespace-nowrap truncate max-w-full">
                          রিটার্ন
                        </span>
                        <span className="px-1.5 sm:px-2 py-0.5 rounded-md bg-zinc-700 text-white text-[9px] sm:text-[11px] font-bold tabular-nums leading-tight">
                          {formatBnCount(statusCounts.returned)}
                        </span>
                      </GlassButton>
                    </div>
                  )}
                </div>

                {/* 3. Search Bar + Filter Button */}
                <div className="space-y-2.5">
                  <div className="flex items-center gap-2 sm:gap-2.5">
                    <div className="relative flex-1">
                      <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" strokeWidth={1.5} />
                      <input
                        id="order-catalog-search"
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="অর্ডার নম্বর, গ্রাহক নাম বা ফোন নম্বর দিয়ে খুঁজুন..."
                        className="w-full h-10 sm:h-11 pl-10 pr-8 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs sm:text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-hidden focus:border-[#c2410c]"
                      />
                      {searchQuery && (
                        <GlassButton
                          type="button"
                          onClick={() => setSearchQuery('')}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600 cursor-pointer"
                          aria-label="Clear search"
                         tint={0.5}>
                          <X className="w-3.5 h-3.5" strokeWidth={1.5} />
                        </GlassButton>
                      )}
                    </div>

                    <GlassButton
                      type="button"
                      onClick={() => setShowListFilterPanel(prev => !prev)}
                      className={`h-10 sm:h-11 px-3.5 sm:px-4 rounded-[10px] border font-semibold text-xs sm:text-sm inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 ${
                        showListFilterPanel || hasExtraListFilters
                          ? 'bg-[#c2410c] text-white border-[#c2410c]'
                          : 'bg-white dark:bg-[#111113] text-zinc-800 dark:text-zinc-100 border-zinc-200 dark:border-zinc-800 hover:border-[#c2410c]'
                      }`}
                     material="tinted" tint={0.5}>
                      <Filter className="w-3.5 h-3.5 sm:w-4 sm:h-4" strokeWidth={1.5} />
                      <span>ফিল্টার</span>
                    </GlassButton>
                  </div>

                  {/* Expandable Filter Panel */}
                  {showListFilterPanel && (
                    <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-3.5 sm:p-4 space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 text-xs">
                        <div>
                          <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">পেমেন্ট অবস্থা</label>
                          <select
                            value={listPaymentFilter}
                            onChange={(e) => setListPaymentFilter(e.target.value as any)}
                            className="w-full h-9 px-2.5 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs focus:outline-hidden focus:border-[#c2410c]"
                          >
                            <option value="all">সকল পেমেন্ট</option>
                            <option value="paid">সম্পূর্ণ পেইড</option>
                            <option value="advance">অগ্রিম ডেলিভারি চার্জ পেইড</option>
                            <option value="pending">পেমেন্ট পেন্ডিং (COD)</option>
                          </select>
                        </div>

                        <div>
                          <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">সাজান (Sort)</label>
                          <select
                            value={listSortBy}
                            onChange={(e) => setListSortBy(e.target.value as any)}
                            className="w-full h-9 px-2.5 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs focus:outline-hidden focus:border-[#c2410c]"
                          >
                            <option value="newest">সর্বশেষ অর্ডার আগে</option>
                            <option value="oldest">পুরাতন অর্ডার আগে</option>
                            <option value="highest_profit">সর্বোচ্চ প্রফিট</option>
                          </select>
                        </div>

                        <div>
                          <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">শুরুর তারিখ</label>
                          <input
                            type="date"
                            value={listDateFrom}
                            onChange={(e) => setListDateFrom(e.target.value)}
                            className="w-full h-9 px-2.5 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs focus:outline-hidden focus:border-[#c2410c]"
                          />
                        </div>

                        <div>
                          <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">শেষ তারিখ</label>
                          <input
                            type="date"
                            value={listDateTo}
                            onChange={(e) => setListDateTo(e.target.value)}
                            className="w-full h-9 px-2.5 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs focus:outline-hidden focus:border-[#c2410c]"
                          />
                        </div>
                      </div>

                      {hasExtraListFilters && (
                        <div className="flex justify-end">
                          <GlassButton
                            type="button"
                            onClick={() => {
                              setListPaymentFilter('all');
                              setListDateFrom('');
                              setListDateTo('');
                              setListSortBy('newest');
                            }}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 dark:text-rose-400 hover:underline cursor-pointer"
                           tint={0.5}>
                            <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.5} />
                            <span>সব ফিল্টার রিসেট করুন</span>
                          </GlassButton>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Order Completed Highlight Card */}
                {currentTab === 'list' &&
                  !loadingOrders &&
                  statusCounts.delivered > 0 &&
                  !dismissedCompletedCard &&
                  filterParam !== 'cancelled' &&
                  filterParam !== 'returned' && (
                    <div className="bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200 dark:border-emerald-900/50 rounded-xl p-3.5 sm:p-4">
                      <div className="flex items-start gap-3">
                        <div className="shrink-0 mt-0.5">
                          <CheckCircle2 className="w-5 h-5 text-emerald-700 dark:text-emerald-400" strokeWidth={1.5} />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs sm:text-sm font-bold text-emerald-900 dark:text-emerald-300">
                            Order completed · {toBengaliNumber(statusCounts.delivered)}টি ডেলিভারি সম্পন্ন
                          </p>
                          <p className="mt-1 text-xs text-emerald-800 dark:text-emerald-200/90 leading-relaxed">
                            আপনার সফলভাবে ডেলিভারিকৃত অর্ডারগুলোর বিস্তারিত ও প্রফিট হিস্টরি সহজেই দেখে নিতে পারেন।
                          </p>
                          <div className="mt-2.5 flex flex-wrap items-center gap-2">
                            <GlassButton
                              type="button"
                              onClick={() => {
                                setSearchParams((params) => {
                                  const next = new URLSearchParams(params);
                                  next.set('tab', 'list');
                                  next.set('status', 'delivered');
                                  next.delete('sub');
                                  return next;
                                });
                              }}
                              className="px-3 py-1.5 rounded-[8px] bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors"
                             material="tinted" tint={0.5}>
                              View status
                            </GlassButton>
                            <GlassButton
                              type="button"
                              onClick={() => setDismissedCompletedCard(true)}
                              className="px-3 py-1.5 rounded-[8px] bg-white dark:bg-zinc-900 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-xs font-semibold cursor-pointer whitespace-nowrap hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition-colors"
                             material="tinted" tint={0.5}>
                              Dismiss
                            </GlassButton>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                {/* 4. Order Cards List (100% Real-time Database-Driven) */}
                {loadingOrders ? (
                  <div className="space-y-3">
                    {Array.from({ length: 4 }).map((_, idx) => (
                      <div
                        key={`order-skel-${idx}`}
                        className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-3.5 sm:p-4 flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3 flex-1">
                          <div className="w-16 h-16 rounded-[8px] bg-zinc-200 dark:bg-zinc-800 shrink-0" />
                          <div className="space-y-2 flex-1">
                            <div className="h-3.5 w-36 bg-zinc-200 dark:bg-zinc-800 rounded" />
                            <div className="h-3 w-24 bg-zinc-200 dark:bg-zinc-800 rounded" />
                            <div className="h-5 w-28 bg-zinc-200 dark:bg-zinc-800 rounded-md" />
                          </div>
                        </div>
                        <div className="space-y-1.5 text-right shrink-0">
                          <div className="h-3 w-16 bg-zinc-200 dark:bg-zinc-800 rounded" />
                          <div className="h-3 w-16 bg-zinc-200 dark:bg-zinc-800 rounded" />
                          <div className="h-3 w-16 bg-zinc-200 dark:bg-zinc-800 rounded" />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : filteredOrders.length === 0 ? (
                  <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-10 text-center">
                    <div className="w-12 h-12 rounded-xl bg-zinc-100 dark:bg-zinc-900 text-[#104b98] dark:text-sky-400 flex items-center justify-center mx-auto mb-3 border border-zinc-200 dark:border-zinc-800">
                      <Package className="w-6 h-6" strokeWidth={1.5} />
                    </div>
                    <p className="text-sm font-bold text-zinc-900 dark:text-zinc-100">কোন অর্ডার পাওয়া যায়নি</p>
                    <p className="text-xs text-zinc-500 mt-1">আপনার কার্ট থেকে নতুন অর্ডার যুক্ত করুন অথবা ফিল্টার পরিবর্তন করুন</p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {filteredOrders.map((order) => {
                      const {
                        wholesale: buyAmount,
                        selling: sellAmount,
                        earnedProfit,
                        potentialProfit,
                        isProfitEarned,
                        isCancelledOrReturned,
                      } = computeOrderProfitMetrics(order);
                      const cardProfit = isProfitEarned
                        ? earnedProfit
                        : isCancelledOrReturned
                        ? 0
                        : potentialProfit;

                      const openOrderInvoice = () => {
                        setActiveInvoiceOrder(order);
                        setSearchParams(params => {
                          const next = new URLSearchParams(params);
                          next.set('openInvoice', order.orderNumber);
                          return next;
                        });
                      };

                      return (
                        <div
                          key={order.id}
                          className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700 rounded-xl px-3 py-3 sm:px-4 sm:py-3.5 flex items-center justify-between gap-2.5 sm:gap-4 transition-colors"
                        >
                          {/* 1. Left Product Thumbnail */}
                          <div
                            onClick={openOrderInvoice}
                            className="w-16 h-16 sm:w-[74px] sm:h-[74px] rounded-[8px] overflow-hidden bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-center justify-center shrink-0 cursor-pointer"
                          >
                            {order.productImage ? (
                              <img
                                src={getThumbnailProductImageUrl(order.productImage, 200)}
                                alt={order.productName}
                                width={74}
                                height={74}
                                loading="lazy"
                                decoding="async"
                                className="w-full h-full object-cover"
                                referrerPolicy="no-referrer"
                                onError={handleHdImageError}
                              />
                            ) : (
                              <Package className="w-6 h-6 text-zinc-400" strokeWidth={1.5} />
                            )}
                          </div>

                          {/* 2. Middle Content */}
                          <div className="flex-1 min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              <p className="text-xs sm:text-[14px] font-bold text-zinc-900 dark:text-white leading-snug tabular-nums">
                                অর্ডার: {formatOrderDateBengaliYMD(order.rawCreatedAt || order.createdAt)}
                              </p>
                              <span className="hidden sm:inline-block text-[11px] font-mono text-zinc-400 dark:text-zinc-500">
                                #{order.orderNumber}
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-x-2 text-xs sm:text-[13px] text-zinc-600 dark:text-zinc-300 leading-snug">
                              <span className="truncate font-medium">{order.customerName}</span>
                              <span className="hidden md:inline text-zinc-300 dark:text-zinc-600">·</span>
                              <span className="hidden md:inline text-zinc-500 dark:text-zinc-400 tabular-nums">{order.customerPhone}</span>
                              {(order.district || order.thana) && (
                                <>
                                  <span className="hidden lg:inline text-zinc-300 dark:text-zinc-600">·</span>
                                  <span className="hidden lg:inline text-zinc-500 dark:text-zinc-400 truncate">
                                    {order.district || order.thana}
                                  </span>
                                </>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 pt-0.5">
                              {getCatalogStatusLabel(order.status)}
                              <GlassButton
                                type="button"
                                onClick={openOrderInvoice}
                                className="px-2.5 py-0.5 bg-white dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-700 text-[#104b98] dark:text-sky-400 hover:bg-[#104b98] hover:text-white hover:border-[#104b98] rounded-[8px] text-[11px] sm:text-xs font-semibold inline-flex items-center gap-0.5 transition-colors cursor-pointer"
                               material="tinted" tint={0.5}>
                                <span>বিস্তারিত »</span>
                              </GlassButton>
                              {canResellerModifyOrder(order) && (
                                <GlassButton
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleInitiateCancel(order);
                                  }}
                                  className="px-2.5 py-0.5 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-400 hover:bg-rose-700 hover:text-white rounded-[8px] text-[11px] sm:text-xs font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer"
                                 material="tinted" tint={0.5}>
                                  <Trash2 className="w-3 h-3" strokeWidth={1.5} />
                                  <span>অর্ডার বাতিল</span>
                                </GlassButton>
                              )}
                            </div>
                          </div>

                          {/* 3. Right Content */}
                          <div className="flex items-center gap-2 sm:gap-3.5 shrink-0 border-l border-zinc-200 dark:border-zinc-800 pl-2.5 sm:pl-4">
                            <div className="space-y-0.5 text-right leading-tight text-[11.5px] sm:text-[13px] tabular-nums">
                              <p className="text-zinc-600 dark:text-zinc-300 whitespace-nowrap">
                                ক্রয়: <span className="text-emerald-700 dark:text-emerald-400 font-bold">{toBengaliNumber(buyAmount)}৳</span>
                              </p>
                              <p className="text-zinc-600 dark:text-zinc-300 whitespace-nowrap">
                                বিক্রয়: <span className="text-zinc-900 dark:text-white font-bold">{toBengaliNumber(sellAmount)}৳</span>
                              </p>
                              <p className="text-zinc-600 dark:text-zinc-300 whitespace-nowrap">
                                প্রফিট:{' '}
                                {isProfitEarned ? (
                                  <span className="text-emerald-700 dark:text-emerald-400 font-bold">
                                    +{toBengaliNumber(cardProfit)}৳
                                  </span>
                                ) : isCancelledOrReturned ? (
                                  <span className="text-zinc-400 dark:text-zinc-500 font-bold">
                                    ০৳ <span className="text-[10px] font-medium">(হয়নি)</span>
                                  </span>
                                ) : (
                                  <span className="text-rose-700 dark:text-rose-400 font-bold">
                                    {toBengaliNumber(cardProfit)}৳
                                  </span>
                                )}
                              </p>
                            </div>

                            <GlassButton
                              type="button"
                              onClick={openOrderInvoice}
                              className="w-7 h-7 sm:w-8 sm:h-8 rounded-[8px] bg-zinc-100 dark:bg-zinc-900 hover:bg-[#c2410c] text-zinc-700 dark:text-zinc-300 hover:text-white border border-zinc-200 dark:border-zinc-800 flex items-center justify-center transition-colors shrink-0 cursor-pointer"
                              title="বিস্তারিত দেখুন"
                              aria-label="বিস্তারিত দেখুন"
                             size="sm" material="tinted" tint={0.5}>
                              <ArrowRight className="w-3.5 h-3.5 sm:w-4 sm:h-4" strokeWidth={1.5} />
                            </GlassButton>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* 5. Bottom Real-Time Summary Banner */}
                <div className="bg-zinc-50 dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl px-4 py-3 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs sm:text-sm font-semibold text-zinc-800 dark:text-zinc-200">
                  <BarChart3 className="w-4 h-4 text-[#104b98] dark:text-sky-400 shrink-0" strokeWidth={1.5} />
                  <span>
                    {currentTab === 'active' ? 'অ্যাক্টিভ অর্ডার:' : 'মোট অর্ডার:'}{' '}
                    <strong className="tabular-nums">{toBengaliNumber(listTotals.count)}</strong>
                  </span>
                  <span className="text-zinc-300 dark:text-zinc-700">|</span>
                  <span>
                    মোট বিক্রয়: <strong className="text-[#104b98] dark:text-sky-400 tabular-nums">{toBengaliNumber(listTotals.totalSelling.toLocaleString('en-US'))}৳</strong>
                  </span>
                  <span className="text-zinc-300 dark:text-zinc-700">|</span>
                  <span>
                    মোট প্রফিট: <strong className="text-rose-700 dark:text-rose-400 tabular-nums">{toBengaliNumber(listTotals.totalProfit.toLocaleString('en-US'))}৳</strong>
                  </span>
                </div>

              </div>
            )}

          </div>
        )}

        {/* ================= PAYMENT DIALOG MODAL ================= */}
        {showPaymentModal.isOpen && activeInvoiceOrder && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 animate-in fade-in duration-200">
            <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[12px] shadow-sm dark:shadow-none w-full max-w-[460px] p-6 sm:p-7 relative">
              
              <GlassButton
                type="button"
                onClick={() => {
                  setShowPaymentModal(prev => ({ ...prev, isOpen: false }));
                  setSelectedGateway(null);
                }}
                className="absolute right-3.5 top-3.5 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 p-1 cursor-pointer transition-colors"
                title="বন্ধ করুন"
               tint={0.5}>
                <X className="w-5 h-5" strokeWidth={1.5} />
              </GlassButton>

              {!selectedGateway ? (
                <div className="text-center">
                  <h3 className="text-base sm:text-lg font-bold text-zinc-900 dark:text-white mb-2">
                    {showPaymentModal.type === 'delivery_charge' 
                      ? 'ডেলিভারি চার্জ পেমেন্ট করুন' 
                      : showPaymentModal.type === 'full_payment' 
                        ? 'সম্পূর্ণ মূল্য পেমেন্ট করুন' 
                        : 'আংশিক পেমেন্ট করুন'}
                  </h3>

                  <p className="text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed mb-4 px-2">
                    পেমেন্ট করার সাথে সাথে পেমেন্ট টি আপনার অর্ডার এ অটোমেটিক যুক্ত হয়ে যাবে। পেমেন্ট গ্রহন করার পর কোন কারনে প্রোডাক্ট বুকিং না হলে ২৪ ঘণ্টার মধ্যে আপনার পেমেন্ট টি রিফান্ড করা হবে।
                  </p>

                  <div className="my-3">
                    <span className="text-xl sm:text-2xl font-bold text-[#c2410c] dark:text-orange-400 tabular-nums tracking-tight">
                      TK. {showPaymentModal.amount}
                    </span>
                  </div>

                  <div className="mt-2 mb-4">
                    <GlassButton
                      type="button"
                      onClick={() => handleExecutePayment('ব্যালান্স')}
                      disabled={isProcessingPayment}
                      className="w-full max-w-[280px] mx-auto bg-[#c2410c] hover:bg-[#9a3412] text-white font-bold text-xs sm:text-sm py-2.5 px-6 rounded-[10px] transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-75"
                     material="tinted" tint={0.5}>
                      {isProcessingPayment ? (
                        <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      ) : null}
                      <span>ব্যালান্স থেকে পেমেন্ট করুন»</span>
                    </GlassButton>
                    <p className="text-[11px] text-zinc-500 mt-1.5 tabular-nums">
                      ওয়ালেট ব্যালান্স: ৳{toBengaliNumber(liveWalletBalance)}
                    </p>
                    {paymentErrorMessage && (
                      <p className="text-xs font-semibold text-rose-600 dark:text-rose-400 mt-2">
                        {paymentErrorMessage}
                      </p>
                    )}
                  </div>

                  <div className="border-t border-zinc-200 dark:border-zinc-800 pt-4 mt-2">
                    <p className="text-xs sm:text-[13px] font-bold text-[#104b98] dark:text-sky-400 mb-3">
                      অনলাইন পেমেন্ট করুন
                    </p>

                    <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
                      <GlassButton
                        type="button"
                        onClick={() => {
                          setSelectedGateway('bkash');
                          setGatewayAccountNumber(activeInvoiceOrder.customerPhone || '');
                        }}
                        className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 hover:border-[#e2136e] rounded-[10px] p-2.5 flex flex-col items-center justify-center gap-1.5 group cursor-pointer transition-colors"
                       material="tinted" tint={0.5}>
                        <div className="h-7 flex items-center justify-center">
                          <svg className="h-6 w-auto" viewBox="0 0 100 36" fill="none" xmlns="http://www.w3.org/2000/svg">
                            <path d="M18 4L28 18L16 21L8 9L18 4Z" fill="#e2136e" />
                            <path d="M8 9L16 21L2 26L8 9Z" fill="#c2185b" />
                            <path d="M18 4L34 8L28 18L18 4Z" fill="#ad1457" />
                            <text x="36" y="24" fill="#e2136e" fontFamily="sans-serif" fontWeight="700" fontSize="16">bKash</text>
                          </svg>
                        </div>
                        <span className="text-xs font-bold text-zinc-800 dark:text-zinc-200 group-hover:text-[#e2136e] transition-colors">
                          বিকাশ »
                        </span>
                      </GlassButton>

                      <GlassButton
                        type="button"
                        onClick={() => {
                          setSelectedGateway('nagad');
                          setGatewayAccountNumber(activeInvoiceOrder.customerPhone || '');
                        }}
                        className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 hover:border-[#ea580c] rounded-[10px] p-2.5 flex flex-col items-center justify-center gap-1.5 group cursor-pointer transition-colors"
                       material="tinted" tint={0.5}>
                        <div className="h-7 flex items-center justify-center">
                          <svg className="h-6 w-auto" viewBox="0 0 100 36" fill="none" xmlns="http://www.w3.org/2000/svg">
                            <circle cx="16" cy="18" r="12" fill="#ea580c" />
                            <path d="M16 9C13 13 11 16 16 24C21 18 20 13 16 9Z" fill="#ffffff" />
                            <text x="34" y="24" fill="#ea580c" fontFamily="sans-serif" fontWeight="700" fontSize="16">নগদ</text>
                          </svg>
                        </div>
                        <span className="text-xs font-bold text-zinc-800 dark:text-zinc-200 group-hover:text-[#ea580c] transition-colors">
                          নগদ »
                        </span>
                      </GlassButton>

                      <GlassButton
                        type="button"
                        onClick={() => {
                          setSelectedGateway('rocket');
                          setGatewayAccountNumber(activeInvoiceOrder.customerPhone || '');
                        }}
                        className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 hover:border-[#8c3494] rounded-[10px] p-2.5 flex flex-col items-center justify-center gap-1.5 group cursor-pointer transition-colors"
                       material="tinted" tint={0.5}>
                        <div className="h-7 flex items-center justify-center">
                          <svg className="h-6 w-auto" viewBox="0 0 100 36" fill="none" xmlns="http://www.w3.org/2000/svg">
                            <path d="M6 28L15 6L24 20L17 21L14 28L12 22L6 28Z" fill="#8c3494" />
                            <text x="28" y="24" fill="#8c3494" fontFamily="sans-serif" fontWeight="700" fontSize="15">রকেট</text>
                          </svg>
                        </div>
                        <span className="text-xs font-bold text-zinc-800 dark:text-zinc-200 group-hover:text-[#8c3494] transition-colors">
                          রকেট »
                        </span>
                      </GlassButton>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="text-left space-y-4">
                  <div className={`p-4 rounded-[10px] text-white flex items-center justify-between ${
                    selectedGateway === 'bkash' 
                      ? 'bg-[#e2136e]' 
                      : selectedGateway === 'nagad' 
                        ? 'bg-[#ea580c]' 
                        : 'bg-[#8c3494]'
                  }`}>
                    <div>
                      <h4 className="font-bold text-sm uppercase tracking-wide">
                        {selectedGateway === 'bkash' ? 'bKash Payment' : selectedGateway === 'nagad' ? 'Nagad Payment Gateway' : 'Rocket Payment Gateway'}
                      </h4>
                      <p className="text-[11px] opacity-90">অর্ডার নং: #{activeInvoiceOrder.orderNumber}</p>
                    </div>
                    <div className="text-right tabular-nums">
                      <span className="text-[10px] block opacity-80">পরিশোধের পরিমাণ</span>
                      <span className="font-bold text-base">৳{toBengaliNumber(showPaymentModal.amount)}</span>
                    </div>
                  </div>

                  <div className="space-y-3 pt-1">
                    <div>
                      <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1">
                        আপনার {selectedGateway === 'bkash' ? 'বিকাশ' : selectedGateway === 'nagad' ? 'নগদ' : 'রকেট'} মোবাইল নম্বর
                      </label>
                      <input 
                        type="tel"
                        value={gatewayAccountNumber}
                        onChange={(e) => setGatewayAccountNumber(e.target.value)}
                        placeholder="01XXXXXXXXX"
                        className="w-full px-3 py-2 text-xs sm:text-sm bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-[8px] font-mono font-bold text-zinc-900 dark:text-white focus:outline-hidden focus:border-[#c2410c]"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1">
                        ট্রানজেকশন আইডি (TrxID)
                      </label>
                      <input 
                        type="text"
                        value={gatewayTrxId}
                        onChange={(e) => setGatewayTrxId(e.target.value)}
                        placeholder="যেমন: BGH7890XYZ"
                        className="w-full px-3 py-2 text-xs sm:text-sm bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-[8px] font-mono tracking-wider text-zinc-900 dark:text-white focus:outline-hidden focus:border-[#c2410c]"
                      />
                    </div>
                    {paymentErrorMessage && (
                      <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                        {paymentErrorMessage}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-between pt-2">
                    <GlassButton
                      type="button"
                      onClick={() => setSelectedGateway(null)}
                      className="px-4 py-2 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 rounded-[10px] text-xs font-semibold cursor-pointer"
                     material="tinted" tint={0.5}>
                      « ফিরে যান
                    </GlassButton>

                    <GlassButton
                      type="button"
                      onClick={() => handleExecutePayment(selectedGateway === 'bkash' ? 'বিকাশ' : selectedGateway === 'nagad' ? 'নগদ' : 'রকেট')}
                      disabled={isProcessingPayment || !gatewayAccountNumber || !gatewayTrxId}
                      className={`px-5 py-2 text-white font-bold text-xs rounded-[10px] transition-colors cursor-pointer flex items-center gap-1.5 disabled:opacity-60 ${
                        selectedGateway === 'bkash' 
                          ? 'bg-[#e2136e] hover:bg-[#c2185b]' 
                          : selectedGateway === 'nagad' 
                            ? 'bg-[#ea580c] hover:bg-[#c2410c]' 
                            : 'bg-[#8c3494] hover:bg-[#6b21a8]'
                      }`}
                     material="tinted" tint={0.5}>
                      {isProcessingPayment ? (
                        <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      ) : null}
                      <span>পেমেন্ট সম্পন্ন করুন »</span>
                    </GlassButton>
                  </div>
                </div>
              )}

            </div>
          </div>
        )}

        {/* ================= ORDER CANCELLATION PERMISSION MODAL ================= */}
        {showCancelModal.isOpen && showCancelModal.order && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 animate-in fade-in duration-200">
            <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[12px] shadow-sm dark:shadow-none w-full max-w-[480px] p-6 text-left relative">
              
              <GlassButton
                type="button"
                onClick={() => setShowCancelModal(prev => ({ ...prev, isOpen: false, order: null }))}
                className="absolute right-3.5 top-3.5 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 p-1 cursor-pointer transition-colors"
                title="বন্ধ করুন"
               tint={0.5}>
                <X className="w-5 h-5" strokeWidth={1.5} />
              </GlassButton>

              <div className="flex items-start gap-3 mb-4">
                <div className="w-10 h-10 rounded-xl bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0 mt-0.5">
                  <AlertTriangle className="w-5 h-5" strokeWidth={1.5} />
                </div>
                <div>
                  <h3 className="text-base sm:text-lg font-bold text-zinc-900 dark:text-white">
                    অর্ডার বাতিল নিশ্চিতকরণ
                  </h3>
                  <p className="text-xs text-zinc-500">
                    অর্ডার আইডি: <span className="font-mono font-bold text-zinc-800 dark:text-zinc-200">#{showCancelModal.order.orderNumber}</span>
                  </p>
                </div>
              </div>

              <div className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] p-3.5 mb-4 text-xs space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-zinc-500 font-medium">কাস্টমার নাম:</span>
                  <span className="font-bold text-zinc-800 dark:text-zinc-200">{showCancelModal.order.customerName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-500 font-medium">ফোন নম্বর:</span>
                  <span className="font-mono text-zinc-800 dark:text-zinc-200 tabular-nums">{showCancelModal.order.customerPhone}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-500 font-medium">প্রোডাক্ট:</span>
                  <span className="font-medium text-zinc-800 dark:text-zinc-200 truncate max-w-[240px]">{showCancelModal.order.productName}</span>
                </div>
                <div className="flex justify-between pt-1 border-t border-zinc-200 dark:border-zinc-800">
                  <span className="text-zinc-500 font-bold">মোট টাকা (COD):</span>
                  <span className="font-bold text-[#f43f5e] tabular-nums">
                    ৳{toBengaliNumber(computeOrderCodAmount(showCancelModal.order))}
                  </span>
                </div>
              </div>

              {cancelModalError && (
                <div className="mb-3 p-3 rounded-[10px] bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.6} />
                  <span>{cancelModalError}</span>
                </div>
              )}

              <p className="text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed mb-3">
                আপনি কি নিশ্চিতভাবে এই অর্ডারটি বাতিল করতে চান? নিশ্চিত করলে অর্ডারটি <strong className="text-rose-600 dark:text-rose-400">"ক্যানসেল"</strong> তালিকায় স্থানান্তরিত হবে।
              </p>

              {/* Rule 2: Cancellation & Delivery Charge Refund Policy */}
              <div className="space-y-2 mb-4 p-3 rounded-[10px] bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-800/60">
                <p className="text-[11px] font-bold text-amber-900 dark:text-amber-200">
                  ডেলিভারি চার্জ রিফান্ড নীতিমালা নির্বাচন করুন:
                </p>
                <label className={`flex items-start gap-2 p-2 rounded-[8px] border text-[11px] cursor-pointer transition-colors ${showCancelModal.refundType === 'no_reason' ? 'bg-white dark:bg-zinc-900 border-amber-400 dark:border-amber-600 font-semibold' : 'border-transparent text-zinc-600 dark:text-zinc-300'}`}>
                  <input
                    type="radio"
                    name="cancel_refund_type"
                    checked={showCancelModal.refundType === 'no_reason'}
                    onChange={() => setShowCancelModal(prev => ({ ...prev, refundType: 'no_reason' }))}
                    className="mt-0.5 accent-amber-600"
                  />
                  <span>
                    <strong>পণ্য ভালো আছে / ব্যক্তিগত বা কাস্টমারের কারণে বাতিল:</strong> ডেলিভারি চার্জ কর্তন থাকবে (অগ্রিম ডেলিভারি চার্জ রিফান্ড হবে না)।
                  </span>
                </label>
                <label className={`flex items-start gap-2 p-2 rounded-[8px] border text-[11px] cursor-pointer transition-colors ${showCancelModal.refundType === 'faulty' ? 'bg-white dark:bg-zinc-900 border-emerald-500 font-semibold' : 'border-transparent text-zinc-600 dark:text-zinc-300'}`}>
                  <input
                    type="radio"
                    name="cancel_refund_type"
                    checked={showCancelModal.refundType === 'faulty'}
                    onChange={() => setShowCancelModal(prev => ({ ...prev, refundType: 'faulty' }))}
                    className="mt-0.5 accent-emerald-600"
                  />
                  <span>
                    <strong>প্রোডাক্টে ত্রুটি বা সমস্যা আছে:</strong> সম্পূর্ণ অগ্রিম ডেলিভারি চার্জ ওয়ালেটে রিফান্ড হবে (কোম্পানি বহন করবে)।
                  </span>
                </label>
              </div>

              <div className="space-y-2 mb-5">
                <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300">
                  বাতিলের কারণ নির্বাচন করুন:
                </label>
                <select
                  value={showCancelModal.reason}
                  onChange={(e) => setShowCancelModal(prev => ({ ...prev, reason: e.target.value }))}
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-700 rounded-[8px] font-medium text-zinc-900 dark:text-white focus:outline-hidden focus:border-[#c2410c]"
                >
                  <option value="কাস্টমার অর্ডার বাতিল করতে চেয়েছে (Customer Request)">কাস্টমার অর্ডার বাতিল করতে চেয়েছে (Customer Request)</option>
                  <option value="ভুল প্রোডাক্ট বা ভুল সাইজ নির্বাচন (Wrong Product/Size)">ভুল প্রোডাক্ট বা ভুল সাইজ নির্বাচন (Wrong Product/Size)</option>
                  <option value="কাস্টমারের ভুল ঠিকানা বা ফোন নম্বর (Wrong Customer Details)">কাস্টমারের ভুল ঠিকানা বা ফোন নম্বর (Wrong Customer Details)</option>
                  <option value="প্রোডাক্টে ত্রুটি বা সমস্যা (Faulty Product)">প্রোডাক্টে ত্রুটি বা সমস্যা (Faulty Product)</option>
                  <option value="ডেলিভারি চার্জ পেমেন্ট করতে অপরাগ">ডেলিভারি চার্জ পেমেন্ট করতে অপরাগ</option>
                  <option value="অন্যান্য কারণ">অন্যান্য কারণ (Other Reason)</option>
                </select>

                {showCancelModal.reason === 'অন্যান্য কারণ' && (
                  <input
                    type="text"
                    placeholder="বাতিলের নির্দিষ্ট কারণ লিখুন..."
                    value={showCancelModal.customReason}
                    onChange={(e) => setShowCancelModal(prev => ({ ...prev, customReason: e.target.value }))}
                    className="w-full mt-2 px-3 py-2 text-xs bg-white dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-700 rounded-[8px] text-zinc-900 dark:text-white focus:outline-hidden focus:border-[#c2410c]"
                  />
                )}
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-zinc-200 dark:border-zinc-800">
                <GlassButton
                  type="button"
                  onClick={() => setShowCancelModal(prev => ({ ...prev, isOpen: false, order: null }))}
                  className="px-4 py-2 bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 rounded-[10px] text-xs font-semibold cursor-pointer transition-colors"
                 material="tinted" tint={0.5}>
                  না, ফিরে যান
                </GlassButton>

                <GlassButton
                  type="button"
                  onClick={handleConfirmCancelOrder}
                  disabled={isCancellingOrder}
                  className="px-5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-[10px] text-xs font-bold transition-colors cursor-pointer flex items-center gap-1.5 disabled:opacity-70"
                 material="tinted" tint={0.5}>
                  {isCancellingOrder ? (
                    <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  ) : (
                    <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                  )}
                  <span>হ্যাঁ, অর্ডার বাতিল করুন</span>
                </GlassButton>
              </div>

            </div>
          </div>
        )}

        {/* ================= CONTACT SUPPORT MODAL (When Order is Accepted / Processed) ================= */}
        {showContactSupportModal.isOpen && showContactSupportModal.order && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 animate-in fade-in duration-200">
            <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[12px] shadow-sm dark:shadow-none w-full max-w-lg p-6 sm:p-7 text-left relative">
              
              <GlassButton
                type="button"
                onClick={() => setShowContactSupportModal({ isOpen: false, order: null })}
                className="absolute right-4 top-4 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 p-1.5 rounded-[8px] hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                title="বন্ধ করুন"
               tint={0.5}>
                <X className="w-5 h-5" strokeWidth={1.5} />
              </GlassButton>

              <div className="flex items-start gap-3.5 mb-4">
                <div className="w-12 h-12 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 border border-amber-200 dark:border-amber-800 flex items-center justify-center shrink-0 mt-0.5">
                  <Headphones className="w-6 h-6" strokeWidth={1.5} />
                </div>
                <div>
                  <h3 className="text-base sm:text-lg font-bold text-zinc-900 dark:text-white leading-snug">
                    অর্ডার বাতিল করতে সাপোর্টে যোগাযোগ করুন
                  </h3>
                  <p className="text-xs text-zinc-500 mt-0.5 font-mono">
                    অর্ডার নং: <span className="font-bold text-zinc-800 dark:text-zinc-200">#{showContactSupportModal.order.orderNumber}</span>
                  </p>
                </div>
              </div>

              {/* Notice Box */}
              <div className="p-4 rounded-[10px] bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 text-xs text-amber-900 dark:text-amber-200 leading-relaxed mb-4 space-y-1.5">
                <p className="font-bold flex items-center gap-1.5 text-amber-800 dark:text-amber-300">
                  <AlertTriangle className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                  <span>অর্ডারটি ইতিমধ্যে অ্যাডমিন কর্তৃক গ্রহণ / প্রসেসিং করা হয়েছে</span>
                </p>
                <p>
                  পার্সেল বুকিং, প্যাকেজিং এবং ইনভেন্টরি জটিলতা এড়াতে প্রসেসিং বা নির্দেশনাযুক্ত অর্ডার ড্যাশবোর্ড থেকে সরাসরি বাতিল বন্ধ রয়েছে। আপনি যদি এই অর্ডারটি বাতিল বা কোনো সংশোধন করতে চান, তবে সরাসরি আমাদের কাস্টমার সাপোর্ট টিমের সাথে কথা বলুন।
                </p>
              </div>

              {/* Order Quick Summary */}
              <div className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] p-3.5 text-xs space-y-1.5 mb-5">
                <div className="flex justify-between">
                  <span className="text-zinc-500">কাস্টমার নাম:</span>
                  <span className="font-bold text-zinc-800 dark:text-zinc-200">{showContactSupportModal.order.customerName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-500">প্রোডাক্ট:</span>
                  <span className="font-medium text-zinc-800 dark:text-zinc-200 truncate max-w-[220px]">{showContactSupportModal.order.productName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-500">বর্তমান স্ট্যাটাস:</span>
                  <span className="font-bold text-emerald-700 dark:text-emerald-400 capitalize">{showContactSupportModal.order.status}</span>
                </div>
                {showContactSupportModal.order.adminNote && (
                  <div className="pt-1 border-t border-zinc-200 dark:border-zinc-800 flex justify-between text-emerald-700 dark:text-emerald-300">
                    <span className="font-medium">অ্যাডমিন নির্দেশনা:</span>
                    <span className="truncate max-w-[220px] font-semibold">{showContactSupportModal.order.adminNote}</span>
                  </div>
                )}
              </div>

              {/* Support Contact Actions */}
              {(() => {
                const rawWaInput = siteSocialSettings.call_center_whatsapp.trim();
                const waDigits = rawWaInput.startsWith('http') ? '' : rawWaInput.replace(/\D/g, '');
                const waUrl = rawWaInput
                  ? rawWaInput.startsWith('http')
                    ? rawWaInput
                    : waDigits
                    ? `https://wa.me/${waDigits.startsWith('88') ? waDigits : waDigits.startsWith('0') ? `88${waDigits}` : `880${waDigits}`}?text=${encodeURIComponent(
                        `আসসালামু আলাইকুম, আমি আমার অর্ডার #${showContactSupportModal.order.orderNumber} বাতিল/পরিবর্তন করতে চাচ্ছি।\nগ্রাহক: ${showContactSupportModal.order.customerName}\nমোবাইল: ${showContactSupportModal.order.customerPhone}`
                      )}`
                    : ''
                  : '';
                const callPhone = siteSocialSettings.call_center_phone.trim();
                const telHref = callPhone ? `tel:+88${callPhone.replace(/\D/g, '').replace(/^88/, '')}` : '';
                const ticketUrl = siteSocialSettings.call_center_chat_url?.startsWith('/')
                  ? siteSocialSettings.call_center_chat_url
                  : '/dashboard/support/tickets';

                return (
                  <div className="space-y-2.5 mb-5">
                    {waUrl && (
                      <a
                        href={waUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full py-2.5 px-4 bg-[#15803d] hover:bg-[#166534] text-white rounded-[8px] text-xs sm:text-sm font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#15803d]/40"
                      >
                        <MessageSquare className="w-4 h-4" strokeWidth={1.5} />
                        <span>হোয়াটসঅ্যাপে সরাসরি কথা বলুন</span>
                      </a>
                    )}

                    <div className={`grid ${telHref ? 'grid-cols-2' : 'grid-cols-1'} gap-2.5`}>
                      {telHref && (
                        <a
                          href={telHref}
                          className="py-2.5 px-3 bg-zinc-50 hover:bg-zinc-100 dark:bg-zinc-900 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200 rounded-[8px] text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer text-center tabular-nums"
                        >
                          <Phone className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" strokeWidth={1.5} />
                          <span>কল করুন ({callPhone})</span>
                        </a>
                      )}

                      <Link
                        to={ticketUrl}
                        onClick={() => setShowContactSupportModal({ isOpen: false, order: null })}
                        className="py-2.5 px-3 bg-zinc-50 hover:bg-zinc-100 dark:bg-zinc-900 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200 rounded-[8px] text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer text-center"
                      >
                        <ExternalLink className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" strokeWidth={1.5} />
                        <span>সাপোর্ট টিকিট</span>
                      </Link>
                    </div>
                  </div>
                );
              })()}

              <div className="flex justify-end pt-3 border-t border-zinc-200 dark:border-zinc-800">
                <GlassButton
                  type="button"
                  onClick={() => setShowContactSupportModal({ isOpen: false, order: null })}
                  className="px-5 py-2 bg-zinc-200 hover:bg-zinc-300 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200 rounded-[10px] text-xs font-bold transition-colors cursor-pointer"
                 material="tinted" tint={0.5}>
                  ঠিক আছে, ফিরে যান
                </GlassButton>
              </div>

            </div>
          </div>
        )}

        {/* ================= MANUAL EMAIL INVOICE PROMPT MODAL ================= */}
        {showEmailPromptModal && activeInvoiceOrder && (
          <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 animate-in fade-in duration-200">
            <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[12px] max-w-md w-full p-6 shadow-sm dark:shadow-none relative">
              <GlassButton
                type="button"
                onClick={() => setShowEmailPromptModal(false)}
                className="absolute right-4 top-4 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 p-1 rounded-[8px] cursor-pointer"
               tint={0.5}>
                <X className="w-5 h-5" strokeWidth={1.5} />
              </GlassButton>

              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 rounded-[10px] bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-[#104b98] dark:text-sky-400 flex items-center justify-center shrink-0">
                  <Mail className="w-5 h-5" strokeWidth={1.5} />
                </div>
                <div>
                  <h3 className="text-base font-bold text-zinc-900 dark:text-white">
                    কাস্টমারের ইমেইলে ইনভয়েস পাঠান
                  </h3>
                  <p className="text-xs text-zinc-500 font-mono">
                    অর্ডার নং: #{activeInvoiceOrder.orderNumber}
                  </p>
                </div>
              </div>

              <div className="space-y-4">
                <p className="text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed">
                  কাস্টমারের নিবন্ধিত ইমেইল ঠিকানা প্রদান করুন। ইমেইল সাবমিট করার সাথে সাথেই ইনভয়েস ডিটেইলস ও কুরিয়ার লাইভ ট্র্যাকিং বার্তা কাস্টমারের ইমেইলে চলে যাবে।
                </p>

                <div>
                  <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                    কাস্টমারের ইমেইল ঠিকানা (Customer Email) *
                  </label>
                  <input
                    type="email"
                    required
                    value={manualCustomerEmailInput}
                    onChange={(e) => setManualCustomerEmailInput(e.target.value)}
                    placeholder="customer@gmail.com"
                    className="w-full px-3.5 py-2.5 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-[10px] text-xs sm:text-sm text-zinc-900 dark:text-white focus:outline-hidden focus:border-[#c2410c] font-mono"
                  />
                </div>

                <div className="flex items-center justify-end gap-2.5 pt-2">
                  <GlassButton
                    type="button"
                    onClick={() => setShowEmailPromptModal(false)}
                    className="px-4 py-2 bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 rounded-[10px] text-xs font-bold transition-colors cursor-pointer"
                   material="tinted" tint={0.5}>
                    বাতিল
                  </GlassButton>
                  <GlassButton
                    type="button"
                    onClick={() => handleSendInvoiceEmail(activeInvoiceOrder, manualCustomerEmailInput)}
                    disabled={!manualCustomerEmailInput.trim() || !manualCustomerEmailInput.includes('@') || sendingEmailOrder === activeInvoiceOrder.id}
                    className="inline-flex items-center gap-1.5 px-5 py-2 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer"
                   material="tinted" tint={0.5}>
                    {sendingEmailOrder === activeInvoiceOrder.id ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} />
                        <span>পাঠানো হচ্ছে...</span>
                      </>
                    ) : (
                      <>
                        <Send className="w-4 h-4" strokeWidth={1.5} />
                        <span>ইনভয়েস ইমেইল করুন</span>
                      </>
                    )}
                  </GlassButton>
                </div>
              </div>
            </div>
          </div>
        )}

      </div>
    </DashboardLayout>
  );
}
