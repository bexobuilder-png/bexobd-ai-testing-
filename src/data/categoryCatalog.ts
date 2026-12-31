export interface SubCategoryItem {
  id: string;
  name: string;
  slug: string;
  count: number;
  countBn: string;
  image: string;
  categoryId: string;
  categoryName: string;
  sortOrder?: number;
  isActive?: boolean;
}

export interface MainCategorySection {
  id: string;
  name: string;
  nameBn: string;
  totalCount: number;
  totalCountBn: string;
  subcategories: SubCategoryItem[];
  sortOrder?: number;
  isActive?: boolean;
}

export interface CatalogProduct {
  id: string;
  name: string;
  code: string;
  categoryId: string;
  subcategoryId: string;
  subcategoryName: string;
  categoryName: string;
  reseller_price: number;
  regular_price: number;
  stock_status: 'in_stock' | 'low_stock' | 'out_of_stock';
  stock_count: number;
  image_url: string;
  gallery: string[];
  description: string;
  sizes?: string[];
  colors?: string[];
  delivery_inside: number;
  delivery_outside: number;
  is_admin_uploaded?: boolean;
  is_new_post?: boolean;
  is_boosting?: boolean;
  is_top_selling?: boolean;
  is_verified?: boolean;
  unit?: string;
  rating?: number;
  sales_count?: number;
  sort_order?: number;
  created_at: string;
  post_key?: string;
  post_group_key?: string | null;
  images?: string[];
  member_products?: Array<{
    id: string;
    name: string;
    code?: string;
    image_url: string;
    reseller_price?: number;
    regular_price?: number;
  }>;
}

import { DEFAULT_MAIN_CATEGORIES } from './defaultCategoriesData';
export { DEFAULT_MAIN_CATEGORIES };

export const MAIN_CATEGORIES: MainCategorySection[] = DEFAULT_MAIN_CATEGORIES;

// Initial seeded products for each category
export const INITIAL_PRODUCTS: CatalogProduct[] = [];
// Local storage key for persistent admin-uploaded products
const STORAGE_KEY = 'dropship_admin_uploaded_products';
export function getAdminProducts(): CatalogProduct[] {
  try {
    const data = localStorage.getItem(STORAGE_KEY);
    if (data) {
      return JSON.parse(data);
    }
  } catch (e) {
    console.error('Failed to load admin products:', e);
  }
  return [];
}

export function saveAdminProduct(newProduct: CatalogProduct): CatalogProduct[] {
  const current = getAdminProducts();
  const updated = [newProduct, ...current];
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch (e) {
    console.error('Failed to save product to local storage:', e);
  }
  return updated;
}

export function getAllCatalogProducts(): CatalogProduct[] {
  const adminProducts = getAdminProducts();
  return [...adminProducts, ...INITIAL_PRODUCTS];
}

// Convert English number string/number to Bengali safely
export function toBengaliNumber(num: number | string | null | undefined): string {
  if (num === null || num === undefined || (typeof num === 'number' && isNaN(num))) {
    return '০';
  }
  const str = num.toString().trim();
  if (str === 'NaN' || str === '' || str === 'undefined' || str === 'null') {
    return '০';
  }
  const bnDigits = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  return str
    .split('')
    .map((char) => {
      const parsed = parseInt(char, 10);
      return !isNaN(parsed) ? bnDigits[parsed] : char;
    })
    .join('');
}

// Get only the real uploaded products (from Supabase or Admin)
export function getUploadedProductsOnly(): CatalogProduct[] {
  const adminProducts = getAdminProducts();
  return [...adminProducts];
}

