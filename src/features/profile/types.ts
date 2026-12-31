import { z } from 'zod';
import {
  personalSchema,
  businessSchema,
  addressSchema,
  changePasswordSchema,
  changeMobileSchema,
  changeEmailSchema,
} from './schemas/profileSchemas';

export interface NotificationPreferences {
  order_updates: boolean;
  balance_payout: boolean;
  product_announcements: boolean;
  marketing_promos: boolean;
}

export interface SellerProfileData {
  id: string;
  email: string;
  personal_name: string;
  business_name: string;
  mobile_number: string;
  whatsapp_number?: string;
  district?: string;
  thana?: string;
  union_area?: string;
  address?: string;
  avatar_url?: string;
  role: string;
  seller_code?: string;
  account_status?: 'active' | 'suspended' | 'pending' | 'banned';
  account_type?: 'regular_seller' | 'premium_seller' | 'dropshipper';
  verification_status?: 'verified' | 'unverified' | 'pending';
  facebook_page?: string;
  facebook_url?: string;
  business_description?: string;
  created_at?: string;
  updated_at?: string;
  notification_preferences?: NotificationPreferences;
}

export type PersonalInfoFormValues = z.infer<typeof personalSchema>;
export type BusinessInfoFormValues = z.infer<typeof businessSchema>;
export type AddressInfoFormValues = z.infer<typeof addressSchema>;
export type ChangePasswordFormValues = z.infer<typeof changePasswordSchema>;
export type ChangeMobileFormValues = z.infer<typeof changeMobileSchema>;
export type ChangeEmailFormValues = z.infer<typeof changeEmailSchema>;
