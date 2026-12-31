import { Link, useLocation } from 'react-router-dom';
import { Menu, X, LayoutDashboard, Loader2 } from 'lucide-react';
import { memo, useState } from 'react';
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
                <Link
                  key={link.path}
                  to={link.path}
                  className={`inline-flex items-center min-h-[44px] px-1.5 font-medium text-sm xl:text-[15px] whitespace-nowrap shrink-0 transition-colors relative rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c] ${
                    active
                      ? 'text-[#c2410c] dark:text-orange-400 font-semibold'
                      : 'text-zinc-700 dark:text-zinc-300 hover:text-[#c2410c] dark:hover:text-orange-400'
                  }`}
                >
                  <Icon name={link.icon} size={16} className="mr-1.5 shrink-0" />
                  <span>{link.name}</span>
                  {active && (
                    <span className="absolute bottom-1.5 left-1.5 right-1.5 h-0.5 bg-[#c2410c] dark:bg-orange-400 rounded-sm" />
                  )}
                </Link>
              );
            })}
          </div>

          {/* Action Buttons & Theme Switcher */}
          <div className="hidden md:flex items-center gap-2.5 shrink-0">
            <ThemeToggle variant="compact" />

            {session ? (
              <Link
                to={profile?.profile_completed ? '/dashboard' : '/complete-profile'}
                className="inline-flex items-center gap-2 min-h-[42px] whitespace-nowrap shrink-0 bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold px-4.5 py-2 rounded-[10px] text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c]"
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
            ) : (
              <>
                <Link
                  to="/login"
                  className="inline-flex items-center gap-1.5 min-h-[42px] whitespace-nowrap shrink-0 border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 hover:border-zinc-400 text-zinc-800 dark:text-zinc-200 font-medium px-4 py-2 rounded-[10px] text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c]"
                >
                  <Icon name="user" size={16} />
                  <span>লগইন</span>
                </Link>
                <Link
                  to="/register"
                  className="inline-flex items-center gap-1.5 min-h-[42px] whitespace-nowrap shrink-0 bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold px-4.5 py-2 rounded-[10px] text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c]"
                >
                  <Icon name="user-plus" size={16} />
                  <span>রেজিস্ট্রেশন করুন</span>
                </Link>
              </>
            )}
          </div>

          {/* Mobile menu button */}
          <div className="lg:hidden flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setIsOpen(!isOpen)}
              className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-[10px] text-zinc-700 dark:text-zinc-300 hover:text-[#c2410c] dark:hover:text-orange-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c] p-1 transition-colors cursor-pointer"
              aria-label={isOpen ? 'মেনু বন্ধ করুন' : 'মেনু খুলুন'}
              aria-expanded={isOpen}
            >
              {isOpen ? <X className="h-6 w-6 stroke-[1.5]" /> : <Menu className="h-6 w-6 stroke-[1.5]" />}
            </button>
          </div>
        </div>

        {/* Mobile Navigation Drawer */}
        {isOpen && (
          <div className="lg:hidden bg-white dark:bg-[#09090b] border-t border-zinc-200 dark:border-zinc-800 shadow-lg animate-fadeIn">
            <div className="px-2 pt-3 pb-5 space-y-1.5">
              {navLinks.map((link) => {
                const active = isActive(link.path);
                return (
                  <Link
                    key={link.path}
                    to={link.path}
                    onClick={() => setIsOpen(false)}
                    className={`flex items-center gap-2 min-h-[44px] px-3 py-2 text-base font-medium rounded-[10px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c] ${
                      active
                        ? 'text-[#c2410c] dark:text-orange-400 bg-orange-50 dark:bg-zinc-900 font-semibold'
                        : 'text-zinc-700 dark:text-zinc-300 hover:text-[#c2410c] dark:hover:text-orange-400 hover:bg-zinc-50 dark:hover:bg-zinc-900'
                    }`}
                  >
                    <Icon name={link.icon} size={18} />
                    <span>{link.name}</span>
                  </Link>
                );
              })}

              <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800">
                {session ? (
                  <Link
                    to={profile?.profile_completed ? '/dashboard' : '/complete-profile'}
                    onClick={() => setIsOpen(false)}
                    className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 py-2.5 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] font-semibold text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c]"
                  >
                    <LayoutDashboard className="w-4 h-4" />
                    <span>{profile?.profile_completed ? 'ড্যাশবোর্ড' : 'প্রোফাইল সম্পূর্ণ করুন'}</span>
                  </Link>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    <Link
                      to="/login"
                      onClick={() => setIsOpen(false)}
                      className="w-full min-h-[44px] inline-flex items-center justify-center gap-1.5 py-2.5 border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-800 dark:text-zinc-200 rounded-[10px] font-medium text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c]"
                    >
                      <Icon name="user" size={16} />
                      <span>লগইন</span>
                    </Link>
                    <Link
                      to="/register"
                      onClick={() => setIsOpen(false)}
                      className="w-full min-h-[44px] inline-flex items-center justify-center gap-1.5 py-2.5 bg-[#c2410c] hover:bg-[#9a3412] text-white rounded-[10px] font-semibold text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c]"
                    >
                      <Icon name="user-plus" size={16} />
                      <span>রেজিস্ট্রেশন করুন</span>
                    </Link>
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
