-- =========================================================================
-- BexoBD: Withdrawals (উত্তোলন রিকোয়েস্ট ও পে-আউট) Table & Security Policies
-- Supabase SQL Editor-এ এই কোডটি রান করুন
-- =========================================================================

-- 1. Create withdrawals table
CREATE TABLE IF NOT EXISTS public.withdrawals (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  amount NUMERIC(10,2) NOT NULL,
  payment_method TEXT NOT NULL,
  account_number TEXT NOT NULL,
  account_type TEXT DEFAULT 'Personal',
  bank_name TEXT,
  bank_branch TEXT,
  account_holder TEXT,
  status TEXT DEFAULT 'Pending' CHECK (status IN ('Pending', 'Processing', 'Completed', 'Rejected')),
  admin_note TEXT,
  trx_id TEXT,
  is_passive BOOLEAN DEFAULT false,
  biometric_verified BOOLEAN DEFAULT false,
  biometric_verified_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- Ensure biometric and passive columns exist for pre-existing withdrawals tables
ALTER TABLE public.withdrawals ADD COLUMN IF NOT EXISTS is_passive BOOLEAN DEFAULT false;
ALTER TABLE public.withdrawals ADD COLUMN IF NOT EXISTS biometric_verified BOOLEAN DEFAULT false;
ALTER TABLE public.withdrawals ADD COLUMN IF NOT EXISTS biometric_verified_at TIMESTAMP WITH TIME ZONE;

-- Index for fast user queries
CREATE INDEX IF NOT EXISTS idx_withdrawals_user_created 
  ON public.withdrawals (user_id, created_at DESC);

-- 2. Enable Row Level Security (RLS)
ALTER TABLE public.withdrawals ENABLE ROW LEVEL SECURITY;

-- 3. Resellers can view their own withdrawals
DROP POLICY IF EXISTS "Users can view own withdrawals" ON public.withdrawals;
CREATE POLICY "Users can view own withdrawals"
  ON public.withdrawals FOR SELECT
  USING ( auth.uid() = user_id );

-- 4. Resellers can submit/insert their own withdrawal request
DROP POLICY IF EXISTS "Users can insert own withdrawals" ON public.withdrawals;
CREATE POLICY "Users can insert own withdrawals"
  ON public.withdrawals FOR INSERT
  WITH CHECK ( auth.uid() = user_id );

-- 5. Admins can view, update, and manage all withdrawals
DROP POLICY IF EXISTS "Admins can manage all withdrawals" ON public.withdrawals;
CREATE POLICY "Admins can manage all withdrawals"
  ON public.withdrawals FOR ALL
  USING ( 
    EXISTS (
      SELECT 1 FROM public.profiles 
      WHERE id = auth.uid() AND lower(email) = 'bexobuilder@gmail.com'
    ) 
  );

-- 6. Trigger for updated_at timestamp
CREATE OR REPLACE FUNCTION update_withdrawals_modtime()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$ LANGUAGE 'plpgsql';

DROP TRIGGER IF EXISTS update_withdrawals_modtime_trigger ON public.withdrawals;
CREATE TRIGGER update_withdrawals_modtime_trigger
BEFORE UPDATE ON public.withdrawals
FOR EACH ROW EXECUTE PROCEDURE update_withdrawals_modtime();
