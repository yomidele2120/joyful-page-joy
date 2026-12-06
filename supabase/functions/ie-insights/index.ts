// Writes plain-language findings from summary numbers and saves them as "proposed" notes. Super admins only.
// It reads counts only (no individual visitor) and can change nothing except adding notes to ie_insights.
// Uses the same OpenAI secret and cost ledger as the rest of the site (see _shared/adAI.ts).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { askText, setAiContext, withAiContext, ProviderError } from "../_shared/adAI.ts";
import { INSIGHT_SYSTEM, buildInsightPrompt, parseInsights } from "../_shared/ie/insights.ts";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

Deno.serve((req) => withAiContext({ feature: "ie_insights" }, async () => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return reply({ error: "POST only" }, 405);
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: u } = token ? await db.auth.getUser(token) : { data: { user: null } };
  if (!u?.user) return reply({ error: "Sign in required" }, 401);
  const { data: sup } = await db.rpc("is_super_admin", { _uid: u.user.id });
  if (sup !== true) return reply({ error: "Super admins only" }, 403);
  setAiContext({ userId: u.user.id });
  try {
    const { data: facts, error } = await db.rpc("ie_insight_facts");
    if (error) throw new Error(error.message);
    if (!facts || (facts as { visitors_profiled?: number }).visitors_profiled === 0) return reply({ ok: true, added: 0, note: "No visitor data yet, so there is nothing to write about." });
    const { text } = await askText(INSIGHT_SYSTEM, buildInsightPrompt(facts), 900);
    const items = parseInsights(text);
    if (!items.length) return reply({ ok: false, error: "The AI reply could not be read. Nothing was saved. Try again." }, 502);
    const { error: e2 } = await db.from("ie_insights").insert(items.map((i) => ({ title: i.title, body: i.body, evidence: facts, status: "proposed" })));
    if (e2) throw new Error(e2.message);
    return reply({ ok: true, added: items.length });
  } catch (e) {
    if (e instanceof ProviderError) return reply({ ok: false, error: e.message }, 502);
    console.error("ie-insights", e instanceof Error ? e.message : e);
    return reply({ ok: false, error: "Something went wrong. Nothing was saved." }, 500);
  }
}));
