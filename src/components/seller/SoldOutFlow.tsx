import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Loader2, PackagePlus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { supabase } from '@/integrations/supabase/client';
import { removeProducts, removeSummary } from '@/lib/removeProducts';
import { parseRestock } from '@/lib/stock';

// What a seller sees when a product runs out of stock:
//   * a notification (made by the database) whose link opens SoldOutDialog for that product, with two clear choices:
//     add stock, or delete the product. A quieter third link lets them leave it as sold out on purpose;
//   * SoldOutBanner on the Products page keeps listing anything still sold out that they have not decided about.
// "Leave it as sold out" is remembered (soldout_ack) and cleared by the database the moment stock is added again.

const db = supabase as any;
const refresh = (qc: ReturnType<typeof useQueryClient>) => {
  qc.invalidateQueries({ queryKey: ['vendor-products'] });   // also refreshes the sold-out banner (same key prefix)
  qc.invalidateQueries({ queryKey: ['my-plan-usage'] });
  qc.invalidateQueries({ queryKey: ['notifications'] });
};

export function SoldOutDialog({ productId, onClose }: { productId: string | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [qty, setQty] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  const { data: product, isLoading } = useQuery({
    queryKey: ['soldout-product', productId],
    enabled: !!productId,
    queryFn: async () => {
      const { data, error } = await db.from('products')
        .select('id, name, stock_quantity, is_preorder, soldout_ack').eq('id', productId).maybeSingle();
      if (error) throw error;
      return data as { id: string; name: string; stock_quantity: number; is_preorder: boolean; soldout_ack: boolean } | null;
    },
  });

  const close = () => { setQty(''); setConfirmDelete(false); onClose(); };

  const addStock = useMutation({
    mutationFn: async () => {
      const r = parseRestock(qty);
      if (!r.ok) throw new Error(r.error);
      const { error } = await supabase.from('products').update({ stock_quantity: r.value }).eq('id', productId!);
      if (error) throw error;
      return r.value;
    },
    onSuccess: (n) => { toast.success(`Stock saved. ${product?.name ?? 'The product'} is back on sale with ${n} in stock.`); refresh(qc); close(); },
    onError: (e: Error) => toast.error(e.message),
  });

  const remove = useMutation({
    mutationFn: async () => removeProducts([productId!]),
    onSuccess: (result) => { toast.success(removeSummary(result)); refresh(qc); close(); },
    onError: (e: Error) => { setConfirmDelete(false); toast.error(e.message || 'Could not remove the product. Please try again.'); },
  });

  const leave = useMutation({
    mutationFn: async () => {
      const { error } = await db.from('products').update({ soldout_ack: true }).eq('id', productId!);
      if (error) throw error;
    },
    onSuccess: () => { toast.success('Left as sold out. Buyers see it marked Sold out, and it stays in your Products list.'); refresh(qc); close(); },
    onError: (e: Error) => toast.error(e.message),
  });

  const busy = addStock.isPending || remove.isPending || leave.isPending;
  const stillOut = !!product && (product.stock_quantity ?? 0) <= 0;

  return (
    <>
      <Dialog open={!!productId} onOpenChange={o => { if (!o && !busy) close(); }}>
        <DialogContent className="max-w-lg">
          {isLoading ? (
            <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading...</div>
          ) : !product ? (
            <>
              <DialogHeader><DialogTitle>Product not found</DialogTitle><DialogDescription>It may already have been deleted.</DialogDescription></DialogHeader>
              <Button onClick={close}>Close</Button>
            </>
          ) : !stillOut ? (
            <>
              <DialogHeader><DialogTitle>{product.name} has stock again</DialogTitle><DialogDescription>{product.stock_quantity} in stock. Nothing more to do.</DialogDescription></DialogHeader>
              <Button onClick={close}>Close</Button>
            </>
          ) : (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2"><AlertTriangle className="h-5 w-5 text-destructive" aria-hidden="true" /> {product.name} is sold out</DialogTitle>
                <DialogDescription>Buyers cannot order it until you add stock. Choose what to do:</DialogDescription>
              </DialogHeader>

              <div className="space-y-3">
                <section className="rounded-lg border border-border p-4">
                  <h3 className="flex items-center gap-2 font-heading font-semibold"><PackagePlus className="h-4 w-4" aria-hidden="true" /> Add stock</h3>
                  <p className="mt-1 text-sm text-muted-foreground">Enter how many you have now. The product goes back on sale straight away.</p>
                  <form className="mt-3 flex items-end gap-2" onSubmit={e => { e.preventDefault(); addStock.mutate(); }}>
                    <div className="flex-1">
                      <Label htmlFor="restock-qty" className="sr-only">New stock quantity</Label>
                      <Input id="restock-qty" type="number" inputMode="numeric" min={1} step={1} placeholder="e.g. 20" value={qty} onChange={e => setQty(e.target.value)} autoFocus disabled={busy} />
                    </div>
                    <Button type="submit" disabled={busy || !qty.trim()}>{addStock.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save stock</Button>
                  </form>
                </section>

                <section className="rounded-lg border border-border p-4">
                  <h3 className="flex items-center gap-2 font-heading font-semibold"><Trash2 className="h-4 w-4" aria-hidden="true" /> Delete this product</h3>
                  <p className="mt-1 text-sm text-muted-foreground">Remove it from your shop. If buyers have already ordered it, it is hidden instead and you can show it again later.</p>
                  <Button type="button" variant="outline" className="mt-3 border-destructive/40 text-destructive hover:bg-destructive/10" disabled={busy} onClick={() => setConfirmDelete(true)}>Delete product</Button>
                </section>
              </div>

              <p className="text-xs text-muted-foreground">
                Not ready to decide?{' '}
                <button type="button" className="font-medium text-primary underline-offset-2 hover:underline disabled:opacity-50" disabled={busy} onClick={() => leave.mutate()}>
                  Leave it as sold out for now
                </button>
                . It stays in your shop marked Sold out, and you can add stock any time from your Products list.
              </p>
            </>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmDelete} onOpenChange={o => { if (!o && !remove.isPending) setConfirmDelete(false); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {product?.name ?? 'this product'}?</AlertDialogTitle>
            <AlertDialogDescription>Deleted products are gone for good. A product buyers have already ordered cannot be erased, so it is hidden from your shop instead.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={remove.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={remove.isPending} onClick={e => { e.preventDefault(); remove.mutate(); }} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              {remove.isPending ? 'Deleting...' : 'Delete'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

/** Lists the seller's sold-out products they have not decided about. Shows nothing when there are none. */
export function SoldOutBanner({ vendorId, onFix }: { vendorId: string | undefined; onFix: (productId: string) => void }) {
  const { data } = useQuery({
    queryKey: ['vendor-products', 'soldout', vendorId],
    enabled: !!vendorId,
    queryFn: async () => {
      const { data, error } = await db.from('products').select('id, name')
        .eq('vendor_id', vendorId).eq('is_active', true).eq('is_preorder', false).eq('soldout_ack', false).lte('stock_quantity', 0)
        .order('created_at', { ascending: false }).limit(50);
      if (error) throw error;
      return (data ?? []) as { id: string; name: string }[];
    },
  });
  if (!data?.length) return null;
  const shown = data.slice(0, 3);
  return (
    <div role="alert" className="mb-4 rounded-lg border border-destructive/30 bg-destructive/5 p-4">
      <p className="flex items-center gap-2 text-sm font-semibold text-destructive">
        <AlertTriangle className="h-4 w-4" aria-hidden="true" />
        {data.length === 1 ? '1 product is sold out' : `${data.length} products are sold out`}
      </p>
      <p className="mt-1 text-xs text-muted-foreground">Buyers cannot order them. Add stock, delete them, or leave them as sold out.</p>
      <ul className="mt-2 divide-y divide-border/60">
        {shown.map(p => (
          <li key={p.id} className="flex items-center justify-between gap-3 py-1.5 text-sm">
            <span className="line-clamp-1">{p.name}</span>
            <Button size="sm" variant="outline" className="h-7 shrink-0 px-3 text-xs" onClick={() => onFix(p.id)}>Choose</Button>
          </li>
        ))}
      </ul>
      {data.length > shown.length && <p className="mt-1 text-xs text-muted-foreground">and {data.length - shown.length} more. Handle these and the rest will show here.</p>}
    </div>
  );
}
