// The one public endpoint of the intelligence engine. The site asks "what should this visitor see?" and gets back a small
// JSON answer: config values, flags, an optional offer, and any experiment variants.
//
// Safety rules:
//  * It never returns or changes a price, an entitlement or anything money-related. Checkout stays server-verified elsewhere.
//  * Without analytics consent the visitor gets the same answer as everyone (the live config) and nothing is stored about them.
//  * If anything fails, it answers 200 with { fallback: true } and the site uses its built-in defaults.
// Secrets: none of its own. It uses the standard SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { assembleSnapshot, buildDecision, defaultPayload, type Snapshot } from "../_shared/ie/engine.ts";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
const ID = /^[A-Za-z0-9_-]{8,64}$/;
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

// ---- the rules, config and experiments are re-read at most once a minute per function instance
let cache: { at: number; snap: Snapshot } | null = null;
async function snapshot(): Promise<Snapshot> {
  if (cache && Date.now() - cache.at < 60_000) return cache.snap;
  const [state, keys, rules, segments, flags, experiments, variants] = await Promise.all([
    db.from("ie_config_state").select("live_version, engine_on").maybeSingle(),
    db.from("ie_config_keys").select("key, value_type, default_value, min_value, max_value, allowed_values").eq("is_active", true),
    db.from("ie_rules").select("id, rule_key, enabled, priority, exclusive_group, starts_at, expires_at, live_version_id").eq("enabled", true),
    db.from("ie_segments").select("key, condition").eq("is_active", true),
    db.from("ie_flags").select("key, enabled, rollout_pct, segment_keys"),
    db.from("ie_experiments").select("id, exp_key, layer, traffic_pct, segment_key, created_at, status, starts_at, ends_at").eq("status", "running"),
    db.from("ie_variants").select("experiment_id, variant_key, weight, is_control, config_overrides"),
  ]);
  for (const r of [state, keys, rules, segments, flags, experiments, variants]) if (r.error) throw new Error(r.error.message);
  const liveIds = (rules.data ?? []).map((r) => r.live_version_id).filter(Boolean) as string[];
  const [ver, rv] = await Promise.all([
    state.data ? db.from("ie_config_versions").select("config_values").eq("version", state.data.live_version).maybeSingle() : Promise.resolve({ data: null, error: null }),
    liveIds.length ? db.from("ie_rule_versions").select("id, version, definition").in("id", liveIds) : Promise.resolve({ data: [], error: null }),
  ]);
  if (ver.error || rv.error) throw new Error((ver.error ?? rv.error)!.message);
  const snap = assembleSnapshot({
    state: state.data, version: ver.data as never, keys: keys.data ?? [], rules: rules.data ?? [], ruleVersions: (rv.data ?? []) as never,
    segments: segments.data ?? [], flags: flags.data ?? [], experiments: experiments.data ?? [], variants: variants.data ?? [],
  });
  cache = { at: Date.now(), snap };
  return snap;
}

// ---- simple per-instance rate limit (a courtesy; Supabase also limits function calls)
const hits = new Map<string, { n: number; t: number }>();
function limited(key: string, max: number): boolean {
  const now = Date.now(); const h = hits.get(key);
  if (!h || now - h.t > 60_000) { hits.set(key, { n: 1, t: now }); if (hits.size > 5000) hits.clear(); return false; }
  return ++h.n > max;
}
const registered = new Map<string, number>();   // when a visitor was last written to the database by this instance

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return reply({ error: "POST only" }, 405);
  const raw = await req.text();
  if (raw.length > 2000) return reply({ error: "Too large" }, 413);
  let b: Record<string, unknown>;
  try { b = JSON.parse(raw); } catch { return reply({ error: "Bad JSON" }, 400); }
  const visitor = String(b.visitor_id ?? "");
  if (!ID.test(visitor)) return reply({ error: "Bad visitor id" }, 400);
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
  if ((visitor !== "anonymous" && limited(`v:${visitor}`, 30)) || limited(`ip:${ip}`, 300)) return reply({ error: "Slow down" }, 429);

  const analytics = b.analytics_consent === true;
  const marketing = analytics && b.marketing_consent === true;
  try {
    // Consent was withdrawn: forget this visitor, answer with plain defaults.
    if (b.withdrawn === true) {
      await db.from("ie_predictions").delete().eq("subject_id", visitor);
      await db.from("ie_subjects").delete().eq("subject_id", visitor);       // attributes go with it
      registered.delete(visitor);
      return reply({ ok: true, ...defaultPayload(await snapshot()) });
    }
    const snap = await snapshot();
    if (!analytics) return reply({ ok: true, ...defaultPayload(snap) });

    // Link to the signed-in buyer (checked with Supabase, never trusted from the body).
    let userId: string | null = null;
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    if (b.signed_in === true && token) { const { data } = await db.auth.getUser(token); userId = data?.user?.id ?? null; }

    const last = registered.get(visitor) ?? 0;
    if (Date.now() - last > 10 * 60_000 || userId) {
      const { error } = await db.rpc("ie_register_subject", { _subject: visitor, _user: userId, _analytics: true, _marketing: marketing });
      if (error) throw new Error(error.message);
      registered.set(visitor, Date.now()); if (registered.size > 5000) registered.clear();
    }
    const { data: a } = await db.from("ie_user_attributes").select("attrs").eq("subject_id", visitor).maybeSingle();
    const payload = buildDecision(snap, visitor, (a?.attrs ?? {}) as never);

    // Visitor actually saw an experiment: record the first exposure only (the variant is recomputed here, not taken from the client).
    if (b.action === "expose" && typeof b.experiment_key === "string") {
      const e = payload.experiments.find((x) => x.key === b.experiment_key);
      const def = snap.experiments.find((x) => x.exp_key === b.experiment_key);
      if (e && def) await db.from("ie_exposures").upsert({ experiment_id: def.id, subject_id: visitor, variant_key: e.variant }, { onConflict: "experiment_id,subject_id", ignoreDuplicates: true });
      return reply({ ok: true });
    }
    if (Math.random() < 0.05) void db.from("ie_rule_logs").insert({ subject_id: visitor, config_version: payload.v, matched_rules: payload.trace.matched, winning_rules: payload.trace.winners, actions: { config: payload.config, offer: payload.offer } });
    const { trace: _t, ...out } = payload;
    return reply({ ok: true, ...out });
  } catch (e) {
    console.error("ie-decide", e instanceof Error ? e.message : e);
    return reply({ ok: false, fallback: true });
  }
});
