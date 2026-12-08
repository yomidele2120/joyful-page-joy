import { useState } from 'react';
import { ArrowDown, ArrowRight, Banknote, Camera, Handshake, Home, Search, ShieldCheck, Smartphone, Store, Truck, type LucideIcon } from 'lucide-react';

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

function Scene({ s, i }: { s: Step; i: number }) {
  const flip = i % 2 === 1;   // phones: every second photo sits on the right, so the story zig-zags down the page
  const [missing, setMissing] = useState(false);
  const Icon = s.icon;
  return (
    <div className={`relative flex overflow-hidden rounded-2xl bg-card shadow-md ring-1 ring-border sm:block ${flip ? 'flex-row-reverse' : ''}`}>
      <div className={`relative aspect-[4/3] w-[46%] shrink-0 sm:w-auto ${s.tone}`}>
        {!missing && <img src={`/story/${s.img}.jpg`} alt={s.line} loading="lazy" onError={() => setMissing(true)} style={s.pos ? { objectPosition: s.pos } : undefined} className="absolute inset-0 h-full w-full object-cover" />}
        {missing && <div className="absolute inset-0 flex items-center justify-center text-white"><Icon className="h-20 w-20" strokeWidth={1.5} aria-hidden="true" /></div>}
        {/* Numbers only on tablets (two cards across, no arrows). Phones have the zig-zag and down arrows, desktop has the side arrows. */}
        <span className="absolute left-3 top-3 hidden h-9 w-9 items-center justify-center rounded-full bg-white text-lg font-extrabold text-[#0a2236] shadow sm:flex lg:hidden">{i + 1}</span>
        {!missing && <span className="absolute bottom-3 right-3 hidden h-10 w-10 sm:flex items-center justify-center rounded-full bg-white/95 text-[#0a2236] shadow"><Icon className="h-5 w-5" aria-hidden="true" /></span>}
      </div>
      <div className="flex flex-col justify-center p-3 sm:block sm:p-4">
        <h3 className="font-heading text-base font-bold sm:text-lg">{s.title}</h3>
        <p className="mt-1 text-sm text-muted-foreground">{s.line}</p>
      </div>
    </div>
  );
}

export default function PictureStory({ kind, title }: { kind: 'buyer' | 'seller'; title: string }) {
  const steps = kind === 'buyer' ? BUYER : SELLER;
  return (
    <section className="container max-w-[1200px] py-14 sm:py-20" aria-label={title}>
      <h2 style={{ fontFamily: '"Big Shoulders Display", "Space Grotesk", system-ui, sans-serif' }} className="mb-8 text-4xl font-extrabold uppercase leading-[0.95] sm:text-5xl">{title}</h2>
      <ol className={`grid gap-9 sm:gap-5 sm:grid-cols-2 ${steps.length === 5 ? 'lg:grid-cols-5' : 'lg:grid-cols-4'}`}>
        {steps.map((s, i) => (
          <li key={s.img} className="relative">
            <Scene s={s} i={i} />
            {i < steps.length - 1 && (
              <>
                {/* Wide screens: an arrow to the next picture on the right. */}
                <span aria-hidden="true" className="absolute -right-4 top-[28%] z-10 hidden h-8 w-8 items-center justify-center rounded-full bg-[#f26a1b] text-white shadow lg:flex"><ArrowRight className="h-4 w-4" /></span>
                {/* Phones: the pictures are stacked, so the arrow points down to the next one. */}
                <span aria-hidden="true" className="absolute -bottom-[26px] left-1/2 z-10 flex h-7 w-7 -translate-x-1/2 items-center justify-center rounded-full bg-[#f26a1b] text-white shadow sm:hidden"><ArrowDown className="h-4 w-4" /></span>
              </>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
