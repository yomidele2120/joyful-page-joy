// Puts rules, config, flags and experiments together into one answer for one visitor. Pure: all data comes in as arguments.
import { decide, evalSegments, validateConfigValue, type Attrs, type ConfigKeyDef, type Condition, type RuleRow } from './rules.ts';
import { bucket, layerSlot, pickVariant, type ExperimentDef } from './bucket.ts';

export interface FlagDef { key: string; enabled: boolean; rollout_pct: number; segment_keys: string[] }
export interface Snapshot {
  engine_on: boolean; version: number; values: Record<string, unknown>;       // the live config version
  keys: Map<string, ConfigKeyDef>;
  rules: RuleRow[]; segments: { key: string; condition: Condition }[];
  flags: FlagDef[]; experiments: ExperimentDef[];
}
export interface Payload {
  v: number; config: Record<string, unknown>; flags: Record<string, boolean>; offer: string | null;
  experiments: { key: string; variant: string }[]; personalised: boolean;
  trace: { matched: string[]; winners: string[] };
}

/** Safe, same-for-everyone answer: the live config only, nothing personal. */
export function defaultPayload(s: Snapshot): Payload {
  const config: Record<string, unknown> = {};
  for (const [k, def] of s.keys) config[k] = def.default_value;
  if (s.engine_on) for (const [k, v] of Object.entries(s.values)) { const d = s.keys.get(k); if (d && validateConfigValue(d, v) === null) config[k] = v; }
  const flags: Record<string, boolean> = {};
  if (s.engine_on) for (const f of s.flags) flags[f.key] = f.enabled && f.rollout_pct === 100 && f.segment_keys.length === 0;
  return { v: s.engine_on ? s.version : 0, config, flags, offer: null, experiments: [], personalised: false, trace: { matched: [], winners: [] } };
}

export function buildDecision(s: Snapshot, subject: string, attrs: Attrs, now = new Date()): Payload {
  const base = defaultPayload(s);
  if (!s.engine_on) return base;
  const segs = evalSegments(s.segments, attrs);
  const valid = (k: string, v: unknown) => { const d = s.keys.get(k); return !!d && validateConfigValue(d, v) === null; };

  const d = decide(s.rules, attrs, segs, now, valid);
  const config = { ...base.config, ...d.config };
  const flags = { ...base.flags, ...d.flags };

  for (const f of s.flags) {
    if (f.key in d.flags) continue;                                              // a rule decided it
    const inSeg = f.segment_keys.length === 0 || f.segment_keys.some(k => segs.has(k));
    flags[f.key] = f.enabled && inSeg && bucket(subject, `flag:${f.key}`) / 100 < f.rollout_pct;
  }

  // Experiments: one per layer, never overlapping. An experiment's own settings win over rules for the keys it touches.
  const experiments: Payload['experiments'] = [];
  const layers = new Map<string, ExperimentDef[]>();
  for (const e of s.experiments) layers.set(e.layer, [...(layers.get(e.layer) ?? []), e]);
  for (const [layer, list] of layers) {
    const e = layerSlot(subject, layer, list);
    if (!e) continue;
    if (e.segment_key && !segs.has(e.segment_key)) continue;
    const v = pickVariant(subject, e.exp_key, e.variants);
    if (!v) continue;
    experiments.push({ key: e.exp_key, variant: v.variant_key });
    for (const [k, val] of Object.entries(v.config_overrides ?? {})) if (valid(k, val)) config[k] = val;
  }
  experiments.sort((a, b) => a.key.localeCompare(b.key));
  return { v: s.version, config, flags, offer: d.offer, experiments, personalised: true, trace: { matched: d.matched, winners: d.winners } };
}

// ------------------------------------------------------------------ turning database rows into a Snapshot
export interface RawRows {
  state: { live_version: number; engine_on: boolean } | null;
  version: { config_values: Record<string, unknown> } | null;
  keys: ConfigKeyDef[];
  rules: { id: string; rule_key: string; enabled: boolean; priority: number; exclusive_group: string | null; starts_at: string | null; expires_at: string | null; live_version_id: string | null }[];
  ruleVersions: { id: string; version: number; definition: unknown }[];
  segments: { key: string; condition: Condition }[];
  flags: FlagDef[];
  experiments: { id: string; exp_key: string; layer: string; traffic_pct: number; segment_key: string | null; created_at: string; status: string; starts_at: string | null; ends_at: string | null }[];
  variants: { experiment_id: string; variant_key: string; weight: number; is_control: boolean; config_overrides: Record<string, unknown> }[];
}

export function assembleSnapshot(r: RawRows, now = new Date()): Snapshot {
  const keys = new Map<string, ConfigKeyDef>(r.keys.map(k => [k.key, k]));
  const vById = new Map(r.ruleVersions.map(v => [v.id, v]));
  const rules: RuleRow[] = [];
  for (const x of r.rules) {
    const v = x.live_version_id ? vById.get(x.live_version_id) : undefined;
    if (!v || !v.definition || typeof v.definition !== 'object') continue;          // no live version = not active
    rules.push({ rule_key: x.rule_key, enabled: x.enabled, priority: x.priority, exclusive_group: x.exclusive_group, starts_at: x.starts_at, expires_at: x.expires_at, version: v.version, definition: v.definition as RuleRow['definition'] });
  }
  const experiments: ExperimentDef[] = r.experiments
    .filter(e => e.status === 'running' && (!e.starts_at || new Date(e.starts_at) <= now) && (!e.ends_at || new Date(e.ends_at) > now))
    .map(e => ({ id: e.id, exp_key: e.exp_key, layer: e.layer, traffic_pct: e.traffic_pct, segment_key: e.segment_key, created_at: e.created_at,
      variants: r.variants.filter(v => v.experiment_id === e.id).map(v => ({ variant_key: v.variant_key, weight: v.weight, is_control: v.is_control, config_overrides: v.config_overrides })) }))
    .filter(e => e.variants.length >= 2 && e.variants.some(v => v.is_control));
  return {
    engine_on: !!r.state?.engine_on && !!r.version, version: r.state?.live_version ?? 0, values: r.version?.config_values ?? {},
    keys, rules, segments: r.segments, flags: r.flags, experiments,
  };
}
