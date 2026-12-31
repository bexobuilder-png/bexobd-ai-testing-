-- =====================================================================================
-- BexoBD: Mobile Recharge & WiFi Bill Pay Setup (Supabase SQL)
-- =====================================================================================
-- Instructions:
-- 1. Open your Supabase Dashboard -> Project -> SQL Editor
-- 2. Click "New Query", paste this entire script, and click "Run"
-- 3. This script is fully idempotent (safe to run multiple times without losing any data)
-- =====================================================================================

-- -------------------------------------------------------------------------------------
-- 1. MOBILE RECHARGES TABLE
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.mobile_recharges (
  id TEXT PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  user_name TEXT NOT NULL,
  user_email TEXT DEFAULT '',
  recipient_number TEXT NOT NULL,
  operator TEXT NOT NULL,
  sim_type TEXT DEFAULT 'Prepaid' NOT NULL,
  amount NUMERIC(10,2) NOT NULL,
  commission NUMERIC(10,2) DEFAULT 0 NOT NULL,
  cashback NUMERIC(10,2) DEFAULT 0 NOT NULL,
  payment_source TEXT DEFAULT 'WALLET' NOT NULL, -- 'WALLET', 'BKASH', 'NAGAD', 'ROCKET'
  sender_number TEXT,
  trx_id TEXT,
  status TEXT DEFAULT 'pending' NOT NULL, -- 'pending', 'approved', 'rejected'
  admin_note TEXT DEFAULT '',
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
  approved_at TIMESTAMP WITH TIME ZONE
);

CREATE INDEX IF NOT EXISTS idx_mobile_recharges_user ON public.mobile_recharges (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_mobile_recharges_status ON public.mobile_recharges (status);

-- -------------------------------------------------------------------------------------
-- 2. WIFI BILLS TABLE
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.wifi_bills (
  id TEXT PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  user_name TEXT NOT NULL,
  user_email TEXT DEFAULT '',
  isp_name TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  bill_month TEXT NOT NULL,
  amount NUMERIC(10,2) NOT NULL,
  payment_source TEXT DEFAULT 'WALLET' NOT NULL, -- 'WALLET', 'BKASH', 'NAGAD', 'ROCKET'
  sender_number TEXT,
  trx_id TEXT,
  notes TEXT DEFAULT '',
  status TEXT DEFAULT 'pending' NOT NULL, -- 'pending', 'approved', 'rejected'
  admin_note TEXT DEFAULT '',
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
  approved_at TIMESTAMP WITH TIME ZONE
);

CREATE INDEX IF NOT EXISTS idx_wifi_bills_user ON public.wifi_bills (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_wifi_bills_status ON public.wifi_bills (status);

-- -------------------------------------------------------------------------------------
-- 3. ENABLE ROW LEVEL SECURITY (RLS)
-- -------------------------------------------------------------------------------------
ALTER TABLE public.mobile_recharges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wifi_bills ENABLE ROW LEVEL SECURITY;

-- -------------------------------------------------------------------------------------
-- 4. RLS POLICIES FOR MOBILE RECHARGES
-- -------------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Users can insert own recharge" ON public.mobile_recharges;
CREATE POLICY "Users can insert own recharge"
  ON public.mobile_recharges FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can view own recharges or admins view all" ON public.mobile_recharges;
CREATE POLICY "Users can view own recharges or admins view all"
  ON public.mobile_recharges FOR SELECT
  USING (auth.uid() = user_id OR public.is_admin());

DROP POLICY IF EXISTS "Admins can update recharge requests" ON public.mobile_recharges;
CREATE POLICY "Admins can update recharge requests"
  ON public.mobile_recharges FOR UPDATE
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins can delete recharge requests" ON public.mobile_recharges;
CREATE POLICY "Admins can delete recharge requests"
  ON public.mobile_recharges FOR DELETE
  USING (public.is_admin());

-- -------------------------------------------------------------------------------------
-- 5. RLS POLICIES FOR WIFI BILLS
-- -------------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Users can insert own wifi bill" ON public.wifi_bills;
CREATE POLICY "Users can insert own wifi bill"
  ON public.wifi_bills FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can view own wifi bills or admins view all" ON public.wifi_bills;
CREATE POLICY "Users can view own wifi bills or admins view all"
  ON public.wifi_bills FOR SELECT
  USING (auth.uid() = user_id OR public.is_admin());

DROP POLICY IF EXISTS "Admins can update wifi bill requests" ON public.wifi_bills;
CREATE POLICY "Admins can update wifi bill requests"
  ON public.wifi_bills FOR UPDATE
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins can delete wifi bill requests" ON public.wifi_bills;
CREATE POLICY "Admins can delete wifi bill requests"
  ON public.wifi_bills FOR DELETE
  USING (public.is_admin());

-- =====================================================================================
-- SETUP COMPLETE FOR BEXO BD MOBILE RECHARGE & WIFI BILLS
-- =====================================================================================
