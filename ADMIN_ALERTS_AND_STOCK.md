# Admin "needs you" alerts and seller stock rules

Run `supabase/migrations/20261208010000_admin_attention_and_stock.sql` once in the Supabase SQL editor (one paste), then deploy the site.

## Admin
The pop-up in the corner of every admin page now lists everything waiting for the admin, and each line opens the exact section:
suppliers waiting for approval (Suppliers), supplier documents (Marketplace > Supplier verification), preorder products
(Marketplace > Listings), vendor ads / ad wording / ad boost payments (Vendor ads), support requests (Marketplace > Support),
buyer disputes (Marketplace > Disputes), delivery disputes and refunds to send (Disputes), cancellation and refund requests
(Marketplace > Cancellations and refunds), risk flags (Risk review).
Counts are read live. A line disappears when its last item is dealt with (the list refreshes after every admin save, and every 30 seconds).
A queue whose table does not exist yet counts as 0 and never breaks the list.

## Sellers and stock
- A new product cannot be listed with 0 stock (form check plus a database rule). Preorders may start at 0. Admins are exempt.
- When stock runs out (an order takes the last one, or the seller sets 0) the seller gets one notification. Its link opens
  Products with a window: Add stock (a number) or Delete product; a small link lets them leave it as sold out on purpose.
- Products with no stock show a red "Sold out" mark in the list, and a banner on the Products page keeps listing sold-out products
  the seller has not decided about. Adding stock clears all of it.
- Delete uses the existing safe remover: a product with past orders is hidden instead of erased.
- Products that were already at 0 before this update get the banner and the Sold out mark, but no notification (one is sent from the next sell-out).

Tested here: the SQL on a local Postgres with stand-ins for the Supabase tables (admin list incl. missing tables, refusal for non-admins,
0-stock rule, sell-out notification once, no repeat, reset on restock, preorders exempt) and the stock rules (3 unit tests).
Not tested: the website itself (not built or opened in a browser) and the migration on your live database.
