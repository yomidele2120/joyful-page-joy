# Security checklist

## Database (SQL, run in this order in the Supabase SQL editor, one paste per file)
1. `supabase/migrations/20261211010000_single_device_and_views.sql`
2. `supabase/migrations/20261211020000_security_hardening.sql`
3. `supabase/security/audit.sql` (read-only). Send back the rows; fix each one separately.

What the hardening does: only admins can change roles (this closes an old policy that let any user give themselves the vendor role); every role change is logged in `security_events`; trigger functions can't be called from the browser; every SECURITY DEFINER function gets a fixed search_path.

## Supabase dashboard (cannot be done from code)
- Authentication > Providers > Email: minimum password length 8 or more; turn on leaked-password protection (Pro plan).
- Authentication > Attack Protection: keep CAPTCHA on; check rate limits for sign-ins and sign-ups.
- Authentication > Sessions: set "Time-box user sessions" or an inactivity timeout if you want people signed out automatically.
- Database > Settings: turn on SSL enforcement; add Network Restrictions if your plan has them.
- Project Settings > API: never put the service_role key in the website code or in Vercel variables that start with VITE_. Rotate it if it was ever pasted anywhere.
- Storage: keep `vendor-docs` private (audit row G lists public buckets).
- Give every admin their own account and turn on 2FA for the Supabase, Vercel, GitHub and Google accounts.
- Backups: Database > Backups (daily on paid plans; point-in-time recovery is an add-on).

## Audit result (2026-12-11)
- No table is missing row security. The "no policies" tables are server-only (tokens, queues, imports) as intended.
- `zego_call_usage` and `ad_wallet_settings` flagged but fine (service-role only; authenticated read of top-up limits).
- Fixed: `support_tickets` accepted forged tickets (any status, any user). See `20261211030000_support_ticket_guard.sql`.
- Left as is on purpose: public-read functions (plans, ads, reputation), `has_role` (policies need it), public buckets for product images, flyers, videos and shop logos.
- Optional clean-up: `products_backup_*` tables are old copies; drop them when you no longer need them.
