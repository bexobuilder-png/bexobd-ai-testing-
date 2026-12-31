-- Optional manual Supabase SQL schema for persistent AI Support live chats
-- The server runs out-of-the-box with its local JSON-backed authoritative store
-- and automatically persists to this table when SUPABASE_SERVICE_ROLE_KEY is set
-- and these tables exist.

CREATE TABLE IF NOT EXISTS public.ai_support_sessions (
  id TEXT PRIMARY KEY,
  serial_number TEXT NOT NULL UNIQUE,
  serial_index INTEGER NOT NULL UNIQUE,
  visitor_token_hash TEXT NOT NULL,
  client_key_hash TEXT,
  visitor_user_id TEXT,
  visitor_name TEXT NOT NULL DEFAULT 'কাস্টমার',
  visitor_phone TEXT NOT NULL DEFAULT '',
  channel_tag TEXT NOT NULL DEFAULT 'Chatbot',
  is_new BOOLEAN NOT NULL DEFAULT true,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'waiting', 'active', 'closed')),
  unread_by_agent INTEGER NOT NULL DEFAULT 1,
  assigned_agent_name TEXT,
  last_message_preview TEXT NOT NULL DEFAULT '',
  last_message_sender TEXT CHECK (last_message_sender IN ('customer', 'agent', 'system')),
  message_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  closed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS public.ai_support_messages (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES public.ai_support_sessions(id) ON DELETE CASCADE,
  sender TEXT NOT NULL CHECK (sender IN ('customer', 'agent', 'system')),
  sender_label TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_support_sessions_updated ON public.ai_support_sessions(updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_support_sessions_user ON public.ai_support_sessions(visitor_user_id);
CREATE INDEX IF NOT EXISTS idx_ai_support_messages_session ON public.ai_support_messages(session_id, created_at ASC);

ALTER TABLE public.ai_support_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_support_messages ENABLE ROW LEVEL SECURITY;

-- Service role / Express server mediates access via visitorToken & sub-admin JWT.
