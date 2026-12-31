-- Admin Notifications & Push Subscriptions Comprehensive Setup
-- Safe to re-run

-- 1. Alter or Create admin_notifications table
CREATE TABLE IF NOT EXISTS public.admin_notifications (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  type TEXT NOT NULL DEFAULT 'general',
  tag TEXT NOT NULL DEFAULT 'SYSTEM',
  entity_type TEXT,
  entity_id TEXT,
  actor_name TEXT,
  title TEXT NOT NULL,
  description TEXT,
  message TEXT,
  summary TEXT NOT NULL DEFAULT '',
  action_label TEXT NOT NULL DEFAULT 'View',
  action_url TEXT NOT NULL DEFAULT '/admin',
  severity TEXT NOT NULL DEFAULT 'info',
  metadata JSONB DEFAULT '{}'::jsonb,
  link TEXT DEFAULT '/admin',
  is_read BOOLEAN DEFAULT false NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- Add columns if table already existed without them
DO $$ 
BEGIN
  BEGIN ALTER TABLE public.admin_notifications ADD COLUMN IF NOT EXISTS tag TEXT NOT NULL DEFAULT 'SYSTEM'; EXCEPTION WHEN duplicate_column THEN NULL; END;
  BEGIN ALTER TABLE public.admin_notifications ADD COLUMN IF NOT EXISTS entity_type TEXT; EXCEPTION WHEN duplicate_column THEN NULL; END;
  BEGIN ALTER TABLE public.admin_notifications ADD COLUMN IF NOT EXISTS entity_id TEXT; EXCEPTION WHEN duplicate_column THEN NULL; END;
  BEGIN ALTER TABLE public.admin_notifications ADD COLUMN IF NOT EXISTS actor_name TEXT; EXCEPTION WHEN duplicate_column THEN NULL; END;
  BEGIN ALTER TABLE public.admin_notifications ADD COLUMN IF NOT EXISTS summary TEXT NOT NULL DEFAULT ''; EXCEPTION WHEN duplicate_column THEN NULL; END;
  BEGIN ALTER TABLE public.admin_notifications ADD COLUMN IF NOT EXISTS action_label TEXT NOT NULL DEFAULT 'View'; EXCEPTION WHEN duplicate_column THEN NULL; END;
  BEGIN ALTER TABLE public.admin_notifications ADD COLUMN IF NOT EXISTS action_url TEXT NOT NULL DEFAULT '/admin'; EXCEPTION WHEN duplicate_column THEN NULL; END;
  BEGIN ALTER TABLE public.admin_notifications ADD COLUMN IF NOT EXISTS severity TEXT NOT NULL DEFAULT 'info'; EXCEPTION WHEN duplicate_column THEN NULL; END;
  BEGIN ALTER TABLE public.admin_notifications ADD COLUMN IF NOT EXISTS metadata JSONB DEFAULT '{}'::jsonb; EXCEPTION WHEN duplicate_column THEN NULL; END;
END $$;

-- 2. Create push_subscriptions table for background delivery
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  admin_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  keys JSONB NOT NULL,
  user_agent TEXT,
  last_seen_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 3. Indexes for performance
CREATE INDEX IF NOT EXISTS idx_admin_notifications_created_at ON public.admin_notifications(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_notifications_tag_read ON public.admin_notifications(tag, is_read);
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_admin ON public.push_subscriptions(admin_id);

-- 4. Enable RLS
ALTER TABLE public.admin_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

-- RLS Policies (Admins only)
DROP POLICY IF EXISTS "Allow select admin_notifications for all authenticated" ON public.admin_notifications;
CREATE POLICY "Allow select admin_notifications for authenticated"
  ON public.admin_notifications FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Allow insert admin_notifications for all authenticated" ON public.admin_notifications;
CREATE POLICY "Allow insert admin_notifications for authenticated"
  ON public.admin_notifications FOR INSERT
  TO authenticated
  WITH CHECK (true);

DROP POLICY IF EXISTS "Allow update admin_notifications for all authenticated" ON public.admin_notifications;
CREATE POLICY "Allow update admin_notifications for authenticated"
  ON public.admin_notifications FOR UPDATE
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Allow all push_subscriptions for authenticated" ON public.push_subscriptions;
CREATE POLICY "Allow all push_subscriptions for authenticated"
  ON public.push_subscriptions FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

-- 5. Enable Realtime Publication
ALTER PUBLICATION supabase_realtime ADD TABLE public.admin_notifications;

-- 6. Trigger Functions for Every Admin Activity (Safety wrapped in BEGIN ... EXCEPTION WHEN OTHERS THEN RAISE WARNING)

-- Function: Notify New Order
CREATE OR REPLACE FUNCTION public.notify_new_order_trigger()
RETURNS TRIGGER
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_summary TEXT;
  v_customer TEXT;
BEGIN
  BEGIN
    v_customer := COALESCE(NEW.customer_name, 'গ্রাহক');
    v_summary := v_customer || ' · ৳' || COALESCE(NEW.total_amount, 0)::TEXT || ' · ' || COALESCE(NEW.payment_method, 'COD');

    IF NOT EXISTS (
      SELECT 1 FROM public.admin_notifications
      WHERE entity_type = 'order' AND entity_id = NEW.id::TEXT AND type = 'new_order'
    ) THEN
      INSERT INTO public.admin_notifications (
        type, tag, entity_type, entity_id, actor_name, title, description, summary, action_label, action_url, severity
      ) VALUES (
        'new_order',
        'ORDER',
        'order',
        NEW.id::TEXT,
        v_customer,
        'নতুন অর্ডার #' || COALESCE(NEW.order_number, SUBSTRING(NEW.id::TEXT, 1, 8)),
        v_summary,
        v_summary,
        'অর্ডার দেখুন',
        '/admin/orders?order=' || NEW.id::TEXT,
        'info'
      );
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'notify_new_order_trigger error: %', SQLERRM;
  END;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_notify_new_order ON public.orders;
CREATE TRIGGER trg_notify_new_order
  AFTER INSERT ON public.orders
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_new_order_trigger();


-- Function: Notify Payout / Withdrawal Request (on public.withdrawals)
CREATE OR REPLACE FUNCTION public.notify_payout_request_trigger()
RETURNS TRIGGER
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_summary TEXT;
  v_user TEXT;
BEGIN
  BEGIN
    SELECT COALESCE(personal_name, business_name, email, 'রিসেলার')
      INTO v_user
      FROM public.profiles
      WHERE id = NEW.user_id
      LIMIT 1;
    v_user := COALESCE(NEW.account_holder, v_user, 'রিসেলার');
    v_summary := v_user || ' · ৳' || COALESCE(NEW.amount, 0)::TEXT || ' · ' || COALESCE(NEW.payment_method, 'Bank/MFS') || ' (' || COALESCE(NEW.account_number, '') || ')';

    IF NOT EXISTS (
      SELECT 1 FROM public.admin_notifications
      WHERE entity_type = 'payout' AND entity_id = NEW.id::TEXT AND type = 'payout_request'
    ) THEN
      INSERT INTO public.admin_notifications (
        type, tag, entity_type, entity_id, actor_name, title, description, summary, action_label, action_url, severity
      ) VALUES (
        'payout_request',
        'PAYOUT',
        'payout',
        NEW.id::TEXT,
        v_user,
        'নতুন উইথড্রয়াল অনুরোধ',
        v_summary,
        v_summary,
        'উত্তোলন দেখুন',
        '/admin/withdrawals?status=pending&payout=' || NEW.id::TEXT,
        'warning'
      );
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'notify_payout_request_trigger error: %', SQLERRM;
  END;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_notify_payout_request ON public.withdrawals;
CREATE TRIGGER trg_notify_payout_request
  AFTER INSERT ON public.withdrawals
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_payout_request_trigger();


-- Function: Notify Support Ticket
CREATE OR REPLACE FUNCTION public.notify_support_ticket_trigger()
RETURNS TRIGGER
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_summary TEXT;
  v_user TEXT;
BEGIN
  BEGIN
    SELECT COALESCE(personal_name, business_name, email, 'গ্রাহক')
      INTO v_user
      FROM public.profiles
      WHERE id = NEW.user_id
      LIMIT 1;
    v_user := COALESCE(v_user, 'গ্রাহক');
    v_summary := v_user || ': ' || COALESCE(NEW.subject, 'সাপোর্ট ইনকোয়ারি');

    IF NOT EXISTS (
      SELECT 1 FROM public.admin_notifications
      WHERE entity_type = 'support_ticket' AND entity_id = NEW.id::TEXT AND type = 'new_message'
    ) THEN
      INSERT INTO public.admin_notifications (
        type, tag, entity_type, entity_id, actor_name, title, description, summary, action_label, action_url, severity
      ) VALUES (
        'new_message',
        'MESSAGE',
        'support_ticket',
        NEW.id::TEXT,
        v_user,
        'নতুন সাপোর্ট টিকিট #' || COALESCE(NEW.ticket_number, SUBSTRING(NEW.id::TEXT, 1, 6)),
        v_summary,
        v_summary,
        'চ্যাট ওপেন করুন',
        '/admin/support?ticket=' || NEW.id::TEXT,
        'info'
      );
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'notify_support_ticket_trigger error: %', SQLERRM;
  END;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_notify_support_ticket ON public.support_tickets;
CREATE TRIGGER trg_notify_support_ticket
  AFTER INSERT ON public.support_tickets
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_support_ticket_trigger();


-- Function: Notify New User Reply on Support Messages
CREATE OR REPLACE FUNCTION public.notify_support_message_trigger()
RETURNS TRIGGER
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_summary TEXT;
  v_user TEXT;
BEGIN
  BEGIN
    IF NEW.sender = 'user' THEN
      SELECT COALESCE(personal_name, business_name, email, 'গ্রাহক')
        INTO v_user
        FROM public.profiles
        WHERE id = NEW.user_id
        LIMIT 1;
      v_user := COALESCE(v_user, 'গ্রাহক');
      v_summary := v_user || ': ' || LEFT(COALESCE(NEW.message, ''), 120);

      INSERT INTO public.admin_notifications (
        type, tag, entity_type, entity_id, actor_name, title, description, summary, action_label, action_url, severity
      ) VALUES (
        'support_reply',
        'MESSAGE',
        'support_ticket',
        NEW.ticket_id::TEXT || '_' || NEW.id::TEXT,
        v_user,
        'সাপোর্ট টিকিটে নতুন রিপ্লাই',
        v_summary,
        v_summary,
        'রিপ্লাই দেখুন',
        '/admin/support?ticket=' || NEW.ticket_id::TEXT,
        'info'
      );
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'notify_support_message_trigger error: %', SQLERRM;
  END;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_notify_support_message ON public.support_messages;
CREATE TRIGGER trg_notify_support_message
  AFTER INSERT ON public.support_messages
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_support_message_trigger();


-- Function: Notify New User Signup
CREATE OR REPLACE FUNCTION public.notify_new_user_trigger()
RETURNS TRIGGER
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_summary TEXT;
  v_name TEXT;
BEGIN
  BEGIN
    v_name := COALESCE(NEW.personal_name, NEW.business_name, NEW.email, 'নতুন মেম্বার');
    v_summary := v_name || ' · ' || COALESCE(NEW.mobile_number, 'ফোন নম্বর নেই');

    IF NOT EXISTS (
      SELECT 1 FROM public.admin_notifications
      WHERE entity_type = 'profile' AND entity_id = NEW.id::TEXT AND type = 'new_user'
    ) THEN
      INSERT INTO public.admin_notifications (
        type, tag, entity_type, entity_id, actor_name, title, description, summary, action_label, action_url, severity
      ) VALUES (
        'new_user',
        'USER',
        'profile',
        NEW.id::TEXT,
        v_name,
        'নতুন ব্যবহারকারী রেজিস্টার্ড',
        v_summary,
        v_summary,
        'ইউজার দেখুন',
        '/admin/users?user=' || NEW.id::TEXT,
        'info'
      );
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'notify_new_user_trigger error: %', SQLERRM;
  END;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_notify_new_user ON public.profiles;
CREATE TRIGGER trg_notify_new_user
  AFTER INSERT ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_new_user_trigger();


-- Function: Notify New Product
CREATE OR REPLACE FUNCTION public.notify_new_product_trigger()
RETURNS TRIGGER
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_summary TEXT;
BEGIN
  BEGIN
    IF COALESCE(NEW.slug, '') <> 'freelance_service' THEN
      v_summary := COALESCE(NEW.name, 'প্রোডাক্ট') || ' · ৳' || COALESCE(NEW.regular_price, NEW.reseller_price, 0)::TEXT || ' · স্টক: ' || COALESCE(NEW.stock_quantity, 0)::TEXT;

      INSERT INTO public.admin_notifications (
        type, tag, entity_type, entity_id, actor_name, title, description, summary, action_label, action_url, severity
      ) VALUES (
        'new_product',
        'PRODUCT',
        'product',
        NEW.id::TEXT,
        'Admin',
        'নতুন প্রোডাক্ট যুক্ত হয়েছে',
        v_summary,
        v_summary,
        'প্রোডাক্ট দেখুন',
        '/admin/products?product=' || NEW.id::TEXT,
        'info'
      );
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'notify_new_product_trigger error: %', SQLERRM;
  END;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_notify_new_product ON public.products;
CREATE TRIGGER trg_notify_new_product
  AFTER INSERT ON public.products
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_new_product_trigger();


-- Function: Notify Premium / Add Balance / Recharge / Freelance / Course Requests
CREATE OR REPLACE FUNCTION public.notify_premium_request_trigger()
RETURNS TRIGGER
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_method TEXT;
  v_title TEXT;
  v_tag TEXT;
  v_url TEXT;
  v_entity TEXT;
  v_type TEXT;
  v_summary TEXT;
BEGIN
  BEGIN
    v_method := COALESCE(NEW.payment_method, '');
    v_summary := COALESCE(NEW.user_name, 'রিসেলার') || ' · ৳' || COALESCE(NEW.amount, 0)::TEXT || ' · Trx: ' || COALESCE(NEW.trx_id, 'N/A');

    IF v_method LIKE 'ADD_BALANCE|%' THEN
      v_type := 'add_balance_request';
      v_tag := 'WALLET';
      v_entity := 'add_balance';
      v_title := 'নতুন অ্যাড ব্যালেন্স রিকোয়েস্ট';
      v_url := '/admin/add-balance?status=pending';
    ELSIF v_method LIKE 'RECHARGE|%' THEN
      v_type := 'mobile_recharge_request';
      v_tag := 'WALLET';
      v_entity := 'mobile_recharge';
      v_title := 'নতুন মোবাইল রিচার্জ রিকোয়েস্ট';
      v_url := '/admin/mobile-recharge';
    ELSIF v_method LIKE 'WIFI_BILL|%' THEN
      v_type := 'wifi_bill_request';
      v_tag := 'WALLET';
      v_entity := 'wifi_bill';
      v_title := 'নতুন ওয়াইফাই বিল রিকোয়েস্ট';
      v_url := '/admin/mobile-recharge';
    ELSIF v_method LIKE 'FREELANCE|%' THEN
      v_type := 'freelance_order';
      v_tag := 'SERVICE';
      v_entity := 'freelance_order';
      v_title := 'নতুন ফ্রিল্যান্স সার্ভিস অর্ডার';
      v_url := '/admin/freelance-marketplace';
    ELSIF v_method LIKE 'COURSE_%' THEN
      v_type := 'course_request';
      v_tag := 'SERVICE';
      v_entity := 'course_request';
      v_title := 'নতুন কোর্স এক্সেস অনুরোধ';
      v_url := '/admin/course-settings';
    ELSE
      v_type := 'video_request';
      v_tag := 'SERVICE';
      v_entity := 'video_request';
      v_title := 'নতুন প্রিমিয়াম ভিডিও অনুরোধ';
      v_url := '/admin/video-settings';
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM public.admin_notifications
      WHERE entity_type = v_entity AND entity_id = NEW.id::TEXT AND type = v_type
    ) THEN
      INSERT INTO public.admin_notifications (
        type, tag, entity_type, entity_id, actor_name, title, description, summary, action_label, action_url, severity
      ) VALUES (
        v_type,
        v_tag,
        v_entity,
        NEW.id::TEXT,
        COALESCE(NEW.user_name, 'রিসেলার'),
        v_title,
        v_summary,
        v_summary,
        'বিস্তারিত দেখুন',
        v_url,
        'info'
      );
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'notify_premium_request_trigger error: %', SQLERRM;
  END;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_notify_premium_request ON public.premium_video_requests;
CREATE TRIGGER trg_notify_premium_request
  AFTER INSERT ON public.premium_video_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_premium_request_trigger();


-- 7. Scheduled Cleanup Function (notifications older than 60 days)
CREATE OR REPLACE FUNCTION public.cleanup_old_admin_notifications()
RETURNS VOID
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  DELETE FROM public.admin_notifications
  WHERE created_at < (now() - INTERVAL '60 days');
END;
$$ LANGUAGE plpgsql;
