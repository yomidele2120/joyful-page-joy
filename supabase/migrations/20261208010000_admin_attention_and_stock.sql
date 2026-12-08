-- 1) Admin "waiting for you" list: more queues, and each line says which section to open (tab + sub-section).
-- 2) Sellers cannot list a product with 0 stock (preorders are exempt).
-- 3) When a product's stock runs out the seller gets a notification that opens the "Add stock / Delete" choice.
-- Safe to run more than once.

-- Counts one queue; a table or column that does not exist yet counts as 0 instead of breaking the whole list.
CREATE OR REPLACE FUNCTION public.admin_safe_count(_sql text) RETURNS bigint
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE _n bigint;
BEGIN
  EXECUTE _sql INTO _n;
  RETURN COALESCE(_n, 0);
EXCEPTION WHEN undefined_table OR undefined_column OR undefined_function THEN
  RETURN 0;
END $$;
REVOKE ALL ON FUNCTION public.admin_safe_count(text) FROM PUBLIC, anon, authenticated;

-- Admin only. Counts are read live, so a line disappears the moment the last item in it is dealt with.
CREATE OR REPLACE FUNCTION public.admin_pending_approvals() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.ad_is_admin() THEN RAISE EXCEPTION 'Admins only.'; END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object('key', x.k, 'label', x.l, 'count', x.n, 'tab', x.t, 'sub', x.s) ORDER BY x.ord)
    FROM (VALUES
      ('suppliers',   'Suppliers waiting for approval',
        public.admin_safe_count('select count(*) from public.vendors where coalesce(is_approved, false) = false'), 'suppliers', NULL::text, 1),
      ('verification','Supplier documents waiting for review',
        public.admin_safe_count('select count(*) from public.vendor_verification_requests where status = ''pending'''), 'marketplace', 'verification', 2),
      ('preorders',   'Preorder products waiting for approval',
        public.admin_safe_count('select count(*) from public.products where is_preorder and not coalesce(preorder_approved, false)'), 'marketplace', 'listings', 3),
      ('ads',         'Vendor ads waiting for approval',
        public.admin_safe_count('select count(*) from public.vendor_advertising_campaigns where status = ''pending_review'''), 'vendor-ads', NULL::text, 4),
      ('ad_words',    'Ad wording waiting for review',
        public.admin_safe_count('select count(*) from public.vendor_advertising_campaigns where message_review = ''pending'''), 'vendor-ads', NULL::text, 5),
      ('ad_boosts',   'Ad boost payments to review',
        public.admin_safe_count('select count(*) from public.ad_boost_payments where status = ''needs_review'''), 'vendor-ads', NULL::text, 6),
      ('support',     'Support requests waiting for a reply',
        public.admin_safe_count('select count(*) from public.support_tickets where status = ''open'''), 'marketplace', 'support', 7),
      ('disputes',    'Buyer disputes to review',
        public.admin_safe_count('select count(*) from public.disputes where status in (''open'', ''seller_responded'', ''under_review'')'), 'marketplace', 'disputes', 8),
      ('delivery',    'Delivery disputes to resolve',
        public.admin_safe_count('select count(*) from public.order_shipments where status = ''disputed'''), 'disputes', NULL::text, 9),
      ('requests',    'Cancellation and refund requests',
        public.admin_safe_count('select count(*) from public.order_requests where status in (''requested'', ''approved'')'), 'marketplace', 'requests', 10),
      ('refunds',     'Refunds to send',
        public.admin_safe_count('select count(*) from public.refunds where status in (''to_process'', ''failed'')'), 'disputes', NULL::text, 11),
      ('risk',        'Risk flags to review',
        public.admin_safe_count('select count(*) from public.risk_flags where status in (''open'', ''reviewing'')'), 'risk-review', NULL::text, 12)
    ) AS x(k, l, n, t, s, ord)
    WHERE x.n > 0
  ), '[]'::jsonb);
END $$;
REVOKE ALL ON FUNCTION public.admin_pending_approvals() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_pending_approvals() TO authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- Stock
-- ---------------------------------------------------------------------------------------------------------------
-- "Leave it sold out": the seller has seen the sold-out notice and chose to keep the product listed as sold out.
-- It resets by itself the moment stock is added.
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS soldout_ack boolean NOT NULL DEFAULT false;

ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_type_check
  CHECK (type IN ('follow', 'like', 'comment', 'new_post', 'message', 'inquiry', 'quote', 'review',
                  'order', 'payment', 'bnpl', 'preorder', 'dispute', 'support', 'account', 'stock'));

-- A seller cannot list a new product with no stock. Preorders are exempt (they sell before the goods arrive),
-- and admins / backend jobs (no signed-in user) are trusted, as for the preorder guard.
CREATE OR REPLACE FUNCTION public.products_guard_stock_insert() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR public.has_role(auth.uid(), 'admin') THEN RETURN NEW; END IF;
  IF NOT COALESCE(NEW.is_preorder, false) AND COALESCE(NEW.stock_quantity, 0) < 1 THEN
    RAISE EXCEPTION 'Enter how many you have in stock (at least 1). A product with no stock cannot be listed.';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_products_guard_stock ON public.products;
CREATE TRIGGER trg_products_guard_stock BEFORE INSERT ON public.products
  FOR EACH ROW EXECUTE FUNCTION public.products_guard_stock_insert();

-- When stock runs out (an order took the last one, or the seller set it to 0) the seller is notified once.
-- The link opens the product with two clear choices: add stock, or delete it. When stock comes back the "left as sold out"
-- choice is cleared, so the next sell-out notifies again.
CREATE OR REPLACE FUNCTION public.products_stock_watch() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _owner uuid;
BEGIN
  IF COALESCE(NEW.stock_quantity, 0) > 0 THEN
    NEW.soldout_ack := false;
  ELSIF COALESCE(OLD.stock_quantity, 0) > 0 AND NOT COALESCE(NEW.is_preorder, false) THEN
    NEW.soldout_ack := false;
    SELECT user_id INTO _owner FROM public.vendors WHERE id = NEW.vendor_id;
    PERFORM public.notify_user(
      _owner, 'stock',
      '"' || NEW.name || '" is out of stock. Add stock or delete it.',
      '/supplier-dashboard?tab=products&restock=' || NEW.id::text,
      NEW.vendor_id, NULL);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_products_stock_watch ON public.products;
CREATE TRIGGER trg_products_stock_watch BEFORE UPDATE OF stock_quantity ON public.products
  FOR EACH ROW WHEN (OLD.stock_quantity IS DISTINCT FROM NEW.stock_quantity)
  EXECUTE FUNCTION public.products_stock_watch();
