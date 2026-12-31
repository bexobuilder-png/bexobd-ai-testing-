import { useEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';
import {
  getSavedScrollPosition,
  getStructuralRouteKey,
  saveScrollPosition,
} from '../lib/navigationUtils';

export default function ScrollToTop() {
  const { pathname, search } = useLocation();
  const navigationType = useNavigationType();
  const currentKey = `${pathname}${search}`;
  const currentStructuralKey = getStructuralRouteKey(pathname, search);
  const prevKeyRef = useRef(currentKey);
  const prevStructuralKeyRef = useRef(currentStructuralKey);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleScroll = () => {
      if (!pathname.startsWith('/dashboard')) {
        saveScrollPosition(currentKey, window.scrollY);
      }
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      handleScroll();
      window.removeEventListener('scroll', handleScroll);
    };
  }, [currentKey, pathname]);

  useEffect(() => {
    if (pathname.startsWith('/dashboard')) {
      prevKeyRef.current = currentKey;
      prevStructuralKeyRef.current = currentStructuralKey;
      return;
    }

    const isSameStructuralRoute = prevStructuralKeyRef.current === currentStructuralKey;
    prevKeyRef.current = currentKey;
    prevStructuralKeyRef.current = currentStructuralKey;

    if (navigationType === 'POP') {
      const savedY = getSavedScrollPosition(currentKey);
      if (savedY !== undefined) {
        const restore = () => window.scrollTo({ top: savedY, behavior: 'instant' as ScrollBehavior });
        requestAnimationFrame(restore);
        const t1 = window.setTimeout(restore, 80);
        const t2 = window.setTimeout(restore, 220);
        return () => {
          window.clearTimeout(t1);
          window.clearTimeout(t2);
        };
      }
      return;
    }

    if (!isSameStructuralRoute) {
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    }
  }, [currentKey, currentStructuralKey, navigationType, pathname]);

  return null;
}

