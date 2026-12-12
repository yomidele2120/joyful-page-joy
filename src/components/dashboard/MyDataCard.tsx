import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Download, Trash2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';

/** "Your data": download everything held about the signed-in person, or ask for the account to be deleted. */
export default function MyDataCard() {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const db = supabase as any;
  const { data: open } = useQuery({
    queryKey: ['my-deletion-request'],
    queryFn: async () => {
      const { data } = await db.from('data_requests').select('id, created_at').eq('kind', 'delete').eq('status', 'open').maybeSingle();
      return data as { id: string; created_at: string } | null;
    },
  });

  const download = async () => {
    setBusy(true);
    try {
      const { data, error } = await db.rpc('export_my_data');
      if (error) throw error;
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url; a.download = `my-ithub-data-${new Date().toISOString().slice(0, 10)}.json`; a.click();
      URL.revokeObjectURL(url);
    } catch (e: any) { toast.error(e?.message || 'Could not prepare your data. Try again.'); }
    finally { setBusy(false); }
  };
  const requestDeletion = async () => {
    setBusy(true);
    try {
      const { error } = await db.rpc('request_account_deletion', { _reason: null });
      if (error) throw error;
      toast.success('Request sent. We will confirm by email.');
      setConfirming(false);
      qc.invalidateQueries({ queryKey: ['my-deletion-request'] });
    } catch (e: any) { toast.error(e?.message || 'Could not send the request. Try again.'); }
    finally { setBusy(false); }
  };

  return (
    <section className="mt-6 max-w-3xl rounded-xl border border-border bg-card p-5">
      <h3 className="font-heading text-base font-bold">Your data</h3>
      <p className="mt-1 text-sm text-muted-foreground">You can download a copy of what we hold about you, or ask us to delete your account. Orders and payments we must keep for the law may be kept in a form that does not identify you.</p>
      <div className="mt-4 flex flex-wrap gap-3">
        <Button variant="outline" onClick={download} disabled={busy}><Download className="mr-2 h-4 w-4" />Download my data</Button>
        {open ? (
          <p className="self-center text-sm text-muted-foreground">Deletion requested on {new Date(open.created_at).toLocaleDateString()}. We will be in touch.</p>
        ) : confirming ? (
          <>
            <Button variant="destructive" onClick={requestDeletion} disabled={busy}>Yes, ask for my account to be deleted</Button>
            <Button variant="ghost" onClick={() => setConfirming(false)}>Cancel</Button>
          </>
        ) : (
          <Button variant="outline" onClick={() => setConfirming(true)}><Trash2 className="mr-2 h-4 w-4" />Delete my account</Button>
        )}
      </div>
    </section>
  );
}
