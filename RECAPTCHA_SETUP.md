# Google reCAPTCHA setup (sign-up)

Supabase cannot check Google reCAPTCHA itself, so new accounts are created through the `secure-auth` function, which asks Google to verify the tick first. Buyer sign-up and supplier sign-up both use it. Sign-in pages do not show the box (see "What it protects").

1. Go to https://www.google.com/recaptcha/admin > Create. Type: **reCAPTCHA v2 > "I'm not a robot" checkbox**. Add your domains (`ithubafrica.com`, `www.ithubafrica.com`). You get a Site key (public) and a Secret key (private).
2. Vercel > Environment Variables: add `VITE_RECAPTCHA_SITE_KEY` = the site key. Make sure `VITE_TURNSTILE_SITE_KEY` is NOT set (Turnstile wins if both exist). Redeploy.
3. Supabase secret (never in code or Vercel): `npx supabase secrets set RECAPTCHA_SECRET_KEY=<secret key> --project-ref cgyzhkeliomwxwrpmnlh`
4. Deploy the function: `npx supabase functions deploy secure-auth --project-ref cgyzhkeliomwxwrpmnlh` (do not add --no-verify-jwt).
5. Test: open the buyer sign-up and supplier sign-up pages. The checkbox appears; the button stays off until it is ticked; an account is created and signed in.
6. To make it enforced (otherwise a bot can skip the website and call Supabase directly): Supabase > Authentication > Sign In / Providers > turn OFF "Allow new users to sign up". Email sign-ups then work only through `secure-auth`.
   - Trade-off: with sign-ups off, a brand-new person cannot create an account with the Google button (existing Google accounts still sign in). If you want Google sign-up for newcomers, leave this switch on and accept that email sign-up is only softly protected.
   - If anything breaks, switch it back on and sign-up works again.

## What it protects
- Enforced: account creation (only with step 6).
- Not enforced: password sign-in and "forgot password" go straight to Supabase, which only offers Turnstile/hCaptcha for those. Supabase's built-in rate limits (Authentication > Rate Limits) and the in-app lockout cover them. If you want a checked box on sign-in too, use Turnstile instead (COMPLIANCE_SETUP.md).
