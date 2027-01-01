import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { Briefcase, Plus, Search, CheckCircle2, XCircle, Trash2, Loader2, AlertCircle, Clock, RefreshCw } from 'lucide-react';
import { getFreelanceServices, addFreelanceService, deleteFreelanceService, getFreelanceOrders, updateFreelanceOrderStatus, FreelanceService, FreelanceOrder } from '../../lib/freelanceService';
import { getThumbnailProductImageUrl } from '../../lib/imageOptimizer';
import { GlassButton } from '@/components/liquid-glass';

export default function AdminFreelanceMarketplacePage() {
  const [searchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState<'posts' | 'orders'>('orders');
  
  const [services, setServices] = useState<FreelanceService[]>([]);
  const [orders, setOrders] = useState<FreelanceOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [confirmModal, setConfirmModal] = useState<{ type: 'delete_post' | 'reject_order'; id: string; label: string } | null>(null);
  const [confirmProcessing, setConfirmProcessing] = useState(false);

  // New Post Form State
  const [showAddForm, setShowAddForm] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newImage, setNewImage] = useState('');
  const [newPrice, setNewPrice] = useState(0);
  const [newPriceType, setNewPriceType] = useState('Per Dollar');
  const [newAuthor, setNewAuthor] = useState('');
  const [newLevel, setNewLevel] = useState('Mid Level');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    const tabParam = searchParams.get('tab')?.toLowerCase();
    if (tabParam === 'posts' || tabParam === 'orders') {
      setActiveTab(tabParam);
    }
  }, [searchParams]);

  useEffect(() => {
    loadData();
    const channel = supabase
      .channel('admin_freelance_realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, () => {
        loadData();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'premium_video_requests' }, () => {
        loadData();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  const loadData = async () => {
    setLoading(true);
    try {
      const [s, o] = await Promise.all([getFreelanceServices(), getFreelanceOrders()]);
      setServices(s);
      setOrders(o);
    } catch (err: any) {
      showMsg('error', err.message);
    } finally {
      setLoading(false);
    }
  };

  const showMsg = (type: 'success' | 'error', text: string) => {
    setMessage({ type, text });
    setTimeout(() => setMessage(null), 4000);
  };

  const handleAddPost = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    try {
      await addFreelanceService({
        title: newTitle,
        description: newDesc,
        image_url: newImage,
        price: newPrice,
        price_type: newPriceType,
        author_name: newAuthor,
        author_level: newLevel
      });
      showMsg('success', 'সার্ভিস পোস্ট সফলভাবে যোগ করা হয়েছে');
      setShowAddForm(false);
      
      setNewTitle(''); setNewDesc(''); setNewImage(''); setNewPrice(0); setNewPriceType('Per Dollar'); setNewAuthor(''); setNewLevel('Mid Level');
      loadData();
    } catch (err: any) {
      showMsg('error', err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeletePost = (id: string, title?: string) => {
    setConfirmModal({
      type: 'delete_post',
      id,
      label: title ? `"${title}" সার্ভিস পোস্টটি মুছে ফেলতে চান?` : 'এই সার্ভিস পোস্টটি কি মুছে ফেলতে চান?'
    });
  };

  const handleApproveOrder = async (id: string) => {
    try {
      await updateFreelanceOrderStatus(id, 'approved');
      showMsg('success', 'অর্ডার এপ্রুভ করা হয়েছে');
      loadData();
    } catch (err: any) {
      showMsg('error', err.message);
    }
  };

  const handleRejectOrder = (id: string, title?: string) => {
    setConfirmModal({
      type: 'reject_order',
      id,
      label: title ? `"${title}" অর্ডারটি বাতিল করতে চান?` : 'অর্ডারটি বাতিল করতে চান?'
    });
  };

  const executeConfirmModal = async () => {
    if (!confirmModal) return;
    setConfirmProcessing(true);
    try {
      if (confirmModal.type === 'delete_post') {
        await deleteFreelanceService(confirmModal.id);
        showMsg('success', 'পোস্ট মুছে ফেলা হয়েছে');
      } else {
        await updateFreelanceOrderStatus(confirmModal.id, 'rejected');
        showMsg('success', 'অর্ডার বাতিল করা হয়েছে');
      }
      setConfirmModal(null);
      await loadData();
    } catch (err: any) {
      showMsg('error', err.message || 'অ্যাকশন সম্পন্ন করতে সমস্যা হয়েছে');
    } finally {
      setConfirmProcessing(false);
    }
  };

  return (
    <div className="space-y-5 pb-16 text-xs">
      {/* Toast Alert */}
      {message && (
        <div className={`fixed top-16 right-4 sm:right-6 z-50 px-4 py-2.5 rounded-[10px] shadow-sm flex items-center gap-2 text-xs font-semibold border ${
          message.type === 'success'
            ? 'bg-emerald-50 dark:bg-emerald-950/90 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
            : 'bg-rose-50 dark:bg-rose-950/90 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-300'
        }`}>
          {message.type === 'success' ? <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" strokeWidth={1.5} /> : <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" strokeWidth={1.5} />}
          <span>{message.text}</span>
        </div>
      )}

      {/* PAGE HEADER */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 p-5 rounded-xl">
        <div className="flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-[10px] bg-orange-50 dark:bg-orange-950/40 border border-orange-200 dark:border-orange-900/60 text-[#c2410c] dark:text-orange-400 flex items-center justify-center shrink-0">
            <Briefcase className="w-5 h-5" strokeWidth={1.5} />
          </div>
          <div>
            <h1 className="text-base sm:text-lg font-bold text-zinc-900 dark:text-zinc-100">ফ্রিল্যান্স মার্কেটপ্লেস</h1>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              ফ্রিল্যান্স সার্ভিস পোস্ট ও অর্ডার প্রসেসিং কন্ট্রোল প্যানেল
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <GlassButton
            onClick={loadData}
            disabled={loading}
            className="h-9 px-3.5 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs font-semibold transition-colors inline-flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
           material="tinted" tint={0.5}>
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-[#c2410c]' : ''}`} strokeWidth={1.5} />
            <span>রিফ্রেশ</span>
          </GlassButton>
          {activeTab === 'posts' && (
            <GlassButton
              onClick={() => setShowAddForm(!showAddForm)}
              className="h-9 px-4 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] text-xs font-semibold transition-colors inline-flex items-center gap-1.5 cursor-pointer"
             material="tinted" tint={0.5}>
              {showAddForm ? 'বাতিল' : <><Plus className="w-4 h-4" strokeWidth={1.5} /> <span>নতুন পোস্ট</span></>}
            </GlassButton>
          )}
        </div>
      </div>

      {/* TABS */}
      <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-1.5 flex items-center gap-1.5">
        <GlassButton
          onClick={() => setActiveTab('orders')}
          className={`h-9 px-3.5 rounded-[8px] text-xs font-semibold transition-colors cursor-pointer tabular-nums ${
            activeTab === 'orders'
              ? 'bg-[#c2410c] text-white'
              : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-900'
          }`}
         material="tinted" tint={0.5}>
          সার্ভিস অর্ডার ({orders.filter(o => o.status === 'pending').length} Pending)
        </GlassButton>
        <GlassButton
          onClick={() => setActiveTab('posts')}
          className={`h-9 px-3.5 rounded-[8px] text-xs font-semibold transition-colors cursor-pointer ${
            activeTab === 'posts'
              ? 'bg-[#c2410c] text-white'
              : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-900'
          }`}
         material="tinted" tint={0.5}>
          সার্ভিস পোস্ট
        </GlassButton>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 3 }).map((_, idx) => (
            <div key={`skel-${idx}`} className="h-44 bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl" />
          ))}
        </div>
      ) : activeTab === 'posts' ? (
        <div className="space-y-5">
          {showAddForm && (
            <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-4">
              <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">নতুন সার্ভিস পোস্ট করুন</h2>
              <form onSubmit={handleAddPost} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                  <div>
                    <label className="block text-zinc-700 dark:text-zinc-300 font-semibold mb-1.5">সার্ভিস টাইটেল *</label>
                    <input type="text" required value={newTitle} onChange={e => setNewTitle(e.target.value)} className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]" placeholder="Professional Page Setup" />
                  </div>
                  <div>
                    <label className="block text-zinc-700 dark:text-zinc-300 font-semibold mb-1.5">কভার ফটো URL *</label>
                    <input type="url" required value={newImage} onChange={e => setNewImage(e.target.value)} className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]" placeholder="https://..." />
                  </div>
                  <div>
                    <label className="block text-zinc-700 dark:text-zinc-300 font-semibold mb-1.5">প্রাইস (টাকা) *</label>
                    <input type="number" required value={newPrice} onChange={e => setNewPrice(Number(e.target.value))} className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-zinc-900 dark:text-zinc-100 font-mono tabular-nums focus:outline-none focus:border-[#c2410c]" placeholder="790" />
                  </div>
                  <div>
                    <label className="block text-zinc-700 dark:text-zinc-300 font-semibold mb-1.5">প্রাইস ধরন *</label>
                    <input type="text" required value={newPriceType} onChange={e => setNewPriceType(e.target.value)} className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]" placeholder="Fixed / Per Project / Per Dollar" />
                  </div>
                  <div>
                    <label className="block text-zinc-700 dark:text-zinc-300 font-semibold mb-1.5">ফ্রিল্যান্সারের নাম *</label>
                    <input type="text" required value={newAuthor} onChange={e => setNewAuthor(e.target.value)} className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]" placeholder="Niloy Hossain" />
                  </div>
                  <div>
                    <label className="block text-zinc-700 dark:text-zinc-300 font-semibold mb-1.5">এক্সপার্ট লেভেল *</label>
                    <select value={newLevel} onChange={e => setNewLevel(e.target.value)} className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]">
                      <option value="Beginner Level">Beginner Level</option>
                      <option value="Mid Level">Mid Level</option>
                      <option value="Top Rated Expert">Top Rated Expert</option>
                      <option value="Pro Seller">Pro Seller</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-xs text-zinc-700 dark:text-zinc-300 font-semibold mb-1.5">বিবরণ *</label>
                  <textarea required value={newDesc} onChange={e => setNewDesc(e.target.value)} rows={4} className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] p-3 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]" placeholder="সার্ভিসের বর্ণনা..."></textarea>
                </div>
                <div className="flex justify-end">
                  <GlassButton type="submit" disabled={isSubmitting} className="h-9 px-5 bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold rounded-[10px] text-xs disabled:opacity-50 cursor-pointer transition-colors" material="tinted" tint={0.5}>
                    {isSubmitting ? 'পোস্ট হচ্ছে...' : 'পোস্ট করুন'}
                  </GlassButton>
                </div>
              </form>
            </div>
          )}

          {/* Posts List */}
          {services.length === 0 ? (
            <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-12 text-center space-y-3">
              <div className="w-11 h-11 rounded-[10px] bg-orange-50 dark:bg-orange-950/40 text-[#c2410c] dark:text-orange-400 flex items-center justify-center mx-auto border border-orange-200 dark:border-orange-900/60">
                <Briefcase className="w-5 h-5" strokeWidth={1.5} />
              </div>
              <div>
                <h3 className="font-bold text-zinc-900 dark:text-zinc-100 text-sm">কোনো সার্ভিস পোস্ট নেই</h3>
                <p className="text-xs text-zinc-500 mt-1">নতুন সার্ভিস যোগ করতে উপরে "নতুন পোস্ট" বাটনে ক্লিক করুন</p>
              </div>
              <GlassButton
                onClick={() => setShowAddForm(true)}
                className="h-9 px-4 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5 transition-colors"
               material="tinted" tint={0.5}>
                <Plus className="w-4 h-4" strokeWidth={1.5} />
                <span>নতুন পোস্ট তৈরি করুন</span>
              </GlassButton>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {services.map(s => (
                <div key={s.id} className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden group">
                  <div className="aspect-video w-full bg-zinc-100 dark:bg-zinc-900 relative">
                    <img src={getThumbnailProductImageUrl(s.image_url, 400)} alt={s.title} width={400} height={225} loading="lazy" decoding="async" className="w-full h-full object-cover" />
                    <GlassButton onClick={() => handleDeletePost(s.id, s.title)} className="absolute top-2.5 right-2.5 p-1.5 bg-rose-600 text-white rounded-[8px] opacity-0 group-hover:opacity-100 transition-opacity hover:bg-rose-700 cursor-pointer" material="tinted" tint={0.5}>
                      <Trash2 className="w-4 h-4" strokeWidth={1.5} />
                    </GlassButton>
                  </div>
                  <div className="p-4 space-y-2">
                    <h3 className="font-semibold text-zinc-900 dark:text-zinc-100 text-xs line-clamp-2">{s.title}</h3>
                    <div className="flex justify-between items-center text-xs">
                      <span className="text-zinc-500">{s.author_name}</span>
                      <span className="font-bold text-[#c2410c] dark:text-orange-400 font-mono tabular-nums">৳{s.price}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        /* Orders List */
        <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden">
          {orders.length === 0 ? (
            <div className="p-12 text-center space-y-3">
              <div className="w-11 h-11 rounded-[10px] bg-zinc-100 dark:bg-zinc-900 text-zinc-400 flex items-center justify-center mx-auto border border-zinc-200 dark:border-zinc-800">
                <Briefcase className="w-5 h-5" strokeWidth={1.5} />
              </div>
              <div>
                <h3 className="font-bold text-zinc-900 dark:text-zinc-100 text-sm">কোনো ফ্রিল্যান্স অর্ডার পাওয়া যায়নি</h3>
                <p className="text-xs text-zinc-500 mt-1">রিসেলাররা কোনো সার্ভিস অর্ডার করলে এখানে প্রদর্শিত হবে</p>
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider">
                    <th className="py-3 px-4">ইউজার তথ্য</th>
                    <th className="py-3 px-4">WHATSAPP</th>
                    <th className="py-3 px-4">সার্ভিস ও ফি</th>
                    <th className="py-3 px-4">TRXID &amp; নাম্বার</th>
                    <th className="py-3 px-4 text-center">স্ট্যাটাস</th>
                    <th className="py-3 px-4 text-right">অ্যাকশন</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                  {orders.map(order => (
                    <tr key={order.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-900/50 transition-colors">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-zinc-900 dark:text-zinc-100">{order.user_name}</div>
                        <div className="text-[10px] text-zinc-400 font-mono">ID: {order.user_id?.substring(0, 8)}</div>
                      </td>
                      <td className="py-3 px-4 font-mono font-semibold text-[#c2410c] dark:text-orange-400 tabular-nums">{order.whatsapp_number}</td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-zinc-900 dark:text-zinc-100">{order.service_title}</div>
                        <div className="text-zinc-500 font-mono tabular-nums">৳{order.amount} ({order.payment_method})</div>
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums">
                        <div className="font-semibold text-zinc-900 dark:text-zinc-100">{order.trx_id}</div>
                        <div className="text-[11px] text-zinc-500">{order.sender_number}</div>
                      </td>
                      <td className="py-3 px-4 text-center">
                        <span className={`px-2 py-0.5 rounded-md text-[10px] font-semibold uppercase border ${
                          order.status === 'pending' ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-900/60' :
                          order.status === 'approved' ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-900/60' :
                          'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400 border-rose-200 dark:border-rose-900/60'
                        }`}>
                          {order.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        {order.status === 'pending' && (
                          <div className="flex items-center justify-end gap-1.5">
                            <GlassButton onClick={() => handleApproveOrder(order.id)} className="h-7 px-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-[8px] font-semibold text-[11px] cursor-pointer transition-colors" title="Approve" size="sm" material="tinted" tint={0.5}>
                              অনুমোদন
                            </GlassButton>
                            <GlassButton onClick={() => handleRejectOrder(order.id, order.service_title)} className="h-7 px-2.5 bg-white dark:bg-zinc-900 hover:bg-rose-50 dark:hover:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 rounded-[8px] font-semibold text-[11px] cursor-pointer transition-colors" title="Reject" size="sm" material="tinted" tint={0.5}>
                              বাতিল
                            </GlassButton>
                          </div>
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

      {/* Confirmation Modal */}
      {confirmModal && (
        <div className="fixed inset-0 bg-zinc-950/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl max-w-sm w-full shadow-sm overflow-hidden">
            <div className="px-5 py-3.5 bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800">
              <h3 className="font-bold text-sm text-zinc-900 dark:text-zinc-100">
                {confirmModal.type === 'delete_post' ? 'পোস্ট ডিলিট নিশ্চিত করুন' : 'অর্ডার বাতিল নিশ্চিত করুন'}
              </h3>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">{confirmModal.label}</p>
              <div className="flex gap-2.5">
                <GlassButton
                  type="button"
                  onClick={() => setConfirmModal(null)}
                  disabled={confirmProcessing}
                  className="flex-1 h-9 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 rounded-[10px] text-xs font-semibold cursor-pointer transition-colors"
                 material="tinted" tint={0.5}>
                  ফিরে যান
                </GlassButton>
                <GlassButton
                  type="button"
                  onClick={executeConfirmModal}
                  disabled={confirmProcessing}
                  className="flex-1 h-9 bg-rose-600 hover:bg-rose-700 text-white rounded-[10px] text-xs font-semibold cursor-pointer disabled:opacity-50 transition-colors"
                 material="tinted" tint={0.5}>
                  {confirmProcessing ? 'প্রসেস হচ্ছে...' : 'হ্যাঁ, নিশ্চিত করুন'}
                </GlassButton>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
