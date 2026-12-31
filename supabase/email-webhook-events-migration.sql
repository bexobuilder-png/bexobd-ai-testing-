-- Idempotent, non-destructive migration matching the LIVE public.email_webhook_events schema.
-- Safe to run multiple times in Supabase SQL Editor.

CREATE TABLE IF NOT EXISTS public.email_webhook_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL DEFAULT 'resend',
  provider_event_id text,
  event_type text NOT NULL,
  recipient_email text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  request_ip text,
  received_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_email_webhook_events_provider_event_id
  ON public.email_webhook_events (provider_event_id)
  WHERE provider_event_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_email_webhook_events_type_received
  ON public.email_webhook_events (event_type, received_at DESC);

ALTER TABLE public.email_webhook_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins can read email webhook events" ON public.email_webhook_events;
CREATE POLICY "Admins can read email webhook events"
  ON public.email_webhook_events
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = auth.uid()
        AND lower(coalesce(p.role, '')) = 'admin'
    )
  );
