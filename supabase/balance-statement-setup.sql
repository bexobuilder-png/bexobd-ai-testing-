-- =========================================================================
-- BexoBD: Balance Statement (Wallet Transactions) & Withdrawals Schema
-- Run this script in your Supabase SQL Editor to enable the dynamic ledger system
-- =========================================================================

-- 1. Create wallet_transactions table
CREATE TABLE IF NOT EXISTS public.wallet_transactions (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  trx_type TEXT NOT NULL CHECK (trx_type IN ('credit', 'debit')),
  amount NUMERIC(10,2) NOT NULL,
  running_balance NUMERIC(10,2) NOT NULL DEFAULT 0,
  title TEXT NOT NULL,
  details TEXT,
  reference_id TEXT,
  reference_type TEXT, -- 'withdrawal', 'order_delivery', 'order_advance', 'order_return_refund', 'order_return_charge', 'withdrawal_refund', 'admin_adjustment'
  status TEXT DEFAULT 'completed',
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- Index for fast user queries and chronological ordering
CREATE INDEX IF NOT EXISTS idx_wallet_transactions_user_created 
  ON public.wallet_transactions (user_id, created_at DESC);

-- Enable Row Level Security (RLS)
ALTER TABLE public.wallet_transactions ENABLE ROW LEVEL SECURITY;

-- Resellers can ONLY view their own transactions! (Strict Isolation)
DROP POLICY IF EXISTS "Users can view own transactions" ON public.wallet_transactions;
CREATE POLICY "Users can view own transactions"
  ON public.wallet_transactions FOR SELECT
  USING ( auth.uid() = user_id );

-- Users can insert transactions (e.g., when initiating withdrawal or order events)
DROP POLICY IF EXISTS "Users can insert own transactions" ON public.wallet_transactions;
CREATE POLICY "Users can insert own transactions"
  ON public.wallet_transactions FOR INSERT
  WITH CHECK ( auth.uid() = user_id );

-- Admins can view all transactions
DROP POLICY IF EXISTS "Admins can view all transactions" ON public.wallet_transactions;
CREATE POLICY "Admins can view all transactions"
  ON public.wallet_transactions FOR SELECT
  USING ( 
    EXISTS (
      SELECT 1 FROM public.profiles 
      WHERE id = auth.uid() AND role IN ('admin', 'administrator')
    ) 
  );

-- Admins can insert and manage all transactions
DROP POLICY IF EXISTS "Admins can insert all transactions" ON public.wallet_transactions;
CREATE POLICY "Admins can insert all transactions"
  ON public.wallet_transactions FOR INSERT
  WITH CHECK ( 
    EXISTS (
      SELECT 1 FROM public.profiles 
      WHERE id = auth.uid() AND role IN ('admin', 'administrator')
    ) 
  );

DROP POLICY IF EXISTS "Admins can update all transactions" ON public.wallet_transactions;
CREATE POLICY "Admins can update all transactions"
  ON public.wallet_transactions FOR UPDATE
  USING ( 
    EXISTS (
      SELECT 1 FROM public.profiles 
      WHERE id = auth.uid() AND role IN ('admin', 'administrator')
    ) 
  );

-- 2. Create withdrawals table (if not exists)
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
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- Enable RLS for withdrawals
ALTER TABLE public.withdrawals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own withdrawals" ON public.withdrawals;
CREATE POLICY "Users can view own withdrawals"
  ON public.withdrawals FOR SELECT
  USING ( auth.uid() = user_id );

DROP POLICY IF EXISTS "Users can insert own withdrawals" ON public.withdrawals;
CREATE POLICY "Users can insert own withdrawals"
  ON public.withdrawals FOR INSERT
  WITH CHECK ( auth.uid() = user_id );

DROP POLICY IF EXISTS "Admins can manage all withdrawals" ON public.withdrawals;
CREATE POLICY "Admins can manage all withdrawals"
  ON public.withdrawals FOR ALL
  USING ( 
    EXISTS (
      SELECT 1 FROM public.profiles 
      WHERE id = auth.uid() AND role IN ('admin', 'administrator')
    ) 
  );

-- Trigger for withdrawals updated_at
CREATE OR REPLACE FUNCTION update_withdrawals_modtime()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$ language 'plpgsql';

DROP TRIGGER IF EXISTS update_withdrawals_modtime_trigger ON public.withdrawals;
CREATE TRIGGER update_withdrawals_modtime_trigger
BEFORE UPDATE ON public.withdrawals
FOR EACH ROW EXECUTE PROCEDURE update_withdrawals_modtime();
