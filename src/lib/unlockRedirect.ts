const POST_AUTH_REDIRECT_KEY = 'bexo_post_auth_redirect';

export function isSafeDashboardRedirect(raw: string | null | undefined): raw is string {
  if (!raw || typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/dashboard')) return false;
  if (trimmed.startsWith('//') || trimmed.includes('\n') || trimmed.includes('\r')) return false;
  return true;
}

export function savePendingUnlockRedirect(path: string | null | undefined): void {
  if (typeof window === 'undefined' || !isSafeDashboardRedirect(path)) return;
  try {
    sessionStorage.setItem(POST_AUTH_REDIRECT_KEY, path);
  } catch {
    // ignore storage errors
  }
}

export function readPendingUnlockRedirect(search?: string): string | null {
  try {
    const query = search ?? (typeof window !== 'undefined' ? window.location.search : '');
    if (query) {
      const param = new URLSearchParams(query).get('redirect');
      if (isSafeDashboardRedirect(param)) {
        return param;
      }
    }
  } catch {
    // ignore URL parse errors
  }

  if (typeof window !== 'undefined') {
    try {
      const stored = sessionStorage.getItem(POST_AUTH_REDIRECT_KEY);
      if (isSafeDashboardRedirect(stored)) {
        return stored;
      }
    } catch {
      // ignore storage errors
    }
  }
  return null;
}

export function clearPendingUnlockRedirect(): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.removeItem(POST_AUTH_REDIRECT_KEY);
  } catch {
    // ignore storage errors
  }
}

export function buildAuthPathWithUnlockRedirect(
  basePath: '/login' | '/register',
  dashboardRedirect?: string | null,
  fromLockedProduct = true
): string {
  const params = new URLSearchParams();
  if (fromLockedProduct) {
    params.set('from', 'locked_product');
  }
  if (isSafeDashboardRedirect(dashboardRedirect)) {
    params.set('redirect', dashboardRedirect);
  }
  const qs = params.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}
