-- Intelligence engine, phase 6: experiment rules, results and automatic stop.
-- Safe to run more than once.

-- Ad revenue per visitor needs data we do not hold per visitor, so it is not offered as a metric.
ALTER TABLE public.ie_experiments DROP CONSTRAINT IF EXISTS ie_experiments_primary_metric_check;
UPDATE public.ie_experiments SET primary_metric = 'orders' WHERE primary_metric = 'ad_revenue';
ALTER TABLE public.ie_experiments ADD CONSTRAINT ie_experiments_primary_metric_check
  CHECK (primary_metric IN ('orders','add_to_cart','checkout_start','return_7d'));

-- ---------------------------------------------------------------- keep a running experiment fair
-- Changing traffic, layer, segment or the variants while people are already in it would move them between groups
-- and ruin the result. Stop it and start a new one instead.
CREATE OR REPLACE FUNCTION public.ie_guard_experiment() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE _v int; _c int; _used int;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.status = 'running' AND NEW.status = 'running' THEN
    IF NEW.traffic_pct IS DISTINCT FROM OLD.traffic_pct OR NEW.layer IS DISTINCT FROM OLD.layer
       OR NEW.segment_key IS DISTINCT FROM OLD.segment_key OR NEW.exp_key IS DISTINCT FROM OLD.exp_key THEN
      RAISE EXCEPTION 'A running experiment cannot change traffic, layer or segment. Stop it and create a new one.' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF NEW.status = 'running' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'running') THEN
    SELECT count(*), count(*) FILTER (WHERE is_control) INTO _v, _c FROM public.ie_variants WHERE experiment_id = NEW.id;
    IF _v < 2 OR _c <> 1 THEN RAISE EXCEPTION 'An experiment needs at least 2 variants and exactly 1 control before it can run.' USING ERRCODE = '23514'; END IF;
    SELECT coalesce(sum(traffic_pct), 0) INTO _used FROM public.ie_experiments WHERE layer = NEW.layer AND status = 'running' AND id <> NEW.id;
    IF _used + NEW.traffic_pct > 100 THEN RAISE EXCEPTION 'Experiments in layer "%" would use % percent of visitors (max 100).', NEW.layer, _used + NEW.traffic_pct USING ERRCODE = '23514'; END IF;
    NEW.starts_at := coalesce(NEW.starts_at, now());
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS ie_experiments_guard ON public.ie_experiments;
CREATE TRIGGER ie_experiments_guard BEFORE INSERT OR UPDATE ON public.ie_experiments FOR EACH ROW EXECUTE FUNCTION public.ie_guard_experiment();

CREATE OR REPLACE FUNCTION public.ie_guard_variants() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE _exp uuid := coalesce(NEW.experiment_id, OLD.experiment_id);
BEGIN
  IF EXISTS (SELECT 1 FROM public.ie_experiments WHERE id = _exp AND status IN ('running','paused','stopped','completed')) THEN
    RAISE EXCEPTION 'Variants can only be changed while the experiment is a draft.' USING ERRCODE = '42501';
  END IF;
  RETURN coalesce(NEW, OLD);
END $$;
DROP TRIGGER IF EXISTS ie_variants_guard ON public.ie_variants;
CREATE TRIGGER ie_variants_guard BEFORE INSERT OR UPDATE OR DELETE ON public.ie_variants FOR EACH ROW EXECUTE FUNCTION public.ie_guard_variants();

-- ---------------------------------------------------------------- counting
-- For each variant: how many visitors were exposed, and how many then did the thing the metric measures.
-- Uses analytics_events (events after each visitor's first exposure). Visitors need analytics consent to be in here at all.
CREATE OR REPLACE FUNCTION public.ie_counts(_exp uuid, _metric text)
RETURNS TABLE (variant_key text, visitors bigint, converted bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT x.variant_key, count(*)::bigint, count(*) FILTER (WHERE x.hit)::bigint
  FROM (
    SELECT e.variant_key,
      CASE _metric
        WHEN 'orders'         THEN EXISTS (SELECT 1 FROM public.analytics_events a WHERE a.visitor_id = e.subject_id AND a.event = 'Purchase'         AND a.created_at >= e.first_exposed_at)
        WHEN 'add_to_cart'    THEN EXISTS (SELECT 1 FROM public.analytics_events a WHERE a.visitor_id = e.subject_id AND a.event = 'AddToCart'        AND a.created_at >= e.first_exposed_at)
        WHEN 'checkout_start' THEN EXISTS (SELECT 1 FROM public.analytics_events a WHERE a.visitor_id = e.subject_id AND a.event = 'InitiateCheckout' AND a.created_at >= e.first_exposed_at)
        WHEN 'return_7d'      THEN EXISTS (SELECT 1 FROM public.analytics_events a WHERE a.visitor_id = e.subject_id
                                             AND a.created_at >= e.first_exposed_at + interval '1 day' AND a.created_at < e.first_exposed_at + interval '7 days')
        ELSE false END AS hit
    FROM public.ie_exposures e
    WHERE e.experiment_id = _exp
      AND (_metric <> 'return_7d' OR e.first_exposed_at <= now() - interval '7 days')   -- only visitors who have had the full 7 days
  ) x GROUP BY x.variant_key
$$;
REVOKE ALL ON FUNCTION public.ie_counts(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ie_counts(uuid, text) TO service_role;

-- Admins read results through this wrapper.
CREATE OR REPLACE FUNCTION public.ie_experiment_results(_exp uuid)
RETURNS TABLE (variant_key text, is_control boolean, visitors bigint, converted bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE _m text;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Admins only' USING ERRCODE = '42501'; END IF;
  SELECT primary_metric INTO _m FROM public.ie_experiments WHERE id = _exp;
  IF _m IS NULL THEN RAISE EXCEPTION 'No such experiment'; END IF;
  RETURN QUERY
    SELECT v.variant_key, v.is_control, coalesce(c.visitors, 0), coalesce(c.converted, 0)
      FROM public.ie_variants v LEFT JOIN public.ie_counts(_exp, _m) c ON c.variant_key = v.variant_key
     WHERE v.experiment_id = _exp ORDER BY v.is_control DESC, v.variant_key;
END $$;
REVOKE ALL ON FUNCTION public.ie_experiment_results(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ie_experiment_results(uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------- automatic stop
-- Every hour: finish experiments past their end date, and stop one whose variant is clearly hurting a guardrail metric.
-- guardrail looks like {"metric":"checkout_start","max_drop_pct":15}. "Clearly" = at least min_sample visitors in both groups,
-- a drop of at least max_drop_pct, and a one-sided z-test below -1.645 (about 95 percent sure it is a real drop).
CREATE OR REPLACE FUNCTION public.ie_check_experiments() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _e record; _g jsonb; _metric text; _drop numeric; _ctrl record; _v record; _n int := 0; _p numeric; _se numeric; _z numeric; _r1 numeric; _r2 numeric;
BEGIN
  UPDATE public.ie_experiments SET status = 'completed', stopped_reason = 'reached its end date', updated_at = now()
   WHERE status = 'running' AND ends_at IS NOT NULL AND ends_at <= now();
  GET DIAGNOSTICS _n = ROW_COUNT;

  FOR _e IN SELECT * FROM public.ie_experiments WHERE status = 'running' AND guardrail ? 'metric' AND guardrail ? 'max_drop_pct' LOOP
    _g := _e.guardrail; _metric := _g ->> 'metric'; _drop := abs((_g ->> 'max_drop_pct')::numeric);
    IF _metric NOT IN ('orders','add_to_cart','checkout_start','return_7d') THEN CONTINUE; END IF;
    SELECT c.visitors, c.converted INTO _ctrl FROM public.ie_counts(_e.id, _metric) c
      JOIN public.ie_variants cv ON cv.experiment_id = _e.id AND cv.variant_key = c.variant_key AND cv.is_control;
    CONTINUE WHEN _ctrl.visitors IS NULL OR _ctrl.visitors < _e.min_sample OR _ctrl.converted = 0;
    FOR _v IN SELECT c.variant_key, c.visitors, c.converted FROM public.ie_counts(_e.id, _metric) c
                JOIN public.ie_variants vv ON vv.experiment_id = _e.id AND vv.variant_key = c.variant_key AND NOT vv.is_control LOOP
      CONTINUE WHEN _v.visitors < _e.min_sample;
      _r1 := _ctrl.converted::numeric / _ctrl.visitors; _r2 := _v.converted::numeric / _v.visitors;
      _p := (_ctrl.converted + _v.converted)::numeric / (_ctrl.visitors + _v.visitors);
      _se := sqrt(_p * (1 - _p) * (1.0 / _ctrl.visitors + 1.0 / _v.visitors));
      CONTINUE WHEN _se = 0;
      _z := (_r2 - _r1) / _se;
      IF (_r2 - _r1) / _r1 * 100 <= -_drop AND _z < -1.645 THEN
        UPDATE public.ie_experiments SET status = 'stopped', updated_at = now(),
          stopped_reason = format('guardrail: %s in "%s" is %s%% lower than control (z = %s)', _metric, _v.variant_key, round((_r1 - _r2) / _r1 * 100, 1), round(_z, 2))
         WHERE id = _e.id;
        INSERT INTO public.admin_audit_logs (actor_id, action, entity_type, entity_id, details)
          VALUES (NULL, 'auto_stop_experiment', 'ie_experiments', _e.exp_key, jsonb_build_object('metric', _metric, 'variant', _v.variant_key, 'z', round(_z, 2)));
        _n := _n + 1; EXIT;
      END IF;
    END LOOP;
  END LOOP;
  RETURN _n;
END $$;
REVOKE ALL ON FUNCTION public.ie_check_experiments() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ie_check_experiments() TO service_role;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'ie_check_experiments';
    PERFORM cron.schedule('ie_check_experiments', '5 * * * *', 'SELECT public.ie_check_experiments()');
  ELSE
    RAISE NOTICE 'pg_cron is not enabled: turn it on and run this file again, or call ie_check_experiments() yourself.';
  END IF;
END $$;
