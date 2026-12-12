# Things that are now connected

Run in the Supabase SQL editor, one paste per file, in this order:
1. `20261208010000_admin_attention_and_stock.sql` (if not already run)
2. `20261208020000_seasonal_hero_resume.sql`  (faster banner generation, resumes where it stopped)
3. `20261208030000_connect_notifications.sql`

Then: `npx supabase functions deploy seasonal-hero-generate`, `npm run build`, deploy the site.
On Admin > Flyers press "Continue this month's banners" (each press paints up to 3 pictures; repeat until done).

What changed
- Admin ad and seasonal banner notices opened a page that did not exist (`?tab=advertising`). They now open Vendor advertising, or Flyers for the banner notices. Old notifications were fixed too.
- A seller is told when an admin rejects or withdraws a preorder listing (with the add-stock choice if it has no stock).
- A supplier is told when an admin approves them or sets them back to review.
- Seller overview has a "Needs you" list: sold-out products, disputes waiting for a reply, preorders waiting for approval. Each line opens the right page and disappears when handled.

## Sign-in separation and supplier sign-up
- `/users-login` (and `/auth`) is for buyers: a supplier who signs in there (password or Google) is signed out again and told to use the suppliers' page. `/suppliers-login` is for suppliers: a buyer is signed out and pointed to the buyers' page. Admins are never blocked (they use `/admin-login`). Rule lives in `src/lib/loginIntent.ts` (tested). Someone already signed in who opens the buyers' page is still sent to their own dashboard.
- A supplier who also wants to buy needs a second account with a different email.
- `/supplier-signup` uses `SellerSignupKit.tsx`: three steps (Account Owner, Store Details, Payout & Submit), password strength meter and confirm password (`src/lib/passwordStrength.ts`). Submit logic is unchanged.

## Google sign-in without the supabase.co page
`GoogleButton` shows Google's own button on the page and signs in with the returned token (`signInWithIdToken`), so visitors never see the Supabase address. It needs `VITE_GOOGLE_CLIENT_ID` (the same public Web client ID that is already in Supabase > Authentication > Providers > Google) and your site address under "Authorized JavaScript origins" in Google Cloud. Without the variable, or if Google's script is blocked, the old redirect button is shown.

## One device at a time
Signing in claims the account for that device (`claim_device`) and signs out every other login. `DeviceGuard` (mounted once in App) signs a device out within seconds (live) or a minute (fallback check) when another device has claimed it.

## Recommendations
Product pages remember what was viewed (this browser, and the account when signed in via `record_product_view`). "Picked for you" appears on the landing page, the marketplace home and under each product; with no history it shows "Popular right now".
