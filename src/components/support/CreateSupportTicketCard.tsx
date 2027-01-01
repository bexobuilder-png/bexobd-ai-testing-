import React, { useState, useEffect, useRef, type FormEvent, type DragEvent } from 'react';
import {
  Ticket,
  LayoutGrid,
  ShoppingCart,
  Pencil,
  FileText,
  UploadCloud,
  Send,
  AlertCircle,
  CheckCircle2,
  Trash2,
  Loader2,
  ChevronDown,
} from 'lucide-react';
import {
  SUPPORT_CATEGORIES,
  SupportCategoryInfo,
  TicketPriority,
  TicketAttachment,
  LinkedOrderSummary,
  SupportTicket,
  createSupportTicket,
} from '../../lib/supportTicketService';
import { compressImageToBlob } from '../../lib/imageOptimizer';
import { uploadToSiteAssets } from '../../lib/storageService';
import { GlassButton } from '@/components/liquid-glass';

interface CreateSupportTicketCardProps {
  userId: string;
  userName?: string;
  orders: LinkedOrderSummary[];
  initialCategoryId?: string | null;
  totalTicketsCount?: number;
  onViewMyTickets?: () => void;
  onTicketCreated: (newTicket: SupportTicket) => void;
}

export default function CreateSupportTicketCard({
  userId,
  userName,
  orders,
  initialCategoryId,
  onTicketCreated,
}: CreateSupportTicketCardProps) {
  const matchedInitCat = initialCategoryId
    ? SUPPORT_CATEGORIES.find(
        (c) =>
          c.id === initialCategoryId ||
          c.title.toLowerCase().includes(initialCategoryId.toLowerCase())
      ) || null
    : null;

  const [selectedCategoryId, setSelectedCategoryId] = useState<string>(
    matchedInitCat ? matchedInitCat.id : ''
  );
  const [selectedOrderNumber, setSelectedOrderNumber] = useState<string>('');
  const [subject, setSubject] = useState<string>('');
  const [message, setMessage] = useState<string>('');
  const [priority, setPriority] = useState<TicketPriority>(
    matchedInitCat
      ? matchedInitCat.defaultPriority === 'urgent'
        ? 'high'
        : matchedInitCat.defaultPriority
      : 'medium'
  );

  const [attachment, setAttachment] = useState<TicketAttachment | null>(null);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [isReadingFile, setIsReadingFile] = useState<boolean>(false);

  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (matchedInitCat) {
      setSelectedCategoryId(matchedInitCat.id);
      setPriority(
        matchedInitCat.defaultPriority === 'urgent' ? 'high' : matchedInitCat.defaultPriority
      );
    }
  }, [initialCategoryId]);

  const selectedCategory: SupportCategoryInfo | undefined = SUPPORT_CATEGORIES.find(
    (c) => c.id === selectedCategoryId
  );

  const handleCategoryChange = (catId: string) => {
    setSelectedCategoryId(catId);
    const cat = SUPPORT_CATEGORIES.find((c) => c.id === catId);
    if (cat) {
      setPriority(cat.defaultPriority === 'urgent' ? 'high' : cat.defaultPriority);
    }
    setErrorMessage(null);
  };

  const processSelectedFile = async (file: File) => {
    setAttachmentError(null);

    if (file.size > 5 * 1024 * 1024) {
      setAttachmentError('ফাইলের সাইজ সর্বোচ্চ ৫ মেগাবাইট (5MB) হতে পারবে।');
      return;
    }

    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/jpg', 'application/pdf'];
    if (!allowed.includes(file.type)) {
      setAttachmentError('শুধুমাত্র JPG, PNG অথবা PDF ফাইল আপলোড করা যাবে।');
      return;
    }

    setIsReadingFile(true);
    try {
      const payloadBlob = file.type === 'application/pdf'
        ? file
        : await compressImageToBlob(file, 800, 800, 0.78, 95 * 1024);
      const uploadRes = await uploadToSiteAssets(payloadBlob, 'support');
      if (!uploadRes.url) {
        setAttachmentError(uploadRes.error || 'স্টোরেজে ফাইল আপলোড ব্যর্থ হয়েছে।');
        return;
      }
      setAttachment({
        name: file.name,
        url: uploadRes.url,
        type: file.type,
        size: payloadBlob.size || file.size,
      });
    } catch {
      setAttachmentError('ফাইল আপলোড করতে সমস্যা হয়েছে। অনুগ্রহ করে অন্য ফাইল দিন।');
    } finally {
      setIsReadingFile(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) processSelectedFile(file);
  };

  const handleDragOver = (e: DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) processSelectedFile(file);
  };

  const handleRemoveAttachment = () => {
    setAttachment(null);
    setAttachmentError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!selectedCategory) {
      setErrorMessage('অনুগ্রহ করে সমস্যার ধরন (Category) নির্বাচন করুন।');
      return;
    }

    if (!subject.trim()) {
      setErrorMessage('অনুগ্রহ করে বিষয়ের শিরোনাম লিখুন।');
      return;
    }

    if (!message.trim()) {
      setErrorMessage('অনুগ্রহ করে আপনার সমস্যার বিস্তারিত বর্ণনা লিখুন।');
      return;
    }

    if (message.trim().length < 5) {
      setErrorMessage('বিস্তারিত বর্ণনা কমপক্ষে ৫ অক্ষরের হতে হবে।');
      return;
    }

    if (!userId) {
      setErrorMessage('আপনার অ্যাকাউন্ট সেশন পাওয়া যায়নি। অনুগ্রহ করে পুনরায় লগইন করুন।');
      return;
    }

    setIsSubmitting(true);

    try {
      const newTicket = await createSupportTicket({
        userId,
        userName,
        subject: subject.trim(),
        category: selectedCategory.banglaTitle,
        priority,
        message: message.trim(),
        orderNumber: selectedOrderNumber.trim() || undefined,
        attachment,
      });

      setSelectedCategoryId('');
      setSubject('');
      setMessage('');
      setSelectedOrderNumber('');
      setAttachment(null);
      if (fileInputRef.current) fileInputRef.current.value = '';

      onTicketCreated(newTicket);
    } catch (err: any) {
      console.error('Failed to create ticket:', err);
      setErrorMessage(err?.message || 'টিকেট তৈরি করা সম্ভব হয়নি। অনুগ্রহ করে পুনরায় চেষ্টা করুন।');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="bg-white dark:bg-[#111113] rounded-2xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
      {/* Header */}
      <div className="border-b border-zinc-200 dark:border-zinc-800 px-4 sm:px-6 py-4 flex items-center gap-3">
        <div className="w-9 h-9 rounded-[10px] bg-orange-50 dark:bg-orange-950/40 border border-orange-200/80 dark:border-orange-900/50 text-[#c2410c] dark:text-orange-400 flex items-center justify-center shrink-0">
          <Ticket className="w-4.5 h-4.5" strokeWidth={1.5} />
        </div>
        <div>
          <h2 className="text-base sm:text-lg font-bold text-zinc-900 dark:text-white tracking-tight leading-tight">
            নতুন সাপোর্ট টিকেট তৈরি করুন
          </h2>
          <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
            সঠিক ক্যাটাগরি ও বিবরণ দিয়ে টিকেট সাবমিট করুন
          </p>
        </div>
      </div>

      {/* Form Body */}
      <form onSubmit={handleSubmit} className="p-4 sm:p-6 space-y-4 text-xs sm:text-sm">
        {errorMessage && (
          <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-[#e51b23]" strokeWidth={1.5} />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* 1. সমস্যার ধরন নির্বাচন করুন * */}
        <div className="space-y-1.5">
          <label
            htmlFor="ticket-category-select"
            className="block font-semibold text-zinc-900 dark:text-zinc-100 text-xs sm:text-sm"
          >
            সমস্যার ধরন নির্বাচন করুন <span className="text-[#c2410c]">*</span>
          </label>
          <div className="relative">
            <LayoutGrid className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" strokeWidth={1.5} />
            <select
              id="ticket-category-select"
              value={selectedCategoryId}
              onChange={(e) => handleCategoryChange(e.target.value)}
              required
              className="w-full appearance-none pl-10 pr-10 py-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs sm:text-sm text-zinc-900 dark:text-white focus:outline-none focus:border-[#c2410c] focus:bg-white dark:focus:bg-zinc-950 cursor-pointer transition-colors"
            >
              <option value="">ক্যাটাগরি নির্বাচন করুন</option>
              {SUPPORT_CATEGORIES.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.banglaTitle} ({cat.title})
                </option>
              ))}
            </select>
            <ChevronDown className="w-4 h-4 text-zinc-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" strokeWidth={1.5} />
          </div>
        </div>

        {/* 2. সম্পর্কিত অর্ডার (যদি থাকে) */}
        <div className="space-y-1.5">
          <label
            htmlFor="ticket-order-select"
            className="block font-semibold text-zinc-900 dark:text-zinc-100 text-xs sm:text-sm"
          >
            সম্পর্কিত অর্ডার (যদি থাকে)
          </label>
          <div className="relative">
            <ShoppingCart className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" strokeWidth={1.5} />
            <select
              id="ticket-order-select"
              value={selectedOrderNumber}
              onChange={(e) => setSelectedOrderNumber(e.target.value)}
              className="w-full appearance-none pl-10 pr-10 py-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs sm:text-sm text-zinc-900 dark:text-white focus:outline-none focus:border-[#c2410c] focus:bg-white dark:focus:bg-zinc-950 cursor-pointer transition-colors"
            >
              <option value="">অর্ডার নির্বাচন করুন (ঐচ্ছিক)</option>
              {orders.map((ord) => (
                <option key={ord.id} value={ord.order_number}>
                  #{ord.order_number} · {ord.customer_name} (৳{ord.total_amount})
                </option>
              ))}
            </select>
            <ChevronDown className="w-4 h-4 text-zinc-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" strokeWidth={1.5} />
          </div>
        </div>

        {/* 3. বিষয় লিখুন * */}
        <div className="space-y-1.5">
          <label
            htmlFor="ticket-subject-input"
            className="block font-semibold text-zinc-900 dark:text-zinc-100 text-xs sm:text-sm"
          >
            বিষয় লিখুন <span className="text-[#c2410c]">*</span>
          </label>
          <div className="relative">
            <Pencil className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" strokeWidth={1.5} />
            <input
              id="ticket-subject-input"
              type="text"
              required
              placeholder="সমস্যার শিরোনাম লিখুন..."
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="w-full pl-10 pr-4 py-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs sm:text-sm text-zinc-900 dark:text-white placeholder:text-zinc-400 focus:outline-none focus:border-[#c2410c] focus:bg-white dark:focus:bg-zinc-950 transition-colors"
            />
          </div>
        </div>

        {/* 4. বিস্তারিত বর্ণনা লিখুন * */}
        <div className="space-y-1.5">
          <label
            htmlFor="ticket-details-textarea"
            className="block font-semibold text-zinc-900 dark:text-zinc-100 text-xs sm:text-sm"
          >
            বিস্তারিত বর্ণনা লিখুন <span className="text-[#c2410c]">*</span>
          </label>
          <div className="relative">
            <FileText className="w-4 h-4 text-zinc-400 absolute left-3.5 top-3.5 pointer-events-none" strokeWidth={1.5} />
            <textarea
              id="ticket-details-textarea"
              required
              rows={4}
              maxLength={1000}
              placeholder="আপনার সমস্যার বিস্তারিত বর্ণনা লিখুন..."
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="w-full pl-10 pr-4 py-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs sm:text-sm text-zinc-900 dark:text-white placeholder:text-zinc-400 focus:outline-none focus:border-[#c2410c] focus:bg-white dark:focus:bg-zinc-950 resize-y transition-colors"
            />
          </div>
        </div>

        {/* 5. ছবি বা ফাইল আপলোড করুন (ঐচ্ছিক) */}
        <div className="space-y-1.5">
          <label className="block font-semibold text-zinc-900 dark:text-zinc-100 text-xs sm:text-sm">
            ছবি বা ফাইল আপলোড করুন (ঐচ্ছিক)
          </label>

          {attachment ? (
            <div className="flex items-center justify-between p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
              <div className="flex items-center gap-3 min-w-0">
                {attachment.type.startsWith('image/') ? (
                  <img
                    src={attachment.url}
                    alt={attachment.name}
                    className="w-12 h-12 rounded-lg object-cover border border-zinc-200 dark:border-zinc-700 shrink-0"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-lg bg-orange-50 dark:bg-orange-950/40 text-[#c2410c] dark:text-orange-400 flex items-center justify-center shrink-0">
                    <FileText className="w-5 h-5" strokeWidth={1.5} />
                  </div>
                )}
                <div className="min-w-0">
                  <p className="font-semibold text-zinc-900 dark:text-white text-xs sm:text-sm truncate">
                    {attachment.name}
                  </p>
                  <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1 mt-0.5">
                    <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                    <span>ফাইল সংযুক্ত হয়েছে</span>
                  </p>
                </div>
              </div>

              <GlassButton
                type="button"
                onClick={handleRemoveAttachment}
                className="min-w-[40px] min-h-[40px] p-2 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-[10px] transition-colors cursor-pointer flex items-center justify-center"
                title="মুছে ফেলুন"
                aria-label="সংযুক্ত ফাইল মুছে ফেলুন"
               tint={0.5}>
                <Trash2 className="w-4.5 h-4.5" strokeWidth={1.5} />
              </GlassButton>
            </div>
          ) : (
            <div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,application/pdf"
                onChange={handleFileChange}
                className="hidden"
                id="bexo-support-file-upload"
              />
              <label
                htmlFor="bexo-support-file-upload"
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                className={`w-full flex flex-col items-center justify-center gap-1.5 py-5 px-4 border border-dashed rounded-xl cursor-pointer transition-colors text-center ${
                  isDragging
                    ? 'border-[#c2410c] bg-orange-50/70 dark:bg-orange-950/30'
                    : 'border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900/60 hover:border-[#c2410c]/60 hover:bg-orange-50/30 dark:hover:bg-zinc-900'
                }`}
              >
                <div className="w-10 h-10 rounded-[10px] bg-orange-50 dark:bg-orange-950/40 border border-orange-200/70 dark:border-orange-900/50 text-[#c2410c] dark:text-orange-400 flex items-center justify-center">
                  {isReadingFile ? (
                    <Loader2 className="w-5 h-5 animate-spin" strokeWidth={1.5} />
                  ) : (
                    <UploadCloud className="w-5 h-5" strokeWidth={1.5} />
                  )}
                </div>
                <span className="text-xs sm:text-sm font-semibold text-zinc-900 dark:text-zinc-200">
                  ফাইল নির্বাচন করুন অথবা এখানে ড্রপ করুন
                </span>
                <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  JPG, PNG, PDF (সর্বোচ্চ ৫ মেগাবাইট)
                </span>
              </label>
            </div>
          )}

          {attachmentError && (
            <p className="text-[11px] text-rose-600 font-medium pl-1">
              {attachmentError}
            </p>
          )}
        </div>

        {/* 6. সাবমিট করুন */}
        <GlassButton
          type="submit"
          disabled={isSubmitting || isReadingFile}
          className="w-full py-3 rounded-[10px] bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
         material="tinted" tint={0.5}>
          {isSubmitting ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} />
              <span>সাবমিট হচ্ছে...</span>
            </>
          ) : (
            <>
              <Send className="w-4 h-4" strokeWidth={1.5} />
              <span>টিকেট সাবমিট করুন</span>
            </>
          )}
        </GlassButton>
      </form>
    </div>
  );
}
