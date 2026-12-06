# Intelligence engine: setup, use, and what was and was not tested

## 1. Setup (do these in order; nothing changes for visitors until step 6)
1. **SQL.** In the Supabase SQL editor run these files from `supabase/migrations/`, one at a time, each as a single paste, in this order:
   `20261206010000_intelligence_engine_schema.sql`, `...020000_intelligence_engine_attributes.sql`, `...030000_intelligence_engine_locked_writes.sql`,
   `...040000_intelligence_engine_experiments.sql`, `...050000_intelligence_engine_ads_report.sql`, `...060000_intelligence_engine_predictions.sql`.
   (`supabase db push` also works. All six are safe to run twice.)
2. **pg_cron.** Database > Extensions > turn on `pg_cron`, then run files 2, 4 and 6 again. They schedule: attribute refresh every 15 minutes, experiment check hourly, score update four times an hour, clean-up daily. If you skip this, nothing is computed automatically.
3. **Deploy functions:** `npx supabase functions deploy ie-decide ie-admin ie-insights`. No new secrets are needed (`ie-insights` uses your existing `OPENAI_API_KEY`).
4. **Deploy the website** (new: `src/lib/intelligence*.ts`, `src/components/OfferBanner.tsx`, `src/components/admin/IntelligencePanel.tsx`, small edits to `Index.tsx`, `HomepageAds.tsx`, `Tracker.tsx`, `AdminDashboard.tsx`). Run `npm run build` and `npm test` first.
5. **Check it works while the engine is OFF.** Open the site: it must look exactly as before. In the browser's network tab you should see one call to `ie-decide` answering `v: 0`. Admin > Dashboard > **Intelligence** should open.
6. **Switch on** (Intelligence > Overview > Switch on) only after you have published a config or rule you want. Switching off again returns everyone to the plain site within about a minute (function cache) and immediately on the next visit after the 5-minute browser cache.

## 2. First use case: reorder the homepage shelves
- Intelligence > Config and flags: change `home.shelf_order` to e.g. `["deals","featured","new_arrivals"]` > Publish. Only these three names work; anything else is ignored and missing ones are added back.
- To do it only for some visitors, write a rule with `"actions": {"config": {"home.shelf_order": [...]}}` and a condition (for example `product_views_7d >= 3`), Check it, Try it on a sample visitor, Save, then switch it on.
- To test it fairly, create an experiment (variant with `config_overrides`), Start it, and read the verdict column later. Do not read results before each group has the minimum visitors.

## 3. Rolling back
- A rule: Rules > "Roll back to" a previous version, or switch the rule off.
- Config: Config and flags > Version history > Roll back.
- Everything: Overview > Switch off.
- An experiment: Stop.

## 4. Rules of the road built into the system
- No price, entitlement or payment is ever decided by the engine. Coupons are only displayed; checkout still validates them.
- Visitors without analytics consent: no profile, no experiments, no rules; they get the published config only.
- Withdrawing consent deletes that visitor's profile and scores (the browser tells the server).
- Deleting a user account deletes their engine profile (cascade).
- Saved rule and config versions cannot be edited; only new versions are added.
- A running experiment cannot change its traffic, segment or variants. A variant that makes a checkout metric clearly worse is stopped automatically (hourly), and the reason is recorded.
- AI can only add "proposed" notes. It cannot publish anything.

## 5. Tested here, and not
Tested (automatic, passing): 29 unit tests for rules validation and evaluation, conflict resolution, scheduling, experiment placement (no overlap, stable slices), flags, statistics, guardrails, insight parsing, admin validation, and the website's reply-cleaning helpers; all six SQL files on a local Postgres 16 (run twice, with stand-in auth/role functions): attributes from sample events and orders, consent withdrawal, scoring, experiment guards and automatic stop, ad reports, and who may call what.

NOT tested, because nothing here can reach your live site, Supabase or a browser:
- The three Edge Functions running on Supabase (`ie-decide`, `ie-admin`, `ie-insights`): written and logic-tested, but not deployed or called.
- The React screens (admin Intelligence panel, homepage shelf ordering, offer banner): only syntax-checked. `npm run build`, the existing test suite and a look in the browser are still needed. Three new vitest cases are in `src/lib/intelligenceCore.test.ts`; the same logic passed under Node, but vitest itself was not run.
- The real Supabase RLS and default privileges (my stand-ins imitate them), pg_cron scheduling, load, and the OpenAI call.
- Google sign-in (separate guide).

## 6. Known limits (honest list)
- `analytics_consent` is stated by the browser; the server cannot verify the cookie banner. The data kept is the same as analytics already keeps.
- Rate limiting in `ie-decide` is per function instance, not global. Anyone could create many throw-away visitor records; they are removed after 180 days of silence. Watch the size of `ie_subjects`.
- Attributes: 40 are defined, 30 are computed. The 9 vendor attributes (`vendor_*`) and `used_coupon` are defined but not yet computed, so rules using them will never match. The target of 150 attributes is not met: the list grows only with real data sources.
- Scores are simple rules, not machine learning. They are explainable and cheap, and are not validated against real churn yet. Vendor scoring is not built (buyers first).
- Ads: no revenue per placement exists in your data, so reports show reach, clicks and click rate. No server-side frequency cap per visitor; only the per-page banner limit (`ads.max_sponsored_per_page`).
- Offers: the engine can show a coupon code; there is no automatic redemption tracking per offer yet (use experiments + orders).
- Admin who are not super admins can read profiles and logs. Mention personalisation in your privacy policy.
- `ie_assignments` exists but is unused: assignment is a stable hash, so nothing needs storing.
