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
- The box now appears on sign-up, sign-in, admin sign-in and "forgot password". Every tick is checked by Google through the `secure-auth` function (redeploy it after updating the code).
- Account creation is fully enforced once step 6 is done.
- Sign-in and password reset are checked on the website, but Supabase itself cannot require reCAPTCHA, so someone who calls Supabase directly (skipping the website) is only stopped by Supabase's rate limits and the in-app lockout.
