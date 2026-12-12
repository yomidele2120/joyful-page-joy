import ProductCard, { ProductCardSkeleton } from '@/components/ProductCard';
import { useRecommendations } from '@/hooks/useRecommendations';
import { useAuth } from '@/hooks/useAuth';

/** "Picked for you" once the visitor has looked at a few products, "Popular right now" before that. Shows nothing if there is nothing to show. */
export default function RecommendedProducts({ excludeId, limit = 8, className = '' }: { excludeId?: string; limit?: number; className?: string }) {
  const { user } = useAuth();
  const { data, isLoading } = useRecommendations({ limit, excludeId, userId: user?.id ?? null });
  if (!isLoading && !data?.items.length) return null;
  return (
    <section className={className} aria-label="Recommended products">
      <h2 className="mb-4 font-heading text-lg font-bold sm:text-2xl">{data?.personal ? 'Picked for you' : 'Popular right now'}</h2>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {isLoading ? Array.from({ length: Math.min(limit, 4) }).map((_, i) => <ProductCardSkeleton key={i} />) : data!.items.map(p => <ProductCard key={p.id} {...p} />)}
      </div>
    </section>
  );
}
