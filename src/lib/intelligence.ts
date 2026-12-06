// Asks the intelligence engine (edge function "ie-decide") what this visitor should see, and keeps the answer.
//
// The site must behave exactly the same if the engine is off, slow or broken, so:
//   * every setting starts from IE_DEFAULTS and the page renders at once with them,
//   * the answer is cached for 5 minutes (and the last answer is used if a new one cannot be fetched),
//   * the request gives up after 3 seconds,
//   * nothing about the visitor is sent unless they allowed analytics cookies.
// Set VITE_IE_ENABLED=false to switch it off completely (rebuild and redeploy).
import { useSyncExternalStore } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { hasConsent, onConsentChange } from '@/lib/consent';
import { CACHE_TTL_MS, EMPTY_PAYLOAD, isFresh, sanitizePayload, type IePayload } from '@/lib/intelligenceCore';

const SWITCHED_OFF = (import.meta.env.VITE_IE_ENABLED as string | undefined) === 'false';
const CACHE_KEY = 'ie_cache_v1';
const TIMEOUT_MS = 3000;

let state: IePayload = EMPTY_PAYLOAD;
let started = false;
const listeners = new Set<() => void>();
const set = (p: IePayload) => { state = p; listeners.forEach(l => l()); };

const visitorId = (): string => {
  if (!hasConsent('analytics')) return 'anonymous';
  try { return window.localStorage.getItem('ana_vid') || 'anonymous'; } catch { return 'anonymous'; }
};

function readCache(): { at: number; visitor: string; payload: IePayload } | null {
  try { const c = JSON.parse(window.localStorage.getItem(CACHE_KEY) ?? 'null'); return c && typeof c.at === 'number' ? { at: c.at, visitor: String(c.visitor), payload: sanitizePayload(c.payload) } : null; } catch { return null; }
}
const writeCache = (visitor: string, payload: IePayload) => { try { window.localStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), visitor, payload })); } catch { /* storage blocked */ } };

async function call(body: Record<string, unknown>): Promise<unknown> {
  const run = supabase.functions.invoke('ie-decide', { body });
  const timeout = new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), TIMEOUT_MS));
  const { data, error } = await Promise.race([run, timeout]);
  if (error) throw error;
  return data;
}

export async function refreshIntelligence(extra: Record<string, unknown> = {}): Promise<void> {
  if (SWITCHED_OFF || typeof window === 'undefined') return;
  const analytics = hasConsent('analytics');
  const visitor = visitorId();
  // Optional cookies are off: a cached answer from a consenting session must not keep being used.
  const cached = readCache();
  if (cached && cached.visitor === visitor && isFresh(cached.at) && Object.keys(extra).length === 0) { set(cached.payload); return; }
  try {
    const { data: sess } = await supabase.auth.getSession();
    const data = await call({ visitor_id: visitor, analytics_consent: analytics, marketing_consent: hasConsent('marketing'), signed_in: !!sess.session, ...extra });
    if ((data as { fallback?: boolean } | null)?.fallback || !(data as { ok?: boolean } | null)?.ok) throw new Error('fallback');
    const payload = sanitizePayload(data);
    writeCache(visitor, payload);
    set(payload);
  } catch {
    // Keep the last good answer for this visitor if there is one; otherwise the built-in defaults.
    if (cached && cached.visitor === visitor) set(cached.payload); else set(EMPTY_PAYLOAD);
  }
}

export function startIntelligence(): void {
  if (started || SWITCHED_OFF || typeof window === 'undefined') return;
  started = true;
  const c = readCache(); if (c && c.visitor === visitorId() && Date.now() - c.at < CACHE_TTL_MS * 12) set(c.payload);   // show the last answer at once
  void refreshIntelligence();
  onConsentChange(() => {
    const analytics = hasConsent('analytics');
    try { window.localStorage.removeItem(CACHE_KEY); } catch { /* ignore */ }
    set(EMPTY_PAYLOAD);
    // Withdrawing consent asks the server to forget this visitor (the old id is still in storage until analytics stops).
    const previous = (() => { try { return window.localStorage.getItem('ana_vid'); } catch { return null; } })();
    if (!analytics && previous) void call({ visitor_id: previous, withdrawn: true }).catch(() => undefined);
    void refreshIntelligence();
  });
}

const exposed = new Set<string>();
/** Call when the visitor really sees an experiment's content. Counts once per experiment per visit. */
export function reportExposure(experimentKey: string): void {
  if (exposed.has(experimentKey) || !hasConsent('analytics')) return;
  exposed.add(experimentKey);
  void call({ visitor_id: visitorId(), analytics_consent: true, marketing_consent: hasConsent('marketing'), action: 'expose', experiment_key: experimentKey }).catch(() => exposed.delete(experimentKey));
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export function useIntelligence(): IePayload {
  return useSyncExternalStore(subscribe, () => state, () => EMPTY_PAYLOAD);
}
