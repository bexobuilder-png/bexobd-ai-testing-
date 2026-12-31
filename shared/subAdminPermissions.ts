export const SUB_ADMIN_PERMISSION_KEYS = [
  'manage_products',
  'bulk_import_products',
  'bulk_delete_products',
  'manage_category_groups',
  'view_orders',
  'view_users',
  'manage_support',
  'manage_ai_support',
] as const;

export type SubAdminPermissionKey = (typeof SUB_ADMIN_PERMISSION_KEYS)[number];

export type SubAdminPermissions = Record<SubAdminPermissionKey, boolean>;

export const SUB_ADMIN_PERMISSION_META: Record<
  SubAdminPermissionKey,
  { label: string; description: string }
> = {
  manage_products: {
    label: 'প্রোডাক্ট ম্যানেজমেন্ট',
    description: 'প্রোডাক্ট তালিকা দেখা, তৈরি, এডিট ও স্ট্যাটাস পরিবর্তন।',
  },
  bulk_import_products: {
    label: 'বাল্ক প্রোডাক্ট ইমপোর্ট',
    description: 'CSV/JSON বাল্ক ইমপোর্ট ও অসম্পূর্ণ জব রিজিউম।',
  },
  bulk_delete_products: {
    label: 'বাল্ক প্রোডাক্ট ডিলিট',
    description: 'একাধিক প্রোডাক্ট একসাথে ডিলিট করা।',
  },
  manage_category_groups: {
    label: 'ক্যাটাগরি গ্রুপ এডিট',
    description: 'গ্রুপ ক্যাটাগরি তৈরি ও আপডেট করার অনুমতি।',
  },
  view_orders: {
    label: 'অর্ডার ডিরেক্টরি ভিউ',
    description: 'অর্ডার তালিকা ও বিস্তারিত দেখা (Read-Only)।',
  },
  view_users: {
    label: 'ইউজার ডিরেক্টরি ভিউ',
    description: 'ইউজার তালিকা, প্রোফাইল ও রেফারেল দেখা (Read-Only)।',
  },
  manage_support: {
    label: 'সাপোর্ট টিকিট',
    description: 'সাপোর্ট টিকিট দেখা ও রিপ্লাই দেওয়া।',
  },
  manage_ai_support: {
    label: 'AI Support (লাইভ চ্যাট)',
    description: 'AI Support লাইভ চ্যাট সেশন দেখা ও উত্তর দেওয়া।',
  },
};

/**
 * Default permissions for active sub-admins when no explicit override row exists yet.
 * Full product management (single + bulk import/resume + bulk delete + category groups)
 * is enabled by default; main admin can toggle any key off per sub-admin.
 */
export const DEFAULT_SUB_ADMIN_PERMISSIONS: SubAdminPermissions = {
  manage_products: true,
  bulk_import_products: true,
  bulk_delete_products: true,
  manage_category_groups: true,
  view_orders: true,
  view_users: true,
  manage_support: true,
  manage_ai_support: true,
};

export const ALL_ADMIN_PERMISSIONS: SubAdminPermissions = {
  manage_products: true,
  bulk_import_products: true,
  bulk_delete_products: true,
  manage_category_groups: true,
  view_orders: true,
  view_users: true,
  manage_support: true,
  manage_ai_support: true,
};

export function normalizeSubAdminPermissions(raw: unknown): SubAdminPermissions {
  const base: SubAdminPermissions = { ...DEFAULT_SUB_ADMIN_PERMISSIONS };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return base;
  }
  const source = raw as Record<string, unknown>;
  for (const key of SUB_ADMIN_PERMISSION_KEYS) {
    if (typeof source[key] === 'boolean') {
      base[key] = source[key] as boolean;
    }
  }
  return base;
}

/**
 * Reads a row returned from public.sub_admin_permissions, supporting both the
 * Phase 4 JSONB schema (`{ permissions: { ... } }`) and flat boolean columns.
 */
export function extractSubAdminPermissionsRow(row: unknown): SubAdminPermissions {
  if (!row || typeof row !== 'object' || Array.isArray(row)) {
    return { ...DEFAULT_SUB_ADMIN_PERMISSIONS };
  }
  const obj = row as Record<string, unknown>;
  if (obj.permissions && typeof obj.permissions === 'object' && !Array.isArray(obj.permissions)) {
    return normalizeSubAdminPermissions(obj.permissions);
  }
  return normalizeSubAdminPermissions(obj);
}

export function sanitizeSubAdminPermissionsPatch(raw: unknown): SubAdminPermissions {
  const clean: SubAdminPermissions = { ...DEFAULT_SUB_ADMIN_PERMISSIONS };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return clean;
  }
  const source = raw as Record<string, unknown>;
  for (const key of SUB_ADMIN_PERMISSION_KEYS) {
    clean[key] = source[key] === true;
  }
  return clean;
}

export function hasSubAdminPermission(
  role: 'admin' | 'sub_admin' | 'reseller' | string | null | undefined,
  permissions: Partial<SubAdminPermissions> | null | undefined,
  permissionKey: SubAdminPermissionKey
): boolean {
  const normalizedRole = String(role || '').toLowerCase().trim();
  if (normalizedRole === 'admin' || normalizedRole === 'administrator') {
    return true;
  }
  if (normalizedRole !== 'sub_admin' && normalizedRole !== 'subadmin' && normalizedRole !== 'sub-admin') {
    return false;
  }
  const resolved = normalizeSubAdminPermissions(permissions);
  return resolved[permissionKey] === true;
}

/**
 * Returns whether a /sub-admin route path is allowed under the given permissions.
 */
export function isSubAdminRouteAllowed(
  pathname: string,
  permissions: Partial<SubAdminPermissions> | null | undefined
): boolean {
  const p = String(pathname || '').toLowerCase().split('?')[0];
  const resolved = normalizeSubAdminPermissions(permissions);
  if (p === '/sub-admin' || p === '/sub-admin/' || p === '/sub-admin/dashboard') return true;
  if (p.startsWith('/sub-admin/products')) return resolved.manage_products;
  if (p.startsWith('/sub-admin/sync')) return resolved.manage_products;
  if (p.startsWith('/sub-admin/orders')) return resolved.view_orders;
  if (p.startsWith('/sub-admin/users')) return resolved.view_users;
  if (p.startsWith('/sub-admin/support')) return resolved.manage_support;
  if (p.startsWith('/sub-admin/ai-support')) return resolved.manage_ai_support;
  if (p.startsWith('/sub-admin/help') || p.startsWith('/sub-admin/custom') || p.startsWith('/sub-admin/ai-agent')) {
    return true;
  }
  return false;
}
