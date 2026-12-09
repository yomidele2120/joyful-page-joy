import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { CACHE } from '@/lib/cachePolicy';
import { LIST_COLUMNS, LIST_JOINS, type ProductListRow } from '@/hooks/useProducts';
import { rankSimilar, searchWords } from '@/lib/similar';

/** Products that are really the same kind as this one. If there are none, it falls back to other products in the same category (fallback = true). */
export function useSimilarProducts(product: { id: string; name: string; brand?: string | null; price?: number | null; category_id?: string | null } | null | undefined, limit = 4) {
  return useQuery({
    queryKey: ['similar-products', product?.id],
    enabled: !!product?.id,
    ...CACHE.products,
    queryFn: async () => {
      const p = product!;
      const cols = `${LIST_COLUMNS}, ${LIST_JOINS}`;
      const db = supabase as any;
      const words = searchWords(p.name).filter(w => /^[a-z]+$/.test(w));
      // Two small searches: the same kind of product anywhere in the shop (a backpack may be listed under Bags or Fashion), and the same category.
      const [byWords, byCategory] = await Promise.all([
        words.length
          ? db.from('products').select(cols).eq('is_public', true).or(words.map(w => `name.ilike.%${w}%`).join(',')).neq('id', p.id).limit(60)
          : Promise.resolve({ data: [] }),
        p.category_id
          ? db.from('products').select(cols).eq('is_public', true).eq('category_id', p.category_id).neq('id', p.id)
              .order('is_pinned', { ascending: false }).order('bumped_at', { ascending: false }).limit(60)
          : Promise.resolve({ data: [] }),
      ]);
      const seen = new Set<string>();
      const pool = [...(byWords.data ?? []), ...(byCategory.data ?? [])].filter((r: ProductListRow) => !seen.has(r.id) && seen.add(r.id)) as ProductListRow[];
      const items = rankSimilar(p, pool, limit);
      if (items.length) return { items, fallback: false };
      return { items: (byCategory.data ?? []).slice(0, limit) as ProductListRow[], fallback: true };
    },
  });
}
