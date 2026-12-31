import { useEffect, useLayoutEffect, type CSSProperties } from 'react';
import { useLocation } from 'react-router-dom';

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

/**
 * BOL-style global IntersectionObserver manager for `.reveal` elements.
 * - Synchronously reveals above-the-fold `.reveal` elements before paint (zero fade-in flash)
 * - Observes below-the-fold `.reveal:not(.visible)` across route changes and dynamic renders
 * - Immediately reveals all `.reveal` elements when `prefers-reduced-motion: reduce` is active
 */
export default function ScrollRevealObserver() {
  const location = useLocation();

  useIsomorphicLayoutEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    const prefersReducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const revealAllImmediately = () => {
      document.querySelectorAll('.reveal:not(.visible)').forEach((el) => {
        el.classList.add('visible');
      });
    };

    if (prefersReducedMotion || typeof IntersectionObserver === 'undefined') {
      revealAllImmediately();
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('visible');
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.12, rootMargin: '0px 0px -24px 0px' }
    );

    const observePending = () => {
      document.querySelectorAll('.reveal:not(.visible)').forEach((el) => {
        const rect = el.getBoundingClientRect();
        const inInitialViewport =
          rect.top < window.innerHeight * 0.98 && rect.bottom > 0;
        if (inInitialViewport) {
          el.classList.add('visible');
          observer.unobserve(el);
        } else {
          observer.observe(el);
        }
      });
    };

    // Synchronously reveal above-the-fold elements before browser paint
    observePending();
    const rafId = window.requestAnimationFrame(() => {
      observePending();
    });

    // Also watch dynamically loaded cards/sections (e.g. Supabase catalog fetch)
    const mutationObserver = new MutationObserver(() => {
      observePending();
    });

    const rootEl = document.getElementById('root') || document.body;
    mutationObserver.observe(rootEl, {
      childList: true,
      subtree: true,
    });

    return () => {
      window.cancelAnimationFrame(rafId);
      mutationObserver.disconnect();
      observer.disconnect();
    };
  }, [location.pathname, location.search]);

  return null;
}

export function getRevealStaggerDelay(index: number, columns = 4): CSSProperties {
  const delaySeconds = ((index % Math.max(1, columns)) * 0.1).toFixed(1);
  return { transitionDelay: `${delaySeconds}s` };
}
