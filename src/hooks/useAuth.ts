import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import type { AuthError } from '@supabase/supabase-js';
import { formatWait, lockoutSecondsRemaining, recordSignInFailure, recordSignInSuccess } from '@/lib/loginThrottle';
import type { User, Session } from '@supabase/supabase-js';
import { signUpWithRecaptcha, verifyRecaptchaToken } from '@/lib/gatedSignup';
import { claimDevice } from '@/lib/deviceLock';
import { takeClaimPending } from '@/lib/loginIntent';

// The last known roles for this browser. They only decide which screen is shown straight away; the database still
// enforces access on every request, and the real roles are fetched again in the background on every load.
const ROLE_KEY = 'ith_roles_v1';
const readRoleCache = (uid: string): { isAdmin: boolean; isVendor: boolean } | null => {
  try {
    const v = JSON.parse(window.localStorage.getItem(ROLE_KEY) ?? 'null');
    return v && v.uid === uid ? { isAdmin: v.isAdmin === true, isVendor: v.isVendor === true } : null;
  } catch { return null; }
};
const writeRoleCache = (uid: string, isAdmin: boolean, isVendor: boolean) => {
  try { window.localStorage.setItem(ROLE_KEY, JSON.stringify({ uid, isAdmin, isVendor })); } catch { /* storage unavailable */ }
};
const clearRoleCache = () => { try { window.localStorage.removeItem(ROLE_KEY); } catch { /* ignore */ } };

export function useAuth() {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  // Starts true so protected routes wait for the saved session to be
  // restored instead of bouncing an already-signed-in user to /login.
  const [loading, setLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isVendor, setIsVendor] = useState(false);
  const resolvedOnce = useRef(false);

  const checkRoles = useCallback(async (userId: string) => {
    try {
      const { data, error } = await supabase
        .from('user_roles')
        .select('role')
        .eq('user_id', userId);

      if (error) throw error;

      const roles = data?.map((r) => r.role) || [];
      setIsAdmin(roles.includes('admin'));
      setIsVendor(roles.includes('vendor'));
      writeRoleCache(userId, roles.includes('admin'), roles.includes('vendor'));
      return roles;
    } catch {
      // Offline / transient failure: don't destroy the session, just leave
      // the previously known role flags as they are.
      return [] as string[];
    }
  }, []);

  useEffect(() => {
    let mounted = true;

    const syncAuthState = async (nextSession: Session | null) => {
      if (!mounted) return;

      setSession(nextSession);
      setUser(nextSession?.user ?? null);

      // Coming back from a Google sign-in that left the site: this device now owns the account.
      if (nextSession?.user && takeClaimPending()) void claimDevice();

      if (nextSession?.user) {
        const cached = readRoleCache(nextSession.user.id);
        if (cached) {
          // Show the right screen at once and confirm the roles in the background.
          setIsAdmin(cached.isAdmin);
          setIsVendor(cached.isVendor);
          resolvedOnce.current = true;
          setLoading(false);
          void checkRoles(nextSession.user.id);
          return;
        }
        await checkRoles(nextSession.user.id);
      } else {
        clearRoleCache();
        setIsAdmin(false);
        setIsVendor(false);
      }

      if (mounted) {
        resolvedOnce.current = true;
        setLoading(false);
      }
    };

    // Listener is registered first so a session restored from storage (or a
    // silent token refresh) is never missed.
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, nextSession) => {
      // TOKEN_REFRESHED / USER_UPDATED must not flip the app back into a
      // loading state — that's what made screens flash the login page.
      if (!resolvedOnce.current) setLoading(true);
      if (event === 'TOKEN_REFRESHED' && nextSession) {
        setSession(nextSession);
        setUser(nextSession.user);
        return;
      }
      void syncAuthState(nextSession);
    });

    supabase.auth.getSession().then(({ data: { session } }) => {
      void syncAuthState(session);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [checkRoles]);

  const signIn = async (email: string, password: string, captchaToken?: string, viaRecaptcha = false) => {
    const wait = lockoutSecondsRemaining();
    if (wait > 0) {
      return { error: new Error(`Too many sign-in attempts. Please wait ${formatWait(wait)} and try again.`) as Error | AuthError | null, roles: [] as string[] };
    }
    if (viaRecaptcha) {
      const bad = await verifyRecaptchaToken(captchaToken);
      if (bad) return { error: bad as Error | AuthError | null, roles: [] as string[] };
    }
    const { data, error } = await supabase.auth.signInWithPassword({
      email, password, options: captchaToken && !viaRecaptcha ? { captchaToken } : undefined,
    });
    if (error) recordSignInFailure(); else recordSignInSuccess();
    const roles = !error && data.user ? await checkRoles(data.user.id) : [];
    if (!error && data.user) await claimDevice();   // the newest sign-in wins; other devices are signed out
    return { error: error as Error | AuthError | null, roles, user: data.user };
  };

  const signUp = async (
    email: string, password: string, fullName: string,
    extra: Record<string, string | boolean>,
    captchaToken?: string,
    viaRecaptcha = false,
  ) => {
    if (viaRecaptcha) {
      const r = await signUpWithRecaptcha({ email, password, fullName, metadata: extra, captchaToken });
      if (!r.error) await claimDevice();
      return { error: r.error as Error | AuthError | null };
    }
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { full_name: fullName, ...extra }, ...(captchaToken ? { captchaToken } : {}) },
    });
    if (!error && data.session) await claimDevice();
    return { error };
  };

  const signOut = async () => {
    clearRoleCache();
    await supabase.auth.signOut();
    setIsAdmin(false);
    setIsVendor(false);
    setUser(null);
    setSession(null);
  };

  return { user, session, loading, isAdmin, isVendor, signIn, signUp, signOut };
}
