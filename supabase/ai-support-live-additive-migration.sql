-- ============================================================================
-- BexoBD AI Support & Sub-Admin Order Notes — Additive Migration ONLY
-- Target Project: tblehqhuofxfaqxdfivh
-- Safe order, idempotent, zero DROP TABLE / DROP COLUMN / DELETE / policy removal.
-- Review and run step by step in Supabase SQL Editor. Do NOT auto-run.
-- ============================================================================

-- 1. Align ai_support_sessions default status without altering existing rows/policies
ALTER TABLE IF EXISTS public.ai_support_sessions
  ALTER COLUMN status SET DEFAULT 'ai';

-- 2. Add performance indexes for customer own-session lookup, rate limiting, and staff queue
CREATE INDEX IF NOT EXISTS idx_ai_support_sessions_user_updated
  ON public.ai_support_sessions (user_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_support_sessions_status_updated
  ON public.ai_support_sessions (status, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_support_messages_session_created
  ON public.ai_support_messages (session_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_ai_support_messages_sender_created
  ON public.ai_support_messages (sender_id, created_at DESC);

-- 3. Add missing order_id and staff attribution columns to existing public.sub_admin_notes
ALTER TABLE IF EXISTS public.sub_admin_notes
  ADD COLUMN IF NOT EXISTS order_id uuid REFERENCES public.orders(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS sub_admin_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS sub_admin_name text;

CREATE INDEX IF NOT EXISTS idx_sub_admin_notes_order_created
  ON public.sub_admin_notes (order_id, created_at DESC);

-- 4. Refresh PostgREST schema cache so new columns/indexes are visible immediately
NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- Verification SELECTs (run after steps 1–4)
-- ============================================================================
SELECT
  table_name,
  column_name,
  data_type,
  column_default,
  is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name IN ('ai_support_sessions', 'ai_support_messages', 'sub_admin_notes')
ORDER BY table_name, ordinal_position;

SELECT
  tablename,
  indexname,
  indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND tablename IN ('ai_support_sessions', 'ai_support_messages', 'sub_admin_notes')
ORDER BY tablename, indexname;

SELECT
  COUNT(*) AS ai_sessions_count
FROM public.ai_support_sessions;
