import { useState, useEffect, useRef, type FormEvent } from 'react';
import { X, ShoppingBag, Truck, CheckCircle2, DollarSign, User, Phone, MapPin, Copy, Check, Mail, Info, AlertCircle } from 'lucide-react';
import { CatalogProduct, toBengaliNumber } from '../../data/categoryCatalog';
import { BANGLADESH_DISTRICTS, getThanasForDistrict } from '../../data/bangladeshGeoData';
import {
  getDeliveryChargeSettings,
  calculateDeliveryCharge,
  INITIAL_DELIVERY_CHARGE_SETTINGS,
  type DeliveryChargeSettings
} from '../../lib/deliveryChargeService';
import { walletLedgerService, invalidateWalletLedgerCache } from '../../lib/walletLedgerService';
import { useAuth } from '../../contexts/AuthContext';
import { supabase } from '../../lib/supabase';
import { GlassButton } from '@/components/liquid-glass';

interface QuickOrderModalProps {
  product: CatalogProduct | null;
  isOpen: boolean;
  onClose: () => void;
  onOrderSuccess: (orderData: any) => void;
  initialQuantity?: number;
  initialSellingPrice?: number;
  initialSize?: string;
  initialColor?: string;
}

export default function QuickOrderModal({
  product,
  isOpen,
  onClose,
  onOrderSuccess,
  initialQuantity = 1,
  initialSellingPrice,
  initialSize,
  initialColor
}: QuickOrderModalProps) {
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [selectedDistrict, setSelectedDistrict] = useState('Dhaka');
  const [selectedThana, setSelectedThana] = useState('Mirpur');
  const [quantity, setQuantity] = useState(initialQuantity || 1);
  const [sellingPrice, setSellingPrice] = useState<number>(
    initialSellingPrice !== undefined 
      ? initialSellingPrice 
      : product ? product.regular_price : 0
  );
  const [selectedSize, setSelectedSize] = useState<string>(
    initialSize || product?.sizes?.[0] || ''
  );
  const [selectedColor, setSelectedColor] = useState<string>(
    initialColor || product?.colors?.[0] || ''
  );
  const [courier, setCourier] = useState('Steadfast Courier');
  const [isAdvanceChargeCollected, setIsAdvanceChargeCollected] = useState<'yes' | 'no'>('no');
  const [orderComments, setOrderComments] = useState('');
  const [isSuccess, setIsSuccess] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const { user, profile } = useAuth();
  const activeUserId = user?.id || profile?.id || '';
  const [deliverySettings, setDeliverySettings] = useState<DeliveryChargeSettings>(INITIAL_DELIVERY_CHARGE_SETTINGS);
  const [walletBalance, setWalletBalance] = useState<number>(0);
  const [completedOrdersCount, setCompletedOrdersCount] = useState<number>(2);
  const checkoutAttemptRef = useRef<{ signature: string; idempotencyKey: string; orderNumber: string } | null>(null);

  useEffect(() => {
    if (isOpen) {
      checkoutAttemptRef.current = null;
      setFormError(null);
      setIsSuccess(false);
      setQuantity(initialQuantity || 1);
      setSellingPrice(
        initialSellingPrice !== undefined
          ? initialSellingPrice
          : product
          ? product.regular_price
          : 0
      );
      const validColors = (Array.isArray(product?.colors) ? product!.colors : [])
        .map((c) => String(c || '').trim())
        .filter((c) => Boolean(c) && c.toLowerCase() !== 'default');
      setSelectedSize(initialSize || product?.sizes?.[0] || '');
      setSelectedColor((initialColor && initialColor.toLowerCase() !== 'default' ? initialColor : '') || validColors[0] || '');

      getDeliveryChargeSettings()
        .then(setDeliverySettings)
        .catch((err) => console.error('Failed to fetch delivery settings:', err));

      if (activeUserId) {
        Promise.all([
          walletLedgerService.getUserBalance(activeUserId),
          walletLedgerService.getCompletedDeliveredOrdersCount(activeUserId)
        ])
          .then(([bal, cnt]) => {
            setWalletBalance(bal);
            setCompletedOrdersCount(cnt);
            if (cnt < 2) {
              setIsAdvanceChargeCollected('yes');
            }
          })
          .catch((err) => console.warn('QuickOrder wallet preload note:', err));
      }
    }
  }, [isOpen, product?.id, initialQuantity, initialSellingPrice, initialSize, initialColor, activeUserId]);

  if (!isOpen || !product) return null;

  const isMandatoryAdvance = completedOrdersCount < 2;
  const deliveryCharge = calculateDeliveryCharge(selectedDistrict, selectedThana, deliverySettings);
  const unitWholesale = product.reseller_price;
  const unitSelling = Number(sellingPrice) || 0;
  const totalWholesale = unitWholesale * quantity;
  const totalCustomerPrice = unitSelling * quantity;
  const resellerProfit = unitSelling >= unitWholesale ? Math.max(0, totalCustomerPrice - totalWholesale) : 0;
  const mustPayAdvance = isMandatoryAdvance || isAdvanceChargeCollected === 'yes';
  const grandTotalWithDelivery = mustPayAdvance ? totalCustomerPrice : (totalCustomerPrice + deliveryCharge);

  const handleDistrictChange = (dName: string) => {
    setSelectedDistrict(dName);
    const thanas = getThanasForDistrict(dName);
    if (thanas.length > 0) {
      setSelectedThana(thanas[0].name);
    } else {
      setSelectedThana('');
    }
  };

  const handlePlaceOrder = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!customerName.trim() || !customerPhone.trim() || !customerAddress.trim()) {
      setFormError('অনুগ্রহ করে কাস্টমারের নাম, মোবাইল নম্বর এবং সম্পূর্ণ ঠিকানা পূরণ করুন।');
      return;
    }
    if (!(Number(unitWholesale) > 0)) {
      setFormError('এই প্রোডাক্টের পাইকারি দাম লোড হয়নি। পেজ রিলোড দিয়ে আবার চেষ্টা করুন।');
      return;
    }
    if (unitSelling < unitWholesale) {
      setFormError(`বিক্রয় মূল্য পাইকারি মূল্যের (৳${toBengaliNumber(unitWholesale)}) কম হতে পারবে না।`);
      return;
    }
    setIsSubmitting(true);

    try {
      let liveBal = walletBalance;
      let liveCompleted = completedOrdersCount;
      if (activeUserId) {
        const [freshBal, freshCnt] = await Promise.all([
          walletLedgerService.getUserBalance(activeUserId),
          walletLedgerService.getCompletedDeliveredOrdersCount(activeUserId)
        ]);
        liveBal = freshBal;
        liveCompleted = freshCnt;
        setWalletBalance(freshBal);
        setCompletedOrdersCount(freshCnt);
      }

      const finalMustPayAdvance = liveCompleted < 2 || isAdvanceChargeCollected === 'yes';
      if (finalMustPayAdvance && deliveryCharge > 0 && liveBal < deliveryCharge) {
        setFormError(
          `অগ্রিম ডেলিভারি চার্জ (৳${toBengaliNumber(deliveryCharge)}) পরিশোধের জন্য আপনার ওয়ালেটে পর্যাপ্ত ব্যালেন্স নেই (বর্তমান ব্যালেন্স: ৳${toBengaliNumber(liveBal)})। অনুগ্রহ করে ড্যাশবোর্ড থেকে ব্যালেন্স অ্যাড করুন।`
        );
        setIsSubmitting(false);
        return;
      }

      const attemptSignature = JSON.stringify({
        uid: activeUserId,
        productId: product.id,
        qty: quantity,
        price: unitSelling,
        phone: customerPhone.trim(),
        district: selectedDistrict,
        thana: selectedThana,
        address: customerAddress.trim(),
        size: selectedSize,
        color: selectedColor,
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
        total_items: quantity,
        product_subtotal: totalCustomerPrice,
        wholesale_subtotal: totalWholesale,
        delivery_charge: deliveryCharge,
        total_amount: finalMustPayAdvance ? totalCustomerPrice : (totalCustomerPrice + deliveryCharge),
        customer_name: customerName.trim(),
        customer_phone: customerPhone.trim(),
        customer_email: customerEmail.trim(),
        delivery_district: selectedDistrict,
        delivery_area: selectedThana,
        delivery_address: customerAddress.trim(),
        payment_method: 'Cash on Delivery',
        payment_status: 'Pending',
        order_status: 'Pending',
        delivery_status: 'Not Processed',
        profit: resellerProfit,
        advance_delivery_charge: false,
        notes: orderComments.trim()
      };

      const fallbackColor = (product.colors || []).find((c) => Boolean(c) && c.toLowerCase() !== 'default') || '';
      const colorDisplay = selectedColor && selectedColor.toLowerCase() !== 'default' ? selectedColor : fallbackColor;
      const fullProductName = colorDisplay && !product.name.includes(colorDisplay)
        ? `${product.name} - ${colorDisplay}`
        : product.name;

      const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      if (!product.id || !uuidRegex.test(product.id)) {
        throw new Error('এই প্রোডাক্টটির ডাটাবেজ আইডি সঠিক নয়। অনুগ্রহ করে পেজ রিফ্রেশ করে আবার চেষ্টা করুন।');
      }

      const itemsPayload = [{
        product_id: product.id,
        product_name: fullProductName,
        product_image: product.image_url,
        category_name: colorDisplay ? `কালার: ${colorDisplay} | সাইজ: ${selectedSize || 'M'}` : (selectedSize ? `সাইজ: ${selectedSize}` : undefined),
        subcategory_name: product.code ? String(product.code) : undefined,
        quantity: quantity,
        unit_price: unitSelling,
        subtotal: totalCustomerPrice,
        wholesale_price: unitWholesale,
        selling_price: unitSelling,
        profit: resellerProfit
      }];

      const { createSecureOrder } = await import('../../lib/orderCreationService');
      const created = await createSecureOrder(orderPayload, itemsPayload);
      const orderId = created.orderId;
      const order_number = created.order_number || attemptOrderNumber;
      const serverDeliveryCharge = Number(created.delivery_charge ?? deliveryCharge);

      if (finalMustPayAdvance && activeUserId && serverDeliveryCharge > 0) {
        try {
          await walletLedgerService.recordOrderAdvanceCharge({
            userId: activeUserId,
            amount: serverDeliveryCharge,
            orderNumber: order_number,
            customerName: customerName.trim()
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

      checkoutAttemptRef.current = null;
      if (activeUserId) invalidateWalletLedgerCache(activeUserId);
      window.dispatchEvent(new CustomEvent('bexo_wallet_updated', { detail: { userId: activeUserId } }));
      window.dispatchEvent(new Event('bexo_orders_updated'));
      window.dispatchEvent(new Event('bexo_order_placed'));
      onOrderSuccess({ order_number });
      setIsSuccess(true);
      setTimeout(() => {
        setIsSuccess(false);
        onClose();
      }, 1800);
    } catch (err: any) {
      setFormError('অর্ডার সাবমিট করতে সমস্যা হয়েছে: ' + (err.message || 'Error'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-zinc-950/65 overflow-y-auto">
      <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-2xl w-full max-w-xl overflow-hidden shadow-xl my-8">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-[10px] bg-[#c2410c] text-white flex items-center justify-center">
              <ShoppingBag className="w-5 h-5" strokeWidth={1.5} />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-zinc-900 dark:text-zinc-50">
                কাস্টমার পার্সেল বুকিং (Place Order)
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
                কোড: #{product.code} | পাইকারি: ৳{toBengaliNumber(product.reseller_price)}
              </p>
            </div>
          </div>
          <GlassButton
            onClick={onClose}
            className="p-2 rounded-[10px] text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-200/60 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
           tint={0.5}>
            <X className="w-5 h-5" strokeWidth={1.5} />
          </GlassButton>
        </div>

        {/* Content */}
        {isSuccess ? (
          <div className="p-10 text-center flex flex-col items-center justify-center">
            <div className="w-14 h-14 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-600 dark:text-emerald-400 rounded-2xl flex items-center justify-center mb-4">
              <CheckCircle2 className="w-8 h-8" strokeWidth={1.5} />
            </div>
            <h3 className="text-xl font-bold text-zinc-900 dark:text-zinc-50 mb-2">
              অর্ডার সফলভাবে কনফার্ম করা হয়েছে
            </h3>
            <p className="text-sm text-zinc-600 dark:text-zinc-400 mb-3">
              কুরিয়ার পার্সেল তৈরি হয়েছে এবং &quot;অর্ডার লিস্ট&quot; এ যুক্ত হয়েছে।
            </p>
            <div className="p-3 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 rounded-[10px] text-emerald-700 dark:text-emerald-300 text-sm font-bold tabular-nums">
              আপনার সম্ভাব্য নিট প্রফিট: ৳{toBengaliNumber(resellerProfit)}
            </div>
          </div>
        ) : (
          <form onSubmit={handlePlaceOrder} className="p-5 sm:p-6 space-y-4 max-h-[75vh] overflow-y-auto custom-scrollbar">
            {/* Product Summary Row */}
            <div className="flex items-center gap-3 p-3 bg-zinc-50 dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800">
              <img
                src={product.image_url}
                alt={product.name}
                className="w-16 h-16 object-contain bg-white dark:bg-zinc-950 rounded-lg border border-zinc-200 dark:border-zinc-800 shrink-0"
                referrerPolicy="no-referrer"
              />
              <div className="flex-1 min-w-0">
                <h4 className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-zinc-50 truncate">
                  {product.name}
                </h4>
                <div className="flex items-center gap-3 mt-1 text-xs tabular-nums">
                  <span className="text-zinc-500 dark:text-zinc-400">
                    পাইকারি: <strong className="text-zinc-900 dark:text-zinc-100">৳{toBengaliNumber(product.reseller_price)}</strong>
                  </span>
                  <span className="text-zinc-500 dark:text-zinc-400">
                    খুচরা: <strong className="text-emerald-600 dark:text-emerald-400">৳{toBengaliNumber(product.regular_price)}</strong>
                  </span>
                </div>
              </div>
            </div>

            {/* Customer Details */}
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  কাস্টমারের নাম *
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" strokeWidth={1.5} />
                  <input
                    type="text"
                    required
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="যেমন: তানভীর আহমেদ"
                    className="w-full pl-9 pr-3 py-2 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs sm:text-sm text-zinc-900 dark:text-zinc-50 focus:outline-hidden focus:border-[#c2410c]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  কাস্টমারের মোবাইল নম্বর *
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" strokeWidth={1.5} />
                  <input
                    type="tel"
                    required
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="017XXXXXXXX"
                    className="w-full pl-9 pr-3 py-2 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs sm:text-sm text-zinc-900 dark:text-zinc-50 focus:outline-hidden focus:border-[#c2410c] tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1 flex items-center justify-between">
                  <span className="flex items-center gap-1">
                    <Mail className="w-3.5 h-3.5 text-[#104b98] dark:text-sky-400" strokeWidth={1.5} />
                    <span>কাস্টমারের জিমেইল / ইমেইল (অপশনাল)</span>
                  </span>
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" strokeWidth={1.5} />
                  <input
                    type="email"
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                    placeholder="customer@gmail.com"
                    className="w-full pl-9 pr-3 py-2 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs sm:text-sm text-zinc-900 dark:text-zinc-50 focus:outline-hidden focus:border-[#c2410c] font-mono"
                  />
                </div>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1 flex items-center gap-1 font-medium">
                  <Info className="w-3 h-3 shrink-0 text-[#104b98] dark:text-sky-400" strokeWidth={1.5} />
                  <span>ইমেইল দিলে ইনভয়েস ও কুরিয়ার ট্র্যাকিং ডিটেইলস স্বয়ংক্রিয়ভাবে ইমেইলে পৌছে যাবে।</span>
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  কাস্টমারের সম্পূর্ণ ডেলিভারি ঠিকানা *
                </label>
                <div className="relative">
                  <MapPin className="w-4 h-4 text-zinc-400 absolute left-3 top-3" strokeWidth={1.5} />
                  <textarea
                    rows={2}
                    required
                    value={customerAddress}
                    onChange={(e) => setCustomerAddress(e.target.value)}
                    placeholder="বাসা/হোল্ডিং নং, রোড, থানা, জেলা..."
                    className="w-full pl-9 pr-3 py-2 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs sm:text-sm text-zinc-900 dark:text-zinc-50 focus:outline-hidden focus:border-[#c2410c]"
                  />
                </div>
              </div>
            </div>

            {/* Sizes & Colors (if available) */}
            <div className="grid grid-cols-2 gap-3">
              {product.sizes && product.sizes.length > 0 && (
                <div>
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                    সাইজ নির্বাচন করুন
                  </label>
                  <select
                    value={selectedSize}
                    onChange={(e) => setSelectedSize(e.target.value)}
                    className="w-full px-3 py-2 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs text-zinc-900 dark:text-zinc-50 focus:outline-hidden focus:border-[#c2410c]"
                  >
                    {product.sizes.map((s, idx) => (
                      <option key={idx} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
              )}

              {(() => {
                const validColors = (Array.isArray(product.colors) ? product.colors : [])
                  .map((c) => String(c || '').trim())
                  .filter((c) => Boolean(c) && c.toLowerCase() !== 'default');
                if (validColors.length === 0) return null;
                return (
                  <div>
                    <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                      কালার নির্বাচন করুন
                    </label>
                    <select
                      value={selectedColor}
                      onChange={(e) => setSelectedColor(e.target.value)}
                      className="w-full px-3 py-2 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs text-zinc-900 dark:text-zinc-50 focus:outline-hidden focus:border-[#c2410c]"
                    >
                      {validColors.map((c, idx) => (
                        <option key={idx} value={c}>{c}</option>
                      ))}
                    </select>
                  </div>
                );
              })()}
            </div>

            {/* Delivery District & Thana & Reseller Selling Price */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  জেলা নির্বাচন করুন *
                </label>
                <select
                  value={selectedDistrict}
                  onChange={(e) => handleDistrictChange(e.target.value)}
                  className="w-full px-3 py-2 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs text-zinc-900 dark:text-zinc-50 focus:outline-hidden focus:border-[#c2410c]"
                  required
                >
                  {BANGLADESH_DISTRICTS.map((d) => (
                    <option key={d.name} value={d.name}>{d.nameBn} ({d.name})</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  থানা / উপজেলা নির্বাচন করুন *
                </label>
                <select
                  value={selectedThana}
                  onChange={(e) => setSelectedThana(e.target.value)}
                  className="w-full px-3 py-2 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs text-zinc-900 dark:text-zinc-50 focus:outline-hidden focus:border-[#c2410c]"
                  required
                >
                  {getThanasForDistrict(selectedDistrict).map((t) => (
                    <option key={t.name} value={t.name}>{t.nameBn} ({t.name})</option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  কাস্টমার সেলিং মূল্য (৳)
                </label>
                <input
                  type="number"
                  required
                  min={product.reseller_price}
                  value={sellingPrice}
                  onChange={(e) => setSellingPrice(Number(e.target.value))}
                  className="w-full px-3 py-2 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs sm:text-sm font-bold text-emerald-700 dark:text-emerald-400 focus:outline-hidden focus:border-[#c2410c] tabular-nums"
                />
              </div>
            </div>

            {/* Quantity control */}
            <div className="flex items-center justify-between p-3 bg-zinc-50 dark:bg-zinc-900 rounded-[10px] border border-zinc-200 dark:border-zinc-800">
              <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">অর্ডার পরিমাণ (Quantity)</span>
              <div className="flex items-center gap-2">
                <GlassButton
                  type="button"
                  onClick={() => setQuantity(Math.max(1, quantity - 1))}
                  className="w-7 h-7 rounded-[8px] bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 font-bold text-sm cursor-pointer"
                 size="sm" material="tinted" tint={0.5}>
                  -
                </GlassButton>
                <span className="w-8 text-center text-sm font-bold text-zinc-900 dark:text-zinc-50 tabular-nums">{quantity}</span>
                <GlassButton
                  type="button"
                  onClick={() => setQuantity(quantity + 1)}
                  className="w-7 h-7 rounded-[8px] bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 font-bold text-sm cursor-pointer"
                 size="sm" material="tinted" tint={0.5}>
                  +
                </GlassButton>
              </div>
            </div>

            {/* Advance Delivery Charge & Optional Comments */}
            <div className="space-y-3 pt-1">
              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                  চার্জ অগ্রিম নিয়েছেন? * {isMandatoryAdvance && <span className="text-[#c2410c] dark:text-orange-400">(প্রথম ২ অর্ডারে বাধ্যতামূলক)</span>}
                </label>
                <div className="flex items-center gap-5">
                  <label className="flex items-center gap-2 text-xs text-zinc-800 dark:text-zinc-200 cursor-pointer">
                    <input
                      type="radio"
                      name="quickAdvanceCharge"
                      value="yes"
                      checked={mustPayAdvance}
                      onChange={() => setIsAdvanceChargeCollected('yes')}
                      className="w-4 h-4 accent-[#c2410c]"
                    />
                    <span className="tabular-nums">হ্যাঁ (ওয়ালেট থেকে ৳{toBengaliNumber(deliveryCharge)} পরিশোধ)</span>
                  </label>
                  <label className={`flex items-center gap-2 text-xs ${isMandatoryAdvance ? 'opacity-45 cursor-not-allowed' : 'text-zinc-800 dark:text-zinc-200 cursor-pointer'}`}>
                    <input
                      type="radio"
                      name="quickAdvanceCharge"
                      value="no"
                      disabled={isMandatoryAdvance}
                      checked={!mustPayAdvance}
                      onChange={() => setIsAdvanceChargeCollected('no')}
                      className="w-4 h-4 accent-[#c2410c]"
                    />
                    <span>না (COD-তে যুক্ত)</span>
                  </label>
                </div>
                {mustPayAdvance && (
                  <p className="mt-1.5 text-[11px] font-medium text-zinc-500 dark:text-zinc-400 tabular-nums">
                    আপনার বর্তমান ওয়ালেট ব্যালেন্স: ৳{toBengaliNumber(walletBalance)}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  কমেন্টস (অপশনাল)
                </label>
                <textarea
                  rows={2}
                  value={orderComments}
                  onChange={(e) => setOrderComments(e.target.value)}
                  placeholder="অর্ডার সম্পর্কে কোন অতিরিক্ত নির্দেশনা থাকলে লিখুন..."
                  className="w-full px-3 py-2 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs text-zinc-900 dark:text-zinc-50 focus:outline-hidden focus:border-[#c2410c]"
                />
              </div>
            </div>

            {/* Summary Box */}
            <div className="p-3.5 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl space-y-1.5 text-xs tabular-nums">
              <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
                <span>প্রোডাক্ট মোট পাইকারি খরচ:</span>
                <span className="font-semibold text-zinc-900 dark:text-zinc-100">৳{toBengaliNumber(totalWholesale)}</span>
              </div>
              <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
                <span>কাস্টমার বিক্রয়মূল্য:</span>
                <span className="font-semibold text-zinc-900 dark:text-zinc-100">৳{toBengaliNumber(totalCustomerPrice)}</span>
              </div>
              <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
                <span>ডেলিভারি চার্জ:</span>
                <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                  ৳{toBengaliNumber(deliveryCharge)} ({mustPayAdvance ? 'অগ্রিম পরিশোধ' : 'COD অন্তর্ভুক্ত'})
                </span>
              </div>
              <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
                <span>কাস্টমার থেকে ক্যাশ কালেকশন (COD):</span>
                <span className="font-bold text-[#c2410c] dark:text-orange-400">৳{toBengaliNumber(grandTotalWithDelivery)}</span>
              </div>
              <div className="flex justify-between pt-1.5 border-t border-zinc-200 dark:border-zinc-800 font-bold text-sm">
                <span className="text-zinc-800 dark:text-zinc-200">আপনার নিট প্রফিট (লাভ):</span>
                <span className="text-emerald-700 dark:text-emerald-400">
                  +৳{toBengaliNumber(resellerProfit)}
                </span>
              </div>
              {mustPayAdvance && deliveryCharge > 0 && (
                <div className="flex justify-between items-center text-[11px] font-semibold text-zinc-700 dark:text-zinc-300 bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 p-2 rounded-[8px]">
                  <span>সফল ডেলিভারির পর ওয়ালেটে ক্রেডিট হবে:</span>
                  <span className="font-bold text-[#104b98] dark:text-sky-400">
                    ৳{toBengaliNumber(resellerProfit + deliveryCharge)} (প্রফিট + ফেরতযোগ্য চার্জ)
                  </span>
                </div>
              )}
              <p className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium pt-1">
                কুরিয়ারের সামনে পণ্য চেক করুন (পছন্দ না হলে রিটার্ন চার্জ নেই)। প্রোডাক্টে সমস্যা/ত্রুটি থাকলে বাতিল বা রিটার্নে সম্পূর্ণ অগ্রিম ডেলিভারি চার্জ ওয়ালেটে রিফান্ড হবে; পণ্য ভালো থাকা সত্ত্বেও বিনা কারণে বাতিল/রিটার্ন হলে ডেলিভারি চার্জ কর্তন থাকবে।
              </p>
            </div>

            {formError && (
              <div className="p-3 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/60 rounded-[10px] flex items-start gap-2 text-xs font-medium text-rose-700 dark:text-rose-300">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" strokeWidth={1.5} />
                <span>{formError}</span>
              </div>
            )}

            {/* Submit */}
            <div className="flex items-center justify-end gap-3 pt-3 border-t border-zinc-200 dark:border-zinc-800">
              <GlassButton
                type="button"
                onClick={onClose}
                className="px-5 py-2.5 rounded-[10px] border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 text-xs font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
               tint={0.5}>
                বাতিল
              </GlassButton>
              <GlassButton
                type="submit"
                disabled={isSubmitting}
                className="px-6 py-2.5 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] text-xs sm:text-sm font-semibold transition-colors flex items-center gap-2 cursor-pointer disabled:opacity-60"
               material="tinted" tint={0.5}>
                <Truck className="w-4 h-4" strokeWidth={1.5} />
                <span>{isSubmitting ? 'প্রসেসিং...' : 'অর্ডার কনফার্ম করুন'}</span>
              </GlassButton>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
