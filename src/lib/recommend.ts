import { nameWords } from './similar.ts';

// "Picked for you": learns what a visitor looks at (category + the kind of product) and shows other products they are likely to want.
// Recent views count more than old ones. Products already viewed are not shown again.

export interface ViewRecord { id: string; name: string; category_id?: string | null; t: number; n?: number }
export interface Candidate { id: string; name: string; category_id?: string | null; vendor_id?: string | null; is_pinned?: boolean | null; is_featured?: boolean | null; created_at?: string | null }

export interface Taste { cats: Map<string, number>; words: Map<string, number>; seen: Set<string> }

const HALF_LIFE_DAYS = 10;

export function buildTaste(views: ViewRecord[], now = Date.now()): Taste {
  const cats = new Map<string, number>(), words = new Map<string, number>(), seen = new Set<string>();
  for (const v of views) {
    seen.add(v.id);
    const ageDays = Math.max(0, (now - v.t) / 86_400_000);
    const w = Math.pow(0.5, ageDays / HALF_LIFE_DAYS) * (1 + Math.min(3, (v.n ?? 1) - 1) * 0.4);   // looked at again and again = stronger
    if (v.category_id) cats.set(v.category_id, (cats.get(v.category_id) ?? 0) + w);
    for (const word of new Set(nameWords(v.name))) words.set(word, (words.get(word) ?? 0) + w);
  }
  return { cats, words, seen };
}

export function scoreCandidate(c: Candidate, taste: Taste, now = Date.now()): number {
  let s = 0;
  if (c.category_id) s += (taste.cats.get(c.category_id) ?? 0) * 2;
  for (const w of new Set(nameWords(c.name))) s += (taste.words.get(w) ?? 0) * 1.5;
  if (c.is_featured) s += 0.4;
  if (c.is_pinned) s += 0.3;
  if (c.created_at) {
    const days = (now - new Date(c.created_at).getTime()) / 86_400_000;
    if (days >= 0 && days < 30) s += 0.5 * (1 - days / 30);   // a small lift for new listings
  }
  return s;
}

/** Best first, never products already viewed, at most `perVendor` from one supplier so one shop cannot fill the row. */
export function rankRecommended<T extends Candidate>(taste: Taste, candidates: T[], limit = 8, perVendor = 2, now = Date.now()): T[] {
  const scored = candidates
    .filter(c => !taste.seen.has(c.id))
    .map(c => ({ c, s: scoreCandidate(c, taste, now) }))
    .filter(x => x.s > 0)
    .sort((a, b) => b.s - a.s);
  const out: T[] = []; const per = new Map<string, number>();
  for (const { c } of scored) {
    const k = c.vendor_id ?? c.id;
    if ((per.get(k) ?? 0) >= perVendor) continue;
    per.set(k, (per.get(k) ?? 0) + 1); out.push(c);
    if (out.length >= limit) break;
  }
  return out;
}

export function topCategories(taste: Taste, n = 3): string[] {
  return [...taste.cats.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(e => e[0]);
}
export function topWords(taste: Taste, n = 3): string[] {
  return [...taste.words.entries()].sort((a, b) => b[1] - a[1]).map(e => e[0]).filter(w => /^[a-z]+$/.test(w)).slice(0, n);
}

// --- what this browser has looked at (guests and signed-in people alike) ---
const KEY = 'ith_views_v1';
export function readLocalViews(): ViewRecord[] {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}
export function rememberView(p: { id: string; name: string; category_id?: string | null }) {
  try {
    const list = readLocalViews();
    const prev = list.find(v => v.id === p.id);
    const next = [{ id: p.id, name: p.name, category_id: p.category_id ?? null, t: Date.now(), n: (prev?.n ?? 0) + 1 }, ...list.filter(v => v.id !== p.id)].slice(0, 40);
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch { /* storage unavailable */ }
}
