// "Similar products": picks products that are really the same kind of thing (backpacks for a backpack), not just anything in the same category.
// It compares the product names. The last meaningful word of a title is usually what the product IS ("Waterproof Laptop Backpack 30L" is a backpack).

export interface SimilarInput { id: string; name: string; brand?: string | null; price?: number | null; category_id?: string | null }

// Words that describe a product but do not say what it is.
const FILLER = new Set(`for with and the new pcs pc pack set size sizes of in on to by from your our best top high quality premium original genuine authentic
 brand free fast cheap bulk wholesale hot sale sales latest big small large medium mini super ultra pro plus max lite
 men man mens women woman womens ladies lady unisex kids kid boys boy girls girl baby adult adults
 black white red blue green yellow pink purple orange grey gray brown silver gold navy beige cream multi colour color colours colors
 leather plastic metal steel cotton nylon polyester wood wooden glass rubber waterproof portable wireless smart usb type
 one two three pair pairs piece pieces unit units each nigeria nigerian lagos`.split(/\s+/).filter(Boolean));

// A few words that mean the same thing, so a rucksack shows up next to a backpack.
const GROUPS = [
  ['backpack', 'rucksack', 'bagpack', 'schoolbag'],
  ['phone', 'smartphone', 'mobile', 'cellphone'],
  ['laptop', 'notebook'],
  ['sneaker', 'trainer', 'sneakers', 'trainers'],
  ['tshirt', 'tee', 'shirt'],
  ['fridge', 'refrigerator'],
  ['tv', 'television'],
  ['sofa', 'couch'],
  ['earphone', 'earbud', 'headphone', 'headset'],
];
const CANON = new Map<string, string>();
GROUPS.forEach(g => g.forEach(w => CANON.set(w, g[0])));

const singular = (w: string) => {
  if (w.length > 4 && w.endsWith('ies')) return w.slice(0, -3) + 'y';
  if (w.length > 4 && /(ches|shes|xes|sses)$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
};

/** The meaningful lower-case words of a product name, in order. */
export function nameWords(name: string): string[] {
  return (name || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/)
    .filter(w => w.length >= 2 && !/\d/.test(w))                   // sizes and model numbers (30l, s24, 15) say nothing about the kind
    .map(w => singular(w)).map(w => CANON.get(w) ?? w)
    .filter(w => w.length >= 3 && !FILLER.has(w));
}

/** What the product is: the last meaningful word before any "for / with / -" part. */
export function headWord(name: string): string | null {
  const main = (name || '').toLowerCase().split(/\sfor\s|\swith\s|\s-\s|,|\||\(/)[0];
  const w = nameWords(main);
  return w.length ? w[w.length - 1] : null;
}

export function similarityScore(base: SimilarInput, other: SimilarInput): { score: number; strong: boolean } {
  const a = nameWords(base.name), b = new Set(nameWords(other.name));
  const shared = new Set(a.filter(w => b.has(w)));
  const head = headWord(base.name);
  const headHit = !!head && b.has(head);
  const sameBrand = !!base.brand && !!other.brand && base.brand.trim().toLowerCase() === other.brand.trim().toLowerCase();
  const sameCategory = !!base.category_id && base.category_id === other.category_id;
  // Strong = genuinely the same kind of product.
  const strong = headHit || shared.size >= 2 || (sameBrand && sameCategory && shared.size >= 1);
  let score = shared.size * 2 + (headHit ? 4 : 0) + (sameBrand ? 1 : 0) + (sameCategory ? 1 : 0);
  if (base.price && other.price) {
    const r = other.price / base.price;
    if (r >= 0.5 && r <= 2) score += 1;                              // a similar price range reads as a real alternative
  }
  return { score, strong };
}

/** Best matches first. Only strong matches are returned unless there are none, in which case it returns [] (the page then falls back to the category). */
export function rankSimilar<T extends SimilarInput>(base: SimilarInput, candidates: T[], limit = 4): T[] {
  return candidates
    .filter(c => c.id !== base.id)
    .map(c => ({ c, ...similarityScore(base, c) }))
    .filter(x => x.strong)
    .sort((x, y) => y.score - x.score)
    .slice(0, limit)
    .map(x => x.c);
}

/** The few words worth searching the whole shop for (the product's kind first). */
export function searchWords(name: string): string[] {
  const head = headWord(name);
  const words = nameWords(name);
  const all = [...(head ? [head] : []), ...words.filter(w => w !== head)];
  return all.slice(0, 3);
}
