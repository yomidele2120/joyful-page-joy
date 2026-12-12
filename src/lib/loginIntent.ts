// Keeps the two sign-in pages separate: the buyers' page is for buyers, the suppliers' page is for suppliers.
// Admins have their own page (/admin-login) and are never blocked here.

export type Audience = 'buyer' | 'seller';

/** Returns a message when these roles may not sign in on the given page, or null when they may. */
export function signInBlock(audience: Audience, roles: string[]): string | null {
  if (roles.includes('admin')) return null;
  const isVendor = roles.includes('vendor');
  if (audience === 'buyer' && isVendor) {
    return 'This is a supplier account. Please sign in on the suppliers’ sign-in page.';
  }
  if (audience === 'seller' && !isVendor) {
    return 'This is a buyer account. Please sign in on the buyers’ sign-in page, or create a supplier account with a different email.';
  }
  return null;
}

const KEY = 'ith_google_intent';
/** Remember that a Google sign-in was started from the buyers' page, so a supplier coming back from Google can be turned away. */
export function setGoogleIntent(a: Audience | null) {
  try { a ? sessionStorage.setItem(KEY, a) : sessionStorage.removeItem(KEY); } catch { /* private mode */ }
}
export function takeGoogleIntent(): Audience | null {
  try { const v = sessionStorage.getItem(KEY); sessionStorage.removeItem(KEY); return v === 'buyer' || v === 'seller' ? v : null; } catch { return null; }
}

// While a Google sign-in is being checked, pages must not redirect on their own.
let busy = false;
export const setAuthBusy = (b: boolean) => { busy = b; };
export const authBusy = () => busy;

/** Set before a Google sign-in that leaves the site, so the new device can claim the account when it comes back. */
const CLAIM_KEY = 'ith_claim_pending';
export const setClaimPending = () => { try { sessionStorage.setItem(CLAIM_KEY, '1'); } catch { /* ignore */ } };
export const takeClaimPending = () => { try { const v = sessionStorage.getItem(CLAIM_KEY) === '1'; sessionStorage.removeItem(CLAIM_KEY); return v; } catch { return false; } };
