-- Intelligence engine, phase 7: reports for judging sponsored placements and ad load. Admin read-only. Safe to re-run.
-- Notes on what the numbers are: advertising_impressions is de-duplicated per visitor, placement and time bucket,
-- so "impressions" here means distinct bucketed views, the same figure the vendor reports use. The site does not
-- record revenue per impression (vendors pay for plans and bundles, not per view), so these reports show
-- reach, clicks and click rate, not revenue per placement.

CREATE OR REPLACE FUNCTION public.ie_ad_report(_days integer DEFAULT 7)
RETURNS TABLE (placement text, impressions bigint, visitors bigint, clicks bigint, ctr_pct numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Admins only' USING ERRCODE = '42501'; END IF;
  _days := greatest(1, least(coalesce(_days, 7), 90));
  RETURN QUERY
    SELECT i.placement, i.n, i.v, coalesce(c.n, 0), CASE WHEN i.n > 0 THEN round(100.0 * coalesce(c.n, 0) / i.n, 2) ELSE 0 END
      FROM (SELECT p.placement, count(*) AS n, count(DISTINCT p.visitor_id) AS v FROM public.advertising_impressions p
             WHERE p.occurred_at >= now() - make_interval(days => _days) GROUP BY p.placement) i
      LEFT JOIN (SELECT k.placement, count(*) AS n FROM public.advertising_clicks k
                  WHERE k.occurred_at >= now() - make_interval(days => _days) GROUP BY k.placement) c ON c.placement = i.placement
     ORDER BY i.n DESC;
END $$;
REVOKE ALL ON FUNCTION public.ie_ad_report(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ie_ad_report(integer) TO authenticated, service_role;

-- Visitors who saw more than _per_day sponsored views on at least one day: a sign of too many ads.
CREATE OR REPLACE FUNCTION public.ie_ad_overload(_days integer DEFAULT 7, _per_day integer DEFAULT 20)
RETURNS TABLE (heavy_visitors bigint, all_visitors bigint, heavy_pct numeric, max_in_a_day bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Admins only' USING ERRCODE = '42501'; END IF;
  _days := greatest(1, least(coalesce(_days, 7), 90));
  RETURN QUERY
    WITH d AS (SELECT visitor_id, date_trunc('day', occurred_at) AS day, count(*) AS n
                 FROM public.advertising_impressions WHERE occurred_at >= now() - make_interval(days => _days) GROUP BY 1, 2),
         v AS (SELECT visitor_id, max(n) AS peak FROM d GROUP BY visitor_id)
    SELECT count(*) FILTER (WHERE peak > _per_day), count(*),
           CASE WHEN count(*) > 0 THEN round(100.0 * count(*) FILTER (WHERE peak > _per_day) / count(*), 2) ELSE 0 END, coalesce(max(peak), 0)
      FROM v;
END $$;
REVOKE ALL ON FUNCTION public.ie_ad_overload(integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ie_ad_overload(integer, integer) TO authenticated, service_role;

-- Ad load per experiment variant: do people in a variant see more sponsored items than in control?
CREATE OR REPLACE FUNCTION public.ie_ad_load_by_variant(_exp uuid)
RETURNS TABLE (variant_key text, visitors bigint, sponsored_views bigint, views_per_visitor numeric, sponsored_clicks bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Admins only' USING ERRCODE = '42501'; END IF;
  RETURN QUERY
    SELECT e.variant_key, count(*)::bigint,
           coalesce(sum((SELECT count(*) FROM public.advertising_impressions i WHERE i.visitor_id = e.subject_id AND i.occurred_at >= e.first_exposed_at)), 0)::bigint,
           round(coalesce(sum((SELECT count(*) FROM public.advertising_impressions i WHERE i.visitor_id = e.subject_id AND i.occurred_at >= e.first_exposed_at)), 0)::numeric / greatest(count(*), 1), 2),
           coalesce(sum((SELECT count(*) FROM public.advertising_clicks k WHERE k.visitor_id = e.subject_id AND k.occurred_at >= e.first_exposed_at)), 0)::bigint
      FROM public.ie_exposures e WHERE e.experiment_id = _exp GROUP BY e.variant_key ORDER BY e.variant_key;
END $$;
REVOKE ALL ON FUNCTION public.ie_ad_load_by_variant(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ie_ad_load_by_variant(uuid) TO authenticated, service_role;
