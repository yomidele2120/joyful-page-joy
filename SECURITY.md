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

## Function audit (2026-12-11)
- Payment webhooks (Paystack, Klump, CreditDirect, Cloudflare Stream, Resend) check signatures or re-verify with the provider, and match amounts to our own records. No change needed.
- Admin-only functions check the role in the database. Money moves only through server functions; no client write policies exist on wallet, payout or ledger tables.
- **Found and fixed in the project: `setup-admin` contained an admin email and password in plain text and could be called by anyone.** It was left out of this zip. Change that admin password now and delete the deployed copy: `npx supabase functions delete setup-admin --project-ref cgyzhkeliomwxwrpmnlh`.
- A `.env.local` holding a Vercel token was in the project folder. It is left out of the zip; it is not needed to build.

## Added
- `20261211040000_data_rights_and_audit.sql`: "Download my data" and "Delete my account" request (Your data card in buyer and supplier dashboards, requests listed for admins under Support), and an admin audit log of changes to payouts, vendors, BNPL, plans, prices and marketplace settings (table `admin_audit_logs`).
- `20261211050000_storage_limits.sql`: 10 MB and file-type limits on uploads, enforced by the server.
- `.github/dependabot.yml`: weekly package security updates.

## Only you can do these
1. Change the admin password that was in `setup-admin`, and delete that function (command above). Check Authentication > Users that no unknown admin exists, and Database > `user_roles` lists only the people you expect.
2. Turn on 2FA on Supabase, Vercel, GitHub, Google, Paystack, Cloudinary, OpenAI, Resend, your domain registrar and your email.
3. Rotate keys that were ever shared (Vercel token in the old `.env.local`, any service-role key, any API key pasted in chat).
4. Supabase dashboard: min password length 8+, leaked-password protection, SSL enforcement, log and usage alerts, billing limits in OpenAI and Resend. Confirm daily backups and do one test restore.
5. Put Cloudflare (free) in front of the domain; turn on GitHub secret scanning.
6. Have a lawyer check the privacy policy against the Nigeria Data Protection Act and whether you must register with the NDPC.
