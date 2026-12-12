import { supabase } from '@/integrations/supabase/client';

// One device at a time. The device that signed in last owns the account; every other device is signed out.
// A random id for this browser lives in localStorage. The server keeps the id of the newest sign-in (claim_device).

const KEY = 'ith_device_id';
export function deviceId(): string {
  try {
    let v = localStorage.getItem(KEY);
    if (!v || v.length < 8) {
      v = (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`);
      localStorage.setItem(KEY, v);
    }
    return v;
  } catch { return 'no-storage-device'; }
}

/** Call right after a fresh sign-in on this device. Safe to call more than once. */
export async function claimDevice(): Promise<void> {
  try {
    await (supabase as any).rpc('claim_device', { _device: deviceId() });
    // Also revoke every other login of this account, so an old device cannot even refresh its session.
    await supabase.auth.signOut({ scope: 'others' });
  } catch { /* the guard below still protects; never block sign-in on this */ }
}
