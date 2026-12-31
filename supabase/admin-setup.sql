-- Run this in your Supabase SQL Editor to enable Admin Global Management Features

-- 1. Add account_status column if it doesn't exist
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS account_status TEXT DEFAULT 'active'::text NOT NULL;

-- 2. Create a secure function to check if the current user is an admin
-- STRICT REQUIREMENT: Only bexobuilder@gmail.com is authorized as Admin
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles 
    WHERE id = auth.uid() AND lower(email) = 'bexobuilder@gmail.com'
  );
$$ LANGUAGE sql SECURITY DEFINER;

-- 3. Update existing RLS policies to allow Admins to read all profiles
-- Drop existing select policy
DROP POLICY IF EXISTS "Users can view own profile" ON public.profiles;

-- Recreate select policy to allow users to view their own profile, AND admins to view all
CREATE POLICY "Users can view own profile or admins view all"
  ON public.profiles FOR SELECT
  USING ( auth.uid() = id OR public.is_admin() );

-- 4. Update existing RLS policies to allow Admins to update profiles (for banning/suspending)
-- Drop existing update policy
DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;

-- Recreate update policy to allow users to update their own profile, AND admins to update all
CREATE POLICY "Users can update own profile or admins update all"
  ON public.profiles FOR UPDATE
  USING ( auth.uid() = id OR public.is_admin() )
  WITH CHECK ( auth.uid() = id OR public.is_admin() );


-- 5. Secure role and account_status from being changed by normal users
CREATE OR REPLACE FUNCTION public.protect_admin_fields()
RETURNS TRIGGER AS $$
BEGIN
  -- If the user is NOT an admin, prevent changing role or account_status
  IF NOT public.is_admin() THEN
    NEW.role = OLD.role;
    NEW.account_status = OLD.account_status;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE 'plpgsql' SECURITY DEFINER;

DROP TRIGGER IF EXISTS protect_admin_fields_trigger ON public.profiles;
CREATE TRIGGER protect_admin_fields_trigger
BEFORE UPDATE ON public.profiles
FOR EACH ROW EXECUTE PROCEDURE public.protect_admin_fields();

-- 6. Set bexobuilder@gmail.com as Admin in profiles table, and ensure all other users are resellers
UPDATE public.profiles
SET role = 'admin',
    account_status = 'active'
WHERE lower(email) = 'bexobuilder@gmail.com';

UPDATE public.profiles
SET role = 'reseller'
WHERE lower(email) != 'bexobuilder@gmail.com' AND role IN ('admin', 'administrator');

