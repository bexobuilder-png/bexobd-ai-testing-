-- =====================================================================================
-- BEXO BD: PRODUCTION HARDENED API INTEGRATION & ADMIN AUTHORIZATION MIGRATION
-- Project Reference: tblehqhuofxfaqxdfivh
-- Safe • Fully Idempotent • Zero-Downtime • Non-Destructive to Existing Products/Orders
-- =====================================================================================

-- -------------------------------------------------------------------------------------
-- 1. TAMPER-PROOF ADMIN AUTHORIZATION FUNCTION
-- Reads exclusively from auth.users, verifies email_confirmed_at IS NOT NULL,
-- and restricts EXECUTE privileges to authenticated and service_role.
-- Users CANNOT escalate privileges by editing public.profiles.email!
-- -------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN AS $$
  SELECT EXISTS (
    SELECT 1 FROM auth.users u
    WHERE u.id = auth.uid()
      AND lower(u.email) IN ('bexobuilder@gmail.com', 'bexobd@gmail.com')
      AND u.email_confirmed_at IS NOT NULL
  );
$$ LANGUAGE sql SECURITY DEFINER SET search_path = auth, pg_temp;

ALTER FUNCTION public.is_admin() OWNER TO postgres;

-- Explicitly revoke default PUBLIC and anon execution privileges
REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_admin() FROM anon;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated, service_role;

-- -------------------------------------------------------------------------------------
-- 2. SECURE API KEYS TABLE & SCHEMA ALIGNMENT
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.bexo_api_keys (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  store_name TEXT NOT NULL,
  store_url TEXT NOT NULL,
  key_prefix TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  is_active BOOLEAN DEFAULT true NOT NULL,
  allowed_origins TEXT[] DEFAULT '{}'::TEXT[] NOT NULL,
  rate_limit_per_min INTEGER DEFAULT 60 NOT NULL,
  requests_count BIGINT DEFAULT 0 NOT NULL,
  last_used_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- Ensure correct types and constraints if table was partially created previously
ALTER TABLE public.bexo_api_keys ADD COLUMN IF NOT EXISTS store_name TEXT;
ALTER TABLE public.bexo_api_keys ADD COLUMN IF NOT EXISTS store_url TEXT;
ALTER TABLE public.bexo_api_keys ADD COLUMN IF NOT EXISTS key_prefix TEXT;
ALTER TABLE public.bexo_api_keys ADD COLUMN IF NOT EXISTS key_hash TEXT;
ALTER TABLE public.bexo_api_keys ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT true;
ALTER TABLE public.bexo_api_keys ADD COLUMN IF NOT EXISTS allowed_origins TEXT[] DEFAULT '{}'::TEXT[];
ALTER TABLE public.bexo_api_keys ADD COLUMN IF NOT EXISTS rate_limit_per_min INTEGER DEFAULT 60;
ALTER TABLE public.bexo_api_keys ADD COLUMN IF NOT EXISTS requests_count BIGINT DEFAULT 0;
ALTER TABLE public.bexo_api_keys ADD COLUMN IF NOT EXISTS last_used_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE public.bexo_api_keys ADD COLUMN IF NOT EXISTS created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now());
ALTER TABLE public.bexo_api_keys ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now());

-- Performance & Integrity Indices
CREATE UNIQUE INDEX IF NOT EXISTS idx_bexo_api_keys_hash ON public.bexo_api_keys(key_hash);
CREATE INDEX IF NOT EXISTS idx_bexo_api_keys_active ON public.bexo_api_keys(is_active);

-- Enable RLS
ALTER TABLE public.bexo_api_keys ENABLE ROW LEVEL SECURITY;

-- Admin-Only RLS Policies
DROP POLICY IF EXISTS "Admins can view API keys" ON public.bexo_api_keys;
DROP POLICY IF EXISTS "Admins can insert API keys" ON public.bexo_api_keys;
DROP POLICY IF EXISTS "Admins can update API keys" ON public.bexo_api_keys;
DROP POLICY IF EXISTS "Admins can delete API keys" ON public.bexo_api_keys;

CREATE POLICY "Admins can view API keys"
  ON public.bexo_api_keys FOR SELECT
  USING ( public.is_admin() );

CREATE POLICY "Admins can insert API keys"
  ON public.bexo_api_keys FOR INSERT
  WITH CHECK ( public.is_admin() );

CREATE POLICY "Admins can update API keys"
  ON public.bexo_api_keys FOR UPDATE
  USING ( public.is_admin() )
  WITH CHECK ( public.is_admin() );

CREATE POLICY "Admins can delete API keys"
  ON public.bexo_api_keys FOR DELETE
  USING ( public.is_admin() );

-- -------------------------------------------------------------------------------------
-- 3. SECURE API REQUEST AUDIT LOGS TABLE
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.bexo_api_logs (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  api_key_id UUID REFERENCES public.bexo_api_keys(id) ON DELETE SET NULL,
  endpoint TEXT NOT NULL,
  method TEXT NOT NULL,
  status_code INTEGER NOT NULL,
  ip_address TEXT,
  origin TEXT,
  response_time_ms INTEGER,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

ALTER TABLE public.bexo_api_logs ADD COLUMN IF NOT EXISTS api_key_id UUID;
ALTER TABLE public.bexo_api_logs ADD COLUMN IF NOT EXISTS endpoint TEXT;
ALTER TABLE public.bexo_api_logs ADD COLUMN IF NOT EXISTS method TEXT;
ALTER TABLE public.bexo_api_logs ADD COLUMN IF NOT EXISTS status_code INTEGER;
ALTER TABLE public.bexo_api_logs ADD COLUMN IF NOT EXISTS ip_address TEXT;
ALTER TABLE public.bexo_api_logs ADD COLUMN IF NOT EXISTS origin TEXT;
ALTER TABLE public.bexo_api_logs ADD COLUMN IF NOT EXISTS response_time_ms INTEGER;
ALTER TABLE public.bexo_api_logs ADD COLUMN IF NOT EXISTS created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now());

-- Guarantee foreign key uses ON DELETE SET NULL even if table was pre-created
ALTER TABLE public.bexo_api_logs DROP CONSTRAINT IF EXISTS bexo_api_logs_api_key_id_fkey;
ALTER TABLE public.bexo_api_logs 
  ADD CONSTRAINT bexo_api_logs_api_key_id_fkey 
  FOREIGN KEY (api_key_id) REFERENCES public.bexo_api_keys(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_bexo_api_logs_key ON public.bexo_api_logs(api_key_id);
CREATE INDEX IF NOT EXISTS idx_bexo_api_logs_created_at ON public.bexo_api_logs(created_at DESC);

ALTER TABLE public.bexo_api_logs ENABLE ROW LEVEL SECURITY;

-- Admins can view audit logs
DROP POLICY IF EXISTS "Admins can view API logs" ON public.bexo_api_logs;
CREATE POLICY "Admins can view API logs"
  ON public.bexo_api_logs FOR SELECT
  USING ( public.is_admin() );

-- -------------------------------------------------------------------------------------
-- 4. HARDENED KEY VERIFICATION RPC FUNCTION
-- Returns NO RESULT for inactive or revoked keys. No store details are ever leaked.
-- -------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.verify_bexo_api_key(p_key_hash TEXT)
RETURNS TABLE (
  id UUID,
  store_name TEXT,
  store_url TEXT,
  rate_limit_per_min INTEGER,
  allowed_origins TEXT[],
  is_active BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
BEGIN
  -- Validate format: exactly 64 hexadecimal characters (SHA-256)
  IF p_key_hash IS NULL OR length(trim(p_key_hash)) <> 64 OR p_key_hash !~ '^[0-9a-fA-F]{64}$' THEN
    RETURN;
  END IF;

  -- Only increment usage counters if the key exists AND is active
  UPDATE public.bexo_api_keys AS bak
  SET requests_count = bak.requests_count + 1,
      last_used_at = timezone('utc'::text, now()),
      updated_at = timezone('utc'::text, now())
  WHERE bak.key_hash = p_key_hash
    AND bak.is_active = true;

  -- Return matching store info ONLY if active. Returns 0 rows for inactive keys.
  RETURN QUERY
  SELECT 
    k.id,
    k.store_name,
    k.store_url,
    k.rate_limit_per_min,
    k.allowed_origins,
    k.is_active
  FROM public.bexo_api_keys k
  WHERE k.key_hash = p_key_hash
    AND k.is_active = true
  LIMIT 1;
END;
$$;

ALTER FUNCTION public.verify_bexo_api_key(TEXT) OWNER TO postgres;

-- -------------------------------------------------------------------------------------
-- 5. TRUSTED SERVER AUDIT LOGGING RPC FUNCTION
-- -------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.log_bexo_api_request(
  p_api_key_id UUID,
  p_endpoint TEXT,
  p_method TEXT,
  p_status_code INTEGER,
  p_ip_address TEXT DEFAULT NULL,
  p_origin TEXT DEFAULT NULL,
  p_response_time_ms INTEGER DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  -- Strict validation of caller arguments
  IF p_api_key_id IS NULL OR p_endpoint IS NULL OR p_method IS NULL OR p_status_code IS NULL THEN
    RETURN;
  END IF;

  IF p_status_code < 100 OR p_status_code > 599 THEN
    RETURN;
  END IF;

  IF upper(trim(p_method)) NOT IN ('GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS') THEN
    RETURN;
  END IF;

  -- Verify key exists in database
  IF NOT EXISTS (SELECT 1 FROM public.bexo_api_keys WHERE id = p_api_key_id) THEN
    RETURN;
  END IF;

  INSERT INTO public.bexo_api_logs (
    api_key_id,
    endpoint,
    method,
    status_code,
    ip_address,
    origin,
    response_time_ms,
    created_at
  ) VALUES (
    p_api_key_id,
    left(trim(p_endpoint), 500),
    upper(trim(p_method)),
    p_status_code,
    left(trim(coalesce(p_ip_address, '')), 100),
    left(trim(coalesce(p_origin, '')), 255),
    CASE WHEN p_response_time_ms BETWEEN 0 AND 600000 THEN p_response_time_ms ELSE NULL END,
    timezone('utc'::text, now())
  );
END;
$$;

ALTER FUNCTION public.log_bexo_api_request(UUID, TEXT, TEXT, INTEGER, TEXT, TEXT, INTEGER) OWNER TO postgres;

-- -------------------------------------------------------------------------------------
-- 6. LEAST-PRIVILEGE ROLE GRANTS & ACCESS RESTRICTION
-- -------------------------------------------------------------------------------------
-- Anonymous users cannot access tables
REVOKE ALL ON TABLE public.bexo_api_keys FROM anon;
REVOKE ALL ON TABLE public.bexo_api_logs FROM anon;
REVOKE ALL ON TABLE public.bexo_api_logs FROM PUBLIC;

-- Authenticated admins have full table access (controlled strictly by is_admin() RLS)
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.bexo_api_keys TO authenticated;
GRANT SELECT ON TABLE public.bexo_api_logs TO authenticated;

-- Service role retains full administrative access
GRANT ALL ON TABLE public.bexo_api_keys TO service_role;
GRANT ALL ON TABLE public.bexo_api_logs TO service_role;

-- Key verification: callable by server gateway
REVOKE ALL ON FUNCTION public.verify_bexo_api_key(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_bexo_api_key(TEXT) TO anon, service_role;

-- Audit logging: STRICTLY RESTRICTED to trusted server-side caller (service_role only)
-- Completely revoked from anon and authenticated to prevent forged log entries!
REVOKE ALL ON FUNCTION public.log_bexo_api_request(UUID, TEXT, TEXT, INTEGER, TEXT, TEXT, INTEGER) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.log_bexo_api_request(UUID, TEXT, TEXT, INTEGER, TEXT, TEXT, INTEGER) FROM anon;
REVOKE ALL ON FUNCTION public.log_bexo_api_request(UUID, TEXT, TEXT, INTEGER, TEXT, TEXT, INTEGER) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.log_bexo_api_request(UUID, TEXT, TEXT, INTEGER, TEXT, TEXT, INTEGER) TO service_role;
