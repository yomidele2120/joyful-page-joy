import { supabase } from '@/integrations/supabase/client';

/** Creates an account through the secure-auth function, which checks Google reCAPTCHA on the server first, then signs the new person in here. */
export async function signUpWithRecaptcha(args: {
  email: string; password: string; fullName: string; metadata: Record<string, string | boolean>; captchaToken?: string;
}): Promise<{ error: Error | null }> {
  if (!args.captchaToken) return { error: new Error('Please complete the "I’m not a robot" check first.') };
  const { data, error } = await supabase.functions.invoke('secure-auth', {
    body: { action: 'signup', email: args.email, password: args.password, fullName: args.fullName, metadata: args.metadata, captchaToken: args.captchaToken },
  });
  if (error) {
    // The function replies with a readable message in its body; show that rather than the generic one.
    let msg = error.message;
    try { const b = await (error as any).context?.json?.(); if (b?.error) msg = b.error; } catch { /* keep the generic message */ }
    return { error: new Error(msg) };
  }
  if (data?.error) return { error: new Error(data.error) };
  const s = data?.session;
  if (!s?.access_token || !s?.refresh_token) return { error: new Error('Sign-up did not finish. Please try again.') };
  const { error: setErr } = await supabase.auth.setSession({ access_token: s.access_token, refresh_token: s.refresh_token });
  return { error: setErr };
}

/** Asks the server to check the reCAPTCHA tick (used before sign-in and password reset). */
export async function verifyRecaptchaToken(token?: string): Promise<Error | null> {
  if (!token) return new Error('Please tick "I\u2019m not a robot" first.');
  const { data, error } = await supabase.functions.invoke('secure-auth', { body: { action: 'verify', captchaToken: token } });
  if (error) {
    let msg = error.message;
    try { const b = await (error as any).context?.json?.(); if (b?.error) msg = b.error; } catch { /* keep generic */ }
    return new Error(msg);
  }
  return data?.ok ? null : new Error(data?.error || 'The security check failed. Please try again.');
}
