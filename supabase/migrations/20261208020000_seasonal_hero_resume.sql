-- Seasonal hero banners: a run that was interrupted (page refreshed, closed) can be continued after 3 minutes instead of 8,
-- and the admin screen shows how many of the five pictures are already painted. Safe to run more than once.

CREATE OR REPLACE FUNCTION public.seasonal_hero_begin(_season text, _force boolean DEFAULT false) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _s public.seasonal_hero_settings%ROWTYPE; _r public.seasonal_hero_runs%ROWTYPE;
BEGIN
  IF _season !~ '^20[0-9][0-9]-(0[1-9]|1[0-2])$' THEN RAISE EXCEPTION 'Bad season.'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('seasonal_hero'));
  SELECT * INTO _s FROM public.seasonal_hero_settings WHERE id;
  IF NOT _s.enabled AND NOT coalesce(_force, false) THEN RETURN jsonb_build_object('status', 'disabled'); END IF;
  SELECT * INTO _r FROM public.seasonal_hero_runs WHERE season_key = _season;
  IF FOUND THEN
    IF _r.status = 'succeeded' AND NOT coalesce(_force, false) THEN RETURN jsonb_build_object('status', 'already_done', 'run', _r.id); END IF;
    IF _r.status = 'failed' AND NOT coalesce(_force, false) THEN RETURN jsonb_build_object('status', 'failed', 'run', _r.id, 'error', _r.error); END IF;
    IF _r.status = 'running' AND _r.updated_at > now() - interval '3 minutes' AND NOT coalesce(_force, false) THEN
      RETURN jsonb_build_object('status', 'busy', 'run', _r.id); END IF;
    IF coalesce(_force, false) AND _r.status <> 'running' THEN
      UPDATE public.seasonal_hero_runs SET status = 'running', slots = '[]'::jsonb, failures = 0, error = NULL, published = false,
             started_at = now(), updated_at = now(), finished_at = NULL WHERE id = _r.id RETURNING * INTO _r;
    ELSE
      UPDATE public.seasonal_hero_runs SET status = 'running', updated_at = now() WHERE id = _r.id RETURNING * INTO _r;
    END IF;
  ELSE
    INSERT INTO public.seasonal_hero_runs (season_key) VALUES (_season) RETURNING * INTO _r;
  END IF;
  RETURN jsonb_build_object('status', 'started', 'run', _r.id, 'done', _r.slots, 'failures', _r.failures, 'cost', _r.cost_estimate_usd);
END $$;

CREATE OR REPLACE FUNCTION public.admin_seasonal_hero_status() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.ad_require_admin();
  RETURN jsonb_build_object(
    'settings', (SELECT to_jsonb(s) FROM public.seasonal_hero_settings s WHERE id),
    'runs', coalesce((SELECT jsonb_agg((to_jsonb(r) - 'slots') || jsonb_build_object('painted', jsonb_array_length(r.slots)) ORDER BY r.season_key DESC)
                        FROM (SELECT * FROM public.seasonal_hero_runs ORDER BY season_key DESC LIMIT 6) r), '[]'::jsonb),
    'live_generated', (SELECT count(*) FROM public.flyers WHERE generated AND is_active AND (starts_at IS NULL OR starts_at <= now()) AND (ends_at IS NULL OR ends_at > now())));
END $$;

REVOKE ALL ON FUNCTION public.seasonal_hero_begin(text, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_seasonal_hero_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_seasonal_hero_status() TO authenticated;
