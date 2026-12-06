-- Intelligence engine, phase 2: tables only (see INTELLIGENCE_ENGINE_ARCHITECTURE.md).
-- Nothing here changes what visitors see. The engine does nothing until later phases read these tables.
--
-- Who can do what:
--   * Admins can READ every ie_* table.
--   * Only super admins can change the "definition" tables (attributes, segments, rules, config, flags, experiments).
--   * The "data" tables (subjects, attributes, logs, assignments, exposures, predictions) are written only by
--     the server (service_role) from Edge Functions and scheduled jobs. Nobody in a browser can write to them.
--   * Every change an admin makes to a definition table is written to admin_audit_logs (existing trigger).
-- Safe to run more than once.

-- ---------------------------------------------------------------- attribute catalogue
CREATE TABLE IF NOT EXISTS public.ie_attribute_defs (
  key            text PRIMARY KEY CHECK (key ~ '^[a-z][a-z0-9_]{1,63}$'),
  label          text NOT NULL,
  description    text,
  value_type     text NOT NULL CHECK (value_type IN ('number','text','bool','date')),
  subject_kind   text NOT NULL DEFAULT 'buyer' CHECK (subject_kind IN ('buyer','vendor','visitor')),
  source         text NOT NULL,                       -- which existing table or event feeds it
  consent_needed text NOT NULL DEFAULT 'analytics' CHECK (consent_needed IN ('none','analytics','marketing')),
  is_personal    boolean NOT NULL DEFAULT false,      -- true = counts as personal data, keep it out of exports
  is_active      boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- subjects and their computed values
CREATE TABLE IF NOT EXISTS public.ie_subjects (
  subject_id         text PRIMARY KEY CHECK (char_length(subject_id) BETWEEN 8 AND 64),   -- the visitor id from analytics_events
  user_id            uuid REFERENCES auth.users(id) ON DELETE CASCADE,                     -- filled in after sign in
  analytics_consent  boolean NOT NULL DEFAULT false,
  marketing_consent  boolean NOT NULL DEFAULT false,
  first_seen         timestamptz NOT NULL DEFAULT now(),
  last_seen          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ie_subjects_user ON public.ie_subjects (user_id) WHERE user_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.ie_user_attributes (
  subject_id   text PRIMARY KEY REFERENCES public.ie_subjects(subject_id) ON DELETE CASCADE,
  attrs        jsonb NOT NULL DEFAULT '{}'::jsonb,
  computed_at  timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- segments
CREATE TABLE IF NOT EXISTS public.ie_segments (
  key          text PRIMARY KEY CHECK (key ~ '^[a-z][a-z0-9_]{1,63}$'),
  label        text NOT NULL,
  description  text,
  condition    jsonb NOT NULL,                        -- same condition format as rules; validated in phase 4
  is_active    boolean NOT NULL DEFAULT true,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- rules (versioned)
CREATE TABLE IF NOT EXISTS public.ie_rules (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_key        text NOT NULL UNIQUE CHECK (rule_key ~ '^[a-z][a-z0-9_]{1,63}$'),
  label           text NOT NULL,
  enabled         boolean NOT NULL DEFAULT false,
  priority        integer NOT NULL DEFAULT 100,
  exclusive_group text,
  starts_at       timestamptz,
  expires_at      timestamptz,
  live_version_id uuid,                               -- set below, after the versions table exists
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (expires_at IS NULL OR starts_at IS NULL OR expires_at > starts_at)
);

CREATE TABLE IF NOT EXISTS public.ie_rule_versions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_id     uuid NOT NULL REFERENCES public.ie_rules(id) ON DELETE CASCADE,
  version     integer NOT NULL CHECK (version > 0),
  definition  jsonb NOT NULL,                         -- conditions + actions; checked by the phase 4 validator
  note        text,
  created_by  uuid,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (rule_id, version)
);

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ie_rules_live_version_fk') THEN
    ALTER TABLE public.ie_rules ADD CONSTRAINT ie_rules_live_version_fk
      FOREIGN KEY (live_version_id) REFERENCES public.ie_rule_versions(id) ON DELETE SET NULL;
  END IF;
END $$;

-- Versions are history: they can be added but never edited, so a rollback always goes back to what really ran.
CREATE OR REPLACE FUNCTION public.ie_block_version_edit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN RAISE EXCEPTION 'Saved versions cannot be edited. Create a new version instead.' USING ERRCODE = '42501'; END IF;
  RETURN OLD;
END $$;
DROP TRIGGER IF EXISTS ie_rule_versions_immutable ON public.ie_rule_versions;
CREATE TRIGGER ie_rule_versions_immutable BEFORE UPDATE ON public.ie_rule_versions
  FOR EACH ROW EXECUTE FUNCTION public.ie_block_version_edit();

-- Sampled record of what the engine decided (written by the server).
CREATE TABLE IF NOT EXISTS public.ie_rule_logs (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at             timestamptz NOT NULL DEFAULT now(),
  subject_id     text NOT NULL,
  config_version integer,
  matched_rules  text[] NOT NULL DEFAULT '{}',
  winning_rules  text[] NOT NULL DEFAULT '{}',
  actions        jsonb NOT NULL DEFAULT '{}'::jsonb,
  duration_ms    integer
);
CREATE INDEX IF NOT EXISTS idx_ie_rule_logs_at ON public.ie_rule_logs (at DESC);

-- ---------------------------------------------------------------- remote config (typed keys, published as numbered versions)
CREATE TABLE IF NOT EXISTS public.ie_config_keys (
  key            text PRIMARY KEY CHECK (key ~ '^[a-z][a-z0-9_.]{1,63}$'),
  description    text,
  value_type     text NOT NULL CHECK (value_type IN ('number','text','bool','json')),
  default_value  jsonb NOT NULL,
  min_value      numeric,
  max_value      numeric,
  allowed_values jsonb,                               -- optional list the value must be one of
  is_active      boolean NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS public.ie_config_versions (
  version       integer PRIMARY KEY CHECK (version > 0),
  config_values jsonb NOT NULL,                       -- full snapshot: every key, so a rollback is exact
  note          text,
  published_by  uuid,
  published_at  timestamptz NOT NULL DEFAULT now()
);
DROP TRIGGER IF EXISTS ie_config_versions_immutable ON public.ie_config_versions;
CREATE TRIGGER ie_config_versions_immutable BEFORE UPDATE ON public.ie_config_versions
  FOR EACH ROW EXECUTE FUNCTION public.ie_block_version_edit();

-- One row that says which version is live. Rollback = point this at an older version.
CREATE TABLE IF NOT EXISTS public.ie_config_state (
  id            boolean PRIMARY KEY DEFAULT true CHECK (id),
  live_version  integer NOT NULL REFERENCES public.ie_config_versions(version),
  engine_on     boolean NOT NULL DEFAULT false,       -- master switch: off = everyone gets the built-in defaults
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ie_flags (
  key          text PRIMARY KEY CHECK (key ~ '^[a-z][a-z0-9_.]{1,63}$'),
  description  text,
  enabled      boolean NOT NULL DEFAULT false,
  rollout_pct  integer NOT NULL DEFAULT 100 CHECK (rollout_pct BETWEEN 0 AND 100),
  segment_keys text[] NOT NULL DEFAULT '{}',          -- empty = everyone (within the rollout %)
  updated_at   timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- experiments
CREATE TABLE IF NOT EXISTS public.ie_experiments (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  exp_key       text NOT NULL UNIQUE CHECK (exp_key ~ '^[a-z][a-z0-9_]{1,63}$'),
  label         text NOT NULL,
  hypothesis    text,
  layer         text NOT NULL DEFAULT 'general',      -- one running experiment per layer per subject: no overlap
  status        text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','running','paused','stopped','completed')),
  segment_key   text REFERENCES public.ie_segments(key) ON DELETE SET NULL,
  primary_metric text NOT NULL DEFAULT 'orders' CHECK (primary_metric IN ('orders','add_to_cart','checkout_start','return_7d','ad_revenue')),
  traffic_pct   integer NOT NULL DEFAULT 100 CHECK (traffic_pct BETWEEN 1 AND 100),
  min_sample    integer NOT NULL DEFAULT 1000 CHECK (min_sample >= 100),
  guardrail     jsonb NOT NULL DEFAULT '{}'::jsonb,   -- e.g. {"metric":"checkout_start","max_drop_pct":15}
  starts_at     timestamptz,
  ends_at       timestamptz,
  stopped_reason text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at)
);

CREATE TABLE IF NOT EXISTS public.ie_variants (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  experiment_id uuid NOT NULL REFERENCES public.ie_experiments(id) ON DELETE CASCADE,
  variant_key   text NOT NULL CHECK (variant_key ~ '^[a-z][a-z0-9_]{0,31}$'),
  is_control    boolean NOT NULL DEFAULT false,
  weight        integer NOT NULL DEFAULT 50 CHECK (weight BETWEEN 1 AND 100),
  config_overrides jsonb NOT NULL DEFAULT '{}'::jsonb,   -- config keys this variant changes
  UNIQUE (experiment_id, variant_key)
);
-- exactly one control per experiment
CREATE UNIQUE INDEX IF NOT EXISTS uq_ie_one_control ON public.ie_variants (experiment_id) WHERE is_control;

CREATE TABLE IF NOT EXISTS public.ie_assignments (
  experiment_id uuid NOT NULL REFERENCES public.ie_experiments(id) ON DELETE CASCADE,
  subject_id    text NOT NULL,
  variant_key   text NOT NULL,
  assigned_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (experiment_id, subject_id)
);

-- First exposure only. The primary key makes duplicate reports impossible.
CREATE TABLE IF NOT EXISTS public.ie_exposures (
  experiment_id uuid NOT NULL REFERENCES public.ie_experiments(id) ON DELETE CASCADE,
  subject_id    text NOT NULL,
  variant_key   text NOT NULL,
  first_exposed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (experiment_id, subject_id)
);
CREATE INDEX IF NOT EXISTS idx_ie_exposures_time ON public.ie_exposures (experiment_id, first_exposed_at);

-- ---------------------------------------------------------------- predictions and insights
CREATE TABLE IF NOT EXISTS public.ie_predictions (
  subject_id   text NOT NULL,
  kind         text NOT NULL CHECK (kind IN ('churn_risk','engagement')),
  score        numeric(5,4) NOT NULL CHECK (score BETWEEN 0 AND 1),
  reasons      jsonb NOT NULL DEFAULT '[]'::jsonb,    -- the top factors, in plain words, so a score is never a black box
  model        text NOT NULL DEFAULT 'heuristic_v1',
  computed_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (subject_id, kind)
);

CREATE TABLE IF NOT EXISTS public.ie_insights (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at  timestamptz NOT NULL DEFAULT now(),
  title       text NOT NULL,
  body        text NOT NULL,
  evidence    jsonb NOT NULL DEFAULT '{}'::jsonb,     -- the numbers behind it
  status      text NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed','accepted','dismissed')),
  decided_by  uuid,
  decided_at  timestamptz
);

-- ---------------------------------------------------------------- security
DO $$
DECLARE _t text;
BEGIN
  -- Admins read everything.
  FOREACH _t IN ARRAY ARRAY['ie_attribute_defs','ie_subjects','ie_user_attributes','ie_segments','ie_rules','ie_rule_versions','ie_rule_logs',
                            'ie_config_keys','ie_config_versions','ie_config_state','ie_flags','ie_experiments','ie_variants','ie_assignments',
                            'ie_exposures','ie_predictions','ie_insights']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', _t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon', _t);
    EXECUTE format('DROP POLICY IF EXISTS "Admins read %1$s" ON public.%1$I', _t);
    EXECUTE format('CREATE POLICY "Admins read %1$s" ON public.%1$I FOR SELECT TO authenticated USING (public.has_role(auth.uid(), ''admin''))', _t);
  END LOOP;

  -- Definition tables: super admins may add, change and remove.
  FOREACH _t IN ARRAY ARRAY['ie_attribute_defs','ie_segments','ie_rules','ie_rule_versions','ie_config_keys','ie_config_versions','ie_config_state',
                            'ie_flags','ie_experiments','ie_variants','ie_insights']
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS "Super admins write %1$s" ON public.%1$I', _t);
    EXECUTE format('CREATE POLICY "Super admins write %1$s" ON public.%1$I FOR ALL TO authenticated USING (public.is_super_admin(auth.uid())) WITH CHECK (public.is_super_admin(auth.uid()))', _t);
  END LOOP;

  -- Data tables: no browser writes at all (service_role bypasses RLS).
  FOREACH _t IN ARRAY ARRAY['ie_subjects','ie_user_attributes','ie_rule_logs','ie_assignments','ie_exposures','ie_predictions']
  LOOP
    EXECUTE format('REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.%I FROM authenticated', _t);
  END LOOP;

  -- Audit trail for every admin change to a definition table.
  FOREACH _t IN ARRAY ARRAY['ie_attribute_defs','ie_segments','ie_rules','ie_rule_versions','ie_config_keys','ie_config_versions','ie_config_state',
                            'ie_flags','ie_experiments','ie_variants','ie_insights']
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS audit_%1$s ON public.%1$I', _t);
    EXECUTE format('CREATE TRIGGER audit_%1$s AFTER INSERT OR UPDATE OR DELETE ON public.%1$I FOR EACH ROW EXECUTE FUNCTION public.audit_admin_change()', _t);
  END LOOP;
END $$;

-- ---------------------------------------------------------------- starter data
-- Attribute catalogue: each one names the existing table or event it will be computed from (computed in phase 3).
INSERT INTO public.ie_attribute_defs (key, label, value_type, subject_kind, source, consent_needed, description) VALUES
 ('account_age_days','Account age (days)','number','buyer','auth.users.created_at','none','Days since the account was created'),
 ('is_signed_in','Signed in','bool','visitor','session','none','Visitor is signed in'),
 ('device','Device type','text','visitor','analytics_events.device','analytics','phone, tablet or desktop'),
 ('traffic_source','Traffic source','text','visitor','analytics_events.source','analytics','Where the visit came from'),
 ('sessions_7d','Sessions, last 7 days','number','visitor','analytics_events.session_id','analytics',NULL),
 ('sessions_30d','Sessions, last 30 days','number','visitor','analytics_events.session_id','analytics',NULL),
 ('days_since_last_visit','Days since last visit','number','visitor','analytics_events.created_at','analytics',NULL),
 ('page_views_7d','Page views, last 7 days','number','visitor','analytics_events','analytics',NULL),
 ('product_views_7d','Product views, last 7 days','number','visitor','analytics_events','analytics',NULL),
 ('product_views_30d','Product views, last 30 days','number','visitor','analytics_events','analytics',NULL),
 ('searches_7d','Searches, last 7 days','number','visitor','analytics_events','analytics','Count only; the search words are not stored here'),
 ('add_to_cart_7d','Add to cart, last 7 days','number','visitor','analytics_events','analytics',NULL),
 ('checkout_starts_7d','Checkouts started, last 7 days','number','visitor','analytics_events','analytics',NULL),
 ('cart_abandons_30d','Abandoned carts, last 30 days','number','buyer','analytics_events + orders','analytics','Cart or checkout started, no order after'),
 ('top_category_id','Most viewed category','text','visitor','analytics_events + products','analytics',NULL),
 ('inquiries_30d','Inquiries sent, last 30 days','number','buyer','inquiries','analytics',NULL),
 ('rfqs_30d','Quote requests, last 30 days','number','buyer','rfqs','analytics',NULL),
 ('wishlist_items','Wishlist items','number','buyer','wishlist','analytics',NULL),
 ('orders_count','Orders (paid)','number','buyer','orders','analytics',NULL),
 ('orders_90d','Orders, last 90 days','number','buyer','orders','analytics',NULL),
 ('total_spend','Total spend (NGN)','number','buyer','orders','analytics',NULL),
 ('avg_order_value','Average order value (NGN)','number','buyer','orders','analytics',NULL),
 ('days_since_last_order','Days since last order','number','buyer','orders','analytics',NULL),
 ('refunds_count','Refunds','number','buyer','refunds','analytics',NULL),
 ('used_coupon','Has used a coupon','bool','buyer','coupons + orders','analytics',NULL),
 ('used_bnpl','Has used pay-later','bool','buyer','bnpl_transactions','analytics',NULL),
 ('sponsored_impressions_7d','Sponsored items seen, last 7 days','number','visitor','advertising_impressions','analytics',NULL),
 ('sponsored_clicks_7d','Sponsored items clicked, last 7 days','number','visitor','advertising_clicks','analytics',NULL),
 ('marketing_consent','Allowed marketing cookies','bool','visitor','consent','none',NULL),
 ('vendor_plan','Vendor plan','text','vendor','platform_subscriptions','none',NULL),
 ('vendor_days_to_plan_expiry','Vendor days until plan expires','number','vendor','platform_subscriptions','none',NULL),
 ('vendor_products_live','Vendor live products','number','vendor','products','none',NULL),
 ('vendor_products_added_30d','Vendor products added, last 30 days','number','vendor','products','none',NULL),
 ('vendor_orders_30d','Vendor orders, last 30 days','number','vendor','order_items','none',NULL),
 ('vendor_ad_spend_30d','Vendor ad spend, last 30 days (NGN)','number','vendor','ad_wallet_ledger','none',NULL),
 ('vendor_ad_wallet_balance','Vendor ad wallet balance (NGN)','number','vendor','ad_wallet_ledger','none',NULL),
 ('vendor_days_since_login','Vendor days since last sign in','number','vendor','auth.users.last_sign_in_at','none',NULL),
 ('vendor_verified','Vendor verified','bool','vendor','vendor_verification_requests','none',NULL),
 ('churn_risk','Churn risk score (0 to 1)','number','buyer','ie_predictions','analytics','Filled by the prediction job in phase 8'),
 ('engagement_score','Engagement score (0 to 1)','number','buyer','ie_predictions','analytics','Filled by the prediction job in phase 8')
ON CONFLICT (key) DO NOTHING;

-- Config keys the first use case (homepage shelf order) will need. Defaults match how the site works today.
INSERT INTO public.ie_config_keys (key, description, value_type, default_value, allowed_values, min_value, max_value) VALUES
 ('home.shelf_order','Order of the homepage shelves','json','["featured","deals","new_arrivals"]'::jsonb,NULL,NULL,NULL),
 ('home.featured_category','Category pushed to the top shelf (empty = none)','text','""'::jsonb,NULL,NULL,NULL),
 ('ads.max_sponsored_per_page','Most sponsored items on one page','number','4'::jsonb,NULL,0,12),
 ('offers.show_welcome_coupon','Show the welcome coupon banner','bool','false'::jsonb,NULL,NULL,NULL)
ON CONFLICT (key) DO NOTHING;

-- Version 1 = the defaults, live, with the engine switched OFF. Turning it on is a deliberate later step.
INSERT INTO public.ie_config_versions (version, config_values, note)
SELECT 1, COALESCE(jsonb_object_agg(key, default_value), '{}'::jsonb), 'Initial defaults (same as the current site)'
FROM public.ie_config_keys
ON CONFLICT (version) DO NOTHING;

INSERT INTO public.ie_config_state (id, live_version, engine_on)
SELECT true, 1, false WHERE EXISTS (SELECT 1 FROM public.ie_config_versions WHERE version = 1)
ON CONFLICT (id) DO NOTHING;
