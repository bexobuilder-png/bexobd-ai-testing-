import { useState, useEffect, useRef } from 'react';
import { LogOut, Menu } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../contexts/AuthContext';
import { useNavigate, Link } from 'react-router-dom';
import { walletLedgerService } from '../../lib/walletLedgerService';
import { QUERY_KEYS } from '../../lib/queryClient';
import { toBengaliNumber } from '../../data/categoryCatalog';
import NotificationBell from './NotificationBell';
import { GlassButton } from '../liquid-glass';
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogIcon,
  GlassDialogTitle,
} from '../liquid-glass/glass-dialog';

interface HeaderProps {
  onMenuClick: () => void;
}

export default function Header({ onMenuClick }: HeaderProps) {
  const { profile, user, signOut } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [showLogoutModal, setShowLogoutModal] = useState(false);
  const [isBalanceRevealed, setIsBalanceRevealed] = useState(false);
  const balanceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isBalanceRevealedRef = useRef(false);

  const activeUserId = user?.id || profile?.id || '';
  const balanceQueryKey = QUERY_KEYS.walletBalance(activeUserId || 'guest');
  const {
    data: walletBalance = 0,
    isLoading: isBalanceLoading,
    isFetched: isBalanceFetched,
    refetch: refetchBalance,
  } = useQuery({
    queryKey: balanceQueryKey,
    queryFn: () => walletLedgerService.getUserBalance(activeUserId),
    enabled: Boolean(activeUserId),
  });

  useEffect(() => {
    setIsBalanceRevealed(false);
    isBalanceRevealedRef.current = false;

    const handleSync = () => {
      if (!activeUserId) return;
      void refetchBalance();
    };
    window.addEventListener('bexo_wallet_updated', handleSync);
    window.addEventListener('bexo_add_balance_updated', handleSync);
    window.addEventListener('bexo_orders_updated', handleSync);

    return () => {
      window.removeEventListener('bexo_wallet_updated', handleSync);
      window.removeEventListener('bexo_add_balance_updated', handleSync);
      window.removeEventListener('bexo_orders_updated', handleSync);
    };
  }, [activeUserId, refetchBalance]);

  const handleLogout = async () => {
    try {
      setShowLogoutModal(false);
      await signOut();
    } catch (e) {
      console.error('Error during logout:', e);
    }
    navigate('/login', { replace: true });
  };

  const handleBalanceClick = () => {
    if (!isBalanceRevealed) {
      setIsBalanceRevealed(true);
      isBalanceRevealedRef.current = true;
      if (activeUserId && (!isBalanceFetched || queryClient.getQueryState(balanceQueryKey)?.isInvalidated)) {
        void refetchBalance();
      }
      if (balanceTimerRef.current) clearTimeout(balanceTimerRef.current);
      balanceTimerRef.current = setTimeout(() => {
        setIsBalanceRevealed(false);
        isBalanceRevealedRef.current = false;
      }, 5000);
    } else {
      setIsBalanceRevealed(false);
      isBalanceRevealedRef.current = false;
      if (balanceTimerRef.current) clearTimeout(balanceTimerRef.current);
    }
  };

  useEffect(() => {
    return () => {
      if (balanceTimerRef.current) clearTimeout(balanceTimerRef.current);
    };
  }, []);

  return (
    <>
      <div className="header-stage">
        <header className="bexo-header">
          {/* Left Brand Cluster: Menu + BexoBd */}
          <div className="flex items-center gap-2 min-[360px]:gap-2.5 sm:gap-3.5 min-w-0">
            {/* 1. Mobile & Desktop Hamburger Menu */}
            <GlassButton
              className="menu !h-[34px] !w-[34px] !px-0 rounded-lg text-zinc-700 dark:text-zinc-200"
              type="button" 
              onClick={onMenuClick}
              aria-label="Menu"
              title="মেন্যু খুলুন"
              material="tinted"
              icon={<Menu className="!size-5" strokeWidth={1.8} />}
             tint={0.5}/>

            {/* 2. Brand: BexoBD & Tagline */}
            <Link to="/dashboard" className="brand notranslate" translate="no" title="BexoBD Dashboard">
              <div className="brand-name">
                <span className="red">Bexo</span>
                <span className="blue">BD</span>
              </div>
              <div
                className="tagline notranslate"
                translate="no"
                aria-label="Dropshipping &amp; Reselling"
              >
                <span className="tagline-text notranslate" translate="no" aria-hidden="true" />
              </div>
            </Link>
          </div>

          {/* Right Action Cluster: Balance Button + Notification Bell + Profile */}
          <div className="flex items-center gap-1.5 min-[360px]:gap-2 sm:gap-2.5 shrink-0">
            {/* 3. Balance Button with Exact SVG Wallet Icon & Reveal Functionality */}
            <GlassButton
              className="balance"
              type="button"
              onClick={handleBalanceClick}
              title={isBalanceRevealed ? "ব্যালেন্স লুকান" : "ব্যালেন্স দেখুন"}
              material="tinted"
             tint={0.5}>
              <svg 
                viewBox="0 0 64 64" 
                fill="none" 
                stroke="white" 
                strokeWidth="3.5" 
                strokeLinecap="round" 
                strokeLinejoin="round" 
                aria-hidden="true"
              >
                <rect x="7" y="13" width="43" height="40" rx="5" />
                <path d="M7 22h38M42 30h16v17H42a8.5 8.5 0 0 1 0-17Z" />
                <circle cx="46" cy="38.5" r="2" fill="white" stroke="none" />
                <path d="M13 13V9a4 4 0 0 1 4-4h28a5 5 0 0 1 5 5v3" />
              </svg>
              <span>
                {isBalanceRevealed
                  ? isBalanceLoading && !isBalanceFetched && walletBalance === 0
                    ? 'লোড হচ্ছে...'
                    : `৳ ${toBengaliNumber(walletBalance.toFixed(2))}`
                  : 'ব্যালেন্স দেখুন'}
              </span>
            </GlassButton>

            {/* 4. Notification Bell Button & Panel */}
            <NotificationBell />

            {/* 5. Profile with Gold Ring & Red Dot */}
            <GlassButton
              asChild
              size="sm"
              material="tinted"
              pull={false}
              className="profile !h-9 !w-9 !p-0 rounded-full"
             tint={0.5}>
              <Link
                to="/dashboard/settings/profile"
                aria-label="Profile"
                title="প্রোফাইল ও সেটিংস"
                className="profile !h-9 !w-9 !p-0 rounded-full"
              >
                <div className="profile-img-wrap w-full h-full rounded-full overflow-hidden flex items-center justify-center bg-white dark:bg-zinc-800">
                  <img
                    src={profile?.avatar_url || '/assets/aistudio/bexo_reference_avatar.png'}
                    alt={profile?.personal_name || 'Profile'}
                    className="w-full h-full rounded-full object-cover object-center"
                    referrerPolicy="no-referrer"
                    loading="eager"
                    onError={(e) => {
                      const target = e.target as HTMLImageElement;
                      if (!target.src.includes('bexo_reference_avatar.png')) {
                        target.src = '/assets/aistudio/bexo_reference_avatar.png';
                      }
                    }}
                  />
                </div>
                <span className="dot"></span>
              </Link>
            </GlassButton>
          </div>
        </header>

      </div>

      {/* Logout Confirmation Modal */}
      <GlassDialog open={showLogoutModal} onOpenChange={setShowLogoutModal}>
        <GlassDialogContent className="max-w-sm">
          <GlassDialogIcon className="bg-red-500/10 text-red-600 dark:text-red-400">
            <LogOut className="h-5 w-5" strokeWidth={1.5} />
          </GlassDialogIcon>
          <GlassDialogTitle>লগআউট নিশ্চিত করুন</GlassDialogTitle>
          <GlassDialogDescription>আপনি কি লগআউট করতে চান?</GlassDialogDescription>
          <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
            লগআউট করলে বর্তমান সেশন বন্ধ হবে এবং পুনরায় অ্যাকাউন্ট ব্যবহার করতে লগইন করতে হবে।
          </p>
          <GlassDialogFooter>
            <GlassDialogClose
              variant="quiet"
              onClick={() => setShowLogoutModal(false)}
              className="rounded-xl"
            >
              বাতিল (Cancel)
            </GlassDialogClose>
            <GlassButton
              type="button"
              onClick={handleLogout}
              size="sm"
              material="tinted"
              className="rounded-xl bg-red-600 text-white hover:bg-red-700"
             tint={0.5}>
              হ্যাঁ, লগআউট
            </GlassButton>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>
    </>
  );
}
