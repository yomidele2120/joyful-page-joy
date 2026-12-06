import { useState } from 'react';
import { Link } from 'react-router-dom';
import { X } from 'lucide-react';
import { useIntelligence } from '@/lib/intelligence';

// Shows the coupon the intelligence engine picked for this visitor (a rule's "offer": "coupon:CODE").
// It only displays the code. The coupon itself is checked and applied at checkout by the existing coupon system,
// so a wrong or expired code simply will not work there. Closing it hides it for this visit.
const KEY = 'ie_offer_closed';
export default function OfferBanner() {
  const { offer } = useIntelligence();
  const [closed, setClosed] = useState(() => { try { return window.sessionStorage.getItem(KEY) === '1'; } catch { return false; } });
  const code = offer?.startsWith('coupon:') ? offer.slice(7) : '';
  if (!code || closed) return null;
  return (
    <div className="border-b border-border bg-accent/10">
      <div className="container flex max-w-[1440px] items-center justify-between gap-3 py-2 text-sm">
        <p className="text-foreground">
          Use code <span className="rounded bg-background px-2 py-0.5 font-mono font-semibold">{code}</span> at checkout.{' '}
          <Link to="/products" className="font-semibold text-primary underline-offset-4 hover:underline">Start shopping</Link>
        </p>
        <button type="button" aria-label="Close" className="rounded p-1 hover:bg-background"
          onClick={() => { setClosed(true); try { window.sessionStorage.setItem(KEY, '1'); } catch { /* ignore */ } }}>
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
