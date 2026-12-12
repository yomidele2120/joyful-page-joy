import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { claimDevice } from '@/lib/deviceLock';
import { signInBlock, setAuthBusy, setClaimPending } from '@/lib/loginIntent';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';

// "Continue with Google" for buyers. Works for both sign in and sign up: Supabase creates the account the first
// time and signs the person in afterwards. Google sends the visitor away and back to `returnTo`; the session is
// picked up by Supabase on return, and the page's own redirect effect then opens the right dashboard.
// The Google client ID and secret live only in the Supabase dashboard (Authentication > Providers), never in this code.
const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;

let gsiPromise: Promise<void> | null = null;
function loadGsi(): Promise<void> {
  if ((window as any).google?.accounts?.id) return Promise.resolve();
  gsiPromise ??= new Promise<void>((resolve, reject) => {
    const el = document.createElement('script');
    el.src = 'https://accounts.google.com/gsi/client';
    el.async = true; el.defer = true;
    el.onload = () => resolve();
    el.onerror = () => { gsiPromise = null; reject(new Error('Google script blocked')); };
    document.head.appendChild(el);
  });
  return gsiPromise;
}
const randomNonce = () => Array.from(crypto.getRandomValues(new Uint8Array(24)), b => b.toString(16).padStart(2, '0')).join('');
const sha256Hex = async (v: string) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v))), b => b.toString(16).padStart(2, '0')).join('');

export default function GoogleButton({ returnTo = '/users-login', label = 'Continue with Google', onStart, text = 'continue_with', audience }: { audience?: 'buyer'; returnTo?: string; label?: string; onStart?: () => void; text?: 'signin_with' | 'signup_with' | 'continue_with' }) {
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  const holder = useRef<HTMLDivElement>(null);
  const [gisReady, setGisReady] = useState(false);

  // Google's own button, shown right on this page. Google hands back a token and we sign in with it,
  // so the visitor never lands on the supabase.co page. Needs VITE_GOOGLE_CLIENT_ID (public, not a secret).
  useEffect(() => {
    if (!GOOGLE_CLIENT_ID || !holder.current) return;
    let cancelled = false;
    loadGsi().then(async () => {
      if (cancelled || !holder.current) return;
      const raw = randomNonce();
      const hashed = await sha256Hex(raw);
      const g = (window as any).google.accounts.id;
      g.initialize({
        client_id: GOOGLE_CLIENT_ID,
        nonce: hashed,
        use_fedcm_for_prompt: true,
        callback: async (resp: { credential: string }) => {
          setBusy(true); setAuthBusy(true);
          try {
            const { data, error } = await supabase.auth.signInWithIdToken({ provider: 'google', token: resp.credential, nonce: raw });
            if (error) throw error;
            const uid = data.user!.id;
            const { data: rows } = await supabase.from('user_roles').select('role').eq('user_id', uid);
            const roles = (rows ?? []).map(r => r.role as string);
            const blocked = audience === 'buyer' ? signInBlock('buyer', roles) : null;
            if (blocked) { await supabase.auth.signOut(); throw new Error(blocked); }
            await claimDevice();
            toast.success('Welcome!');
            navigate(roles.includes('admin') ? '/admin' : roles.includes('vendor') ? '/supplier-dashboard' : '/user-dashboard', { replace: true });
          } catch (err: any) {
            toast.error(err?.message || 'Google sign-in did not work. Please use your email instead.');
          } finally { setBusy(false); setAuthBusy(false); }
        },
      });
      const w = Math.min(400, Math.max(200, Math.round(holder.current.clientWidth || 320)));
      g.renderButton(holder.current, { type: 'standard', theme: 'outline', size: 'large', text, shape: 'rectangular', logo_alignment: 'center', width: w });
      setGisReady(true);
    }).catch(() => { /* script blocked: the redirect button below is shown instead */ });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const go = async () => {
    setBusy(true);
    onStart?.();
    setClaimPending();
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: `${window.location.origin}${returnTo}`, queryParams: { prompt: 'select_account' } },
      });
      if (error) throw error;
      // On success the browser leaves for Google, so there is nothing more to do here.
    } catch (err: any) {
      setBusy(false);
      toast.error(err?.message || 'Google sign-in is not available right now. Please use your email instead.');
    }
  };

  return (
    <>
      {GOOGLE_CLIENT_ID && (
        <div className={gisReady ? 'flex min-h-[44px] justify-center' : 'hidden'} aria-busy={busy}>
          <div ref={holder} className="w-full" />
        </div>
      )}
      {!(GOOGLE_CLIENT_ID && gisReady) && <button
        type="button"
        onClick={go}
        disabled={busy}
        className="flex h-12 w-full items-center justify-center gap-3 rounded-xl border border-slate-300 bg-white text-base font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60"
      >
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 48 48">
          <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" />
          <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.6 5.9c4.5-4.1 7-10.2 7-17.6z" />
          <path fill="#FBBC05" d="M10.5 28.7a14.5 14.5 0 0 1 0-9.4l-7.9-6.1a24 24 0 0 0 0 21.6l7.9-6.1z" />
          <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.3 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z" />
        </svg>
        {busy ? 'Opening Google…' : label}
      </button>}
      <div className="my-4 flex items-center gap-3 text-sm text-slate-400" role="separator">
        <span className="h-px flex-1 bg-slate-200" />or use your email<span className="h-px flex-1 bg-slate-200" />
      </div>
    </>
  );
}
