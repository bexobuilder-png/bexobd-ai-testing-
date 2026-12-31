import type { NavigateFunction } from 'react-router-dom';

const MAX_SCROLL_ENTRIES = 100;
const scrollPositions = new Map<string, number>();

export function saveScrollPosition(key: string, position: number): void {
  if (!key) return;
  if (scrollPositions.has(key)) {
    scrollPositions.delete(key);
  } else if (scrollPositions.size >= MAX_SCROLL_ENTRIES) {
    const oldestKey = scrollPositions.keys().next().value;
    if (oldestKey !== undefined) {
      scrollPositions.delete(oldestKey);
    }
  }
  scrollPositions.set(key, Math.max(0, position));
}

export function getSavedScrollPosition(key: string): number | undefined {
  return scrollPositions.get(key);
}

export function safeNavigateBack(navigate: NavigateFunction, fallbackPath: string): void {
  const historyIdx =
    typeof window !== 'undefined' && window.history.state && typeof window.history.state.idx === 'number'
      ? window.history.state.idx
      : 0;

  if (historyIdx > 0) {
    navigate(-1);
  } else {
    navigate(fallbackPath, { replace: true });
  }
}

const STRUCTURAL_PARAM_KEYS = [
  'filter',
  'category',
  'cat',
  'sub',
  'tab',
  'view',
  'page',
  'openInvoice',
  'ticket',
  'order',
  'payout',
  'type',
];

export function getStructuralRouteKey(pathname: string, search: string): string {
  const params = new URLSearchParams(search);
  const kept = new URLSearchParams();
  for (const key of STRUCTURAL_PARAM_KEYS) {
    const val = params.get(key);
    if (val !== null && val !== '') {
      kept.set(key, val);
    }
  }
  const serialized = kept.toString();
  return serialized ? `${pathname}?${serialized}` : pathname;
}
