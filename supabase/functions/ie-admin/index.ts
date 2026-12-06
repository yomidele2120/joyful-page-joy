// Admin-only writes for the intelligence engine, with full validation before anything is saved.
// Who may call it: a signed-in super admin (checked with the database). Nobody else.
// Actions: validate_rule, save_rule, set_rule_enabled, rollback_rule, publish_config, rollback_config, set_engine, dry_run.
// Every change is recorded in admin_audit_logs. Saved versions are never edited: a change is always a new version.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { buildKnown, prepareConfigPublish, validateExperimentSave, validateRuleSave, validateSegmentSave } from "../_shared/ie/admin.ts";
import { buildDecision, assembleSnapshot } from "../_shared/ie/engine.ts";
import { validateRuleDefinition } from "../_shared/ie/rules.ts";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

async function known() {
  const [a, s, k, f, c] = await Promise.all([
    db.from("ie_attribute_defs").select("key").eq("is_active", true),
    db.from("ie_segments").select("key").eq("is_active", true),
    db.from("ie_config_keys").select("key, value_type, default_value, min_value, max_value, allowed_values").eq("is_active", true),
    db.from("ie_flags").select("key"),
    db.from("coupons").select("code").eq("is_active", true),
  ]);
  for (const r of [a, s, k, f, c]) if (r.error) throw new Error(r.error.message);
  return { keys: k.data ?? [], known: buildKnown({ attrKeys: (a.data ?? []).map((x) => x.key), segmentKeys: (s.data ?? []).map((x) => x.key), keys: k.data ?? [], flagKeys: (f.data ?? []).map((x) => x.key), offerIds: (c.data ?? []).map((x) => `coupon:${x.code}`) }) };
}
const audit = (actor: string, action: string, entity: string, id: string, details: unknown) =>
  db.from("admin_audit_logs").insert({ actor_id: actor, action, entity_type: entity, entity_id: id, details });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return reply({ error: "POST only" }, 405);
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: u } = token ? await db.auth.getUser(token) : { data: { user: null } };
  const uid = u?.user?.id;
  if (!uid) return reply({ error: "Sign in required" }, 401);
  const { data: sup } = await db.rpc("is_super_admin", { _uid: uid });
  if (sup !== true) return reply({ error: "Super admins only" }, 403);

  const raw = await req.text(); if (raw.length > 60_000) return reply({ error: "Too large" }, 413);
  let b: any; try { b = JSON.parse(raw); } catch { return reply({ error: "Bad JSON" }, 400); }

  try {
    switch (b.action) {
      case "validate_rule": {
        const { known: k } = await known();
        return reply({ ok: true, errors: validateRuleSave({ rule_key: "check_only", label: "x", priority: 0, ...b.rule, definition: b.rule?.definition }, k) });
      }
      case "dry_run": {   // what would this rule do for a visitor with these attributes?
        const { known: k } = await known();
        const errors = validateRuleDefinition(b.definition, k);
        if (errors.length) return reply({ ok: false, errors });
        const snap = assembleSnapshot({ state: { live_version: 0, engine_on: true }, version: { config_values: {} }, keys: [...k.config.values()], rules: [{ id: "x", rule_key: "dry_run", enabled: true, priority: 1, exclusive_group: null, starts_at: null, expires_at: null, live_version_id: "v" }], ruleVersions: [{ id: "v", version: 1, definition: b.definition }], segments: [], flags: [], experiments: [], variants: [] });
        const p = buildDecision(snap, "dry_run_visitor", b.attrs ?? {});
        return reply({ ok: true, matched: p.trace.matched.length > 0, config: p.config, flags: p.flags, offer: p.offer });
      }
      case "save_rule": {
        const { known: k } = await known();
        const errors = validateRuleSave(b.rule ?? {}, k);
        if (errors.length) return reply({ ok: false, errors });
        const r = b.rule;
        const { data: row, error: e1 } = await db.from("ie_rules").upsert({
          rule_key: r.rule_key, label: r.label.trim(), priority: r.priority, exclusive_group: r.exclusive_group ?? null,
          starts_at: r.starts_at ?? null, expires_at: r.expires_at ?? null, updated_at: new Date().toISOString(),
        }, { onConflict: "rule_key" }).select("id, live_version_id").single();
        if (e1) throw new Error(e1.message);
        const { data: last } = await db.from("ie_rule_versions").select("version").eq("rule_id", row.id).order("version", { ascending: false }).limit(1).maybeSingle();
        const version = (last?.version ?? 0) + 1;
        const { data: v, error: e2 } = await db.from("ie_rule_versions").insert({ rule_id: row.id, version, definition: r.definition, note: typeof b.note === "string" ? b.note.slice(0, 300) : null, created_by: uid }).select("id").single();
        if (e2) throw new Error(e2.message);
        if (b.make_live !== false) { const { error } = await db.from("ie_rules").update({ live_version_id: v.id }).eq("id", row.id); if (error) throw new Error(error.message); }
        await audit(uid, "save_rule", "ie_rules", r.rule_key, { version, live: b.make_live !== false });
        return reply({ ok: true, version });
      }
      case "save_segment": {
        const { known: k } = await known();
        const errors = validateSegmentSave(b.segment ?? {}, k);
        if (errors.length) return reply({ ok: false, errors });
        const sg = b.segment;
        const { error } = await db.from("ie_segments").upsert({ key: sg.key, label: sg.label.trim(), description: typeof sg.description === "string" ? sg.description.slice(0, 300) : null, condition: sg.condition, is_active: sg.is_active !== false, updated_at: new Date().toISOString() }, { onConflict: "key" });
        if (error) throw new Error(error.message);
        await audit(uid, "save_segment", "ie_segments", sg.key, {});
        return reply({ ok: true });
      }
      case "save_experiment": {   // creates or replaces a DRAFT only; the database refuses changes once it has run
        const { known: k } = await known();
        const e = b.experiment ?? {};
        const errors = validateExperimentSave(e, k);
        if (errors.length) return reply({ ok: false, errors });
        const { data: ex } = await db.from("ie_experiments").select("id, status").eq("exp_key", e.exp_key).maybeSingle();
        if (ex && ex.status !== "draft") return reply({ ok: false, errors: ["This experiment has already started. Create a new one instead."] }, 409);
        const row = { exp_key: e.exp_key, label: e.label.trim(), hypothesis: typeof e.hypothesis === "string" ? e.hypothesis.slice(0, 500) : null, layer: e.layer, segment_key: e.segment_key ?? null,
          primary_metric: e.primary_metric, traffic_pct: e.traffic_pct, min_sample: e.min_sample, guardrail: e.guardrail ?? {}, ends_at: e.ends_at ?? null, updated_at: new Date().toISOString() };
        const { data: saved, error: e1 } = ex ? await db.from("ie_experiments").update(row).eq("id", ex.id).select("id").single() : await db.from("ie_experiments").insert(row).select("id").single();
        if (e1) throw new Error(e1.message);
        const { error: e2 } = await db.from("ie_variants").delete().eq("experiment_id", saved.id); if (e2) throw new Error(e2.message);
        const { error: e3 } = await db.from("ie_variants").insert(e.variants.map((v: any) => ({ experiment_id: saved.id, variant_key: v.variant_key, is_control: v.is_control === true, weight: v.weight, config_overrides: v.config_overrides ?? {} })));
        if (e3) throw new Error(e3.message);
        await audit(uid, "save_experiment", "ie_experiments", e.exp_key, {});
        return reply({ ok: true });
      }
      case "set_experiment_status": {   // start, pause, resume or stop; the database enforces the rules
        if (!["running", "paused", "stopped"].includes(b.status)) return reply({ ok: false, errors: ["status must be running, paused or stopped"] });
        const { error } = await db.from("ie_experiments").update({ status: b.status, stopped_reason: b.status === "stopped" ? "stopped by an admin" : null, updated_at: new Date().toISOString() }).eq("exp_key", String(b.exp_key));
        if (error) return reply({ ok: false, errors: [error.message] }, 400);
        await audit(uid, "experiment_" + b.status, "ie_experiments", String(b.exp_key), {});
        return reply({ ok: true });
      }
      case "set_rule_enabled": {
        if (typeof b.rule_key !== "string" || typeof b.enabled !== "boolean") return reply({ ok: false, errors: ["rule_key and enabled required"] });
        const { error, data } = await db.from("ie_rules").update({ enabled: b.enabled }).eq("rule_key", b.rule_key).select("id");
        if (error) throw new Error(error.message);
        if (!data?.length) return reply({ ok: false, errors: ["rule not found"] }, 404);
        await audit(uid, b.enabled ? "enable_rule" : "disable_rule", "ie_rules", b.rule_key, {});
        return reply({ ok: true });
      }
      case "rollback_rule": {
        const { data: rule } = await db.from("ie_rules").select("id").eq("rule_key", String(b.rule_key)).maybeSingle();
        if (!rule) return reply({ ok: false, errors: ["rule not found"] }, 404);
        const { data: v } = await db.from("ie_rule_versions").select("id").eq("rule_id", rule.id).eq("version", Number(b.version)).maybeSingle();
        if (!v) return reply({ ok: false, errors: ["that version does not exist"] }, 404);
        const { error } = await db.from("ie_rules").update({ live_version_id: v.id }).eq("id", rule.id);
        if (error) throw new Error(error.message);
        await audit(uid, "rollback_rule", "ie_rules", String(b.rule_key), { to_version: Number(b.version) });
        return reply({ ok: true });
      }
      case "publish_config": {
        const { keys } = await known();
        const { errors, full } = prepareConfigPublish(b.values, keys as never);
        if (errors.length) return reply({ ok: false, errors });
        const { data: last } = await db.from("ie_config_versions").select("version").order("version", { ascending: false }).limit(1).maybeSingle();
        const version = (last?.version ?? 0) + 1;
        const { error: e1 } = await db.from("ie_config_versions").insert({ version, config_values: full, note: typeof b.note === "string" ? b.note.slice(0, 300) : null, published_by: uid });
        if (e1) throw new Error(e1.message);
        const { error: e2 } = await db.from("ie_config_state").update({ live_version: version, updated_at: new Date().toISOString() }).eq("id", true);
        if (e2) throw new Error(e2.message);
        await audit(uid, "publish_config", "ie_config_versions", String(version), { note: b.note ?? null });
        return reply({ ok: true, version });
      }
      case "rollback_config": {
        const { data: v } = await db.from("ie_config_versions").select("version").eq("version", Number(b.version)).maybeSingle();
        if (!v) return reply({ ok: false, errors: ["that version does not exist"] }, 404);
        const { error } = await db.from("ie_config_state").update({ live_version: v.version, updated_at: new Date().toISOString() }).eq("id", true);
        if (error) throw new Error(error.message);
        await audit(uid, "rollback_config", "ie_config_state", String(v.version), {});
        return reply({ ok: true });
      }
      case "set_engine": {
        if (typeof b.on !== "boolean") return reply({ ok: false, errors: ["on must be true or false"] });
        const { error } = await db.from("ie_config_state").update({ engine_on: b.on, updated_at: new Date().toISOString() }).eq("id", true);
        if (error) throw new Error(error.message);
        await audit(uid, b.on ? "engine_on" : "engine_off", "ie_config_state", "engine", {});
        return reply({ ok: true });
      }
      default: return reply({ ok: false, errors: ["unknown action"] }, 400);
    }
  } catch (e) {
    console.error("ie-admin", e instanceof Error ? e.message : e);
    return reply({ ok: false, errors: ["Something went wrong. Nothing was saved."] }, 500);
  }
});
