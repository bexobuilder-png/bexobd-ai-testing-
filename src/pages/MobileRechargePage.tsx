import React, { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { 
  Smartphone, 
  Wifi, 
  FileText, 
  Clock, 
  CheckCircle2, 
  XCircle, 
  AlertCircle, 
  Search, 
  RefreshCw, 
  CreditCard, 
  Wallet, 
  ArrowLeft,
  Copy,
  Check,
  ChevronDown,
  ChevronRight
} from 'lucide-react';
import bexoWallet3dImg from '../assets/images/bexo_pay_wallet_3d_1794866744918.jpg';
import bexoSupportAvatarImg from '../assets/images/bexo_support_avatar_1794866745235.jpg';
import DashboardLayout from '../components/dashboard/DashboardLayout';
import AddBalanceModal from '../components/dashboard/AddBalanceModal';
import { useAuth } from '../contexts/AuthContext';
import { 
  submitMobileRecharge, 
  submitWifiBill, 
  getUserMobileRecharges, 
  getUserWifiBills, 
  getUserRechargeStats,
  detectOperator, 
  MobileRechargeRequest, 
  WifiBillRequest, 
  OperatorName, 
  PaymentSource, 
  RechargeStats 
} from '../lib/rechargeService';
import { 
  getPaymentMethods, 
  PaymentMethod,
  getGlobalPaymentSettings,
  GlobalPaymentSettings,
  DEFAULT_GLOBAL_PAYMENT_SETTINGS 
} from '../lib/videoPaymentService';
import { GlassButton } from '@/components/liquid-glass';

type TabType = 'home' | 'recharge' | 'wifi' | 'recharge-report' | 'wifi-report';

const OPERATORS: { name: OperatorName; label: string }[] = [
  { name: 'Grameenphone', label: 'Grameenphone (গ্রামীণফোন)' },
  { name: 'Robi', label: 'Robi (রবি)' },
  { name: 'Banglalink', label: 'Banglalink (বাংলালিংক)' },
  { name: 'Airtel', label: 'Airtel (এয়ারটেল)' },
  { name: 'Teletalk', label: 'Teletalk (টেলিটক)' },
];

const PRESET_AMOUNTS = [20, 50, 100, 200, 500, 1000];

const POPULAR_ISPS = [
  'Link3 Technologies',
  'Dot Internet',
  'Amber IT',
  'Carnival Internet',
  'SamOnline',
  'Triangle Services',
  'ICC Communication',
  'Antaranga Dot Net',
  'অন্যান্য (Other ISP)'
];

/* Custom 3D-styled vector icons matching the BexoPay reference cards */
const IconMiniWallet3D = ({ className = 'w-9 h-9' }: { className?: string }) => (
  <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
    <defs>
      <linearGradient id="mw_card" x1="12" y1="6" x2="34" y2="20" gradientUnits="userSpaceOnUse">
        <stop stopColor="#38BDF8" />
        <stop offset="1" stopColor="#1D4ED8" />
      </linearGradient>
      <linearGradient id="mw_body" x1="6" y1="14" x2="40" y2="42" gradientUnits="userSpaceOnUse">
        <stop stopColor="#FBBF24" />
        <stop offset="0.55" stopColor="#F97316" />
        <stop offset="1" stopColor="#EA580C" />
      </linearGradient>
    </defs>
    <rect x="11" y="7" width="24" height="14" rx="3" transform="rotate(-7 11 7)" fill="url(#mw_card)" />
    <rect x="6" y="14" width="32" height="25" rx="6" fill="url(#mw_body)" />
    <rect x="27" y="22" width="13" height="9" rx="4.5" fill="#FDE68A" />
    <circle cx="32.5" cy="26.5" r="2.2" fill="#B45309" />
  </svg>
);

const IconMobileRecharge3D = ({ className = 'w-12 h-12 sm:w-14 sm:h-14' }: { className?: string }) => (
  <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
    <defs>
      <linearGradient id="mr_phone" x1="12" y1="6" x2="44" y2="56" gradientUnits="userSpaceOnUse">
        <stop stopColor="#1E40AF" />
        <stop offset="1" stopColor="#0F172A" />
      </linearGradient>
      <linearGradient id="mr_screen" x1="15" y1="10" x2="41" y2="50" gradientUnits="userSpaceOnUse">
        <stop stopColor="#38BDF8" />
        <stop offset="1" stopColor="#1D4ED8" />
      </linearGradient>
      <linearGradient id="mr_btn" x1="34" y1="30" x2="56" y2="52" gradientUnits="userSpaceOnUse">
        <stop stopColor="#FB923C" />
        <stop offset="1" stopColor="#EA580C" />
      </linearGradient>
    </defs>
    <rect x="12" y="6" width="31" height="50" rx="6" fill="url(#mr_phone)" />
    <rect x="15" y="11" width="25" height="39" rx="3.5" fill="url(#mr_screen)" />
    <rect x="23" y="8" width="9" height="1.8" rx="0.9" fill="#60A5FA" />
    <path d="M23.5 22.5c-.8 0-1.5.7-1.5 1.5 0 6.2 5 11.2 11.2 11.2.8 0 1.5-.7 1.5-1.5v-2.4c0-.7-.5-1.3-1.2-1.4l-2.3-.4c-.6-.1-1.2.2-1.5.7l-.7 1c-1.8-.9-3.2-2.3-4.1-4.1l1-.7c.5-.3.8-.9.7-1.5l-.4-2.3c-.1-.7-.7-1.1-1.4-1.1h-1.3z" fill="white" />
    <circle cx="45" cy="41" r="11" fill="url(#mr_btn)" stroke="white" strokeWidth="2.5" />
    <path d="M45 46V36m0 0l-4 4m4-4l4 4" stroke="white" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const IconBillPayment3D = ({ className = 'w-12 h-12 sm:w-14 sm:h-14' }: { className?: string }) => (
  <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
    <defs>
      <linearGradient id="bp_doc" x1="10" y1="8" x2="46" y2="54" gradientUnits="userSpaceOnUse">
        <stop stopColor="#2563EB" />
        <stop offset="1" stopColor="#1E3A8A" />
      </linearGradient>
      <linearGradient id="bp_bolt" x1="34" y1="22" x2="56" y2="56" gradientUnits="userSpaceOnUse">
        <stop stopColor="#FDE047" />
        <stop offset="0.55" stopColor="#F59E0B" />
        <stop offset="1" stopColor="#EA580C" />
      </linearGradient>
    </defs>
    <path d="M12 12a4 4 0 014-4h24a4 4 0 014 4v40l-4-3-4 3-4-3-4 3-4-3-4 3-4-3-4 3V12z" fill="url(#bp_doc)" />
    <rect x="17" y="13" width="22" height="10" rx="2" fill="white" fillOpacity="0.95" />
    <text x="28" y="21" textAnchor="middle" fill="#1D4ED8" fontSize="8" fontWeight="700" fontFamily="sans-serif">BILL</text>
    <rect x="18" y="28" width="14" height="3" rx="1.5" fill="#93C5FD" />
    <rect x="18" y="35" width="18" height="3" rx="1.5" fill="#93C5FD" />
    <rect x="18" y="42" width="12" height="3" rx="1.5" fill="#93C5FD" />
    <path d="M47 20L33 39h9l-3 17 17-22h-9l0-14z" fill="url(#bp_bolt)" stroke="white" strokeWidth="1.8" strokeLinejoin="round" />
  </svg>
);

const IconResellingDashboard3D = ({ className = 'w-12 h-12 sm:w-14 sm:h-14' }: { className?: string }) => (
  <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
    <defs>
      <linearGradient id="rd_frame" x1="8" y1="10" x2="56" y2="48" gradientUnits="userSpaceOnUse">
        <stop stopColor="#3B82F6" />
        <stop offset="1" stopColor="#1E3A8A" />
      </linearGradient>
      <linearGradient id="rd_arrow" x1="14" y1="36" x2="50" y2="18" gradientUnits="userSpaceOnUse">
        <stop stopColor="#F97316" />
        <stop offset="1" stopColor="#FACC15" />
      </linearGradient>
    </defs>
    <rect x="7" y="10" width="50" height="36" rx="5" fill="url(#rd_frame)" />
    <rect x="10" y="13" width="44" height="29" rx="2.5" fill="#F8FAFC" />
    <rect x="25" y="46" width="14" height="6" fill="#1E40AF" />
    <rect x="19" y="51" width="26" height="4" rx="2" fill="#1D4ED8" />
    <rect x="16" y="30" width="5" height="9" rx="1.2" fill="#2563EB" />
    <rect x="24" y="26" width="5" height="13" rx="1.2" fill="#3B82F6" />
    <rect x="32" y="23" width="5" height="16" rx="1.2" fill="#1D4ED8" />
    <rect x="40" y="19" width="5" height="20" rx="1.2" fill="#0EA5E9" />
    <path d="M15 29l11-7 7 4 13-9m0 0h-6m6 0v6" stroke="url(#rd_arrow)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const IconRechargeReport3D = ({ className = 'w-12 h-12 sm:w-14 sm:h-14' }: { className?: string }) => (
  <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
    <defs>
      <linearGradient id="rr_board" x1="10" y1="8" x2="46" y2="56" gradientUnits="userSpaceOnUse">
        <stop stopColor="#2563EB" />
        <stop offset="1" stopColor="#1E3A8A" />
      </linearGradient>
    </defs>
    <rect x="10" y="11" width="34" height="45" rx="5" fill="url(#rr_board)" />
    <rect x="14" y="16" width="26" height="36" rx="2.5" fill="white" />
    <rect x="20" y="7" width="14" height="7" rx="3" fill="#60A5FA" stroke="white" strokeWidth="1.5" />
    <rect x="18" y="22" width="18" height="3" rx="1.5" fill="#3B82F6" />
    <rect x="18" y="29" width="14" height="3" rx="1.5" fill="#93C5FD" />
    <rect x="18" y="36" width="11" height="3" rx="1.5" fill="#93C5FD" />
    <circle cx="44" cy="43" r="12" fill="white" />
    <path d="M44 31a12 12 0 0112 12H44V31z" fill="#F97316" />
    <path d="M44 43h12a12 12 0 11-12-12v12z" fill="#2563EB" />
  </svg>
);

const IconBillReport3D = ({ className = 'w-12 h-12 sm:w-14 sm:h-14' }: { className?: string }) => (
  <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
    <defs>
      <linearGradient id="br_board" x1="10" y1="8" x2="46" y2="56" gradientUnits="userSpaceOnUse">
        <stop stopColor="#0284C7" />
        <stop offset="1" stopColor="#1E3A8A" />
      </linearGradient>
    </defs>
    <rect x="10" y="11" width="34" height="45" rx="5" fill="url(#br_board)" />
    <rect x="14" y="16" width="26" height="36" rx="2.5" fill="white" />
    <rect x="20" y="7" width="14" height="7" rx="3" fill="#38BDF8" stroke="white" strokeWidth="1.5" />
    <rect x="18" y="22" width="18" height="3" rx="1.5" fill="#0EA5E9" />
    <rect x="18" y="29" width="14" height="3" rx="1.5" fill="#BAE6FD" />
    <rect x="18" y="36" width="12" height="3" rx="1.5" fill="#BAE6FD" />
    <circle cx="44" cy="43" r="12" fill="#22C55E" stroke="white" strokeWidth="2.5" />
    <path d="M38.5 43.5l3.5 3.5 7.5-8" stroke="white" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const IconBalanceStatement3D = ({ className = 'w-12 h-12 sm:w-14 sm:h-14' }: { className?: string }) => (
  <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
    <defs>
      <linearGradient id="bs_wallet" x1="8" y1="14" x2="46" y2="50" gradientUnits="userSpaceOnUse">
        <stop stopColor="#3B82F6" />
        <stop offset="1" stopColor="#1D4ED8" />
      </linearGradient>
      <linearGradient id="bs_coin" x1="36" y1="26" x2="56" y2="54" gradientUnits="userSpaceOnUse">
        <stop stopColor="#FDE047" />
        <stop offset="1" stopColor="#F59E0B" />
      </linearGradient>
    </defs>
    <rect x="12" y="10" width="26" height="12" rx="3" fill="#0EA5E9" />
    <rect x="8" y="16" width="36" height="30" rx="6" fill="url(#bs_wallet)" />
    <rect x="30" y="26" width="15" height="10" rx="5" fill="#60A5FA" />
    <circle cx="35.5" cy="31" r="2" fill="white" />
    <circle cx="46" cy="36" r="10" fill="url(#bs_coin)" stroke="white" strokeWidth="2" />
    <text x="46" y="40" textAnchor="middle" fill="#92400E" fontSize="11" fontWeight="700" fontFamily="sans-serif">৳</text>
    <circle cx="39" cy="46" r="9.5" fill="url(#bs_coin)" stroke="white" strokeWidth="2" />
    <text x="39" y="50" textAnchor="middle" fill="#92400E" fontSize="10.5" fontWeight="700" fontFamily="sans-serif">৳</text>
  </svg>
);

const VALID_RECHARGE_TABS: TabType[] = ['home', 'recharge', 'wifi', 'recharge-report', 'wifi-report'];

const resolveTabFromUrl = (rawTab: string | null): TabType => {
  if (rawTab && VALID_RECHARGE_TABS.includes(rawTab as TabType)) {
    return rawTab as TabType;
  }
  return 'home';
};

export default function MobileRechargePage() {
  const { user, profile } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  // Active view: synced with ?tab= so browser Back/Forward returns cleanly between BexoPay views
  const [activeTab, setActiveTab] = useState<TabType>(() => resolveTabFromUrl(searchParams.get('tab')));

  useEffect(() => {
    const nextTab = resolveTabFromUrl(searchParams.get('tab'));
    setActiveTab(nextTab);
    if (nextTab === 'home') {
      setRechargeStep(1);
      setWifiStep(1);
    }
  }, [searchParams]);

  const handleSelectTab = (
    nextTab: TabType,
    options?: { replace?: boolean; resetStep?: boolean }
  ) => {
    setActiveTab(nextTab);
    if (options?.resetStep) {
      if (nextTab === 'recharge') setRechargeStep(1);
      if (nextTab === 'wifi') setWifiStep(1);
    }
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (nextTab === 'home') {
          next.delete('tab');
        } else {
          next.set('tab', nextTab);
        }
        return next;
      },
      { replace: options?.replace }
    );
  };
  
  const [stats, setStats] = useState<RechargeStats>({
    walletBalance: 0,
    totalRechargeAmount: 0,
    totalWifiBillAmount: 0,
    totalCommission: 0,
    totalRechargeCount: 0,
    totalWifiBillCount: 0
  });

  const [rechargeList, setRechargeList] = useState<MobileRechargeRequest[]>([]);
  const [wifiList, setWifiList] = useState<WifiBillRequest[]>([]);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [isAddBalanceOpen, setIsAddBalanceOpen] = useState(false);
  
  // Mobile Recharge Form State (Step 1 = Input, Step 2 = Confirmation)
  const [rechargeStep, setRechargeStep] = useState<1 | 2>(1);
  const [recipientNumber, setRecipientNumber] = useState('');
  const [operator, setOperator] = useState<OperatorName | ''>('');
  const [amount, setAmount] = useState<string>('');
  const [rechargePaySource, setRechargePaySource] = useState<PaymentSource>('WALLET');
  const [rechargeSenderNumber, setRechargeSenderNumber] = useState('');
  const [rechargeTrxId, setRechargeTrxId] = useState('');

  // WiFi Bill Form State (Step 1 = Input, Step 2 = Confirmation)
  const [wifiStep, setWifiStep] = useState<1 | 2>(1);
  const [ispName, setIspName] = useState<string>('');
  const [customIsp, setCustomIsp] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [billMonth, setBillMonth] = useState('চলতি মাস (Current Month)');
  const [wifiAmount, setWifiAmount] = useState<string>('');
  const [wifiPaySource, setWifiPaySource] = useState<PaymentSource>('WALLET');
  const [wifiSenderNumber, setWifiSenderNumber] = useState('');
  const [wifiTrxId, setWifiTrxId] = useState('');
  const [wifiNotes, setWifiNotes] = useState('');


  // Search & Filter State for Reports
  const [reportSearch, setReportSearch] = useState('');
  const [reportStatusFilter, setReportStatusFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all');
  const [copiedId, setCopiedId] = useState('');

  // Success Modal
  const [successModal, setSuccessModal] = useState<{ 
    isOpen: boolean; 
    title: string; 
    desc: string; 
    type: 'recharge' | 'wifi' 
  }>({
    isOpen: false,
    title: '',
    desc: '',
    type: 'recharge'
  });

  const [globalSettings, setGlobalSettings] = useState<GlobalPaymentSettings>(DEFAULT_GLOBAL_PAYMENT_SETTINGS);

  useEffect(() => {
    if (user?.id) {
      loadData();
    }

    const handleSync = () => {
      if (user?.id) {
        loadData();
      }
    };

    window.addEventListener('bexo_wallet_updated', handleSync);
    window.addEventListener('bexo_add_balance_updated', handleSync);
    window.addEventListener('bexo_orders_updated', handleSync);
    window.addEventListener('bexo_recharge_created', handleSync);
    window.addEventListener('bexo_recharge_status_updated', handleSync);
    window.addEventListener('bexo_payment_settings_updated', handleSync);
    window.addEventListener('bexo_video_payment_updated', handleSync);

    return () => {
      window.removeEventListener('bexo_wallet_updated', handleSync);
      window.removeEventListener('bexo_add_balance_updated', handleSync);
      window.removeEventListener('bexo_orders_updated', handleSync);
      window.removeEventListener('bexo_recharge_created', handleSync);
      window.removeEventListener('bexo_recharge_status_updated', handleSync);
      window.removeEventListener('bexo_payment_settings_updated', handleSync);
      window.removeEventListener('bexo_video_payment_updated', handleSync);
    };
  }, [user?.id]);

  // Operator auto-detection when phone number is typed
  useEffect(() => {
    if (recipientNumber.length >= 3) {
      const detected = detectOperator(recipientNumber);
      if (detected) {
        setOperator(detected);
      }
    }
  }, [recipientNumber]);

  const loadData = async () => {
    if (!user?.id) return;
    setLoading(true);
    setErrorMessage('');
    try {
      const [statsData, recharges, wifiBills, methods, settingsData] = await Promise.all([
        getUserRechargeStats(user.id),
        getUserMobileRecharges(user.id),
        getUserWifiBills(user.id),
        getPaymentMethods().catch(() => []),
        getGlobalPaymentSettings().catch(() => DEFAULT_GLOBAL_PAYMENT_SETTINGS)
      ]);
      setStats(statsData);
      setRechargeList(recharges);
      setWifiList(wifiBills);
      setPaymentMethods(methods.filter(m => m.is_active));
      setGlobalSettings(settingsData);
    } catch (err: any) {
      console.error('Failed to load recharge data:', err);
      setErrorMessage(err.message || 'ডাটা লোড করতে সমস্যা হয়েছে।');
    } finally {
      setLoading(false);
    }
  };

  const copyToClipboard = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(''), 2000);
  };


  // Step 1 validation -> Proceed to Step 2
  const handleRechargeNextStep = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');

    const cleanNumber = recipientNumber.replace(/[^0-9]/g, '');
    if (cleanNumber.length !== 11 || !cleanNumber.startsWith('01')) {
      setErrorMessage('সঠিক ১১ ডিজিটের বাংলাদেশী মোবাইল নম্বর দিন (যেমন: 01712345678)');
      return;
    }

    if (!operator) {
      setErrorMessage('দয়া করে মোবাইল অপারেটর নির্বাচন করুন');
      return;
    }

    const numericAmount = Number(amount);
    if (!numericAmount || numericAmount < 10) {
      setErrorMessage('সঠিক রিচার্জের পরিমাণ লিখুন (সর্বনিম্ন ৳ ১০)');
      return;
    }

    setRechargeStep(2);
  };

  // Step 2 confirmation -> Submit to Database
  const handleRechargeSubmit = async () => {
    if (!user?.id || !operator) return;
    setErrorMessage('');

    const numericAmount = Number(amount);
    if (rechargePaySource === 'WALLET' && stats.walletBalance < numericAmount) {
      setErrorMessage(`আপনার ওয়ালেট ব্যালেন্স অপর্যাপ্ত! বর্তমান ব্যালেন্স ৳ ${stats.walletBalance.toFixed(2)}, প্রয়োজন ৳ ${numericAmount.toFixed(2)}। বিকাশ/নগদ নির্বাচন করুন অথবা ওয়ালেটে টাকা যোগ করুন।`);
      return;
    }

    if (rechargePaySource !== 'WALLET') {
      if (!rechargeSenderNumber || !rechargeTrxId) {
        setErrorMessage('বিকাশ/নগদ পেমেন্টের সেন্ডার নম্বর এবং TrxID প্রদান করুন।');
        return;
      }
    }

    setSubmitting(true);
    try {
      const cleanNumber = recipientNumber.replace(/[^0-9]/g, '');
      const result = await submitMobileRecharge({
        userId: user.id,
        userName: profile?.personal_name || profile?.business_name || 'Bexo Reseller',
        userEmail: profile?.email,
        resellerPhone: profile?.mobile_number,
        recipientNumber: cleanNumber,
        operator: operator as OperatorName,
        simType: 'Prepaid',
        amount: numericAmount,
        paymentSource: rechargePaySource,
        senderNumber: rechargeSenderNumber || cleanNumber,
        trxId: rechargeTrxId
      });

      // Clear Form & reset to step 1
      setRecipientNumber('');
      setOperator('');
      setAmount('');
      setRechargeSenderNumber('');
      setRechargeTrxId('');
      setRechargeStep(1);

      setSuccessModal({
        isOpen: true,
        title: 'মোবাইল রিচার্জ সফলভাবে গ্রহণ করা হয়েছে!',
        desc: `নম্বর: ${cleanNumber} (${operator}) | পরিমাণ: ৳ ${numericAmount} | ট্রানজেকশন ID: ${result.id}`,
        type: 'recharge'
      });

      void loadData().catch((refreshErr) => {
        console.warn('Post-recharge refresh warning:', refreshErr);
      });
    } catch (err: any) {
      console.error(err);
      setErrorMessage(err.message || 'রিচার্জ সাবমিট করতে সমস্যা হয়েছে।');
    } finally {
      setSubmitting(false);
    }
  };

  // WiFi Step 1 validation -> Proceed to Step 2
  const handleWifiNextStep = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');

    const resolvedIsp = ispName === 'অন্যান্য (Other ISP)' ? customIsp.trim() : ispName;
    if (!resolvedIsp) {
      setErrorMessage('দয়া করে ইন্টারনেট সেবাদাতা (ISP) নির্বাচন করুন');
      return;
    }

    if (!customerId.trim()) {
      setErrorMessage('গ্রাহক / ক্লায়েন্ট আইডি প্রদান করুন');
      return;
    }

    const cleanPhone = customerPhone.replace(/[^0-9]/g, '');
    if (cleanPhone.length !== 11 || !cleanPhone.startsWith('01')) {
      setErrorMessage('সঠিক ১১ ডিজিটের মোবাইল নম্বর প্রদান করুন');
      return;
    }

    const numericAmount = Number(wifiAmount);
    if (!numericAmount || numericAmount < 50) {
      setErrorMessage('সর্বনিম্ন বিলের পরিমাণ ৳ ৫০');
      return;
    }

    setWifiStep(2);
  };

  // WiFi Step 2 confirmation -> Submit to Database
  const handleWifiSubmit = async () => {
    if (!user?.id) return;
    setErrorMessage('');

    const numericAmount = Number(wifiAmount);
    if (wifiPaySource === 'WALLET' && stats.walletBalance < numericAmount) {
      setErrorMessage(`আপনার ওয়ালেট ব্যালেন্স অপর্যাপ্ত! বর্তমান ব্যালেন্স ৳ ${stats.walletBalance.toFixed(2)}, প্রয়োজন ৳ ${numericAmount.toFixed(2)}। বিকাশ/নগদ নির্বাচন করুন অথবা ওয়ালেটে টাকা যোগ করুন।`);
      return;
    }

    if (wifiPaySource !== 'WALLET') {
      if (!wifiSenderNumber || !wifiTrxId) {
        setErrorMessage('বিকাশ/নগদ পেমেন্টের সেন্ডার নম্বর এবং TrxID প্রদান করুন।');
        return;
      }
    }

    setSubmitting(true);
    try {
      const resolvedIsp = ispName === 'অন্যান্য (Other ISP)' ? customIsp.trim() : ispName;
      const cleanPhone = customerPhone.replace(/[^0-9]/g, '');

      const result = await submitWifiBill({
        userId: user.id,
        userName: profile?.personal_name || profile?.business_name || 'Bexo Reseller',
        userEmail: profile?.email,
        resellerPhone: profile?.mobile_number,
        ispName: resolvedIsp,
        customerId: customerId.trim(),
        customerPhone: cleanPhone,
        billMonth,
        amount: numericAmount,
        paymentSource: wifiPaySource,
        senderNumber: wifiSenderNumber || cleanPhone,
        trxId: wifiTrxId,
        notes: wifiNotes
      });

      // Clear Form & reset step
      setIspName('');
      setCustomIsp('');
      setCustomerId('');
      setCustomerPhone('');
      setWifiAmount('');
      setWifiNotes('');
      setWifiSenderNumber('');
      setWifiTrxId('');
      setWifiStep(1);

      setSuccessModal({
        isOpen: true,
        title: 'ওয়াইফাই বিল রিকোয়েস্ট সফলভাবে গৃহীত হয়েছে!',
        desc: `আইএসপি: ${resolvedIsp} | গ্রাহক আইডি: ${customerId.trim()} | পরিমাণ: ৳ ${numericAmount} | আইডি: ${result.id}`,
        type: 'wifi'
      });

      void loadData().catch((refreshErr) => {
        console.warn('Post-wifi-bill refresh warning:', refreshErr);
      });
    } catch (err: any) {
      console.error(err);
      setErrorMessage(err.message || 'ওয়াইফাই বিল সাবমিট করতে সমস্যা হয়েছে।');
    } finally {
      setSubmitting(false);
    }
  };


  // Filtered reports
  const filteredRecharges = rechargeList.filter(item => {
    const matchesSearch = 
      item.recipientNumber.includes(reportSearch) || 
      item.trxId?.toLowerCase().includes(reportSearch.toLowerCase()) ||
      item.id.toLowerCase().includes(reportSearch.toLowerCase());
    const matchesStatus = reportStatusFilter === 'all' || item.status === reportStatusFilter;
    return matchesSearch && matchesStatus;
  });

  const filteredWifiBills = wifiList.filter(item => {
    const matchesSearch = 
      item.customerId.toLowerCase().includes(reportSearch.toLowerCase()) || 
      item.customerPhone.includes(reportSearch) ||
      item.ispName.toLowerCase().includes(reportSearch.toLowerCase()) ||
      item.trxId?.toLowerCase().includes(reportSearch.toLowerCase());
    const matchesStatus = reportStatusFilter === 'all' || item.status === reportStatusFilter;
    return matchesSearch && matchesStatus;
  });

  return (
    <>
    <DashboardLayout>
      <div className="min-h-[calc(100vh-64px)] md:min-h-[calc(100vh-80px)] bg-[#fafaf9] dark:bg-[#09090b] -mx-3 sm:-mx-4 md:-mx-5 -mt-3 sm:-mt-4 md:-mt-5 p-3 sm:p-5 md:p-6 font-sans">

        {/* Global Error Notice */}
        {errorMessage && (
          <div className="max-w-5xl mx-auto mb-4 p-3.5 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 rounded-xl text-xs flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.5} />
            <div className="flex-1 font-medium">{errorMessage}</div>
            <GlassButton onClick={() => setErrorMessage('')} className="text-red-400 hover:text-red-600 font-bold cursor-pointer" tint={0.5}>×</GlassButton>
          </div>
        )}

        {/* ============================================================== */}
        {/* VIEW A: BEXOPAY HOME                                           */}
        {/* ============================================================== */}
        {activeTab === 'home' && (
          <div className="w-full max-w-5xl mx-auto space-y-4 sm:space-y-5">

            {/* 1. BEXOPAY HERO HEADER */}
            <div className="rounded-xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 p-5 sm:p-7">
              <div className="flex items-center justify-between gap-4 sm:gap-8">
                {/* Left: Brand Title, Subtitle, Balance Action */}
                <div className="flex-1 min-w-0 space-y-3">
                  <div>
                    <h1 className="text-2xl sm:text-4xl font-bold tracking-tight leading-none select-none">
                      <span className="text-zinc-900 dark:text-white">Bexo</span>
                      <span className="text-[#c2410c]">Pay</span>
                    </h1>
                    <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 font-medium mt-2 leading-snug max-w-md">
                      দ্রুত, নিরাপদ ও নির্ভরযোগ্য ডিজিটাল পেমেন্ট সার্ভিস
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 pt-1">
                    <GlassButton
                      type="button"
                      onClick={() => setIsAddBalanceOpen(true)}
                      title="ব্যালেন্স যোগ করুন"
                      className="inline-flex items-center gap-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 hover:border-[#c2410c]/50 rounded-[10px] px-3.5 py-2.5 cursor-pointer transition-colors text-left"
                     material="tinted" tint={0.5}>
                      <IconMiniWallet3D className="w-7 h-7 sm:w-9 sm:h-9 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 leading-tight">
                          মোট ব্যালেন্স
                        </div>
                        <div className="text-base sm:text-xl font-bold text-zinc-900 dark:text-white font-mono tabular-nums tracking-tight leading-tight">
                          ৳ {stats.walletBalance.toFixed(2)}
                        </div>
                      </div>
                      <span className="ml-1 w-6 h-6 rounded-md bg-[#c2410c] text-white text-sm font-bold flex items-center justify-center shrink-0">
                        +
                      </span>
                    </GlassButton>
                  </div>
                </div>

                {/* Right: Wallet Illustration */}
                <div className="shrink-0 flex items-center justify-center">
                  <img
                    src={bexoWallet3dImg}
                    alt="BexoPay Digital Wallet"
                    referrerPolicy="no-referrer"
                    className="w-20 h-20 sm:w-36 sm:h-36 object-cover rounded-xl border border-zinc-200 dark:border-zinc-800"
                  />
                </div>
              </div>
            </div>

            {/* 2. 6 QUICK ACTION GRID CARDS */}
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">

              {/* Card 1: মোবাইল রিচার্জ */}
              <GlassButton
                type="button"
                onClick={() => handleSelectTab('recharge', { resetStep: true })}
                className="text-left bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 hover:border-[#c2410c]/50 rounded-xl p-3.5 sm:p-5 min-h-[108px] sm:min-h-[124px] transition-colors cursor-pointer group flex items-center gap-3"
               material="tinted" tint={0.5}>
                <div className="shrink-0">
                  <IconMobileRecharge3D className="w-10 h-10 sm:w-12 sm:h-12" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-bold text-[13px] sm:text-base text-zinc-900 dark:text-white leading-tight">
                    মোবাইল রিচার্জ
                  </div>
                  <div className="text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400 leading-snug mt-1">
                    সকল অপারেটরের রিচার্জ করুন
                  </div>
                </div>
                <span className="w-7 h-7 rounded-[8px] bg-zinc-100 dark:bg-zinc-900 group-hover:bg-[#c2410c] text-zinc-600 dark:text-zinc-300 group-hover:text-white flex items-center justify-center transition-colors shrink-0">
                  <ChevronRight className="w-4 h-4" strokeWidth={1.5} />
                </span>
              </GlassButton>

              {/* Card 2: বিল পেমেন্ট */}
              <GlassButton
                type="button"
                onClick={() => handleSelectTab('wifi', { resetStep: true })}
                className="text-left bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 hover:border-[#104b98]/50 rounded-xl p-3.5 sm:p-5 min-h-[108px] sm:min-h-[124px] transition-colors cursor-pointer group flex items-center gap-3"
               material="tinted" tint={0.5}>
                <div className="shrink-0">
                  <IconBillPayment3D className="w-10 h-10 sm:w-12 sm:h-12" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-bold text-[13px] sm:text-base text-zinc-900 dark:text-white leading-tight">
                    বিল পেমেন্ট
                  </div>
                  <div className="text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400 leading-snug mt-1">
                    ওয়াইফাই, বিদ্যুৎ ও অন্যান্য বিল
                  </div>
                </div>
                <span className="w-7 h-7 rounded-[8px] bg-zinc-100 dark:bg-zinc-900 group-hover:bg-[#104b98] text-zinc-600 dark:text-zinc-300 group-hover:text-white flex items-center justify-center transition-colors shrink-0">
                  <ChevronRight className="w-4 h-4" strokeWidth={1.5} />
                </span>
              </GlassButton>

              {/* Card 3: রিসেলিং ড্যাশবোর্ড */}
              <GlassButton
                type="button"
                onClick={() => navigate('/dashboard')}
                className="text-left bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 hover:border-[#c2410c]/50 rounded-xl p-3.5 sm:p-5 min-h-[108px] sm:min-h-[124px] transition-colors cursor-pointer group flex items-center gap-3"
               material="tinted" tint={0.5}>
                <div className="shrink-0">
                  <IconResellingDashboard3D className="w-10 h-10 sm:w-12 sm:h-12" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-bold text-[13px] sm:text-base text-zinc-900 dark:text-white leading-tight">
                    রিসেলিং ড্যাশবোর্ড
                  </div>
                  <div className="text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400 leading-snug mt-1">
                    আপনার রিসেলিং ব্যবস্থাপনা করুন
                  </div>
                </div>
                <span className="w-7 h-7 rounded-[8px] bg-zinc-100 dark:bg-zinc-900 group-hover:bg-[#c2410c] text-zinc-600 dark:text-zinc-300 group-hover:text-white flex items-center justify-center transition-colors shrink-0">
                  <ChevronRight className="w-4 h-4" strokeWidth={1.5} />
                </span>
              </GlassButton>

              {/* Card 4: রিচার্জ রিপোর্ট */}
              <GlassButton
                type="button"
                onClick={() => handleSelectTab('recharge-report')}
                className="text-left bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 hover:border-emerald-600/50 rounded-xl p-3.5 sm:p-5 min-h-[108px] sm:min-h-[124px] transition-colors cursor-pointer group flex items-center gap-3"
               material="tinted" tint={0.5}>
                <div className="shrink-0">
                  <IconRechargeReport3D className="w-10 h-10 sm:w-12 sm:h-12" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-bold text-[13px] sm:text-base text-zinc-900 dark:text-white leading-tight">
                    রিচার্জ রিপোর্ট
                  </div>
                  <div className="text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400 leading-snug mt-1">
                    আপনার রিচার্জ ইতিহাস দেখুন
                  </div>
                </div>
                <span className="w-7 h-7 rounded-[8px] bg-zinc-100 dark:bg-zinc-900 group-hover:bg-emerald-600 text-zinc-600 dark:text-zinc-300 group-hover:text-white flex items-center justify-center transition-colors shrink-0">
                  <ChevronRight className="w-4 h-4" strokeWidth={1.5} />
                </span>
              </GlassButton>

              {/* Card 5: বিল পে রিপোর্ট */}
              <GlassButton
                type="button"
                onClick={() => handleSelectTab('wifi-report')}
                className="text-left bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 hover:border-[#104b98]/50 rounded-xl p-3.5 sm:p-5 min-h-[108px] sm:min-h-[124px] transition-colors cursor-pointer group flex items-center gap-3"
               material="tinted" tint={0.5}>
                <div className="shrink-0">
                  <IconBillReport3D className="w-10 h-10 sm:w-12 sm:h-12" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-bold text-[13px] sm:text-base text-zinc-900 dark:text-white leading-tight">
                    বিল পে রিপোর্ট
                  </div>
                  <div className="text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400 leading-snug mt-1">
                    আপনার বিল পেমেন্ট ইতিহাস দেখুন
                  </div>
                </div>
                <span className="w-7 h-7 rounded-[8px] bg-zinc-100 dark:bg-zinc-900 group-hover:bg-[#104b98] text-zinc-600 dark:text-zinc-300 group-hover:text-white flex items-center justify-center transition-colors shrink-0">
                  <ChevronRight className="w-4 h-4" strokeWidth={1.5} />
                </span>
              </GlassButton>

              {/* Card 6: ব্যালেন্স স্টেটমেন্ট */}
              <GlassButton
                type="button"
                onClick={() => navigate('/dashboard/balance-statement')}
                className="text-left bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 hover:border-[#c2410c]/50 rounded-xl p-3.5 sm:p-5 min-h-[108px] sm:min-h-[124px] transition-colors cursor-pointer group flex items-center gap-3"
               material="tinted" tint={0.5}>
                <div className="shrink-0">
                  <IconBalanceStatement3D className="w-10 h-10 sm:w-12 sm:h-12" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-bold text-[13px] sm:text-base text-zinc-900 dark:text-white leading-tight">
                    ব্যালেন্স স্টেটমেন্ট
                  </div>
                  <div className="text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400 leading-snug mt-1">
                    আপনার ব্যালেন্স ও লেনদেন দেখুন
                  </div>
                </div>
                <span className="w-7 h-7 rounded-[8px] bg-zinc-100 dark:bg-zinc-900 group-hover:bg-[#c2410c] text-zinc-600 dark:text-zinc-300 group-hover:text-white flex items-center justify-center transition-colors shrink-0">
                  <ChevronRight className="w-4 h-4" strokeWidth={1.5} />
                </span>
              </GlassButton>

            </div>

            {/* 3. BOTTOM SUPPORT BANNER */}
            <div className="rounded-xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 p-4 sm:p-5">
              <div className="flex flex-row items-center justify-between gap-3 sm:gap-5">
                <div className="flex items-center gap-3 sm:gap-4 min-w-0">
                  <img
                    src={bexoSupportAvatarImg}
                    alt="BexoPay Support Team"
                    referrerPolicy="no-referrer"
                    className="w-12 h-12 sm:w-14 sm:h-14 rounded-xl object-cover border border-zinc-200 dark:border-zinc-800 shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="font-bold text-sm sm:text-base leading-tight text-zinc-900 dark:text-white">
                      কোনো সমস্যায় পড়ছেন?
                    </div>
                    <div className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-0.5 leading-snug">
                      আমাদের সাপোর্ট টিমের সাথে যোগাযোগ করুন
                    </div>
                  </div>
                </div>

                <GlassButton
                  type="button"
                  onClick={() => navigate('/dashboard/support')}
                  className="shrink-0 bg-[#c2410c] hover:bg-[#9a3412] text-white font-bold text-xs sm:text-sm px-4 py-2.5 rounded-[10px] flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
                 material="tinted" tint={0.5}>
                  <span>সাপোর্ট নিন</span>
                  <ChevronRight className="w-4 h-4" strokeWidth={1.5} />
                </GlassButton>
              </div>
            </div>

          </div>
        )}

        {/* ============================================================== */}
        {/* VIEW B: মোবাইল রিচার্জ FORM                                    */}
        {/* ============================================================== */}
        {activeTab === 'recharge' && (
          <div className="w-full max-w-2xl mx-auto space-y-4">

            {/* Header Banner */}
            <div className="rounded-xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <IconMobileRecharge3D className="w-11 h-11 sm:w-12 sm:h-12 shrink-0" />
                  <div>
                    <h2 className="font-bold text-base sm:text-lg text-zinc-900 dark:text-zinc-50">মোবাইল রিচার্জ</h2>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">সকল অপারেটরের তাৎক্ষণিক রিচার্জ</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <GlassButton
                    type="button"
                    onClick={() => setIsAddBalanceOpen(true)}
                    className="px-3 py-1.5 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs font-semibold text-[#c2410c] dark:text-orange-400 font-mono tabular-nums cursor-pointer hover:border-zinc-300 dark:hover:border-zinc-700 transition-colors"
                   material="tinted" tint={0.5}>
                    ৳ {stats.walletBalance.toFixed(2)} +
                  </GlassButton>
                  <GlassButton
                    type="button"
                    onClick={() => handleSelectTab('home')}
                    className="px-3 py-1.5 rounded-[10px] bg-[#104b98] hover:bg-[#0d3d7d] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
                   material="tinted" tint={0.5}>
                    <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.5} />
                    <span>BexoPay হোম</span>
                  </GlassButton>
                </div>
              </div>
            </div>

            <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden">

              {/* STEP 1: RECHARGE FORM */}
              {rechargeStep === 1 && (
                <form onSubmit={handleRechargeNextStep} className="p-5 sm:p-6 space-y-4">
                  
                  {/* মোবাইল নং * */}
                  <div>
                    <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                      মোবাইল নং <span className="text-red-500">*</span>
                    </label>
                    <div className="relative">
                      <input
                        type="tel"
                        required
                        maxLength={11}
                        value={recipientNumber}
                        onChange={(e) => setRecipientNumber(e.target.value)}
                        placeholder="01XXXXXXXXX"
                        className="w-full px-3.5 py-2.5 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 text-sm font-medium font-mono tabular-nums focus:outline-hidden focus:border-[#c2410c] focus:ring-2 focus:ring-[#c2410c]/15"
                      />
                      {operator && (
                        <span className="absolute right-3 top-2.5 px-2 py-0.5 bg-orange-50 dark:bg-orange-950/50 text-[#c2410c] dark:text-orange-300 border border-orange-200/80 dark:border-orange-800/60 text-[11px] font-semibold rounded-md">
                          {operator}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* অপারেটর * */}
                  <div>
                    <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                      অপারেটর <span className="text-red-500">*</span>
                    </label>
                    <div className="relative">
                      <select
                        required
                        value={operator}
                        onChange={(e) => setOperator(e.target.value as OperatorName)}
                        className="w-full px-3.5 py-2.5 appearance-none rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 text-sm focus:outline-hidden focus:border-[#c2410c] focus:ring-2 focus:ring-[#c2410c]/15"
                      >
                        <option value="">Select one</option>
                        {OPERATORS.map((op) => (
                          <option key={op.name} value={op.name}>
                            {op.label}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="w-4 h-4 text-zinc-400 absolute right-3 top-3 pointer-events-none" strokeWidth={1.5} />
                    </div>
                  </div>

                  {/* টাকার পরিমাণ * */}
                  <div>
                    <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                      টাকার পরিমাণ <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="number"
                      required
                      min={10}
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      placeholder="টাকার পরিমাণ লিখুন (যেমন: ২০, ৫০, ১০০)"
                      className="w-full px-3.5 py-2.5 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 text-sm tabular-nums focus:outline-hidden focus:border-[#c2410c] focus:ring-2 focus:ring-[#c2410c]/15"
                    />

                    {/* Quick amount chips */}
                    <div className="flex flex-wrap gap-2 mt-2.5">
                      {PRESET_AMOUNTS.map((amt) => (
                        <GlassButton
                          key={amt}
                          type="button"
                          onClick={() => setAmount(amt.toString())}
                          className={`px-3 py-1.5 text-xs font-semibold rounded-[8px] border transition-colors cursor-pointer tabular-nums ${
                            amount === amt.toString()
                              ? 'bg-[#c2410c] text-white border-[#c2410c]'
                              : 'bg-zinc-50 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
                          }`}
                         material="tinted" tint={0.5}>
                          ৳ {amt}
                        </GlassButton>
                      ))}
                    </div>
                  </div>

                  {/* পরবর্তী » Button */}
                  <div className="pt-2">
                    <GlassButton
                      type="submit"
                      className="w-full py-3 bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold rounded-[10px] text-sm transition-colors flex items-center justify-center gap-1 cursor-pointer"
                     material="tinted" tint={0.5}>
                      পরবর্তী »
                    </GlassButton>
                  </div>

                </form>
              )}

              {/* STEP 2: CONFIRMATION */}
              {rechargeStep === 2 && (
                <div className="p-5 sm:p-6 space-y-4">
                  
                  <div className="p-4 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl space-y-2.5 text-xs">
                    <div className="flex justify-between items-center">
                      <span className="text-zinc-500 dark:text-zinc-400">প্রাপক মোবাইল নম্বর:</span>
                      <span className="font-mono font-semibold text-sm text-zinc-900 dark:text-zinc-100 tabular-nums">{recipientNumber}</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-zinc-500 dark:text-zinc-400">অপারেটর:</span>
                      <span className="font-semibold text-zinc-800 dark:text-zinc-200">{operator}</span>
                    </div>
                    <div className="flex justify-between items-center border-t border-zinc-200 dark:border-zinc-800 pt-2">
                      <span className="text-zinc-500 dark:text-zinc-400">রিচার্জের পরিমাণ:</span>
                      <span className="font-bold text-base text-[#c2410c] dark:text-orange-400 font-mono tabular-nums">
                        ৳ {Number(amount).toFixed(2)}
                      </span>
                    </div>
                  </div>

                  {/* Payment Method Option */}
                  <div className="space-y-2">
                    <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                      পেমেন্ট মাধ্যম নির্বাচন করুন <span className="text-red-500">*</span>
                    </label>
                    
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <GlassButton
                        type="button"
                        onClick={() => setRechargePaySource('WALLET')}
                        className={`p-3 rounded-xl border text-left transition-colors cursor-pointer flex items-start gap-2.5 ${
                          rechargePaySource === 'WALLET'
                            ? 'border-[#c2410c] bg-orange-50/50 dark:bg-orange-950/20 ring-1 ring-[#c2410c]'
                            : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111113] hover:border-zinc-300 dark:hover:border-zinc-700'
                        }`}
                       material="tinted" tint={0.5}>
                        <Wallet className="w-4 h-4 text-[#c2410c] dark:text-orange-400 shrink-0 mt-0.5" strokeWidth={1.5} />
                        <div>
                          <div className="font-semibold text-xs text-zinc-900 dark:text-zinc-100">রিসেলিং ওয়ালেট</div>
                          <div className="text-[11px] text-[#c2410c] dark:text-orange-400 font-semibold font-mono tabular-nums">
                            ব্যালেন্স: ৳ {stats.walletBalance.toFixed(2)}
                          </div>
                        </div>
                      </GlassButton>

                      <GlassButton
                        type="button"
                        onClick={() => setRechargePaySource('BKASH')}
                        className={`p-3 rounded-xl border text-left transition-colors cursor-pointer flex items-start gap-2.5 ${
                          rechargePaySource !== 'WALLET'
                            ? 'border-[#c2410c] bg-orange-50/50 dark:bg-orange-950/20 ring-1 ring-[#c2410c]'
                            : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111113] hover:border-zinc-300 dark:hover:border-zinc-700'
                        }`}
                       material="tinted" tint={0.5}>
                        <CreditCard className="w-4 h-4 text-[#104b98] dark:text-sky-400 shrink-0 mt-0.5" strokeWidth={1.5} />
                        <div>
                          <div className="font-semibold text-xs text-zinc-900 dark:text-zinc-100">বিকাশ / নগদ</div>
                          <div className="text-[11px] text-zinc-500 dark:text-zinc-400">ম্যানুয়াল পেমেন্ট</div>
                        </div>
                      </GlassButton>
                    </div>

                    {rechargePaySource !== 'WALLET' && (
                      <div className="p-3.5 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl space-y-3 mt-2">
                        <div className="space-y-1.5">
                          <div className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-300">
                            কোন মাধ্যমে টাকা পাঠিয়েছেন নির্বাচন করুন:
                          </div>
                          <div className="grid grid-cols-3 gap-2">
                            {([
                              { id: 'BKASH', label: 'বিকাশ' },
                              { id: 'NAGAD', label: 'নগদ' },
                              { id: 'ROCKET', label: 'রকেট' },
                            ] as const).map((mfs) => (
                              <GlassButton
                                key={mfs.id}
                                type="button"
                                onClick={() => setRechargePaySource(mfs.id)}
                                className={`py-2 px-2 rounded-[10px] border text-xs font-semibold transition-colors cursor-pointer ${
                                  rechargePaySource === mfs.id
                                    ? 'border-[#c2410c] bg-orange-50 dark:bg-orange-950/30 text-[#c2410c] dark:text-orange-400'
                                    : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111113] text-zinc-700 dark:text-zinc-300 hover:border-zinc-300 dark:hover:border-zinc-700'
                                }`}
                               material="tinted" tint={0.5}>
                                {mfs.label}
                              </GlassButton>
                            ))}
                          </div>
                        </div>

                        <div className="text-[11px] text-zinc-600 dark:text-zinc-400 tabular-nums">
                          নিচের নাম্বারে ৳ {amount} সেন্ড মানি করে TrxID দিন:
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {paymentMethods.map((pm) => (
                            <div key={pm.id} className="p-2.5 bg-white dark:bg-[#111113] rounded-[10px] border border-zinc-200 dark:border-zinc-800 flex items-center justify-between text-xs">
                              <div>
                                <span className="font-semibold text-zinc-800 dark:text-zinc-200">{pm.name}:</span>
                                <span className="font-mono text-[#c2410c] dark:text-orange-400 ml-1 font-semibold tabular-nums">{pm.number}</span>
                              </div>
                              <GlassButton
                                type="button"
                                onClick={() => copyToClipboard(pm.number, pm.id)}
                                className="p-1 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-[8px] text-zinc-400 cursor-pointer"
                               tint={0.5}>
                                {copiedId === pm.id ? <Check className="w-3.5 h-3.5 text-emerald-600" strokeWidth={1.5} /> : <Copy className="w-3.5 h-3.5" strokeWidth={1.5} />}
                              </GlassButton>
                            </div>
                          ))}
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="tel"
                            required
                            value={rechargeSenderNumber}
                            onChange={(e) => setRechargeSenderNumber(e.target.value)}
                            placeholder="সেন্ডার মোবাইল নম্বর"
                            className="px-3 py-2 text-xs rounded-[10px] bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 font-mono tabular-nums focus:outline-hidden focus:border-[#c2410c]"
                          />
                          <input
                            type="text"
                            required
                            value={rechargeTrxId}
                            onChange={(e) => setRechargeTrxId(e.target.value)}
                            placeholder="ট্রানজেকশন ID (TrxID)"
                            className="px-3 py-2 text-xs rounded-[10px] bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 font-mono uppercase focus:outline-hidden focus:border-[#c2410c]"
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Action Buttons */}
                  <div className="pt-2 flex items-center gap-3">
                    <GlassButton
                      type="button"
                      onClick={() => setRechargeStep(1)}
                      className="flex-1 py-2.5 border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-900 text-zinc-700 dark:text-zinc-300 font-semibold rounded-[10px] text-xs transition-colors cursor-pointer"
                     tint={0.5}>
                      « পরিবর্তন করুন
                    </GlassButton>
                    <GlassButton
                      type="button"
                      onClick={handleRechargeSubmit}
                      disabled={submitting}
                      className="flex-1 py-2.5 bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold rounded-[10px] text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                     material="tinted" tint={0.5}>
                      {submitting ? (
                        <>
                          <RefreshCw className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
                          প্রসেসিং...
                        </>
                      ) : (
                        'রিচার্জ নিশ্চিত করুন »'
                      )}
                    </GlassButton>
                  </div>

                </div>
              )}

            </div>
          </div>
        )}

        {/* ============================================================== */}
        {/* VIEW C: বিল পেমেন্ট FORM                                       */}
        {/* ============================================================== */}
        {activeTab === 'wifi' && (
          <div className="w-full max-w-2xl mx-auto space-y-4">

            {/* Header Banner */}
            <div className="rounded-xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <IconBillPayment3D className="w-11 h-11 sm:w-12 sm:h-12 shrink-0" />
                  <div>
                    <h2 className="font-bold text-base sm:text-lg text-zinc-900 dark:text-zinc-50">বিল পেমেন্ট (ওয়াইফাই বিল)</h2>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">দ্রুত ও নিরাপদ বিল পরিশোধ সেবা</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <GlassButton
                    type="button"
                    onClick={() => setIsAddBalanceOpen(true)}
                    className="px-3 py-1.5 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs font-semibold text-[#104b98] dark:text-sky-400 font-mono tabular-nums cursor-pointer hover:border-zinc-300 dark:hover:border-zinc-700 transition-colors"
                   material="tinted" tint={0.5}>
                    ৳ {stats.walletBalance.toFixed(2)} +
                  </GlassButton>
                  <GlassButton
                    type="button"
                    onClick={() => handleSelectTab('home')}
                    className="px-3 py-1.5 rounded-[10px] bg-[#104b98] hover:bg-[#0d3d7d] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
                   material="tinted" tint={0.5}>
                    <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.5} />
                    <span>BexoPay হোম</span>
                  </GlassButton>
                </div>
              </div>
            </div>

            <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden">

              {/* STEP 1: FORM */}
              {wifiStep === 1 && (
                <form onSubmit={handleWifiNextStep} className="p-5 sm:p-6 space-y-4">
                  
                  {/* Banner Image if configured by admin */}
                  {globalSettings.bill_payment?.banner_image_url && (
                    <div className="w-full max-h-36 rounded-xl overflow-hidden border border-zinc-200 dark:border-zinc-800">
                      <img 
                        src={globalSettings.bill_payment.banner_image_url} 
                        alt="Bill Payment Banner" 
                        className="w-full h-full object-cover" 
                      />
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                      ইন্টারনেট সেবাদাতা (ISP) <span className="text-red-500">*</span>
                    </label>
                    <div className="relative">
                      <select
                        required
                        value={ispName}
                        onChange={(e) => setIspName(e.target.value)}
                        className="w-full px-3.5 py-2.5 appearance-none rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 text-sm focus:outline-hidden focus:border-[#c2410c] focus:ring-2 focus:ring-[#c2410c]/15"
                      >
                        <option value="">Select one</option>
                        {(globalSettings.bill_payment?.supported_isps && globalSettings.bill_payment.supported_isps.length > 0 
                          ? globalSettings.bill_payment.supported_isps.map(i => i.name)
                          : POPULAR_ISPS
                        ).map((isp) => (
                          <option key={isp} value={isp}>{isp}</option>
                        ))}
                      </select>
                      <ChevronDown className="w-4 h-4 text-zinc-400 absolute right-3 top-3 pointer-events-none" strokeWidth={1.5} />
                    </div>

                    {ispName === 'অন্যান্য (Other ISP)' && (
                      <input
                        type="text"
                        required
                        value={customIsp}
                        onChange={(e) => setCustomIsp(e.target.value)}
                        placeholder="আইএসপি এর নাম লিখুন"
                        className="w-full mt-2 px-3.5 py-2 text-xs rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-hidden focus:border-[#c2410c]"
                      />
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                      গ্রাহক / ক্লায়েন্ট আইডি <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={customerId}
                      onChange={(e) => setCustomerId(e.target.value)}
                      placeholder="যেমন: CUST-10492 বা user_link3"
                      className="w-full px-3.5 py-2.5 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 text-sm font-mono focus:outline-hidden focus:border-[#c2410c] focus:ring-2 focus:ring-[#c2410c]/15"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                      মোবাইল নম্বর <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="tel"
                      required
                      maxLength={11}
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="01XXXXXXXXX"
                      className="w-full px-3.5 py-2.5 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 text-sm font-mono tabular-nums focus:outline-hidden focus:border-[#c2410c] focus:ring-2 focus:ring-[#c2410c]/15"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                      বিলের পরিমাণ (টাকা) <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="number"
                      required
                      min={50}
                      value={wifiAmount}
                      onChange={(e) => setWifiAmount(e.target.value)}
                      placeholder="যেমন: 500 বা 800"
                      className="w-full px-3.5 py-2.5 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 text-sm tabular-nums focus:outline-hidden focus:border-[#c2410c] focus:ring-2 focus:ring-[#c2410c]/15"
                    />
                  </div>

                  <div className="pt-2">
                    <GlassButton
                      type="submit"
                      className="w-full py-3 bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold rounded-[10px] text-sm transition-colors flex items-center justify-center gap-1 cursor-pointer"
                     material="tinted" tint={0.5}>
                      পরবর্তী »
                    </GlassButton>
                  </div>

                </form>
              )}

              {/* STEP 2: CONFIRMATION */}
              {wifiStep === 2 && (
                <div className="p-5 sm:p-6 space-y-4">
                  
                  <div className="p-4 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl space-y-2.5 text-xs">
                    <div className="flex justify-between items-center">
                      <span className="text-zinc-500 dark:text-zinc-400">আইএসপি:</span>
                      <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                        {ispName === 'অন্যান্য (Other ISP)' ? customIsp : ispName}
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-zinc-500 dark:text-zinc-400">গ্রাহক আইডি:</span>
                      <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">{customerId}</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-zinc-500 dark:text-zinc-400">গ্রাহক মোবাইল:</span>
                      <span className="font-mono tabular-nums text-zinc-700 dark:text-zinc-300">{customerPhone}</span>
                    </div>
                    <div className="flex justify-between items-center border-t border-zinc-200 dark:border-zinc-800 pt-2">
                      <span className="text-zinc-500 dark:text-zinc-400">বিলের পরিমাণ:</span>
                      <span className="font-bold text-base text-[#104b98] dark:text-sky-400 font-mono tabular-nums">
                        ৳ {Number(wifiAmount).toFixed(2)}
                      </span>
                    </div>
                  </div>

                  {/* Payment Method Selector */}
                  <div className="space-y-2">
                    <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                      পেমেন্ট মাধ্যম নির্বাচন করুন <span className="text-red-500">*</span>
                    </label>
                    
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <GlassButton
                        type="button"
                        onClick={() => setWifiPaySource('WALLET')}
                        className={`p-3 rounded-xl border text-left transition-colors cursor-pointer flex items-start gap-2.5 ${
                          wifiPaySource === 'WALLET'
                            ? 'border-[#c2410c] bg-orange-50/50 dark:bg-orange-950/20 ring-1 ring-[#c2410c]'
                            : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111113] hover:border-zinc-300 dark:hover:border-zinc-700'
                        }`}
                       material="tinted" tint={0.5}>
                        <Wallet className="w-4 h-4 text-[#104b98] dark:text-sky-400 shrink-0 mt-0.5" strokeWidth={1.5} />
                        <div>
                          <div className="font-semibold text-xs text-zinc-900 dark:text-zinc-100">রিসেলিং ওয়ালেট</div>
                          <div className="text-[11px] text-[#104b98] dark:text-sky-400 font-semibold font-mono tabular-nums">
                            ব্যালেন্স: ৳ {stats.walletBalance.toFixed(2)}
                          </div>
                        </div>
                      </GlassButton>

                      <GlassButton
                        type="button"
                        onClick={() => setWifiPaySource('BKASH')}
                        className={`p-3 rounded-xl border text-left transition-colors cursor-pointer flex items-start gap-2.5 ${
                          wifiPaySource !== 'WALLET'
                            ? 'border-[#c2410c] bg-orange-50/50 dark:bg-orange-950/20 ring-1 ring-[#c2410c]'
                            : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111113] hover:border-zinc-300 dark:hover:border-zinc-700'
                        }`}
                       material="tinted" tint={0.5}>
                        <CreditCard className="w-4 h-4 text-[#c2410c] dark:text-orange-400 shrink-0 mt-0.5" strokeWidth={1.5} />
                        <div>
                          <div className="font-semibold text-xs text-zinc-900 dark:text-zinc-100">বিকাশ / নগদ</div>
                          <div className="text-[11px] text-zinc-500 dark:text-zinc-400">ম্যানুয়াল সেন্ড মানি</div>
                        </div>
                      </GlassButton>
                    </div>

                    {wifiPaySource !== 'WALLET' && (
                      <div className="p-3.5 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl space-y-3 mt-2">
                        <div className="space-y-1.5">
                          <div className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-300">
                            কোন মাধ্যমে টাকা পাঠিয়েছেন নির্বাচন করুন:
                          </div>
                          <div className="grid grid-cols-3 gap-2">
                            {([
                              { id: 'BKASH', label: 'বিকাশ' },
                              { id: 'NAGAD', label: 'নগদ' },
                              { id: 'ROCKET', label: 'রকেট' },
                            ] as const).map((mfs) => (
                              <GlassButton
                                key={mfs.id}
                                type="button"
                                onClick={() => setWifiPaySource(mfs.id)}
                                className={`py-2 px-2 rounded-[10px] border text-xs font-semibold transition-colors cursor-pointer ${
                                  wifiPaySource === mfs.id
                                    ? 'border-[#c2410c] bg-orange-50 dark:bg-orange-950/30 text-[#c2410c] dark:text-orange-400'
                                    : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111113] text-zinc-700 dark:text-zinc-300 hover:border-zinc-300 dark:hover:border-zinc-700'
                                }`}
                               material="tinted" tint={0.5}>
                                {mfs.label}
                              </GlassButton>
                            ))}
                          </div>
                        </div>

                        <div className="text-[11px] text-zinc-600 dark:text-zinc-400 tabular-nums">
                          নিচের নাম্বারে ৳ {wifiAmount} সেন্ড মানি করে TrxID দিন:
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {paymentMethods.map((pm) => (
                            <div key={pm.id} className="p-2.5 bg-white dark:bg-[#111113] rounded-[10px] border border-zinc-200 dark:border-zinc-800 flex items-center justify-between text-xs">
                              <div>
                                <span className="font-semibold text-zinc-800 dark:text-zinc-200">{pm.name}:</span>
                                <span className="font-mono text-[#104b98] dark:text-sky-400 ml-1 font-semibold tabular-nums">{pm.number}</span>
                              </div>
                              <GlassButton
                                type="button"
                                onClick={() => copyToClipboard(pm.number, pm.id)}
                                className="p-1 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-[8px] text-zinc-400 cursor-pointer"
                               tint={0.5}>
                                {copiedId === pm.id ? <Check className="w-3.5 h-3.5 text-emerald-600" strokeWidth={1.5} /> : <Copy className="w-3.5 h-3.5" strokeWidth={1.5} />}
                              </GlassButton>
                            </div>
                          ))}
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="tel"
                            required
                            value={wifiSenderNumber}
                            onChange={(e) => setWifiSenderNumber(e.target.value)}
                            placeholder="সেন্ডার মোবাইল নম্বর"
                            className="px-3 py-2 text-xs rounded-[10px] bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 font-mono tabular-nums focus:outline-hidden focus:border-[#c2410c]"
                          />
                          <input
                            type="text"
                            required
                            value={wifiTrxId}
                            onChange={(e) => setWifiTrxId(e.target.value)}
                            placeholder="ট্রানজেকশন ID (TrxID)"
                            className="px-3 py-2 text-xs rounded-[10px] bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 font-mono uppercase focus:outline-hidden focus:border-[#c2410c]"
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Action Buttons */}
                  <div className="pt-2 flex items-center gap-3">
                    <GlassButton
                      type="button"
                      onClick={() => setWifiStep(1)}
                      className="flex-1 py-2.5 border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-900 text-zinc-700 dark:text-zinc-300 font-semibold rounded-[10px] text-xs transition-colors cursor-pointer"
                     tint={0.5}>
                      « পরিবর্তন করুন
                    </GlassButton>
                    <GlassButton
                      type="button"
                      onClick={handleWifiSubmit}
                      disabled={submitting}
                      className="flex-1 py-2.5 bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold rounded-[10px] text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                     material="tinted" tint={0.5}>
                      {submitting ? (
                        <>
                          <RefreshCw className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
                          প্রসেসিং...
                        </>
                      ) : (
                        'বিল পে নিশ্চিত করুন »'
                      )}
                    </GlassButton>
                  </div>

                </div>
              )}

            </div>
          </div>
        )}

        {/* ============================================================== */}
        {/* VIEW E: রিচার্জ রিপোর্ট                                         */}
        {/* ============================================================== */}
        {activeTab === 'recharge-report' && (
          <div className="w-full max-w-5xl mx-auto space-y-4">

            {/* Header Banner */}
            <div className="rounded-xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <IconRechargeReport3D className="w-11 h-11 sm:w-12 sm:h-12 shrink-0" />
                  <div>
                    <h2 className="font-bold text-base sm:text-lg text-zinc-900 dark:text-zinc-100">রিচার্জ রিপোর্ট</h2>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">আপনার মোবাইল রিচার্জের সম্পূর্ণ ইতিহাস ও স্ট্যাটাস</p>
                  </div>
                </div>
                <GlassButton
                  type="button"
                  onClick={() => handleSelectTab('home')}
                  className="px-3.5 py-2 rounded-[10px] bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
                 material="tinted" tint={0.5}>
                  <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>BexoPay হোম</span>
                </GlassButton>
              </div>
            </div>

            <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 sm:p-6 space-y-4">
              
              {/* Switcher tabs between Recharge Report & WiFi Bill Pay Report */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 dark:border-zinc-800 pb-3.5">
                <div className="flex items-center gap-2">
                  <GlassButton
                    onClick={() => handleSelectTab('recharge-report')}
                    className="flex items-center gap-2 px-3.5 py-1.5 rounded-[8px] text-xs font-semibold bg-[#c2410c] text-white cursor-pointer"
                   material="tinted" tint={0.5}>
                    <FileText className="w-3.5 h-3.5" strokeWidth={1.5} />
                    <span>মোবাইল রিচার্জ রিপোর্ট</span>
                  </GlassButton>
                  <GlassButton
                    onClick={() => handleSelectTab('wifi-report')}
                    className="flex items-center gap-2 px-3.5 py-1.5 rounded-[8px] text-xs font-semibold text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer transition-colors"
                   tint={0.5}>
                    <CreditCard className="w-3.5 h-3.5 text-[#104b98] dark:text-sky-400" strokeWidth={1.5} />
                    <span>ওয়াইফাই বিল পে রিপোর্ট</span>
                  </GlassButton>
                </div>

                {/* Filter & Search */}
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-2.5" strokeWidth={1.5} />
                    <input
                      type="text"
                      value={reportSearch}
                      onChange={(e) => setReportSearch(e.target.value)}
                      placeholder="নম্বর বা TrxID..."
                      className="pl-8 pr-3 py-1.5 text-xs rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 w-40 sm:w-48 text-zinc-900 dark:text-zinc-100 focus:outline-hidden focus:border-[#c2410c]"
                    />
                  </div>

                  <div className="flex rounded-[8px] bg-zinc-100 dark:bg-zinc-900 p-0.5 text-xs border border-zinc-200 dark:border-zinc-800">
                    {(['all', 'pending', 'approved', 'rejected'] as const).map((st) => (
                      <GlassButton
                        key={st}
                        onClick={() => setReportStatusFilter(st)}
                        className={`px-2.5 py-1 rounded-[6px] font-semibold transition-colors cursor-pointer ${
                          reportStatusFilter === st
                            ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 shadow-xs'
                            : 'text-zinc-600 dark:text-zinc-400'
                        }`}
                       material="tinted" tint={0.5}>
                        {st === 'all' ? 'সব' : st === 'pending' ? 'পেন্ডিং' : st === 'approved' ? 'সফল' : 'বাতিল'}
                      </GlassButton>
                    ))}
                  </div>
                </div>
              </div>

              {filteredRecharges.length === 0 ? (
                <div className="text-center py-12 px-4 border border-dashed border-zinc-200 dark:border-zinc-800 rounded-xl bg-zinc-50 dark:bg-zinc-900/40">
                  <Smartphone className="w-10 h-10 text-zinc-400 dark:text-zinc-600 mx-auto mb-2" strokeWidth={1.5} />
                  <div className="font-semibold text-zinc-700 dark:text-zinc-300 text-xs">কোনো রিচার্জ রেকর্ড পাওয়া যায়নি</div>
                  <GlassButton
                    onClick={() => handleSelectTab('recharge', { resetStep: true })}
                    className="mt-3 px-4 py-2 bg-[#c2410c] hover:bg-[#9a3412] text-white text-xs font-semibold rounded-[10px] cursor-pointer transition-colors"
                   material="tinted" tint={0.5}>
                    এখনই রিচার্জ করুন
                  </GlassButton>
                </div>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-zinc-50 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 font-semibold border-b border-zinc-200 dark:border-zinc-800">
                      <tr>
                        <th className="p-3">মোবাইল নং</th>
                        <th className="p-3">অপারেটর</th>
                        <th className="p-3">পরিমাণ</th>
                        <th className="p-3">পেমেন্ট মেথড</th>
                        <th className="p-3">স্ট্যাটাস</th>
                        <th className="p-3">ট্রানজেকশন ID</th>
                        <th className="p-3">তারিখ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                      {filteredRecharges.map((item) => (
                        <tr key={item.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-900/60">
                          <td className="p-3 font-semibold font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                            {item.recipientNumber}
                          </td>
                          <td className="p-3 text-zinc-700 dark:text-zinc-300">
                            {item.operator}
                          </td>
                          <td className="p-3 font-bold text-zinc-900 dark:text-zinc-100 font-mono tabular-nums">
                            ৳ {item.amount.toFixed(2)}
                          </td>
                          <td className="p-3">
                            <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300">
                              {item.paymentSource === 'WALLET' ? 'ওয়ালেট' : item.paymentSource}
                            </span>
                          </td>
                          <td className="p-3">
                            {item.status === 'pending' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800/60">
                                <Clock className="w-3 h-3" strokeWidth={1.5} /> পেন্ডিং
                              </span>
                            )}
                            {item.status === 'approved' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/60">
                                <CheckCircle2 className="w-3 h-3" strokeWidth={1.5} /> সফল
                              </span>
                            )}
                            {item.status === 'rejected' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-800/60">
                                <XCircle className="w-3 h-3" strokeWidth={1.5} /> বাতিল
                              </span>
                            )}
                            {item.adminNote && (
                              <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1 max-w-[160px] truncate" title={item.adminNote}>
                                নোট: {item.adminNote}
                              </div>
                            )}
                          </td>
                          <td className="p-3 font-mono tabular-nums text-[11px] text-zinc-500 dark:text-zinc-400">
                            {item.trxId || item.id}
                          </td>
                          <td className="p-3 text-zinc-500 dark:text-zinc-400 text-[11px] tabular-nums">
                            {new Date(item.createdAt).toLocaleDateString('bn-BD', {
                              day: 'numeric',
                              month: 'short',
                              year: 'numeric'
                            })}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

            </div>
          </div>
        )}

        {/* ============================================================== */}
        {/* VIEW F: বিল পে রিপোর্ট                                         */}
        {/* ============================================================== */}
        {activeTab === 'wifi-report' && (
          <div className="w-full max-w-5xl mx-auto space-y-4">

            {/* Header Banner */}
            <div className="rounded-xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <IconBillReport3D className="w-11 h-11 sm:w-12 sm:h-12 shrink-0" />
                  <div>
                    <h2 className="font-bold text-base sm:text-lg text-zinc-900 dark:text-zinc-100">বিল পে রিপোর্ট</h2>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">আপনার ওয়াইফাই ও ইউটিলিটি বিল পেমেন্টের ইতিহাস</p>
                  </div>
                </div>
                <GlassButton
                  type="button"
                  onClick={() => handleSelectTab('home')}
                  className="px-3.5 py-2 rounded-[10px] bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
                 material="tinted" tint={0.5}>
                  <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>BexoPay হোম</span>
                </GlassButton>
              </div>
            </div>

            <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 sm:p-6 space-y-4">
              
              {/* Switcher tabs between Recharge Report & WiFi Bill Pay Report */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 dark:border-zinc-800 pb-3.5">
                <div className="flex items-center gap-2">
                  <GlassButton
                    onClick={() => handleSelectTab('recharge-report')}
                    className="flex items-center gap-2 px-3.5 py-1.5 rounded-[8px] text-xs font-semibold text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer transition-colors"
                   tint={0.5}>
                    <FileText className="w-3.5 h-3.5 text-[#059669]" strokeWidth={1.5} />
                    <span>মোবাইল রিচার্জ রিপোর্ট</span>
                  </GlassButton>
                  <GlassButton
                    onClick={() => handleSelectTab('wifi-report')}
                    className="flex items-center gap-2 px-3.5 py-1.5 rounded-[8px] text-xs font-semibold bg-[#c2410c] text-white cursor-pointer"
                   material="tinted" tint={0.5}>
                    <CreditCard className="w-3.5 h-3.5" strokeWidth={1.5} />
                    <span>ওয়াইফাই বিল পে রিপোর্ট</span>
                  </GlassButton>
                </div>

                {/* Search & Filter */}
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-2.5" strokeWidth={1.5} />
                    <input
                      type="text"
                      value={reportSearch}
                      onChange={(e) => setReportSearch(e.target.value)}
                      placeholder="গ্রাহক আইডি বা TrxID..."
                      className="pl-8 pr-3 py-1.5 text-xs rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 w-40 sm:w-48 text-zinc-900 dark:text-zinc-100 focus:outline-hidden focus:border-[#c2410c]"
                    />
                  </div>

                  <div className="flex rounded-[8px] bg-zinc-100 dark:bg-zinc-900 p-0.5 text-xs border border-zinc-200 dark:border-zinc-800">
                    {(['all', 'pending', 'approved', 'rejected'] as const).map((st) => (
                      <GlassButton
                        key={st}
                        onClick={() => setReportStatusFilter(st)}
                        className={`px-2.5 py-1 rounded-[6px] font-semibold transition-colors cursor-pointer ${
                          reportStatusFilter === st
                            ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 shadow-xs'
                            : 'text-zinc-600 dark:text-zinc-400'
                        }`}
                       material="tinted" tint={0.5}>
                        {st === 'all' ? 'সব' : st === 'pending' ? 'পেন্ডিং' : st === 'approved' ? 'সফল' : 'বাতিল'}
                      </GlassButton>
                    ))}
                  </div>
                </div>
              </div>

              {filteredWifiBills.length === 0 ? (
                <div className="text-center py-12 px-4 border border-dashed border-zinc-200 dark:border-zinc-800 rounded-xl bg-zinc-50 dark:bg-zinc-900/40">
                  <Wifi className="w-10 h-10 text-zinc-400 dark:text-zinc-600 mx-auto mb-2" strokeWidth={1.5} />
                  <div className="font-semibold text-zinc-700 dark:text-zinc-300 text-xs">কোনো বিল পে রেকর্ড পাওয়া যায়নি</div>
                  <GlassButton
                    onClick={() => handleSelectTab('wifi', { resetStep: true })}
                    className="mt-3 px-4 py-2 bg-[#c2410c] hover:bg-[#9a3412] text-white text-xs font-semibold rounded-[10px] cursor-pointer transition-colors"
                   material="tinted" tint={0.5}>
                    এখনই বিল পে করুন
                  </GlassButton>
                </div>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-zinc-50 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 font-semibold border-b border-zinc-200 dark:border-zinc-800">
                      <tr>
                        <th className="p-3">আইএসপি (ISP)</th>
                        <th className="p-3">গ্রাহক আইডি</th>
                        <th className="p-3">মোবাইল নং</th>
                        <th className="p-3">পরিমাণ</th>
                        <th className="p-3">পেমেন্ট মেথড</th>
                        <th className="p-3">স্ট্যাটাস</th>
                        <th className="p-3">ট্রানজেকশন ID</th>
                        <th className="p-3">তারিখ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                      {filteredWifiBills.map((item) => (
                        <tr key={item.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-900/60">
                          <td className="p-3 font-semibold text-zinc-800 dark:text-zinc-200">
                            {item.ispName}
                          </td>
                          <td className="p-3 font-mono tabular-nums font-semibold text-zinc-900 dark:text-zinc-100">
                            {item.customerId}
                          </td>
                          <td className="p-3 font-mono tabular-nums text-zinc-600 dark:text-zinc-400">
                            {item.customerPhone}
                          </td>
                          <td className="p-3 font-bold text-zinc-900 dark:text-zinc-100 font-mono tabular-nums">
                            ৳ {item.amount.toFixed(2)}
                          </td>
                          <td className="p-3">
                            <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300">
                              {item.paymentSource === 'WALLET' ? 'ওয়ালেট' : item.paymentSource}
                            </span>
                          </td>
                          <td className="p-3">
                            {item.status === 'pending' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800/60">
                                <Clock className="w-3 h-3" strokeWidth={1.5} /> পেন্ডিং
                              </span>
                            )}
                            {item.status === 'approved' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/60">
                                <CheckCircle2 className="w-3 h-3" strokeWidth={1.5} /> সফল
                              </span>
                            )}
                            {item.status === 'rejected' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-800/60">
                                <XCircle className="w-3 h-3" strokeWidth={1.5} /> বাতিল
                              </span>
                            )}
                            {item.adminNote && (
                              <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1 max-w-[160px] truncate" title={item.adminNote}>
                                নোট: {item.adminNote}
                              </div>
                            )}
                          </td>
                          <td className="p-3 font-mono tabular-nums text-[11px] text-zinc-500 dark:text-zinc-400">
                            {item.trxId || item.id}
                          </td>
                          <td className="p-3 text-zinc-500 dark:text-zinc-400 text-[11px] tabular-nums">
                            {new Date(item.createdAt).toLocaleDateString('bn-BD', {
                              day: 'numeric',
                              month: 'short',
                              year: 'numeric'
                            })}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

            </div>
          </div>
        )}

      </div>

      {/* Success Modal */}
      {successModal.isOpen && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl w-full max-w-sm p-6 text-center space-y-4 shadow-xl">
            <div className="w-12 h-12 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 rounded-[10px] flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-6 h-6 text-[#059669]" strokeWidth={1.5} />
            </div>

            <h3 className="font-bold text-base text-zinc-900 dark:text-zinc-100">
              {successModal.title}
            </h3>

            <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-3 rounded-[10px] font-medium">
              {successModal.desc}
            </p>

            <div className="pt-2 flex items-center gap-2.5">
              <GlassButton
                onClick={() => {
                  setSuccessModal({ ...successModal, isOpen: false });
                  handleSelectTab(successModal.type === 'recharge' ? 'recharge-report' : 'wifi-report', { replace: true });
                }}
                className="flex-1 py-2.5 bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 font-semibold rounded-[10px] text-xs transition-colors cursor-pointer"
               material="tinted" tint={0.5}>
                রিপোর্ট দেখুন
              </GlassButton>
              <GlassButton
                onClick={() => {
                  setSuccessModal({ ...successModal, isOpen: false });
                  handleSelectTab(successModal.type, { replace: true, resetStep: true });
                }}
                className="flex-1 py-2.5 bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold rounded-[10px] text-xs transition-colors cursor-pointer"
               material="tinted" tint={0.5}>
                {successModal.type === 'recharge' ? 'নতুন রিচার্জ' : 'নতুন বিল পে'}
              </GlassButton>
            </div>
          </div>
        </div>
      )}

    </DashboardLayout>
    
    {/* Add Balance Modal */}
    <AddBalanceModal 
      isOpen={isAddBalanceOpen} 
      onClose={() => setIsAddBalanceOpen(false)} 
      onSuccess={loadData}
    />
    </>
  );
}
