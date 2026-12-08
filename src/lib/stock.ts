// Stock rules for sellers. The database enforces the same rule for new listings (see the 20261208010000 migration);
// this gives the seller a clear message before anything is uploaded.

export type StockResult = { ok: true; value: number } | { ok: false; error: string };

const whole = (raw: string): number | null => {
  const t = String(raw ?? '').trim();
  if (!/^\d+$/.test(t)) return null;
  const n = Number(t);
  return Number.isSafeInteger(n) ? n : null;
};

/** Stock for a NEW product: at least 1, unless it is a preorder (those sell before the goods arrive). */
export function parseNewStock(raw: string, isPreorder: boolean): StockResult {
  const n = whole(raw);
  if (n === null) return { ok: false, error: 'Enter how many you have in stock, as a whole number.' };
  if (n < 1 && !isPreorder) return { ok: false, error: 'Stock must be at least 1. A product with no stock cannot be listed.' };
  return { ok: true, value: n };
}

/** Stock added to a sold-out product: at least 1. */
export function parseRestock(raw: string): StockResult {
  const n = whole(raw);
  if (n === null || n < 1) return { ok: false, error: 'Enter how many you now have, at least 1.' };
  if (n > 1_000_000) return { ok: false, error: 'That number is too large. Check it and try again.' };
  return { ok: true, value: n };
}

/** A product counts as sold out when it has no stock and is not a preorder. */
export const isSoldOut = (p: { stock_quantity?: number | null; is_preorder?: boolean | null }): boolean =>
  (p.stock_quantity ?? 0) <= 0 && !p.is_preorder;
