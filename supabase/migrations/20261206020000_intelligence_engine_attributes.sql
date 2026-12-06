-- Intelligence engine, phase 3: subject registration + computed attributes.
-- Reads existing tables only (analytics_events, orders, wishlist, inquiries, rfqs, refunds, products, advertising_*).
-- Writes only to ie_* tables. Safe to run more than once.
--
-- Privacy rules built in:
--   * No attributes are computed for a visitor who has not allowed analytics (ie_subjects.analytics_consent).
--   * Sponsored-item attributes need marketing consent as well.
--   * Account-level attributes (orders, wishlist, ...) are only attached once the visitor is signed in and linked.
--   * Raw search words are never copied; only counts.

-- ---------------------------------------------------------------- registering a visitor (called by the ie-decide function only)
CREATE OR REPLACE FUNCTION public.ie_register_subject(_subject text, _user uuid, _analytics boolean, _marketing boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF _subject IS NULL OR _subject !~ '^[A-Za-z0-9_-]{8,64}$' THEN RAISE EXCEPTION 'bad subject id'; END IF;
  INSERT INTO public.ie_subjects (subject_id, user_id, analytics_consent, marketing_consent)
  VALUES (_subject, _user, coalesce(_analytics, false), coalesce(_marketing, false) AND coalesce(_analytics, false))
  ON CONFLICT (subject_id) DO UPDATE SET
    user_id           = coalesce(EXCLUDED.user_id, ie_subjects.user_id),
    analytics_consent = EXCLUDED.analytics_consent,
    marketing_consent = EXCLUDED.marketing_consent,
    last_seen         = now();
  -- Consent withdrawn: forget what was computed.
  IF NOT coalesce(_analytics, false) THEN
    DELETE FROM public.ie_user_attributes WHERE subject_id = _subject;
    DELETE FROM public.ie_predictions WHERE subject_id = _subject;
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.ie_register_subject(text, uuid, boolean, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ie_register_subject(text, uuid, boolean, boolean) TO service_role;

-- ---------------------------------------------------------------- computing attributes
-- Recomputes up to _limit subjects whose values are missing or older than their last visit (or older than 1 day).
CREATE OR REPLACE FUNCTION public.ie_refresh_attributes(_limit integer DEFAULT 2000)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _n integer;
BEGIN
  WITH todo AS (
    SELECT s.subject_id, s.user_id, s.marketing_consent, s.first_seen
      FROM public.ie_subjects s
      LEFT JOIN public.ie_user_attributes a ON a.subject_id = s.subject_id
     WHERE s.analytics_consent
       AND (a.computed_at IS NULL OR a.computed_at < s.last_seen OR a.computed_at < now() - interval '1 day')
     ORDER BY a.computed_at NULLS FIRST
     LIMIT greatest(_limit, 1)
  ),
  ev AS (   -- one pass over the last 30 days of this batch's events
    SELECT t.subject_id,
      count(DISTINCT e.session_id) FILTER (WHERE e.created_at >= now() - interval '7 days')  AS sessions_7d,
      count(DISTINCT e.session_id)                                                           AS sessions_30d,
      count(*) FILTER (WHERE e.event = 'PageView'    AND e.created_at >= now() - interval '7 days') AS page_views_7d,
      count(*) FILTER (WHERE e.event = 'ViewContent' AND e.created_at >= now() - interval '7 days') AS product_views_7d,
      count(*) FILTER (WHERE e.event = 'ViewContent')                                        AS product_views_30d,
      count(*) FILTER (WHERE e.event = 'Search'      AND e.created_at >= now() - interval '7 days') AS searches_7d,
      count(*) FILTER (WHERE e.event = 'AddToCart'   AND e.created_at >= now() - interval '7 days') AS add_to_cart_7d,
      count(*) FILTER (WHERE e.event = 'InitiateCheckout' AND e.created_at >= now() - interval '7 days') AS checkout_starts_7d,
      max(e.created_at)                                                                      AS last_event,
      (array_agg(e.device ORDER BY e.created_at DESC) FILTER (WHERE e.device IS NOT NULL))[1] AS device,
      (array_agg(e.source ORDER BY e.created_at DESC) FILTER (WHERE e.source IS NOT NULL))[1] AS traffic_source
      FROM todo t
      LEFT JOIN public.analytics_events e ON e.visitor_id = t.subject_id AND e.created_at >= now() - interval '30 days'
     GROUP BY t.subject_id
  ),
  abandons AS (   -- sessions that put something in the cart or began checkout and never bought
    SELECT t.subject_id, count(*) AS n FROM todo t
      JOIN LATERAL (
        SELECT e.session_id FROM public.analytics_events e
         WHERE e.visitor_id = t.subject_id AND e.created_at >= now() - interval '30 days'
         GROUP BY e.session_id
        HAVING bool_or(e.event IN ('AddToCart','InitiateCheckout')) AND NOT bool_or(e.event = 'Purchase')
      ) x ON true
     GROUP BY t.subject_id
  ),
  topcat AS (
    SELECT DISTINCT ON (c.subject_id) c.subject_id, c.category_id::text AS category_id
      FROM (
        SELECT t.subject_id, p.category_id, count(*) AS n
          FROM todo t
          JOIN public.analytics_events e ON e.visitor_id = t.subject_id AND e.event = 'ViewContent' AND e.created_at >= now() - interval '30 days'
          JOIN public.products p ON p.id = e.product_id
         WHERE p.category_id IS NOT NULL
         GROUP BY t.subject_id, p.category_id
      ) c ORDER BY c.subject_id, c.n DESC
  ),
  ord AS (
    SELECT t.subject_id,
      count(*) FILTER (WHERE o.status IN ('paid','processing','shipped','delivered'))                       AS orders_count,
      count(*) FILTER (WHERE o.status IN ('paid','processing','shipped','delivered') AND o.created_at >= now() - interval '90 days') AS orders_90d,
      coalesce(sum(o.total) FILTER (WHERE o.status IN ('paid','processing','shipped','delivered')), 0)       AS total_spend,
      max(o.created_at) FILTER (WHERE o.status IN ('paid','processing','shipped','delivered'))               AS last_order,
      bool_or(o.payment_method = 'bnpl') FILTER (WHERE o.status IN ('paid','processing','shipped','delivered')) AS used_bnpl
      FROM todo t LEFT JOIN public.orders o ON o.user_id = t.user_id AND t.user_id IS NOT NULL
     GROUP BY t.subject_id
  ),
  acct AS (
    SELECT t.subject_id,
      (SELECT count(*) FROM public.wishlist w WHERE w.user_id = t.user_id)                                              AS wishlist_items,
      (SELECT count(*) FROM public.inquiries i WHERE i.buyer_id = t.user_id AND i.created_at >= now() - interval '30 days') AS inquiries_30d,
      (SELECT count(*) FROM public.rfqs r WHERE r.buyer_id = t.user_id AND r.created_at >= now() - interval '30 days')     AS rfqs_30d,
      (SELECT count(*) FROM public.refunds f JOIN public.orders o2 ON o2.id = f.order_id WHERE o2.user_id = t.user_id)   AS refunds_count,
      (SELECT u.created_at FROM auth.users u WHERE u.id = t.user_id)                                                     AS created_at
      FROM todo t WHERE t.user_id IS NOT NULL
  ),
  ads AS (   -- sponsored attributes only with marketing consent
    SELECT t.subject_id,
      (SELECT count(*) FROM public.advertising_impressions i WHERE i.visitor_id = t.subject_id AND i.occurred_at >= now() - interval '7 days') AS imp7,
      (SELECT count(*) FROM public.advertising_clicks c WHERE c.visitor_id = t.subject_id AND c.occurred_at >= now() - interval '7 days')      AS clk7
      FROM todo t WHERE t.marketing_consent
  ),
  built AS (
    SELECT t.subject_id,
      jsonb_strip_nulls(jsonb_build_object(
        'is_signed_in', t.user_id IS NOT NULL,
        'marketing_consent', t.marketing_consent,
        'sessions_7d', ev.sessions_7d, 'sessions_30d', ev.sessions_30d,
        'days_since_last_visit', CASE WHEN ev.last_event IS NULL THEN NULL ELSE floor(extract(epoch FROM now() - ev.last_event) / 86400) END,
        'page_views_7d', ev.page_views_7d, 'product_views_7d', ev.product_views_7d, 'product_views_30d', ev.product_views_30d,
        'searches_7d', ev.searches_7d, 'add_to_cart_7d', ev.add_to_cart_7d, 'checkout_starts_7d', ev.checkout_starts_7d,
        'cart_abandons_30d', coalesce(ab.n, 0),
        'device', ev.device, 'traffic_source', ev.traffic_source, 'top_category_id', tc.category_id,
        'account_age_days', CASE WHEN ac.created_at IS NULL THEN NULL ELSE floor(extract(epoch FROM now() - ac.created_at) / 86400) END,
        'orders_count', CASE WHEN t.user_id IS NULL THEN NULL ELSE o.orders_count END,
        'orders_90d',   CASE WHEN t.user_id IS NULL THEN NULL ELSE o.orders_90d END,
        'total_spend',  CASE WHEN t.user_id IS NULL THEN NULL ELSE o.total_spend END,
        'avg_order_value', CASE WHEN t.user_id IS NULL OR coalesce(o.orders_count,0) = 0 THEN NULL ELSE round(o.total_spend / o.orders_count, 2) END,
        'days_since_last_order', CASE WHEN o.last_order IS NULL THEN NULL ELSE floor(extract(epoch FROM now() - o.last_order) / 86400) END,
        'used_bnpl', CASE WHEN t.user_id IS NULL THEN NULL ELSE coalesce(o.used_bnpl, false) END,
        'wishlist_items', ac.wishlist_items, 'inquiries_30d', ac.inquiries_30d, 'rfqs_30d', ac.rfqs_30d, 'refunds_count', ac.refunds_count,
        'sponsored_impressions_7d', ad.imp7, 'sponsored_clicks_7d', ad.clk7
      )) AS attrs
      FROM todo t
      JOIN ev ON ev.subject_id = t.subject_id
      LEFT JOIN abandons ab ON ab.subject_id = t.subject_id
      LEFT JOIN topcat tc   ON tc.subject_id = t.subject_id
      LEFT JOIN ord o       ON o.subject_id  = t.subject_id
      LEFT JOIN acct ac     ON ac.subject_id = t.subject_id
      LEFT JOIN ads ad      ON ad.subject_id = t.subject_id
  )
  INSERT INTO public.ie_user_attributes (subject_id, attrs, computed_at)
  SELECT subject_id, attrs, now() FROM built
  ON CONFLICT (subject_id) DO UPDATE SET
    -- the two scores come from the prediction job (phase 8); keep them when the other attributes are refreshed
    attrs = EXCLUDED.attrs || jsonb_strip_nulls(jsonb_build_object('churn_risk', ie_user_attributes.attrs -> 'churn_risk', 'engagement_score', ie_user_attributes.attrs -> 'engagement_score')),
    computed_at = now();

  GET DIAGNOSTICS _n = ROW_COUNT;
  RETURN _n;
END $$;
REVOKE ALL ON FUNCTION public.ie_refresh_attributes(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ie_refresh_attributes(integer) TO service_role;

-- ---------------------------------------------------------------- housekeeping
CREATE OR REPLACE FUNCTION public.ie_prune() RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  DELETE FROM public.ie_rule_logs WHERE at < now() - interval '30 days';
  DELETE FROM public.ie_subjects  WHERE last_seen < now() - interval '180 days';   -- cascades to attributes
$$;
REVOKE ALL ON FUNCTION public.ie_prune() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ie_prune() TO service_role;

-- Right to erasure: when an auth user is deleted, ie_subjects.user_id cascades (FK) and the rows go with it.

-- ---------------------------------------------------------------- schedule (only if pg_cron is switched on in your project)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname IN ('ie_refresh_attributes', 'ie_prune');
    PERFORM cron.schedule('ie_refresh_attributes', '*/15 * * * *', 'SELECT public.ie_refresh_attributes(2000)');
    PERFORM cron.schedule('ie_prune', '30 3 * * *', 'SELECT public.ie_prune()');
  ELSE
    RAISE NOTICE 'pg_cron is not enabled: turn it on (Database > Extensions) and run this file again, or call ie_refresh_attributes() yourself.';
  END IF;
END $$;
