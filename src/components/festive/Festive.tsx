import { Link } from 'react-router-dom';
import { festiveActive } from '@/lib/festive';

// Small, decorative Christmas touches (lights and a message bar; no snow, this is Nigeria). The lights are aria-hidden,
// ignore the mouse, and stop twinkling for people who have asked their device for reduced motion (see index.css).

/** A string of lights along the bottom edge of the header. */
export function FestiveLights() {
  if (!festiveActive()) return null;
  return <div aria-hidden="true" className="festive-lights pointer-events-none h-3 w-full overflow-hidden" />;
}

/** A slim message bar for the top of the landing page and the home page. */
export function FestiveStrip({ className = '' }: { className?: string }) {
  if (!festiveActive()) return null;
  return (
    <div className={`bg-gradient-to-r from-[#8e1b1b] via-[#b3262b] to-[#0f5a3c] text-white ${className}`}>
      <div className="container flex flex-wrap items-center justify-center gap-x-3 gap-y-1 py-2 text-center text-sm font-medium">
        <span aria-hidden="true">🎄</span>
        <span>Merry Christmas from IT Hub Africa. Gifts from verified suppliers.</span>
        <Link to="/products" className="rounded-full bg-white/95 px-3 py-0.5 text-xs font-bold text-[#8e1b1b] transition-colors hover:bg-white">Find a gift</Link>
      </div>
    </div>
  );
}
