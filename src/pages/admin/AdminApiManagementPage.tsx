import React, { useState, useEffect } from 'react';
import {
  KeyRound,
  ShieldCheck,
  Plus,
  RefreshCw,
  Copy,
  Check,
  ExternalLink,
  Trash2,
  Power,
  RotateCcw,
  Store,
  Layers,
  Code2,
  Terminal,
  TrendingUp,
  AlertTriangle,
  Globe,
  Sparkles,
  ShoppingBag,
  DollarSign,
  Package,
  Info,
  CheckCircle2
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import {
  BexoApiKey,
  getApiKeys,
  createApiKey,
  toggleApiKeyStatus,
  rotateApiKey,
  revokeApiKey
} from '../../lib/apiKeyService';
import { supabase } from '../../lib/supabase';
import { getThumbnailProductImageUrl } from '../../lib/imageOptimizer';
import { GlassButton } from '@/components/liquid-glass';

interface LiveCatalogProduct {
  id: string;
  name: string;
  slug?: string;
  code?: string;
  description?: string;
  category_name?: string;
  image_url?: string;
  gallery?: string[];
  reseller_price: number;
  regular_price?: number;
  stock_quantity: number;
  stock_status: string;
  sizes?: string[];
  colors?: string[];
}

export default function AdminApiManagementPage() {
  const { session, user } = useAuth();

  const [keys, setKeys] = useState<BexoApiKey[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [requiresMigration, setRequiresMigration] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [activeTab, setActiveTab] = useState<'keys' | 'catalog' | 'docs'>('keys');

  // Key creation modal state
  const [isCreateModalOpen, setIsCreateModalOpen] = useState<boolean>(false);
  const [storeName, setStoreName] = useState<string>('');
  const [storeUrl, setStoreUrl] = useState<string>('');
  const [allowedOrigins, setAllowedOrigins] = useState<string>('');
  const [rateLimit, setRateLimit] = useState<number>(120);
  const [submitting, setSubmitting] = useState<boolean>(false);

  // One-time reveal modal state
  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  const [revealedStoreName, setRevealedStoreName] = useState<string>('');
  const [copiedKey, setCopiedKey] = useState<boolean>(false);

  // Rotation & Revocation confirmation
  const [actionKeyId, setActionKeyId] = useState<string | null>(null);
  const [actionType, setActionType] = useState<'rotate' | 'revoke' | null>(null);

  // Real Catalog Inspection State
  const [liveProducts, setLiveProducts] = useState<LiveCatalogProduct[]>([]);
  const [catalogLoading, setCatalogLoading] = useState<boolean>(false);
  const [catalogCategoryFilter, setCatalogCategoryFilter] = useState<string>('all');
  const [catalogSearchTerm, setCatalogSearchTerm] = useState<string>('');
  const [selectedProductDetails, setSelectedProductDetails] = useState<LiveCatalogProduct | null>(null);

  // Developer docs code sample tab
  const [docLang, setDocLang] = useState<'nodejs' | 'php' | 'python' | 'curl'>('nodejs');
  const [copiedDoc, setCopiedDoc] = useState<boolean>(false);

  const loadKeys = async () => {
    setLoading(true);
    setErrorMessage('');
    try {
      const data = await getApiKeys(session?.access_token);
      setKeys(data.keys);
      setRequiresMigration(data.requiresMigration);
      if (data.error && !data.requiresMigration) {
        setErrorMessage(data.error);
      }
    } catch (err: any) {
      console.error('Failed to load API keys:', err);
      setErrorMessage(err.message || 'API কী লোড করতে সমস্যা হয়েছে');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadKeys();
  }, [session?.access_token]);

  // Load actual live products for catalog inspection
  const loadLiveCatalog = async () => {
    setCatalogLoading(true);
    try {
      const { data, error } = await supabase
        .from('products')
        .select('id, name, slug, code, description, category_name, image_url, gallery, regular_price, stock_quantity, stock_status, sizes, colors')
        .eq('is_active', true)
        .order('sort_order', { ascending: false })
        .limit(50);

      if (error) {
        console.error('Failed to load live catalog:', error);
      } else if (data) {
        const ids = data.map((p: any) => p.id).filter(Boolean);
        let priceMap: Record<string, number> = {};
        if (ids.length > 0) {
          const { data: priceRows } = await supabase.rpc('get_reseller_prices_secure', {
            p_product_ids: ids,
          });
          if (Array.isArray(priceRows)) {
            for (const row of priceRows) {
              const pid = String(row?.product_id || row?.id || '').trim();
              const rp = Number(row?.reseller_price);
              if (pid && Number.isFinite(rp) && rp > 0) priceMap[pid] = rp;
            }
          }
        }
        setLiveProducts(
          data.map((p: any) => ({
            ...p,
            reseller_price: priceMap[p.id] ?? 0,
          }))
        );
      }
    } catch (err) {
      console.error('Error fetching live products:', err);
    } finally {
      setCatalogLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'catalog' && liveProducts.length === 0) {
      loadLiveCatalog();
    }
  }, [activeTab]);

  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!storeName.trim() || !storeUrl.trim()) return;

    setSubmitting(true);
    setErrorMessage('');
    try {
      const origins = allowedOrigins
        .split(',')
        .map(s => s.trim())
        .filter(Boolean);

      const result = await createApiKey({
        store_name: storeName.trim(),
        store_url: storeUrl.trim(),
        allowed_origins: origins.length > 0 ? origins : undefined,
        rate_limit_per_min: rateLimit || 120
      }, session?.access_token);

      setRevealedKey(result.rawKey);
      setRevealedStoreName(result.apiKey.store_name);
      setIsCreateModalOpen(false);
      setStoreName('');
      setStoreUrl('');
      setAllowedOrigins('');
      setRateLimit(120);
      await loadKeys();
    } catch (err: any) {
      console.error('Failed to create API key:', err);
      setErrorMessage(err.message || 'API কী তৈরি করতে ব্যর্থ হয়েছে।');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleStatus = async (key: BexoApiKey) => {
    try {
      await toggleApiKeyStatus(key.id, !key.is_active, session?.access_token);
      await loadKeys();
    } catch (err: any) {
      console.error('Failed to toggle status:', err);
      setErrorMessage(err.message || 'কী স্ট্যাটাস পরিবর্তন করতে ব্যর্থ হয়েছে।');
    }
  };

  const handleConfirmAction = async () => {
    if (!actionKeyId || !actionType) return;

    try {
      if (actionType === 'revoke') {
        await revokeApiKey(actionKeyId, session?.access_token);
        await loadKeys();
      } else if (actionType === 'rotate') {
        const result = await rotateApiKey(actionKeyId, session?.access_token);
        if (result) {
          setRevealedKey(result.rawKey);
          setRevealedStoreName(result.apiKey.store_name);
          await loadKeys();
        }
      }
    } catch (err: any) {
      console.error(`Failed to ${actionType} key:`, err);
      setErrorMessage(err.message || `কী ${actionType === 'revoke' ? 'বাতিল' : 'রোটেট'} করতে ব্যর্থ হয়েছে।`);
    } finally {
      setActionKeyId(null);
      setActionType(null);
    }
  };

  const handleCopyKey = () => {
    if (!revealedKey) return;
    navigator.clipboard.writeText(revealedKey);
    setCopiedKey(true);
    setTimeout(() => setCopiedKey(false), 2000);
  };

  // Filter live products
  const filteredProducts = liveProducts.filter(p => {
    const matchesCat = catalogCategoryFilter === 'all' || p.category_name?.toLowerCase() === catalogCategoryFilter.toLowerCase();
    const matchesSearch = !catalogSearchTerm ||
      p.name.toLowerCase().includes(catalogSearchTerm.toLowerCase()) ||
      (p.code && p.code.toLowerCase().includes(catalogSearchTerm.toLowerCase()));
    return matchesCat && matchesSearch;
  });

  const uniqueCategories = Array.from(new Set(liveProducts.map(p => p.category_name).filter(Boolean)));

  const getSampleSnippet = (lang: string) => {
    const originUrl = window.location.origin;
    switch (lang) {
      case 'nodejs':
        return `// external-store-backend.js (Bazar Bari Ai / Node.js Server or API Route)
import axios from 'axios';

// BexoBD API Base URL and Secret API Key
const BEXO_API_BASE = '${originUrl}/api/v1';
const BEXO_API_KEY = process.env.BEXO_BD_API_KEY; // 'bexo_live_...' (Keep strictly server-side)

/**
 * 1. Fetch real products from BexoBD with authentic wholesale reseller prices
 */
export async function fetchBexoProducts(page = 1, limit = 20) {
  try {
    const response = await axios.get(\`\${BEXO_API_BASE}/catalog/products\`, {
      headers: {
        'Authorization': \`Bearer \${BEXO_API_KEY}\`,
        'Accept': 'application/json'
      },
      params: { page, limit }
    });

    // response.data contains: { success: true, pagination: {...}, products: [...] }
    return response.data;
  } catch (err) {
    console.error('BexoBD Catalog Fetch Error:', err.response?.data || err.message);
    throw err;
  }
}

/**
 * 2. Import product into Bazar Bari Ai local database with independent selling price
 * The external store sets its own retail price (e.g. ৳750) without affecting BexoBD wholesale (৳450)
 */
export async function importProductToBazarBari(bexoProduct, customRetailSellingPrice) {
  const localProductRecord = {
    bexo_product_id: bexoProduct.id,
    sku: bexoProduct.code,
    title: bexoProduct.name,
    description: bexoProduct.description,
    primary_image: bexoProduct.image_url,
    gallery_images: bexoProduct.gallery || [],
    wholesale_buy_price: bexoProduct.reseller_price, // e.g. ৳450 (Wholesale from BexoBD)
    retail_selling_price: customRetailSellingPrice,   // e.g. ৳750 (Set independently by Bazar Bari Ai)
    expected_profit: customRetailSellingPrice - bexoProduct.reseller_price, // e.g. ৳300
    stock_status: bexoProduct.stock_status,
    stock_quantity: bexoProduct.stock_quantity,
    imported_at: new Date().toISOString()
  };

  // Save to your external database (PostgreSQL / MongoDB / MySQL / Prisma)
  // await db.product.upsert({ where: { bexo_product_id: bexoProduct.id }, create: localProductRecord, update: localProductRecord });
  return localProductRecord;
}`;

      case 'php':
        return `<?php
// external-bazarbari-sync.php (PHP / WooCommerce / WordPress)
$bexo_api_base = '${originUrl}/api/v1';
$bexo_api_key = getenv('BEXO_BD_API_KEY'); // Stored securely in server environment

function fetch_bexo_catalog($page = 1) {
    global $bexo_api_base, $bexo_api_key;
    
    $ch = curl_init("{$bexo_api_base}/catalog/products?page={$page}&limit=20");
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_HTTPHEADER, [
        "Authorization: Bearer {$bexo_api_key}",
        "Accept: application/json"
    ]);
    
    $response = curl_exec($ch);
    $status = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    
    if ($status === 200) {
        return json_decode($response, true);
    }
    return null;
}

// Example: Fetch and import with custom markup
$catalog = fetch_bexo_catalog(1);
if ($catalog && isset($catalog['products'])) {
    foreach ($catalog['products'] as $item) {
        $wholesale_price = $item['reseller_price'];     // e.g. 450 BDT
        $custom_retail_price = $wholesale_price + 300; // e.g. 750 BDT (Your independent price)
        
        // Save into Bazar Bari Ai database or WooCommerce product meta
        // update_post_meta($post_id, '_price', $custom_retail_price);
    }
}
?>`;

      case 'python':
        return `# external_store_sync.py (Python / Django / FastAPI)
import os
import requests

BEXO_API_BASE = "${originUrl}/api/v1"
BEXO_API_KEY = os.getenv("BEXO_BD_API_KEY")

headers = {
    "Authorization": f"Bearer {BEXO_API_KEY}",
    "Accept": "application/json"
}

def sync_bexo_catalog():
    # 1. Verify API Connection
    verify_res = requests.get(f"{BEXO_API_BASE}/auth/verify", headers=headers)
    if verify_res.status_code != 200:
        raise PermissionError(f"API Authentication Failed: {verify_res.text}")

    # 2. Fetch live products with actual reseller wholesale prices
    response = requests.get(f"{BEXO_API_BASE}/catalog/products", headers=headers, params={"limit": 50})
    data = response.json()

    for product in data.get("products", []):
        wholesale_cost = product["reseller_price"]
        retail_price = wholesale_cost + 250  # Bazar Bari Ai retail selling price
        print(f"Product: {product['name']} | Wholesale: ৳{wholesale_cost} | Retail: ৳{retail_price}")
        # Insert or update in your local database
`;

      case 'curl':
        return `# 1. Verify API key authentication
curl -X GET "${originUrl}/api/v1/auth/verify" \\
  -H "Authorization: Bearer bexo_live_your_actual_key_here"

# 2. Fetch Categories
curl -X GET "${originUrl}/api/v1/catalog/categories" \\
  -H "Authorization: Bearer bexo_live_your_actual_key_here"

# 3. Fetch Products with authentic reseller wholesale prices (cost price is hidden)
curl -X GET "${originUrl}/api/v1/catalog/products?page=1&limit=20" \\
  -H "Authorization: Bearer bexo_live_your_actual_key_here"

# 4. Fetch Single Product by UUID or Slug
curl -X GET "${originUrl}/api/v1/catalog/products/YOUR_PRODUCT_ID" \\
  -H "Authorization: Bearer bexo_live_your_actual_key_here"

# 5. Batch Sync Prices and Stock for Imported Products
curl -X POST "${originUrl}/api/v1/catalog/products/sync" \\
  -H "Authorization: Bearer bexo_live_your_actual_key_here" \\
  -H "Content-Type: application/json" \\
  -d '{"product_ids": ["product-uuid-1", "product-uuid-2"]}'`;
      default:
        return '';
    }
  };

  return (
    <div className="space-y-5 pb-16 text-xs">
      {/* Top Banner & Header */}
      <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2 mb-2">
              <span className="px-2.5 py-1 rounded-md text-[11px] font-semibold bg-orange-50 dark:bg-orange-950/30 text-[#c2410c] dark:text-orange-400 border border-orange-200 dark:border-orange-900/60 inline-flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5" strokeWidth={1.5} /> অ্যাডমিন অনলি সিকিউর গেটওয়ে
              </span>
              <span className="px-2 py-0.5 rounded-md text-[11px] font-mono font-semibold bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/60">
                v1.0 REST API
              </span>
            </div>
            <h1 className="text-lg sm:text-xl font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
              <KeyRound className="w-5 h-5 text-[#c2410c] dark:text-orange-400 shrink-0" strokeWidth={1.5} />
              <span>API ম্যানেজমেন্ট ও বাহ্যিক ওয়েবসাইট ইন্টিগ্রেশন</span>
            </h1>
            <p className="text-zinc-500 dark:text-zinc-400 text-xs mt-1 max-w-2xl leading-relaxed">
              আপনার অনুমোদিত বহিরাগত ওয়েবসাইটকে (যেমন: <strong className="text-zinc-900 dark:text-zinc-200">Bazar Bari Ai</strong>) BexoBD প্রোডাক্ট ক্যাটালগ ও আসল রিসেলার পাইকারি মূল্যে অ্যাক্সেস দিন।
              কী জেনারেট করুন, স্ট্যাটাস মনিটর করুন এবং লাইভ ক্যাটালগ ডাটা যাচাই করুন।
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <GlassButton
              type="button"
              onClick={loadKeys}
              disabled={loading}
              className="px-3.5 h-9 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 rounded-[10px] text-xs font-semibold transition-colors flex items-center gap-1.5 border border-zinc-200 dark:border-zinc-800 disabled:opacity-50 cursor-pointer whitespace-nowrap"
             material="tinted" tint={0.5}>
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-[#c2410c]' : ''}`} strokeWidth={1.5} />
              <span>রিফ্রেশ</span>
            </GlassButton>
            <GlassButton
              type="button"
              onClick={() => setIsCreateModalOpen(true)}
              className="px-4 h-9 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
             material="tinted" tint={0.5}>
              <Plus className="w-4 h-4" strokeWidth={1.5} />
              <span>নতুন কী তৈরি করুন</span>
            </GlassButton>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap items-center gap-1 p-1 bg-zinc-100 dark:bg-zinc-900 rounded-[10px] border border-zinc-200 dark:border-zinc-800 w-fit max-w-full">
          <GlassButton
            type="button"
            onClick={() => setActiveTab('keys')}
            className={`px-3 h-8 rounded-[8px] text-xs font-semibold tabular-nums transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
              activeTab === 'keys'
                ? 'bg-white dark:bg-[#111113] text-[#c2410c] dark:text-orange-400 border border-zinc-200 dark:border-zinc-700'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
            }`}
           size="sm" material="tinted" tint={0.5}>
            <KeyRound className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span>অনুমোদিত ওয়েবসাইট ও কী ({keys.length})</span>
          </GlassButton>
          <GlassButton
            type="button"
            onClick={() => setActiveTab('catalog')}
            className={`px-3 h-8 rounded-[8px] text-xs font-semibold transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
              activeTab === 'catalog'
                ? 'bg-white dark:bg-[#111113] text-[#c2410c] dark:text-orange-400 border border-zinc-200 dark:border-zinc-700'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
            }`}
           size="sm" material="tinted" tint={0.5}>
            <Store className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span>লাইভ ক্যাটালগ ও ডাটা প্রিভিউ</span>
          </GlassButton>
          <GlassButton
            type="button"
            onClick={() => setActiveTab('docs')}
            className={`px-3 h-8 rounded-[8px] text-xs font-semibold transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
              activeTab === 'docs'
                ? 'bg-white dark:bg-[#111113] text-[#c2410c] dark:text-orange-400 border border-zinc-200 dark:border-zinc-700'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
            }`}
           size="sm" material="tinted" tint={0.5}>
            <Code2 className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span>Bazar Bari Ai ইন্টিগ্রেশন গাইড</span>
          </GlassButton>
        </div>
      </div>

      {/* Migration Notice Banner if Supabase setup has not yet been executed in Postgres */}
      {requiresMigration && (
        <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 text-amber-800 dark:text-amber-200 text-xs space-y-1.5">
          <div className="flex items-center gap-2 font-bold text-amber-900 dark:text-amber-300 text-sm">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" strokeWidth={1.5} />
            <span>ডাটাবেস মাইগ্রেশন সম্পন্ন করা প্রয়োজন (Supabase Setup Required)</span>
          </div>
          <p className="text-xs text-amber-800/90 dark:text-amber-200/90 leading-relaxed">
            লাইভ Supabase ডাটাবেসে <code className="bg-amber-100/80 dark:bg-zinc-950 border border-amber-200 dark:border-zinc-800 px-1.5 py-0.5 rounded text-amber-900 dark:text-amber-300 font-mono">public.bexo_api_keys</code> টেবিল এবং <code className="bg-amber-100/80 dark:bg-zinc-950 border border-amber-200 dark:border-zinc-800 px-1.5 py-0.5 rounded text-amber-900 dark:text-amber-300 font-mono">verify_bexo_api_key</code> ফাংশনটি তৈরি করতে হবে।
            API কী তৈরি, সংরক্ষণ ও বহিরাগত ওয়েবসাইট ইন্টিগ্রেশন চালু করতে আপনার <strong>Supabase Dashboard &gt; SQL Editor</strong>-এ গিয়ে <code className="bg-amber-100/80 dark:bg-zinc-950 border border-amber-200 dark:border-zinc-800 px-1.5 py-0.5 rounded text-amber-900 dark:text-amber-300 font-mono">supabase/api-integration-setup.sql</code> ফাইলের স্ক্রিপ্টটি রান করুন।
          </p>
        </div>
      )}

      {/* Error Message Banner */}
      {errorMessage && (
        <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-300 text-xs flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" strokeWidth={1.5} />
            <span className="font-medium">{errorMessage}</span>
          </div>
          <GlassButton
            type="button"
            onClick={() => setErrorMessage('')}
            className="text-rose-500 hover:text-rose-700 dark:hover:text-rose-200 cursor-pointer font-semibold"
           tint={0.5}>
            ✕
          </GlassButton>
        </div>
      )}

      {/* KPI Overview Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-zinc-500 dark:text-zinc-400 text-xs font-medium">
            <span>অনুমোদিত ওয়েবসাইট</span>
            <Globe className="w-4 h-4 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />
          </div>
          <p className="text-2xl font-bold tabular-nums text-zinc-900 dark:text-zinc-100 mt-2">{keys.length}</p>
          <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">বহিরাগত ইন্টিগ্রেশন</p>
        </div>

        <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-zinc-500 dark:text-zinc-400 text-xs font-medium">
            <span>সক্রিয় API কী</span>
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" strokeWidth={1.5} />
          </div>
          <p className="text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400 mt-2">
            {keys.filter(k => k.is_active).length}
          </p>
          <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">বর্তমানে অথরাইজড এক্টিভ</p>
        </div>

        <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-zinc-500 dark:text-zinc-400 text-xs font-medium">
            <span>মোট সার্ভার রিকোয়েস্ট</span>
            <TrendingUp className="w-4 h-4 text-[#104b98] dark:text-blue-400" strokeWidth={1.5} />
          </div>
          <p className="text-2xl font-bold tabular-nums text-[#104b98] dark:text-blue-400 mt-2">
            {keys.reduce((sum, k) => sum + (k.requests_count || 0), 0)}
          </p>
          <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">ক্যাটালগ কোয়েরি কাউন্ট</p>
        </div>

        <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-zinc-500 dark:text-zinc-400 text-xs font-medium">
            <span>সিকিউরিটি স্ট্যান্ডার্ড</span>
            <KeyRound className="w-4 h-4 text-[#104b98] dark:text-blue-400" strokeWidth={1.5} />
          </div>
          <p className="text-xl font-bold font-mono text-[#104b98] dark:text-blue-400 mt-2">SHA-256</p>
          <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">ওয়ান-ওয়ে হ্যাশ এনক্রিপশন</p>
        </div>
      </div>

      {/* TAB 1: AUTHORIZED KEYS & WEBSITES */}
      {activeTab === 'keys' && (
        <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
                <Store className="w-4 h-4 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />
                <span>অনুমোদিত বাহ্যিক ওয়েবসাইটসমূহ</span>
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                শুধুমাত্র নিচে তালিকাভুক্ত সক্রিয় কী-ধারক বহিরাগত ওয়েবসাইটগুলোই BexoBD API অ্যাক্সেস করতে পারবে।
              </p>
            </div>
          </div>

          {loading ? (
            <div className="p-12 text-center text-zinc-500 dark:text-zinc-400 flex flex-col items-center gap-2.5">
              <RefreshCw className="w-6 h-6 animate-spin text-[#c2410c]" strokeWidth={1.5} />
              <span>API কী লোড হচ্ছে...</span>
            </div>
          ) : keys.length === 0 ? (
            <div className="p-12 text-center text-zinc-500 dark:text-zinc-400">
              <div className="w-12 h-12 bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl flex items-center justify-center mx-auto mb-3 text-zinc-500 dark:text-zinc-400">
                <KeyRound className="w-6 h-6" strokeWidth={1.5} />
              </div>
              <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 mb-1">কোনো API কী তৈরি করা হয়নি</h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 max-w-md mx-auto mb-4">
                আপনার নিজস্ব বাহ্যিক ওয়েবসাইটকে (যেমন Bazar Bari Ai) BexoBD-এর সাথে সংযুক্ত করতে উপরের "নতুন কী তৈরি করুন" বাটনে ক্লিক করুন।
              </p>
              <GlassButton
                type="button"
                onClick={() => setIsCreateModalOpen(true)}
                className="px-4 h-9 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
               material="tinted" tint={0.5}>
                <Plus className="w-4 h-4" strokeWidth={1.5} /> প্রথম কী তৈরি করুন
              </GlassButton>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-zinc-50 dark:bg-zinc-900 text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider border-b border-zinc-200 dark:border-zinc-800">
                  <tr>
                    <th className="py-3 px-4">ওয়েবসাইট ও ঠিকানা</th>
                    <th className="py-3 px-4">কী প্রিফিক্স (Prefix)</th>
                    <th className="py-3 px-4">স্ট্যাটাস</th>
                    <th className="py-3 px-4">অনুমোদিত অরিজিন</th>
                    <th className="py-3 px-4">রেট লিমিট</th>
                    <th className="py-3 px-4">মোট রিকোয়েস্ট</th>
                    <th className="py-3 px-4">সর্বশেষ ব্যবহার</th>
                    <th className="py-3 px-4 text-right">অ্যাকশন</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800 text-zinc-700 dark:text-zinc-300">
                  {keys.map(key => (
                    <tr key={key.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-900/60 transition-colors">
                      <td className="py-3 px-4">
                        <div className="font-bold text-zinc-900 dark:text-zinc-100">{key.store_name}</div>
                        <a
                          href={key.store_url.startsWith('http') ? key.store_url : `https://${key.store_url}`}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[11px] text-[#c2410c] dark:text-orange-400 hover:underline inline-flex items-center gap-1 mt-0.5"
                        >
                          {key.store_url}
                          <ExternalLink className="w-3 h-3" strokeWidth={1.5} />
                        </a>
                      </td>
                      <td className="py-3 px-4">
                        <span className="font-mono text-[11px] bg-zinc-50 dark:bg-zinc-900 px-2.5 py-1 rounded-[8px] border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200">
                          {key.key_prefix}
                        </span>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <GlassButton
                          type="button"
                          onClick={() => handleToggleStatus(key)}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer transition-colors border ${
                            key.is_active
                              ? 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-900/60 hover:bg-emerald-100 dark:hover:bg-emerald-950/50'
                              : 'bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-400 border-rose-200 dark:border-rose-900/60 hover:bg-rose-100 dark:hover:bg-rose-950/50'
                          }`}
                         material="tinted" tint={0.5}>
                          <Power className="w-3 h-3" strokeWidth={1.5} />
                          {key.is_active ? 'সক্রিয় (Active)' : 'নিষ্ক্রিয় (Disabled)'}
                        </GlassButton>
                      </td>
                      <td className="py-3 px-4 text-xs text-zinc-500 dark:text-zinc-400">
                        {key.allowed_origins && key.allowed_origins.length > 0 ? (
                          <div className="space-y-0.5">
                            {key.allowed_origins.map((orig, i) => (
                              <div key={i} className="font-mono text-[11px] text-zinc-700 dark:text-zinc-300">{orig}</div>
                            ))}
                          </div>
                        ) : (
                          <span className="text-zinc-500 dark:text-zinc-400 italic">সার্ভার-টু-সার্ভার (All Backends)</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs font-mono tabular-nums text-zinc-600 dark:text-zinc-400 whitespace-nowrap">
                        {key.rate_limit_per_min || 120} / মিনিট
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className="font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-100">{key.requests_count || 0}</span>
                      </td>
                      <td className="py-3 px-4 text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400 whitespace-nowrap">
                        {key.last_used_at ? new Date(key.last_used_at).toLocaleString('bn-BD') : 'ব্যবহার হয়নি'}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1.5">
                          <GlassButton
                            type="button"
                            title="কী রোটেট করুন (Rotate Key)"
                            onClick={() => {
                              setActionKeyId(key.id);
                              setActionType('rotate');
                            }}
                            className="p-1.5 hover:bg-amber-50 dark:hover:bg-amber-950/30 text-amber-600 dark:text-amber-400 rounded-[8px] transition-colors cursor-pointer"
                           tint={0.5}>
                            <RotateCcw className="w-4 h-4" strokeWidth={1.5} />
                          </GlassButton>
                          <GlassButton
                            type="button"
                            title="কী বাতিল ও রিমুভ করুন (Revoke Key)"
                            onClick={() => {
                              setActionKeyId(key.id);
                              setActionType('revoke');
                            }}
                            className="p-1.5 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-rose-600 dark:text-rose-400 rounded-[8px] transition-colors cursor-pointer"
                           tint={0.5}>
                            <Trash2 className="w-4 h-4" strokeWidth={1.5} />
                          </GlassButton>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: LIVE CATALOG & RESELLER DATA INSPECTION */}
      {activeTab === 'catalog' && (
        <div className="space-y-5">
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <span className="px-2.5 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/60 inline-flex items-center gap-1.5 mb-2">
                  <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={1.5} /> লাইভ ক্যাটালগ প্রিভিউ
                </span>
                <h2 className="text-base font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
                  BexoBD ক্যাটালগ ও অনুমোদিত প্রোডাক্ট তথ্য
                </h2>
                <p className="text-zinc-500 dark:text-zinc-400 text-xs mt-1 max-w-2xl leading-relaxed">
                  বহিরাগত ওয়েবসাইট (Bazar Bari Ai) API-এর মাধ্যমে যুক্ত হলে ঠিক এই প্রোডাক্টগুলো এবং এই আসল রিসেলার পাইকারি মূল্য দেখতে পাবে।
                  প্রাইভেট কস্ট প্রাইস বা কাস্টমার ডাটা কখনোই এই API-তে যাবে না।
                </p>
              </div>

              <div className="flex items-center gap-2.5 shrink-0">
                <GlassButton
                  type="button"
                  onClick={loadLiveCatalog}
                  disabled={catalogLoading}
                  className="px-3.5 h-9 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 rounded-[10px] text-xs font-semibold transition-colors flex items-center gap-1.5 border border-zinc-200 dark:border-zinc-800 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                 material="tinted" tint={0.5}>
                  <RefreshCw className={`w-3.5 h-3.5 ${catalogLoading ? 'animate-spin text-[#c2410c]' : ''}`} strokeWidth={1.5} />
                  <span>ক্যাটালগ রিফ্রেশ</span>
                </GlassButton>
              </div>
            </div>

            {/* Security Guarantee Box */}
            <div className="mt-4 p-3.5 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-700 dark:text-zinc-300 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400 font-semibold">
                <ShieldCheck className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                <span>API রেসপন্সে শুধুমাত্র অনুমোদিত ফিল্ডসমূহ অন্তর্ভুক্ত: Product ID, Name, Images, Description, Category, Reseller Price, Stock</span>
              </div>
              <span className="text-zinc-600 dark:text-zinc-300 font-mono text-[11px] bg-white dark:bg-[#111113] px-2.5 py-1 rounded-[8px] border border-zinc-200 dark:border-zinc-800 shrink-0">
                Endpoint: GET /api/v1/catalog/products
              </span>
            </div>

            {/* Filter controls */}
            <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <input
                type="text"
                placeholder="প্রোডাক্টের নাম বা কোড দিয়ে খুঁজুন..."
                value={catalogSearchTerm}
                onChange={e => setCatalogSearchTerm(e.target.value)}
                className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3.5 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#c2410c]"
              />

              <select
                value={catalogCategoryFilter}
                onChange={e => setCatalogCategoryFilter(e.target.value)}
                className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3.5 text-xs font-medium text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#c2410c] cursor-pointer"
              >
                <option value="all">সকল ক্যাটাগরি ({liveProducts.length})</option>
                {uniqueCategories.map(cat => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
              </select>

              <div className="text-xs text-zinc-500 dark:text-zinc-400 flex items-center justify-end px-2 tabular-nums">
                দেখাচ্ছে: <span className="text-zinc-900 dark:text-zinc-100 font-bold mx-1">{filteredProducts.length}</span> টি প্রোডাক্ট
              </div>
            </div>
          </div>

          {/* Product Grid Table */}
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden">
            {catalogLoading ? (
              <div className="p-12 text-center text-zinc-500 dark:text-zinc-400 flex flex-col items-center gap-2.5">
                <RefreshCw className="w-6 h-6 animate-spin text-[#c2410c]" strokeWidth={1.5} />
                <span>লাইভ প্রোডাক্ট ক্যাটালগ লোড হচ্ছে...</span>
              </div>
            ) : filteredProducts.length === 0 ? (
              <div className="p-12 text-center text-zinc-500 dark:text-zinc-400 text-xs">
                কোনো প্রোডাক্ট পাওয়া যায়নি।
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-zinc-50 dark:bg-zinc-900 text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider border-b border-zinc-200 dark:border-zinc-800">
                    <tr>
                      <th className="py-3 px-4">প্রোডাক্ট ও কোড</th>
                      <th className="py-3 px-4">ক্যাটাগরি</th>
                      <th className="py-3 px-4">BexoBD রিসেলার পাইকারি মূল্য</th>
                      <th className="py-3 px-4">স্টক ও প্রাপ্যতা</th>
                      <th className="py-3 px-4">গ্যালারি ছবি</th>
                      <th className="py-3 px-4 text-right">বিস্তারিত</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800 text-zinc-700 dark:text-zinc-300">
                    {filteredProducts.map(p => {
                      const thumbUrl = getThumbnailProductImageUrl(p.image_url, 150);
                      return (
                        <tr key={p.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-900/60 transition-colors">
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-3">
                              {thumbUrl ? (
                                <img
                                  src={thumbUrl}
                                  alt={p.name}
                                  width={44}
                                  height={44}
                                  loading="lazy"
                                  decoding="async"
                                  className="w-11 h-11 object-cover rounded-[10px] bg-zinc-100 dark:bg-zinc-900 shrink-0 border border-zinc-200 dark:border-zinc-800"
                                  referrerPolicy="no-referrer"
                                />
                              ) : (
                                <div className="w-11 h-11 rounded-[10px] bg-zinc-100 dark:bg-zinc-900 shrink-0 border border-zinc-200 dark:border-zinc-800 flex items-center justify-center text-zinc-400 dark:text-zinc-500">
                                  <Package className="w-5 h-5" strokeWidth={1.5} />
                                </div>
                              )}
                              <div>
                                <div className="font-bold text-zinc-900 dark:text-zinc-100 line-clamp-1">{p.name}</div>
                                <div className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
                                  ID: {p.id.substring(0, 8)}... | কোড: {p.code || 'N/A'}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <span className="text-[11px] font-medium text-zinc-700 dark:text-zinc-300 bg-zinc-50 dark:bg-zinc-900 px-2 py-0.5 rounded-md border border-zinc-200 dark:border-zinc-800">
                              {p.category_name || 'General'}
                            </span>
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <span className="font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 text-sm">
                              ৳{p.reseller_price}
                            </span>
                            {p.regular_price ? (
                              <span className="text-[11px] font-mono tabular-nums text-zinc-400 dark:text-zinc-500 line-through ml-2">৳{p.regular_price}</span>
                            ) : null}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              <span className={`w-2 h-2 rounded-full ${p.stock_quantity > 0 ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                              <span className="text-xs font-medium tabular-nums text-zinc-700 dark:text-zinc-300">
                                {p.stock_quantity > 0 ? `${p.stock_quantity} পিস স্টকে আছে` : 'স্টক শেষ'}
                              </span>
                            </div>
                          </td>
                          <td className="py-3 px-4 text-xs tabular-nums text-zinc-500 dark:text-zinc-400 whitespace-nowrap">
                            {p.gallery?.length ? `${p.gallery.length} টি ছবি` : '১ টি ছবি'}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <GlassButton
                              type="button"
                              onClick={() => setSelectedProductDetails(p)}
                              className="px-3 h-7 bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 rounded-[8px] text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
                             size="sm" material="tinted" tint={0.5}>
                              JSON ও ছবি দেখুন
                            </GlassButton>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Product Detail Modal */}
          {selectedProductDetails && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-zinc-950/50">
              <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl max-w-2xl w-full shadow-sm overflow-hidden flex flex-col max-h-[90vh]">
                <div className="px-5 py-4 bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
                  <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
                    <Package className="w-4 h-4 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />
                    <span>প্রোডাক্ট API এক্সপোর্ট প্রিভিউ</span>
                  </h3>
                  <GlassButton
                    type="button"
                    onClick={() => setSelectedProductDetails(null)}
                    className="p-1.5 hover:bg-zinc-200 dark:hover:bg-zinc-800 rounded-[8px] text-zinc-500 dark:text-zinc-400 cursor-pointer transition-colors"
                   tint={0.5}>
                    ✕
                  </GlassButton>
                </div>

                <div className="p-5 overflow-y-auto space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div className="md:col-span-1 space-y-2.5">
                      {selectedProductDetails.image_url ? (
                        <img
                          src={selectedProductDetails.image_url}
                          alt={selectedProductDetails.name}
                          width={220}
                          height={176}
                          loading="lazy"
                          decoding="async"
                          className="w-full h-44 object-cover rounded-[10px] border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900"
                          referrerPolicy="no-referrer"
                        />
                      ) : (
                        <div className="w-full h-44 rounded-[10px] border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 flex items-center justify-center text-zinc-400 dark:text-zinc-500">
                          <Package className="w-8 h-8" strokeWidth={1.5} />
                        </div>
                      )}
                      <div className="p-3 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs space-y-1">
                        <div className="text-zinc-500 dark:text-zinc-400">রিসেলার পাইকারি মূল্য:</div>
                        <div className="text-base font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">৳{selectedProductDetails.reseller_price}</div>
                        <div className="text-zinc-500 dark:text-zinc-400 mt-2">স্টক:</div>
                        <div className="text-zinc-900 dark:text-zinc-100 font-semibold tabular-nums">{selectedProductDetails.stock_quantity} পিস ({selectedProductDetails.stock_status})</div>
                      </div>
                    </div>

                    <div className="md:col-span-2 space-y-2">
                      <h4 className="font-bold text-zinc-900 dark:text-zinc-100 text-sm">{selectedProductDetails.name}</h4>
                      <p className="text-xs text-zinc-600 dark:text-zinc-400 line-clamp-4 leading-relaxed">
                        {selectedProductDetails.description || 'কোনো বিবরণ দেওয়া নেই।'}
                      </p>

                      <div className="pt-2">
                        <div className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                          API JSON রেসপন্স (External Website Payload):
                        </div>
                        <pre className="p-3 bg-zinc-950 rounded-[10px] border border-zinc-800 text-[11px] font-mono text-emerald-300 overflow-x-auto max-h-48">
                          {JSON.stringify(
                            {
                              id: selectedProductDetails.id,
                              name: selectedProductDetails.name,
                              code: selectedProductDetails.code,
                              category_name: selectedProductDetails.category_name,
                              image_url: selectedProductDetails.image_url,
                              gallery: selectedProductDetails.gallery || [selectedProductDetails.image_url],
                              reseller_price: selectedProductDetails.reseller_price,
                              stock_quantity: selectedProductDetails.stock_quantity,
                              stock_status: selectedProductDetails.stock_status,
                              description: selectedProductDetails.description
                            },
                            null,
                            2
                          )}
                        </pre>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="px-5 py-3 bg-zinc-50 dark:bg-zinc-900 border-t border-zinc-200 dark:border-zinc-800 flex justify-end">
                  <GlassButton
                    type="button"
                    onClick={() => setSelectedProductDetails(null)}
                    className="px-4 h-9 bg-white dark:bg-[#111113] hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 rounded-[10px] text-xs font-semibold cursor-pointer transition-colors"
                   material="tinted" tint={0.5}>
                    বন্ধ করুন
                  </GlassButton>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: DEVELOPER INTEGRATION GUIDE (BAZAR BARI AI) */}
      {activeTab === 'docs' && (
        <div className="space-y-5">
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5">
            <h2 className="text-base font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-2 mb-1">
              <Code2 className="w-4 h-4 text-[#c2410c] dark:text-orange-400" strokeWidth={1.5} />
              <span>Bazar Bari Ai ও বহিরাগত ওয়েবসাইট ইন্টিগ্রেশন নির্দেশিকা</span>
            </h2>
            <p className="text-zinc-500 dark:text-zinc-400 text-xs max-w-3xl leading-relaxed">
              আপনার বহিরাগত ই-কমার্স শপ (যেমন: <strong className="text-[#c2410c] dark:text-orange-400">Bazar Bari Ai</strong>) থেকে BexoBD-এর সাথে সংযুক্ত হতে নিচের ৩টি ধাপ অনুসরণ করুন:
            </p>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-4">
              <div className="p-4 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-2">
                <div className="w-7 h-7 rounded-[8px] bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-900/60 text-[#c2410c] dark:text-orange-400 font-bold flex items-center justify-center text-xs">
                  ১
                </div>
                <h3 className="font-bold text-zinc-900 dark:text-zinc-100 text-xs sm:text-sm">API কী জেনারেট করুন</h3>
                <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                  অ্যাডমিন প্যানেলের "নতুন কী তৈরি করুন" বাটনে ক্লিক করে Bazar Bari Ai-এর ডোমেন ও নাম দিয়ে কী তৈরি করুন।
                </p>
              </div>

              <div className="p-4 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-2">
                <div className="w-7 h-7 rounded-[8px] bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60 text-emerald-700 dark:text-emerald-400 font-bold flex items-center justify-center text-xs">
                  ২
                </div>
                <h3 className="font-bold text-zinc-900 dark:text-zinc-100 text-xs sm:text-sm">ব্যাকএন্ড .env ফাইলে কী রাখুন</h3>
                <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                  Bazar Bari Ai-এর সার্ভারে <code className="text-emerald-700 dark:text-emerald-400 font-mono">BEXO_BD_API_KEY</code> হিসেবে কী-টি যুক্ত করুন। এটি কখনোই পাবলিক ব্রাউজার কোডে রাখবেন না।
                </p>
              </div>

              <div className="p-4 rounded-[10px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-2">
                <div className="w-7 h-7 rounded-[8px] bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/60 text-[#104b98] dark:text-blue-400 font-bold flex items-center justify-center text-xs">
                  ৩
                </div>
                <h3 className="font-bold text-zinc-900 dark:text-zinc-100 text-xs sm:text-sm">প্রোডাক্ট ইমপোর্ট ও নিজস্ব দাম</h3>
                <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                  BexoBD থেকে প্রোডাক্ট লিস্ট এনে Bazar Bari Ai-এর নিজস্ব ডাটাবেসে সেভ করুন এবং সেখানে নিজের লাভ যোগ করে নিজস্ব রিটেইল দাম সেট করুন।
                </p>
              </div>
            </div>
          </div>

          {/* Code Samples Block */}
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden">
            <div className="px-4 py-3 bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {(['nodejs', 'php', 'python', 'curl'] as const).map(lang => (
                  <GlassButton
                    key={lang}
                    type="button"
                    onClick={() => setDocLang(lang)}
                    className={`h-8 px-3 rounded-[8px] text-xs font-semibold uppercase tracking-wider transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      docLang === lang
                        ? 'bg-[#c2410c] text-white'
                        : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-200/70 dark:hover:bg-zinc-800'
                    }`}
                   size="sm" material="tinted" tint={0.5}>
                    {lang === 'nodejs' ? 'Node.js / Express' : lang}
                  </GlassButton>
                ))}
              </div>

              <GlassButton
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(getSampleSnippet(docLang));
                  setCopiedDoc(true);
                  setTimeout(() => setCopiedDoc(false), 2000);
                }}
                className="h-8 px-3 bg-white dark:bg-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-700 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 rounded-[8px] text-xs font-semibold transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
               size="sm" material="tinted" tint={0.5}>
                {copiedDoc ? <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" strokeWidth={1.5} /> : <Copy className="w-3.5 h-3.5" strokeWidth={1.5} />}
                <span>{copiedDoc ? 'কপি হয়েছে' : 'কোড কপি করুন'}</span>
              </GlassButton>
            </div>

            <pre className="p-5 bg-zinc-950 text-xs font-mono text-zinc-200 overflow-x-auto leading-relaxed">
              <code>{getSampleSnippet(docLang)}</code>
            </pre>
          </div>
        </div>
      )}

      {/* CREATE API KEY MODAL */}
      {isCreateModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-zinc-950/50">
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl max-w-lg w-full shadow-sm overflow-hidden">
            <div className="px-5 py-4 bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800">
              <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[#c2410c] shrink-0" strokeWidth={1.5} />
                <span>নতুন বাহ্যিক ওয়েবসাইটের জন্য API কী তৈরি করুন</span>
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                আপনার যে বহিরাগত ওয়েবসাইটকে (যেমন: Bazar Bari Ai) BexoBD ক্যাটালগ অ্যাক্সেস দিতে চান তার বিবরণ দিন।
              </p>
            </div>

            <form onSubmit={handleCreateKey} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                  বহিরাগত ওয়েবসাইটের নাম (Store Name) *
                </label>
                <input
                  type="text"
                  required
                  placeholder="যেমন: Bazar Bari Ai"
                  value={storeName}
                  onChange={e => setStoreName(e.target.value)}
                  className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#c2410c]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                  ওয়েবসাইট URL / ডোমেন *
                </label>
                <input
                  type="text"
                  required
                  placeholder="যেমন: https://bazarbariai.vercel.app"
                  value={storeUrl}
                  onChange={e => setStoreUrl(e.target.value)}
                  className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-xs font-mono text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#c2410c]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                  অনুমোদিত ব্রাউজার অরিজিন (ঐচ্ছিক, একাধিক হলে কমা দিয়ে আলাদা করুন)
                </label>
                <input
                  type="text"
                  placeholder="যেমন: https://bazarbariai.vercel.app"
                  value={allowedOrigins}
                  onChange={e => setAllowedOrigins(e.target.value)}
                  className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-xs font-mono text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#c2410c]"
                />
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">
                  নোট: সার্ভার-টু-সার্ভার রিকোয়েস্টে কোনো অরিজিন বাধার সম্মুখীন হবে না।
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                  রেট লিমিট (প্রতি মিনিটে সর্বোচ্চ রিকোয়েস্ট - ডিফল্ট: ১২০)
                </label>
                <input
                  type="number"
                  min={10}
                  max={600}
                  value={rateLimit}
                  onChange={e => setRateLimit(parseInt(e.target.value, 10) || 120)}
                  className="w-full h-9 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] px-3 text-xs font-mono tabular-nums text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#c2410c]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
                <GlassButton
                  type="button"
                  onClick={() => setIsCreateModalOpen(false)}
                  className="h-9 px-4 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 rounded-[10px] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                 material="tinted" tint={0.5}>
                  বাতিল
                </GlassButton>
                <GlassButton
                  type="submit"
                  disabled={submitting}
                  className="h-9 px-5 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] text-xs font-bold transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                 material="tinted" tint={0.5}>
                  {submitting ? 'তৈরি হচ্ছে...' : 'API কী তৈরি করুন'}
                </GlassButton>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ONE-TIME REVEAL SECURE CREDENTIALS MODAL */}
      {revealedKey && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-zinc-950/50">
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl max-w-lg w-full shadow-sm overflow-hidden">
            <div className="px-5 py-4 bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 flex items-center gap-3">
              <div className="w-10 h-10 bg-emerald-500/10 border border-emerald-500/20 rounded-xl flex items-center justify-center text-emerald-600 dark:text-emerald-400 shrink-0">
                <ShieldCheck className="w-5 h-5" strokeWidth={1.5} />
              </div>
              <div>
                <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">API কী সফলভাবে জেনারেট হয়েছে</h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  স্টোর: <span className="text-zinc-900 dark:text-zinc-100 font-semibold">{revealedStoreName}</span>
                </p>
              </div>
            </div>

            <div className="p-5 space-y-4">
              {/* Critical Security Warning */}
              <div className="p-3.5 rounded-[10px] bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/20 text-amber-800 dark:text-amber-300 text-xs flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" strokeWidth={1.5} />
                <div>
                  <strong>গুরুত্বপূর্ণ নিরাপত্তা সতর্কতা:</strong> এই সিক্রেট কী-টি শুধুমাত্র একবারই প্রদর্শিত হবে। এটি Bazar Bari Ai-এর ব্যাকএন্ড সার্ভারের গোপনীয় <code className="bg-amber-100 dark:bg-zinc-900 px-1.5 py-0.5 rounded text-amber-900 dark:text-amber-200 font-mono">.env</code> ফাইলে সংরক্ষণ করুন। এটি কখনোই পাবলিক ফ্রন্টএন্ড কোডে উন্মুক্ত করবেন না।
                </div>
              </div>

              {/* Raw Key Display Box */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">আপনার সিক্রেট API কী:</label>
                <div className="flex items-center gap-2 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[10px] p-2.5">
                  <span className="font-mono text-xs text-emerald-700 dark:text-emerald-400 break-all select-all flex-1">
                    {revealedKey}
                  </span>
                  <GlassButton
                    type="button"
                    onClick={handleCopyKey}
                    className="h-8 px-3 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[8px] text-xs font-bold transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                   size="sm" material="tinted" tint={0.5}>
                    {copiedKey ? <Check className="w-3.5 h-3.5" strokeWidth={1.5} /> : <Copy className="w-3.5 h-3.5" strokeWidth={1.5} />}
                    <span>{copiedKey ? 'কপি হয়েছে' : 'কপি করুন'}</span>
                  </GlassButton>
                </div>
              </div>

              <div className="pt-1">
                <GlassButton
                  type="button"
                  onClick={() => setRevealedKey(null)}
                  className="w-full h-9 bg-zinc-900 dark:bg-zinc-800 hover:bg-zinc-800 dark:hover:bg-zinc-700 text-white rounded-[10px] text-xs font-bold transition-colors cursor-pointer"
                 material="tinted" tint={0.5}>
                  আমি কী-টি সংরক্ষণ করেছি (বন্ধ করুন)
                </GlassButton>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ACTION CONFIRMATION MODAL (ROTATE / REVOKE) */}
      {actionKeyId && actionType && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-zinc-950/50">
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-xl max-w-md w-full shadow-sm overflow-hidden">
            <div className="px-5 py-4 bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 flex items-center gap-3">
              <div
                className={`w-9 h-9 rounded-[8px] flex items-center justify-center shrink-0 ${
                  actionType === 'revoke'
                    ? 'bg-rose-50 dark:bg-rose-500/10 text-rose-600 dark:text-rose-400'
                    : 'bg-amber-50 dark:bg-amber-500/10 text-amber-600 dark:text-amber-400'
                }`}
              >
                {actionType === 'revoke' ? <Trash2 className="w-4 h-4" strokeWidth={1.5} /> : <RotateCcw className="w-4 h-4" strokeWidth={1.5} />}
              </div>
              <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                {actionType === 'revoke' ? 'API কী বাতিল করবেন?' : 'API কী রোটেট করবেন?'}
              </h3>
            </div>

            <div className="p-5 space-y-4">
              <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                {actionType === 'revoke'
                  ? 'এই কী-টি স্থায়ীভাবে বাতিল হয়ে যাবে। এই কী ব্যবহার করা সকল বহিরাগত রিকোয়েস্ট সাথে সাথে ব্লক হবে।'
                  : 'একটি নতুন কী তৈরি হবে এবং পূর্ববর্তী কী-টি সাথে সাথে নিষ্ক্রিয় হয়ে যাবে।'}
              </p>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
                <GlassButton
                  type="button"
                  onClick={() => {
                    setActionKeyId(null);
                    setActionType(null);
                  }}
                  className="h-9 px-4 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 rounded-[10px] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                 material="tinted" tint={0.5}>
                  বাতিল
                </GlassButton>
                <GlassButton
                  type="button"
                  onClick={handleConfirmAction}
                  className={`h-9 px-5 text-white rounded-[10px] text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    actionType === 'revoke' ? 'bg-rose-600 hover:bg-rose-700' : 'bg-amber-600 hover:bg-amber-700'
                  }`}
                 material="tinted" tint={0.5}>
                  {actionType === 'revoke' ? 'স্থায়ীভাবে বাতিল করুন' : 'নতুন কী তৈরি ও রোটেট করুন'}
                </GlassButton>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
