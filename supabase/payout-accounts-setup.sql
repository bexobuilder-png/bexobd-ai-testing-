-- =========================================================================
-- BexoBD: Payout Accounts (উত্তোলন অ্যাকাউন্ট ও পেমেন্ট মেথড) Schema
-- Run this script in your Supabase SQL Editor
-- =========================================================================

-- 1. Create payout_accounts table
CREATE TABLE IF NOT EXISTS public.payout_accounts (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  account_type TEXT NOT NULL, -- 'bKash', 'Nagad', 'Rocket', 'Bank'
  account_number TEXT NOT NULL,
  bank_name TEXT,
  account_holder TEXT,
  branch_name TEXT,
  is_default BOOLEAN DEFAULT false,
  status TEXT DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  biometric_credential_id TEXT,
  biometric_verified BOOLEAN DEFAULT false,
  verified_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- Ensure optional/new columns exist for pre-existing payout_accounts tables
ALTER TABLE public.payout_accounts ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'active';
ALTER TABLE public.payout_accounts ADD COLUMN IF NOT EXISTS biometric_credential_id TEXT;
ALTER TABLE public.payout_accounts ADD COLUMN IF NOT EXISTS biometric_verified BOOLEAN DEFAULT false;
ALTER TABLE public.payout_accounts ADD COLUMN IF NOT EXISTS verified_at TIMESTAMP WITH TIME ZONE;

-- Index for fast user queries
CREATE INDEX IF NOT EXISTS idx_payout_accounts_user 
  ON public.payout_accounts (user_id, created_at DESC);

-- 2. Enable Row Level Security (RLS)
ALTER TABLE public.payout_accounts ENABLE ROW LEVEL SECURITY;

-- 3. Resellers can view their own payout accounts
DROP POLICY IF EXISTS "Users can view own payout accounts" ON public.payout_accounts;
CREATE POLICY "Users can view own payout accounts"
  ON public.payout_accounts FOR SELECT
  USING ( auth.uid() = user_id OR public.is_admin() );

-- 4. Resellers can add their own payout accounts
DROP POLICY IF EXISTS "Users can insert own payout accounts" ON public.payout_accounts;
CREATE POLICY "Users can insert own payout accounts"
  ON public.payout_accounts FOR INSERT
  WITH CHECK ( auth.uid() = user_id );

-- 5. Resellers can update their own payout accounts
DROP POLICY IF EXISTS "Users can update own payout accounts" ON public.payout_accounts;
CREATE POLICY "Users can update own payout accounts"
  ON public.payout_accounts FOR UPDATE
  USING ( auth.uid() = user_id OR public.is_admin() )
  WITH CHECK ( auth.uid() = user_id OR public.is_admin() );

-- 6. Resellers can delete their own payout accounts
DROP POLICY IF EXISTS "Users can delete own payout accounts" ON public.payout_accounts;
CREATE POLICY "Users can delete own payout accounts"
  ON public.payout_accounts FOR DELETE
  USING ( auth.uid() = user_id OR public.is_admin() );
