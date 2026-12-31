/**
 * Authentication and Admin Authorization Utilities
 * Connects with Supabase database profiles and auth metadata.
 */

export type UserRole = 'reseller' | 'sub_admin' | 'admin';

export const ADMIN_PRIMARY_EMAIL = 'bexobuilder@gmail.com';
export const ADMIN_EMAILS = ['bexobuilder@gmail.com', 'bexobd@gmail.com'];

export const isAuthorizedAdminEmail = (email?: string): boolean => {
  if (!email) return false;
  const clean = email.toLowerCase().trim();
  return ADMIN_EMAILS.includes(clean);
};

export const normalizeUserRole = (role?: string | null): UserRole => {
  const clean = String(role || '').toLowerCase().trim();
  if (clean === 'admin' || clean === 'administrator') return 'admin';
  if (clean === 'sub_admin' || clean === 'subadmin' || clean === 'sub-admin') return 'sub_admin';
  return 'reseller';
};

export const isSubAdminRole = (role?: string | null): boolean => {
  return normalizeUserRole(role) === 'sub_admin';
};

/**
 * Checks whether a given user and profile has main super-admin privileges.
 */
export const checkIsAdmin = (user: any, profile?: any): boolean => {
  const userEmail = String(user?.email || '').toLowerCase().trim();
  const profileEmail = String(profile?.email || '').toLowerCase().trim();

  if (isAuthorizedAdminEmail(userEmail) || isAuthorizedAdminEmail(profileEmail)) {
    if (userEmail && !isAuthorizedAdminEmail(userEmail)) {
      return false;
    }
    return true;
  }

  if (profile?.role === 'admin' && (isAuthorizedAdminEmail(userEmail) || isAuthorizedAdminEmail(profileEmail))) {
    return true;
  }

  return false;
};

/**
 * Checks whether a given user and profile has Sub Admin privileges.
 * Excludes main super admins and inactive/banned accounts.
 */
export const checkIsSubAdmin = (user: any, profile?: any): boolean => {
  if (!user || !profile) return false;
  if (checkIsAdmin(user, profile)) return false;
  const status = String(profile?.account_status || 'active').toLowerCase().trim();
  if (status === 'suspended' || status === 'banned') return false;
  return isSubAdminRole(profile?.role);
};

/**
 * Checks whether a user can access shared admin/sub-admin resources.
 */
export const checkIsAdminOrSubAdmin = (user: any, profile?: any): boolean => {
  return checkIsAdmin(user, profile) || checkIsSubAdmin(user, profile);
};

/**
 * Resolves the landing panel route for an authenticated account.
 */
export const getDefaultPanelRoute = (user: any, profile?: any): '/admin' | '/sub-admin' | '/dashboard' => {
  if (checkIsAdmin(user, profile)) return '/admin';
  if (checkIsSubAdmin(user, profile)) return '/sub-admin';
  return '/dashboard';
};

