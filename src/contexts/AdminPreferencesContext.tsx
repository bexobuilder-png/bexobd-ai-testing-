import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { useAuth } from './AuthContext';
import { checkIsAdmin } from '../lib/authUtils';
import {
  getPushPermissionState,
  subscribeToWebPush,
  syncWebPushSubscription,
  ensureServiceWorkerReady,
} from '../lib/webPushService';

export interface AdminPreferences {
  notificationPermission: NotificationPermission;
  isAudioBlocked: boolean;
  isNotificationDenied: boolean;
  requestNotificationPermission: () => Promise<boolean>;
  unlockAudio: () => void;
  playBeep: () => void;
  sendDesktopNotification: (title: string, body: string, link?: string) => void;
}

const AdminPreferencesContext = createContext<AdminPreferences | null>(null);

export const AdminPreferencesProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, profile } = useAuth();
  const audioContextRef = useRef<AudioContext | null>(null);

  const [notificationPermission, setNotificationPermission] = useState<NotificationPermission>(() => {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      return Notification.permission;
    }
    return 'default';
  });

  const [isAudioBlocked, setIsAudioBlocked] = useState<boolean>(false);

  const getOrCreateAudioContext = () => {
    if (!audioContextRef.current && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioCtx) {
        audioContextRef.current = new AudioCtx();
      }
    }
    return audioContextRef.current;
  };

  const unlockAudio = () => {
    const ctx = getOrCreateAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx
        .resume()
        .then(() => {
          setIsAudioBlocked(false);
        })
        .catch(() => {
          setIsAudioBlocked(true);
        });
    } else {
      setIsAudioBlocked(false);
    }
  };

  // Register user gesture listeners to unlock Web Audio API context
  useEffect(() => {
    const handleUserGesture = () => {
      unlockAudio();
    };

    window.addEventListener('pointerdown', handleUserGesture, { capture: true });
    window.addEventListener('keydown', handleUserGesture, { capture: true });

    return () => {
      window.removeEventListener('pointerdown', handleUserGesture, { capture: true });
      window.removeEventListener('keydown', handleUserGesture, { capture: true });
    };
  }, []);

  // Register Service Worker & keep Admin Web Push subscription synced
  useEffect(() => {
    void ensureServiceWorkerReady();
    if (user?.id && checkIsAdmin(user, profile) && getPushPermissionState() === 'granted') {
      void syncWebPushSubscription(user.id, true).then((res) => {
        console.info('[BexoBD push] admin prefs sync:', res);
      });
    }
  }, [user, profile]);

  const requestNotificationPermission = async (): Promise<boolean> => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      return false;
    }

    try {
      if (user?.id) {
        const res = await subscribeToWebPush(user.id, true);
        if (res.permission !== 'unsupported') {
          setNotificationPermission(res.permission);
        }
        if (res.permission === 'granted') {
          sendDesktopNotification('BexoBD Admin', 'অ্যাডমিন পুশ নোটিফিকেশন সফলভাবে চালু হয়েছে', '/admin');
          return true;
        }
        return false;
      }

      const perm = await Notification.requestPermission();
      setNotificationPermission(perm);
      return perm === 'granted';
    } catch (err) {
      console.error('Notification request error:', err);
      return false;
    }
  };

  const playBeep = () => {
    try {
      const ctx = getOrCreateAudioContext();
      if (!ctx) return;
      if (ctx.state === 'suspended') {
        setIsAudioBlocked(true);
        return;
      }

      setIsAudioBlocked(false);
      const now = ctx.currentTime;

      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const gain = ctx.createGain();

      osc1.type = 'sine';
      osc2.type = 'sine';

      osc1.frequency.setValueAtTime(587.33, now); // D5
      osc2.frequency.setValueAtTime(880, now + 0.1); // A5

      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);

      osc1.connect(gain);
      osc2.connect(gain);
      gain.connect(ctx.destination);

      osc1.start(now);
      osc1.stop(now + 0.12);

      osc2.start(now + 0.1);
      osc2.stop(now + 0.35);
    } catch (e) {
      console.warn('Synthesized audio error:', e);
    }
  };

  const sendDesktopNotification = (title: string, body: string, link = '/admin') => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    if (Notification.permission !== 'granted') return;

    try {
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.ready
          .then((reg) => {
            return reg.showNotification(title, {
              body,
              icon: '/favicon-192x192.png',
              badge: '/favicon-48x48.png',
              data: { url: link },
            });
          })
          .catch(() => {
            new Notification(title, {
              body,
              icon: '/favicon-192x192.png',
            });
          });
      } else {
        new Notification(title, {
          body,
          icon: '/favicon-192x192.png',
        });
      }
    } catch (e) {
      console.warn('Desktop notification error:', e);
    }
  };

  return (
    <AdminPreferencesContext.Provider
      value={{
        notificationPermission,
        isAudioBlocked,
        isNotificationDenied: notificationPermission === 'denied',
        requestNotificationPermission,
        unlockAudio,
        playBeep,
        sendDesktopNotification,
      }}
    >
      {children}
    </AdminPreferencesContext.Provider>
  );
};

export const useAdminPreferences = () => {
  const ctx = useContext(AdminPreferencesContext);
  if (!ctx) {
    throw new Error('useAdminPreferences must be used within an AdminPreferencesProvider');
  }
  return ctx;
};
