import { useEffect } from 'react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { deviceId } from '@/lib/deviceLock';

// Mounted once. If the account was opened on another device, this device is signed out (this device only).
export default function DeviceGuard() {
  useEffect(() => {
    let uid: string | null = null;
    let channel: ReturnType<typeof supabase.channel> | null = null;
    let timer: number | undefined;
    let done = false;

    const kick = async () => {
      if (done) return; done = true;
      await supabase.auth.signOut({ scope: 'local' });
      toast.error('You were signed out because your account was opened on another device.', { duration: 8000 });
    };
    const check = async () => {
      if (!uid) return;
      const { data, error } = await (supabase as any).rpc('device_is_current', { _device: deviceId() });
      if (!error && data === false) void kick();
    };
    const stop = () => {
      if (channel) { void supabase.removeChannel(channel); channel = null; }
      window.clearInterval(timer);
    };
    const start = (id: string) => {
      stop(); uid = id; done = false;
      void check();
      timer = window.setInterval(check, 60_000);
      channel = supabase.channel(`device-${id}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'active_devices', filter: `user_id=eq.${id}` },
          (p: any) => { if (p.new?.device_id && p.new.device_id !== deviceId()) void kick(); })
        .subscribe();
    };

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_e, session) => {
      const id = session?.user?.id ?? null;
      if (id === uid) return;
      if (id) start(id); else { uid = null; stop(); }
    });
    const onVisible = () => { if (document.visibilityState === 'visible') void check(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onVisible);
    return () => { subscription.unsubscribe(); document.removeEventListener('visibilitychange', onVisible); window.removeEventListener('online', onVisible); stop(); };
  }, []);
  return null;
}
