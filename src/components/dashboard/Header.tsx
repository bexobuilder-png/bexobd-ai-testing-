import { useState, useEffect, useRef } from 'react';
import { LogOut } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../contexts/AuthContext';
import { useNavigate, Link } from 'react-router-dom';
import { walletLedgerService } from '../../lib/walletLedgerService';
import { QUERY_KEYS } from '../../lib/queryClient';
import { toBengaliNumber } from '../../data/categoryCatalog';
import NotificationBell from './NotificationBell';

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
            <button 
              className="menu" 
              type="button" 
              onClick={onMenuClick}
              aria-label="Menu"
              title="মেন্যু খুলুন"
            >
              <span></span>
              <span></span>
              <span></span>
            </button>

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
            <button 
              className="balance" 
              type="button"
              onClick={handleBalanceClick}
              title={isBalanceRevealed ? "ব্যালেন্স লুকান" : "ব্যালেন্স দেখুন"}
            >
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
            </button>

            {/* 4. Notification Bell Button & Panel */}
            <NotificationBell />

            {/* 5. Profile with Gold Ring & Red Dot */}
            <Link 
              to="/dashboard/settings/profile" 
              className="profile" 
              aria-label="Profile" 
              title="প্রোফাইল ও সেটিংস"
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
          </div>
        </header>

      </div>

      {/* Logout Confirmation Modal */}
      {showLogoutModal && (
        <div className="fixed inset-0 bg-black/50 z-[100] flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 rounded-2xl w-full max-w-sm p-6 shadow-xl">
            <div className="flex items-center gap-3 mb-3">
              <div className="w-10 h-10 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 rounded-xl flex items-center justify-center shrink-0">
                <LogOut className="w-5 h-5 text-red-600 dark:text-red-400" strokeWidth={1.5} />
              </div>
              <div>
                <h3 className="font-semibold text-base sm:text-lg text-zinc-900 dark:text-zinc-100">লগআউট নিশ্চিত করুন</h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">আপনি কি লগআউট করতে চান?</p>
              </div>
            </div>
            <p className="text-xs text-zinc-600 dark:text-zinc-400 mb-5 leading-relaxed">
              লগআউট করলে বর্তমান সেশন বন্ধ হবে এবং পুনরায় অ্যাকাউন্ট ব্যবহার করতে লগইন করতে হবে।
            </p>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setShowLogoutModal(false)}
                className="w-full py-2.5 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200 font-semibold rounded-[10px] text-xs cursor-pointer transition-colors"
              >
                বাতিল (Cancel)
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="w-full py-2.5 bg-red-600 hover:bg-red-700 text-white font-semibold rounded-[10px] text-xs cursor-pointer transition-colors"
              >
                হ্যাঁ, লগআউট
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
