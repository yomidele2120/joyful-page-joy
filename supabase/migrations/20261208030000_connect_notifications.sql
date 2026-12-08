-- Connects things that were not talking to each other. Safe to run more than once.
--  1) Admin notices about ads / seasonal banners linked to /admin?tab=advertising, a tab that does not exist (blank page).
--     They now open Vendor ads, and the seasonal banner notices open Flyers.
--  2) A seller is told when an admin rejects or withdraws the approval of a preorder listing (approval was already told).
--  3) A supplier is told when an admin approves their account, or sets it back to review.

-- 1) ----------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ad_notify_admins(_message text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _a uuid; _link text;
BEGIN
  _link := CASE WHEN _message LIKE 'The seasonal hero banners%' THEN '/admin?tab=flyers' ELSE '/admin?tab=vendor-ads' END;
  FOR _a IN SELECT user_id FROM public.user_roles WHERE role = 'admin' LOOP
    PERFORM public.notify_user(_a, 'account', _message, _link, NULL, NULL);
  END LOOP;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'ad_notify_admins failed: %', SQLERRM;
END $$;
REVOKE ALL ON FUNCTION public.ad_notify_admins(text) FROM PUBLIC, anon, authenticated;

UPDATE public.notifications SET link = '/admin?tab=flyers'
 WHERE link = '/admin?tab=advertising' AND message LIKE 'The seasonal hero banners%';
UPDATE public.notifications SET link = '/admin?tab=vendor-ads' WHERE link = '/admin?tab=advertising';

-- 2) ----------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.notify_preorder_decision() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _owner uuid; _link text;
BEGIN
  -- Only when an admin did it: a seller switching their own preorder off needs no notice.
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN RETURN NEW; END IF;
  SELECT user_id INTO _owner FROM public.vendors WHERE id = NEW.vendor_id;
  IF OLD.is_preorder AND NOT NEW.is_preorder THEN
    -- Rejected: it is now an ordinary listing. With no stock it shows as sold out, so open the add-stock choice.
    _link := CASE WHEN COALESCE(NEW.stock_quantity, 0) <= 0
                  THEN '/supplier-dashboard?tab=products&restock=' || NEW.id::text ELSE '/supplier-dashboard?tab=products' END;
    PERFORM public.notify_user(_owner, 'preorder',
      'Your preorder listing "' || left(NEW.name, 60) || '" was not approved, so it is now an ordinary listing.'
        || CASE WHEN COALESCE(NEW.stock_quantity, 0) <= 0 THEN ' It has no stock, so it shows as sold out: add stock or delete it.' ELSE '' END,
      _link, NEW.vendor_id, NULL);
  ELSIF NEW.is_preorder AND OLD.preorder_approved AND NOT NEW.preorder_approved THEN
    PERFORM public.notify_user(_owner, 'preorder',
      'Approval for your preorder listing "' || left(NEW.name, 60) || '" was withdrawn, so buyers cannot preorder it for now. Contact support if you are unsure why.',
      '/supplier-dashboard?tab=products', NEW.vendor_id, NULL);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_notify_preorder_decision ON public.products;
CREATE TRIGGER trg_notify_preorder_decision AFTER UPDATE OF is_preorder, preorder_approved ON public.products
  FOR EACH ROW EXECUTE FUNCTION public.notify_preorder_decision();

-- 3) ----------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.notify_vendor_approval() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN RETURN NEW; END IF;   -- admin decisions only
  IF NEW.is_approved AND NOT COALESCE(OLD.is_approved, false) THEN
    PERFORM public.notify_user(NEW.user_id, 'account', 'Your supplier account is approved. You can now add products and start selling.',
                               '/supplier-dashboard?tab=add-product', NEW.id);
  ELSIF NOT COALESCE(NEW.is_approved, false) AND COALESCE(OLD.is_approved, false) THEN
    PERFORM public.notify_user(NEW.user_id, 'account', 'Your supplier account was set back to review, so your products are hidden for now. Check your shop details or contact support.',
                               '/supplier-dashboard?tab=shop-settings', NEW.id);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_notify_vendor_approval ON public.vendors;
CREATE TRIGGER trg_notify_vendor_approval AFTER UPDATE OF is_approved ON public.vendors
  FOR EACH ROW EXECUTE FUNCTION public.notify_vendor_approval();
