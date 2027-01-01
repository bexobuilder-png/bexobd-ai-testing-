import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { MotionConfig, motion } from 'motion/react';
import {
  Package,
  Users,
  MessageSquareCode,
  LifeBuoy,
  Wrench,
  Layers,
  ArrowRight,
  RefreshCw,
  ShieldCheck,
  AlertCircle,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { toBengaliNumber } from '../../data/categoryCatalog';
import { useSubAdminPermissions } from './SubAdminLayout';
import { DEFAULT_SUB_ADMIN_PERMISSIONS, isSubAdminRouteAllowed } from '../../../shared/subAdminPermissions';
import {
  CORBEL_BACK,
  CORBEL_EXPO,
  CorbelCount,
  CorbelDelta,
  CorbelKpiTile,
  CorbelLand,
  CorbelMiniBars,
  CorbelMiniRing,
} from '../../components/ui/corbel-primitives';
import { GlassButton } from '@/components/liquid-glass';

interface OverviewStats {
  totalProducts: number | null;
  activeProducts: number | null;
  totalUsers: number | null;
  openTickets: number | null;
}

export default function SubAdminDashboardPage() {
  const { profile } = useAuth();
  const permCtx = useSubAdminPermissions();
  const permissions = permCtx?.permissions || DEFAULT_SUB_ADMIN_PERMISSIONS;
  const isMainAdmin = permCtx?.isMainAdmin === true;
  const [stats, setStats] = useState<OverviewStats>({
    totalProducts: null,
    activeProducts: null,
    totalUsers: null,
    openTickets: null,
  });
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  const fetchOverview = useCallback(async () => {
    setLoading(true);
    setNotice(null);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData?.session?.access_token;
      if (accessToken) {
        try {
          const resp = await fetch('/api/sub-admin/overview', {
            headers: { Authorization: `Bearer ${accessToken}` },
          });
          if (resp.ok) {
            const payload = await resp.json();
            if (payload?.success && payload?.stats) {
              setStats(payload.stats);
              setLoading(false);
              return;
            }
          }
        } catch {
          // Fall back to direct Supabase queries below
        }
      }

      const [allProdRes, activeProdRes, usersRes, ticketsRes] = await Promise.all([
        supabase.from('products').select('id', { count: 'exact', head: true }),
        supabase.from('products').select('id', { count: 'exact', head: true }).eq('is_active', true),
        supabase.from('profiles').select('id', { count: 'exact', head: true }),
        supabase.from('support_tickets').select('id', { count: 'exact', head: true }).eq('status', 'open'),
      ]);

      setStats({
        totalProducts: allProdRes.error ? null : allProdRes.count ?? 0,
        activeProducts: activeProdRes.error ? null : activeProdRes.count ?? 0,
        totalUsers: usersRes.error ? null : usersRes.count ?? 0,
        openTickets: ticketsRes.error ? null : ticketsRes.count ?? 0,
      });

      if (usersRes.error || ticketsRes.error) {
        setNotice(
          'কিছু পরিসংখ্যান Supabase অনুমতি (RLS) কারণে সীমিত দেখাচ্ছে। সম্পূর্ণ ডেটা দেখতে প্রধান অ্যাডমিনের অনুমোদন প্রয়োজন।'
        );
      }
    } catch {
      setNotice('ড্যাশবোর্ড তথ্য লোড করতে সমস্যা হয়েছে।');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchOverview();
  }, [fetchOverview]);

  const activeProductShare =
    stats.totalProducts && stats.totalProducts > 0 && stats.activeProducts !== null
      ? stats.activeProducts / stats.totalProducts
      : 0;

  const metricCards = [
    {
      label: 'মোট প্রোডাক্ট',
      tip: 'ক্যাটালগে থাকা মোট প্রোডাক্ট ও সক্রিয় আইটেমের অনুপাত।',
      value: stats.totalProducts,
      tone: 'sky' as const,
      meta: stats.activeProducts !== null ? `${toBengaliNumber(stats.activeProducts)} টি এক্টিভ` : 'ক্যাটালগ ম্যানেজ করুন',
      badge: stats.activeProducts !== null ? `${toBengaliNumber(Math.round(activeProductShare * 100))}%` : '—',
      to: '/sub-admin/products',
      footer: 'প্রোডাক্ট পরিচালনা',
      visual: <CorbelMiniRing share={activeProductShare} delay={0.25} />,
    },
    {
      label: 'নিবন্ধিত ইউজার',
      tip: 'প্ল্যাটফর্মে নিবন্ধিত মোট ইউজার ও রিসেলার সংখ্যা।',
      value: stats.totalUsers,
      tone: 'mint' as const,
      meta: 'তালিকা ও প্রোফাইল দেখুন',
      badge: 'ডিরেক্টরি',
      to: '/sub-admin/users',
      footer: 'ইউজার ডিরেক্টরি',
      visual: <CorbelMiniBars values={[1, 2, 3, 2]} delay={0.3} />,
    },
    {
      label: 'ওপেন সাপোর্ট টিকিট',
      tip: 'উত্তরের অপেক্ষায় থাকা সক্রিয় সাপোর্ট টিকিট।',
      value: stats.openTickets,
      tone: 'lemon' as const,
      meta: 'সাপোর্ট হেল্পিং সেকশন',
      badge: stats.openTickets !== null && stats.openTickets > 0 ? 'জরুরি' : 'ক্লিয়ার',
      to: '/sub-admin/support?status=open',
      footer: 'টিকিট দেখুন',
      visual: (
        <CorbelMiniBars
          values={
            stats.openTickets !== null && stats.openTickets > 0
              ? [1, Math.max(1, Math.round(stats.openTickets * 0.6)), stats.openTickets]
              : [1, 1, 1]
          }
          delay={0.35}
        />
      ),
    },
  ].filter((card) => isMainAdmin || isSubAdminRouteAllowed(card.to, permissions));

  const quickActions = [
    {
      title: 'প্রোডাক্ট যোগ ও পরিচালনা',
      desc: 'নতুন প্রোডাক্ট যোগ, এডিট, ছবি আপলোড ও স্ট্যাটাস পরিচালনা করুন।',
      to: '/sub-admin/products',
      icon: Package,
    },
    {
      title: 'ইউজার ডিরেক্টরি ও বিস্তারিত',
      desc: 'ইউজারের নাম, মোবাইল, ইমেইল, অর্ডার ও রেফারেল তথ্য খুঁজুন ও দেখুন।',
      to: '/sub-admin/users',
      icon: Users,
    },
    {
      title: 'হেল্পিং সেকশন ও গাইডলাইন',
      desc: 'সাব অ্যাডমিন কাজের নিয়ম, সাপোর্ট উত্তর টেমপ্লেট ও যোগাযোগ নির্দেশিকা।',
      to: '/sub-admin/help',
      icon: LifeBuoy,
    },
    {
      title: 'কাস্টম ওয়ার্কস্পেস ও নোটস',
      desc: 'আপনার নিজস্ব প্রোডাক্ট চেকলিস্ট, শর্টকাট ও দৈনন্দিন কাজের নোট রাখুন।',
      to: '/sub-admin/custom',
      icon: Wrench,
    },
    {
      title: 'AI Support',
      desc: 'কাস্টমারদের সিরিয়াল নম্বরভিত্তিক চ্যাট প্রশ্ন দেখুন ও উত্তর দিন',
      to: '/sub-admin/ai-support',
      icon: MessageSquareCode,
    },
    {
      title: 'Muse প্রোডাক্ট এজেন্ট',
      desc: 'পরবর্তী ধাপে (Stage 2) অনুমোদন সাপেক্ষে প্রোডাক্ট অটোমেশন যুক্ত হবে',
      to: '/sub-admin/ai-agent',
      icon: Layers,
    },
  ].filter((item) => isMainAdmin || isSubAdminRouteAllowed(item.to, permissions));

  return (
    <MotionConfig reducedMotion="user">
      <div className="space-y-5 pb-10">
        {/* Corbel Header Banner */}
        <motion.div
          className="cb-pane p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: CORBEL_EXPO }}
        >
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-[var(--cb-pill)] text-[var(--cb-on-pill)] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" strokeWidth={1.7} />
            </div>
            <div>
              <h1 className="text-[22px] sm:text-[26px] font-semibold tracking-[-0.025em] leading-tight">
                স্বাগতম, {profile?.personal_name || 'Sub Admin'}
              </h1>
              <p className="text-[12.5px] cb-muted mt-1 leading-relaxed">
                সাব অ্যাডমিন কন্ট্রোল প্যানেল থেকে প্রোডাক্ট ক্যাটালগ (পূর্ণ অ্যাক্সেস), ইউজার তথ্য ও হেল্পিং সেকশন পরিচালনা করুন।
              </p>
            </div>
          </div>
          <GlassButton
            type="button"
            onClick={() => void fetchOverview()}
            disabled={loading}
            className="cb-btn cb-btn-ink shrink-0"
           tint={0.5}>
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} strokeWidth={1.8} />
            <span>রিফ্রেশ</span>
          </GlassButton>
        </motion.div>

        {notice && (
          <div
            className="p-3.5 rounded-[18px] text-[12.5px] flex items-start gap-2.5"
            style={{ background: 'var(--cb-warn-soft)', color: 'var(--cb-warn)' }}
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.7} />
            <span>{notice}</span>
          </div>
        )}

        {/* Corbel Solid KPI Tiles */}
        <section
          aria-label="Key figures"
          className="grid grid-cols-1 sm:grid-cols-3 gap-4"
        >
          {metricCards.map((card, i) => (
            <CorbelKpiTile
              key={card.label}
              i={i}
              tone={card.tone}
              label={card.label}
              tip={card.tip}
              loading={loading}
              valueDisplay={
                card.value === null ? (
                  '—'
                ) : (
                  <CorbelCount value={card.value} format={(n) => toBengaliNumber(Math.round(n))} delay={0.18 + i * 0.06} />
                )
              }
              delta={<CorbelDelta value={null} neutralLabel={card.badge} />}
              meta={card.meta}
              to={card.to}
              footerLabel={card.footer}
            >
              {card.visual}
            </CorbelKpiTile>
          ))}
        </section>

        {/* Corbel Frosted Glass Quick Actions */}
        <CorbelLand i={2} className="cb-pane p-5 max-sm:p-4 space-y-4" label="দ্রুত অ্যাক্সেস মডিউল">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-[10.5px] font-bold uppercase tracking-[0.1em] cb-faint">Modules</p>
              <h2 className="text-[17px] font-semibold mt-0.5">দ্রুত অ্যাক্সেস মডিউল</h2>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {quickActions.map((item, idx) => {
              const Icon = item.icon;
              return (
                <motion.div
                  key={item.to}
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.45, ease: CORBEL_BACK, delay: 0.12 + idx * 0.04 }}
                  whileHover={{ y: -2 }}
                >
                  <Link
                    to={item.to}
                    className="h-full rounded-[18px] p-4 bg-[var(--cb-surface-2)] hover:bg-[var(--cb-glass-3)] border border-[var(--cb-line)] transition-colors flex items-start gap-3.5 group"
                  >
                    <div className="w-10 h-10 rounded-2xl bg-[var(--cb-well)] group-hover:bg-[var(--cb-pill)] group-hover:text-[var(--cb-on-pill)] text-[var(--cb-text)] flex items-center justify-center shrink-0 transition-colors">
                      <Icon className="w-4.5 h-4.5" strokeWidth={1.7} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <h3 className="text-[13.5px] font-semibold flex items-center justify-between gap-2">
                        <span className="truncate">{item.title}</span>
                        <ArrowRight className="w-3.5 h-3.5 cb-faint shrink-0 transition-transform group-hover:translate-x-0.5" />
                      </h3>
                      <p className="text-[12px] cb-muted mt-1 leading-relaxed">{item.desc}</p>
                    </div>
                  </Link>
                </motion.div>
              );
            })}
          </div>
        </CorbelLand>
      </div>
    </MotionConfig>
  );
}
