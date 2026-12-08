import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ChevronRight, Hourglass, PackageX } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';

// "Needs you" list on the seller overview. Each line appears only while something is waiting and opens the page where it is dealt with.
// Counts are read live, so a line disappears as soon as the last item is handled.
const db = supabase as any;

export default function SellerAttention({ vendorId, onGo }: { vendorId: string; onGo: (tab: string) => void }) {
  const { data } = useQuery({
    queryKey: ['vendor-products', 'attention', vendorId],   // same key prefix as the product lists, so any product change refreshes it
    staleTime: 30_000,
    queryFn: async () => {
      const count = async (q: PromiseLike<{ count: number | null; error: unknown }>) => { const r = await q; return r.error ? 0 : (r.count ?? 0); };
      const [soldOut, waiting, disputes] = await Promise.all([
        count(db.from('products').select('id', { count: 'exact', head: true })
          .eq('vendor_id', vendorId).eq('is_active', true).eq('is_preorder', false).eq('soldout_ack', false).lte('stock_quantity', 0)),
        count(db.from('products').select('id', { count: 'exact', head: true })
          .eq('vendor_id', vendorId).eq('is_preorder', true).eq('preorder_approved', false)),
        count(db.from('disputes').select('id', { count: 'exact', head: true })
          .eq('vendor_id', vendorId).eq('status', 'open')),
      ]);
      return { soldOut, waiting, disputes };
    },
  });
  if (!data) return null;
  const rows = [
    { n: data.soldOut, tab: 'products', icon: PackageX, text: data.soldOut === 1 ? '1 product is sold out. Add stock or delete it.' : `${data.soldOut} products are sold out. Add stock or delete them.` },
    { n: data.disputes, tab: 'disputes', icon: AlertTriangle, text: data.disputes === 1 ? '1 buyer dispute is waiting for your reply.' : `${data.disputes} buyer disputes are waiting for your reply.` },
    { n: data.waiting, tab: 'products', icon: Hourglass, text: data.waiting === 1 ? '1 preorder listing is waiting for admin approval.' : `${data.waiting} preorder listings are waiting for admin approval.` },
  ].filter(r => r.n > 0);
  if (!rows.length) return null;
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card">
      <p className="border-b border-border bg-secondary/50 px-4 py-2.5 text-sm font-semibold">Needs you</p>
      <ul className="divide-y divide-border">
        {rows.map(r => (
          <li key={r.text}>
            <button type="button" onClick={() => onGo(r.tab)} className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm hover:bg-secondary">
              <r.icon className="h-4 w-4 shrink-0 text-destructive" aria-hidden="true" />
              <span className="flex-1">{r.text}</span>
              <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
