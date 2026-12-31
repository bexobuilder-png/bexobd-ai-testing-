-- Additive, idempotent migration: Keep registration ON and set IP registration limit OFF
-- Safely merges only registration_enabled and registration_ip_limit_enabled into the existing JSON config.
-- Run manually in Supabase SQL Editor. Does not delete or overwrite any other site settings.

UPDATE public.video_settings
SET premium_group_url = (
  COALESCE(
    CASE
      WHEN premium_group_url IS NOT NULL AND left(btrim(premium_group_url), 1) = '{'
        THEN premium_group_url::jsonb
      ELSE '{}'::jsonb
    END,
    '{}'::jsonb
  ) || '{"registration_enabled": true, "registration_ip_limit_enabled": false}'::jsonb
)::text,
updated_at = now()
WHERE id = 'site_social_settings';
