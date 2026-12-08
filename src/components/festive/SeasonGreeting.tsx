import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { festiveActive } from '@/lib/festive';
import { GREETING_KEY, greetingDue, lagosDay } from '@/lib/greeting';
import { SantaFace } from './SantaFace';
import { Bauble, ChristmasTree, Gifts, Sparkle } from './ChristmasArt';

// A short Christmas welcome, once a day per browser, during the festive dates only (see lib/festive.ts).
// It waits a moment after the page opens so it never blocks the first thing a visitor sees loading.
export default function SeasonGreeting() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!festiveActive()) return;
    let last: string | null = null;
    try { last = localStorage.getItem(GREETING_KEY); } catch { /* private window: it will simply show each visit */ }
    if (!greetingDue(last)) return;
    const t = window.setTimeout(() => {
      setOpen(true);
      try { localStorage.setItem(GREETING_KEY, lagosDay()); } catch { /* ignore */ }
    }, 1200);
    return () => window.clearTimeout(t);
  }, []);

  if (!festiveActive()) return null;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-[340px] border-0 bg-transparent p-0 shadow-none sm:rounded-none [&>button]:hidden">
        <div className="relative mt-24 rounded-3xl bg-gradient-to-br from-[#fff3b0] via-[#f0a81c] to-[#fff3b0] p-[2.5px] shadow-[0_0_40px_rgba(246,196,69,0.45)]">
          {/* Father Christmas, sitting on the top edge of the card */}
          <div className="absolute -top-24 left-1/2 z-10 h-44 w-44 -translate-x-1/2 overflow-hidden rounded-full bg-[radial-gradient(circle_at_50%_35%,#fff6dc,#f9d98a)] shadow-[0_0_0_6px_rgba(246,196,69,0.25),0_8px_28px_rgba(0,0,0,0.4)] ring-4 ring-[#f6c445]">
            <SantaFace className="mx-auto h-[108%] w-auto" />
          </div>
          <div className="relative overflow-hidden rounded-[22px] bg-[radial-gradient(ellipse_at_50%_0%,#c8232b_0%,#8e1419_55%,#4f0a0f_100%)] px-6 pb-7 pt-24 text-center text-white">
            <div aria-hidden="true" className="festive-lights pointer-events-none absolute left-0 right-0 top-0 h-3 overflow-hidden rounded-t-3xl" />
            {/* decorations: hanging balls, a tree on the left and presents on the right, sparkles */}
            <Bauble color="gold" len={16} size={17} className="pointer-events-none absolute left-3 top-2" />
            <Bauble color="blue" len={28} size={15} className="pointer-events-none absolute left-11 top-2" />
            <Bauble color="green" len={22} size={17} className="pointer-events-none absolute right-12 top-2" />
            <Bauble color="gold" len={12} size={15} className="pointer-events-none absolute right-4 top-2" />
            <ChristmasTree className="pointer-events-none absolute left-2 top-[54px] h-[58px] w-auto drop-shadow-[0_3px_4px_rgba(0,0,0,0.35)]" />
            <Gifts className="pointer-events-none absolute right-2 top-[56px] h-[54px] w-auto drop-shadow-[0_3px_4px_rgba(0,0,0,0.35)]" />
            <Sparkle className="xmas-sparkle pointer-events-none absolute left-[22px] top-[150px] h-3.5 w-3.5" />
            <Sparkle className="xmas-sparkle pointer-events-none absolute right-[20px] top-[132px] h-4 w-4" style={{ animationDelay: '.8s' }} />
            <Sparkle className="xmas-sparkle pointer-events-none absolute left-[12px] bottom-[96px] h-3 w-3" style={{ animationDelay: '1.4s' }} />
            <Sparkle className="xmas-sparkle pointer-events-none absolute right-[14px] bottom-[70px] h-3.5 w-3.5" style={{ animationDelay: '.3s' }} />
            <Sparkle className="xmas-sparkle pointer-events-none absolute left-[46%] top-[168px] h-2.5 w-2.5" style={{ animationDelay: '1.9s' }} />
            <DialogTitle style={{ fontFamily: '"Big Shoulders Display", "Space Grotesk", system-ui, sans-serif' }} className="xmas-title text-[2.7rem] font-extrabold uppercase leading-[0.95] tracking-normal">
              Merry Christmas!
            </DialogTitle>
            <DialogDescription className="mx-auto mt-3 max-w-[16rem] text-[0.95rem] leading-snug text-white/85">
              From all of us at IT Hub Africa. Wishing you joy this season, and good deals from verified suppliers across Nigeria.
            </DialogDescription>
            <Link to="/products" onClick={() => setOpen(false)}
              className="xmas-btn mt-6 inline-flex h-12 w-full items-center justify-center rounded-full bg-gradient-to-b from-[#ffe27a] via-[#f6c445] to-[#e0961a] text-base font-bold text-[#5c0d12] shadow-[0_4px_14px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.7)] transition hover:brightness-105 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white/70">
              Find a gift
            </Link>
            <button type="button" onClick={() => setOpen(false)} className="mt-3 text-sm font-medium text-white/80 underline-offset-4 hover:text-white hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70">
              Continue browsing
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
