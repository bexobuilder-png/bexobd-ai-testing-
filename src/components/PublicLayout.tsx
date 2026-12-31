import React, { createContext, Suspense, useCallback, useContext, useEffect, useId, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import Navbar from './Navbar';
import Footer from './Footer';

interface PublicLayoutContextValue {
  inPublicLayout: boolean;
  setRouteLoading: (key: string, loading: boolean) => void;
}

const PublicLayoutContext = createContext<PublicLayoutContextValue>({
  inPublicLayout: false,
  setRouteLoading: () => {},
});

export function useInPublicLayout(): boolean {
  return useContext(PublicLayoutContext).inPublicLayout;
}

export function useSetPublicRouteLoading(loading: boolean): void {
  const { inPublicLayout, setRouteLoading } = useContext(PublicLayoutContext);
  const key = useId();

  useEffect(() => {
    if (!inPublicLayout) return;
    setRouteLoading(key, loading);
    return () => {
      setRouteLoading(key, false);
    };
  }, [inPublicLayout, key, loading, setRouteLoading]);
}

export default function PublicLayout() {
  const location = useLocation();
  const [loadingKeys, setLoadingKeys] = useState<Record<string, boolean>>({});

  const setRouteLoading = useCallback((key: string, loading: boolean) => {
    setLoadingKeys((prev) => {
      const current = Boolean(prev[key]);
      if (current === loading) return prev;
      if (!loading) {
        const next = { ...prev };
        delete next[key];
        return next;
      }
      return { ...prev, [key]: true };
    });
  }, []);

  const isLoading = Object.keys(loadingKeys).length > 0;

  return (
    <PublicLayoutContext.Provider value={{ inPublicLayout: true, setRouteLoading }}>
      <div className="min-h-screen flex flex-col bg-[#fafaf9] dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100">
        <Navbar isLoading={isLoading} />
        <main className="flex-grow w-full pb-24 lg:pb-0">
          <Suspense
            key={location.pathname}
            fallback={
              <div className="min-h-[60vh] flex items-center justify-center px-4">
                <div className="flex flex-col items-center gap-3 text-zinc-600 dark:text-zinc-300">
                  <div className="w-8 h-8 border-2 border-[#c2410c] border-t-transparent rounded-full animate-spin" />
                  <span className="text-xs font-medium">লোড হচ্ছে...</span>
                </div>
              </div>
            }
          >
            <Outlet key={location.pathname} />
          </Suspense>
        </main>
        <Footer />
      </div>
    </PublicLayoutContext.Provider>
  );
}
