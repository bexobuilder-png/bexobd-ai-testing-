-- Optional dedicated table schema if migrating off video_settings key-value store
CREATE TABLE IF NOT EXISTS public.user_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  target_type TEXT NOT NULL CHECK (target_type IN ('all', 'user')),
  target_user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  target_user_name TEXT,
  target_user_email TEXT,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'info' CHECK (priority IN ('info', 'important', 'offer', 'alert')),
  action_url TEXT DEFAULT '',
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_notifications_target_user ON public.user_notifications(target_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_notifications_created_at ON public.user_notifications(created_at DESC);

ALTER TABLE public.user_notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view broadcast or own notifications" ON public.user_notifications;
CREATE POLICY "Users can view broadcast or own notifications"
  ON public.user_notifications FOR SELECT
  TO authenticated
  USING (target_type = 'all' OR target_user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "Admins can manage user_notifications" ON public.user_notifications;
CREATE POLICY "Admins can manage user_notifications"
  ON public.user_notifications FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());
