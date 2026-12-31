-- =====================================================================================
-- STEP 0.3: BexoBD Production Notification System Rebuild (Idempotent PostgreSQL Migration)
-- Target: Supabase Project tblehqhuofxfaqxdfivh
-- Run AFTER notifications-step-02-backup-and-drop.sql
-- =====================================================================================

-- -------------------------------------------------------------------------------------
-- 1. TABLES: user_notifications, admin_notifications, push_subscriptions
-- -------------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.user_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  type TEXT NOT NULL DEFAULT 'general',
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  entity_type TEXT,
  entity_id TEXT,
  url TEXT NOT NULL DEFAULT '/dashboard',
  icon TEXT,
  severity TEXT NOT NULL DEFAULT 'info'
    CHECK (severity IN ('info', 'important', 'offer', 'alert', 'success', 'warning', 'error')),
  is_read BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_notifications_user_created
  ON public.user_notifications (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_notifications_user_unread
  ON public.user_notifications (user_id)
  WHERE is_read = false;

CREATE INDEX IF NOT EXISTS idx_user_notifications_entity
  ON public.user_notifications (entity_type, entity_id, type);


CREATE TABLE IF NOT EXISTS public.admin_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_name TEXT,
  type TEXT NOT NULL DEFAULT 'general',
  tag TEXT NOT NULL DEFAULT 'SYSTEM',
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  entity_type TEXT,
  entity_id TEXT,
  url TEXT NOT NULL DEFAULT '/admin',
  icon TEXT,
  severity TEXT NOT NULL DEFAULT 'info',
  is_read BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_notifications_created
  ON public.admin_notifications (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_admin_notifications_unread
  ON public.admin_notifications (created_at DESC)
  WHERE is_read = false;

CREATE INDEX IF NOT EXISTS idx_admin_notifications_entity
  ON public.admin_notifications (entity_type, entity_id, type);

-- Best-effort migration of archived admin_notifications_old rows into clean schema
DO $$
BEGIN
  IF to_regclass('public.admin_notifications_old') IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.admin_notifications LIMIT 1) THEN
    INSERT INTO public.admin_notifications (
      id,
      actor_name,
      type,
      tag,
      title,
      body,
      entity_type,
      entity_id,
      url,
      severity,
      is_read,
      created_at
    )
    SELECT
      id,
      actor_name,
      COALESCE(NULLIF(type, ''), 'general'),
      COALESCE(NULLIF(tag, ''), 'SYSTEM'),
      COALESCE(NULLIF(title, ''), 'Notification'),
      COALESCE(NULLIF(description, ''), NULLIF(message, ''), NULLIF(summary, ''), ''),
      entity_type,
      entity_id,
      COALESCE(NULLIF(action_url, ''), NULLIF(link, ''), '/admin'),
      COALESCE(NULLIF(severity, ''), 'info'),
      COALESCE(is_read, false),
      COALESCE(created_at, now())
    FROM public.admin_notifications_old
    ON CONFLICT (id) DO NOTHING;
  END IF;
END $$;


CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  is_admin BOOLEAN NOT NULL DEFAULT false,
  endpoint TEXT NOT NULL UNIQUE,
  keys JSONB NOT NULL,
  user_agent TEXT,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user
  ON public.push_subscriptions (user_id);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_admin
  ON public.push_subscriptions (is_admin)
  WHERE is_admin = true;

-- Enforce server-verified is_admin flag on push_subscriptions writes from authenticated clients
CREATE OR REPLACE FUNCTION public.enforce_push_subscription_role()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NOT NULL THEN
    NEW.user_id := auth.uid();
    NEW.is_admin := public.is_admin();
  END IF;
  NEW.last_seen_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_push_subscription_role ON public.push_subscriptions;
CREATE TRIGGER trg_enforce_push_subscription_role
  BEFORE INSERT OR UPDATE ON public.push_subscriptions
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_push_subscription_role();

-- -------------------------------------------------------------------------------------
-- 2. ROW LEVEL SECURITY & COLUMN-LEVEL PRIVILEGES
-- -------------------------------------------------------------------------------------

-- user_notifications: Strict user isolation + read-only columns except is_read
ALTER TABLE public.user_notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can select own notifications" ON public.user_notifications;
CREATE POLICY "Users can select own notifications"
  ON public.user_notifications FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update own notification read state" ON public.user_notifications;
CREATE POLICY "Users can update own notification read state"
  ON public.user_notifications FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Admins can select user_notifications" ON public.user_notifications;
CREATE POLICY "Admins can select user_notifications"
  ON public.user_notifications FOR SELECT
  TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "Admins can delete broadcast user_notifications" ON public.user_notifications;
CREATE POLICY "Admins can delete broadcast user_notifications"
  ON public.user_notifications FOR DELETE
  TO authenticated
  USING (public.is_admin() AND entity_type = 'admin_broadcast');

REVOKE ALL ON public.user_notifications FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON public.user_notifications TO authenticated;
GRANT UPDATE (is_read) ON public.user_notifications TO authenticated;
GRANT ALL ON public.user_notifications TO service_role;

-- admin_notifications: Strictly Admin-only
ALTER TABLE public.admin_notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins can select admin_notifications" ON public.admin_notifications;
CREATE POLICY "Admins can select admin_notifications"
  ON public.admin_notifications FOR SELECT
  TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "Admins can update admin_notifications" ON public.admin_notifications;
CREATE POLICY "Admins can update admin_notifications"
  ON public.admin_notifications FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins can delete admin_notifications" ON public.admin_notifications;
CREATE POLICY "Admins can delete admin_notifications"
  ON public.admin_notifications FOR DELETE
  TO authenticated
  USING (public.is_admin());

REVOKE ALL ON public.admin_notifications FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON public.admin_notifications TO authenticated;
GRANT UPDATE (is_read) ON public.admin_notifications TO authenticated;
GRANT ALL ON public.admin_notifications TO service_role;

-- push_subscriptions: Strictly own rows only
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own push subscriptions" ON public.push_subscriptions;
CREATE POLICY "Users manage own push subscriptions"
  ON public.push_subscriptions FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

REVOKE ALL ON public.push_subscriptions FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.push_subscriptions TO authenticated;
GRANT ALL ON public.push_subscriptions TO service_role;

-- -------------------------------------------------------------------------------------
-- 3. SUPABASE REALTIME PUBLICATION
-- -------------------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'user_notifications'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.user_notifications;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'admin_notifications'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.admin_notifications;
  END IF;
END $$;

-- -------------------------------------------------------------------------------------
-- 4. HELPER FUNCTIONS (Clean message preview, never leaking raw attachment JSON)
-- -------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._clean_support_message_preview(p_raw TEXT, p_max INT DEFAULT 120)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_raw TEXT := COALESCE(p_raw, '');
  v_json JSONB;
  v_text TEXT;
BEGIN
  IF v_raw LIKE '__BEXO_ATTACH_V1__%' THEN
    BEGIN
      v_json := substring(v_raw from 19)::jsonb;
      v_text := trim(COALESCE(v_json->>'text', ''));
      IF v_text = '' THEN
        RETURN 'ছবি / ফাইল পাঠানো হয়েছে';
      END IF;
      RETURN left(v_text, p_max);
    EXCEPTION WHEN OTHERS THEN
      RETURN 'নতুন বার্তা';
    END;
  END IF;
  v_text := trim(regexp_replace(v_raw, '\s+', ' ', 'g'));
  IF v_text = '' THEN
    RETURN 'নতুন বার্তা';
  END IF;
  RETURN left(v_text, p_max);
END;
$$;

-- -------------------------------------------------------------------------------------
-- 5. GOAL A & GOAL B TRIGGER FUNCTIONS (ALL SECURITY DEFINER + EXCEPTION GUARDED)
-- -------------------------------------------------------------------------------------

-- 5A. ORDERS: INSERT -> Notify Admin (Customer placed order)
CREATE OR REPLACE FUNCTION public.handle_order_insert_notification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_order_num TEXT;
  v_customer TEXT;
  v_body TEXT;
BEGIN
  BEGIN
    v_order_num := COALESCE(NULLIF(trim(NEW.order_number), ''), left(NEW.id::text, 8));
    v_customer := COALESCE(NULLIF(trim(NEW.customer_name), ''), 'রিসেলার');
    v_body := v_customer
      || ' · ৳' || COALESCE(NEW.total_amount, 0)::text
      || CASE WHEN COALESCE(trim(NEW.delivery_district), '') <> '' THEN ' · ' || trim(NEW.delivery_district) ELSE '' END;

    IF NOT EXISTS (
      SELECT 1 FROM public.admin_notifications
      WHERE entity_type = 'order' AND entity_id = NEW.id::text AND type = 'new_order'
    ) THEN
      INSERT INTO public.admin_notifications (
        actor_id, actor_name, type, tag, title, body, entity_type, entity_id, url, severity
      ) VALUES (
        NEW.user_id,
        v_customer,
        'new_order',
        'ORDER',
        'নতুন অর্ডার #' || v_order_num,
        v_body,
        'order',
        NEW.id::text,
        '/admin/orders?order=' || NEW.id::text,
        'info'
      );
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'handle_order_insert_notification error: %', SQLERRM;
  END;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_orders_notify_admin_insert ON public.orders;
CREATE TRIGGER trg_orders_notify_admin_insert
  AFTER INSERT ON public.orders
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_order_insert_notification();


-- 5B. ORDERS: UPDATE -> Notify Customer on status changes; Notify Admin ONLY on customer cancel
CREATE OR REPLACE FUNCTION public.handle_order_update_notification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_order_num TEXT;
  v_customer TEXT;
  v_title TEXT;
  v_body TEXT;
  v_severity TEXT := 'info';
  v_is_admin_actor BOOLEAN := COALESCE(public.is_admin(), false);
  v_uid UUID := auth.uid();
  v_status_changed BOOLEAN;
  v_delivery_changed BOOLEAN;
  v_payment_changed BOOLEAN;
BEGIN
  BEGIN
    v_status_changed := OLD.order_status IS DISTINCT FROM NEW.order_status;
    v_delivery_changed := OLD.delivery_status IS DISTINCT FROM NEW.delivery_status;
    v_payment_changed := OLD.payment_status IS DISTINCT FROM NEW.payment_status;

    IF NOT (v_status_changed OR v_delivery_changed OR v_payment_changed) THEN
      RETURN NEW;
    END IF;

    v_order_num := COALESCE(NULLIF(trim(NEW.order_number), ''), left(NEW.id::text, 8));
    v_customer := COALESCE(NULLIF(trim(NEW.customer_name), ''), 'গ্রাহক');

    -- Customer-initiated cancellation -> Notify Admin ONLY
    IF NOT v_is_admin_actor
       AND v_status_changed
       AND lower(COALESCE(NEW.order_status, '')) = 'cancelled' THEN
      INSERT INTO public.admin_notifications (
        actor_id, actor_name, type, tag, title, body, entity_type, entity_id, url, severity
      ) VALUES (
        NEW.user_id,
        v_customer,
        'order_cancelled',
        'ORDER',
        'অর্ডার #' || v_order_num || ' বাতিল হয়েছে',
        v_customer || ' অর্ডারটি বাতিল করেছেন',
        'order',
        NEW.id::text,
        '/admin/orders?order=' || NEW.id::text,
        'warning'
      );
      RETURN NEW;
    END IF;

    -- Skip notifying customer when the customer themselves changed payment_status to Verification Pending / Paid via RPC
    IF NOT v_is_admin_actor AND v_uid IS NOT NULL AND v_uid = NEW.user_id THEN
      RETURN NEW;
    END IF;

    -- Admin / system changed order_status, delivery_status, or payment_status -> Notify ONLY that customer
    IF NEW.user_id IS NULL THEN
      RETURN NEW;
    END IF;

    IF lower(COALESCE(NEW.order_status, '')) = 'cancelled' OR lower(COALESCE(NEW.delivery_status, '')) = 'cancelled' THEN
      v_title := 'অর্ডার #' || v_order_num || ' বাতিল করা হয়েছে';
      v_severity := 'warning';
    ELSIF lower(COALESCE(NEW.order_status, '')) = 'returned' OR lower(COALESCE(NEW.delivery_status, '')) = 'returned' THEN
      v_title := 'অর্ডার #' || v_order_num || ' রিটার্ন হয়েছে';
      v_severity := 'warning';
    ELSIF lower(COALESCE(NEW.order_status, '')) = 'delivered' OR lower(COALESCE(NEW.delivery_status, '')) = 'delivered' THEN
      v_title := 'অর্ডার #' || v_order_num || ' ডেলিভারি সম্পন্ন হয়েছে';
      v_severity := 'success';
    ELSIF lower(COALESCE(NEW.order_status, '')) = 'shipped' OR lower(COALESCE(NEW.delivery_status, '')) = 'shipped' THEN
      v_title := 'অর্ডার #' || v_order_num || ' কুরিয়ারে পাঠানো হয়েছে';
      v_severity := 'info';
    ELSIF lower(COALESCE(NEW.order_status, '')) IN ('processing', 'confirmed')
       OR lower(COALESCE(NEW.delivery_status, '')) = 'processing' THEN
      v_title := 'অর্ডার #' || v_order_num || ' প্রসেসিং শুরু হয়েছে';
      v_severity := 'info';
    ELSIF v_payment_changed THEN
      v_title := 'অর্ডার #' || v_order_num || '-এর পেমেন্ট স্ট্যাটাস আপডেট হয়েছে';
      v_severity := CASE WHEN lower(COALESCE(NEW.payment_status, '')) IN ('paid', 'delivery charge paid') THEN 'success' ELSE 'info' END;
    ELSE
      v_title := 'অর্ডার #' || v_order_num || '-এর স্ট্যাটাস আপডেট হয়েছে';
      v_severity := 'info';
    END IF;

    v_body := v_customer
      || ' · অর্ডার: ' || COALESCE(NEW.order_status, 'Pending')
      || ' · ডেলিভারি: ' || COALESCE(NEW.delivery_status, 'Not Processed')
      || ' · পেমেন্ট: ' || COALESCE(NEW.payment_status, 'Pending');

    INSERT INTO public.user_notifications (
      user_id, type, title, body, entity_type, entity_id, url, severity
    ) VALUES (
      NEW.user_id,
      'order_status_updated',
      v_title,
      v_body,
      'order',
      NEW.id::text,
      '/dashboard/orders?openInvoice=' || v_order_num,
      v_severity
    );
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'handle_order_update_notification error: %', SQLERRM;
  END;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_orders_notify_update ON public.orders;
CREATE TRIGGER trg_orders_notify_update
  AFTER UPDATE ON public.orders
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_order_update_notification();


-- 5C. SUPPORT TICKETS: INSERT -> Notify Admin ONLY
CREATE OR REPLACE FUNCTION public.handle_support_ticket_insert_notification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_name TEXT;
  v_ticket_num TEXT;
BEGIN
  BEGIN
    SELECT COALESCE(NULLIF(trim(personal_name), ''), NULLIF(trim(business_name), ''), 'রিসেলার')
      INTO v_user_name
      FROM public.profiles
      WHERE id = NEW.user_id
      LIMIT 1;
    v_user_name := COALESCE(v_user_name, 'রিসেলার');
    v_ticket_num := COALESCE(NULLIF(trim(NEW.ticket_number), ''), left(NEW.id::text, 6));

    IF NOT EXISTS (
      SELECT 1 FROM public.admin_notifications
      WHERE entity_type = 'support_ticket' AND entity_id = NEW.id::text AND type = 'new_support_ticket'
    ) THEN
      INSERT INTO public.admin_notifications (
        actor_id, actor_name, type, tag, title, body, entity_type, entity_id, url, severity
      ) VALUES (
        NEW.user_id,
        v_user_name,
        'new_support_ticket',
        'MESSAGE',
        'নতুন সাপোর্ট টিকেট #' || v_ticket_num,
        v_user_name || ': ' || COALESCE(NULLIF(trim(NEW.subject), ''), 'সাপোর্ট অনুরোধ'),
        'support_ticket',
        NEW.id::text,
        '/admin/support?ticket=' || NEW.id::text,
        'info'
      );
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'handle_support_ticket_insert_notification error: %', SQLERRM;
  END;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_support_tickets_notify_admin ON public.support_tickets;
CREATE TRIGGER trg_support_tickets_notify_admin
  AFTER INSERT ON public.support_tickets
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_support_ticket_insert_notification();


-- 5D. SUPPORT MESSAGES: INSERT -> Admin if sender = 'user', Customer (ticket.user_id!) if sender = 'support'/'admin'
CREATE OR REPLACE FUNCTION public.handle_support_message_notification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ticket RECORD;
  v_sender TEXT := lower(COALESCE(NEW.sender, ''));
  v_ticket_num TEXT;
  v_user_name TEXT;
  v_preview TEXT;
BEGIN
  BEGIN
    SELECT id, user_id, ticket_number, subject, created_at
      INTO v_ticket
      FROM public.support_tickets
      WHERE id = NEW.ticket_id
      LIMIT 1;

    IF NOT FOUND THEN
      RETURN NEW;
    END IF;

    v_ticket_num := COALESCE(NULLIF(trim(v_ticket.ticket_number), ''), left(v_ticket.id::text, 6));
    v_preview := public._clean_support_message_preview(NEW.message, 120);

    IF v_sender = 'user' THEN
      -- Skip duplicating notification for the initial ticket message created right with support_tickets INSERT
      IF v_ticket.created_at >= now() - interval '5 seconds'
         AND NOT EXISTS (
           SELECT 1 FROM public.support_messages m
           WHERE m.ticket_id = NEW.ticket_id AND m.id <> NEW.id
         ) THEN
        RETURN NEW;
      END IF;

      SELECT COALESCE(NULLIF(trim(personal_name), ''), NULLIF(trim(business_name), ''), 'রিসেলার')
        INTO v_user_name
        FROM public.profiles
        WHERE id = v_ticket.user_id
        LIMIT 1;
      v_user_name := COALESCE(v_user_name, 'রিসেলার');

      INSERT INTO public.admin_notifications (
        actor_id, actor_name, type, tag, title, body, entity_type, entity_id, url, severity
      ) VALUES (
        v_ticket.user_id,
        v_user_name,
        'support_reply',
        'MESSAGE',
        'টিকেট #' || v_ticket_num || '-এ নতুন উত্তর',
        v_user_name || ': ' || v_preview,
        'support_message',
        NEW.id::text,
        '/admin/support?ticket=' || v_ticket.id::text,
        'info'
      );

    ELSIF v_sender IN ('support', 'admin') THEN
      -- IMPORTANT: Target v_ticket.user_id (the customer), NEVER NEW.user_id (which is the admin)!
      IF v_ticket.user_id IS NOT NULL THEN
        INSERT INTO public.user_notifications (
          user_id, type, title, body, entity_type, entity_id, url, severity
        ) VALUES (
          v_ticket.user_id,
          'support_reply',
          'সাপোর্ট টিকেট #' || v_ticket_num || '-এ নতুন উত্তর এসেছে',
          v_preview,
          'support_ticket',
          v_ticket.id::text,
          '/dashboard/support/tickets/' || v_ticket.id::text,
          'info'
        );
      END IF;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'handle_support_message_notification error: %', SQLERRM;
  END;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_support_messages_notify ON public.support_messages;
CREATE TRIGGER trg_support_messages_notify
  AFTER INSERT ON public.support_messages
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_support_message_notification();


-- 5E. WITHDRAWALS: INSERT -> Notify Admin; UPDATE -> Notify Customer on status change
CREATE OR REPLACE FUNCTION public.handle_withdrawal_insert_notification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_name TEXT;
BEGIN
  BEGIN
    SELECT COALESCE(NULLIF(trim(personal_name), ''), NULLIF(trim(business_name), ''), 'রিসেলার')
      INTO v_user_name
      FROM public.profiles
      WHERE id = NEW.user_id
      LIMIT 1;
    v_user_name := COALESCE(NULLIF(trim(NEW.account_holder), ''), v_user_name, 'রিসেলার');

    IF NOT EXISTS (
      SELECT 1 FROM public.admin_notifications
      WHERE entity_type = 'withdrawal' AND entity_id = NEW.id::text AND type = 'withdrawal_request'
    ) THEN
      INSERT INTO public.admin_notifications (
        actor_id, actor_name, type, tag, title, body, entity_type, entity_id, url, severity
      ) VALUES (
        NEW.user_id,
        v_user_name,
        'withdrawal_request',
        'PAYOUT',
        'নতুন উত্তোলনের অনুরোধ — ৳' || COALESCE(NEW.amount, 0)::text,
        v_user_name || ' · ' || COALESCE(NULLIF(trim(NEW.payment_method), ''), 'MFS/Bank'),
        'withdrawal',
        NEW.id::text,
        '/admin/withdrawals?status=pending&payout=' || NEW.id::text,
        'warning'
      );
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'handle_withdrawal_insert_notification error: %', SQLERRM;
  END;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_withdrawals_notify_admin_insert ON public.withdrawals;
CREATE TRIGGER trg_withdrawals_notify_admin_insert
  AFTER INSERT ON public.withdrawals
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_withdrawal_insert_notification();


CREATE OR REPLACE FUNCTION public.handle_withdrawal_update_notification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_status TEXT := lower(COALESCE(NEW.status, ''));
  v_title TEXT;
  v_body TEXT;
  v_severity TEXT := 'info';
  v_note TEXT := trim(COALESCE(NEW.admin_note, ''));
BEGIN
  BEGIN
    IF OLD.status IS NOT DISTINCT FROM NEW.status OR NEW.user_id IS NULL THEN
      RETURN NEW;
    END IF;

    IF v_status IN ('completed', 'approved') THEN
      v_title := 'আপনার ৳' || COALESCE(NEW.amount, 0)::text || ' উত্তোলন অনুমোদিত হয়েছে';
      v_body := COALESCE(NEW.payment_method, 'ওয়ালেট') || ' মাধ্যমে পেমেন্ট সম্পন্ন হয়েছে'
        || CASE WHEN v_note <> '' THEN ' · ' || left(v_note, 100) ELSE '' END;
      v_severity := 'success';
    ELSIF v_status = 'processing' THEN
      v_title := 'আপনার ৳' || COALESCE(NEW.amount, 0)::text || ' উত্তোলন প্রক্রিয়াধীন';
      v_body := COALESCE(NEW.payment_method, 'ওয়ালেট') || ' উত্তোলন অনুরোধ যাচাই করা হচ্ছে';
      v_severity := 'info';
    ELSIF v_status = 'rejected' THEN
      v_title := 'আপনার ৳' || COALESCE(NEW.amount, 0)::text || ' উত্তোলন অনুরোধ বাতিল হয়েছে';
      v_body := CASE WHEN v_note <> '' THEN 'কারণ: ' || left(v_note, 120) ELSE 'বিস্তারিত জানতে উত্তোলন হিস্ট্রি দেখুন' END;
      v_severity := 'error';
    ELSE
      RETURN NEW;
    END IF;

    INSERT INTO public.user_notifications (
      user_id, type, title, body, entity_type, entity_id, url, severity
    ) VALUES (
      NEW.user_id,
      'withdrawal_' || v_status,
      v_title,
      v_body,
      'withdrawal',
      NEW.id::text,
      '/dashboard/withdraw',
      v_severity
    );
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'handle_withdrawal_update_notification error: %', SQLERRM;
  END;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_withdrawals_notify_customer_update ON public.withdrawals;
CREATE TRIGGER trg_withdrawals_notify_customer_update
  AFTER UPDATE ON public.withdrawals
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_withdrawal_update_notification();


-- 5F. PREMIUM_VIDEO_REQUESTS (VIP Video, Add Balance, Recharge, WiFi, Freelance, Course, Ecommerce, Order Pay)
-- INSERT -> Notify Admin ONLY
CREATE OR REPLACE FUNCTION public.handle_premium_request_insert_notification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_method TEXT := COALESCE(NEW.payment_method, '');
  v_actor_uuid UUID := NULL;
  v_user_name TEXT := COALESCE(NULLIF(trim(NEW.user_name), ''), 'রিসেলার');
  v_type TEXT;
  v_tag TEXT;
  v_entity TEXT;
  v_title TEXT;
  v_body TEXT;
  v_url TEXT;
  v_parts TEXT[];
BEGIN
  BEGIN
    IF COALESCE(NEW.user_id, '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      v_actor_uuid := NEW.user_id::uuid;
    END IF;

    v_parts := string_to_array(v_method, '|');

    IF v_method LIKE 'ADD_BALANCE|%' THEN
      v_type := 'add_balance_request';
      v_tag := 'WALLET';
      v_entity := 'add_balance';
      v_title := 'নতুন অ্যাড ব্যালেন্স রিকোয়েস্ট — ৳' || COALESCE(NEW.amount, 0)::text;
      v_body := v_user_name || ' · ' || COALESCE(NULLIF(v_parts[2], ''), 'MFS');
      v_url := '/admin/add-balance?status=pending';
    ELSIF v_method LIKE 'RECHARGE|%' THEN
      v_type := 'mobile_recharge_request';
      v_tag := 'WALLET';
      v_entity := 'mobile_recharge';
      v_title := 'নতুন মোবাইল রিচার্জ রিকোয়েস্ট — ৳' || COALESCE(NEW.amount, 0)::text;
      v_body := v_user_name || ' · ' || COALESCE(NULLIF(v_parts[2], ''), 'Operator') || ' (' || COALESCE(NULLIF(v_parts[3], ''), 'Prepaid') || ')';
      v_url := '/admin/mobile-recharge';
    ELSIF v_method LIKE 'WIFI_BILL|%' THEN
      v_type := 'wifi_bill_request';
      v_tag := 'WALLET';
      v_entity := 'wifi_bill';
      v_title := 'নতুন ওয়াইফাই বিল রিকোয়েস্ট — ৳' || COALESCE(NEW.amount, 0)::text;
      v_body := v_user_name || ' · ' || COALESCE(NULLIF(v_parts[2], ''), 'ISP');
      v_url := '/admin/mobile-recharge';
    ELSIF v_method LIKE 'FREELANCE|%' THEN
      v_type := 'freelance_order';
      v_tag := 'SERVICE';
      v_entity := 'freelance_order';
      v_title := 'নতুন ফ্রিল্যান্স সার্ভিস অর্ডার — ৳' || COALESCE(NEW.amount, 0)::text;
      v_body := v_user_name || ' · ' || COALESCE(NULLIF(v_parts[4], ''), 'সার্ভিস অর্ডার');
      v_url := '/admin/freelance-marketplace';
    ELSIF v_method LIKE 'COURSE%' THEN
      v_type := 'course_request';
      v_tag := 'SERVICE';
      v_entity := 'course_request';
      v_title := 'নতুন কোর্স এক্সেস অনুরোধ';
      v_body := v_user_name || CASE WHEN COALESCE(NEW.amount, 0) > 0 THEN ' · ৳' || NEW.amount::text ELSE ' · ফ্রি আবেদন' END;
      v_url := '/admin/course-settings';
    ELSIF v_method LIKE 'ECOM_ORDER|%' OR v_method LIKE 'ECOM_INQUIRY|%' THEN
      v_type := CASE WHEN v_method LIKE 'ECOM_INQUIRY|%' THEN 'ecommerce_inquiry' ELSE 'ecommerce_order' END;
      v_tag := 'SERVICE';
      v_entity := 'ecommerce_request';
      v_title := CASE WHEN v_method LIKE 'ECOM_INQUIRY|%' THEN 'নতুন ই-কমার্স ওয়েবসাইট পরামর্শ অনুরোধ' ELSE 'নতুন ই-কমার্স ওয়েবসাইট অর্ডার' END;
      v_body := v_user_name || ' · ' || COALESCE(NULLIF(v_parts[4], ''), 'প্যাকেজ');
      v_url := '/admin/ecommerce-website';
    ELSIF v_method LIKE 'ORDER_PAY|%' THEN
      v_type := 'order_payment_submitted';
      v_tag := 'ORDER';
      v_entity := 'order_payment';
      v_title := 'অর্ডার #' || COALESCE(NULLIF(v_parts[3], ''), COALESCE(NEW.payment_number, '')) || '-এর পেমেন্ট জমা হয়েছে';
      v_body := v_user_name || ' · ৳' || COALESCE(NEW.amount, 0)::text || ' · ' || COALESCE(NULLIF(v_parts[2], ''), 'MFS');
      v_url := '/admin/orders';
    ELSE
      v_type := 'video_request';
      v_tag := 'SERVICE';
      v_entity := 'video_request';
      v_title := 'নতুন প্রিমিয়াম ভিডিও এক্সেস অনুরোধ';
      v_body := v_user_name || ' · ৳' || COALESCE(NEW.amount, 0)::text;
      v_url := '/admin/video-settings';
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM public.admin_notifications
      WHERE entity_type = v_entity AND entity_id = NEW.id::text AND type = v_type
    ) THEN
      INSERT INTO public.admin_notifications (
        actor_id, actor_name, type, tag, title, body, entity_type, entity_id, url, severity
      ) VALUES (
        v_actor_uuid,
        v_user_name,
        v_type,
        v_tag,
        v_title,
        v_body,
        v_entity,
        NEW.id::text,
        v_url,
        'info'
      );
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'handle_premium_request_insert_notification error: %', SQLERRM;
  END;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_premium_requests_notify_admin_insert ON public.premium_video_requests;
CREATE TRIGGER trg_premium_requests_notify_admin_insert
  AFTER INSERT ON public.premium_video_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_premium_request_insert_notification();


-- UPDATE -> Notify ONLY specific customer on approved / rejected
CREATE OR REPLACE FUNCTION public.handle_premium_request_update_notification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_status TEXT := lower(COALESCE(NEW.status, ''));
  v_method TEXT := COALESCE(NEW.payment_method, '');
  v_user_uuid UUID;
  v_parts TEXT[];
  v_entity TEXT;
  v_title TEXT;
  v_body TEXT;
  v_url TEXT;
  v_severity TEXT;
  v_note TEXT := trim(COALESCE(NEW.admin_note, ''));
  v_note_json JSONB;
  v_clean_note TEXT := '';
BEGIN
  BEGIN
    IF OLD.status IS NOT DISTINCT FROM NEW.status THEN
      RETURN NEW;
    END IF;

    IF v_status NOT IN ('approved', 'rejected') THEN
      RETURN NEW;
    END IF;

    IF COALESCE(NEW.user_id, '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      RETURN NEW;
    END IF;
    v_user_uuid := NEW.user_id::uuid;

    v_severity := CASE WHEN v_status = 'approved' THEN 'success' ELSE 'error' END;
    v_parts := string_to_array(v_method, '|');

    IF v_note LIKE '{%' THEN
      BEGIN
        v_note_json := v_note::jsonb;
        v_clean_note := trim(COALESCE(v_note_json->>'admin_reply', ''));
      EXCEPTION WHEN OTHERS THEN
        v_clean_note := '';
      END;
    ELSE
      v_clean_note := left(v_note, 120);
    END IF;

    IF v_method LIKE 'ADD_BALANCE|%' THEN
      v_entity := 'add_balance';
      v_url := '/dashboard/add-balance';
      v_title := CASE WHEN v_status = 'approved'
        THEN 'আপনার ৳' || COALESCE(NEW.amount, 0)::text || ' ব্যালেন্স যোগ অনুমোদিত হয়েছে'
        ELSE 'আপনার ৳' || COALESCE(NEW.amount, 0)::text || ' ব্যালেন্স যোগ অনুরোধ বাতিল হয়েছে'
      END;
      v_body := CASE WHEN v_status = 'approved'
        THEN 'আপনার ওয়ালেটে ব্যালেন্স যুক্ত করা হয়েছে।'
        ELSE COALESCE(NULLIF(v_clean_note, ''), 'বিস্তারিত জানতে অ্যাড ব্যালেন্স পেজ দেখুন।')
      END;

    ELSIF v_method LIKE 'RECHARGE|%' THEN
      v_entity := 'mobile_recharge';
      v_url := '/dashboard/mobile-recharge';
      v_title := CASE WHEN v_status = 'approved'
        THEN '৳' || COALESCE(NEW.amount, 0)::text || ' মোবাইল রিচার্জ সফল হয়েছে'
        ELSE '৳' || COALESCE(NEW.amount, 0)::text || ' মোবাইল রিচার্জ বাতিল হয়েছে'
      END;
      v_body := COALESCE(NULLIF(v_parts[2], ''), 'মোবাইল রিচার্জ')
        || CASE WHEN v_clean_note <> '' THEN ' · ' || v_clean_note ELSE '' END;

    ELSIF v_method LIKE 'WIFI_BILL|%' THEN
      v_entity := 'wifi_bill';
      v_url := '/dashboard/mobile-recharge';
      v_title := CASE WHEN v_status = 'approved'
        THEN '৳' || COALESCE(NEW.amount, 0)::text || ' ওয়াইফাই বিল পরিশোধ সম্পন্ন হয়েছে'
        ELSE '৳' || COALESCE(NEW.amount, 0)::text || ' ওয়াইফাই বিল অনুরোধ বাতিল হয়েছে'
      END;
      v_body := COALESCE(NULLIF(v_parts[2], ''), 'WiFi Bill')
        || CASE WHEN v_clean_note <> '' THEN ' · ' || v_clean_note ELSE '' END;

    ELSIF v_method LIKE 'FREELANCE|%' THEN
      v_entity := 'freelance_order';
      v_url := '/dashboard/freelance';
      v_title := CASE WHEN v_status = 'approved'
        THEN 'আপনার ফ্রিল্যান্স অর্ডার অনুমোদিত হয়েছে'
        ELSE 'আপনার ফ্রিল্যান্স অর্ডার বাতিল হয়েছে'
      END;
      v_body := COALESCE(NULLIF(v_parts[4], ''), 'ফ্রিল্যান্স সার্ভিস')
        || CASE WHEN v_clean_note <> '' THEN ' · ' || v_clean_note ELSE '' END;

    ELSIF v_method LIKE 'COURSE%' THEN
      v_entity := 'course_request';
      v_url := '/dashboard/learning-videos';
      v_title := CASE WHEN v_status = 'approved'
        THEN 'আপনার কোর্স এক্সেস অনুমোদিত হয়েছে'
        ELSE 'আপনার কোর্স এক্সেস অনুরোধ বাতিল হয়েছে'
      END;
      v_body := CASE WHEN v_status = 'approved'
        THEN 'এখন লার্নিং ভিডিও সেকশন থেকে কোর্সগুলো দেখতে পারবেন।'
        ELSE COALESCE(NULLIF(v_clean_note, ''), 'বিস্তারিত জানতে কোর্স সেকশন দেখুন।')
      END;

    ELSIF v_method LIKE 'ECOM_ORDER|%' OR v_method LIKE 'ECOM_INQUIRY|%' THEN
      v_entity := 'ecommerce_request';
      v_url := '/dashboard/ecommerce-website';
      v_title := CASE WHEN v_status = 'approved'
        THEN 'আপনার ই-কমার্স ওয়েবসাইট অনুরোধ অনুমোদিত হয়েছে'
        ELSE 'আপনার ই-কমার্স ওয়েবসাইট অনুরোধ আপডেট হয়েছে'
      END;
      v_body := COALESCE(NULLIF(v_parts[4], ''), 'ই-কমার্স প্যাকেজ')
        || CASE WHEN v_clean_note <> '' THEN ' · ' || v_clean_note ELSE '' END;

    ELSIF v_method LIKE 'ORDER_PAY|%' THEN
      v_entity := 'order_payment';
      v_url := '/dashboard/orders?openInvoice=' || COALESCE(NULLIF(v_parts[3], ''), COALESCE(NEW.payment_number, ''));
      v_title := CASE WHEN v_status = 'approved'
        THEN 'অর্ডার #' || COALESCE(NULLIF(v_parts[3], ''), '') || '-এর পেমেন্ট যাচাই সম্পন্ন'
        ELSE 'অর্ডার #' || COALESCE(NULLIF(v_parts[3], ''), '') || '-এর পেমেন্ট বাতিল হয়েছে'
      END;
      v_body := COALESCE(NULLIF(v_clean_note, ''), CASE WHEN v_status = 'approved' THEN 'পেমেন্ট নিশ্চিত করা হয়েছে।' ELSE 'সঠিক পেমেন্ট তথ্যসহ পুনরায় চেষ্টা করুন।' END);

    ELSE
      v_entity := 'video_request';
      v_url := '/dashboard/subscriptions';
      v_title := CASE WHEN v_status = 'approved'
        THEN 'আপনার প্রিমিয়াম ভিডিও এক্সেস অনুমোদিত হয়েছে'
        ELSE 'আপনার প্রিমিয়াম ভিডিও অনুরোধ বাতিল হয়েছে'
      END;
      v_body := CASE WHEN v_status = 'approved'
        THEN 'ভিআইপি ভিডিও ও গ্রুপ এক্সেস এখন চালু রয়েছে।'
        ELSE COALESCE(NULLIF(v_clean_note, ''), 'বিস্তারিত জানতে সাবস্ক্রিপশন পেজ দেখুন।')
      END;
    END IF;

    INSERT INTO public.user_notifications (
      user_id, type, title, body, entity_type, entity_id, url, severity
    ) VALUES (
      v_user_uuid,
      v_entity || '_' || v_status,
      v_title,
      v_body,
      v_entity,
      NEW.id::text,
      v_url,
      v_severity
    );
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'handle_premium_request_update_notification error: %', SQLERRM;
  END;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_premium_requests_notify_customer_update ON public.premium_video_requests;
CREATE TRIGGER trg_premium_requests_notify_customer_update
  AFTER UPDATE ON public.premium_video_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_premium_request_update_notification();


-- 5G. PROFILES: INSERT -> Notify Admin ONLY when non-admin user signs up
CREATE OR REPLACE FUNCTION public.handle_profile_insert_notification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_name TEXT;
BEGIN
  BEGIN
    IF COALESCE(lower(NEW.role), 'reseller') = 'admin' THEN
      RETURN NEW;
    END IF;

    v_name := COALESCE(NULLIF(trim(NEW.personal_name), ''), NULLIF(trim(NEW.business_name), ''), 'নতুন রিসেলার');

    IF NOT EXISTS (
      SELECT 1 FROM public.admin_notifications
      WHERE entity_type = 'profile' AND entity_id = NEW.id::text AND type = 'new_user'
    ) THEN
      INSERT INTO public.admin_notifications (
        actor_id, actor_name, type, tag, title, body, entity_type, entity_id, url, severity
      ) VALUES (
        NEW.id,
        v_name,
        'new_user',
        'USER',
        'নতুন রিসেলার যুক্ত হয়েছেন',
        v_name || CASE WHEN COALESCE(trim(NEW.district), '') <> '' THEN ' · ' || trim(NEW.district) ELSE '' END,
        'profile',
        NEW.id::text,
        '/admin/users?user=' || NEW.id::text,
        'info'
      );
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'handle_profile_insert_notification error: %', SQLERRM;
  END;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_notify_admin_insert ON public.profiles;
CREATE TRIGGER trg_profiles_notify_admin_insert
  AFTER INSERT ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_profile_insert_notification();

-- -------------------------------------------------------------------------------------
-- 6. ADMIN BROADCAST / DIRECT NOTIFICATION RPCs & CONTACT INQUIRY RPC
-- -------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.admin_send_user_notification(
  p_target_type TEXT,
  p_target_user_id UUID DEFAULT NULL,
  p_title TEXT DEFAULT '',
  p_body TEXT DEFAULT '',
  p_severity TEXT DEFAULT 'info',
  p_url TEXT DEFAULT '/dashboard'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_batch_id TEXT := gen_random_uuid()::text;
  v_title TEXT := left(trim(COALESCE(p_title, '')), 140);
  v_body TEXT := left(trim(COALESCE(p_body, '')), 1000);
  v_severity TEXT := CASE
    WHEN lower(COALESCE(p_severity, 'info')) IN ('info', 'important', 'offer', 'alert', 'success', 'warning', 'error')
      THEN lower(COALESCE(p_severity, 'info'))
    ELSE 'info'
  END;
  v_url TEXT := COALESCE(NULLIF(trim(COALESCE(p_url, '')), ''), '/dashboard');
  v_count INT := 0;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'অনুমতি নেই: শুধুমাত্র অ্যাডমিন নোটিফিকেশন পাঠাতে পারবেন।';
  END IF;

  IF v_title = '' OR v_body = '' THEN
    RAISE EXCEPTION 'শিরোনাম ও বিস্তারিত বার্তা আবশ্যক।';
  END IF;

  IF p_target_type = 'user' THEN
    IF p_target_user_id IS NULL THEN
      RAISE EXCEPTION 'নির্দিষ্ট ইউজার নির্বাচন করুন।';
    END IF;

    INSERT INTO public.user_notifications (
      user_id, type, title, body, entity_type, entity_id, url, severity
    ) VALUES (
      p_target_user_id,
      'admin_direct',
      v_title,
      v_body,
      'admin_broadcast',
      v_batch_id,
      v_url,
      v_severity
    );
    v_count := 1;
  ELSIF p_target_type = 'all' THEN
    INSERT INTO public.user_notifications (
      user_id, type, title, body, entity_type, entity_id, url, severity
    )
    SELECT
      p.id,
      'admin_broadcast',
      v_title,
      v_body,
      'admin_broadcast',
      v_batch_id,
      v_url,
      v_severity
    FROM public.profiles p
    WHERE COALESCE(lower(p.role), 'reseller') <> 'admin';

    GET DIAGNOSTICS v_count = ROW_COUNT;
  ELSE
    RAISE EXCEPTION 'অবৈধ প্রাপকের ধরন: %', p_target_type;
  END IF;

  RETURN jsonb_build_object(
    'batch_id', v_batch_id,
    'inserted_count', v_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_send_user_notification(TEXT, UUID, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_send_user_notification(TEXT, UUID, TEXT, TEXT, TEXT, TEXT) TO authenticated;


CREATE OR REPLACE FUNCTION public.admin_get_sent_notifications_history(p_limit INT DEFAULT 60)
RETURNS TABLE (
  batch_id TEXT,
  target_type TEXT,
  target_user_id UUID,
  target_user_name TEXT,
  target_user_email TEXT,
  title TEXT,
  body TEXT,
  severity TEXT,
  url TEXT,
  recipient_count BIGINT,
  created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'অনুমতি নেই।';
  END IF;

  RETURN QUERY
  SELECT
    COALESCE(un.entity_id, un.id::text) AS batch_id,
    CASE WHEN MAX(un.type) = 'admin_direct' THEN 'user' ELSE 'all' END AS target_type,
    CASE WHEN MAX(un.type) = 'admin_direct' THEN MIN(un.user_id) ELSE NULL END AS target_user_id,
    CASE WHEN MAX(un.type) = 'admin_direct'
      THEN MAX(COALESCE(p.personal_name, p.business_name, p.email, 'নির্দিষ্ট ইউজার'))
      ELSE NULL
    END AS target_user_name,
    CASE WHEN MAX(un.type) = 'admin_direct' THEN MAX(p.email) ELSE NULL END AS target_user_email,
    MAX(un.title) AS title,
    MAX(un.body) AS body,
    MAX(un.severity) AS severity,
    MAX(un.url) AS url,
    COUNT(*)::BIGINT AS recipient_count,
    MAX(un.created_at) AS created_at
  FROM public.user_notifications un
  LEFT JOIN public.profiles p ON p.id = un.user_id
  WHERE un.entity_type = 'admin_broadcast'
  GROUP BY COALESCE(un.entity_id, un.id::text)
  ORDER BY MAX(un.created_at) DESC
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 60), 200));
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_sent_notifications_history(INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_get_sent_notifications_history(INT) TO authenticated;


CREATE OR REPLACE FUNCTION public.admin_delete_sent_notification_batch(p_batch_id TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'অনুমতি নেই।';
  END IF;

  DELETE FROM public.user_notifications
  WHERE entity_type = 'admin_broadcast'
    AND (entity_id = p_batch_id OR id::text = p_batch_id);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_delete_sent_notification_batch(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_delete_sent_notification_batch(TEXT) TO authenticated;


-- Update public contact inquiry RPC to use clean admin_notifications columns
CREATE OR REPLACE FUNCTION public.submit_contact_inquiry_public(
  p_name TEXT,
  p_phone TEXT,
  p_email TEXT DEFAULT '',
  p_message TEXT DEFAULT ''
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_name TEXT := left(trim(COALESCE(p_name, '')), 100);
  v_phone TEXT := left(trim(COALESCE(p_phone, '')), 30);
  v_email TEXT := left(trim(COALESCE(p_email, '')), 120);
  v_message TEXT := left(trim(COALESCE(p_message, '')), 1500);
  v_digits TEXT;
  v_body TEXT;
BEGIN
  IF v_name = '' OR v_phone = '' OR v_message = '' THEN
    RAISE EXCEPTION 'নাম, মোবাইল নম্বর এবং বার্তা আবশ্যক।';
  END IF;

  v_digits := regexp_replace(v_phone, '\D', '', 'g');
  IF length(v_digits) < 10 THEN
    RAISE EXCEPTION 'সঠিক মোবাইল নম্বর প্রদান করুন।';
  END IF;

  v_body := v_name || ' · ' || left(v_message, 200);

  INSERT INTO public.admin_notifications (
    actor_name, type, tag, entity_type, entity_id, title, body, url, severity, is_read
  ) VALUES (
    v_name,
    'contact_inquiry',
    'MESSAGE',
    'contact_inquiry',
    'contact-' || extract(epoch from now())::bigint::text || '-' || substr(md5(random()::text), 1, 4),
    'হোমপেজ থেকে নতুন যোগাযোগ বার্তা',
    v_body,
    '/admin/support',
    'info',
    false
  );
END;
$$;

REVOKE ALL ON FUNCTION public.submit_contact_inquiry_public(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_contact_inquiry_public(TEXT, TEXT, TEXT, TEXT) TO anon, authenticated, service_role;

-- -------------------------------------------------------------------------------------
-- 7. CLEANUP FUNCTION (Read notifications > 60 days; conditional pg_cron if installed)
-- -------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.cleanup_old_notifications()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  DELETE FROM public.user_notifications
  WHERE is_read = true AND created_at < (now() - INTERVAL '60 days');

  DELETE FROM public.admin_notifications
  WHERE is_read = true AND created_at < (now() - INTERVAL '60 days');
END;
$$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule('bexo_cleanup_old_notifications')
    WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'bexo_cleanup_old_notifications');

    PERFORM cron.schedule(
      'bexo_cleanup_old_notifications',
      '0 3 * * *',
      'SELECT public.cleanup_old_notifications();'
    );
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'Optional pg_cron schedule skipped: %', SQLERRM;
END $$;
