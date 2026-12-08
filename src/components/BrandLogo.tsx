import logoHorizontal from '@/assets/brand/logo-horizontal.png';
import logoWelcome from '@/assets/brand/logo-welcome.png';
import { cn } from '@/lib/utils';
import { festiveActive } from '@/lib/festive';
import { SantaHat } from '@/components/festive/SantaHat';

// IT Hub Africa logos. Both files are black artwork on a white background, so
// on themed surfaces they are blended: multiply drops the white in light mode,
// and invert + screen turns them into white-on-transparent in dark mode.
// On surfaces that are always white (the sign-in card) use `onWhite`.

export const BRAND_NAME = 'IT Hub Africa';

export function BrandLogo({ className, onWhite = false }: { className?: string; onWhite?: boolean }) {
  const img = (
    <img
      src={logoHorizontal}
      alt={BRAND_NAME}
      className={cn(
        'w-auto object-contain',
        !onWhite && 'mix-blend-multiply dark:invert dark:mix-blend-screen',
        className ?? 'h-9',
      )}
    />
  );
  if (!festiveActive()) return img;
  // Christmas: a Santa hat on the logo and a short string of lights under it (December 1 to January 3 only, see lib/festive.ts).
  return (
    <span className="relative inline-block align-middle">
      {img}
      <SantaHat className="pointer-events-none absolute -left-[5%] -top-[34%] h-[68%] w-auto -rotate-[14deg]" />
      <span aria-hidden="true" className="festive-lights festive-lights-sm pointer-events-none absolute -bottom-[16%] left-0 right-0 h-[16%]" />
    </span>
  );
}

/** The "Welcome To IT Hub Africa" lock-up shown at the top of sign-in and sign-up pages. */
export function WelcomeLogo({ className }: { className?: string }) {
  return <img src={logoWelcome} alt={`Welcome to ${BRAND_NAME}`} className={cn('mx-auto w-auto object-contain', className ?? 'h-20')} />;
}

/** The horizontal logo inside a white pill, for dark backgrounds (footer, sidebars, auth pages). */
export function BrandLogoPill({ className, logoClassName }: { className?: string; logoClassName?: string }) {
  return (
    <span className={cn('inline-flex items-center rounded-lg bg-white px-3 py-1.5 shadow-sm', className)}>
      <BrandLogo onWhite className={logoClassName ?? 'h-8'} />
    </span>
  );
}
