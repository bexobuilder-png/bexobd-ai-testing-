-- Video Settings, Payment Methods, and Premium Video Requests Table
-- Run this script in your Supabase SQL Editor

-- 1. Video Settings Table
CREATE TABLE IF NOT EXISTS public.video_settings (
  id TEXT PRIMARY KEY DEFAULT 'default',
  youtube_url TEXT NOT NULL DEFAULT 'https://www.youtube.com',
  premium_group_url TEXT NOT NULL DEFAULT '',
  premium_price NUMERIC NOT NULL DEFAULT 500,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- Insert initial default record if not exists
INSERT INTO public.video_settings (id, youtube_url, premium_group_url, premium_price)
VALUES ('default', 'https://www.youtube.com', '', 500)
ON CONFLICT (id) DO NOTHING;

-- 2. Payment Methods Table (Bkash, Nagad, mCash, etc.)
CREATE TABLE IF NOT EXISTS public.payment_methods (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  number TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'Personal',
  instruction TEXT DEFAULT '',
  is_active BOOLEAN DEFAULT true NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- Insert default payment methods
INSERT INTO public.payment_methods (id, name, number, type, instruction, is_active)
VALUES 
  ('pm-bkash-1', 'bKash', '01613071344', 'Personal', 'বিকাশ সেন্ড মানি (Send Money) করে TrxID দিন।', true),
  ('pm-nagad-1', 'Nagad', '01613071344', 'Personal', 'নগদ সেন্ড মানি (Send Money) করে TrxID দিন।', true),
  ('pm-mcash-1', 'mCash', '01613071344', 'Personal', 'এমক্যাশ সেন্ড মানি করে TrxID দিন।', true)
ON CONFLICT (id) DO NOTHING;

-- 3. Premium Video Requests Table
CREATE TABLE IF NOT EXISTS public.premium_video_requests (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  user_name TEXT NOT NULL,
  user_phone TEXT NOT NULL,
  user_email TEXT DEFAULT '',
  payment_method TEXT NOT NULL,
  payment_number TEXT NOT NULL,
  sender_number TEXT NOT NULL,
  trx_id TEXT NOT NULL,
  amount NUMERIC NOT NULL DEFAULT 500,
  status TEXT NOT NULL DEFAULT 'pending', -- 'pending', 'approved', 'rejected'
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
  approved_at TIMESTAMP WITH TIME ZONE,
  admin_note TEXT DEFAULT ''
);

-- Enable RLS
ALTER TABLE public.video_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_methods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.premium_video_requests ENABLE ROW LEVEL SECURITY;

-- Allow only Admins to access the raw table (which contains premium_group_url)
DROP POLICY IF EXISTS "Admins can manage video settings" ON public.video_settings;
CREATE POLICY "Admins can manage video settings" ON public.video_settings FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Allow anyone to view public course settings
DROP POLICY IF EXISTS "Anyone can view course settings" ON public.video_settings;
CREATE POLICY "Anyone can view course settings" ON public.video_settings FOR SELECT USING (id = 'course');

-- Secure RPC to get video settings safely
CREATE OR REPLACE FUNCTION public.get_video_settings_secure()
RETURNS TABLE (
  youtube_url TEXT,
  premium_group_url TEXT,
  premium_price NUMERIC,
  updated_at TIMESTAMP WITH TIME ZONE
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_admin BOOLEAN;
  v_approved BOOLEAN;
  v_settings public.video_settings%ROWTYPE;
BEGIN
  -- Get the actual settings
  SELECT * INTO v_settings FROM public.video_settings WHERE id = 'default';

  -- Check admin
  v_is_admin := public.is_admin();

  IF v_is_admin THEN
    RETURN QUERY SELECT v_settings.youtube_url, v_settings.premium_group_url, v_settings.premium_price, v_settings.updated_at;
    RETURN;
  END IF;

  -- Check if user has an approved request
  SELECT EXISTS (
    SELECT 1 FROM public.premium_video_requests
    WHERE user_id = auth.uid()::text
    AND status = 'approved'
  ) INTO v_approved;

  IF v_approved THEN
    RETURN QUERY SELECT v_settings.youtube_url, v_settings.premium_group_url, v_settings.premium_price, v_settings.updated_at;
  ELSE
    RETURN QUERY SELECT v_settings.youtube_url, ''::TEXT, v_settings.premium_price, v_settings.updated_at;
  END IF;
END;
$$;

CREATE POLICY "Anyone can view active payment methods" ON public.payment_methods FOR SELECT USING (true);
CREATE POLICY "Admins can manage payment methods" ON public.payment_methods FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

CREATE POLICY "Users can create premium video request" ON public.premium_video_requests FOR INSERT WITH CHECK (auth.role() = 'authenticated' AND auth.uid()::text = user_id);
CREATE POLICY "Users can view own request or admins view all" ON public.premium_video_requests FOR SELECT USING (auth.uid()::text = user_id OR public.is_admin());
CREATE POLICY "Admins can update request" ON public.premium_video_requests FOR UPDATE USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "Admins can delete request" ON public.premium_video_requests FOR DELETE USING (public.is_admin());
