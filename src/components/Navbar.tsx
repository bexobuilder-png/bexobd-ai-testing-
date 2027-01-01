import { Link, useLocation } from 'react-router-dom';
import { Menu, X, LayoutDashboard, Loader2 } from 'lucide-react';
import { memo, useState } from 'react';
import { GlassButton } from '@/components/liquid-glass';
import ThemeToggle from './ThemeToggle';
import { useAuth } from '../contexts/AuthContext';
import Icon from './ui/Icon';

interface NavbarProps {
  isLoading?: boolean;
}

function NavbarInner({ isLoading = false }: NavbarProps) {
  const [isOpen, setIsOpen] = useState(false);
  const location = useLocation();
  const { session, profile } = useAuth();

  const navLinks = [
    { name: 'হোম', path: '/', icon: 'home' as const },
    { name: 'আমাদের সম্পর্কে', path: '/about', icon: 'about' as const },
    { name: 'পণ্যসমূহ', path: '/products', icon: 'products' as const },
    { name: 'সার্ভিস', path: '/services', icon: 'services' as const },
    { name: 'যোগাযোগ', path: '/contact', icon: 'phone' as const },
  ];

  const isActive = (path: string) => {
    if (path === '/') {
      return location.pathname === '/';
    }
    return location.pathname.startsWith(path);
  };

  return (
    <header className="sticky top-0 w-full bg-white dark:bg-[#09090b] border-b border-zinc-200 dark:border-zinc-800 z-50">
      <nav aria-label="প্রধান নেভিগেশন" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
        <div className="flex justify-between h-[72px] items-center gap-3">
          {/* Logo + Fixed-Width Header Loading Indicator (Zero CLS) */}
          <div className="flex items-center gap-2 shrink-0">
            <Link
              to="/"
              className="flex items-center gap-2.5 group min-h-[44px] rounded-[10px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c]"
            >
              <img
                src="/assets/aistudio/bexo_logo_exact.png"
                width={40}
                height={40}
                onError={(e) => {
                  const img = e.currentTarget as HTMLImageElement;
                  if (!img.dataset.fallbackDone) {
                    img.dataset.fallbackDone = '1';
                    img.src = '/favicon-192x192.png';
                  }
                }}
                alt="BexoBD Dropshipping Logo"
                className="w-10 h-10 rounded-[10px] object-contain bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-1"
              />
              <div className="flex flex-col leading-tight">
                <span className="font-bold text-xl sm:text-[22px] tracking-tight text-zinc-900 dark:text-white">
                  <span className="text-[#c8161d]">Bexo</span>
                  <span className="text-[#104b98] dark:text-[#60a5fa]">BD</span>
                </span>
                <span className="text-[10.5px] text-zinc-500 dark:text-zinc-400 font-medium tracking-normal">
                  Dropshipping
                </span>
              </div>
            </Link>

            <div className="w-6 h-6 flex items-center justify-center shrink-0">
              {isLoading && (
                <span
                  role="status"
                  aria-label="তথ্য লোড হচ্ছে"
                  className="inline-flex items-center justify-center"
                >
                  <Loader2 className="w-4 h-4 animate-spin text-[#c2410c] dark:text-orange-400" aria-hidden="true" />
                </span>
              )}
            </div>
          </div>

          {/* Desktop Navigation Links */}
          <div className="hidden lg:flex items-center space-x-5 xl:space-x-7">
            {navLinks.map((link) => {
              const active = isActive(link.path);
              return (
                <GlassButton
                  key={link.path}
                  asChild
                  size="md"
                  material="tinted"
                  className={`${
                    active
                      ? 'bg-orange-50/80 dark:bg-orange-950/45 text-[#c2410c] dark:text-orange-300'
                      : 'bg-white/45 dark:bg-white/5 text-zinc-700 dark:text-zinc-300 hover:text-[#c2410c] dark:hover:text-orange-400'
                  }`}
                 tint={0.5}>
                  <Link
                    to={link.path}
                    aria-current={active ? 'page' : undefined}
                    className="relative inline-flex items-center gap-1.5 rounded-lg px-3 font-medium text-sm xl:text-[15px] whitespace-nowrap shrink-0"
                  >
                    <Icon name={link.icon} size={16} className="shrink-0" />
                    <span>{link.name}</span>
                    {active && (
                      <span className="absolute bottom-1 left-3 right-3 h-0.5 bg-[#c2410c] dark:bg-orange-400 rounded-sm" />
                    )}
                  </Link>
                </GlassButton>
              );
            })}
          </div>

          {/* Action Buttons & Theme Switcher */}
          <div className="hidden md:flex items-center gap-2.5 shrink-0">
            <ThemeToggle variant="compact" />

            {session ? (
              <GlassButton
                asChild
                size="md"
                material="tinted"
                className="bg-[#c2410c] text-white"
               tint={0.5}>
                <Link
                  to={profile?.profile_completed ? '/dashboard' : '/complete-profile'}
                  className="inline-flex items-center gap-2 rounded-[10px] whitespace-nowrap shrink-0"
                >
                  {profile?.avatar_url ? (
                    <img
                      src={profile.avatar_url}
                      width={20}
                      height={20}
                      alt={profile.personal_name || 'User Profile'}
                      className="w-5 h-5 rounded-md object-cover"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <LayoutDashboard className="w-4 h-4 shrink-0" />
                  )}
                  <span>{profile?.profile_completed ? 'ড্যাশবোর্ড' : 'প্রোফাইল সম্পূর্ণ করুন'}</span>
                </Link>
              </GlassButton>
            ) : (
              <>
                <GlassButton
                  asChild
                  size="md"
                  material="tinted"
                  className="bg-white/60 dark:bg-zinc-900/60 text-zinc-800 dark:text-zinc-200"
                 tint={0.5}>
                  <Link to="/login" className="inline-flex items-center gap-1.5 rounded-[10px] whitespace-nowrap shrink-0">
                    <Icon name="user" size={16} />
                    <span>লগইন</span>
                  </Link>
                </GlassButton>
                <GlassButton
                  asChild
                  size="md"
                  material="tinted"
                  className="bg-[#c2410c] text-white"
                 tint={0.5}>
                  <Link to="/register" className="inline-flex items-center gap-1.5 rounded-[10px] whitespace-nowrap shrink-0">
                    <Icon name="user-plus" size={16} />
                    <span>রেজিস্ট্রেশন করুন</span>
                  </Link>
                </GlassButton>
              </>
            )}
          </div>

          {/* Mobile menu button */}
          <div className="lg:hidden flex items-center gap-2 shrink-0">
            <GlassButton
              type="button"
              onClick={() => setIsOpen(!isOpen)}
              aria-label={isOpen ? 'মেনু বন্ধ করুন' : 'মেনু খুলুন'}
              aria-expanded={isOpen}
              size="md"
              material="tinted"
              icon={isOpen ? <X /> : <Menu />}
              className="w-10 !px-0 bg-white/60 dark:bg-zinc-900/60 text-zinc-700 dark:text-zinc-300"
             tint={0.5}>
            </GlassButton>
          </div>
        </div>

        {/* Mobile Navigation Drawer */}
        {isOpen && (
          <div className="lg:hidden bg-white dark:bg-[#09090b] border-t border-zinc-200 dark:border-zinc-800 shadow-lg animate-fadeIn">
            <div className="px-2 pt-3 pb-5 space-y-1.5">
              {navLinks.map((link) => {
                const active = isActive(link.path);
                return (
                  <GlassButton
                    key={link.path}
                    asChild
                    size="lg"
                    material="tinted"
                    className={`w-full justify-start ${
                      active
                        ? 'bg-orange-50/80 dark:bg-orange-950/45 text-[#c2410c] dark:text-orange-300'
                        : 'bg-white/45 dark:bg-white/5 text-zinc-700 dark:text-zinc-300'
                    }`}
                   tint={0.5}>
                    <Link to={link.path} onClick={() => setIsOpen(false)} className="w-full justify-start rounded-[10px]">
                      <Icon name={link.icon} size={18} />
                      <span>{link.name}</span>
                    </Link>
                  </GlassButton>
                );
              })}

              <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800">
                {session ? (
                  <GlassButton
                    asChild
                    size="lg"
                    material="tinted"
                    className="w-full bg-[#c2410c] text-white"
                   tint={0.5}>
                    <Link
                      to={profile?.profile_completed ? '/dashboard' : '/complete-profile'}
                      onClick={() => setIsOpen(false)}
                      className="w-full rounded-[10px]"
                    >
                      <LayoutDashboard className="w-4 h-4" />
                      <span>{profile?.profile_completed ? 'ড্যাশবোর্ড' : 'প্রোফাইল সম্পূর্ণ করুন'}</span>
                    </Link>
                  </GlassButton>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    <GlassButton
                      asChild
                      size="lg"
                      material="tinted"
                      className="w-full bg-white/60 dark:bg-zinc-900/60 text-zinc-800 dark:text-zinc-200"
                     tint={0.5}>
                      <Link to="/login" onClick={() => setIsOpen(false)} className="w-full rounded-[10px]">
                        <Icon name="user" size={16} />
                        <span>লগইন</span>
                      </Link>
                    </GlassButton>
                    <GlassButton
                      asChild
                      size="lg"
                      material="tinted"
                      className="w-full bg-[#c2410c] text-white"
                     tint={0.5}>
                      <Link to="/register" onClick={() => setIsOpen(false)} className="w-full rounded-[10px]">
                        <Icon name="user-plus" size={16} />
                        <span>রেজিস্ট্রেশন করুন</span>
                      </Link>
                    </GlassButton>
                  </div>
                )}
              </div>
              <div className="flex justify-center pt-2">
                <ThemeToggle variant="switch" showLabel />
              </div>
            </div>
          </div>
        )}
      </nav>
    </header>
  );
}

const Navbar = memo(NavbarInner);
export default Navbar;
