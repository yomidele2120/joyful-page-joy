import { forwardRef, useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Eye, EyeOff, Lock, Rocket, Users, Wallet, type LucideIcon } from 'lucide-react';
import { BrandLogoPill } from '@/components/BrandLogo';
import { passwordStrength } from '@/lib/passwordStrength';

// Supplier sign-up look: a dark page, a left panel that says why to sell here and how to get ready,
// and a white card on the right with a three-step progress bar. Fields use small uppercase labels with an icon.

const BENEFITS: { icon: LucideIcon; title: string; text: string }[] = [
  { icon: Users, title: 'Buyers across Nigeria', text: 'Shoppers and businesses search here every day for what you sell.' },
  { icon: Wallet, title: 'Paid into your bank account', text: 'Your earnings go straight to the account you give us.' },
  { icon: Rocket, title: 'Free to start', text: 'Open your shop and list products without paying to join.' },
];
const READY = [
  'Create your account',
  'Tell us about your business',
  'Add the bank account you want to be paid into',
  'We check your details, then you list your products',
];

export const STEP_LABELS = ['Account Owner', 'Store Details', 'Payout & Submit'];

export function SellerSignupShell({ step, children }: { step: number; children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-[#07161f] px-4 py-8 text-white sm:px-8 lg:py-12">
      <div className="mx-auto grid max-w-[1120px] items-start gap-10 lg:grid-cols-[1fr_minmax(0,560px)] lg:gap-14">
        <aside className="lg:sticky lg:top-12">
          <Link to="/" aria-label="IT Hub Africa home" className="inline-block"><BrandLogoPill logoClassName="h-9" /></Link>
          <p className="mt-8 text-sm font-semibold text-accent">Grow your business online</p>
          <h1 className="mt-2 font-heading text-3xl font-bold leading-tight sm:text-4xl lg:max-w-md">Open your shop on IT Hub Africa</h1>
          <p className="mt-3 max-w-md text-[15px] leading-relaxed text-white/70">
            Set up in a few minutes. Add your products once approved and start taking orders.
          </p>
          <ul className="mt-7 space-y-4">
            {BENEFITS.map(({ icon: Icon, title, text }) => (
              <li key={title} className="flex gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-accent/15 text-accent"><Icon className="h-5 w-5" aria-hidden="true" /></span>
                <span><span className="block text-[15px] font-semibold">{title}</span><span className="block text-sm text-white/65">{text}</span></span>
              </li>
            ))}
          </ul>
          <div className="mt-8 hidden max-w-md rounded-2xl border border-white/10 bg-white/5 p-5 lg:block">
            <p className="text-sm font-semibold">How to get ready</p>
            <ol className="mt-3 space-y-2.5">
              {READY.map((t, i) => (
                <li key={t} className="flex items-start gap-3 text-sm text-white/75">
                  <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-white/10 text-[11px] font-bold">{i + 1}</span>{t}
                </li>
              ))}
            </ol>
          </div>
        </aside>

        <main className="rounded-3xl bg-white p-5 text-slate-800 shadow-2xl sm:p-8 [&_[data-fl]]:text-xs [&_[data-fl]]:font-bold [&_[data-fl]]:uppercase [&_[data-fl]]:tracking-wide [&_[data-fl]]:text-slate-500">
          <ol className="mb-7 flex items-start" aria-label="Sign-up progress">
            {STEP_LABELS.map((label, i) => {
              const n = i + 1; const done = n < step; const on = n === step;
              return (
                <li key={label} className="relative flex flex-1 flex-col items-center text-center" aria-current={on ? 'step' : undefined}>
                  {i > 0 && <span aria-hidden="true" className={`absolute right-1/2 top-4 h-0.5 w-full -translate-y-1/2 ${n <= step ? 'bg-accent' : 'bg-slate-200'}`} />}
                  <span className={`relative z-10 grid h-8 w-8 place-items-center rounded-full text-sm font-bold ${done || on ? 'bg-accent text-white' : 'bg-slate-200 text-slate-500'}`}>
                    {done ? <Check className="h-4 w-4" aria-hidden="true" /> : n}
                  </span>
                  <span className={`mt-1.5 text-[11px] font-semibold leading-tight sm:text-xs ${on ? 'text-slate-900' : 'text-slate-500'}`}>{label}</span>
                </li>
              );
            })}
          </ol>
          {children}
        </main>
      </div>
    </div>
  );
}

type IconInput = React.InputHTMLAttributes<HTMLInputElement> & { label: string; icon?: LucideIcon; hint?: string };

const labelCls = 'mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-500';
const boxCls = 'flex h-12 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/25';
const inputCls = 'h-full w-full min-w-0 bg-transparent text-[15px] text-slate-800 outline-none placeholder:text-slate-400 read-only:text-slate-600';

export const IconField = forwardRef<HTMLInputElement, IconInput>(({ label, icon: Icon, hint, ...props }, ref) => {
  const id = useId();
  return (
    <div className="mb-4">
      <label htmlFor={id} className={labelCls}>{label}</label>
      <div className={boxCls}>
        {Icon && <Icon className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />}
        <input id={id} ref={ref} {...props} className={inputCls} />
      </div>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  );
});
IconField.displayName = 'IconField';

export function IconPasswordField({ label, showMeter, ...props }: Omit<IconInput, 'type' | 'icon'> & { showMeter?: boolean }) {
  const id = useId();
  const [show, setShow] = useState(false);
  const { score, label: word } = passwordStrength(String(props.value ?? ''));
  const colours = ['bg-slate-200', 'bg-red-500', 'bg-amber-500', 'bg-lime-500', 'bg-emerald-600'];
  return (
    <div className="mb-4">
      <label htmlFor={id} className={labelCls}>{label}</label>
      <div className={boxCls}>
        <Lock className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
        <input id={id} {...props} type={show ? 'text' : 'password'} className={inputCls} />
        <button type="button" onClick={() => setShow(s => !s)} aria-label={show ? 'Hide password' : 'Show password'} className="text-slate-400 hover:text-slate-700">
          {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
      {showMeter && (
        <div className="mt-2 flex items-center gap-2" aria-live="polite">
          <div className="flex flex-1 gap-1" aria-hidden="true">
            {[1, 2, 3, 4].map(i => <span key={i} className={`h-1.5 flex-1 rounded-full ${i <= score ? colours[score] : 'bg-slate-200'}`} />)}
          </div>
          <span className="w-12 text-right text-xs font-semibold text-slate-500">{word}</span>
        </div>
      )}
    </div>
  );
}

export function BigButton({ children, loading, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { loading?: boolean }) {
  return (
    <button
      {...props}
      disabled={props.disabled || loading}
      className="flex h-12 w-full items-center justify-center rounded-xl bg-accent px-5 text-base font-bold text-white shadow-sm hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
    >
      {loading ? 'Please wait…' : children}
    </button>
  );
}

export function BackButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="h-12 shrink-0 rounded-xl border border-slate-300 px-5 text-base font-semibold text-slate-700 hover:bg-slate-50">Back</button>
  );
}


