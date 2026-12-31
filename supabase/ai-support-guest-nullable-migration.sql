-- ============================================================================
-- BexoBD AI Support — Guest Session Additive Migration (Nullable user_id)
-- Safe, idempotent, zero DROP TABLE / DROP COLUMN / DELETE.
-- Review and run in Supabase SQL Editor if user_id is NOT NULL live.
-- ============================================================================

ALTER TABLE IF EXISTS public.ai_support_sessions
  ALTER COLUMN user_id DROP NOT NULL;

ALTER TABLE IF EXISTS public.ai_support_messages
  ALTER COLUMN user_id DROP NOT NULL;

NOTIFY pgrst, 'reload schema';
