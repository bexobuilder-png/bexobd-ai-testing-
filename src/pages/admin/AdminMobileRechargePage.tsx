import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { 
  Smartphone, 
  Wifi, 
  CheckCircle2, 
  XCircle, 
  Clock, 
  Search, 
  RefreshCw, 
  AlertCircle, 
  Eye, 
  Check, 
  X, 
  Copy, 
  ExternalLink, 
  User, 
  Phone, 
  Calendar, 
  CreditCard, 
  Wallet, 
  DollarSign, 
  Filter, 
  ShieldCheck,
  Send,
  MessageSquare
} from 'lucide-react';
import { 
  getAllMobileRecharges, 
  getAllWifiBills, 
  updateRequestStatus, 
  MobileRechargeRequest, 
  WifiBillRequest, 
  RequestStatus 
} from '../../lib/rechargeService';
import { TableSkeleton } from '../../components/ui/Skeleton';
import { GlassButton } from '@/components/liquid-glass';

export default function AdminMobileRechargePage() {
  const [searchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState<'recharge' | 'wifi'>('recharge');
  const [recharges, setRecharges] = useState<MobileRechargeRequest[]>([]);
  const [wifiBills, setWifiBills] = useState<WifiBillRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all');
  const [operatorFilter, setOperatorFilter] = useState<string>('all');
  const [copiedText, setCopiedText] = useState<string | null>(null);

  // Modals
  const [selectedRequest, setSelectedRequest] = useState<MobileRechargeRequest | WifiBillRequest | null>(null);
  const [actionType, setActionType] = useState<'approve' | 'reject' | null>(null);
  const [operatorTrxId, setOperatorTrxId] = useState('');
  const [adminNote, setAdminNote] = useState('');
  const [processing, setProcessing] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  useEffect(() => {
    const tabParam = searchParams.get('tab')?.toLowerCase();
    const statusParam = searchParams.get('status')?.toLowerCase();
    if (tabParam === 'wifi' || tabParam === 'recharge') {
      setActiveTab(tabParam);
    }
    if (statusParam === 'pending' || statusParam === 'approved' || statusParam === 'rejected' || statusParam === 'all') {
      setStatusFilter(statusParam);
    }
  }, [searchParams]);

  useEffect(() => {
    loadAllData();
    const handleSync = () => loadAllData();
    window.addEventListener('bexo_recharge_created', handleSync);
    window.addEventListener('bexo_recharge_status_updated', handleSync);

    const channel = supabase
      .channel('admin_recharge_wifi_realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'mobile_recharges' }, () => {
        loadAllData();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'premium_video_requests' }, () => {
        loadAllData();
      })
      .subscribe();

    return () => {
      window.removeEventListener('bexo_recharge_created', handleSync);
      window.removeEventListener('bexo_recharge_status_updated', handleSync);
      supabase.removeChannel(channel);
    };
  }, []);

  const loadAllData = async () => {
    setLoading(true);
    setFeedback(null);
    try {
      const [rechargeData, wifiData] = await Promise.all([
        getAllMobileRecharges(),
        getAllWifiBills()
      ]);
      setRecharges(rechargeData);
      setWifiBills(wifiData);
    } catch (err: any) {
      console.error(err);
      setFeedback({ type: 'error', message: err.message || 'ডাটাবেস থেকে তথ্য লোড করতে ত্রুটি হয়েছে।' });
    } finally {
      setLoading(false);
    }
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedText(text);
    setTimeout(() => setCopiedText(null), 2000);
  };

  const handleOpenActionModal = (item: MobileRechargeRequest | WifiBillRequest, type: 'approve' | 'reject') => {
    setSelectedRequest(item);
    setActionType(type);
    setOperatorTrxId('');
    setAdminNote('');
    setModalError(null);
  };

  const handleConfirmAction = async () => {
    if (!selectedRequest || !actionType) return;
    setProcessing(true);
    setFeedback(null);
    setModalError(null);

    try {
      await updateRequestStatus(
        selectedRequest.id,
        actionType === 'approve' ? 'approved' : 'rejected',
        adminNote,
        operatorTrxId
      );

      setFeedback({
        type: 'success',
        message: actionType === 'approve' 
          ? `অনুরোধটি সফলভাবে অনুমোদিত হয়েছে!${selectedRequest.paymentSource === 'WALLET' ? ' (রিসেলার কমিশন ওয়ালেটে যোগ করা হয়েছে)' : ''}`
          : `অনুরোধটি বাতিল করা হয়েছে।${selectedRequest.paymentSource === 'WALLET' ? ' (রিসেলারের ওয়ালেটে ৳ ' + selectedRequest.amount + ' রিফান্ড করা হয়েছে)' : ''}`
      });

      setSelectedRequest(null);
      setActionType(null);
      await loadAllData();
    } catch (err: any) {
      console.error(err);
      const errMsg = err.message || 'স্ট্যাটাস পরিবর্তন ব্যর্থ হয়েছে।';
      setModalError(errMsg);
      setFeedback({ type: 'error', message: errMsg });
    } finally {
      setProcessing(false);
    }
  };

  // Stats Calculations
  const pendingRecharges = recharges.filter(r => r.status === 'pending');
  const approvedRecharges = recharges.filter(r => r.status === 'approved');
  const rejectedRecharges = recharges.filter(r => r.status === 'rejected');
  const totalRechargeVolume = approvedRecharges.reduce((sum, r) => sum + r.amount, 0);

  const pendingWifi = wifiBills.filter(w => w.status === 'pending');
  const approvedWifi = wifiBills.filter(w => w.status === 'approved');
  const rejectedWifi = wifiBills.filter(w => w.status === 'rejected');
  const totalWifiVolume = approvedWifi.reduce((sum, w) => sum + w.amount, 0);

  // Filter recharges
  const filteredRecharges = recharges.filter(item => {
    const q = searchQuery.toLowerCase();
    const matchesSearch = 
      item.recipientNumber.includes(q) ||
      item.userName.toLowerCase().includes(q) ||
      item.trxId.toLowerCase().includes(q) ||
      item.senderNumber.includes(q) ||
      item.id.toLowerCase().includes(q);
    const matchesStatus = statusFilter === 'all' || item.status === statusFilter;
    const matchesOperator = operatorFilter === 'all' || item.operator === operatorFilter;
    return matchesSearch && matchesStatus && matchesOperator;
  });

  // Filter WiFi bills
  const filteredWifi = wifiBills.filter(item => {
    const q = searchQuery.toLowerCase();
    const matchesSearch = 
      item.customerId.toLowerCase().includes(q) ||
      item.customerPhone.includes(q) ||
      item.userName.toLowerCase().includes(q) ||
      item.ispName.toLowerCase().includes(q) ||
      item.trxId.toLowerCase().includes(q) ||
      item.id.toLowerCase().includes(q);
    const matchesStatus = statusFilter === 'all' || item.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  return (
    <div className="space-y-5 pb-16 text-xs">
      
      {/* Top Title & Stats Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5">
        <div className="flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-[10px] bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-900/50 text-[#c2410c] dark:text-orange-400 flex items-center justify-center shrink-0">
            <Smartphone className="w-5 h-5" strokeWidth={1.5} />
          </div>
          <div>
            <h2 className="text-lg font-bold text-zinc-900 dark:text-zinc-50">
              মোবাইল রিচার্জ ও ওয়াইফাই বিল কন্ট্রোল
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              রিসেলারদের জমাকৃত সকল ফ্লেক্সিলোড ও ইন্টারনেট বিল পেমেন্ট রিকোয়েস্ট অনুমোদন ও পর্যবেক্ষণ
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <GlassButton
            onClick={loadAllData}
            disabled={loading}
            className="h-9 flex items-center gap-2 px-3.5 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 text-xs font-semibold rounded-[10px] transition-colors cursor-pointer disabled:opacity-50"
           material="tinted" tint={0.5}>
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-[#c2410c] dark:text-orange-400' : ''}`} strokeWidth={1.5} />
            রিফ্রেশ ডাটা
          </GlassButton>
        </div>
      </div>

      {/* Global Status Feedback */}
      {feedback && (
        <div className={`p-3.5 rounded-xl text-xs font-semibold flex items-center justify-between border ${
          feedback.type === 'success'
            ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/50 text-emerald-700 dark:text-emerald-300'
            : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900/50 text-rose-700 dark:text-rose-300'
        }`}>
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" strokeWidth={1.5} /> : <AlertCircle className="w-4 h-4 shrink-0" strokeWidth={1.5} />}
            <span>{feedback.message}</span>
          </div>
          <GlassButton onClick={() => setFeedback(null)} className="text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer" tint={0.5}>
            <X className="w-4 h-4" strokeWidth={1.5} />
          </GlassButton>
        </div>
      )}

      {/* Metric Cards Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-amber-700 dark:text-amber-400">অপেক্ষারত (পেন্ডিং)</span>
            <span className="p-1.5 rounded-[8px] bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-900/50">
              <Clock className="w-4 h-4" strokeWidth={1.5} />
            </span>
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-50">
            {pendingRecharges.length + pendingWifi.length} টি
          </div>
          <div className="text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
            রিচার্জ: {pendingRecharges.length} | ওয়াইফাই: {pendingWifi.length}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">মোট সফল রিচার্জ ভলিউম</span>
            <span className="p-1.5 rounded-[8px] bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/50">
              <CheckCircle2 className="w-4 h-4" strokeWidth={1.5} />
            </span>
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
            ৳ {totalRechargeVolume.toFixed(2)}
          </div>
          <div className="text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
            {approvedRecharges.length} টি সম্পন্ন রিচার্জ
          </div>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#104b98] dark:text-blue-400">মোট সফল ওয়াইফাই বিল</span>
            <span className="p-1.5 rounded-[8px] bg-blue-50 dark:bg-blue-950/30 text-[#104b98] dark:text-blue-400 border border-blue-200 dark:border-blue-900/50">
              <Wifi className="w-4 h-4" strokeWidth={1.5} />
            </span>
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-[#104b98] dark:text-blue-400">
            ৳ {totalWifiVolume.toFixed(2)}
          </div>
          <div className="text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
            {approvedWifi.length} টি পেইড বিল
          </div>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-rose-700 dark:text-rose-400">বাতিলকৃত রিকোয়েস্ট</span>
            <span className="p-1.5 rounded-[8px] bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-900/50">
              <XCircle className="w-4 h-4" strokeWidth={1.5} />
            </span>
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-rose-700 dark:text-rose-400">
            {rejectedRecharges.length + rejectedWifi.length} টি
          </div>
          <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
            ওয়ালেটে স্বয়ংক্রিয় রিফান্ডেড
          </div>
        </div>
      </div>

      {/* Main Container */}
      <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-5">
        
        {/* Navigation Tabs (Mobile Recharge vs WiFi Bill) */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-zinc-200 dark:border-zinc-800 pb-4">
          <div className="flex items-center gap-2">
            <GlassButton
              onClick={() => setActiveTab('recharge')}
              className={`h-9 flex items-center gap-2 px-3.5 rounded-[10px] text-xs font-semibold transition-colors cursor-pointer border ${
                activeTab === 'recharge'
                  ? 'bg-[#c2410c] text-white border-[#c2410c]'
                  : 'bg-zinc-50 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-zinc-100 border-zinc-200 dark:border-zinc-800'
              }`}
             material="tinted" tint={0.5}>
              <Smartphone className="w-4 h-4" strokeWidth={1.5} />
              <span className="tabular-nums">মোবাইল রিচার্জ ({recharges.length})</span>
              {pendingRecharges.length > 0 && (
                <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono tabular-nums font-semibold ${
                  activeTab === 'recharge' ? 'bg-white/20 text-white' : 'bg-orange-50 dark:bg-orange-950/40 text-[#c2410c] dark:text-orange-400'
                }`}>
                  {pendingRecharges.length}
                </span>
              )}
            </GlassButton>

            <GlassButton
              onClick={() => setActiveTab('wifi')}
              className={`h-9 flex items-center gap-2 px-3.5 rounded-[10px] text-xs font-semibold transition-colors cursor-pointer border ${
                activeTab === 'wifi'
                  ? 'bg-[#104b98] text-white border-[#104b98]'
                  : 'bg-zinc-50 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-zinc-100 border-zinc-200 dark:border-zinc-800'
              }`}
             material="tinted" tint={0.5}>
              <Wifi className="w-4 h-4" strokeWidth={1.5} />
              <span className="tabular-nums">ওয়াইফাই বিল পে ({wifiBills.length})</span>
              {pendingWifi.length > 0 && (
                <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono tabular-nums font-semibold ${
                  activeTab === 'wifi' ? 'bg-white/20 text-white' : 'bg-blue-50 dark:bg-blue-950/40 text-[#104b98] dark:text-blue-400'
                }`}>
                  {pendingWifi.length}
                </span>
              )}
            </GlassButton>
          </div>

          {/* Search & Status Filters */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" strokeWidth={1.5} />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="নম্বর, নাম, TrxID খুঁজুন..."
                className="h-9 pl-8 pr-3 text-xs rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 w-48 sm:w-56 focus:outline-none focus:border-[#c2410c]"
              />
            </div>

            <select
              value={statusFilter}
              onChange={(e: any) => setStatusFilter(e.target.value)}
              className="h-9 px-3 text-xs font-semibold rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 focus:outline-none focus:border-[#c2410c] cursor-pointer"
            >
              <option value="all">সকল স্ট্যাটাস</option>
              <option value="pending">পেন্ডিং</option>
              <option value="approved">অনুমোদিত (সফল)</option>
              <option value="rejected">বাতিল</option>
            </select>

            {activeTab === 'recharge' && (
              <select
                value={operatorFilter}
                onChange={(e) => setOperatorFilter(e.target.value)}
                className="h-9 px-3 text-xs font-semibold rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 focus:outline-none focus:border-[#c2410c] cursor-pointer"
              >
                <option value="all">সকল অপারেটর</option>
                <option value="Grameenphone">Grameenphone</option>
                <option value="Robi">Robi</option>
                <option value="Banglalink">Banglalink</option>
                <option value="Airtel">Airtel</option>
                <option value="Teletalk">Teletalk</option>
              </select>
            )}
          </div>
        </div>

        {/* TABS CONTENT: RECHARGE & WIFI BILL */}
        {loading ? (
          <TableSkeleton rows={6} cols={6} />
        ) : (
          <>
            {activeTab === 'recharge' && (
              <div className="space-y-4">
                {filteredRecharges.length === 0 ? (
                  <div className="text-center py-16 px-4 border border-dashed border-zinc-200 dark:border-zinc-800 rounded-xl bg-zinc-50 dark:bg-zinc-900/50">
                    <Smartphone className="w-10 h-10 text-zinc-300 dark:text-zinc-700 mx-auto mb-3" strokeWidth={1.5} />
                    <h4 className="font-bold text-zinc-700 dark:text-zinc-300 text-sm">কোনো রিচার্জ রিকোয়েস্ট মেলেনি</h4>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                      রিসেলাররা মোবাইল রিচার্জ সাবমিট করলে এখানে তাৎক্ষণিকভাবে তালিকাভুক্ত হবে।
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="bg-zinc-50 dark:bg-zinc-900 text-zinc-500 dark:text-zinc-400 font-semibold uppercase tracking-wider border-b border-zinc-200 dark:border-zinc-800">
                        <tr>
                          <th className="p-3.5">রিসেলার তথ্য</th>
                          <th className="p-3.5">প্রাপক মোবাইল নম্বর</th>
                          <th className="p-3.5">অপারেটর ও ধরন</th>
                          <th className="p-3.5">পরিমাণ ও কমিশন</th>
                          <th className="p-3.5">পেমেন্ট মাধ্যম / TrxID</th>
                          <th className="p-3.5">তারিখ ও সময়</th>
                          <th className="p-3.5">স্ট্যাটাস</th>
                          <th className="p-3.5 text-right">অ্যাকশন</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                        {filteredRecharges.map((item) => (
                          <tr key={item.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-900/60 transition-colors">
                            <td className="p-3.5">
                              <div className="font-bold text-zinc-900 dark:text-zinc-50">{item.userName}</div>
                              <div className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono">{item.userEmail}</div>
                            </td>

                            <td className="p-3.5">
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono tabular-nums font-bold text-sm text-[#c2410c] dark:text-orange-400">
                                  {item.recipientNumber}
                                </span>
                                <GlassButton
                                  onClick={() => copyToClipboard(item.recipientNumber)}
                                  className="p-1 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-[8px] text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"
                                  title="কপি নম্বর"
                                 tint={0.5}>
                                  {copiedText === item.recipientNumber ? <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" strokeWidth={1.5} /> : <Copy className="w-3.5 h-3.5" strokeWidth={1.5} />}
                                </GlassButton>
                              </div>
                            </td>

                            <td className="p-3.5">
                              <span className="font-bold text-zinc-800 dark:text-zinc-200">{item.operator}</span>
                              <span className="ml-1 text-[10px] text-zinc-500 dark:text-zinc-400">({item.simType})</span>
                            </td>

                            <td className="p-3.5">
                              <div className="font-bold font-mono tabular-nums text-sm text-zinc-900 dark:text-zinc-50">৳ {item.amount.toFixed(2)}</div>
                              <div className="text-[11px] font-semibold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">কমিশন: ৳ {item.commission.toFixed(2)}</div>
                            </td>

                            <td className="p-3.5">
                              <div className="flex items-center gap-1">
                                <span className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border ${
                                  item.paymentSource === 'WALLET'
                                    ? 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-900/50'
                                    : 'bg-orange-50 dark:bg-orange-950/30 text-[#c2410c] dark:text-orange-400 border-orange-200 dark:border-orange-900/50'
                                }`}>
                                  {item.paymentSource === 'WALLET' ? 'রিসেলার ওয়ালেট' : item.paymentSource}
                                </span>
                              </div>
                              <div className="text-[11px] font-mono text-zinc-600 dark:text-zinc-400 mt-0.5">
                                {item.trxId}
                              </div>
                              {item.senderNumber && item.paymentSource !== 'WALLET' && (
                                <div className="text-[10px] text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
                                  সেন্ডার: {item.senderNumber}
                                </div>
                              )}
                            </td>

                            <td className="p-3.5 text-zinc-500 dark:text-zinc-400 text-[11px] tabular-nums">
                              <div>{new Date(item.createdAt).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric' })}</div>
                              <div className="text-[10px] text-zinc-400">{new Date(item.createdAt).toLocaleTimeString('bn-BD', { hour: '2-digit', minute: '2-digit' })}</div>
                            </td>

                            <td className="p-3.5">
                              {item.status === 'pending' && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-900/50">
                                  <Clock className="w-3 h-3" strokeWidth={1.5} /> অপেক্ষারত
                                </span>
                              )}
                              {item.status === 'approved' && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/50">
                                  <CheckCircle2 className="w-3 h-3" strokeWidth={1.5} /> সফল
                                </span>
                              )}
                              {item.status === 'rejected' && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-900/50">
                                  <XCircle className="w-3 h-3" strokeWidth={1.5} /> বাতিল
                                </span>
                              )}
                              {item.adminNote && (
                                <div className="text-[10px] text-zinc-500 dark:text-zinc-400 mt-1 max-w-[150px] truncate" title={item.adminNote}>
                                  নোট: {item.adminNote}
                                </div>
                              )}
                            </td>

                            <td className="p-3.5 text-right">
                              {item.status === 'pending' ? (
                                <div className="flex items-center justify-end gap-1.5">
                                  <GlassButton
                                    onClick={() => handleOpenActionModal(item, 'approve')}
                                    className="h-8 px-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-[8px] font-semibold text-xs transition-colors cursor-pointer flex items-center gap-1"
                                   size="sm" material="tinted" tint={0.5}>
                                    <Check className="w-3.5 h-3.5" strokeWidth={1.5} />
                                    অনুমোদন
                                  </GlassButton>
                                  <GlassButton
                                    onClick={() => handleOpenActionModal(item, 'reject')}
                                    className="h-8 px-3 bg-white dark:bg-[#111113] hover:bg-rose-50 dark:hover:bg-rose-950/30 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-900/50 rounded-[8px] font-semibold text-xs transition-colors cursor-pointer flex items-center gap-1"
                                   size="sm" material="tinted" tint={0.5}>
                                    <X className="w-3.5 h-3.5" strokeWidth={1.5} />
                                    বাতিল
                                  </GlassButton>
                                </div>
                              ) : (
                                <span className="text-[11px] text-zinc-400 italic">সম্পন্ন হয়েছে</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* TAB 2: WIFI BILL TABLE */}
            {activeTab === 'wifi' && (
              <div className="space-y-4">
                {filteredWifi.length === 0 ? (
                  <div className="text-center py-14 px-4 border border-dashed border-zinc-200 dark:border-zinc-800 rounded-xl bg-zinc-50 dark:bg-zinc-900/50">
                    <Wifi className="w-10 h-10 text-zinc-400 mx-auto mb-2.5" strokeWidth={1.5} />
                    <h4 className="font-semibold text-zinc-800 dark:text-zinc-200 text-sm">কোনো ওয়াইফাই বিল রিকোয়েস্ট মেলেনি</h4>
                    <p className="text-xs text-zinc-500 mt-1">
                      রিসেলাররা ওয়াইফাই ও ইন্টারনেট বিল দিলে এখানে তাৎক্ষণিকভাবে তালিকাভুক্ত হবে।
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="bg-zinc-50 dark:bg-zinc-900 text-zinc-500 dark:text-zinc-400 font-semibold uppercase tracking-wider text-[11px] border-b border-zinc-200 dark:border-zinc-800">
                        <tr>
                          <th className="p-3.5">রিসেলার তথ্য</th>
                          <th className="p-3.5">আইএসপি ও গ্রাহক আইডি</th>
                          <th className="p-3.5">গ্রাহক মোবাইল নম্বর</th>
                          <th className="p-3.5">বিলের মাস</th>
                          <th className="p-3.5">পরিমাণ</th>
                          <th className="p-3.5">পেমেন্ট মাধ্যম / TrxID</th>
                          <th className="p-3.5">তারিখ</th>
                          <th className="p-3.5">স্ট্যাটাস</th>
                          <th className="p-3.5 text-right">অ্যাকশন</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                        {filteredWifi.map((item) => (
                          <tr key={item.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-900/50 transition-colors">
                            <td className="p-3.5">
                              <div className="font-semibold text-zinc-900 dark:text-zinc-100">{item.userName}</div>
                              <div className="text-[11px] text-zinc-500 font-mono">{item.userEmail}</div>
                            </td>

                            <td className="p-3.5">
                              <div className="font-semibold text-[#104b98] dark:text-blue-400">{item.ispName}</div>
                              <div className="flex items-center gap-1.5 mt-0.5">
                                <span className="font-mono font-semibold text-zinc-800 dark:text-zinc-200 tabular-nums">ID: {item.customerId}</span>
                                <GlassButton
                                  onClick={() => copyToClipboard(item.customerId)}
                                  className="p-1 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"
                                  title="কপি আইডি"
                                 tint={0.5}>
                                  {copiedText === item.customerId ? <Check className="w-3 h-3 text-emerald-600" strokeWidth={1.5} /> : <Copy className="w-3 h-3" strokeWidth={1.5} />}
                                </GlassButton>
                              </div>
                            </td>

                            <td className="p-3.5 font-mono text-zinc-700 dark:text-zinc-300 tabular-nums">
                              {item.customerPhone}
                            </td>

                            <td className="p-3.5 text-zinc-700 dark:text-zinc-300 font-medium">
                              {item.billMonth}
                            </td>

                            <td className="p-3.5">
                              <div className="font-bold text-sm text-zinc-900 dark:text-zinc-100 font-mono tabular-nums">৳ {item.amount.toFixed(2)}</div>
                            </td>

                            <td className="p-3.5">
                              <div className="flex items-center gap-1">
                                <span className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border ${
                                  item.paymentSource === 'WALLET'
                                    ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-900/60'
                                    : 'bg-sky-50 dark:bg-sky-950/40 text-[#104b98] dark:text-blue-400 border-sky-200 dark:border-sky-900/60'
                                }`}>
                                  {item.paymentSource === 'WALLET' ? 'রিসেলার ওয়ালেট' : item.paymentSource}
                                </span>
                              </div>
                              <div className="text-[11px] font-mono text-zinc-600 dark:text-zinc-400 mt-0.5">
                                {item.trxId}
                              </div>
                              {item.senderNumber && item.paymentSource !== 'WALLET' && (
                                <div className="text-[10px] text-zinc-500">
                                  সেন্ডার: {item.senderNumber}
                                </div>
                              )}
                            </td>

                            <td className="p-3.5 text-zinc-500 text-[11px] tabular-nums">
                              <div>{new Date(item.createdAt).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric' })}</div>
                            </td>

                            <td className="p-3.5">
                              {item.status === 'pending' && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-900/60">
                                  <Clock className="w-3 h-3" strokeWidth={1.5} /> অপেক্ষারত
                                </span>
                              )}
                              {item.status === 'approved' && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/60">
                                  <CheckCircle2 className="w-3 h-3" strokeWidth={1.5} /> সফল
                                </span>
                              )}
                              {item.status === 'rejected' && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-900/60">
                                  <XCircle className="w-3 h-3" strokeWidth={1.5} /> বাতিল
                                </span>
                              )}
                              {item.adminNote && (
                                <div className="text-[10px] text-zinc-500 mt-1 max-w-[150px] truncate" title={item.adminNote}>
                                  নোট: {item.adminNote}
                                </div>
                              )}
                            </td>

                            <td className="p-3.5 text-right">
                              {item.status === 'pending' ? (
                                <div className="flex items-center justify-end gap-1.5">
                                  <GlassButton
                                    onClick={() => handleOpenActionModal(item, 'approve')}
                                    className="h-8 px-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-[8px] font-semibold text-xs transition-colors cursor-pointer inline-flex items-center gap-1"
                                   size="sm" material="tinted" tint={0.5}>
                                    <Check className="w-3.5 h-3.5" strokeWidth={1.5} />
                                    অনুমোদন
                                  </GlassButton>
                                  <GlassButton
                                    onClick={() => handleOpenActionModal(item, 'reject')}
                                    className="h-8 px-2.5 bg-white dark:bg-zinc-900 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-900/60 rounded-[8px] font-semibold text-xs transition-colors cursor-pointer inline-flex items-center gap-1"
                                   size="sm" material="tinted" tint={0.5}>
                                    <X className="w-3.5 h-3.5" strokeWidth={1.5} />
                                    বাতিল
                                  </GlassButton>
                                </div>
                              ) : (
                                <span className="text-[11px] text-zinc-400 italic">সম্পন্ন হয়েছে</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* Action Dialog (Approve or Reject) */}
      {selectedRequest && actionType && (
        <div className="fixed inset-0 bg-zinc-950/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl w-full max-w-md shadow-sm overflow-hidden">
            <div className="px-5 py-4 bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 flex items-center gap-3">
              <div className={`w-9 h-9 rounded-[8px] border flex items-center justify-center shrink-0 ${
                actionType === 'approve'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-900/60'
                  : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400 border-rose-200 dark:border-rose-900/60'
              }`}>
                {actionType === 'approve' ? <CheckCircle2 className="w-4 h-4" strokeWidth={1.5} /> : <XCircle className="w-4 h-4" strokeWidth={1.5} />}
              </div>
              <div>
                <h3 className="font-bold text-sm text-zinc-900 dark:text-zinc-100">
                  {actionType === 'approve' ? 'রিকোয়েস্ট অনুমোদন করুন' : 'রিকোয়েস্ট বাতিল করুন'}
                </h3>
                <p className="text-[11px] text-zinc-500 mt-0.5">
                  {actionType === 'approve' ? 'রিচার্জ সম্পন্ন হওয়ার পর কনফার্ম করুন' : 'বাতিল করলে ওয়ালেট ব্যালেন্স স্বয়ংক্রিয় ফেরত যাবে'}
                </p>
              </div>
            </div>

            <div className="p-5 space-y-4">
              {/* Overview */}
              <div className="p-3.5 bg-zinc-50 dark:bg-zinc-900 rounded-[10px] border border-zinc-200 dark:border-zinc-800 space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-zinc-500">রিসেলার:</span>
                  <span className="font-semibold text-zinc-900 dark:text-zinc-100">{selectedRequest.userName}</span>
                </div>
                {'recipientNumber' in selectedRequest ? (
                  <>
                    <div className="flex justify-between">
                      <span className="text-zinc-500">মোবাইল নম্বর:</span>
                      <span className="font-mono font-semibold text-[#c2410c] dark:text-orange-400 tabular-nums">{selectedRequest.recipientNumber}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-zinc-500">অপারেটর:</span>
                      <span className="font-semibold text-zinc-800 dark:text-zinc-200">{selectedRequest.operator} ({selectedRequest.simType})</span>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="flex justify-between">
                      <span className="text-zinc-500">আইএসপি:</span>
                      <span className="font-semibold text-[#104b98] dark:text-blue-400">{selectedRequest.ispName}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-zinc-500">গ্রাহক আইডি:</span>
                      <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums">{selectedRequest.customerId}</span>
                    </div>
                  </>
                )}
                <div className="flex justify-between border-t border-zinc-200 dark:border-zinc-800 pt-2">
                  <span className="text-zinc-500">টাকার পরিমাণ:</span>
                  <span className="font-bold text-sm text-zinc-900 dark:text-zinc-100 font-mono tabular-nums">৳ {selectedRequest.amount.toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-500">পেমেন্ট মাধ্যম:</span>
                  <span className="font-semibold text-emerald-700 dark:text-emerald-400">{selectedRequest.paymentSource}</span>
                </div>
              </div>

              {/* Inputs */}
              {actionType === 'approve' ? (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                      অপারেটর TrxID / কনফার্মেশন কোড (ঐচ্ছিক)
                    </label>
                    <input
                      type="text"
                      value={operatorTrxId}
                      onChange={(e) => setOperatorTrxId(e.target.value)}
                      placeholder="যেমন: GP91024589"
                      className="w-full h-9 px-3 text-xs rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 focus:outline-none focus:border-[#c2410c]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                      অ্যাডমিন নোট (ঐচ্ছিক)
                    </label>
                    <input
                      type="text"
                      value={adminNote}
                      onChange={(e) => setAdminNote(e.target.value)}
                      placeholder="সফল রিচার্জ"
                      className="w-full h-9 px-3 text-xs rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 focus:outline-none focus:border-[#c2410c]"
                    />
                  </div>
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                    বাতিলের কারণ (রিসেলার দেখতে পারবেন) <span className="text-rose-500">*</span>
                  </label>
                  <textarea
                    rows={2}
                    required
                    value={adminNote}
                    onChange={(e) => setAdminNote(e.target.value)}
                    placeholder="যেমন: ভুল মোবাইল নম্বর অথবা অপারেটর সার্ভার ডাউন"
                    className="w-full px-3 py-2 text-xs rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 focus:outline-none focus:border-[#c2410c]"
                  />
                  {selectedRequest.paymentSource === 'WALLET' && (
                    <p className="text-[11px] text-emerald-700 dark:text-emerald-400 mt-1.5 font-medium">
                      ✓ বাতিল করার সাথে সাথে ৳ {selectedRequest.amount} স্বয়ংক্রিয়ভাবে রিসেলারের ওয়ালেটে রিফান্ড হবে।
                    </p>
                  )}
                </div>
              )}

              {modalError && (
                <div className="p-3 rounded-[10px] bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-400 text-xs font-semibold">
                  {modalError}
                </div>
              )}

              {/* Modal Actions */}
              <div className="flex items-center gap-2.5 pt-1">
                <GlassButton
                  onClick={() => {
                    setSelectedRequest(null);
                    setActionType(null);
                    setModalError(null);
                  }}
                  className="flex-1 h-9 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 font-semibold rounded-[10px] text-xs transition-colors cursor-pointer"
                 material="tinted" tint={0.5}>
                  বাতিল
                </GlassButton>
                <GlassButton
                  onClick={handleConfirmAction}
                  disabled={processing || (actionType === 'reject' && !adminNote.trim())}
                  className={`flex-1 h-9 text-white font-semibold rounded-[10px] text-xs transition-colors cursor-pointer disabled:opacity-50 ${
                    actionType === 'approve' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-rose-600 hover:bg-rose-700'
                  }`}
                 material="tinted" tint={0.5}>
                  {processing ? 'প্রসেসিং...' : actionType === 'approve' ? 'অনুমোদন নিশ্চিত করুন' : 'বাতিল ও রিফান্ড করুন'}
                </GlassButton>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
