import React, { Component, ErrorInfo, ReactNode } from 'react';
import RetroTvStatus from './RetroTvStatus';
import { GlassButton } from '@/components/liquid-glass';

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('ErrorBoundary caught an error:', error, errorInfo);
  }

  public handleReset = async () => {
    this.setState({ hasError: false, error: null });
    try {
      sessionStorage.removeItem('bexo_chunk_reload_state');
      sessionStorage.removeItem('bexo_chunk_reload_route_snapshot');
      sessionStorage.removeItem('bexo_chunk_reload_attempted');
      sessionStorage.removeItem('bexo_vite_preload_retry');
      if (typeof window.name === 'string' && window.name.startsWith('__bexo_chunk_reload__:')) {
        window.name = '';
      }
      await fetch(window.location.href, {
        cache: 'no-store',
        credentials: 'same-origin',
        headers: {
          Accept: 'text/html',
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          Pragma: 'no-cache',
        },
      }).catch(() => {});
    } catch {}
    window.location.reload();
  };

  public render() {
    if (this.state.hasError) {
      if (this.props.fallback) return <>{this.props.fallback}</>;

      const message = this.state.error?.message || String(this.state.error || '');
      const isChunkError =
        /chunkloaderror|loading (?:css )?chunk|failed to fetch dynamically imported module|importing a module script failed|error loading dynamically imported module|expected a javascript module script|unable to preload css/i.test(
          message
        );
      const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;

      return (
        <div className="min-h-screen bg-[#fafaf9] dark:bg-[#09090b] flex items-center justify-center p-4">
          <div className="max-w-lg w-full text-center flex flex-col items-center">
            {isOffline ? (
              <div className="mb-4">
                <RetroTvStatus mode="offline" screenText="OFFLINE" backdropText="OFF" showControls={false} />
              </div>
            ) : (
              <div className="w-16 h-16 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 text-rose-600 dark:text-rose-400 rounded-xl flex items-center justify-center mx-auto mb-4">
                <svg className="w-8 h-8" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                </svg>
              </div>
            )}
            <h2 className="text-xl sm:text-2xl font-bold text-zinc-900 dark:text-white mb-2">
              {isOffline
                ? 'ইন্টারনেট সংযোগ বিচ্ছিন্ন হয়েছে'
                : isChunkError
                ? 'নতুন আপডেট পাওয়া গেছে'
                : 'কিছু একটা সাময়িক সমস্যা হয়েছে'}
            </h2>
            <p className="text-sm text-zinc-600 dark:text-zinc-400 mb-6 max-w-md">
              {isOffline
                ? 'আপনার ডিভাইসটি এখন অফলাইনে আছে। ইন্টারনেট সংযোগ চালু করে আবার চেষ্টা করুন।'
                : isChunkError
                ? 'সিস্টেমে নতুন আপডেট যুক্ত হয়েছে। অনুগ্রহ করে পেজটি রিলোড করুন।'
                : 'পেজটি লোড করার সময় একটি ত্রুটি ধরা পড়েছে। অনুগ্রহ করে পুনরায় লোড করুন।'}
            </p>
            <div className="flex flex-col sm:flex-row gap-2.5 w-full max-w-sm">
              <GlassButton
                type="button"
                onClick={this.handleReset}
                className="flex-1 min-h-[44px] bg-[#c2410c] hover:bg-[#9a3412] text-white font-semibold py-2.5 px-4 rounded-[10px] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c] focus-visible:ring-offset-2"
               size="lg" material="tinted" tint={0.5}>
                পুনরায় লোড করুন
              </GlassButton>
              <a
                href="/"
                className="flex-1 min-h-[44px] inline-flex items-center justify-center bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-800 dark:text-zinc-200 font-semibold py-2.5 px-4 rounded-[10px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#104b98]"
              >
                হোম পাতায় যান
              </a>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
