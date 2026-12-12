import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { CACHE } from '@/lib/cachePolicy';
import { LIST_COLUMNS, LIST_JOINS, type ProductListRow } from '@/hooks/useProducts';
import { buildTaste, rankRecommended, readLocalViews, topCategories, topWords, type ViewRecord } from '@/lib/recommend';

/** Products picked for this visitor from what they have looked at. With no history it returns popular products (personal = false). */
export function useRecommendations(options?: { limit?: number; excludeId?: string; userId?: string | null }) {
  const limit = options?.limit ?? 8;
  const uid = options?.userId ?? null;
  return useQuery({
    queryKey: ['recommendations', uid, options?.excludeId ?? null, limit],
    ...CACHE.products,
    queryFn: async () => {
      const db = supabase as any;
      const cols = `${LIST_COLUMNS}, ${LIST_JOINS}`;

      // What this browser looked at, plus (when signed in) what the account looked at on other devices.
      const views = new Map<string, ViewRecord>(readLocalViews().map(v => [v.id, v]));
      if (uid) {
        const { data } = await db.from('product_views').select('product_id, views, last_viewed_at, products(name, category_id)')
          .order('last_viewed_at', { ascending: false }).limit(40);
        for (const r of data ?? []) {
          if (!r.products || views.has(r.product_id)) continue;
          views.set(r.product_id, { id: r.product_id, name: r.products.name, category_id: r.products.category_id, t: new Date(r.last_viewed_at).getTime(), n: r.views });
        }
      }
      if (options?.excludeId) views.set(options.excludeId, views.get(options.excludeId) ?? { id: options.excludeId, name: '', t: 0 });
      const taste = buildTaste([...views.values()]);

      const cats = topCategories(taste), words = topWords(taste);
      const queries: Promise<{ data: ProductListRow[] | null }>[] = cats.map(c =>
        db.from('products').select(cols).eq('is_public', true).eq('category_id', c)
          .order('is_pinned', { ascending: false }).order('bumped_at', { ascending: false }).limit(40));
      if (words.length) queries.push(db.from('products').select(cols).eq('is_public', true).or(words.map(w => `name.ilike.%${w}%`).join(',')).limit(60));
      const seen = new Set<string>();
      const pool = (await Promise.all(queries)).flatMap(r => r.data ?? []).filter(r => !seen.has(r.id) && seen.add(r.id));
      const items = rankRecommended(taste, pool, limit);
      if (items.length >= Math.min(4, limit)) return { items, personal: true };

      // Not enough history yet: show what is popular right now.
      const { data } = await db.from('products').select(cols).eq('is_public', true)
        .order('is_featured', { ascending: false }).order('is_pinned', { ascending: false }).order('bumped_at', { ascending: false }).limit(limit + 4);
      const fill = ((data ?? []) as ProductListRow[]).filter(p => !taste.seen.has(p.id) && !items.some(i => i.id === p.id));
      return { items: [...items, ...fill].slice(0, limit), personal: items.length > 0 };
    },
  });
}
