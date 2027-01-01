import { useState, useEffect, useRef, type FormEvent } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { 
  Trash2, 
  ShoppingBag, 
  AlertCircle, 
  X,
  Wallet,
  Mail,
  Info
} from 'lucide-react';
import DashboardLayout from '../components/dashboard/DashboardLayout';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import { toBengaliNumber } from '../data/categoryCatalog';
import { BANGLADESH_DISTRICTS } from '../data/bangladeshGeoData';
import {
  getDeliveryChargeSettings,
  calculateDeliveryCharge,
  INITIAL_DELIVERY_CHARGE_SETTINGS,
  type DeliveryChargeSettings
} from '../lib/deliveryChargeService';
import { walletLedgerService, invalidateWalletLedgerCache } from '../lib/walletLedgerService';
import { triggerPushPromptOpportunity } from '../lib/webPushService';
import { isSyntheticDemoOrder } from '../lib/realtimeCache';
import { GlassButton } from '@/components/liquid-glass';
import { GlassLayer } from '@/components/liquid-glass';

interface CartItem {
  id: string;
  product_id: string;
  code?: string;
  name: string;
  image: string;
  wholesale_price: number;
  customer_price: number;
  quantity: number;
  size: string;
  color?: string;
}

interface CustomerHistoryItem {
  id: string;
  orderNumber: string;
  productName: string;
  productImage: string;
  quantity: number;
  unitPrice: number;
  status: 'delivered' | 'returned' | 'pending' | 'shipped';
  orderDate: string;
}

interface CustomerReportData {
  hasChecked: boolean;
  phone: string;
  deliveredCount: number;
  returnedCount: number;
  totalOrders: number;
  items: CustomerHistoryItem[];
}

function readStoredCartItems(): CartItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const stored = localStorage.getItem('dropship_user_cart');
    if (!stored) return [];
    const parsed = JSON.parse(stored);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item: CartItem) =>
        item &&
        item.id !== 'cart-init-1' &&
        item.product_id !== 'prod-ds-32040' &&
        item.name !== 'Premium Cotton Drop Shoulder Tshirt'
    );
  } catch {
    return [];
  }
}

export default function CartPage() {
  const navigate = useNavigate();
  const { profile, user } = useAuth();
  const activeUserId = user?.id || profile?.id || '';
  
  const [cartItems, setCartItems] = useState<CartItem[]>(() => readStoredCartItems());
  
  // Steps: 'cart' | 'customer_report' | 'checkout_details'
  const [currentStep, setCurrentStep] = useState<'cart' | 'customer_report' | 'checkout_details'>('cart');
  
  // Notice modal state (★ শর্ত সমূহ ★)
  const [showTermsModal, setShowTermsModal] = useState(false);
  
  // Order Confirmation Warning Dialog State
  const [showConfirmWarningModal, setShowConfirmWarningModal] = useState(false);

  // Insufficient Wallet Balance Warning Modal State
  const [showInsufficientBalanceModal, setShowInsufficientBalanceModal] = useState(false);
  
  // Reseller Wallet Balance & Completed Delivered Orders Count from Server
  const [walletBalance, setWalletBalance] = useState<number>(0);
  const [completedDeliveredOrdersCount, setCompletedDeliveredOrdersCount] = useState<number>(0);
  const isNewResellerMandatoryAdvance = completedDeliveredOrdersCount < 2;
  const checkoutAttemptRef = useRef<{ signature: string; idempotencyKey: string; orderNumber: string } | null>(null);
  
  // Customer Report states
  const [searchPhone, setSearchPhone] = useState('');
  const [isCheckingReport, setIsCheckingReport] = useState(false);
  const [customerReport, setCustomerReport] = useState<CustomerReportData>({
    hasChecked: false,
    phone: '',
    deliveredCount: 0,
    returnedCount: 0,
    totalOrders: 0,
    items: []
  });

  // Detailed Checkout Form State
  const [customerName, setCustomerName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [selectedDistrict, setSelectedDistrict] = useState('');
  const [selectedThana, setSelectedThana] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [deliverySettings, setDeliverySettings] = useState<DeliveryChargeSettings>(INITIAL_DELIVERY_CHARGE_SETTINGS);
  const [courierCharge, setCourierCharge] = useState<number>(0);
  const [isAdvanceChargeCollected, setIsAdvanceChargeCollected] = useState<'yes' | 'no'>('yes');
  const [orderComments, setOrderComments] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Find thanas for selected district
  const currentDistrictObj = BANGLADESH_DISTRICTS.find(d => d.name === selectedDistrict || d.nameBn === selectedDistrict);
  const availableThanas = currentDistrictObj ? currentDistrictObj.thanas : [];

  useEffect(() => {
    let isMounted = true;
    const isStillMounted = () => isMounted;

    void loadCartItems(isStillMounted);
    void loadDeliverySettingsFromDb(isStillMounted);

    const handleSettingsUpdated = () => {
      void loadDeliverySettingsFromDb(isStillMounted);
    };
    window.addEventListener('bexo_delivery_settings_updated', handleSettingsUpdated);

    return () => {
      isMounted = false;
      window.removeEventListener('bexo_delivery_settings_updated', handleSettingsUpdated);
    };
  }, []);

  // Load reseller wallet balance & completed delivered orders count from real Supabase server
  const loadResellerServerStatus = async (isStillMounted: () => boolean = () => true) => {
    if (!activeUserId) return;
    try {
      const [bal, deliveredCount] = await Promise.all([
        walletLedgerService.getUserBalance(activeUserId),
        walletLedgerService.getCompletedDeliveredOrdersCount(activeUserId)
      ]);
      if (!isStillMounted()) return;
      setWalletBalance(bal);
      setCompletedDeliveredOrdersCount(deliveredCount);
      if (deliveredCount < 2) {
        setIsAdvanceChargeCollected('yes');
      }
    } catch (err) {
      console.error('Failed to load reseller wallet & order status:', err);
    }
  };

  useEffect(() => {
    let isMounted = true;
    const isStillMounted = () => isMounted;

    if (activeUserId) {
      void loadResellerServerStatus(isStillMounted);
    }
    const handleSync = () => {
      if (activeUserId) void loadResellerServerStatus(isStillMounted);
    };
    window.addEventListener('bexo_wallet_updated', handleSync);
    window.addEventListener('bexo_add_balance_updated', handleSync);
    window.addEventListener('bexo_order_placed', handleSync);
    window.addEventListener('bexo_orders_updated', handleSync);
    return () => {
      isMounted = false;
      window.removeEventListener('bexo_wallet_updated', handleSync);
      window.removeEventListener('bexo_add_balance_updated', handleSync);
      window.removeEventListener('bexo_order_placed', handleSync);
      window.removeEventListener('bexo_orders_updated', handleSync);
    };
  }, [activeUserId]);

  // Enforce mandatory 'yes' for new resellers who haven't completed 5 delivered orders yet
  useEffect(() => {
    if (isNewResellerMandatoryAdvance && isAdvanceChargeCollected !== 'yes') {
      setIsAdvanceChargeCollected('yes');
    }
  }, [isNewResellerMandatoryAdvance, isAdvanceChargeCollected]);

  const loadDeliverySettingsFromDb = async (isStillMounted: () => boolean = () => true) => {
    try {
      const dbSettings = await getDeliveryChargeSettings();
      if (!isStillMounted()) return;
      setDeliverySettings(dbSettings);
    } catch (err) {
      console.error('Failed to load delivery charge settings from database:', err);
    }
  };

  // Automatically recalculate fixed courier charge whenever district, thana, or database settings change
  useEffect(() => {
    const calculated = calculateDeliveryCharge(selectedDistrict, selectedThana, deliverySettings);
    setCourierCharge(calculated);
  }, [selectedDistrict, selectedThana, deliverySettings]);

  const loadCartItems = async (isStillMounted: () => boolean = () => true) => {
    try {
      let cleanItems = readStoredCartItems();
      if (isStillMounted()) {
        setCartItems(cleanItems);
      }

      if (cleanItems.length === 0) {
        return;
      }

      // Enrich cart items with live database product details from Supabase `products` table (only cart product IDs)
      const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      const validCartUuids = Array.from(
        new Set(cleanItems.map((item) => String(item.product_id || '').trim()).filter((id) => uuidRegex.test(id)))
      );
      if (validCartUuids.length > 0) {
        try {
          const [{ data: dbProds }, { data: priceRows }] = await Promise.all([
            supabase
              .from('products')
              .select('id, name, code, image_url, sizes, colors')
              .in('id', validCartUuids),
            supabase.rpc('get_reseller_prices_secure', { p_product_ids: validCartUuids })
          ]);
          const resellerPriceMap: Record<string, number> = {};
          if (Array.isArray(priceRows)) {
            priceRows.forEach((row: any) => {
              const pid = String(row?.product_id || row?.id || '').trim();
              const rp = Number(row?.reseller_price);
              if (pid && Number.isFinite(rp) && rp > 0) {
                resellerPriceMap[pid] = rp;
              }
            });
          }
          if (dbProds && dbProds.length > 0) {
            const prodMap: Record<string, any> = {};
            dbProds.forEach((p: any) => {
              prodMap[p.id] = p;
            });
            cleanItems = cleanItems.map(item => {
              const matchedProd = prodMap[item.product_id] || dbProds.find((p: any) => p.image_url === item.image || p.name === item.name);
              const matchedId = matchedProd?.id || item.product_id;
              const liveResellerPrice = resellerPriceMap[matchedId];
              const realCode = matchedProd?.code || (item.code && item.code !== '32040' && item.code !== 'PRD-32040' ? item.code : '');
              const realColor = (item.color && item.color !== 'Default') ? item.color : (matchedProd?.colors?.[0] || '');
              const realSize = (item.size && item.size !== 'Default') ? item.size : (matchedProd?.sizes?.[0] || '');
              return {
                ...item,
                product_id: matchedId,
                code: realCode,
                name: matchedProd?.name || item.name,
                image: matchedProd?.image_url || item.image,
                wholesale_price: Number(liveResellerPrice ?? item.wholesale_price) || 0,
                size: realSize,
                color: realColor
              };
            });
            if (isStillMounted()) {
              setCartItems(cleanItems);
            }
            localStorage.setItem('dropship_user_cart', JSON.stringify(cleanItems));
          }
        } catch (dbSyncErr) {
          console.warn('Cart DB product sync note:', dbSyncErr);
        }
      }
    } catch (e) {
      console.error(e);
    }
  };

  const handleRemoveItem = (id: string) => {
    const updated = cartItems.filter(item => item.id !== id);
    setCartItems(updated);
    localStorage.setItem('dropship_user_cart', JSON.stringify(updated));
  };

  // Calculations
  const totalSubtotal = cartItems.reduce((sum, item) => sum + ((Number(item.customer_price) || 0) * (Number(item.quantity) || 1)), 0) || 0;
  const totalWholesale = cartItems.reduce((sum, item) => sum + ((Number(item.wholesale_price) || 0) * (Number(item.quantity) || 1)), 0) || 0;
  const totalQuantity = cartItems.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0) || 0;
  
  // Total to collect from customer at COD
  const codCollectionAmount = isAdvanceChargeCollected === 'yes' ? totalSubtotal : (totalSubtotal + (Number(courierCharge) || 0));
  const estimatedProfit = Math.max(0, totalSubtotal - totalWholesale);

  // Clean phone input string & validation checks
  const cleanPhone = searchPhone.trim().replace(/\D/g, '');
  const isPhoneTooShort = cleanPhone.length > 0 && cleanPhone.length < 11;
  const isPhoneTooLong = cleanPhone.length > 11;
  const isPhoneInvalidPrefix = cleanPhone.length >= 2 && !cleanPhone.startsWith('01');
  const isPhoneValid = cleanPhone.length === 11 && cleanPhone.startsWith('01');

  // Automatically update courier charge based on district and thana selection from database settings
  const handleDistrictChange = (districtName: string) => {
    setFormError(null);
    setSelectedDistrict(districtName);
    setSelectedThana('');
    setCourierCharge(calculateDeliveryCharge(districtName, '', deliverySettings));
  };

  const handleThanaChange = (thanaName: string) => {
    setFormError(null);
    setSelectedThana(thanaName);
    setCourierCharge(calculateDeliveryCharge(selectedDistrict, thanaName, deliverySettings));
  };

  // Customer History & Return Report Checker from Database
  const handleCheckCustomerReport = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    
    if (!isPhoneValid) {
      return;
    }

    setIsCheckingReport(true);
    try {
      let deliveredCount = 0;
      let returnedCount = 0;
      let rpcTotalOrders: number | null = null;
      let historyItems: CustomerHistoryItem[] = [];

      // 1. Platform-wide anonymized delivery/return counts via SECURITY DEFINER RPC
      try {
        const { data: rpcStats, error: rpcErr } = await supabase.rpc('check_customer_delivery_history', {
          p_phone: cleanPhone,
        });
        if (!rpcErr && rpcStats && typeof rpcStats === 'object') {
          deliveredCount = Number((rpcStats as any).delivered_count) || 0;
          returnedCount = Number((rpcStats as any).returned_count) || 0;
          rpcTotalOrders = Number((rpcStats as any).total_orders ?? (deliveredCount + returnedCount));
        }
      } catch (rpcCatchErr) {
        console.log('Customer history RPC note:', rpcCatchErr);
      }

      // 2. Query reseller's own order item history safely (parameterized ilike, no .or() string interpolation)
      try {
        const phoneSuffix = cleanPhone.slice(-10);
        const { data: ordersData, error: ordersErr } = await supabase
          .from('orders')
          .select(`
            id, order_number, customer_name, delivery_address, notes, order_status, delivery_status, created_at,
            order_items (id, product_name, product_image, quantity, unit_price)
          `)
          .ilike('customer_phone', `%${phoneSuffix}`)
          .order('created_at', { ascending: false })
          .limit(25);

        if (!ordersErr && ordersData && ordersData.length > 0) {
          const realOrdersOnly = ordersData.filter((order: any) => !isSyntheticDemoOrder(order));
          realOrdersOnly.forEach((order: any) => {
            const isDelivered =
              order.order_status?.toLowerCase() === 'delivered' ||
              order.delivery_status?.toLowerCase() === 'delivered';
            const isReturned =
              order.order_status?.toLowerCase() === 'returned' ||
              order.delivery_status?.toLowerCase() === 'returned';

            if (rpcTotalOrders === null) {
              if (isDelivered) deliveredCount++;
              if (isReturned) returnedCount++;
            }

            if (order.order_items && Array.isArray(order.order_items)) {
              order.order_items.forEach((item: any) => {
                historyItems.push({
                  id: item.id || `hist-${Math.random()}`,
                  orderNumber: order.order_number || 'ORD-HIST',
                  productName: item.product_name || 'Dropship Product',
                  productImage: item.product_image || '',
                  quantity: item.quantity || 1,
                  unitPrice: item.unit_price || 0,
                  status: isDelivered ? 'delivered' : isReturned ? 'returned' : 'pending',
                  orderDate: new Date(order.created_at).toLocaleDateString('bn-BD')
                });
              });
            }
          });
        }
      } catch (dbErr) {
        console.log('Database lookup check note:', dbErr);
      }

      const totalOrders = rpcTotalOrders !== null ? rpcTotalOrders : deliveredCount + returnedCount;

      setCustomerReport({
        hasChecked: true,
        phone: cleanPhone,
        deliveredCount,
        returnedCount,
        totalOrders,
        items: historyItems
      });

    } catch (err) {
      console.error('Customer report check failed:', err);
    } finally {
      setIsCheckingReport(false);
    }
  };

  // Pre-validate before triggering the Warning Modal
  const handlePreConfirmOrder = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!customerName.trim()) {
      setFormError('অনুগ্রহ করে গ্রাহকের নাম লিখুন।');
      return;
    }
    if (!selectedDistrict) {
      setFormError('অনুগ্রহ করে গ্রাহকের জেলা সিলেক্ট করুন।');
      return;
    }
    if (!selectedThana) {
      setFormError('অনুগ্রহ করে গ্রাহকের থানা/এরিয়া সিলেক্ট করুন।');
      return;
    }
    if (!deliveryAddress.trim()) {
      setFormError('অনুগ্রহ করে সম্পূর্ণ ডেলিভারি ঠিকানা লিখুন।');
      return;
    }

    const finalPhone = cleanPhone || customerReport.phone;
    if (!finalPhone || finalPhone.length < 11) {
      setFormError('অনুগ্রহ করে গ্রাহকের সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন।');
      return;
    }

    // Real-time server verification of reseller's completed delivered orders and wallet balance
    let liveBalance = walletBalance;
    let liveDeliveredCount = completedDeliveredOrdersCount;
    if (activeUserId) {
      try {
        const [freshBal, freshDeliveredCount] = await Promise.all([
          walletLedgerService.getUserBalance(activeUserId),
          walletLedgerService.getCompletedDeliveredOrdersCount(activeUserId)
        ]);
        liveBalance = freshBal;
        liveDeliveredCount = freshDeliveredCount;
        setWalletBalance(freshBal);
        setCompletedDeliveredOrdersCount(freshDeliveredCount);
      } catch (err) {
        console.error('Error verifying server balance before order:', err);
      }
    }

    const mandatoryAdvance = liveDeliveredCount < 2;
    if (mandatoryAdvance && isAdvanceChargeCollected !== 'yes') {
      setIsAdvanceChargeCollected('yes');
    }

    const willCollectAdvance = mandatoryAdvance || isAdvanceChargeCollected === 'yes';
    const requiredDeliveryCharge = calculateDeliveryCharge(selectedDistrict, selectedThana, deliverySettings);

    // If advance delivery charge is selected (or mandatory for first 2 orders), verify wallet balance
    if (willCollectAdvance && liveBalance < requiredDeliveryCharge) {
      setShowInsufficientBalanceModal(true);
      return;
    }

    // Open the Warning Confirmation Modal
    setShowConfirmWarningModal(true);
  };

  // Execute Order Confirmation into Database and Navigate to Orders Invoice
  const handleFinalOrderSubmit = async () => {
    setShowConfirmWarningModal(false);
    setFormError(null);
    setIsSubmitting(true);

    try {
      const chargeNum = calculateDeliveryCharge(selectedDistrict, selectedThana, deliverySettings);

      // Re-verify server status before final order creation
      let liveBalance = walletBalance;
      let liveDeliveredCount = completedDeliveredOrdersCount;
      if (activeUserId) {
        const [freshBal, freshDeliveredCount] = await Promise.all([
          walletLedgerService.getUserBalance(activeUserId),
          walletLedgerService.getCompletedDeliveredOrdersCount(activeUserId)
        ]);
        liveBalance = freshBal;
        liveDeliveredCount = freshDeliveredCount;
        setWalletBalance(freshBal);
        setCompletedDeliveredOrdersCount(freshDeliveredCount);
      }

      const mustPayAdvance = liveDeliveredCount < 2 || isAdvanceChargeCollected === 'yes';
      if (mustPayAdvance && liveBalance < chargeNum) {
        setIsSubmitting(false);
        setShowInsufficientBalanceModal(true);
        return;
      }

      if (cartItems.some((item) => !(Number(item.wholesale_price) > 0))) {
        setIsSubmitting(false);
        setFormError('কার্টের কোনো প্রোডাক্টের পাইকারি দাম লোড হয়নি। পেজ রিলোড দিয়ে আবার চেষ্টা করুন।');
        return;
      }

      const grandTotalAmount = mustPayAdvance ? totalSubtotal : (totalSubtotal + chargeNum);
      const cleanAddressText = deliveryAddress.trim();
      const finalPhone = cleanPhone || customerReport.phone;

      // Keep one idempotency key and order number stable across retries of the same checkout
      const attemptSignature = JSON.stringify({
        uid: activeUserId,
        phone: finalPhone,
        district: selectedDistrict,
        thana: selectedThana,
        address: cleanAddressText,
        items: cartItems.map((i) => [String(i.product_id || '').trim(), Number(i.quantity), Number(i.customer_price), i.color || '', i.size || '']),
      });
      if (!checkoutAttemptRef.current || checkoutAttemptRef.current.signature !== attemptSignature) {
        const datePrefix = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
        const randomSuffix = Math.floor(10 + Math.random() * 90);
        const newOrderNumber = `${datePrefix}${randomSuffix}`;
        const newKey =
          typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : `ord_${newOrderNumber}_${Math.random().toString(36).slice(2, 10)}`;
        checkoutAttemptRef.current = {
          signature: attemptSignature,
          idempotencyKey: newKey,
          orderNumber: newOrderNumber,
        };
      }
      const { idempotencyKey, orderNumber: attemptOrderNumber } = checkoutAttemptRef.current;

      const orderPayload = {
        order_number: attemptOrderNumber,
        idempotency_key: idempotencyKey,
        total_items: totalQuantity,
        product_subtotal: totalSubtotal,
        wholesale_subtotal: totalWholesale,
        delivery_charge: chargeNum,
        total_amount: grandTotalAmount,
        customer_name: customerName.trim(),
        customer_phone: finalPhone,
        customer_email: customerEmail.trim(),
        delivery_district: selectedDistrict,
        delivery_area: selectedThana,
        delivery_address: cleanAddressText,
        payment_method: 'Cash on Delivery',
        payment_status: 'Pending',
        order_status: 'Pending',
        delivery_status: 'Not Processed',
        notes: orderComments?.trim() || '',
        advance_delivery_charge: false,
        profit: estimatedProfit,
      };

      const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      const itemsPayload = cartItems.map(item => {
        if (!item.product_id || !uuidRegex.test(String(item.product_id).trim())) {
          throw new Error(`প্রোডাক্ট আইডি সঠিক নয় (${item.name})। অনুগ্রহ করে কার্ট থেকে রিমুভ করে পুনরায় যুক্ত করুন।`);
        }
        const cleanColor = item.color && item.color !== 'Default' ? item.color.trim() : '';
        const cleanSize = item.size && item.size !== 'Default' ? item.size.trim() : '';
        const cleanCode = item.code && item.code !== '32040' && item.code !== 'PRD-32040' ? String(item.code).trim() : '';
        const variantParts: string[] = [];
        if (cleanColor) variantParts.push(`কালার: ${cleanColor}`);
        if (cleanSize) variantParts.push(`সাইজ: ${cleanSize}`);

        return {
          product_id: String(item.product_id).trim(),
          product_name: item.name,
          product_image: item.image,
          category_name: variantParts.length > 0 ? variantParts.join(' | ') : undefined,
          subcategory_name: cleanCode || undefined,
          quantity: item.quantity,
          unit_price: item.customer_price,
          subtotal: item.customer_price * item.quantity,
          wholesale_price: item.wholesale_price,
          selling_price: item.customer_price,
          profit: Math.max(0, ((Number(item.customer_price) || 0) - (Number(item.wholesale_price) || 0)) * (Number(item.quantity) || 1))
        };
      });

      // 1. Record Order to Supabase using secure server-side atomic RPC (always starts Pending until advance RPC confirms)
      const { createSecureOrder } = await import('../lib/orderCreationService');
      const created = await createSecureOrder(orderPayload, itemsPayload);
      const orderId = created.orderId;
      const finalOrderNumber = created.order_number || attemptOrderNumber;
      const serverDeliveryCharge = Number(created.delivery_charge ?? chargeNum);

      // 2. If advance delivery charge was selected/mandatory, deduct atomically via server-side RPC
      if (mustPayAdvance && activeUserId && serverDeliveryCharge > 0) {
        try {
          await walletLedgerService.recordOrderAdvanceCharge({
            userId: activeUserId,
            amount: serverDeliveryCharge,
            orderNumber: finalOrderNumber,
            customerName
          });
        } catch (advErr) {
          if (orderId) {
            await supabase.rpc('cancel_order_secure', {
              p_order_id: orderId,
              p_reason: 'অগ্রিম ডেলিভারি চার্জ ওয়ালেট থেকে পরিশোধ ব্যর্থ হয়েছে'
            });
          }
          throw advErr;
        }
      }

      // 3. Clear cart, checkout attempt & sync wallet/orders caches
      checkoutAttemptRef.current = null;
      localStorage.removeItem('dropship_user_cart');
      setCartItems([]);
      if (activeUserId) invalidateWalletLedgerCache(activeUserId);
      window.dispatchEvent(new Event('bexo_cart_updated'));
      window.dispatchEvent(new CustomEvent('bexo_wallet_updated', { detail: { userId: activeUserId } }));
      window.dispatchEvent(new Event('bexo_orders_updated'));
      window.dispatchEvent(new Event('bexo_order_placed'));

      // 4. Offer real Web Push opt-in once after user places an order
      triggerPushPromptOpportunity();

      // 5. Navigate directly to order list and open the invoice view for this order
      navigate(`/dashboard/orders?openInvoice=${finalOrderNumber}`);

    } catch (err: any) {
      setFormError('অর্ডার সাবমিট করতে সমস্যা হয়েছে: ' + (err.message || 'Error'));
    } finally {
      setIsSubmitting(false);
    }
  };

  // Whether the orange Order button should be visible in the customer report step
  const isOrderButtonVisible = isPhoneValid && customerReport.hasChecked && customerReport.phone === cleanPhone;

  return (
    <DashboardLayout>
      <div className="w-full max-w-4xl mx-auto py-2 font-sans text-zinc-800 dark:text-zinc-200">
        
        {/* ================= BEXOBD PAGE BANNER ================= */}
        <section className="rounded-xl p-5 sm:p-6 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 mb-6 flex items-center gap-4" data-glass-host="">
          <GlassLayer tint={0.5} swell={false} />
          <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-center justify-center shrink-0">
            <ShoppingBag className="w-5 h-5 sm:w-6 sm:h-6 text-[#104b98] dark:text-sky-400" strokeWidth={1.5} />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">অর্ডার কনফার্মেশন</h1>
            <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 font-medium mt-0.5">আপনার অর্ডারটি নিচের তথ্য অনুযায়ী নিশ্চিত করুন</p>
          </div>
        </section>

        {currentStep === 'checkout_details' ? (
          
          /* ================= STEP 3: SIDE-BY-SIDE 2-COLUMN ORDER DETAILS INTERFACE ================= */
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            
            {/* LEFT COLUMN: Cart Product Card Summary */}
            <div className="lg:col-span-5 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 sm:p-5">
              
              {/* Product items */}
              <div className="space-y-4">
                {cartItems.map((item) => (
                  <div key={item.id} className="grid grid-cols-[80px_minmax(0,1fr)_42px] sm:grid-cols-[100px_minmax(0,1fr)_44px] gap-3 items-center pb-3 border-b border-zinc-100 dark:border-zinc-800 last:border-0 last:pb-0">
                    
                    {/* Thumbnail */}
                    <img 
                      src={item.image} 
                      alt={item.name} 
                      width="100"
                      height="100"
                      loading="lazy"
                      decoding="async"
                      className="w-full aspect-square object-contain rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                      referrerPolicy="no-referrer"
                    />

                    {/* Details */}
                    <div className="min-w-0 space-y-1">
                      <h4 className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-zinc-100 truncate">
                        {item.name}
                      </h4>
                      <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-300 tabular-nums">
                        পরিমাণ: <strong className="font-semibold text-zinc-900 dark:text-zinc-100">{toBengaliNumber(item.quantity || 1)} × ৳{toBengaliNumber(item.customer_price || 0)}</strong>
                      </p>
                      {item.color && item.color !== 'Default' && (
                        <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-300">
                          কালার: <strong className="font-semibold text-zinc-900 dark:text-zinc-100">{item.color}</strong>
                        </p>
                      )}
                      {item.size && item.size !== 'Default' && (
                        <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-300">
                          সাইজ: <strong className="font-semibold text-zinc-900 dark:text-zinc-100">{item.size}</strong>
                        </p>
                      )}
                      <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-300 tabular-nums">
                        মোট টাকা: <strong className="font-bold text-[#c2410c] dark:text-orange-400">৳{toBengaliNumber(((Number(item.customer_price) || 0) * (Number(item.quantity) || 1)))}</strong>
                      </p>
                    </div>

                    {/* Delete button */}
                    <GlassButton
                      type="button"
                      onClick={() => handleRemoveItem(item.id)}
                      className="w-9 h-10 sm:w-10 sm:h-10 border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-[8px] flex items-center justify-center transition-colors cursor-pointer shrink-0"
                      title="মুছে ফেলুন"
                     tint={0.5}>
                      <Trash2 className="w-4 h-4 sm:w-5 sm:h-5" strokeWidth={1.5} />
                    </GlassButton>
                  </div>
                ))}
              </div>

              {/* Subtotal line */}
              <div className="border-t border-zinc-200 dark:border-zinc-800 pt-3 mt-4">
                <p className="text-sm sm:text-base font-bold text-zinc-900 dark:text-zinc-100 flex justify-between items-center tabular-nums">
                  <span>সর্বমোট পণ্যের দাম:</span>
                  <span className="text-[#c2410c] dark:text-orange-400 font-bold text-base sm:text-lg">৳{toBengaliNumber(totalSubtotal)}</span>
                </p>
              </div>

            </div>

            {/* RIGHT COLUMN: Complete Checkout Form */}
            <div className="lg:col-span-7 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 sm:p-6">
              
              <form onSubmit={handlePreConfirmOrder} className="space-y-4 text-left">
                
                {/* 1. কাস্টমারের মোবাইল নং (১১ সংখ্যা)* */}
                <div>
                  <label className="block text-xs sm:text-sm font-semibold text-zinc-900 dark:text-zinc-100 mb-0.5">
                    কাস্টমারের মোবাইল নং (১১ সংখ্যা)<span className="text-rose-500">*</span>
                  </label>
                  <p className="text-[11px] text-rose-600 dark:text-rose-400 mb-1.5">
                    কাস্টমারের বিকল্প ফোন নম্বর থাকলে ডেলিভারি এড্রেস বক্সে লিখে দিবেন।
                  </p>
                  
                  <input
                    type="tel"
                    required
                    value={searchPhone}
                    onChange={(e) => setSearchPhone(e.target.value)}
                    placeholder="01XXXXXXXXX"
                    className="w-full border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 rounded-[10px] px-3.5 py-2.5 text-zinc-800 dark:text-zinc-200 focus:outline-hidden focus:border-[#c2410c] text-xs sm:text-sm font-mono tabular-nums"
                  />

                  {/* Inline Customer Report Result Badges below phone */}
                  <div className="flex items-center gap-1.5 text-xs text-zinc-700 dark:text-zinc-300 mt-2 tabular-nums">
                    <span className="font-semibold">কাস্টমার রিপোর্ট:</span>
                    <span>ডেলিভারি:</span>
                    <span className="inline-flex items-center justify-center bg-emerald-600 text-white text-xs font-semibold px-2 py-0.5 rounded-md min-w-[20px]">
                      {customerReport.hasChecked ? customerReport.deliveredCount : 0}
                    </span>
                    <span className="ml-1">রিটার্ন:</span>
                    <span className="inline-flex items-center justify-center bg-[#c2410c] text-white text-xs font-semibold px-2 py-0.5 rounded-md min-w-[20px]">
                      {customerReport.hasChecked ? customerReport.returnedCount : 0}
                    </span>
                  </div>
                </div>

                {/* 2. কাস্টমারের নাম* */}
                <div>
                  <label className="block text-xs sm:text-sm font-semibold text-zinc-900 dark:text-zinc-100 mb-1.5">
                    কাস্টমারের নাম<span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="যেমন: তানভীর আহমেদ"
                    className="w-full border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 rounded-[10px] px-3.5 py-2.5 text-zinc-800 dark:text-zinc-200 focus:outline-hidden focus:border-[#c2410c] text-xs sm:text-sm"
                  />
                </div>

                {/* কাস্টমারের জিমেইল / ইমেইল (অপশনাল) */}
                <div>
                  <label className="block text-xs sm:text-sm font-semibold text-zinc-900 dark:text-zinc-100 mb-1 flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <Mail className="w-4 h-4 text-[#104b98] dark:text-sky-400" strokeWidth={1.5} />
                      <span>কাস্টমারের জিমেইল / ইমেইল (অপশনাল)</span>
                    </span>
                    <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50 px-2 py-0.5 rounded-md border border-emerald-200/70 dark:border-emerald-800/60">
                      ইনভয়েস অটোরিসিভ
                    </span>
                  </label>
                  <input
                    type="email"
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                    placeholder="customer@gmail.com (যেমন: customer@example.com)"
                    className="w-full border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 rounded-[10px] px-3.5 py-2.5 text-zinc-800 dark:text-zinc-200 focus:outline-hidden focus:border-[#c2410c] text-xs sm:text-sm font-mono"
                  />
                  <p className="text-[11px] text-zinc-600 dark:text-zinc-300 mt-1.5 flex items-start gap-1.5 font-medium bg-zinc-50 dark:bg-zinc-900 p-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 leading-relaxed">
                    <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#104b98] dark:text-sky-400" strokeWidth={1.5} />
                    <span>কাস্টমারের ইমেইল দেওয়া হলে অর্ডার কনফার্মেশন, ডিজিটাল ইনভয়েস ও কুরিয়ার ট্র্যাকিং ডিটেইলস স্বয়ংক্রিয়ভাবে কাস্টমারের ইমেইলে পৌছে যাবে।</span>
                  </p>
                </div>

                {/* 3. কাস্টমারের জেলা * */}
                <div>
                  <label className="block text-xs sm:text-sm font-semibold text-zinc-900 dark:text-zinc-100 mb-1.5">
                    কাস্টমারের জেলা <span className="text-rose-500">*</span>
                  </label>
                  <select
                    required
                    value={selectedDistrict}
                    onChange={(e) => handleDistrictChange(e.target.value)}
                    className="w-full border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 rounded-[10px] px-3.5 py-2.5 text-zinc-800 dark:text-zinc-200 focus:outline-hidden focus:border-[#c2410c] text-xs sm:text-sm cursor-pointer"
                  >
                    <option value="">Select one</option>
                    {BANGLADESH_DISTRICTS.map((d) => (
                      <option key={d.name} value={d.name}>
                        {d.name} ({d.nameBn})
                      </option>
                    ))}
                  </select>
                </div>

                {/* 4. কাস্টমারের থানা/এরিয়া * */}
                <div>
                  <label className="block text-xs sm:text-sm font-semibold text-zinc-900 dark:text-zinc-100 mb-1.5">
                    কাস্টমারের থানা/এরিয়া <span className="text-rose-500">*</span>
                  </label>
                  <select
                    required
                    disabled={!selectedDistrict}
                    value={selectedThana}
                    onChange={(e) => handleThanaChange(e.target.value)}
                    className="w-full border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 rounded-[10px] px-3.5 py-2.5 text-zinc-800 dark:text-zinc-200 focus:outline-hidden focus:border-[#c2410c] text-xs sm:text-sm cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    <option value="">
                      {selectedDistrict ? 'Select Thana / Area' : 'Select district first'}
                    </option>
                    {availableThanas.map((th) => (
                      <option key={th.name} value={th.name}>
                        {th.nameBn} ({th.name})
                      </option>
                    ))}
                  </select>
                </div>

                {/* 5. ডেলিভারির ঠিকানা * */}
                <div>
                  <label className="block text-xs sm:text-sm font-semibold text-zinc-900 dark:text-zinc-100 mb-1">
                    ডেলিভারির ঠিকানা <span className="text-rose-500">*</span>
                  </label>
                  <textarea
                    required
                    rows={3}
                    value={deliveryAddress}
                    onChange={(e) => setDeliveryAddress(e.target.value)}
                    placeholder=""
                    className="w-full border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 rounded-[10px] px-3.5 py-2.5 text-zinc-800 dark:text-zinc-200 focus:outline-hidden focus:border-[#c2410c] text-xs sm:text-sm"
                  />
                  <p className="text-[11px] text-rose-600 dark:text-rose-400 mt-1">
                    কাস্টমার ঠিকানা স্পষ্ট এবং সঠিক করে লিখুন, অস্পষ্ট ঠিকানা দিলে ডেলিভারি লেট হয়।
                  </p>
                </div>

                {/* 6. কুরিয়ার চার্জ* */}
                <div>
                  <label className="block text-xs sm:text-sm font-semibold text-zinc-900 dark:text-zinc-100 mb-1">
                    কুরিয়ার চার্জ<span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="number"
                    required
                    readOnly
                    disabled
                    tabIndex={-1}
                    value={courierCharge}
                    onKeyDown={(e) => e.preventDefault()}
                    className="w-full border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-800/90 rounded-[10px] px-3.5 py-2.5 text-zinc-800 dark:text-zinc-200 focus:outline-hidden text-xs sm:text-sm font-mono tabular-nums font-bold cursor-not-allowed select-none"
                  />
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1 tabular-nums">
                    রেগুলার চার্জ: ঢাকা সিটি {toBengaliNumber(deliverySettings.dhaka_city_charge)} টাকা, সাব ঢাকা {toBengaliNumber(deliverySettings.sub_dhaka_charge)} টাকা এবং ঢাকার বাহিরে {toBengaliNumber(deliverySettings.outside_dhaka_charge)} টাকা। (জেলা ও থানা সিলেক্ট করলে অটোমেটিক ফিক্সড হয়ে যাবে)
                  </p>
                </div>

                {/* 7. চার্জ অগ্রিম নিয়েছেন?* */}
                <div>
                  <label className="block text-xs sm:text-sm font-semibold text-zinc-900 dark:text-zinc-100 mb-2">
                    চার্জ অগ্রিম নিয়েছেন?<span className="text-rose-500">*</span>
                  </label>
                  <div className="flex flex-wrap items-center gap-6">
                    <label className="flex items-center gap-2 text-xs sm:text-sm text-zinc-800 dark:text-zinc-200 cursor-pointer">
                      <input
                        type="radio"
                        name="advanceCharge"
                        value="yes"
                        checked={isAdvanceChargeCollected === 'yes'}
                        onChange={() => setIsAdvanceChargeCollected('yes')}
                        className="w-4 h-4 accent-[#c2410c]"
                      />
                      <span>হ্যাঁ</span>
                    </label>

                    <label
                      className={`flex items-center gap-2 text-xs sm:text-sm ${
                        isNewResellerMandatoryAdvance
                          ? 'text-zinc-400 dark:text-zinc-500 cursor-not-allowed opacity-75'
                          : 'text-zinc-800 dark:text-zinc-200 cursor-pointer'
                      }`}
                    >
                      <input
                        type="radio"
                        name="advanceCharge"
                        value="no"
                        disabled={isNewResellerMandatoryAdvance}
                        checked={!isNewResellerMandatoryAdvance && isAdvanceChargeCollected === 'no'}
                        onChange={() => {
                          if (!isNewResellerMandatoryAdvance) {
                            setIsAdvanceChargeCollected('no');
                          }
                        }}
                        className="w-4 h-4 accent-[#c2410c] disabled:cursor-not-allowed"
                      />
                      <span>
                        না
                        {isNewResellerMandatoryAdvance && (
                          <span className="ml-1.5 text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                            (প্রথম ২টি অর্ডার ডেলিভারি না হওয়া পর্যন্ত লক করা)
                          </span>
                        )}
                      </span>
                    </label>
                  </div>
                  <p className="text-[11px] text-zinc-600 dark:text-zinc-400 mt-1.5 leading-relaxed">
                    <strong className="font-semibold block mb-0.5 text-[#c2410c] dark:text-orange-400">
                      নতুন সেলারের ক্ষেত্রে প্রথম ২টি অর্ডারের ডেলিভারি চার্জ অগ্রিম দিতে হবে। দুইটি অর্ডার ডেলিভারি হলে তখন আর অগ্রিম দিতে হবে না।
                    </strong>
                    আপনি যদি ডেলিভারি চার্জ অগ্রিম নিয়ে থাকেন (হ্যাঁ সিলেক্ট করেন), তাহলে আপনার ওয়ালেট ব্যালেন্স থেকে ডেলিভারি চার্জ কেটে নেওয়া হবে এবং কাস্টমারের কাছ থেকে শুধু প্রোডাক্টের দাম কালেক্ট করা হবে। আর না দিলে তা ক্যাশ অন ডেলিভারির সাথে যোগ হয়ে যাবে।
                  </p>
                </div>

                {/* 8. কমেন্টস (অপশনাল) */}
                <div>
                  <label className="block text-xs sm:text-sm font-semibold text-zinc-900 dark:text-zinc-100 mb-1">
                    কমেন্টস (অপশনাল)
                  </label>
                  <textarea
                    rows={3}
                    value={orderComments}
                    onChange={(e) => setOrderComments(e.target.value)}
                    placeholder=""
                    className="w-full border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 rounded-[10px] px-3.5 py-2.5 text-zinc-800 dark:text-zinc-200 focus:outline-hidden focus:border-[#c2410c] text-xs sm:text-sm"
                  />
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">
                    অর্ডার সম্পর্কে কোন অতিরিক্ত নির্দেশনা থাকলে লিখুন।
                  </p>
                </div>

                {/* Total Summary Breakdown */}
                <div className="bg-zinc-50 dark:bg-zinc-900 rounded-xl p-3.5 space-y-2 text-xs border border-zinc-200 dark:border-zinc-800 my-2 tabular-nums">
                  <div className="flex justify-between items-center text-zinc-600 dark:text-zinc-400 pb-1.5 border-b border-zinc-200 dark:border-zinc-800">
                    <span>আপনার ওয়ালেট ব্যালেন্স:</span>
                    <div className="flex items-center gap-2">
                      <span className={`font-bold font-mono ${walletBalance < courierCharge && isAdvanceChargeCollected === 'yes' ? 'text-rose-600' : 'text-emerald-600 dark:text-emerald-400'}`}>
                        ৳{toBengaliNumber(walletBalance)}
                      </span>
                      {isAdvanceChargeCollected === 'yes' && walletBalance < courierCharge && (
                        <Link
                          to="/dashboard/add-balance"
                          className="text-[11px] bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold px-2.5 py-0.5 rounded-[8px] transition-colors"
                        >
                          + ব্যালেন্স অ্যাড করুন
                        </Link>
                      )}
                    </div>
                  </div>
                  <div className="flex justify-between text-zinc-600 dark:text-zinc-400 pt-0.5">
                    <span>পণ্যের পাইকারি খরচ (বেস প্রাইজ):</span>
                    <span className="font-semibold text-zinc-800 dark:text-zinc-200 font-mono">৳{toBengaliNumber(totalWholesale)}</span>
                  </div>
                  <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
                    <span>কাস্টমার বিক্রয়মূল্য:</span>
                    <span className="font-bold text-zinc-800 dark:text-zinc-200 font-mono">৳{toBengaliNumber(totalSubtotal)}</span>
                  </div>
                  <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
                    <span>কুরিয়ার চার্জ ({selectedDistrict ? `${selectedDistrict}` : 'বাংলাদেশ'}):</span>
                    <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                      {isAdvanceChargeCollected === 'yes' ? (
                        <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                          ৳{toBengaliNumber(courierCharge)} (ওয়ালেট থেকে অগ্রিম কর্তন)
                        </span>
                      ) : (
                        `৳${toBengaliNumber(courierCharge)} (ক্যাশ অন ডেলিভারিতে যুক্ত)`
                      )}
                    </span>
                  </div>
                  <div className="border-t border-zinc-200 dark:border-zinc-800 my-1" />
                  <div className="flex justify-between font-bold text-zinc-900 dark:text-zinc-50 text-xs sm:text-sm">
                    <span>কাস্টমার থেকে ক্যাশ কালেকশন (COD):</span>
                    <span className="text-[#c2410c] dark:text-orange-400 font-bold font-mono">৳{toBengaliNumber(codCollectionAmount)}</span>
                  </div>
                  {isAdvanceChargeCollected === 'yes' ? (
                    <p className="text-[10.5px] text-zinc-500 dark:text-zinc-400 -mt-1">
                      *(কাস্টমার অগ্রিম ডেলিভারি চার্জ পরিশোধ করায় ডেলিভারির সময় শুধু পণ্যের মূল্য ৳{toBengaliNumber(codCollectionAmount)} আদায় হবে)
                    </p>
                  ) : (
                    <p className="text-[10.5px] text-zinc-500 dark:text-zinc-400 -mt-1">
                      *(পণ্যের মূল্য ৳{toBengaliNumber(totalSubtotal)} + কুরিয়ার চার্জ ৳{toBengaliNumber(courierCharge)} সহ মোট আদায় হবে)
                    </p>
                  )}
                  <div className="flex justify-between text-emerald-700 dark:text-emerald-400 text-xs font-semibold pt-1 border-t border-zinc-200 dark:border-zinc-800">
                    <span>আপনার অর্জিত নিট প্রফিট (লাভ):</span>
                    <span className="text-sm font-bold font-mono text-emerald-700 dark:text-emerald-400">+৳{toBengaliNumber(estimatedProfit)}</span>
                  </div>
                  {isAdvanceChargeCollected === 'yes' && Number(courierCharge) > 0 && (
                    <div className="flex justify-between items-center text-[11px] font-semibold text-[#104b98] dark:text-sky-400 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 p-2 rounded-[8px]">
                      <span>সফল ডেলিভারির পর ওয়ালেটে ক্রেডিট হবে:</span>
                      <span className="font-bold font-mono">
                        ৳{toBengaliNumber(estimatedProfit + (Number(courierCharge) || 0))} (প্রফিট + ফেরতযোগ্য অগ্রিম চার্জ)
                      </span>
                    </div>
                  )}
                  <p className="text-[11px] text-zinc-600 dark:text-zinc-400 font-medium pt-1 border-t border-zinc-200 dark:border-zinc-800 leading-relaxed">
                    কুরিয়ারের সামনে পণ্য চেক করুন (পছন্দ না হলে রিটার্ন চার্জ নেই) · দুপুর ৩:০০ টার আগে অর্ডার একই দিনে ডিসপ্যাচ। প্রোডাক্টে সমস্যা/ত্রুটি থাকলে বাতিল বা রিটার্নে সম্পূর্ণ অগ্রিম ডেলিভারি চার্জ ওয়ালেটে রিফান্ড হবে; পণ্য ভালো থাকা সত্ত্বেও বিনা কারণে বাতিল/রিটার্ন হলে ডেলিভারি চার্জ কর্তন থাকবে।
                  </p>
                </div>

                {formError && (
                  <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-rose-700 dark:text-rose-300 text-xs sm:text-sm font-semibold flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" strokeWidth={1.5} />
                      <span>{formError}</span>
                    </div>
                    <GlassButton
                      type="button"
                      onClick={() => setFormError(null)}
                      className="text-rose-400 hover:text-rose-600 p-0.5 cursor-pointer"
                     tint={0.5}>
                      <X className="w-4 h-4" strokeWidth={1.5} />
                    </GlassButton>
                  </div>
                )}

                {/* 9. Primary Submit Button: অর্ডার কনফার্ম করুন */}
                <div className="pt-2">
                  <GlassButton
                    type="submit"
                    disabled={isSubmitting}
                    className="w-full bg-[#c2410c] hover:bg-[#9a3412] text-white font-bold py-3.5 text-base sm:text-lg rounded-[10px] transition-colors cursor-pointer text-center flex items-center justify-center gap-2 active:scale-[0.99] disabled:opacity-50"
                   material="tinted" tint={0.5}>
                    {isSubmitting ? (
                      <>
                        <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        <span>অর্ডার প্রসেস করা হচ্ছে...</span>
                      </>
                    ) : (
                      <span>অর্ডার কনফার্ম করুন ≫</span>
                    )}
                  </GlassButton>
                </div>

                <div className="pt-2 flex justify-start">
                  <GlassButton
                    type="button"
                    onClick={() => setCurrentStep('customer_report')}
                    className="text-xs text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 font-medium cursor-pointer"
                   tint={0.5}>
                    « কাস্টমার রিপোর্টে ফিরে যান
                  </GlassButton>
                </div>

              </form>

            </div>

          </div>

        ) : currentStep === 'customer_report' ? (
          
          /* ================= STEP 2: CUSTOMER REPORT VIEW ================= */
          <div className="max-w-[640px] mx-auto bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-6 sm:p-8 mt-2 text-left">
            
            {/* Title */}
            <h2 className="text-center font-bold text-xl sm:text-2xl text-zinc-900 dark:text-zinc-100 mb-3">
              কাস্টমার রিপোর্ট
            </h2>

            {/* Guidance Paragraph */}
            <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed text-justify sm:text-left mb-6 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] p-3.5">
              কাস্টমারটি অনলাইন থেকে কি পরিমান অর্ডার ডেলিভারি নিয়েছে এবং রিটার্ন করেছে সেই রিপোর্ট চেক করুন। কাস্টমার রিপোর্ট বিবেচনা করে দেখুন এই কাস্টমারকে প্রোডাক্ট পাঠালে রিটার্ন হওয়ার সম্ভাবনা কতটুকু এবং ডেলিভারি চার্জ অগ্রিম না নিয়ে প্রোডাক্ট পাঠানো যাবে কি না? বিষয়টি বিবেচনা করে অর্ডার প্লেস করুন।
            </p>

            {/* Phone Number Input Form */}
            <form onSubmit={handleCheckCustomerReport} className="space-y-2 mb-4">
              <div>
                <label className="block text-xs sm:text-sm font-semibold text-zinc-800 dark:text-zinc-200 mb-1.5">
                  কাস্টমারের মোবাইল নং (১১ সংখ্যা)
                </label>
                <input
                  type="tel"
                  required
                  value={searchPhone}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSearchPhone(val);
                  }}
                  placeholder="01XXXXXXXXX"
                  className={`w-full border bg-zinc-50 dark:bg-zinc-900 rounded-[10px] px-3.5 py-2.5 text-zinc-900 dark:text-zinc-100 focus:outline-hidden text-xs sm:text-sm font-mono tabular-nums transition-colors ${
                    isPhoneTooShort || isPhoneTooLong || isPhoneInvalidPrefix
                      ? 'border-rose-400 focus:border-rose-500 bg-rose-50/20'
                      : 'border-zinc-200 dark:border-zinc-700 focus:border-[#c2410c]'
                  }`}
                />
              </div>

              {/* Immediate Validation Error Message */}
              {isPhoneTooShort && (
                <div className="flex items-center gap-1.5 text-[11px] sm:text-xs text-rose-600 dark:text-rose-400 pt-0.5 font-medium">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                  <span>মোবাইল নম্বরটি ১১ ডিজিট হতে হবে (বর্তমানে {toBengaliNumber(cleanPhone.length)} ডিজিট রয়েছে)।</span>
                </div>
              )}
              {isPhoneTooLong && (
                <div className="flex items-center gap-1.5 text-[11px] sm:text-xs text-rose-600 dark:text-rose-400 pt-0.5 font-medium">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                  <span>মোবাইল নম্বর ১১ ডিজিটের বেশি হতে পারবে না (বর্তমানে {toBengaliNumber(cleanPhone.length)} ডিজিট)।</span>
                </div>
              )}
              {isPhoneInvalidPrefix && (
                <div className="flex items-center gap-1.5 text-[11px] sm:text-xs text-rose-600 dark:text-rose-400 pt-0.5 font-medium">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                  <span>সঠিক বাংলাদেশি মোবাইল নম্বর ০১ দিয়ে শুরু হতে হবে (যেমন: 017XXXXXXXX)।</span>
                </div>
              )}

              <GlassButton
                type="submit"
                disabled={isCheckingReport || !isPhoneValid}
                className="w-full bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold text-xs sm:text-sm py-3 px-4 rounded-[10px] transition-colors cursor-pointer flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed mt-3"
               material="tinted" tint={0.5}>
                {isCheckingReport ? (
                  <>
                    <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    <span>ডাটাবেজ থেকে রিপোর্ট অনুসন্ধান করা হচ্ছে...</span>
                  </>
                ) : (
                  <span>কাস্টমারের রিপোর্ট চেক করুন</span>
                )}
              </GlassButton>
            </form>

            {/* Results Display */}
            <div className="space-y-2.5 text-xs sm:text-sm text-zinc-800 dark:text-zinc-200 font-normal pt-2">
              <div className="flex items-center">
                <span>সর্বমোট ডেলিভারি নিয়েছে:</span>
                <span className="inline-flex items-center justify-center bg-[#059669] text-white text-xs font-semibold px-2.5 py-0.5 rounded-md mx-1.5 min-w-[24px] tabular-nums">
                  {customerReport.hasChecked && customerReport.phone === cleanPhone ? customerReport.deliveredCount : '—'}
                </span>
                <span>টি অর্ডার।</span>
              </div>

              <div className="flex items-center">
                <span>সর্বমোট রিটার্ন করেছে:</span>
                <span className="inline-flex items-center justify-center bg-[#c2410c] text-white text-xs font-semibold px-2.5 py-0.5 rounded-md mx-1.5 min-w-[24px] tabular-nums">
                  {customerReport.hasChecked && customerReport.phone === cleanPhone ? customerReport.returnedCount : '—'}
                </span>
                <span>টি অর্ডার।</span>
              </div>
            </div>

            {isOrderButtonVisible && (
              <div className="mt-5">
                <GlassButton
                  type="button"
                  onClick={() => setCurrentStep('checkout_details')}
                  className="w-full bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold text-sm sm:text-base py-3 px-4 rounded-[10px] transition-colors cursor-pointer text-center flex items-center justify-center gap-1.5"
                 material="tinted" tint={0.5}>
                  <span>অর্ডার করুন ≫</span>
                </GlassButton>
              </div>
            )}

            {/* Helper message if number was edited after check */}
            {isPhoneValid && !isOrderButtonVisible && (
              <p className="text-[11px] text-amber-600 dark:text-amber-400 mt-4 text-center font-medium">
                রিপোর্ট দেখতে এবং অর্ডার করতে &quot;কাস্টমারের রিপোর্ট চেক করুন&quot; বাটনে ক্লিক করুন।
              </p>
            )}

            {/* Back button to cart */}
            <div className="pt-3 flex justify-start">
              <GlassButton
                type="button"
                onClick={() => setCurrentStep('cart')}
                className="text-xs text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 font-medium cursor-pointer"
               tint={0.5}>
                « কার্ট তালিকায় ফিরে যান
              </GlassButton>
            </div>

          </div>

        ) : cartItems.length === 0 ? (
          
          /* Empty Cart State */
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-8 sm:p-12 text-center my-4">
            <div className="w-14 h-14 rounded-[10px] bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-500 dark:text-zinc-400 flex items-center justify-center mx-auto mb-4">
              <ShoppingBag className="w-7 h-7" strokeWidth={1.5} />
            </div>
            <h2 className="text-xl sm:text-2xl font-bold text-zinc-900 dark:text-zinc-100 mb-2">আপনার কার্ট খালি</h2>
            <p className="text-sm sm:text-base text-zinc-500 dark:text-zinc-400 mb-6">অর্ডার করতে আগে প্রোডাক্ট নির্বাচন করুন।</p>
            <Link
              to="/dashboard/products"
              className="inline-flex items-center justify-center bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold text-sm sm:text-base px-6 py-3 rounded-[10px] transition-colors cursor-pointer"
            >
              প্রোডাক্ট দেখুন
            </Link>
          </div>
        ) : (
          
          /* CART CARD LIST */
          <section className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 sm:p-7 sm:px-8" data-glass-host="">
            <GlassLayer tint={0.5} swell={false} />
            
            {/* List of Cart Items */}
            <div className="space-y-4 sm:space-y-6">
              {cartItems.map((item) => (
                <div 
                  key={item.id}
                  className="grid grid-cols-[94px_minmax(0,1fr)_42px] sm:grid-cols-[140px_minmax(0,1fr)_48px] gap-3 sm:gap-5 items-center pb-4 sm:pb-6 border-b border-zinc-200 dark:border-zinc-800 last:border-0 last:pb-0"
                >
                  {/* Item Image */}
                  <img 
                    src={item.image} 
                    alt={item.name} 
                    width="140"
                    height="140"
                    loading="lazy"
                    decoding="async"
                    className="w-full aspect-square object-contain rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                    referrerPolicy="no-referrer"
                  />

                  {/* Item Details */}
                  <div className="min-w-0 space-y-1 sm:space-y-1.5">
                    <h3 className="text-base sm:text-xl font-bold text-zinc-900 dark:text-zinc-100 truncate leading-tight">
                      {item.name}
                    </h3>
                    <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-300 tabular-nums">
                      পরিমাণ: <strong className="font-bold text-zinc-900 dark:text-zinc-100">{toBengaliNumber(item.quantity || 1)} × ৳{toBengaliNumber(item.customer_price || 0)}</strong>
                    </p>
                    {item.size && item.size !== 'Default' && (
                      <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-300">
                        সাইজ: <strong className="font-semibold text-zinc-900 dark:text-zinc-100">{item.size}</strong>
                      </p>
                    )}
                    {item.color && item.color !== 'Default' && (
                      <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-300">
                        কালার: <strong className="font-semibold text-zinc-900 dark:text-zinc-100">{item.color}</strong>
                      </p>
                    )}
                    <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-300 tabular-nums">
                      মোট টাকা: <strong className="font-bold text-[#c2410c] dark:text-orange-400">৳{toBengaliNumber(((Number(item.customer_price) || 0) * (Number(item.quantity) || 1)))}</strong>
                    </p>
                  </div>

                  {/* Delete Button */}
                  <GlassButton
                    type="button"
                    onClick={() => handleRemoveItem(item.id)}
                    className="w-10 h-10 sm:w-11 sm:h-11 border border-rose-200 dark:border-rose-800/60 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-[8px] flex items-center justify-center transition-colors cursor-pointer shrink-0"
                    aria-label="পণ্য মুছুন"
                    title="মুছে ফেলুন"
                   tint={0.5}>
                    <Trash2 className="w-4 h-4 sm:w-5 sm:h-5" strokeWidth={1.5} />
                  </GlassButton>
                </div>
              ))}
            </div>

            {/* Rule Divider */}
            <hr className="border-0 border-t border-zinc-200 dark:border-zinc-800 my-4 sm:my-6" />

            {/* Total Line */}
            <div className="flex justify-between items-center gap-3 text-base sm:text-xl font-bold text-zinc-900 dark:text-zinc-100">
              <span>সর্বমোট পণ্যের দাম:</span>
              <span className="text-[#c2410c] dark:text-orange-400 font-bold whitespace-nowrap tabular-nums">৳{toBengaliNumber(totalSubtotal)}</span>
            </div>

            {/* Order Notice */}
            <div className="my-5 sm:my-7 p-4 sm:p-5 text-center text-zinc-700 dark:text-zinc-300 text-xs sm:text-sm font-medium leading-relaxed rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
              আপনি যদি একসাথে একাধিক প্রোডাক্ট একসাথে অর্ডার করতে চান তাহলে কাঙ্ক্ষিত প্রোডাক্ট আবার অর্ডার তালিকায় যুক্ত করুন।
            </div>

            {/* Action Buttons */}
            <div className="flex items-center justify-between gap-3 sm:gap-4 pt-1">
              <Link
                to="/dashboard/products"
                className="flex-1 sm:flex-initial text-center bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-900 dark:text-zinc-100 font-semibold text-xs sm:text-base px-4 sm:px-6 py-3 min-h-[46px] rounded-[10px] transition-colors cursor-pointer flex items-center justify-center"
              >
                ≪ সিলেক্ট প্রোডাক্ট
              </Link>

              <GlassButton
                type="button"
                onClick={() => setShowTermsModal(true)}
                className="flex-1 sm:flex-initial text-center bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold text-xs sm:text-base px-4 sm:px-7 py-3 min-h-[46px] rounded-[10px] transition-colors cursor-pointer flex items-center justify-center"
               size="lg" material="tinted" tint={0.5}>
                অর্ডার করুন ≫
              </GlassButton>
            </div>

          </section>
        )}

        {/* ================= INSUFFICIENT WALLET BALANCE WARNING MODAL ================= */}
        {showInsufficientBalanceModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
            <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[12px] shadow-sm dark:shadow-none w-full max-w-[430px] p-6 sm:p-7 text-center relative">
              <GlassButton
                type="button"
                onClick={() => setShowInsufficientBalanceModal(false)}
                className="absolute top-4 right-4 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 p-1 cursor-pointer rounded-[8px]"
               tint={0.5}>
                <X className="w-5 h-5" strokeWidth={1.5} />
              </GlassButton>

              <div className="w-14 h-14 rounded-[10px] bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 flex items-center justify-center text-rose-600 dark:text-rose-400 mx-auto mb-4">
                <Wallet className="w-7 h-7" strokeWidth={1.5} />
              </div>

              <h3 className="text-base sm:text-lg font-bold text-rose-600 dark:text-rose-400 mb-2">
                আপনার ওয়ালেটে পর্যাপ্ত ব্যালেন্স নেই!
              </h3>

              <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed mb-4">
                {isNewResellerMandatoryAdvance
                  ? 'নতুন সেলারের ক্ষেত্রে প্রথম ২টি অর্ডারের ডেলিভারি চার্জ অগ্রিম দিতে হবে। দুইটি অর্ডার ডেলিভারি হলে তখন আর অগ্রিম দিতে হবে না।'
                  : 'আপনি ডেলিভারি চার্জ অগ্রিম (হ্যাঁ) সিলেক্ট করেছেন, যার জন্য আপনার ওয়ালেট ব্যালেন্স থেকে ডেলিভারি চার্জ কেটে নেওয়া হবে।'}
              </p>

              <div className="bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] p-3.5 text-xs space-y-1.5 mb-5 text-left">
                <div className="flex justify-between">
                  <span className="text-zinc-500 dark:text-zinc-400">আপনার বর্তমান ওয়ালেট ব্যালেন্স:</span>
                  <span className="font-bold text-zinc-900 dark:text-zinc-100 tabular-nums">৳{toBengaliNumber(walletBalance)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-500 dark:text-zinc-400">প্রয়োজনীয় ডেলিভারি চার্জ:</span>
                  <span className="font-bold text-rose-600 dark:text-rose-400 tabular-nums">৳{toBengaliNumber(courierCharge)}</span>
                </div>
                <div className="border-t border-zinc-200 dark:border-zinc-800 pt-1.5 flex justify-between font-bold">
                  <span className="text-zinc-700 dark:text-zinc-300">অর্ডার করতে ন্যূনতম অ্যাড করতে হবে:</span>
                  <span className="text-[#c2410c] dark:text-orange-400 tabular-nums">৳{toBengaliNumber(Math.max(0, courierCharge - walletBalance))}</span>
                </div>
              </div>

              <p className="text-xs text-[#059669] dark:text-emerald-400 font-semibold mb-5">
                অনুগ্রহ করে ব্যালেন্স অ্যাড / ডিপোজিট পেজ থেকে আপনার অ্যাকাউন্টে টাকা অ্যাড করে অর্ডারটি কনফার্ম করুন।
              </p>

              <div className="flex items-center justify-center gap-3">
                <GlassButton
                  type="button"
                  onClick={() => setShowInsufficientBalanceModal(false)}
                  className="px-4 py-2.5 bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200 rounded-[10px] text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                 material="tinted" tint={0.5}>
                  বন্ধ করুন
                </GlassButton>

                <GlassButton
                  type="button"
                  onClick={() => {
                    setShowInsufficientBalanceModal(false);
                    navigate('/dashboard/add-balance');
                  }}
                  className="px-5 py-2.5 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] text-xs sm:text-sm font-semibold transition-colors cursor-pointer flex items-center gap-1.5"
                 material="tinted" tint={0.5}>
                  <span>ব্যালেন্স অ্যাড করুন »</span>
                </GlassButton>
              </div>
            </div>
          </div>
        )}

        {/* ================= WARNING CONFIRMATION MODAL ================= */}
        {showConfirmWarningModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
            <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[12px] shadow-sm dark:shadow-none w-full max-w-[380px] p-6 sm:p-7 text-center relative">
              
              {/* Warning Icon */}
              <div className="w-14 h-14 rounded-[10px] bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 flex items-center justify-center text-amber-600 dark:text-amber-400 mx-auto mb-4">
                <AlertCircle className="w-7 h-7" strokeWidth={1.5} />
              </div>

              {/* Title */}
              <h3 className="text-lg sm:text-xl font-bold text-zinc-900 dark:text-zinc-100 mb-1.5">
                অর্ডার কনফার্ম করুন
              </h3>

              {/* Subtitle */}
              <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mb-6">
                অর্ডার কনফার্ম করতে চাচ্ছেন?
              </p>

              {/* Action Buttons */}
              <div className="flex items-center justify-center gap-3">
                <GlassButton
                  type="button"
                  onClick={() => setShowConfirmWarningModal(false)}
                  className="px-4 py-2 bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200 rounded-[10px] text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                 material="tinted" tint={0.5}>
                  বন্ধ করুন
                </GlassButton>

                <GlassButton
                  type="button"
                  onClick={handleFinalOrderSubmit}
                  disabled={isSubmitting}
                  className="px-4 py-2 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] text-xs sm:text-sm font-semibold transition-colors cursor-pointer flex items-center gap-1.5"
                 material="tinted" tint={0.5}>
                  {isSubmitting ? (
                    <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  ) : null}
                  <span>অর্ডার কনফার্ম করুন</span>
                </GlassButton>
              </div>

            </div>
          </div>
        )}

        {/* Terms & Notice Modal */}
        {showTermsModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 overflow-y-auto">
            <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-[12px] shadow-sm dark:shadow-none w-full max-w-xl p-6 sm:p-8 my-8 relative">
              
              {/* Close Button */}
              <GlassButton
                type="button"
                onClick={() => setShowTermsModal(false)}
                className="absolute top-4 right-4 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 p-1 cursor-pointer rounded-[8px] transition-colors"
                title="বন্ধ করুন"
               tint={0.5}>
                <X className="w-5 h-5" strokeWidth={1.5} />
              </GlassButton>

              {/* Title */}
              <div className="text-center font-bold text-lg sm:text-xl text-zinc-900 dark:text-zinc-100 mb-3">
                অর্ডার শর্তাবলী
              </div>

              {/* Call Confirmation Reminder */}
              <p className="text-center text-xs sm:text-[13px] font-medium text-[#059669] dark:text-emerald-400 leading-relaxed mb-5 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/50 rounded-[10px] p-3">
                রিটার্ন কমাতে কাস্টমারের নাম্বারে অবশ্যই কল করে অর্ডার কনফার্ম করবেন। নাম্বার বন্ধ বা কল রিসিভ করে না ইস্যু বেড়ে চলছে।
              </p>

              {/* Numbered Terms List */}
              <div className="space-y-3.5 my-4 text-zinc-700 dark:text-zinc-300">
                
                {/* Condition 1 */}
                <div className="flex items-start gap-2.5 text-xs sm:text-[13px] leading-snug">
                  <span className="text-[#104b98] dark:text-sky-400 font-bold shrink-0 tabular-nums">১.</span>
                  <span>নতুন সেলারের ক্ষেত্রে প্রথম ২ টি অর্ডারের ডেলিভারি চার্জ অগ্রিম দিতে হবে। দুইটি অর্ডার ডেলিভারি হলে তখন আর অগ্রিম দিতে হবে না।</span>
                </div>

                {/* Condition 2 */}
                <div className="flex items-start gap-2.5 text-xs sm:text-[13px] leading-snug">
                  <span className="text-[#104b98] dark:text-sky-400 font-bold shrink-0 tabular-nums">২.</span>
                  <span>ডেলিভারি ম্যান দাঁড়িয়ে থাকা অবস্থায় (ডেলিভারি ম্যানের সামনেই) প্রোডাক্টটি চেক করে নিতে হবে। প্রোডাক্টে সমস্যা বা ত্রুটি থাকলে কোম্পানি ডেলিভারি চার্জ বহন করবে এবং সম্পূর্ণ অগ্রিম ডেলিভারি চার্জ ওয়ালেটে ফেরত দেওয়া হবে। তবে প্রোডাক্ট ভালো থাকা সত্ত্বেও বিনা কারণে অর্ডার বাতিল বা রিটার্ন করলে ডেলিভারি চার্জ কর্তন থাকবে।</span>
                </div>

                {/* Condition 3 */}
                <div className="flex items-start gap-2.5 text-xs sm:text-[13px] leading-snug">
                  <span className="text-[#104b98] dark:text-sky-400 font-bold shrink-0 tabular-nums">৩.</span>
                  <span>ডেলিভারি ম্যান চলে আসার পর এক্সচেঞ্জ করে নিতে চাইলে সে ক্ষেত্রে ডেলিভারি চার্জ আবার দিতে হবে।</span>
                </div>

                {/* Condition 4 */}
                <div className="space-y-1 text-xs sm:text-[13px] leading-snug">
                  <div className="flex items-start gap-2.5">
                    <span className="text-[#104b98] dark:text-sky-400 font-bold shrink-0 tabular-nums">৪.</span>
                    <span>নিচের উল্লেখিত ক্যাটাগরির প্রোডাক্টের জন্য অবশ্যই কাস্টমারের নিকট থেকে ডেলিভারি চার্জ অগ্রিম নিতে হবে এবং আমাদের পেমেন্ট করে অর্ডার প্লেস করতে হবেঃ</span>
                  </div>
                  <p className="pl-6 text-[12px] text-zinc-900 dark:text-zinc-100 font-semibold">
                    (কাস্টমাইজড প্রিন্ট, ভঙ্গুর পণ্য ও বিশেষ প্রিমিয়াম আইটেম)
                  </p>
                  <p className="pl-6 text-[12px] sm:text-[12.5px] text-zinc-500 dark:text-zinc-400 leading-snug">
                    কারণঃ এই প্রোডাক্ট গুলো রিটার্ন হলে কাভার নষ্ট হয়ে যায়। পরবর্তীতে বিক্রয় উপযুক্ত থাকে না। চেষ্টা করবেন যেন রিটার্ন না আসে।
                  </p>
                </div>

              </div>

              {/* Bottom Agreement Text */}
              <p className="text-center text-xs sm:text-sm font-semibold text-zinc-800 dark:text-zinc-200 mt-6 mb-5">
                উপরোক্ত শর্তসমূহে রাজি থাকলে অর্ডার কনফার্ম করুন
              </p>

              {/* Agree Button at Bottom Right */}
              <div className="flex items-center justify-end">
                <GlassButton
                  type="button"
                  onClick={() => {
                    setShowTermsModal(false);
                    setCurrentStep('customer_report');
                  }}
                  className="bg-[#c2410c] hover:bg-[#9a3412] text-white text-xs sm:text-sm font-semibold py-2.5 px-5 rounded-[10px] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                 material="tinted" tint={0.5}>
                  <span>হ্যাঁ, রাজি আছি »</span>
                </GlassButton>
              </div>

            </div>
          </div>
        )}

      </div>
    </DashboardLayout>
  );
}
