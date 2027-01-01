import React, { useState, useEffect, useMemo } from 'react';
import {
  Globe2,
  Plus,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Trash2,
  Edit3,
  Phone,
  MessageCircle,
  MessageSquare,
  ShoppingCart,
  Package,
  Settings,
  Search,
  Check,
  X,
  Save,
  ArrowUp,
  ArrowDown,
  ExternalLink,
  Loader2,
  Clock,
  Sparkles
} from 'lucide-react';
import { GlassActionButton } from '@/components/liquid-glass/glass-action-button';
import { supabase } from '../../lib/supabase';
import {
  EcommercePackage,
  EcommercePageConfig,
  EcommerceWebsiteRequest,
  PackageColorTheme,
  DEFAULT_ECOMMERCE_PAGE_CONFIG,
  INITIAL_ECOMMERCE_PACKAGES,
  ensureEcommercePackagesSeededInDb,
  getEcommercePackages,
  saveEcommercePackages,
  getEcommercePageConfig,
  saveEcommercePageConfig,
  getAllEcommerceRequests,
  updateEcommerceRequest,
  deleteEcommerceRequest
} from '../../lib/ecommerceWebsiteService';
import { GlassButton } from '@/components/liquid-glass';

type AdminTab = 'requests' | 'packages' | 'settings';
type RequestFilter = 'all' | 'order' | 'inquiry' | 'pending' | 'approved' | 'rejected';

function toBn(num: number | string): string {
  const map: Record<string, string> = {
    '0': '০', '1': '১', '2': '২', '3': '৩', '4': '৪',
    '5': '৫', '6': '৬', '7': '৭', '8': '৮', '9': '৯'
  };
  return String(num).replace(/[0-9]/g, (d) => map[d] || d);
}

export default function AdminEcommerceWebsitePage() {
  const [activeTab, setActiveTab] = useState<AdminTab>('requests');
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Data States
  const [requests, setRequests] = useState<EcommerceWebsiteRequest[]>([]);
  const [packages, setPackages] = useState<EcommercePackage[]>([]);
  const [pageConfig, setPageConfig] = useState<EcommercePageConfig>({ ...DEFAULT_ECOMMERCE_PAGE_CONFIG });

  // Requests Filter & Search
  const [reqFilter, setReqFilter] = useState<RequestFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Request Action / Reply Modal
  const [editingRequest, setEditingRequest] = useState<EcommerceWebsiteRequest | null>(null);
  const [replyNote, setReplyNote] = useState('');
  const [replyStatus, setReplyStatus] = useState<'pending' | 'approved' | 'rejected'>('approved');
  const [updatingRequest, setUpdatingRequest] = useState(false);

  // Confirm Delete Modal
  const [confirmDelete, setConfirmDelete] = useState<{
    type: 'request' | 'package';
    id: string;
    label: string;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Package Add/Edit Form Modal
  const [showPkgForm, setShowPkgForm] = useState(false);
  const [editingPkgId, setEditingPkgId] = useState<string | null>(null);
  const [pkgName, setPkgName] = useState('');
  const [pkgPrice, setPkgPrice] = useState<number>(0);
  const [pkgOriginalPrice, setPkgOriginalPrice] = useState<string>('');
  const [pkgColor, setPkgColor] = useState<PackageColorTheme>('blue');
  const [pkgPopular, setPkgPopular] = useState(false);
  const [pkgBadge, setPkgBadge] = useState('');
  const [pkgButtonText, setPkgButtonText] = useState('অর্ডার করুন');
  const [pkgSortOrder, setPkgSortOrder] = useState<number>(1);
  const [pkgActive, setPkgActive] = useState(true);
  const [pkgFeaturesText, setPkgFeaturesText] = useState('');
  const [pkgDetailBadge, setPkgDetailBadge] = useState('');
  const [pkgHighlightNote, setPkgHighlightNote] = useState('');
  const [pkgTagline, setPkgTagline] = useState('');
  const [pkgDescription, setPkgDescription] = useState('');
  const [pkgDetailFeaturesText, setPkgDetailFeaturesText] = useState('');
  const [pkgWhyTitle, setPkgWhyTitle] = useState('');
  const [pkgWhyPointsText, setPkgWhyPointsText] = useState('');
  const [pkgWhyDescription, setPkgWhyDescription] = useState('');
  const [pkgDemoUrl, setPkgDemoUrl] = useState('');
  const [savingPkg, setSavingPkg] = useState(false);

  const showMsg = (type: 'success' | 'error', text: string) => {
    setMessage({ type, text });
    setTimeout(() => setMessage(null), 4000);
  };

  const loadAllData = async (showSpinner = true) => {
    if (showSpinner) setLoading(true);
    try {
      const [reqs, pkgs, cfg] = await Promise.all([
        getAllEcommerceRequests(),
        getEcommercePackages(true),
        getEcommercePageConfig(true)
      ]);
      setRequests(reqs);
      setPackages(pkgs);
      setPageConfig(cfg);
    } catch (err: any) {
      showMsg('error', err?.message || 'ডেটা লোড করতে সমস্যা হয়েছে');
    } finally {
      if (showSpinner) setLoading(false);
    }
  };

  useEffect(() => {
    void ensureEcommercePackagesSeededInDb().finally(() => {
      void loadAllData(true);
    });

    const channel = supabase
      .channel('admin_ecommerce_website_realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'premium_video_requests' }, () => {
        void getAllEcommerceRequests().then(setRequests).catch(() => {});
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'video_settings' }, () => {
        void loadAllData(false);
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  // Stats
  const stats = useMemo(() => {
    const ordersOnly = requests.filter((r) => r.request_type === 'order');
    const inquiriesOnly = requests.filter((r) => r.request_type === 'inquiry');
    const pendingCount = requests.filter((r) => r.status === 'pending').length;
    const activePkgCount = packages.filter((p) => p.is_active).length;
    return {
      totalOrders: ordersOnly.length,
      totalInquiries: inquiriesOnly.length,
      pendingCount,
      activePkgCount
    };
  }, [requests, packages]);

  // Filtered Requests
  const filteredRequests = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return requests.filter((r) => {
      if (reqFilter === 'order' && r.request_type !== 'order') return false;
      if (reqFilter === 'inquiry' && r.request_type !== 'inquiry') return false;
      if (reqFilter === 'pending' && r.status !== 'pending') return false;
      if (reqFilter === 'approved' && r.status !== 'approved') return false;
      if (reqFilter === 'rejected' && r.status !== 'rejected') return false;

      if (!q) return true;
      return (
        r.user_name.toLowerCase().includes(q) ||
        r.user_phone.toLowerCase().includes(q) ||
        r.shop_name.toLowerCase().includes(q) ||
        r.package_name.toLowerCase().includes(q) ||
        r.preferred_domain.toLowerCase().includes(q) ||
        r.trx_id.toLowerCase().includes(q) ||
        r.message.toLowerCase().includes(q)
      );
    });
  }, [requests, reqFilter, searchQuery]);

  // Open Package Form
  const openNewPackageForm = () => {
    setEditingPkgId(null);
    setPkgName('');
    setPkgPrice(0);
    setPkgOriginalPrice('');
    setPkgColor('blue');
    setPkgPopular(false);
    setPkgBadge('');
    setPkgButtonText('অর্ডার করুন');
    setPkgSortOrder(packages.length + 1);
    setPkgActive(true);
    setPkgFeaturesText('');
    setPkgDetailBadge('');
    setPkgHighlightNote('সেরা সুযোগ!');
    setPkgTagline('');
    setPkgDescription('');
    setPkgDetailFeaturesText('');
    setPkgWhyTitle('কেন এই প্যাকেজটি নেবেন?');
    setPkgWhyPointsText('');
    setPkgWhyDescription('');
    setPkgDemoUrl('');
    setActiveTab('packages');
    setShowPkgForm(true);
  };

  const openEditPackageForm = (pkg: EcommercePackage) => {
    setEditingPkgId(pkg.id);
    setPkgName(pkg.name);
    setPkgPrice(pkg.price);
    setPkgOriginalPrice(pkg.original_price ? String(pkg.original_price) : '');
    setPkgColor(pkg.color_theme);
    setPkgPopular(pkg.is_popular);
    setPkgBadge(pkg.badge_text || '');
    setPkgButtonText(pkg.button_text || 'অর্ডার করুন');
    setPkgSortOrder(pkg.sort_order);
    setPkgActive(pkg.is_active);
    setPkgFeaturesText(pkg.features.join('\n'));
    setPkgDetailBadge(pkg.detail_badge || '');
    setPkgHighlightNote(pkg.highlight_note || '');
    setPkgTagline(pkg.tagline || '');
    setPkgDescription(pkg.description || '');
    setPkgDetailFeaturesText((pkg.detail_features || pkg.features).join('\n'));
    setPkgWhyTitle(pkg.why_title || 'কেন এই প্যাকেজটি নেবেন?');
    setPkgWhyPointsText((pkg.why_points || []).join('\n'));
    setPkgWhyDescription(pkg.why_description || '');
    setPkgDemoUrl(pkg.demo_url || '');
    setShowPkgForm(true);
  };

  const handleSavePackage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pkgName.trim()) {
      showMsg('error', 'প্যাকেজের নাম লিখুন।');
      return;
    }
    const parsedFeatures = pkgFeaturesText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);

    if (parsedFeatures.length === 0) {
      showMsg('error', 'কমপক্ষে ১টি ফিচার লিখুন (প্রতি লাইনে একটি)।');
      return;
    }

    const parsedDetailFeatures = pkgDetailFeaturesText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);

    const parsedWhyPoints = pkgWhyPointsText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);

    setSavingPkg(true);
    try {
      let nextList: EcommercePackage[];
      if (editingPkgId) {
        nextList = packages.map((p) =>
          p.id === editingPkgId
            ? {
                ...p,
                name: pkgName.trim(),
                price: Math.max(0, Number(pkgPrice) || 0),
                original_price: pkgOriginalPrice ? Math.max(0, Number(pkgOriginalPrice)) : undefined,
                color_theme: pkgColor,
                is_popular: pkgPopular,
                badge_text: pkgBadge.trim(),
                features: parsedFeatures,
                button_text: pkgButtonText.trim() || 'অর্ডার করুন',
                sort_order: Number(pkgSortOrder) || 1,
                is_active: pkgActive,
                detail_badge: pkgDetailBadge.trim(),
                highlight_note: pkgHighlightNote.trim(),
                tagline: pkgTagline.trim(),
                description: pkgDescription.trim(),
                detail_features: parsedDetailFeatures.length > 0 ? parsedDetailFeatures : parsedFeatures,
                why_title: pkgWhyTitle.trim() || 'কেন এই প্যাকেজটি নেবেন?',
                why_points: parsedWhyPoints,
                why_description: pkgWhyDescription.trim(),
                demo_url: pkgDemoUrl.trim()
              }
            : p
        );
      } else {
        const newPkg: EcommercePackage = {
          id: `ecom_pkg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          name: pkgName.trim(),
          price: Math.max(0, Number(pkgPrice) || 0),
          original_price: pkgOriginalPrice ? Math.max(0, Number(pkgOriginalPrice)) : undefined,
          color_theme: pkgColor,
          is_popular: pkgPopular,
          badge_text: pkgBadge.trim(),
          features: parsedFeatures,
          button_text: pkgButtonText.trim() || 'অর্ডার করুন',
          sort_order: Number(pkgSortOrder) || packages.length + 1,
          is_active: pkgActive,
          detail_badge: pkgDetailBadge.trim(),
          highlight_note: pkgHighlightNote.trim(),
          tagline: pkgTagline.trim(),
          description: pkgDescription.trim(),
          detail_features: parsedDetailFeatures.length > 0 ? parsedDetailFeatures : parsedFeatures,
          why_title: pkgWhyTitle.trim() || 'কেন এই প্যাকেজটি নেবেন?',
          why_points: parsedWhyPoints,
          why_description: pkgWhyDescription.trim(),
          demo_url: pkgDemoUrl.trim(),
          created_at: new Date().toISOString()
        };
        nextList = [...packages, newPkg];
      }

      const saved = await saveEcommercePackages(nextList);
      setPackages(saved);
      setShowPkgForm(false);
      showMsg('success', editingPkgId ? 'প্যাকেজ সফলভাবে আপডেট হয়েছে!' : 'নতুন প্যাকেজ সফলভাবে যুক্ত হয়েছে!');
    } catch (err: any) {
      showMsg('error', err?.message || 'প্যাকেজ সেভ করতে সমস্যা হয়েছে।');
    } finally {
      setSavingPkg(false);
    }
  };

  const handleTogglePackageActive = async (pkg: EcommercePackage) => {
    try {
      const next = packages.map((p) => (p.id === pkg.id ? { ...p, is_active: !p.is_active } : p));
      const saved = await saveEcommercePackages(next);
      setPackages(saved);
      showMsg('success', pkg.is_active ? 'প্যাকেজটি নিষ্ক্রিয় করা হয়েছে।' : 'প্যাকেজটি সক্রিয় করা হয়েছে।');
    } catch (err: any) {
      showMsg('error', err?.message || 'আপডেট করতে সমস্যা হয়েছে।');
    }
  };

  const handleMovePackage = async (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= packages.length) return;
    const reordered = [...packages];
    const temp = reordered[index];
    reordered[index] = reordered[targetIdx];
    reordered[targetIdx] = temp;
    const withOrders = reordered.map((p, idx) => ({ ...p, sort_order: idx + 1 }));
    try {
      const saved = await saveEcommercePackages(withOrders);
      setPackages(saved);
    } catch (err: any) {
      showMsg('error', err?.message || 'ক্রম পরিবর্তন করতে সমস্যা হয়েছে।');
    }
  };

  // Request Actions
  const handleQuickStatus = async (req: EcommerceWebsiteRequest, status: 'approved' | 'rejected') => {
    try {
      await updateEcommerceRequest(req.id, status, req.admin_reply);
      showMsg('success', status === 'approved' ? 'অনুরোধ/অর্ডার অনুমোদন করা হয়েছে।' : 'অনুরোধ/অর্ডার বাতিল করা হয়েছে।');
      await loadAllData(false);
    } catch (err: any) {
      showMsg('error', err?.message || 'স্ট্যাটাস আপডেট করতে সমস্যা হয়েছে।');
    }
  };

  const openManageRequestModal = (req: EcommerceWebsiteRequest) => {
    setEditingRequest(req);
    setReplyStatus(req.status);
    setReplyNote(req.admin_reply || '');
  };

  const handleSaveRequestUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRequest) return;
    setUpdatingRequest(true);
    try {
      await updateEcommerceRequest(editingRequest.id, replyStatus, replyNote);
      setEditingRequest(null);
      showMsg('success', 'অর্ডার স্ট্যাটাস ও নোট সফলভাবে আপডেট হয়েছে।');
      await loadAllData(false);
    } catch (err: any) {
      showMsg('error', err?.message || 'আপডেট করতে সমস্যা হয়েছে।');
    } finally {
      setUpdatingRequest(false);
    }
  };

  const executeConfirmDelete = async () => {
    if (!confirmDelete) return;
    setDeleting(true);
    try {
      if (confirmDelete.type === 'request') {
        await deleteEcommerceRequest(confirmDelete.id);
        showMsg('success', 'অর্ডার/অনুরোধ মুছে ফেলা হয়েছে।');
        await loadAllData(false);
      } else {
        const next = packages.filter((p) => p.id !== confirmDelete.id);
        const saved = await saveEcommercePackages(next);
        setPackages(saved);
        showMsg('success', 'প্যাকেজ মুছে ফেলা হয়েছে।');
      }
      setConfirmDelete(null);
    } catch (err: any) {
      showMsg('error', err?.message || 'মুছে ফেলতে সমস্যা হয়েছে।');
    } finally {
      setDeleting(false);
    }
  };

  const handleDeployPageSettings = async () => {
    const saved = await saveEcommercePageConfig(pageConfig);
    setPageConfig(saved);
    showMsg('success', 'ওয়েবসাইট পেজ ও যোগাযোগ সেটিংস সফলভাবে সংরক্ষিত হয়েছে!');
  };

  const handleDeployPageSettingsError = (error: unknown) => {
    showMsg(
      'error',
      error instanceof Error ? error.message : 'সেটিংস deploy করতে সমস্যা হয়েছে।',
    );
  };

  return (
    <div className="space-y-5 pb-16 text-xs">
      {/* Toast Alert */}
      {message && (
        <div
          className={`fixed top-16 right-4 sm:right-6 z-50 px-4 py-2.5 rounded-[10px] shadow-sm flex items-center gap-2 text-xs font-semibold border ${
            message.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/90 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-950/90 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-300'
          }`}
        >
          {message.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" strokeWidth={1.5} />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" strokeWidth={1.5} />
          )}
          <span>{message.text}</span>
        </div>
      )}

      {/* PAGE HEADER */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 p-5 rounded-xl">
        <div className="flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-[10px] bg-orange-50 dark:bg-orange-950/40 border border-orange-200 dark:border-orange-900/60 text-[#c2410c] dark:text-orange-400 flex items-center justify-center shrink-0">
            <Globe2 className="w-5 h-5" strokeWidth={1.5} />
          </div>
          <div>
            <h1 className="text-base sm:text-lg font-bold text-zinc-900 dark:text-zinc-100">ই-কমার্স ওয়েবসাইট অর্ডার ও প্যাকেজ</h1>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              ওয়েবসাইট প্যাকেজ আপলোড, কাস্টমার অর্ডার এবং কথা বলার অনুরোধ কন্ট্রোল প্যানেল
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <GlassButton
            type="button"
            onClick={() => loadAllData(true)}
            disabled={loading}
            className="h-9 px-3.5 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs font-semibold transition-colors inline-flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
           material="tinted" tint={0.5}>
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-[#c2410c]' : ''}`} strokeWidth={1.5} />
            <span>রিফ্রেশ</span>
          </GlassButton>
          <GlassButton
            type="button"
            onClick={openNewPackageForm}
            className="h-9 px-4 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] text-xs font-semibold transition-colors inline-flex items-center gap-1.5 cursor-pointer"
           material="tinted" tint={0.5}>
            <Plus className="w-4 h-4" strokeWidth={1.5} />
            <span>নতুন প্যাকেজ</span>
          </GlassButton>
        </div>
      </div>

      {/* KPI SUMMARY CARDS */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">প্যাকেজ অর্ডার</span>
            <ShoppingCart className="w-4 h-4 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />
          </div>
          <p className="text-2xl font-bold text-zinc-900 dark:text-zinc-100 mt-1.5 font-mono tabular-nums">{toBn(stats.totalOrders)}</p>
        </div>

        <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">কথা বলার অনুরোধ</span>
            <MessageSquare className="w-4 h-4 text-[#104b98] dark:text-blue-400" strokeWidth={1.5} />
          </div>
          <p className="text-2xl font-bold text-zinc-900 dark:text-zinc-100 mt-1.5 font-mono tabular-nums">{toBn(stats.totalInquiries)}</p>
        </div>

        <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">পেন্ডিং অ্যাকশন</span>
            <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400" strokeWidth={1.5} />
          </div>
          <p className="text-2xl font-bold text-amber-600 dark:text-amber-400 mt-1.5 font-mono tabular-nums">{toBn(stats.pendingCount)}</p>
        </div>

        <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">সক্রিয় প্যাকেজ</span>
            <Package className="w-4 h-4 text-emerald-600 dark:text-emerald-400" strokeWidth={1.5} />
          </div>
          <p className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-1.5 font-mono tabular-nums">{toBn(stats.activePkgCount)}</p>
        </div>
      </div>

      {/* NAVIGATION TABS */}
      <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-1.5 flex flex-wrap items-center gap-1.5">
        <GlassButton
          type="button"
          onClick={() => setActiveTab('requests')}
          className={`h-9 px-3.5 rounded-[8px] text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 tabular-nums ${
            activeTab === 'requests'
              ? 'bg-[#c2410c] text-white'
              : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-900'
          }`}
         material="tinted" tint={0.5}>
          <ShoppingCart className="w-3.5 h-3.5" strokeWidth={1.5} />
          <span>অর্ডার ও কথা বলার অনুরোধ ({toBn(stats.pendingCount)} Pending)</span>
        </GlassButton>

        <GlassButton
          type="button"
          onClick={() => setActiveTab('packages')}
          className={`h-9 px-3.5 rounded-[8px] text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 tabular-nums ${
            activeTab === 'packages'
              ? 'bg-[#c2410c] text-white'
              : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-900'
          }`}
         material="tinted" tint={0.5}>
          <Package className="w-3.5 h-3.5" strokeWidth={1.5} />
          <span>ওয়েবসাইট প্যাকেজ ({toBn(packages.length)})</span>
        </GlassButton>

        <GlassButton
          type="button"
          onClick={() => setActiveTab('settings')}
          className={`h-9 px-3.5 rounded-[8px] text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
            activeTab === 'settings'
              ? 'bg-[#c2410c] text-white'
              : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-900'
          }`}
         material="tinted" tint={0.5}>
          <Settings className="w-3.5 h-3.5" strokeWidth={1.5} />
          <span>পেজ ও যোগাযোগ সেটিংস</span>
        </GlassButton>
      </div>

      {/* TAB CONTENT */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={`adm-ecom-skel-${i}`} className="h-44 bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl" />
          ))}
        </div>
      ) : activeTab === 'requests' ? (
        /* ================================================================= */
        /* TAB 1: ORDERS & INQUIRIES LIST                                    */
        /* ================================================================= */
        <div className="space-y-4">
          {/* Filter & Search Bar */}
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: `সব (${toBn(requests.length)})` },
                  { id: 'order', label: `প্যাকেজ অর্ডার (${toBn(stats.totalOrders)})` },
                  { id: 'inquiry', label: `কথা বলার অনুরোধ (${toBn(stats.totalInquiries)})` },
                  { id: 'pending', label: `পেন্ডিং (${toBn(stats.pendingCount)})` },
                  { id: 'approved', label: 'গৃহীত' },
                  { id: 'rejected', label: 'বাতিল' }
                ] as { id: RequestFilter; label: string }[]
              ).map((f) => (
                <GlassButton
                  key={f.id}
                  type="button"
                  onClick={() => setReqFilter(f.id)}
                  className={`h-8 px-3 rounded-[8px] text-[11px] font-semibold transition-colors cursor-pointer tabular-nums ${
                    reqFilter === f.id
                      ? 'bg-orange-50 dark:bg-orange-950/40 text-[#c2410c] dark:text-orange-400 border border-orange-200 dark:border-orange-900/60'
                      : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-900 border border-transparent'
                  }`}
                 size="sm" material="tinted" tint={0.5}>
                  {f.label}
                </GlassButton>
              ))}
            </div>

            <div className="relative w-full lg:w-72">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" strokeWidth={1.5} />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="নাম, ফোন, শপ, TrxID দিয়ে খুঁজুন..."
                className="w-full h-9 pl-9 pr-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-xs text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 focus:outline-none focus:border-[#c2410c]"
              />
            </div>
          </div>

          {/* Requests Table */}
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden">
            {filteredRequests.length === 0 ? (
              <div className="p-12 text-center space-y-3">
                <div className="w-11 h-11 rounded-[10px] bg-zinc-100 dark:bg-zinc-900 text-zinc-400 flex items-center justify-center mx-auto border border-zinc-200 dark:border-zinc-800">
                  <Globe2 className="w-5 h-5" strokeWidth={1.5} />
                </div>
                <div>
                  <h3 className="font-bold text-zinc-900 dark:text-zinc-100 text-sm">কোনো ওয়েবসাইট অর্ডার বা অনুরোধ পাওয়া যায়নি</h3>
                  <p className="text-xs text-zinc-500 mt-1">
                    রিসেলাররা ই-কমার্স ওয়েবসাইট অর্ডার করলে বা কথা বলার অনুরোধ পাঠালে এখানে প্রদর্শিত হবে।
                  </p>
                </div>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider">
                      <th className="py-3 px-4">ধরন ও সময়</th>
                      <th className="py-3 px-4">গ্রাহক ও শপ</th>
                      <th className="py-3 px-4">যোগাযোগ (কল/WA)</th>
                      <th className="py-3 px-4">প্যাকেজ ও চাহিদা</th>
                      <th className="py-3 px-4">পেমেন্ট / TrxID</th>
                      <th className="py-3 px-4 text-center">স্ট্যাটাস</th>
                      <th className="py-3 px-4 text-right">অ্যাকশন</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                    {filteredRequests.map((req) => {
                      const waNum = req.user_phone.replace(/\D/g, '');
                      const waLink = waNum ? `https://wa.me/${waNum.startsWith('88') ? waNum : `88${waNum}`}` : '';
                      return (
                        <tr key={req.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-900/50 transition-colors align-top">
                          <td className="py-3 px-4 whitespace-nowrap">
                            <span
                              className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-semibold border ${
                                req.request_type === 'order'
                                  ? 'bg-orange-50 dark:bg-orange-950/40 text-[#c2410c] dark:text-orange-400 border-orange-200 dark:border-orange-900/60'
                                  : 'bg-blue-50 dark:bg-blue-950/40 text-[#104b98] dark:text-blue-400 border-blue-200 dark:border-blue-900/60'
                              }`}
                            >
                              {req.request_type === 'order' ? 'প্যাকেজ অর্ডার' : 'কথা বলার অনুরোধ'}
                            </span>
                            <div className="text-[10px] text-zinc-400 mt-1 tabular-nums">
                              {new Date(req.created_at).toLocaleString('bn-BD', {
                                dateStyle: 'short',
                                timeStyle: 'short'
                              })}
                            </div>
                          </td>

                          <td className="py-3 px-4">
                            <div className="font-semibold text-zinc-900 dark:text-zinc-100">{req.user_name}</div>
                            {req.shop_name && <div className="text-[11px] text-zinc-600 dark:text-zinc-400 font-medium">{req.shop_name}</div>}
                            {req.preferred_domain && (
                              <div className="text-[10px] text-[#104b98] dark:text-blue-400 font-mono mt-0.5">ডোমেইন: {req.preferred_domain}</div>
                            )}
                          </td>

                          <td className="py-3 px-4">
                            <div className="font-mono font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums">{req.user_phone}</div>
                            <div className="flex items-center gap-1.5 mt-1">
                              <a
                                href={`tel:${req.user_phone}`}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 text-[10px] font-semibold border border-zinc-200 dark:border-zinc-800"
                              >
                                <Phone className="w-3 h-3" strokeWidth={1.5} /> কল
                              </a>
                              {waLink && (
                                <a
                                  href={waLink}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 text-[10px] font-semibold border border-emerald-200 dark:border-emerald-900/60"
                                >
                                  <MessageCircle className="w-3 h-3" strokeWidth={1.5} /> WA
                                </a>
                              )}
                            </div>
                          </td>

                          <td className="py-3 px-4 max-w-[240px]">
                            <div className="font-semibold text-zinc-900 dark:text-zinc-100">{req.package_name || 'পরামর্শ'}</div>
                            {req.package_price > 0 && (
                              <div className="text-[#c2410c] dark:text-orange-400 font-bold font-mono tabular-nums">৳{toBn(req.package_price)}</div>
                            )}
                            {req.message && (
                              <p className="text-[11px] text-zinc-600 dark:text-zinc-400 mt-1 line-clamp-3">{req.message}</p>
                            )}
                            {req.admin_reply && (
                              <p className="text-[10px] text-emerald-700 dark:text-emerald-400 font-medium mt-1 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/60 px-2 py-1 rounded-md">
                                রিপ্লাই: {req.admin_reply}
                              </p>
                            )}
                          </td>

                          <td className="py-3 px-4 font-mono tabular-nums">
                            <div className="font-semibold text-zinc-800 dark:text-zinc-200">{req.payment_method}</div>
                            {req.trx_id && req.trx_id !== 'N/A' && (
                              <>
                                <div className="text-[11px] text-zinc-900 dark:text-zinc-100 font-semibold">TrxID: {req.trx_id}</div>
                                <div className="text-[10px] text-zinc-500">From: {req.sender_number}</div>
                              </>
                            )}
                          </td>

                          <td className="py-3 px-4 text-center">
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-semibold uppercase border ${
                                req.status === 'pending'
                                  ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-900/60'
                                  : req.status === 'approved'
                                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-900/60'
                                  : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400 border-rose-200 dark:border-rose-900/60'
                              }`}
                            >
                              {req.status === 'pending' ? 'পেন্ডিং' : req.status === 'approved' ? 'গৃহীত' : 'বাতিল'}
                            </span>
                          </td>

                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="flex items-center justify-end gap-1.5">
                              {req.status === 'pending' && (
                                <GlassButton
                                  type="button"
                                  onClick={() => handleQuickStatus(req, 'approved')}
                                  className="h-7 px-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-[8px] font-semibold text-[11px] cursor-pointer transition-colors"
                                 size="sm" material="tinted" tint={0.5}>
                                  অনুমোদন
                                </GlassButton>
                              )}
                              <GlassButton
                                type="button"
                                onClick={() => openManageRequestModal(req)}
                                className="h-7 px-2.5 bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-800 rounded-[8px] font-semibold text-[11px] cursor-pointer transition-colors"
                               size="sm" material="tinted" tint={0.5}>
                                ম্যানেজ/রিপ্লাই
                              </GlassButton>
                              <GlassButton
                                type="button"
                                onClick={() =>
                                  setConfirmDelete({
                                    type: 'request',
                                    id: req.id,
                                    label: `${req.user_name}-এর অনুরোধটি স্থায়ীভাবে মুছে ফেলতে চান?`
                                  })
                                }
                                className="p-1.5 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-950/60 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-900/60 rounded-[8px] cursor-pointer transition-colors"
                                title="মুছে ফেলুন"
                               material="tinted" tint={0.5}>
                                <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                              </GlassButton>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : activeTab === 'packages' ? (
        /* ================================================================= */
        /* TAB 2: WEBSITE PACKAGES MANAGEMENT                                */
        /* ================================================================= */
        <div className="space-y-4">
          {showPkgForm && (
            <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-zinc-200 dark:border-zinc-800">
                <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                  {editingPkgId ? 'প্যাকেজ সম্পাদনা করুন' : 'নতুন ওয়েবসাইট প্যাকেজ আপলোড করুন'}
                </h2>
                <GlassButton
                  type="button"
                  onClick={() => setShowPkgForm(false)}
                  className="p-1.5 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 rounded-[8px] hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                 tint={0.5}>
                  <X className="w-4 h-4" strokeWidth={1.5} />
                </GlassButton>
              </div>

              <form onSubmit={handleSavePackage} className="space-y-4 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">প্যাকেজের নাম *</label>
                    <input
                      type="text"
                      required
                      value={pkgName}
                      onChange={(e) => setPkgName(e.target.value)}
                      placeholder="যেমন: বেসিক প্যাকেজ"
                      className="w-full h-9 px-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">মূল্য (টাকা) *</label>
                    <input
                      type="number"
                      required
                      min={0}
                      value={pkgPrice}
                      onChange={(e) => setPkgPrice(Number(e.target.value))}
                      placeholder="2050"
                      className="w-full h-9 px-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-zinc-900 dark:text-zinc-100 font-mono tabular-nums focus:outline-none focus:border-[#c2410c]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">পূর্বের মূল্য (ঐচ্ছিক)</label>
                    <input
                      type="number"
                      min={0}
                      value={pkgOriginalPrice}
                      onChange={(e) => setPkgOriginalPrice(e.target.value)}
                      placeholder="3500"
                      className="w-full h-9 px-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-zinc-900 dark:text-zinc-100 font-mono tabular-nums focus:outline-none focus:border-[#c2410c]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">কার্ডের কালার থিম</label>
                    <select
                      value={pkgColor}
                      onChange={(e) => setPkgColor(e.target.value as PackageColorTheme)}
                      className="w-full h-9 px-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-zinc-900 dark:text-zinc-100 font-semibold focus:outline-none focus:border-[#c2410c]"
                    >
                      <option value="blue">Blue (নীল)</option>
                      <option value="red">Red (লাল - হাইলাইট)</option>
                      <option value="emerald">Emerald (সবুজ)</option>
                      <option value="purple">Purple (বেগুনি)</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                  <div>
                    <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">রিবন ব্যাজ টেক্সট (ঐচ্ছিক)</label>
                    <input
                      type="text"
                      value={pkgBadge}
                      onChange={(e) => setPkgBadge(e.target.value)}
                      placeholder="যেমন: বেস্ট সেলার"
                      className="w-full h-9 px-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">বাটন টেক্সট</label>
                    <input
                      type="text"
                      value={pkgButtonText}
                      onChange={(e) => setPkgButtonText(e.target.value)}
                      placeholder="অর্ডার করুন"
                      className="w-full h-9 px-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">ক্রম (Sort Order)</label>
                    <input
                      type="number"
                      min={1}
                      value={pkgSortOrder}
                      onChange={(e) => setPkgSortOrder(Number(e.target.value))}
                      className="w-full h-9 px-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-zinc-900 dark:text-zinc-100 font-mono tabular-nums focus:outline-none focus:border-[#c2410c]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                    প্যাকেজ কার্ডের সংক্ষিপ্ত ফিচারসমূহ * (প্রতি লাইনে একটি ফিচার লিখুন)
                  </label>
                  <textarea
                    rows={4}
                    required
                    value={pkgFeaturesText}
                    onChange={(e) => setPkgFeaturesText(e.target.value)}
                    placeholder={`ই-কমার্স ওয়েবসাইট\nমোবাইল অ্যাপ (Android)\nবেসিক সাপোর্ট`}
                    className="w-full p-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-zinc-900 dark:text-zinc-100 leading-relaxed focus:outline-none focus:border-[#c2410c]"
                  />
                </div>

                {/* Package Details Page Customization */}
                <div className="rounded-xl border border-orange-200 dark:border-orange-900/50 bg-orange-50/40 dark:bg-orange-950/20 p-4 space-y-3">
                  <div className="flex items-center justify-between border-b border-orange-200/70 dark:border-orange-900/40 pb-2">
                    <span className="font-bold text-orange-800 dark:text-orange-300 flex items-center gap-1.5">
                      <Sparkles className="w-4 h-4 text-[#c2410c]" strokeWidth={1.5} />
                      বিস্তারিত পেজ কাস্টমাইজেশন (অর্ডার বাটনে ক্লিক করলে যা দেখাবে)
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">টপ ব্যাজ (Detail Badge)</label>
                      <input
                        type="text"
                        value={pkgDetailBadge}
                        onChange={(e) => setPkgDetailBadge(e.target.value)}
                        placeholder="যেমন: সবচেয়ে জনপ্রিয় প্যাকেজ"
                        className="w-full h-9 px-3 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">দামের পাশের নোট (Highlight)</label>
                      <input
                        type="text"
                        value={pkgHighlightNote}
                        onChange={(e) => setPkgHighlightNote(e.target.value)}
                        placeholder="যেমন: সেরা সুযোগ!"
                        className="w-full h-9 px-3 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">লাইভ ডেমো লিংক (ঐচ্ছিক)</label>
                      <input
                        type="url"
                        value={pkgDemoUrl}
                        onChange={(e) => setPkgDemoUrl(e.target.value)}
                        placeholder="https://... (খালি রাখলে ডিফল্ট)"
                        className="w-full h-9 px-3 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-zinc-900 dark:text-zinc-100 font-mono focus:outline-none focus:border-[#c2410c]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">হুক ট্যাগলাইন (Tagline)</label>
                    <input
                      type="text"
                      value={pkgTagline}
                      onChange={(e) => setPkgTagline(e.target.value)}
                      placeholder="যেমন: ব্যবসা বৃদ্ধি ও কাস্টমার ধরে রাখুন"
                      className="w-full h-9 px-3 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">প্যাকেজের বিস্তারিত বর্ণনা (Description)</label>
                    <textarea
                      rows={2}
                      value={pkgDescription}
                      onChange={(e) => setPkgDescription(e.target.value)}
                      placeholder="প্যাকেজ সম্পর্কে সংক্ষিপ্ত ও আকর্ষণীয় বিবরণ লিখুন..."
                      className="w-full p-2.5 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-zinc-900 dark:text-zinc-100 leading-relaxed focus:outline-none focus:border-[#c2410c]"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                      এই প্যাকেজে যা যা পাচ্ছেন — সম্পূর্ণ তালিকা (প্রতি লাইনে ১টি ফিচার)
                    </label>
                    <textarea
                      rows={5}
                      value={pkgDetailFeaturesText}
                      onChange={(e) => setPkgDetailFeaturesText(e.target.value)}
                      placeholder={`আধুনিক ই-কমার্স ওয়েবসাইট\nAndroid মোবাইল অ্যাপ\nPush Notification\nOTP লগইন ও রেজিস্ট্রেশন`}
                      className="w-full p-2.5 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-zinc-900 dark:text-zinc-100 leading-relaxed focus:outline-none focus:border-[#c2410c]"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">"কেন নিবেন" সেকশন শিরোনাম</label>
                      <input
                        type="text"
                        value={pkgWhyTitle}
                        onChange={(e) => setPkgWhyTitle(e.target.value)}
                        placeholder="যেমন: কেন এই প্যাকেজটি নেবেন?"
                        className="w-full h-9 px-3 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">"কেন নিবেন" বিস্তারিত নোট (ঐচ্ছিক)</label>
                      <input
                        type="text"
                        value={pkgWhyDescription}
                        onChange={(e) => setPkgWhyDescription(e.target.value)}
                        placeholder="অতিরিক্ত ব্যাখ্যা বা অনুচ্ছেদ..."
                        className="w-full h-9 px-3 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                      "কেন এই প্যাকেজটি নেবেন?" পয়েন্টসমূহ (প্রতি লাইনে ১টি পয়েন্ট)
                    </label>
                    <textarea
                      rows={4}
                      value={pkgWhyPointsText}
                      onChange={(e) => setPkgWhyPointsText(e.target.value)}
                      placeholder={`নতুন পণ্য সরাসরি কাস্টমারের কাছে পৌঁছে দিন Push Notification দিয়ে\nকাস্টমারকে ধরে রাখুন অ্যাপের মাধ্যমে`}
                      className="w-full p-2.5 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-zinc-900 dark:text-zinc-100 leading-relaxed focus:outline-none focus:border-[#c2410c]"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="flex flex-wrap items-center gap-4">
                    <label className="inline-flex items-center gap-2 cursor-pointer font-semibold text-zinc-700 dark:text-zinc-300">
                      <input
                        type="checkbox"
                        checked={pkgPopular}
                        onChange={(e) => setPkgPopular(e.target.checked)}
                        className="rounded border-zinc-300 accent-[#c2410c]"
                      />
                      <span>জনপ্রিয় / বেস্ট সেলার হিসেবে হাইলাইট করুন</span>
                    </label>
                    <label className="inline-flex items-center gap-2 cursor-pointer font-semibold text-zinc-700 dark:text-zinc-300">
                      <input
                        type="checkbox"
                        checked={pkgActive}
                        onChange={(e) => setPkgActive(e.target.checked)}
                        className="rounded border-zinc-300 accent-emerald-600"
                      />
                      <span>সক্রিয় (লাইভ পেজে দেখাবে)</span>
                    </label>
                  </div>

                  <div className="flex gap-2">
                    <GlassButton
                      type="button"
                      onClick={() => setShowPkgForm(false)}
                      className="h-9 px-4 bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 font-semibold rounded-[10px] cursor-pointer transition-colors"
                     material="tinted" tint={0.5}>
                      বাতিল
                    </GlassButton>
                    <GlassButton
                      type="submit"
                      disabled={savingPkg}
                      className="h-9 px-5 bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold rounded-[10px] flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors"
                     material="tinted" tint={0.5}>
                      {savingPkg ? <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} /> : <Save className="w-4 h-4" strokeWidth={1.5} />}
                      <span>{editingPkgId ? 'আপডেট করুন' : 'প্যাকেজ প্রকাশ করুন'}</span>
                    </GlassButton>
                  </div>
                </div>
              </form>
            </div>
          )}

          {/* Packages List */}
          {packages.length === 0 ? (
            <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-12 text-center space-y-3">
              <div className="w-11 h-11 rounded-[10px] bg-orange-50 dark:bg-orange-950/40 text-[#c2410c] dark:text-orange-400 border border-orange-200 dark:border-orange-900/50 flex items-center justify-center mx-auto">
                <Package className="w-5 h-5" strokeWidth={1.5} />
              </div>
              <div>
                <h3 className="font-bold text-zinc-900 dark:text-zinc-100 text-sm">কোনো ওয়েবসাইট প্যাকেজ নেই</h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                  ইউজারদের দেখানোর জন্য নতুন ওয়েবসাইট প্যাকেজ তৈরি ও আপলোড করুন।
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <GlassButton
                  type="button"
                  onClick={openNewPackageForm}
                  className="h-9 px-4 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                 material="tinted" tint={0.5}>
                  <Plus className="w-4 h-4" strokeWidth={1.5} />
                  <span>প্রথম প্যাকেজ তৈরি করুন</span>
                </GlassButton>
                <GlassButton
                  type="button"
                  onClick={async () => {
                    try {
                      const saved = await saveEcommercePackages(INITIAL_ECOMMERCE_PACKAGES);
                      setPackages(saved);
                      showMsg('success', 'ডিফল্ট ৩টি প্যাকেজ সফলভাবে লোড করা হয়েছে!');
                    } catch (err: any) {
                      showMsg('error', err?.message || 'প্যাকেজ লোড করতে সমস্যা হয়েছে।');
                    }
                  }}
                  className="h-9 px-4 bg-blue-50 dark:bg-blue-950/40 hover:bg-blue-100 dark:hover:bg-blue-950/60 text-[#104b98] dark:text-blue-400 border border-blue-200 dark:border-blue-900/50 rounded-[10px] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                 material="tinted" tint={0.5}>
                  <Sparkles className="w-4 h-4" strokeWidth={1.5} />
                  <span>৩টি ডিফল্ট প্যাকেজ যুক্ত করুন</span>
                </GlassButton>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {packages.map((pkg, idx) => (
                <div
                  key={pkg.id}
                  className={`bg-white dark:bg-[#111113] rounded-xl border overflow-hidden flex flex-col ${
                    pkg.is_popular ? 'border-rose-400 dark:border-rose-700' : 'border-zinc-200 dark:border-zinc-800'
                  } ${!pkg.is_active ? 'opacity-65' : ''}`}
                >
                  <div
                    className={`px-4 py-3 text-white flex items-center justify-between ${
                      pkg.color_theme === 'red' || pkg.is_popular
                        ? 'bg-[#E51B23]'
                        : pkg.color_theme === 'emerald'
                        ? 'bg-emerald-600'
                        : pkg.color_theme === 'purple'
                        ? 'bg-purple-600'
                        : 'bg-[#104b98]'
                    }`}
                  >
                    <span className="font-bold text-sm truncate">{pkg.name}</span>
                    {(pkg.badge_text || pkg.is_popular) && (
                      <span className="px-2 py-0.5 rounded-md bg-white/20 text-[10px] font-semibold shrink-0">
                        {pkg.badge_text || 'Popular'}
                      </span>
                    )}
                  </div>

                  <div className="p-4 flex-1 flex flex-col space-y-3">
                    <div className="flex items-baseline justify-between border-b border-zinc-100 dark:border-zinc-800 pb-2.5">
                      <div>
                        <span className="text-xl font-bold text-zinc-900 dark:text-zinc-100 font-mono tabular-nums">৳{toBn(pkg.price)}</span>
                        {pkg.original_price && pkg.original_price > pkg.price && (
                          <span className="ml-2 text-xs text-zinc-400 line-through font-mono tabular-nums">৳{toBn(pkg.original_price)}</span>
                        )}
                      </div>
                      <GlassButton
                        type="button"
                        onClick={() => handleTogglePackageActive(pkg)}
                        className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border cursor-pointer ${
                          pkg.is_active
                            ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900/50'
                            : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 border-zinc-200 dark:border-zinc-800'
                        }`}
                       material="tinted" tint={0.5}>
                        {pkg.is_active ? 'Active' : 'Hidden'}
                      </GlassButton>
                    </div>

                    <ul className="space-y-1.5 flex-1 text-xs text-zinc-700 dark:text-zinc-300">
                      {pkg.features.map((f, fIdx) => (
                        <li key={`${pkg.id}-adm-f-${fIdx}`} className="flex items-start gap-1.5">
                          <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" strokeWidth={1.5} />
                          <span>{f}</span>
                        </li>
                      ))}
                    </ul>

                    <div className="pt-2.5 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1">
                        <GlassButton
                          type="button"
                          onClick={() => handleMovePackage(idx, -1)}
                          disabled={idx === 0}
                          className="h-7 w-7 flex items-center justify-center rounded-[8px] bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300 disabled:opacity-30 cursor-pointer transition-colors"
                          title="উপরে নিন"
                         size="sm" material="tinted" tint={0.5}>
                          <ArrowUp className="w-3.5 h-3.5" strokeWidth={1.5} />
                        </GlassButton>
                        <GlassButton
                          type="button"
                          onClick={() => handleMovePackage(idx, 1)}
                          disabled={idx === packages.length - 1}
                          className="h-7 w-7 flex items-center justify-center rounded-[8px] bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300 disabled:opacity-30 cursor-pointer transition-colors"
                          title="নিচে নিন"
                         size="sm" material="tinted" tint={0.5}>
                          <ArrowDown className="w-3.5 h-3.5" strokeWidth={1.5} />
                        </GlassButton>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <GlassButton
                          type="button"
                          onClick={() => openEditPackageForm(pkg)}
                          className="h-7 px-2.5 rounded-[8px] bg-orange-50 dark:bg-orange-950/40 hover:bg-orange-100 dark:hover:bg-orange-950/60 border border-orange-200 dark:border-orange-900/50 text-[#c2410c] dark:text-orange-400 text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition-colors"
                         size="sm" material="tinted" tint={0.5}>
                          <Edit3 className="w-3.5 h-3.5" strokeWidth={1.5} /> এডিট
                        </GlassButton>
                        <GlassButton
                          type="button"
                          onClick={() =>
                            setConfirmDelete({
                              type: 'package',
                              id: pkg.id,
                              label: `"${pkg.name}" প্যাকেজটি মুছে ফেলতে চান?`
                            })
                          }
                          className="h-7 w-7 flex items-center justify-center rounded-[8px] bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-950/60 border border-rose-200 dark:border-rose-900/50 text-rose-600 dark:text-rose-400 cursor-pointer transition-colors"
                          title="মুছে ফেলুন"
                         size="sm" material="tinted" tint={0.5}>
                          <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                        </GlassButton>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        /* ================================================================= */
        /* TAB 3: PAGE & CONTACT SETTINGS                                    */
        /* ================================================================= */
        <form onSubmit={(event) => event.preventDefault()} className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 sm:p-6 space-y-5 text-xs">
          <div className="border-b border-zinc-200 dark:border-zinc-800 pb-3">
            <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">হিরো সেকশন, ডেমো লিংক ও যোগাযোগ সেটিংস</h2>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
              এখান থেকে ই-কমার্স ওয়েবসাইট পেজের লেখা, ডেমো সাইট লিংক এবং WhatsApp/Messenger নম্বর নিয়ন্ত্রণ করুন।
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">টপ ব্যাজ টেক্সট</label>
              <input
                type="text"
                value={pageConfig.hero_badge}
                onChange={(e) => setPageConfig({ ...pageConfig, hero_badge: e.target.value })}
                className="w-full h-9 px-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
              />
            </div>

            <div>
              <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">হিরো প্রাইস (ঐচ্ছিক - খালি রাখলে সর্বনিম্ন প্যাকেজ মূল্য দেখাবে)</label>
              <input
                type="number"
                min={0}
                value={pageConfig.hero_starting_price_override ?? ''}
                onChange={(e) =>
                  setPageConfig({
                    ...pageConfig,
                    hero_starting_price_override: e.target.value ? Number(e.target.value) : undefined
                  })
                }
                placeholder="স্বয়ংক্রিয় (প্যাকেজ থেকে)"
                className="w-full h-9 px-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-zinc-900 dark:text-zinc-100 font-mono tabular-nums focus:outline-none focus:border-[#c2410c]"
              />
            </div>

            <div>
              <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">ডেমো ওয়েবসাইট URL ("ডেমো দেখুন" বাটনের জন্য)</label>
              <input
                type="url"
                value={pageConfig.demo_url}
                onChange={(e) => setPageConfig({ ...pageConfig, demo_url: e.target.value })}
                placeholder="https://demo.yourshop.com"
                className="w-full h-9 px-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-zinc-900 dark:text-zinc-100 font-mono focus:outline-none focus:border-[#c2410c]"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">হিরো বিবরণ</label>
            <textarea
              rows={2}
              value={pageConfig.hero_description}
              onChange={(e) => setPageConfig({ ...pageConfig, hero_description: e.target.value })}
              className="w-full p-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">WhatsApp নম্বর বা লিংক (খালি রাখলে সাইট সেটিংস নেবে)</label>
              <input
                type="text"
                value={pageConfig.whatsapp_number}
                onChange={(e) => setPageConfig({ ...pageConfig, whatsapp_number: e.target.value })}
                placeholder="01XXXXXXXXX"
                className="w-full h-9 px-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-zinc-900 dark:text-zinc-100 font-mono focus:outline-none focus:border-[#c2410c]"
              />
            </div>

            <div>
              <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">Messenger / Facebook পেজ লিংক</label>
              <input
                type="url"
                value={pageConfig.messenger_url}
                onChange={(e) => setPageConfig({ ...pageConfig, messenger_url: e.target.value })}
                placeholder="https://m.me/yourpage"
                className="w-full h-9 px-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-zinc-900 dark:text-zinc-100 font-mono focus:outline-none focus:border-[#c2410c]"
              />
            </div>

            <div>
              <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">হটলাইন ফোন নম্বর</label>
              <input
                type="text"
                value={pageConfig.phone_number}
                onChange={(e) => setPageConfig({ ...pageConfig, phone_number: e.target.value })}
                placeholder="01XXXXXXXXX"
                className="w-full h-9 px-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-zinc-900 dark:text-zinc-100 font-mono focus:outline-none focus:border-[#c2410c]"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
              “অ্যাপ কেন আপনার জন্য গুরুত্বপূর্ণ?” পয়েন্টসমূহ (প্রতি লাইনে একটি)
            </label>
            <textarea
              rows={4}
              value={pageConfig.why_app_points.join('\n')}
              onChange={(e) =>
                setPageConfig({
                  ...pageConfig,
                  why_app_points: e.target.value.split('\n')
                })
              }
              className="w-full p-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-zinc-900 dark:text-zinc-100 leading-relaxed focus:outline-none focus:border-[#c2410c]"
            />
          </div>

          <div className="flex justify-end pt-2">
            <GlassActionButton
              type="submit"
              material="tinted"
              className="bg-[#c2410c] text-white"
              pendingLabel="Deploying…"
              successLabel="Deployed"
              errorLabel="Deploy failed — retry"
              onAction={handleDeployPageSettings}
              onActionError={handleDeployPageSettingsError}
             tint={0.5}>
              Deploy
            </GlassActionButton>
          </div>
        </form>
      )}

      {/* MANAGE / REPLY REQUEST MODAL */}
      {editingRequest && (
        <div className="fixed inset-0 bg-zinc-950/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl max-w-md w-full shadow-sm overflow-hidden">
            <div className="px-5 py-4 bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-sm text-zinc-900 dark:text-zinc-100">অর্ডার / অনুরোধ ম্যানেজ করুন</h3>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  {editingRequest.user_name} ({editingRequest.user_phone})
                </p>
              </div>
              <GlassButton
                type="button"
                onClick={() => setEditingRequest(null)}
                className="p-1.5 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 rounded-[8px] hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
               tint={0.5}>
                <X className="w-4 h-4" strokeWidth={1.5} />
              </GlassButton>
            </div>

            <form onSubmit={handleSaveRequestUpdate} className="p-5 space-y-3.5 text-xs">
              <div>
                <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">স্ট্যাটাস</label>
                <select
                  value={replyStatus}
                  onChange={(e) => setReplyStatus(e.target.value as 'pending' | 'approved' | 'rejected')}
                  className="w-full h-9 px-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] font-semibold text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                >
                  <option value="pending">পেন্ডিং (অপেক্ষমাণ)</option>
                  <option value="approved">গৃহীত / প্রসেসিং</option>
                  <option value="rejected">বাতিল</option>
                </select>
              </div>

              <div>
                <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">অ্যাডমিন রিপ্লাই / নোট (ইউজার দেখতে পাবে)</label>
                <textarea
                  rows={3}
                  value={replyNote}
                  onChange={(e) => setReplyNote(e.target.value)}
                  placeholder="যেমন: আপনার সাথে হোয়াটসঅ্যাপে যোগাযোগ করা হয়েছে / ডেভেলপমেন্ট শুরু হয়েছে..."
                  className="w-full p-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c]"
                />
              </div>

              <div className="flex gap-2 pt-2">
                <GlassButton
                  type="button"
                  onClick={() => setEditingRequest(null)}
                  className="flex-1 h-9 bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 font-semibold rounded-[10px] cursor-pointer transition-colors"
                 material="tinted" tint={0.5}>
                  বাতিল
                </GlassButton>
                <GlassButton
                  type="submit"
                  disabled={updatingRequest}
                  className="flex-1 h-9 bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold rounded-[10px] cursor-pointer disabled:opacity-50 transition-colors"
                 material="tinted" tint={0.5}>
                  {updatingRequest ? 'আপডেট হচ্ছে...' : 'সংরক্ষণ করুন'}
                </GlassButton>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CONFIRM DELETE MODAL */}
      {confirmDelete && (
        <div className="fixed inset-0 bg-zinc-950/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl max-w-sm w-full shadow-sm overflow-hidden">
            <div className="px-5 py-4 bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800">
              <h3 className="font-bold text-sm text-zinc-900 dark:text-zinc-100">ডিলিট নিশ্চিত করুন</h3>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed">{confirmDelete.label}</p>
              <div className="flex gap-2">
                <GlassButton
                  type="button"
                  onClick={() => setConfirmDelete(null)}
                  disabled={deleting}
                  className="flex-1 h-9 bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 rounded-[10px] text-xs font-semibold cursor-pointer transition-colors"
                 material="tinted" tint={0.5}>
                  ফিরে যান
                </GlassButton>
                <GlassButton
                  type="button"
                  onClick={executeConfirmDelete}
                  disabled={deleting}
                  className="flex-1 h-9 bg-rose-600 hover:bg-rose-700 text-white rounded-[10px] text-xs font-semibold cursor-pointer disabled:opacity-50 transition-colors"
                 material="tinted" tint={0.5}>
                  {deleting ? 'মুছছে...' : 'হ্যাঁ, মুছে ফেলুন'}
                </GlassButton>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
