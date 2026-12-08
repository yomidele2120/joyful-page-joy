-- TikTok videos of a vendor whose TikTok connection ended (disconnected, revoked on TikTok, or expired) are hidden at once
-- (existing behaviour). Now, if the vendor has not connected again within 7 days, the hidden videos are DELETED automatically
-- and the vendor is told. A vendor who reconnects within the 7 days still gets the same videos back.
-- Videos an admin switched off for moderation are never touched (only the ones hidden because of a lost connection).
-- Safe to run more than once.

ALTER TABLE public.posts ADD COLUMN IF NOT EXISTS tiktok_hidden_at timestamptz;

-- Remembers when a TikTok post was hidden because of a lost connection. Named zz so it runs after the other post triggers.
CREATE OR REPLACE FUNCTION public.trg_tiktok_hidden_stamp() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.media_type = 'tiktok' AND NEW.tiktok_hidden THEN
    IF TG_OP = 'INSERT' OR NOT COALESCE(OLD.tiktok_hidden, false) OR NEW.tiktok_hidden_at IS NULL THEN NEW.tiktok_hidden_at := now(); END IF;
  ELSE
    NEW.tiktok_hidden_at := NULL;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_zz_tiktok_hidden_stamp ON public.posts;
CREATE TRIGGER trg_zz_tiktok_hidden_stamp BEFORE INSERT OR UPDATE ON public.posts
  FOR EACH ROW EXECUTE FUNCTION public.trg_tiktok_hidden_stamp();

-- Videos already hidden today start their 7 days now.
UPDATE public.posts SET tiktok_hidden_at = now() WHERE media_type = 'tiktok' AND tiktok_hidden AND tiktok_hidden_at IS NULL;

-- Deletes TikTok posts that have been hidden for longer than _days because the connection is gone, and tells each vendor once.
CREATE OR REPLACE FUNCTION public.tiktok_purge_stale(_days integer DEFAULT 7) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _total integer := 0; _r record;
BEGIN
  FOR _r IN
    WITH gone AS (
      DELETE FROM public.posts p
       WHERE p.media_type = 'tiktok' AND p.tiktok_hidden AND p.tiktok_hidden_at < now() - make_interval(days => _days)
         AND NOT EXISTS (SELECT 1 FROM public.vendor_tiktok_connections c WHERE c.vendor_id = p.vendor_id AND NOT c.needs_reconnect)
       RETURNING p.vendor_id)
    SELECT vendor_id, count(*)::int AS n FROM gone GROUP BY vendor_id
  LOOP
    _total := _total + _r.n;
    PERFORM public.notify_user(
      (SELECT user_id FROM public.vendors WHERE id = _r.vendor_id), 'account',
      CASE WHEN _r.n = 1 THEN 'Your TikTok video was removed from IT Hub Africa because your TikTok connection ended more than ' || _days || ' days ago. Connect TikTok again to add it back.'
           ELSE _r.n || ' of your TikTok videos were removed from IT Hub Africa because your TikTok connection ended more than ' || _days || ' days ago. Connect TikTok again to add them back.' END,
      '/supplier-dashboard?tab=videos', _r.vendor_id, NULL);
  END LOOP;
  RETURN _total;
END $$;
REVOKE ALL ON FUNCTION public.tiktok_purge_stale(integer) FROM PUBLIC, anon, authenticated;

-- Runs every day at 03:17 UTC. If pg_cron is not enabled, this is skipped and you can run: select public.tiktok_purge_stale();
DO $$ BEGIN
  PERFORM cron.unschedule('tiktok-purge') FROM cron.job WHERE jobname = 'tiktok-purge';
  PERFORM cron.schedule('tiktok-purge', '17 3 * * *', 'select public.tiktok_purge_stale()');
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'pg_cron is not available, so the daily clean-up was not scheduled: %', SQLERRM;
END $$;
