// Pure helpers for the intelligence engine on the website (no network, no storage), so they can be tested.

export interface IePayload {
  v: number; config: Record<string, unknown>; flags: Record<string, boolean>; offer: string | null;
  experiments: { key: string; variant: string }[];
}

// What the site does with no engine at all. These must match how the site behaves today.
export const IE_DEFAULTS: Record<string, unknown> = {
  'home.shelf_order': ['featured', 'deals', 'new_arrivals'],
  'home.featured_category': '',
  'ads.max_sponsored_per_page': 4,
  'offers.show_welcome_coupon': false,
};

export const EMPTY_PAYLOAD: IePayload = { v: 0, config: { ...IE_DEFAULTS }, flags: {}, offer: null, experiments: [] };

/** Takes whatever came back and keeps only what has the right shape; anything else falls back to the default. */
export function sanitizePayload(raw: unknown): IePayload {
  const out: IePayload = { v: 0, config: { ...IE_DEFAULTS }, flags: {}, offer: null, experiments: [] };
  if (!raw || typeof raw !== 'object') return out;
  const r = raw as Record<string, unknown>;
  if (typeof r.v === 'number' && Number.isFinite(r.v)) out.v = r.v;
  const cfg = r.config && typeof r.config === 'object' ? (r.config as Record<string, unknown>) : {};
  for (const [k, def] of Object.entries(IE_DEFAULTS)) {
    const v = cfg[k];
    if (v === undefined) continue;
    if (Array.isArray(def) ? Array.isArray(v) && v.every(x => typeof x === 'string') : typeof v === typeof def) out.config[k] = v;
  }
  const fl = r.flags && typeof r.flags === 'object' ? (r.flags as Record<string, unknown>) : {};
  for (const [k, v] of Object.entries(fl)) if (typeof v === 'boolean') out.flags[k] = v;
  if (typeof r.offer === 'string' && /^[A-Za-z0-9:_-]{1,60}$/.test(r.offer)) out.offer = r.offer;
  if (Array.isArray(r.experiments)) {
    for (const e of r.experiments) {
      if (e && typeof (e as any).key === 'string' && typeof (e as any).variant === 'string') out.experiments.push({ key: (e as any).key, variant: (e as any).variant });
    }
  }
  return out;
}

export const KNOWN_SHELVES = ['featured', 'deals', 'new_arrivals'] as const;
export type Shelf = (typeof KNOWN_SHELVES)[number];

/** Keeps known shelf names once each, in the given order, then adds any missing ones in the normal order. */
export function orderShelves(value: unknown): Shelf[] {
  const out: Shelf[] = [];
  if (Array.isArray(value)) for (const x of value) if ((KNOWN_SHELVES as readonly string[]).includes(x as string) && !out.includes(x as Shelf)) out.push(x as Shelf);
  for (const s of KNOWN_SHELVES) if (!out.includes(s)) out.push(s);
  return out;
}

export const CACHE_TTL_MS = 5 * 60_000;
export const isFresh = (savedAt: number, now = Date.now()) => now - savedAt < CACHE_TTL_MS && now >= savedAt;
