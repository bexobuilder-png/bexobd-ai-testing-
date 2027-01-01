import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { 
  Wallet, 
  Search, 
  CheckCircle2, 
  XCircle, 
  Clock, 
  RefreshCw, 
  AlertCircle, 
  Copy, 
  Check, 
  ExternalLink, 
  User, 
  Phone, 
  Hash, 
  Filter, 
  DollarSign, 
  Calendar,
  X,
  Sparkles,
  ShieldCheck
} from 'lucide-react';
import { 
  getAllAddBalanceRequests, 
  approveAddBalanceRequest, 
  rejectAddBalanceRequest, 
  AddBalanceRequest 
} from '../../lib/addBalanceService';
import { GlassButton } from '@/components/liquid-glass';

export default function AdminAddBalancePage() {
  const [searchParams] = useSearchParams();
  const [requests, setRequests] = useState<AddBalanceRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all');
  const [methodFilter, setMethodFilter] = useState<string>('all');
  const [copiedText, setCopiedText] = useState<string | null>(null);

  const [selectedRequest, setSelectedRequest] = useState<AddBalanceRequest | null>(null);
  const [actionType, setActionType] = useState<'approve' | 'reject' | null>(null);
  const [adminNote, setAdminNote] = useState('');
  const [processing, setProcessing] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  useEffect(() => {
    const statusParam = searchParams.get('status')?.toLowerCase();
    if (statusParam === 'pending' || statusParam === 'approved' || statusParam === 'rejected' || statusParam === 'all') {
      setStatusFilter(statusParam);
    }
  }, [searchParams]);

  useEffect(() => {
    loadRequests();
    const handleSync = () => loadRequests();
    window.addEventListener('bexo_add_balance_updated', handleSync);
    window.addEventListener('bexo_wallet_updated', handleSync);

    const channel = supabase
      .channel('admin_add_balance_realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'premium_video_requests' }, () => {
        loadRequests();
      })
      .subscribe();

    return () => {
      window.removeEventListener('bexo_add_balance_updated', handleSync);
      window.removeEventListener('bexo_wallet_updated', handleSync);
      supabase.removeChannel(channel);
    };
  }, []);

  useEffect(() => {
    const reqParam = searchParams.get('request');
    if (reqParam && requests.length > 0 && !selectedRequest) {
      const matched = requests.find(r => r.id === reqParam);
      if (matched && matched.status === 'pending') {
        openActionModal(matched, 'approve');
      } else if (matched) {
        setSearchQuery(matched.trxId || matched.id);
      }
    }
  }, [searchParams, requests]);

  const loadRequests = async () => {
    setLoading(true);
    try {
      const data = await getAllAddBalanceRequests();
      setRequests(data);
    } catch (e) {
      console.error('Failed to load add balance requests:', e);
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    setCopiedText(label);
    setTimeout(() => setCopiedText(null), 2500);
  };

  const openActionModal = (request: AddBalanceRequest, type: 'approve' | 'reject') => {
    setSelectedRequest(request);
    setActionType(type);
    setAdminNote('');
    setFeedback(null);
  };

  const closeActionModal = () => {
    setSelectedRequest(null);
    setActionType(null);
    setAdminNote('');
  };

  const handleConfirmAction = async () => {
    if (!selectedRequest || !actionType) return;
    setProcessing(true);
    setFeedback(null);

    try {
      if (actionType === 'approve') {
        const res = await approveAddBalanceRequest(selectedRequest.id, adminNote);
        setFeedback({
          type: 'success',
          message: `✓ ৳${selectedRequest.amount} টাকা সফলভাবে ${selectedRequest.userName}-এর ওয়ালেটে ক্রেডিট করা হয়েছে! বর্তমান ওয়ালেট ব্যালেন্স: ৳${res.newBalance.toFixed(2)}`
        });
      } else {
        await rejectAddBalanceRequest(selectedRequest.id, adminNote || 'পেমেন্ট ভেরিফিকেশন ব্যর্থ হয়েছে');
        setFeedback({
          type: 'success',
          message: `রিকোয়েস্টটি বাতিল করা হয়েছে।`
        });
      }

      await loadRequests();
      setTimeout(() => {
        closeActionModal();
      }, 1200);

    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err.message || 'অ্যাকশন সম্পন্ন করতে সমস্যা হয়েছে।'
      });
    } finally {
      setProcessing(false);
    }
  };

  const totalRequests = requests.length;
  const pendingRequests = requests.filter(r => r.status === 'pending');
  const approvedRequests = requests.filter(r => r.status === 'approved');
  const rejectedRequests = requests.filter(r => r.status === 'rejected');
  const totalApprovedAmount = approvedRequests.reduce((sum, r) => sum + r.amount, 0);

  const filteredRequests = requests.filter(r => {
    const q = searchQuery.toLowerCase().trim();
    const matchQuery = !q || (
      r.trxId.toLowerCase().includes(q) ||
      r.senderNumber.toLowerCase().includes(q) ||
      r.userName.toLowerCase().includes(q) ||
      r.userPhone.toLowerCase().includes(q) ||
      r.reference.toLowerCase().includes(q) ||
      String(r.amount).includes(q)
    );

    const matchStatus = statusFilter === 'all' || r.status === statusFilter;
    const matchMethod = methodFilter === 'all' || r.paymentMethod.toLowerCase() === methodFilter.toLowerCase();

    return matchQuery && matchStatus && matchMethod;
  });

  return (
    <div className="space-y-5 pb-16">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5">
        <div className="flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-[10px] bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 flex items-center justify-center border border-emerald-200/80 dark:border-emerald-900/60 shrink-0">
            <Wallet className="w-5 h-5" strokeWidth={1.5} />
          </div>
          <div>
            <h1 className="text-lg font-bold text-zinc-900 dark:text-zinc-100 tracking-tight">অ্যাড ব্যালেন্স রিকোয়েস্ট (Add Balance)</h1>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              বিকাশ ও নগদ TrxID যাচাই করুন এবং এক ক্লিকে ব্যালেন্স ব্যাকগ্রাউন্ডে ক্রেডিট করুন।
            </p>
          </div>
        </div>

        <GlassButton
          onClick={loadRequests}
          className="h-9 flex items-center justify-center gap-2 px-3.5 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 rounded-[10px] text-xs font-medium transition-colors border border-zinc-200 dark:border-zinc-800 cursor-pointer shrink-0"
         material="tinted" tint={0.5}>
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-[#c2410c]' : ''}`} strokeWidth={1.5} />
          <span>রিফ্রেশ ডেটা</span>
        </GlassButton>
      </div>

      {/* Metric Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white dark:bg-[#111113] border border-amber-200/80 dark:border-amber-900/60 rounded-xl p-4">
          <span className="text-xs font-medium text-amber-700 dark:text-amber-400">পেন্ডিং আবেদন</span>
          <div className="text-2xl font-bold text-amber-700 dark:text-amber-400 mt-1 tabular-nums">{pendingRequests.length}টি</div>
        </div>

        <div className="bg-white dark:bg-[#111113] border border-emerald-200/80 dark:border-emerald-900/60 rounded-xl p-4">
          <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">অনুমোদিত রিকোয়েস্ট</span>
          <div className="text-2xl font-bold text-emerald-700 dark:text-emerald-400 mt-1 tabular-nums">{approvedRequests.length}টি</div>
        </div>

        <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4">
          <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">মোট অনুমোদিত টাকা</span>
          <div className="text-2xl font-bold text-zinc-900 dark:text-zinc-100 mt-1 font-mono tabular-nums">৳{totalApprovedAmount.toLocaleString('en-US')}</div>
        </div>

        <div className="bg-white dark:bg-[#111113] border border-rose-200/80 dark:border-rose-900/60 rounded-xl p-4">
          <span className="text-xs font-medium text-rose-700 dark:text-rose-400">বাতিল আবেদন</span>
          <div className="text-2xl font-bold text-rose-700 dark:text-rose-400 mt-1 tabular-nums">{rejectedRequests.length}টি</div>
        </div>
      </div>

      {/* Search & Filters */}
      <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-3.5 flex flex-col md:flex-row items-center justify-between gap-3">
        <div className="relative flex-1 w-full">
          <Search className="w-4 h-4 text-zinc-400 dark:text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" strokeWidth={1.5} />
          <input
            type="text"
            placeholder="TrxID, নাম, ফোন বা রেফারেন্স দিয়ে খুঁজুন..."
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            className="w-full h-9 pl-9 pr-4 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs font-medium text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#c2410c]"
          />
        </div>

        <div className="flex items-center gap-2 w-full md:w-auto">
          <select
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value as any)}
            className="h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-xs font-medium text-zinc-700 dark:text-zinc-300 focus:outline-none focus:border-[#c2410c] cursor-pointer"
          >
            <option value="all">সব স্ট্যাটাস</option>
            <option value="pending">পেন্ডিং</option>
            <option value="approved">অনুমোদিত</option>
            <option value="rejected">বাতিল</option>
          </select>
        </div>
      </div>

      {/* Requests Table */}
      <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-4 space-y-2.5">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-12 rounded-[10px] bg-zinc-100 dark:bg-zinc-900" />
            ))}
          </div>
        ) : filteredRequests.length === 0 ? (
          <div className="p-12 text-center text-zinc-500 dark:text-zinc-400 text-xs">কোনো রিকোয়েস্ট পাওয়া যায়নি।</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-zinc-800 dark:text-zinc-200">
              <thead className="bg-zinc-50 dark:bg-zinc-900 text-[11px] uppercase font-semibold text-zinc-500 dark:text-zinc-400 border-b border-zinc-200 dark:border-zinc-800">
                <tr>
                  <th className="py-3 px-4">ইউজার</th>
                  <th className="py-3 px-4">রেফারেন্স</th>
                  <th className="py-3 px-4">মেথড &amp; প্রেরক</th>
                  <th className="py-3 px-4">TrxID</th>
                  <th className="py-3 px-4">পরিমাণ</th>
                  <th className="py-3 px-4">স্ট্যাটাস</th>
                  <th className="py-3 px-4 text-right">অ্যাকশন</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {filteredRequests.map(req => {
                  const isPending = req.status === 'pending';
                  return (
                    <tr key={req.id} className="hover:bg-zinc-50/70 dark:hover:bg-zinc-900/50 transition-colors">
                      <td className="py-3 px-4">
                        <p className="font-semibold text-zinc-900 dark:text-zinc-100">{req.userName}</p>
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">{req.senderNumber || req.userPhone}</p>
                      </td>
                      <td className="py-3 px-4 font-mono font-medium text-zinc-700 dark:text-zinc-300 tabular-nums">{req.reference}</td>
                      <td className="py-3 px-4 font-medium text-zinc-800 dark:text-zinc-200 tabular-nums">{req.paymentMethod} ({req.senderNumber})</td>
                      <td className="py-3 px-4 font-mono font-semibold text-[#c2410c] dark:text-orange-400 tabular-nums">{req.trxId}</td>
                      <td className="py-3 px-4 font-mono font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">৳{req.amount.toFixed(2)}</td>
                      <td className="py-3 px-4">
                        <span className={`px-2 py-0.5 text-[10px] font-semibold uppercase rounded-md border ${
                          req.status === 'approved' ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 border-emerald-200/80 dark:border-emerald-900/60' :
                          req.status === 'rejected' ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-400 border-rose-200/80 dark:border-rose-900/60' :
                          'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-400 border-amber-200/80 dark:border-amber-900/60'
                        }`}>
                          {req.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        {isPending && (
                          <div className="flex items-center justify-end gap-1.5">
                            <GlassButton
                              onClick={() => openActionModal(req, 'approve')}
                              className="h-7 px-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-[8px] font-medium text-xs cursor-pointer transition-colors"
                             size="sm" material="tinted" tint={0.5}>
                              অনুমোদন
                            </GlassButton>
                            <GlassButton
                              onClick={() => openActionModal(req, 'reject')}
                              className="h-7 px-2.5 bg-white dark:bg-[#111113] hover:bg-rose-50 dark:hover:bg-rose-950/40 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-900/60 rounded-[8px] font-medium text-xs cursor-pointer transition-colors"
                             size="sm" material="tinted" tint={0.5}>
                              বাতিল
                            </GlassButton>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal */}
      {selectedRequest && actionType && (
        <div className="fixed inset-0 bg-zinc-950/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl max-w-md w-full p-6 shadow-sm space-y-4">
            <h3 className="font-semibold text-base text-zinc-900 dark:text-zinc-100">
              {actionType === 'approve' ? 'ব্যালেন্স অনুমোদন' : 'রিকোয়েস্ট বাতিল'}
            </h3>

            <div className="bg-zinc-50 dark:bg-zinc-900 p-4 rounded-[10px] border border-zinc-200 dark:border-zinc-800 text-xs space-y-1">
              <p className="text-zinc-600 dark:text-zinc-400">ইউজার: <strong className="text-zinc-900 dark:text-zinc-100">{selectedRequest.userName}</strong></p>
              <p className="text-zinc-600 dark:text-zinc-400">পরিমাণ: <strong className="text-emerald-700 dark:text-emerald-400 font-mono tabular-nums">৳{selectedRequest.amount}</strong></p>
              <p className="text-zinc-600 dark:text-zinc-400">TrxID: <strong className="font-mono text-[#c2410c] dark:text-orange-400">{selectedRequest.trxId}</strong></p>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                অ্যাডমিন নোট ({actionType === 'reject' ? 'বাতিলের কারণ' : 'ঐচ্ছিক'})
              </label>
              <textarea
                rows={2}
                value={adminNote}
                onChange={(e) => setAdminNote(e.target.value)}
                placeholder={actionType === 'reject' ? 'যেমন: সঠিক TrxID পাওয়া যায়নি' : 'অতিরিক্ত কোনো নোট থাকলে লিখুন...'}
                className="w-full px-3 py-2 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
              />
            </div>

            {feedback && (
              <p className={`text-xs font-medium p-2.5 rounded-[10px] border ${
                feedback.type === 'error'
                  ? 'bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-900/60'
                  : 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900/60'
              }`}>
                {feedback.message}
              </p>
            )}

            <div className="flex gap-2 pt-2">
              <GlassButton
                onClick={closeActionModal}
                className="flex-1 h-9 bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 rounded-[10px] text-xs font-medium cursor-pointer transition-colors"
               material="tinted" tint={0.5}>
                বাতিল
              </GlassButton>
              <GlassButton
                onClick={handleConfirmAction}
                disabled={processing}
                className="flex-1 h-9 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] text-xs font-medium cursor-pointer disabled:opacity-50 transition-colors"
               material="tinted" tint={0.5}>
                {processing ? 'প্রসেস হচ্ছে...' : 'কনফার্ম করুন'}
              </GlassButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
