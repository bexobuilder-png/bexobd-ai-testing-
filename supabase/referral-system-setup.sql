-- Run this SQL query in your Supabase Dashboard -> SQL Editor:
-- It adds referral support columns to the public.profiles table.

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS referred_by_code TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS referral_code TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS order_count INTEGER DEFAULT 0;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS is_seller BOOLEAN DEFAULT false;

-- Create index on referral codes for fast lookups
CREATE INDEX IF NOT EXISTS idx_profiles_referred_by_code ON public.profiles(referred_by_code);
CREATE INDEX IF NOT EXISTS idx_profiles_referral_code ON public.profiles(referral_code);

-- Refresh the PostgREST schema cache so the API immediately recognizes the new columns
NOTIFY pgrst, 'reload schema';
