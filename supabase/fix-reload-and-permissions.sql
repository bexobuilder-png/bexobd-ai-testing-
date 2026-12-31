-- =====================================================================================
-- BexoBD: FIX RLS PERMISSIONS & FUNCTION EXECUTE PRIVILEGES
-- Solves PostgreSQL 42501 "permission denied for function is_admin"
-- Prevents reload failures and unwanted redirects to Complete Profile page
-- =====================================================================================

-- 1. Ensure public.is_admin() exists and is safe to execute for ALL roles
-- When unauthenticated (anon), auth.uid() is NULL, so it safely evaluates to FALSE without throwing an error!
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
  SELECT CASE
    WHEN auth.uid() IS NULL THEN FALSE
    ELSE EXISTS (
      SELECT 1
      FROM auth.users u
      LEFT JOIN public.profiles p ON p.id = u.id
      WHERE u.id = auth.uid()
        AND u.email_confirmed_at IS NOT NULL
        AND (
          lower(COALESCE(u.email, '')) IN ('bexobuilder@gmail.com', 'bexobd@gmail.com')
          OR (
            COALESCE(p.role, '') = 'admin'
            AND COALESCE(p.account_status, 'active') = 'active'
          )
        )
    )
  END;
$$;

ALTER FUNCTION public.is_admin() OWNER TO postgres;

REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_admin() TO anon, authenticated, service_role;

-- 2. Ensure RLS on public.profiles is properly configured
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own profile or admins view all" ON public.profiles;
DROP POLICY IF EXISTS "Users can view own profile" ON public.profiles;

CREATE POLICY "Users can view own profile or admins view all"
  ON public.profiles FOR SELECT
  USING ( auth.uid() = id OR public.is_admin() );

DROP POLICY IF EXISTS "Users can update own profile or admins update all" ON public.profiles;
DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;

CREATE POLICY "Users can update own profile or admins update all"
  ON public.profiles FOR UPDATE
  USING ( auth.uid() = id OR public.is_admin() )
  WITH CHECK ( auth.uid() = id OR public.is_admin() );

DROP POLICY IF EXISTS "Users can insert own profile" ON public.profiles;
DROP POLICY IF EXISTS "Users can create own profile" ON public.profiles;

CREATE POLICY "Users can insert own profile"
  ON public.profiles FOR INSERT
  WITH CHECK ( auth.uid() = id );
