import { useCallback, useEffect, useRef, useState } from 'react';

// Optional bot protection (Cloudflare Turnstile). It only appears when VITE_TURNSTILE_SITE_KEY is set.
// The token is checked by Supabase Auth itself, so turn on "Enable CAPTCHA protection" in
// Supabase > Authentication > Attack Protection AFTER the site key is live on the website.

export const TURNSTILE_SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined;

// Google reCAPTCHA v2 ("I'm not a robot"). Used when there is no Turnstile key and VITE_RECAPTCHA_SITE_KEY is set.
// Supabase cannot check reCAPTCHA itself, so it is enforced on sign-UP only, through the secure-auth function
// (see RECAPTCHA_SETUP.md). The site key is public; the secret key lives only in Supabase function secrets.
export const RECAPTCHA_SITE_KEY = import.meta.env.VITE_RECAPTCHA_SITE_KEY as string | undefined;
interface RecaptchaApi {
  render: (el: HTMLElement, options: Record<string, unknown>) => number;
  reset: (id?: number) => void;
}
declare global { interface Window { grecaptcha?: RecaptchaApi & { ready?: (cb: () => void) => void } } }
let recaptchaPromise: Promise<void> | null = null;
function loadRecaptcha(): Promise<void> {
  if (window.grecaptcha?.render) return Promise.resolve();
  if (recaptchaPromise) return recaptchaPromise;
  recaptchaPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://www.google.com/recaptcha/api.js?render=explicit';
    script.async = true;
    script.onload = () => { const w = window.grecaptcha; if (w?.ready) w.ready(() => resolve()); else resolve(); };
    script.onerror = () => { recaptchaPromise = null; reject(new Error('reCAPTCHA failed to load')); };
    document.head.appendChild(script);
  });
  return recaptchaPromise;
}

function RecaptchaWidget({ onToken, resetKey }: { onToken: (token: string | null) => void; resetKey: number }) {
  const holder = useRef<HTMLDivElement>(null);
  const widgetId = useRef<number | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadRecaptcha().then(() => {
      if (cancelled || !holder.current || !window.grecaptcha || !RECAPTCHA_SITE_KEY) return;
      if (widgetId.current === null) {
        widgetId.current = window.grecaptcha.render(holder.current, {
          sitekey: RECAPTCHA_SITE_KEY,
          callback: (t: string) => onToken(t),
          'expired-callback': () => onToken(null),
          'error-callback': () => onToken(null),
        });
      }
    }).catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [onToken]);
  // A token works once: after every attempt ask for a fresh tick.
  useEffect(() => { if (resetKey > 0 && widgetId.current !== null) window.grecaptcha?.reset(widgetId.current); }, [resetKey]);

  return (
    <div className="my-3">
      <div ref={holder} />
      {failed && <p role="alert" className="text-sm text-red-600">The security check could not load. Turn off any ad blocker for this site, refresh the page and try again.</p>}
    </div>
  );
}

interface TurnstileApi {
  render: (el: HTMLElement, options: Record<string, unknown>) => string;
  remove: (id: string) => void;
}
declare global { interface Window { turnstile?: TurnstileApi } }

let scriptPromise: Promise<void> | null = null;
function loadTurnstile(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => { scriptPromise = null; reject(new Error('Turnstile failed to load')); };
    document.head.appendChild(script);
  });
  return scriptPromise;
}

function CaptchaWidget({ onToken, resetKey }: { onToken: (token: string | null) => void; resetKey: number }) {
  const holder = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let widgetId: string | undefined;
    let cancelled = false;
    setFailed(false);
    loadTurnstile()
      .then(() => {
        if (cancelled || !holder.current || !window.turnstile || !TURNSTILE_SITE_KEY) return;
        widgetId = window.turnstile.render(holder.current, {
          sitekey: TURNSTILE_SITE_KEY,
          callback: (token: string) => onToken(token),
          'expired-callback': () => onToken(null),
          'error-callback': () => onToken(null),
        });
      })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => {
      cancelled = true;
      if (widgetId && window.turnstile) window.turnstile.remove(widgetId);
    };
  }, [resetKey, onToken]);

  return (
    <div className="my-3">
      <div ref={holder} />
      {failed && (
        <p role="alert" className="text-sm text-red-600">
          The security check could not load. Turn off any ad blocker for this site, refresh the page and try again.
        </p>
      )}
    </div>
  );
}

/** `signupOnly`: with reCAPTCHA the check is only asked for on pages that create accounts (pass false on sign-in pages). */
export function useCaptcha(signupOnly = true) {
  const [token, setToken] = useState<string | null>(null);
  const [resetKey, setResetKey] = useState(0);
  const provider: 'turnstile' | 'recaptcha' | null = TURNSTILE_SITE_KEY ? 'turnstile' : RECAPTCHA_SITE_KEY ? 'recaptcha' : null;
  const required = provider === 'turnstile' || (provider === 'recaptcha' && signupOnly);
  const onToken = useCallback((t: string | null) => setToken(t), []);
  // A token works once, so ask for a fresh one after every attempt.
  const reset = useCallback(() => { setToken(null); setResetKey(k => k + 1); }, []);
  return {
    required,
    provider,
    token: token ?? undefined,
    ready: !required || !!token,
    reset,
    widget: !required ? null : provider === 'turnstile' ? <CaptchaWidget onToken={onToken} resetKey={resetKey} /> : <RecaptchaWidget onToken={onToken} resetKey={resetKey} />,
  };
}
