# ITHUBAFRICA Intelligence Engine: Phase 1 architecture

Status: **design only. No code, migrations or Edge Functions have been written or run for this engine yet.**
Everything below is built on what the project already has (checked in this repo, not assumed).

## 1. What the engine does for a marketplace

Your prompt was written for a mobile game. ITHUBAFRICA is a multi-vendor marketplace, so the same ideas map like this:

| Prompt idea | ITHUBAFRICA version |
|---|---|
| User profiling | Buyer and vendor profiles: browsing, search, cart, checkout, orders, wishlist, RFQs, inquiries, chat |
| Rules engine | "If a buyer viewed 3+ laptops and has not bought, show the laptop shelf and a coupon" |
| Remote config | Homepage shelves, banners, feature flags, ad slots, promo copy, checkout nudges, change without redeploy |
| A/B tests | Hero layouts, shelf order, checkout copy, ad placement, vendor onboarding flow |
| Ad management | Your existing sponsored placements and vendor ad campaigns: caps, performance, revenue per placement |
| Offers | Existing coupons, BNPL, subscriptions, ad bundles: who sees which, conversion tracking |
| AI / prediction | Churn risk (vendors and buyers), engagement score, anomaly flags, plain-language insights |
| Dashboard | New "Intelligence" section inside the existing admin dashboard |

Not carried over: game difficulty, power-ups and in-game economy. They don't apply.

## 2. What already exists (reuse, do not rebuild)

- **Event collection:** `analytics_events` table, `src/lib/analytics.ts`, `src/lib/tracking.ts` (one call fans out to own analytics, Meta Pixel, TikTok Pixel). Admin > Traffic reads it. See `SITE_ANALYTICS_SETUP.md`.
- **Consent:** `src/lib/consent.ts`, `ConsentContext`, `CookieConsent.tsx`. "analytics" and "marketing" are separate. The engine must obey them.
- **Attribution:** `order_attribution`, `src/lib/attribution.ts`.
- **Ads:** `sponsored_campaigns`, `sponsored_metrics`, `advertising_impressions`, `advertising_clicks`, `vendor_advertising_*`, `marketplace_campaigns`, `marketplace_ranking_weights`, `external_ad_campaigns`.
- **Money:** `payments`, `coupons`, `platform_subscriptions`, `plan_prices`, `ad_wallet_*`, `referral_*`, Paystack and BNPL functions. All verified server-side already.
- **AI:** OpenAI via Edge Functions, `ai_feature_settings`, `ai_usage_logs`, `ai_cost_ledger` (cost tracking exists).
- **Admin:** `AdminDashboard.tsx`, `admin_audit_logs`, `user_roles`, `super_admins`.
- **Scale notes:** `SCALE_5M.md`, `CACHING.md`.
- **Nothing exists yet** for: experiments, feature flags, remote config, rule engine, user segments. (Searched src, migrations and functions.)

## 3. Stack decision

Stay on **Supabase Postgres + Edge Functions + your React admin**. Reasons: no second server to pay for, secure and deploy, and every table above is already there.

| Prompt suggestion | Decision | Why |
|---|---|---|
| FastAPI backend | **No** | Edge Functions (Deno/TypeScript) do the same job inside Supabase. A separate Python server adds cost and a second auth path. |
| Redis | **Not at first** | Postgres plus HTTP caching and a client cache is enough. Add Upstash Redis later only if decision latency measures too slow. |
| PostHog / Firebase Analytics | **No** | `analytics_events` already records the data in your own database. Duplicating it adds cost and consent complexity. |
| GrowthBook | **No, custom** | Experiments are small tables plus hashing. Owning them keeps data in Supabase. |
| Firebase Remote Config | **No, custom** | Same reason. Config lives in Postgres with versions and rollback. |
| scikit-learn | **Later, optional** | Start with explainable SQL scoring. Add Python offline jobs only when there is enough data to justify them. |
| pg_cron | **Yes** | Nightly attribute rollups and experiment checks. |
| OpenAI | **Yes, already used** | For written insights only, never for deploying changes. |
| React admin | **Yes, existing** | New Intelligence section. |

## 4. System overview

```
Browser / app
  analytics.ts --events--> analytics_events (existing, consent-gated)
  ie client    --ask----> Edge Function ie-decide --reads--> ie_* tables
       ^  cached 5 min in memory + localStorage, bundled defaults if offline
       |
pg_cron (nightly/hourly)
  ie_refresh_attributes()  -> ie_user_attributes   (computed from events, orders, ads)
  ie_check_experiments()   -> stops or flags experiments
  ie_score_churn()         -> ie_predictions
       |
Admin > Intelligence (rules, config, flags, experiments, segments, logs, insights)
  every change -> new version row + admin_audit_logs entry
```

Money-moving paths (checkout, Paystack, refunds, payouts, subscriptions) stay exactly as they are. The engine **never changes a charged price**. It can change what is shown, in what order, and which existing coupon or offer is offered.

## 5. Data model (new tables, prefix `ie_`)

All have RLS on. Admin-only write. Public clients never read these tables directly; they go through `ie-decide`.

| Table | Purpose |
|---|---|
| `ie_attribute_defs` | Catalogue of attributes (key, type, source, computation, consent needed, PII flag). Target 150, started with ~40 real ones. |
| `ie_user_attributes` | One row per subject (`visitor_id` and/or `user_id`): `attrs jsonb`, `computed_at`. |
| `ie_segments` | Named segments, defined by a condition JSON (reuses the rule condition format). |
| `ie_rules` / `ie_rule_versions` | Rule definitions. Edits create a new version; one version is "live". |
| `ie_rule_logs` | Sampled execution log: subject, rules matched, winner, actions, config version. |
| `ie_config_keys` | Typed config keys with allowed values and a safe default. |
| `ie_config_versions` | Immutable snapshots of the full config. Publish and rollback move a pointer. |
| `ie_flags` | Feature flags with rollout % and segment targeting. |
| `ie_experiments`, `ie_variants` | Experiments, control and variants, traffic share, metric, guardrails, status. |
| `ie_assignments` | Stable subject-to-variant assignment. |
| `ie_exposures` | First exposure per subject and experiment. De-duplicated. |
| `ie_predictions` | Churn / engagement scores with the top reasons. |
| `ie_insights` | AI-written findings, status `proposed` until an admin acts on them. |

Subject identity: anonymous `visitor_id` (already in `analytics_events`), joined to `user_id` after sign-in. Anonymous visitors with no analytics consent get only the **default config**, no profile, no assignment.

## 6. Attributes

Computed by SQL from existing tables, grouped:
- Account: created_at, role (buyer/vendor), plan, verification status
- Activity: sessions 7/30d, last_active, days_since_active, avg session length, total active time
- Browsing: top categories, search terms count, product views 7/30d, devices
- Commerce: orders, total spend, avg order value, last order date, cart abandons, coupon use, BNPL use, refunds
- Engagement with ads/offers: sponsored impressions seen, clicks, coupons shown/used (marketplace buyers)
- Vendor: products live, orders received, ad spend, ad wallet balance, subscription tier, days to plan expiry
- Risk: churn score, risk flags (from existing `risk_flags`)

Each attribute declares its source, the consent it needs, and whether it is personal data. Attributes needing "marketing" consent are skipped if the visitor has not allowed it.

## 7. Rules engine

Evaluated server-side in `ie-decide`. JSON format (same shape as your example):

```json
{
  "rule_id": "engaged_laptop_browser",
  "enabled": true,
  "priority": 10,
  "starts_at": "2026-12-10T00:00:00Z",
  "expires_at": "2026-12-31T23:59:59Z",
  "segments": ["buyers"],
  "conditions": { "and": [
    { "attr": "views_laptops_7d", "gte": 3 },
    { "attr": "orders_count", "eq": 0 },
    { "not": { "attr": "device", "eq": "tablet" } }
  ]},
  "actions": { "shelf": "laptops_top", "offer": "coupon:WELCOME5" },
  "exclusive_group": "homepage_shelf"
}
```

- Operators: eq, ne, gt, gte, lt, lte, in, nin, between, exists, plus and/or/not nesting; relative time (`within_days`).
- **Conflict resolution:** rules sharing an `exclusive_group` are resolved by highest priority, then newest version. Non-exclusive actions merge. Every decision is logged with the winning rule.
- **Validation:** JSON Schema on save, unknown attributes and unknown action keys rejected, actions limited to a whitelist of allowed config keys.
- **Operations:** enable/disable, schedule, version history, one-click rollback to a prior version, dry-run against a sample subject before publish.
- **Scale:** rules compiled once per config version and cached in the function instance; at thousands of rules, indexing by attribute is the later optimisation.

## 8. Remote config and flags

- Typed keys with schema, bounds and a default (e.g. `home.shelf_order`, `ads.max_per_page`, `checkout.nudge_text`).
- Publish creates an immutable `ie_config_versions` row. Rollback points back to an earlier version.
- Client: fetches via `ie-decide`, caches in memory and localStorage, falls back to **bundled defaults** if offline or the call fails. The site must work identically if the engine is down.
- Tamper protection: config only controls presentation and offers. Anything involving money or entitlements is re-checked server-side by the existing functions. The decision payload is signed (HMAC) so a cached copy can't be edited into new values without detection for server-trusted uses.

## 9. Experiments

- Assignment: deterministic hash of `subject + experiment_key`, so it is stable and needs no lookup. Written to `ie_assignments` for audit.
- Variants with traffic weights, control group, eligibility segment.
- **No overlap:** experiments declare a `layer`; a subject is in at most one experiment per layer.
- Metrics: conversion, add-to-cart, checkout start, orders, retention (return within 7 days), ad revenue per visitor.
- Guardrails: minimum sample, two-proportion z-test / confidence interval, "not reliable yet" label below sample threshold, auto-stop on a guardrail breach (e.g. checkout conversion drops beyond a set limit) or on end date.
- **Pricing policy:** no experiments that charge different users different prices for the same product, and nothing targeting by sensitive attributes. Price-related tests are limited to how a price or discount is *presented* (e.g. showing "was/now" or instalment price), with the same price payable by everyone.

## 10. Ads and offers

- **Ads:** reuse `advertising_impressions` and `advertising_clicks` for tracking. Add per-visitor frequency caps (per page, per session, per day) decided in `ie-decide`, and a placement report (impressions, clicks, CTR, revenue by placement and experiment). Ad networks plug in through an adapter table; your Google Ads / Meta / TikTok work stays separate.
- **Offers:** the engine only selects among **existing** offers (coupons, subscription promos, ad bundles, BNPL). Redemption, validation and entitlement stay in the current server functions. Conversion is attributed through `order_attribution` plus an `offer_id` on the exposure.
- Rewarded ads and virtual currency (from the prompt) are **out of scope** unless you want them; they don't exist in the marketplace.

## 11. AI and prediction

1. **Now:** explainable scores in SQL: churn risk from recency, frequency and decline in activity; for vendors: no new products, no orders, plan expiry soon, empty ad wallet. Each score stores its top reasons.
2. **Later (needs data):** logistic regression or gradient boosting in an offline Python job, replacing the heuristic only if it measurably beats it.
3. **LLM insights:** OpenAI writes plain summaries from aggregated numbers (never raw personal data), stored as `proposed`. **AI can never publish a rule, config or experiment.** An admin must approve; the normal versioning and rollback apply. Costs are logged in `ai_cost_ledger`.

## 12. Admin dashboard (inside existing admin)

Sections, in build order: Overview, Rules, Remote config and flags, Experiments, Segments, Ads analytics, Offers, Predictions and insights, User profile viewer, Logs and audit, Config history. Interactive charts and searchable tables use the components the admin already uses. Roles: super admin edits and publishes; other admin roles read-only unless granted.

## 13. Security and privacy

- Edge Function validates input, rate-limits per visitor and IP, returns only the minimum payload; secrets stay in Supabase secrets.
- RLS on all `ie_*` tables, writes through admin-only functions, every change in `admin_audit_logs`.
- Consent: no profiling without "analytics" consent; no marketing-based attributes without "marketing". Data minimisation: no raw search text beyond what analytics already holds, no names/emails in `ie_user_attributes`. Retention: events pruned at 180 days (existing guidance), attributes recomputed.
- Add to privacy policy that the site personalises content (Nigeria NDPA wording needs your lawyer's review; I'm not giving legal advice).
- Backups: Supabase backups cover all tables; config versions make rule/config rollback instant.

## 14. Phase plan (zip after each phase)

| Phase | Deliverable | Needs your run |
|---|---|---|
| 1 | This document | none |
| 2 | `ie_*` migrations, RLS, audit hooks, seed of attribute defs | SQL in Supabase editor |
| 3 | Attribute computation functions, nightly refresh, identity join | SQL + pg_cron |
| 4 | Rules schema, validator, evaluator, `ie-decide` v1, tests | deploy function |
| 5 | Config and flags, client cache with bundled fallback | deploy site |
| 6 | Experiments, assignment, stats, guardrails | SQL + deploy |
| 7 | Ad caps, placement reports, offer selection | SQL + deploy |
| 8 | Churn scoring, insights | SQL + secret check |
| 9 | Admin Intelligence section | deploy site |
| 10 | Security review, load test, runbook | review |

I can test SQL and evaluator logic here with local Postgres and unit tests. I cannot run your live Supabase, deploy functions, or load-test production; those I'll hand to you with exact steps.

## 15. Open decisions (need your answer before Phase 2)

1. **Scope of subjects:** buyers only first, or buyers and vendors together? (Recommend buyers first, vendor scores in Phase 8.)
2. **First use case** to prove the engine end to end: homepage shelf personalisation, or abandoned-cart coupon, or vendor churn alerts? (Recommend homepage shelf order: low risk, visible.)
3. **Who can publish rules:** only you (super admin), or other admins too?
4. **Anonymous visitors:** personalise only after analytics consent (recommended), or also give everyone safe defaults with no profile?

## 16. Decisions taken (user chose "recommended build")
Buyers first (vendor scores in phase 8) · first use case: homepage shelf order · only super admins publish; other admins read-only · visitors without analytics consent get only the safe defaults.

## 17. Phase status
All ten phases are built. See `INTELLIGENCE_ENGINE_RUNBOOK.md` for setup order, rollback, what was tested and what was not.
Differences from the plan above: no Redis, FastAPI, PostHog, GrowthBook or Firebase (decision in section 3); ad revenue per placement is not available in the data; the Python/ML model is deferred; 30 of 40 defined attributes are computed so far (vendor ones and used_coupon are not).
