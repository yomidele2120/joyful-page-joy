-- Intelligence engine, phase 8: explainable scores and the facts the insight writer reads. Safe to re-run.
-- These are simple, transparent rules (no black-box model): every score stores the reasons behind it.
-- Scores describe behaviour on this site only. They are never used to change what anyone pays.

CREATE OR REPLACE FUNCTION public.ie_score_predictions(_limit integer DEFAULT 5000)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _n integer;
BEGIN
  WITH todo AS (
    SELECT a.subject_id, a.attrs FROM public.ie_user_attributes a
      JOIN public.ie_subjects s ON s.subject_id = a.subject_id AND s.analytics_consent
      LEFT JOIN public.ie_predictions p ON p.subject_id = a.subject_id AND p.kind = 'churn_risk'
     WHERE p.computed_at IS NULL OR p.computed_at < a.computed_at
     LIMIT greatest(_limit, 1)
  ),
  f AS (
    SELECT subject_id, attrs,
      coalesce((attrs ->> 'days_since_last_visit')::numeric, 0)  AS dsv,
      coalesce((attrs ->> 'sessions_7d')::numeric, 0)            AS s7,
      coalesce((attrs ->> 'sessions_30d')::numeric, 0)           AS s30,
      coalesce((attrs ->> 'product_views_30d')::numeric, 0)      AS pv30,
      coalesce((attrs ->> 'add_to_cart_7d')::numeric, 0)         AS atc7,
      coalesce((attrs ->> 'orders_count')::numeric, 0)           AS oc,
      coalesce((attrs ->> 'orders_90d')::numeric, 0)             AS o90,
      (attrs ->> 'days_since_last_order')::numeric               AS dso,
      coalesce((attrs ->> 'cart_abandons_30d')::numeric, 0)      AS ab,
      coalesce((attrs ->> 'refunds_count')::numeric, 0)          AS rf
    FROM todo
  ),
  sc AS (
    SELECT subject_id,
      -- churn: each signal adds a fixed amount; total capped at 1
      least(1, (CASE WHEN dsv > 14 THEN 0.35 WHEN dsv > 7 THEN 0.20 ELSE 0 END)
             + (CASE WHEN s7 = 0 AND s30 >= 3 THEN 0.25 ELSE 0 END)
             + (CASE WHEN dso IS NOT NULL AND dso > 60 THEN 0.20 ELSE 0 END)
             + (CASE WHEN ab >= 2 THEN 0.10 ELSE 0 END)
             + (CASE WHEN rf >= 1 THEN 0.10 ELSE 0 END))                                   AS churn,
      to_jsonb(array_remove(ARRAY[
        CASE WHEN dsv > 14 THEN 'has not visited for over 14 days' WHEN dsv > 7 THEN 'has not visited for over a week' END,
        CASE WHEN s7 = 0 AND s30 >= 3 THEN 'was active this month but not this week' END,
        CASE WHEN dso IS NOT NULL AND dso > 60 THEN 'last order was over 60 days ago' END,
        CASE WHEN ab >= 2 THEN 'left carts without buying 2 or more times this month' END,
        CASE WHEN rf >= 1 THEN 'has had a refund' END], NULL))                              AS churn_reasons,
      -- engagement: 0 to 1 from visits, product views, carts and recent orders
      round((least(s30 / 10.0, 1) * 0.40 + least(pv30 / 30.0, 1) * 0.30 + least(atc7 / 3.0, 1) * 0.15 + (CASE WHEN o90 > 0 THEN 0.15 ELSE 0 END))::numeric, 4) AS eng,
      to_jsonb(array_remove(ARRAY[
        CASE WHEN s30 >= 5 THEN 'visits often (5 or more visits in 30 days)' WHEN s30 <= 1 THEN 'rarely visits' END,
        CASE WHEN pv30 >= 15 THEN 'looks at many products' END,
        CASE WHEN atc7 >= 1 THEN 'added items to the cart this week' END,
        CASE WHEN o90 > 0 THEN 'ordered in the last 90 days' END], NULL))                  AS eng_reasons
    FROM f
  ),
  up1 AS (
    INSERT INTO public.ie_predictions (subject_id, kind, score, reasons, model, computed_at)
    SELECT subject_id, 'churn_risk', round(churn::numeric, 4), churn_reasons, 'heuristic_v1', now() FROM sc
    ON CONFLICT (subject_id, kind) DO UPDATE SET score = EXCLUDED.score, reasons = EXCLUDED.reasons, model = EXCLUDED.model, computed_at = now()
    RETURNING subject_id
  ),
  up2 AS (
    INSERT INTO public.ie_predictions (subject_id, kind, score, reasons, model, computed_at)
    SELECT subject_id, 'engagement', eng, eng_reasons, 'heuristic_v1', now() FROM sc
    ON CONFLICT (subject_id, kind) DO UPDATE SET score = EXCLUDED.score, reasons = EXCLUDED.reasons, model = EXCLUDED.model, computed_at = now()
    RETURNING subject_id
  ),
  put AS (   -- make the two scores usable in rules and segments
    UPDATE public.ie_user_attributes a
       SET attrs = a.attrs || jsonb_build_object('churn_risk', round(sc.churn::numeric, 4), 'engagement_score', sc.eng)
      FROM sc WHERE a.subject_id = sc.subject_id
    RETURNING a.subject_id
  )
  SELECT (SELECT count(*) FROM up1) + (SELECT count(*) FROM up2) + (SELECT count(*) FROM put) INTO _n;
  RETURN _n / 3;
END $$;
REVOKE ALL ON FUNCTION public.ie_score_predictions(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ie_score_predictions(integer) TO service_role;

-- Numbers only, no individual visitor, for the insight writer and the admin overview.
CREATE OR REPLACE FUNCTION public.ie_insight_facts() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'generated_at', now(),
    'visitors_profiled', (SELECT count(*) FROM public.ie_user_attributes),
    'signed_in_profiled', (SELECT count(*) FROM public.ie_subjects s WHERE s.user_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.ie_user_attributes a WHERE a.subject_id = s.subject_id)),
    'churn_high_count', (SELECT count(*) FROM public.ie_predictions WHERE kind = 'churn_risk' AND score >= 0.5),
    'churn_scored_count', (SELECT count(*) FROM public.ie_predictions WHERE kind = 'churn_risk'),
    'avg_engagement', (SELECT round(avg(score), 3) FROM public.ie_predictions WHERE kind = 'engagement'),
    'top_churn_reasons', coalesce((SELECT jsonb_agg(jsonb_build_object('reason', r, 'visitors', n) ORDER BY n DESC)
        FROM (SELECT r, count(*) n FROM public.ie_predictions p, jsonb_array_elements_text(p.reasons) r WHERE p.kind = 'churn_risk' GROUP BY r ORDER BY n DESC LIMIT 5) t), '[]'::jsonb),
    'cart_abandoners_30d', (SELECT count(*) FROM public.ie_user_attributes WHERE coalesce((attrs ->> 'cart_abandons_30d')::int, 0) >= 1),
    'by_device', coalesce((SELECT jsonb_object_agg(d, n) FROM (SELECT attrs ->> 'device' d, count(*) n FROM public.ie_user_attributes WHERE attrs ? 'device' GROUP BY 1) t), '{}'::jsonb),
    'by_source', coalesce((SELECT jsonb_object_agg(d, n) FROM (SELECT attrs ->> 'traffic_source' d, count(*) n FROM public.ie_user_attributes WHERE attrs ? 'traffic_source' GROUP BY 1 ORDER BY 2 DESC LIMIT 8) t), '{}'::jsonb),
    'experiments', coalesce((SELECT jsonb_agg(jsonb_build_object('key', exp_key, 'status', status, 'metric', primary_metric, 'stopped_reason', stopped_reason)) FROM public.ie_experiments WHERE status <> 'draft'), '[]'::jsonb)
  )
$$;
REVOKE ALL ON FUNCTION public.ie_insight_facts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ie_insight_facts() TO service_role;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'ie_score_predictions';
    PERFORM cron.schedule('ie_score_predictions', '7,22,37,52 * * * *', 'SELECT public.ie_score_predictions(5000)');
  ELSE
    RAISE NOTICE 'pg_cron is not enabled: turn it on and run this file again, or call ie_score_predictions() yourself.';
  END IF;
END $$;
