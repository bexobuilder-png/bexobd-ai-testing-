export interface Banner {
  id: string;
  title: string;
  description?: string;
  image_url: string;
  link?: string;
  sort_order: number;
  is_active: boolean;
  start_at?: string;
  end_at?: string;
  created_at: string;
  updated_at: string;
}

export interface Notice {
  id: string;
  title: string;
  content: string;
  priority: 'high' | 'normal' | 'low';
  is_active: boolean;
  start_at?: string;
  end_at?: string;
  created_at: string;
  updated_at: string;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  is_active: boolean;
  sort_order: number;
}

export interface Product {
  id: string;
  name: string;
  slug: string;
  code?: string;
  description: string | null;
  category_id: string | null;
  image_url: string | null;
  gallery: string[];
  sizes?: string[];
  colors?: string[];
  reseller_price: number;
  regular_price: number;
  stock_status: 'in_stock' | 'out_of_stock' | 'low_stock' | string;
  stock_quantity?: number;
  is_active: boolean;
  is_new: boolean;
  is_boosting: boolean;
  is_saas: boolean;
  is_verified: boolean;
  unit: string;
  rating: number;
  is_top_selling: boolean;
  sales_count?: number;
  sort_order: number;
  created_at: string;
  updated_at: string;
  categories?: Category | null;
}
