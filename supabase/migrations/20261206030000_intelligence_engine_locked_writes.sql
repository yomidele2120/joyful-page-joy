-- Intelligence engine, phases 4 and 5: versions and the live pointer can only be written by the validated admin function.
-- Super admins keep read access. Without this, a super admin could write an unvalidated rule version or config straight
-- from the browser. (The engine also re-checks values when it runs, so a bad value could never reach visitors, but a
-- saved bad version would still be confusing and could not be rolled back to safely.)
DO $$
DECLARE _t text;
BEGIN
  FOREACH _t IN ARRAY ARRAY['ie_rule_versions','ie_config_versions','ie_config_state']
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS "Super admins write %1$s" ON public.%1$I', _t);
    EXECUTE format('REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.%I FROM authenticated', _t);
  END LOOP;
  -- Rules too: saving, enabling and rolling back go through the function (which also sets the live version).
  DROP POLICY IF EXISTS "Super admins write ie_rules" ON public.ie_rules;
  REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.ie_rules FROM authenticated;
END $$;
