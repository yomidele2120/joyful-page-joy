import { useState } from 'react';
import { Banknote, Camera, Handshake, Home, Search, ShieldCheck, Smartphone, Store, Truck, type LucideIcon } from 'lucide-react';

// A story told in pictures, so anyone can follow it without reading: look at the arrows from left to right.
// Photos live in /public/story/<name>.jpg. If a photo is missing, the step shows a big picture symbol instead, so nothing looks broken.
// Replace any photo by saving a file with the same name (landscape, about 1200x900).

type Step = { img: string; icon: LucideIcon; title: string; line: string; tone: string; pos?: string };

const BUYER: Step[] = [
  { img: 'buyer-1-search', icon: Search, title: 'Find it', line: 'Look for what you need on your phone.', tone: 'bg-[#0a2236]' },
  { img: 'buyer-2-ask', icon: Handshake, title: 'Ask the seller', line: 'Compare prices or ask for a quote.', tone: 'bg-[#1b6b5a]' },
  { img: 'buyer-3-pay', icon: ShieldCheck, title: 'Pay safely', line: 'Your money is held safe until it arrives.', tone: 'bg-[#d95c12]' },
  { img: 'buyer-4-receive', icon: Home, title: 'Receive it', line: 'The seller delivers to your door.', tone: 'bg-[#5b3f8c]' },
];
const SELLER: Step[] = [
  { img: 'seller-1-shop', icon: Store, title: 'Open your shop', line: 'Sign up free. It takes a few minutes.', tone: 'bg-[#0a2236]' },
  { img: 'seller-2-photo', icon: Camera, title: 'Add your goods', line: 'Take a photo with your phone and set a price.', tone: 'bg-[#1b6b5a]' },
  { img: 'seller-3-order', icon: Smartphone, title: 'Get an order', line: 'A buyer orders. You get a message.', tone: 'bg-[#d95c12]' },
  { img: 'seller-4-deliver', icon: Truck, title: 'Send it', line: 'Pack it and hand it to the rider.', tone: 'bg-[#5b3f8c]' },
  { img: 'seller-5-paid', icon: Banknote, title: 'Get paid', line: 'Money goes into your bank account.', tone: 'bg-[#0a7a3d]' },
];

const DISPLAY = { fontFamily: '"Big Shoulders Display", "Space Grotesk", system-ui, sans-serif' } as const;
// Each photo is laid a little off-straight and a little off-level, like prints on a table, so it reads as a story and not a grid.
const TILT = [-1.4, 1.1, -0.8, 1.5, -1.1];
const DROP = [0, 34, 6, 40, 0];

function Photo({ s, i }: { s: Step; i: number }) {
  const [missing, setMissing] = useState(false);
  const Icon = s.icon;
  return (
    <div className="relative aspect-[4/3] overflow-hidden rounded-md shadow-[0_10px_24px_-8px_rgba(10,34,54,0.45)] ring-1 ring-black/10" style={{ transform: `rotate(${TILT[i % TILT.length]}deg)` }}>
      <div className={`absolute inset-0 ${s.tone}`} />
      {!missing && <img src={`/story/${s.img}.jpg`} alt={s.line} loading="lazy" onError={() => setMissing(true)} className="absolute inset-0 h-full w-full object-cover" />}
      {missing && <div className="absolute inset-0 flex items-center justify-center text-white"><Icon className="h-14 w-14" strokeWidth={1.5} aria-hidden="true" /></div>}
    </div>
  );
}

// Hand-drawn style arrows (dashed, a little wobbly). Wide screens: one to the next photo on the right. Phones: one sweeping down to the next photo.
const ArrowAcross = ({ flip }: { flip: boolean }) => (
  <svg aria-hidden="true" viewBox="0 0 44 40" fill="none" className={`pointer-events-none absolute -right-[40px] top-[26%] z-10 hidden h-10 w-11 text-[#f26a1b] md:block ${flip ? '[transform:scaleY(-1)]' : ''}`}>
    <path d="M3 28 C 10 8, 26 4, 38 22" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeDasharray="1 6" />
    <path d="M37.5 13 L38 22 L30 18" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
const ArrowDown = ({ photoOnRight }: { photoOnRight: boolean }) => (
  <svg aria-hidden="true" viewBox="0 0 120 48" fill="none" className={`pointer-events-none absolute -bottom-[54px] z-10 h-12 w-[120px] text-[#f26a1b] md:hidden ${photoOnRight ? 'right-[18%] [transform:scaleX(-1)]' : 'left-[18%]'}`}>
    <path d="M6 4 C 6 30, 80 10, 108 38" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeDasharray="1 6" />
    <path d="M105.4 28.3 L108 38 L98.3 35.4" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export default function PictureStory({ kind, title }: { kind: 'buyer' | 'seller'; title: string }) {
  const steps = kind === 'buyer' ? BUYER : SELLER;
  return (
    <section className="container max-w-[1200px] py-14 sm:py-20" aria-label={title}>
      <h2 style={DISPLAY} className="mb-10 text-4xl font-extrabold uppercase leading-[0.95] sm:text-5xl">{title}</h2>
      <ol className={`mx-auto grid max-w-md gap-y-[72px] md:max-w-none md:gap-x-9 md:gap-y-0 ${steps.length === 5 ? 'md:grid-cols-5' : 'md:grid-cols-4'}`}>
        {steps.map((s, i) => {
          const right = i % 2 === 1;   // phones: photos zig-zag, left then right
          return (
            <li key={s.img} className="relative flex items-center gap-4 md:block" style={{ ['--drop' as string]: `${DROP[i % DROP.length]}px` }}>
              <div className={`w-[58%] shrink-0 md:w-auto md:mt-[var(--drop)] ${right ? 'order-2' : ''}`}><Photo s={s} i={i} /></div>
              <div className={`min-w-0 flex-1 md:mt-4 ${right ? 'order-1 text-right md:text-left' : ''}`}>
                <h3 style={DISPLAY} className="text-[1.7rem] font-extrabold leading-none md:text-2xl">{s.title}</h3>
                <p className="mt-1.5 text-sm leading-snug text-muted-foreground md:hidden lg:block">{s.line}</p>
              </div>
              {i < steps.length - 1 && <><ArrowAcross flip={i % 2 === 1} /><ArrowDown photoOnRight={right} /></>}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
