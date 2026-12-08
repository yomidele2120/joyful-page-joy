import { Suspense, useCallback, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ChevronRight, Settings } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { ArrowLeft, LogOut, Menu, Store } from 'lucide-react';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import ThemeToggle from '@/components/ThemeToggle';
import { BrandLogo, BrandLogoPill } from '@/components/BrandLogo';
import { cn } from '@/lib/utils';

// One layout for the admin, supplier and buyer dashboards.
//   * Desktop (lg+): a fixed navy sidebar with the tools grouped by purpose.
//   * Phones and tablets: a top bar with a hamburger button that opens the same
//     list of tools in a slide-in drawer, plus the current section's name so
//     people always know where they are.
// The active section lives in the URL (?tab=...), so refresh and back work.

export interface DashNavItem {
  key: string;
  label: string;
  icon: LucideIcon;
  badge?: number;
  group?: string;
  hint?: string;
}

export function useTabParam(defaultTab: string, valid?: string[]) {
  const [params, setParams] = useSearchParams();
  const raw = params.get('tab');
  const tab = raw && (!valid || valid.includes(raw)) ? raw : defaultTab;
  const setTab = useCallback((next: string) => {
    const copy = new URLSearchParams(params);
    copy.set('tab', next);
    copy.delete('compose');
    copy.delete('sub');       // section inside a page (admin Marketplace) belongs to the old page
    copy.delete('restock');   // the seller's sold-out choice belongs to the Products page
    setParams(copy); // a normal history entry, so the browser Back button returns to the previous section
  }, [params, setParams]);
  return [tab, setTab] as const;
}

interface ShellProps {
  panelLabel: string;                 // "Admin console", "Seller centre", "My account"
  title: string;                      // person or store name
  subtitle?: string;                  // email, approval status, ...
  items: DashNavItem[];
  active: string;
  onSelect: (key: string) => void;
  onSignOut: () => void;
  headerActions?: React.ReactNode;    // extra buttons in the top bar (desktop and tablet)
  drawerActions?: React.ReactNode;    // extra links at the bottom of the drawer
  notice?: React.ReactNode;           // banner shown above the page content
  /** Phones: open on a menu of big tiles (like an app's profile page) until a section is picked. Desktop is unchanged. */
  hub?: boolean;
  /** Image shown beside the name in the hub header (shop logo, avatar). */
  hubImage?: string | null;
  children: React.ReactNode;
}

export default function DashboardShell({
  panelLabel, title, subtitle, items, active, onSelect, onSignOut, headerActions, drawerActions, notice, hub, hubImage, children,
}: ShellProps) {
  const [open, setOpen] = useState(false);
  const [params, setParams] = useSearchParams();
  // With no ?tab= on a phone, show the hub. Picking a tile sets ?tab=, and the back arrow clears it again.
  const showHub = !!hub && !params.get('tab');
  const backToMenu = () => { const c = new URLSearchParams(params); c.delete('tab'); c.delete('compose'); setParams(c); window.scrollTo({ top: 0 }); };
  const current = items.find(i => i.key === active) ?? items[0];
  const totalBadges = items.reduce((n, i) => n + (i.badge ?? 0), 0);

  const select = (key: string) => {
    onSelect(key);
    setOpen(false);
    window.scrollTo({ top: 0 });
  };

  return (
    <div className="dash-scope min-h-screen bg-secondary/50">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 lg:block">
        <NavPanel
          panelLabel={panelLabel} title={title} subtitle={subtitle}
          items={items} active={active} onSelect={select} onSignOut={onSignOut} drawerActions={drawerActions}
        />
      </aside>

      {showHub && (
        <AccountHub
          title={title} subtitle={subtitle} image={hubImage} items={items} onSelect={select} onSignOut={onSignOut}
          drawerActions={drawerActions} onSettings={items.find(i => ['shop-settings', 'settings', 'profile'].includes(i.key))?.key}
        />
      )}

      <div className={cn('lg:pl-64', showHub && 'hidden lg:block')}>
        {/* Top bar */}
        <header className="sticky top-0 z-30 border-b border-border bg-card/95 backdrop-blur-md">
          <div className="flex h-14 items-center gap-2 px-3 sm:px-5 lg:px-8">
            <Button
              variant="ghost" size="icon" className="relative h-10 w-10 shrink-0 lg:hidden"
              onClick={() => setOpen(true)} aria-label="Open dashboard menu" aria-expanded={open}
            >
              <Menu className="h-6 w-6" />
              {totalBadges > 0 && <span className="absolute right-1.5 top-1.5 h-2.5 w-2.5 rounded-full bg-accent ring-2 ring-card" />}
            </Button>

            <Link to="/" aria-label="IT Hub Africa home" className="shrink-0 lg:hidden">
              <BrandLogo className="h-8" />
            </Link>

            <div className="mx-2 hidden min-w-0 items-center lg:flex">
              <h1 className="truncate font-heading text-[17px]">{current?.label}</h1>
            </div>

            <div className="ml-auto flex items-center gap-1.5">
              {headerActions}
              <Button variant="outline" size="sm" asChild className="hidden sm:inline-flex">
                <Link to="/"><Store className="mr-1.5 h-4 w-4" />Store</Link>
              </Button>
              <ThemeToggle />
            </div>
          </div>

          {/* Where am I (phones and tablets) */}
          <div className="flex items-center gap-2 border-t border-border/70 px-2 py-1 lg:hidden">
            {hub && (
              <button type="button" onClick={backToMenu} aria-label="Back to menu" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full hover:bg-secondary">
                <ArrowLeft className="h-5 w-5" />
              </button>
            )}
            <p className="truncate text-sm font-semibold">{current?.label}</p>
            <span className="ml-auto shrink-0 text-xs text-muted-foreground">{panelLabel}</span>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1400px] px-3 py-5 sm:px-5 lg:px-8 lg:py-8">
          {notice}
          <Suspense fallback={<div className="space-y-3" aria-busy="true"><Skeleton className="h-8 w-48" /><Skeleton className="h-24 w-full" /><Skeleton className="h-64 w-full" /></div>}>
            {children}
          </Suspense>
        </main>
      </div>

      {/* Mobile drawer */}
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="left" className="w-[85vw] max-w-[320px] border-0 bg-transparent p-0 text-white [&>button]:text-white" onOpenAutoFocus={e => e.preventDefault()}>
          <SheetTitle className="sr-only">{panelLabel} menu</SheetTitle>
          <SheetDescription className="sr-only">Choose a section of your dashboard</SheetDescription>
          <NavPanel
            panelLabel={panelLabel} title={title} subtitle={subtitle}
            items={items} active={active} onSelect={select} onSignOut={onSignOut} drawerActions={drawerActions}
          />
        </SheetContent>
      </Sheet>
    </div>
  );
}

// Each tile gets its own icon colour, by its place in the list.
const HUB_TONES = ['text-rose-500', 'text-sky-500', 'text-amber-500', 'text-emerald-500', 'text-violet-500', 'text-orange-500', 'text-teal-500', 'text-pink-500'];

function AccountHub({
  title, subtitle, image, items, onSelect, onSignOut, drawerActions, onSettings,
}: {
  title: string; subtitle?: string; image?: string | null; items: DashNavItem[];
  onSelect: (key: string) => void; onSignOut: () => void; drawerActions?: React.ReactNode; onSettings?: string;
}) {
  const sections: { group?: string; items: DashNavItem[] }[] = [];
  items.forEach(item => {
    const last = sections[sections.length - 1];
    if (last && last.group === item.group) last.items.push(item);
    else sections.push({ group: item.group, items: [item] });
  });
  return (
    <div className="min-h-screen bg-secondary/60 pb-24 lg:hidden">
      <header className="sticky top-0 z-30 border-b-2 border-primary bg-card">
        <div className="flex items-center gap-3 px-3 py-3">
          <Link to="/" aria-label="Back to store" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full hover:bg-secondary"><ArrowLeft className="h-5 w-5" /></Link>
          {image
            ? <img src={image} alt="" className="h-11 w-11 shrink-0 rounded-xl object-cover" />
            : <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 font-heading text-lg text-primary">{title.trim().charAt(0).toUpperCase() || '?'}</span>}
          <div className="min-w-0 flex-1">
            <p className="line-clamp-2 font-heading text-base leading-tight">{title}</p>
            {subtitle && <p className="truncate text-xs text-muted-foreground">{subtitle}</p>}
          </div>
          {onSettings && (
            <button type="button" onClick={() => onSelect(onSettings)} aria-label="Settings" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full hover:bg-secondary"><Settings className="h-5 w-5" /></button>
          )}
        </div>
      </header>

      {/* Same headings as the desktop sidebar, so a long list is split into short groups of tiles. */}
      <div className="space-y-4 px-3 pb-2 pt-3">
        {sections.map((section, si) => (
          <section key={si} aria-label={section.group}>
            {section.group && <h2 className="px-1 pb-1.5 text-sm font-medium">{section.group}</h2>}
            <ul className="grid grid-cols-2 gap-1">
              {section.items.map(item => {
                const Icon = item.icon;
                const tone = HUB_TONES[items.indexOf(item) % HUB_TONES.length];
                return (
                  <li key={item.key}>
                    <button
                      type="button" onClick={() => onSelect(item.key)}
                      className="relative flex h-14 w-full items-center justify-between gap-2 rounded-xl bg-card pl-3.5 pr-3 text-left ring-1 ring-border/50 transition active:scale-[0.98] active:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="line-clamp-2 block text-[13.5px] font-medium leading-tight">{item.label}</span>
                        {item.hint && <span className="block truncate text-[10.5px] leading-tight text-muted-foreground">{item.hint}</span>}
                      </span>
                      {!!item.badge && item.badge > 0 && (
                        <span className="flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-semibold tabular-nums text-accent-foreground">
                          {item.badge > 99 ? '99+' : item.badge}
                        </span>
                      )}
                      <Icon className={cn('h-7 w-7 shrink-0', tone)} aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>

      {/* The shortcut links are styled for the dark sidebar (white text); on this light page they are restyled as matching tiles. */}
      <div className="space-y-2 px-3 pt-2 [&_a]:flex [&_a]:items-center [&_a]:gap-3 [&_a]:rounded-2xl [&_a]:bg-card [&_a]:px-3.5 [&_a]:py-3.5 [&_a]:text-sm [&_a]:font-medium [&_a]:text-foreground [&_a]:shadow-sm [&_a]:ring-1 [&_a]:ring-border/60 [&_a:hover]:bg-card [&_a:hover]:text-foreground [&_a_svg]:text-primary">
        {drawerActions}
        <button type="button" onClick={onSignOut} className="flex w-full items-center justify-center gap-2 rounded-2xl bg-card py-3.5 text-sm font-medium text-red-600 shadow-sm ring-1 ring-border/60 active:bg-secondary">
          <LogOut className="h-4 w-4" /> Log out
        </button>
      </div>
    </div>
  );
}

function NavPanel({
  panelLabel, title, subtitle, items, active, onSelect, onSignOut, drawerActions,
}: Pick<ShellProps, 'panelLabel' | 'title' | 'subtitle' | 'items' | 'active' | 'onSelect' | 'onSignOut' | 'drawerActions'>) {
  // Keep the order the caller gave, but start a new heading whenever the group changes.
  const sections: { group?: string; items: DashNavItem[] }[] = [];
  items.forEach(item => {
    const last = sections[sections.length - 1];
    if (last && last.group === item.group) last.items.push(item);
    else sections.push({ group: item.group, items: [item] });
  });

  return (
    <div className="flex h-full flex-col bg-[hsl(210_45%_11%)] text-white">
      <div className="px-5 pb-4 pt-5">
        <Link to="/" aria-label="IT Hub Africa home"><BrandLogoPill logoClassName="h-8" /></Link>
        <p className="mt-5 text-xs text-white/50">{panelLabel}</p>
        <p className="truncate font-heading text-[15px] text-white">{title}</p>
        {subtitle && <p className="truncate text-xs text-white/60">{subtitle}</p>}
      </div>

      <nav aria-label={`${panelLabel} sections`} className="flex-1 overflow-y-auto px-3 pb-3">
        {sections.map((section, si) => (
          <div key={si} className="mb-3">
            {section.group && <p className="px-3 pb-1 pt-3 text-xs text-white/40">{section.group}</p>}
            <ul className="space-y-0.5">
              {section.items.map(item => {
                const Icon = item.icon;
                const isActive = item.key === active;
                return (
                  <li key={item.key}>
                    <button
                      type="button"
                      onClick={() => onSelect(item.key)}
                      aria-current={isActive ? 'page' : undefined}
                      className={cn(
                        'relative flex w-full items-center gap-3 rounded-md px-3 py-2 text-left text-[13.5px] transition-colors',
                        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60',
                        isActive ? 'bg-white/[0.12] font-medium text-white' : 'text-white/65 hover:bg-white/[0.06] hover:text-white',
                      )}
                    >
                      <Icon className="h-4 w-4 shrink-0 opacity-80" />
                      <span className="flex-1 truncate">{item.label}</span>
                      {!!item.badge && item.badge > 0 && (
                        <span className="flex h-5 min-w-5 items-center justify-center rounded bg-accent px-1.5 text-[11px] font-semibold tabular-nums text-accent-foreground">
                          {item.badge > 99 ? '99+' : item.badge}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="space-y-1 border-t border-white/10 p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
        {drawerActions}
        <Link to="/" className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-white/70 hover:bg-white/5 hover:text-white">
          <ArrowLeft className="h-[18px] w-[18px]" /> Back to store
        </Link>
        <button
          type="button" onClick={onSignOut}
          className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm text-red-300 hover:bg-white/5 hover:text-red-200"
        >
          <LogOut className="h-[18px] w-[18px]" /> Log out
        </button>
      </div>
    </div>
  );
}

/* ---------- Shared building blocks for dashboard pages ---------- */

// The icon is a small cue beside the label, coloured by tone. Orange (accent) is kept for things that need attention.
const TONES = {
  primary: 'text-primary',
  accent: 'text-accent',
  sky: 'text-sky-600 dark:text-sky-400',
  rose: 'text-rose-600 dark:text-rose-400',
} as const;

export function StatCard({
  icon, label, value, loading, tone = 'primary', hint,
}: { icon: React.ReactNode; label: string; value: string; loading?: boolean; tone?: keyof typeof TONES; hint?: string }) {
  if (loading) {
    return (
      <div className="rounded-lg border border-border bg-card px-4 py-3.5">
        <Skeleton className="h-3.5 w-20" />
        <Skeleton className="mt-2.5 h-7 w-24" />
      </div>
    );
  }
  return (
    <div className="rounded-lg border border-border bg-card px-4 py-3.5">
      <div className="flex items-start justify-between gap-2">
        <p className="truncate text-[13px] text-muted-foreground">{label}</p>
        <span className={cn('shrink-0 [&_svg]:h-4 [&_svg]:w-4', TONES[tone])}>{icon}</span>
      </div>
      <p className="mt-1.5 truncate text-2xl font-semibold tabular-nums tracking-tight">{value}</p>
      {hint && <p className="mt-0.5 truncate text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** White panel with a ruled heading row. */
export function Panel({
  title, action, children, className, flush,
}: { title?: React.ReactNode; action?: React.ReactNode; children: React.ReactNode; className?: string; flush?: boolean }) {
  return (
    <section className={cn('overflow-hidden rounded-lg border border-border bg-card', className)}>
      {(title || action) && (
        <div className="flex min-h-[3rem] items-center justify-between gap-3 border-b border-border px-4 py-2">
          <h2 className="font-heading text-sm">{title}</h2>
          {action}
        </div>
      )}
      <div className={flush ? '' : 'p-4'}>{children}</div>
    </section>
  );
}

/** Heading block at the top of a dashboard's overview: the page title, one line of context, and the main actions. */
export function WelcomeBanner({ title, text, children }: { title: string; text?: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-3 border-b border-border pb-5 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h2 className="font-heading text-2xl">{title}</h2>
        {text && <p className="mt-1 max-w-xl text-sm text-muted-foreground">{text}</p>}
      </div>
      {children && <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:[&>*]:w-auto [&>*]:w-full">{children}</div>}
    </div>
  );
}

/** A status as a coloured dot and a plain word. Quieter than a pill, and readable at a glance down a column. */
export function StatusDot({ tone, children }: { tone: 'good' | 'warn' | 'bad' | 'idle'; children: React.ReactNode }) {
  const dot = { good: 'bg-emerald-500', warn: 'bg-amber-500', bad: 'bg-red-500', idle: 'bg-muted-foreground/50' }[tone];
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium">
      <span className={cn('h-1.5 w-1.5 rounded-full', dot)} aria-hidden="true" />
      {children}
    </span>
  );
}
