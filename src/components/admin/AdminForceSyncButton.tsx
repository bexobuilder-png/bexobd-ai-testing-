import React, { useState, useRef, useEffect } from 'react';
import { RefreshCw, CheckCircle2, Zap } from 'lucide-react';
import { invalidateGlobalAppConfigCache } from '../../lib/syncLogService';
import { GlassButton } from '../liquid-glass';

interface AdminForceSyncButtonProps {
  actorEmail?: string | null;
  onSyncSuccess?: (newVersion: number, updatedAt?: string) => void;
  onSyncError?: (errorMessage: string) => void;
}

export default function AdminForceSyncButton({
  actorEmail,
  onSyncSuccess,
  onSyncError,
}: AdminForceSyncButtonProps) {
  const [isSyncing, setIsSyncing] = useState(false);
  const [justSynced, setJustSynced] = useState(false);
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
    };
  }, []);

  const handleForceSync = async () => {
    if (isSyncing) return;
    setIsSyncing(true);
    setJustSynced(false);

    try {
      const result = await invalidateGlobalAppConfigCache(actorEmail);

      if (result.success) {
        setJustSynced(true);
        if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
        resetTimerRef.current = setTimeout(() => {
          setJustSynced(false);
        }, 2200);

        if (typeof result.cacheVersion === 'number') {
          onSyncSuccess?.(result.cacheVersion, result.updatedAt);
        }
      } else {
        onSyncError?.(result.error || 'Force Sync সম্পন্ন করা যায়নি');
      }
    } catch (err: any) {
      onSyncError?.(err?.message || 'Force Sync করার সময় সমস্যা হয়েছে');
    } finally {
      setIsSyncing(false);
    }
  };

  return (
    <GlassButton
      type="button"
      onClick={handleForceSync}
      disabled={isSyncing}
      aria-busy={isSyncing}
      aria-label="Force Sync Global Cache"
      title="সকল কানেক্টেড ডিভাইসের ক্যাশ ইনভ্যালিডেট করে সাথে সাথে নতুন ডেটা লোড করুন"
      size="sm"
      material="tinted"
      pull={false}
      className={`!h-9 rounded-[8px] text-xs font-semibold ${
        justSynced
          ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
          : 'bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border-zinc-200 dark:border-zinc-800 hover:border-[#c2410c]/50'
      }`}
     tint={0.5}>
      {isSyncing ? (
        <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#c2410c] shrink-0" strokeWidth={1.5} />
      ) : justSynced ? (
        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" strokeWidth={1.5} />
      ) : (
        <Zap className="w-3.5 h-3.5 text-[#c2410c] dark:text-orange-400 shrink-0" strokeWidth={1.5} />
      )}
      <span className="hidden sm:inline whitespace-nowrap">
        {isSyncing ? 'সিঙ্ক হচ্ছে...' : justSynced ? 'সিঙ্ক সম্পন্ন' : 'Force Sync'}
      </span>
    </GlassButton>
  );
}
