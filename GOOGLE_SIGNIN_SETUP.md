# Google sign in / sign up (buyers)

The button is on the buyer page (`/users-login`, and `/users-login?mode=signup`). It uses Supabase's built-in Google login, so **no secret goes in the code**. The code part is already in the project; the three steps below are in Google and Supabase and only you can do them.

## 1. Google Cloud (OAuth client)
1. Open https://console.cloud.google.com and pick the project you use for ITHUBAFRICA (or create one).
2. **APIs & Services > OAuth consent screen**: choose External, fill the app name (IT Hub Africa), support email, your logo, and your domain; add the authorised domain `ithubafrica.com` (use your real domain) and the Supabase domain `supabase.co`. Scopes: only `email`, `profile`, `openid`. Then click **Publish app** (while it says "Testing", only test users can sign in).
3. **APIs & Services > Credentials > Create credentials > OAuth client ID > Web application**.
   - Authorised JavaScript origins: `https://YOUR-DOMAIN` (and `http://localhost:5173` for testing).
   - Authorised redirect URI: `https://cgyzhkeliomwxwrpmnlh.supabase.co/auth/v1/callback`
4. Copy the **Client ID** and **Client secret**. Keep the secret private; never paste it in chat or the code.

## 2. Supabase
1. **Authentication > Providers > Google**: switch on, paste Client ID and Client secret, save.
2. **Authentication > URL Configuration**:
   - Site URL: `https://YOUR-DOMAIN`
   - Redirect URLs: add `https://YOUR-DOMAIN/users-login` (and `http://localhost:5173/users-login` for testing).

## 3. Deploy and test
1. Deploy the site (the new files are `src/components/auth/GoogleButton.tsx` and a small change in `src/pages/UserLogin.tsx`).
2. Open `/users-login`, click **Sign in with Google**, choose an account. You should land on the buyer dashboard.
3. Test twice: with a Google account that has no ITHUBAFRICA account yet (creates one) and with one that already registered by email using the same address (Supabase links them to the same account).

## Things to know
- **Buyers only.** The supplier sign up asks for terms, bank account and documents, so it is not offered with Google. A vendor signs in with email as before.
- Accounts made with Google have a name and email but **no phone number, buyer type or marketing choice**, because Google doesn't give them. Marketing consent stays "no". If you want phone collected, the next step is a short "finish your profile" screen; say if you want it.
- The reCAPTCHA/Turnstile check is not used for Google (Google does its own bot checks).
- The page's security headers do not need changing: the sign-in is a full-page trip to Google and back, not a pop-up or embedded frame.
- If you see "redirect_uri_mismatch", the redirect URI in step 1.3 does not match exactly. If you see "provider is not enabled", step 2.1 was not saved.

Not tested: I could not run the app or reach Google/Supabase from here, and the project's packages are not installed in my workspace, so the code was not type-checked or built. Please run `npm run build` once before deploying.
