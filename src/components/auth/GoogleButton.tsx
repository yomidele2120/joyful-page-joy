import { useState } from 'react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';

// "Continue with Google" for buyers. Works for both sign in and sign up: Supabase creates the account the first
// time and signs the person in afterwards. Google sends the visitor away and back to `returnTo`; the session is
// picked up by Supabase on return, and the page's own redirect effect then opens the right dashboard.
// The Google client ID and secret live only in the Supabase dashboard (Authentication > Providers), never in this code.
export default function GoogleButton({ returnTo = '/users-login', label = 'Continue with Google', onStart }: { returnTo?: string; label?: string; onStart?: () => void }) {
  const [busy, setBusy] = useState(false);

  const go = async () => {
    setBusy(true);
    onStart?.();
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
      <button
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
      </button>
      <div className="my-4 flex items-center gap-3 text-sm text-slate-400" role="separator">
        <span className="h-px flex-1 bg-slate-200" />or use your email<span className="h-px flex-1 bg-slate-200" />
      </div>
    </>
  );
}
