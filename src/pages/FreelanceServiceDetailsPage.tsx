import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, Briefcase, CheckCircle2, ChevronRight, Loader2, X, AlertCircle } from 'lucide-react';
import DashboardLayout from '../components/dashboard/DashboardLayout';
import { getFreelanceServices, FreelanceService, submitFreelanceOrder } from '../lib/freelanceService';
import { getPaymentMethods, PaymentMethod } from '../lib/videoPaymentService';
import { GlassButton } from '@/components/liquid-glass';

export default function FreelanceServiceDetailsPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  
  const [service, setService] = useState<FreelanceService | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  
  // Order state
  const [whatsapp, setWhatsapp] = useState('');
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([]);
  const [selectedMethod, setSelectedMethod] = useState<PaymentMethod | null>(null);
  const [trxId, setTrxId] = useState('');
  const [senderNumber, setSenderNumber] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showSuccess, setShowSuccess] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [services, methods] = await Promise.all([
          getFreelanceServices(),
          getPaymentMethods()
        ]);
        const found = services.find(s => s.id === id);
        if (found) {
          setService(found);
        } else {
          setError('সার্ভিসটি পাওয়া যায়নি।');
        }
        setPaymentMethods(methods.filter(m => m.is_active));
      } catch (err: any) {
        setError(err.message || 'ডেটা লোড করতে সমস্যা হয়েছে।');
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, [id]);

  const handleInitialOrder = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!whatsapp.trim()) {
      setFormError('দয়া করে হোয়াটসঅ্যাপ নম্বর দিন');
      return;
    }
    setModalError(null);
    setShowPaymentModal(true);
  };

  const handleFinalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!service || !selectedMethod || !trxId || !senderNumber) return;
    
    setModalError(null);
    setIsSubmitting(true);
    try {
      await submitFreelanceOrder(
        whatsapp,
        service,
        selectedMethod.name,
        senderNumber,
        trxId
      );
      setShowPaymentModal(false);
      setShowSuccess(true);
    } catch (err: any) {
      setModalError(err.message || 'অর্ডার সাবমিট করতে সমস্যা হয়েছে');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (loading) return <DashboardLayout><div className="flex justify-center py-20"><Loader2 className="w-10 h-10 text-emerald-500 animate-spin" /></div></DashboardLayout>;
  if (error || !service) return <DashboardLayout><div className="text-center py-20 text-red-500">{error}</div></DashboardLayout>;

  return (
    <DashboardLayout>
      <div className="max-w-7xl mx-auto space-y-6 pb-10">
        
        <GlassButton 
          onClick={() => navigate('/dashboard/freelance')}
          className="flex items-center gap-2 text-zinc-500 dark:text-zinc-400 hover:text-[#c2410c] dark:hover:text-orange-400 transition-colors font-semibold cursor-pointer"
         tint={0.5}>
          <ArrowLeft className="w-4 h-4" strokeWidth={1.5} />
          ফিরে যান
        </GlassButton>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          
          {/* Left Column: Details */}
          <div className="space-y-6">
            <div className="bg-white dark:bg-[#111113] rounded-xl overflow-hidden border border-zinc-200 dark:border-zinc-800">
              <div className="aspect-[4/3] w-full bg-zinc-100 dark:bg-zinc-900 relative">
                {service.image_url && <img src={service.image_url} alt={service.title} width={600} height={450} loading="lazy" decoding="async" className="w-full h-full object-cover" />}
              </div>
              <div className="p-6">
                <div className="flex items-center gap-2 mb-4 text-sm text-zinc-600 dark:text-zinc-400">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" strokeWidth={1.5} />
                  <span className="font-semibold text-zinc-900 dark:text-zinc-100">{service.author_name}</span>
                  <span className="text-zinc-300 dark:text-zinc-600">|</span>
                  <span>{service.author_level}</span>
                </div>
                <h1 className="text-2xl font-bold text-zinc-900 dark:text-white mb-6">{service.title}</h1>
                
                <div className="space-y-4">
                  <h3 className="font-bold text-lg text-zinc-900 dark:text-zinc-100 border-b border-zinc-200 dark:border-zinc-800 pb-2">Service Details</h3>
                  <div className="prose dark:prose-invert max-w-none whitespace-pre-wrap text-zinc-600 dark:text-zinc-300 text-sm leading-relaxed">
                    {service.description}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Right Column: Order Form */}
          <div>
            <div className="bg-white dark:bg-[#111113] rounded-xl p-6 sm:p-8 border border-zinc-200 dark:border-zinc-800 sticky top-6">
              
              {showSuccess ? (
                <div className="text-center py-8">
                  <div className="w-16 h-16 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/60 rounded-xl flex items-center justify-center mx-auto mb-5">
                    <CheckCircle2 className="w-8 h-8" strokeWidth={1.5} />
                  </div>
                  <h2 className="text-2xl font-bold text-zinc-900 dark:text-white mb-2">অর্ডার সফল হয়েছে</h2>
                  <p className="text-zinc-500 dark:text-zinc-400 mb-8 font-medium text-sm">আমাদের টিম খুব শীঘ্রই আপনার সাথে যোগাযোগ করবে।</p>
                  <GlassButton
                    onClick={() => navigate('/dashboard/freelance')}
                    className="w-full py-3 bg-[#c2410c] hover:bg-[#9a3412] text-white font-bold rounded-[10px] transition-colors cursor-pointer"
                   material="tinted" tint={0.5}>
                    মার্কেটপ্লেসে ফিরে যান
                  </GlassButton>
                </div>
              ) : (
                <>
                  <div className="flex items-center gap-3 mb-6">
                    <div className="p-3 bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-900/50 rounded-[10px] text-[#c2410c] dark:text-orange-400">
                      <Briefcase className="w-6 h-6" strokeWidth={1.5} />
                    </div>
                    <div>
                      <h2 className="text-xl font-bold text-zinc-900 dark:text-white">{service.title}</h2>
                      <p className="text-sm font-bold text-[#c2410c] dark:text-orange-400 mt-1 tabular-nums">TK {service.price} {service.price_type}</p>
                    </div>
                  </div>

                  <form onSubmit={handleInitialOrder} className="space-y-4">
                    <div className="space-y-1.5">
                      <label className="text-sm font-semibold text-zinc-700 dark:text-zinc-300">Contact/WhatsApp No. <span className="text-rose-600">*</span></label>
                      <input
                        type="tel"
                        required
                        value={whatsapp}
                        onChange={(e) => {
                          setWhatsapp(e.target.value);
                          if (formError) setFormError(null);
                        }}
                        placeholder="01XXXXXXXXX"
                        className="w-full px-4 py-2.5 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-zinc-900 dark:text-white tabular-nums focus:border-[#c2410c] outline-none"
                      />
                    </div>
                    
                    <div className="space-y-1.5">
                      <label className="text-sm font-semibold text-zinc-700 dark:text-zinc-300">Price</label>
                      <input
                        type="text"
                        readOnly
                        value={`${service.price} Taka`}
                        className="w-full px-4 py-2.5 bg-zinc-100 dark:bg-zinc-800/80 border border-zinc-200 dark:border-zinc-700 rounded-[10px] text-zinc-600 dark:text-zinc-400 cursor-not-allowed tabular-nums"
                      />
                    </div>
                    
                    <div className="space-y-1.5">
                      <label className="text-sm font-semibold text-zinc-700 dark:text-zinc-300">Total Price <span className="text-rose-600">*</span></label>
                      <input
                        type="text"
                        readOnly
                        value={service.price.toString()}
                        className="w-full px-4 py-2.5 bg-zinc-100 dark:bg-zinc-800/80 border border-zinc-200 dark:border-zinc-700 rounded-[10px] text-zinc-900 dark:text-white font-bold cursor-not-allowed tabular-nums"
                      />
                    </div>

                    {formError && (
                      <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/50 rounded-[10px] flex items-center gap-2 text-xs font-semibold text-rose-700 dark:text-rose-300">
                        <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" strokeWidth={1.5} />
                        <span>{formError}</span>
                      </div>
                    )}

                    <GlassButton
                      type="submit"
                      className="w-full py-3 bg-[#c2410c] hover:bg-[#9a3412] text-white font-bold rounded-[10px] transition-colors text-base mt-3 cursor-pointer"
                     material="tinted" tint={0.5}>
                      Pay Now
                    </GlassButton>
                  </form>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Payment Modal */}
        {showPaymentModal && (
          <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
            <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl w-full max-w-md p-6 sm:p-7 shadow-lg relative max-h-[90vh] overflow-y-auto">
              <GlassButton 
                onClick={() => setShowPaymentModal(false)}
                className="absolute top-4 right-4 p-2 bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 text-zinc-600 dark:text-zinc-300 rounded-[8px] transition-colors cursor-pointer"
               material="tinted" tint={0.5}>
                <X className="w-4 h-4" strokeWidth={1.5} />
              </GlassButton>
              
              <div className="text-center mb-6 pt-2">
                <h2 className="text-xl font-bold text-zinc-900 dark:text-white">পেমেন্ট করুন</h2>
                <p className="text-[#c2410c] dark:text-orange-400 font-bold mt-1 text-lg tabular-nums">৳ {service.price}</p>
              </div>

              {!selectedMethod ? (
                <div className="space-y-3">
                  <p className="text-sm font-semibold text-zinc-700 dark:text-zinc-300 mb-3">পেমেন্ট মেথড নির্বাচন করুন:</p>
                  {paymentMethods.map(method => (
                    <GlassButton
                      key={method.id}
                      onClick={() => setSelectedMethod(method)}
                      className="w-full p-3.5 flex items-center justify-between bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] hover:border-[#c2410c] transition-colors group cursor-pointer"
                     material="tinted" tint={0.5}>
                        <div className="flex items-center gap-3">
                          {method.image_url ? (
                            <img src={method.image_url} alt={method.name} className="w-8 h-8 rounded-[8px] object-cover" />
                          ) : (
                            <div className="w-8 h-8 bg-zinc-200 dark:bg-zinc-800 rounded-[8px]"></div>
                          )}
                          <span className="font-bold text-zinc-800 dark:text-zinc-200">{method.name}</span>
                        </div>
                        <ChevronRight className="w-5 h-5 text-zinc-400 group-hover:text-[#c2410c]" strokeWidth={1.5} />
                      </GlassButton>
                    ))}
                  </div>
                ) : (
                  <form onSubmit={handleFinalSubmit} className="space-y-4">
                    <div className="p-4 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl mb-5">
                      <div className="flex items-center gap-3 mb-2">
                        {selectedMethod.image_url && <img src={selectedMethod.image_url} alt="icon" className="w-6 h-6 rounded" />}
                        <span className="font-bold text-zinc-900 dark:text-white">{selectedMethod.name}</span>
                      </div>
                      <p className="text-sm text-zinc-600 dark:text-zinc-300 tabular-nums">
                        নিচের নাম্বারে <strong>৳ {service.price}</strong> সেন্ড মানি করুন।
                      </p>
                      <div className="mt-3 p-3 bg-white dark:bg-[#111113] rounded-[10px] text-center border border-zinc-200 dark:border-zinc-800">
                        <span className="text-xl font-mono font-bold text-zinc-900 dark:text-zinc-100 tracking-wider tabular-nums">
                          {selectedMethod.number}
                        </span>
                      </div>
                    </div>

                  <div className="space-y-4">
                    <div>
                      <label className="text-sm font-semibold text-zinc-700 dark:text-zinc-300 block mb-1.5">যেই নাম্বার থেকে টাকা পাঠিয়েছেন</label>
                      <input
                        type="tel"
                        required
                        value={senderNumber}
                        onChange={(e) => setSenderNumber(e.target.value)}
                        className="w-full px-4 py-2.5 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-sm font-mono text-zinc-900 dark:text-white focus:border-[#c2410c] outline-none"
                        placeholder="01XXXXXXXXX"
                      />
                    </div>
                    
                    <div>
                      <label className="text-sm font-semibold text-zinc-700 dark:text-zinc-300 block mb-1.5">Transaction ID (TrxID)</label>
                      <input
                        type="text"
                        required
                        value={trxId}
                        onChange={(e) => setTrxId(e.target.value)}
                        className="w-full px-4 py-2.5 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-sm font-mono text-zinc-900 dark:text-white focus:border-[#c2410c] outline-none uppercase"
                        placeholder="8N7A6B5C4D"
                      />
                    </div>
                  </div>

                  {modalError && (
                    <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/50 rounded-[10px] flex items-center gap-2 text-xs font-semibold text-rose-700 dark:text-rose-300">
                      <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" strokeWidth={1.5} />
                      <span>{modalError}</span>
                    </div>
                  )}

                  <div className="flex items-center gap-3 pt-4">
                    <GlassButton
                      type="button"
                      onClick={() => setSelectedMethod(null)}
                      className="px-4 py-2.5 bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 font-semibold rounded-[10px] hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors cursor-pointer"
                     material="tinted" tint={0.5}>
                      পরিবর্তন
                    </GlassButton>
                    <GlassButton
                      type="submit"
                      disabled={isSubmitting}
                      className="flex-1 py-2.5 bg-[#c2410c] hover:bg-[#9a3412] text-white font-bold rounded-[10px] transition-colors flex items-center justify-center gap-2 disabled:opacity-70 cursor-pointer"
                     material="tinted" tint={0.5}>
                      {isSubmitting ? <Loader2 className="w-5 h-5 animate-spin" strokeWidth={1.5} /> : 'সাবমিট করুন'}
                    </GlassButton>
                  </div>
                </form>
              )}
            </div>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
