// Stable hashing so a visitor always lands in the same place: no database lookup needed.
export function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}
/** 0..9999 */
export const bucket = (subject: string, salt: string): number => fnv1a(`${salt}|${subject}`) % 10000;

export interface VariantDef { variant_key: string; weight: number; is_control?: boolean; config_overrides?: Record<string, unknown> }
export function pickVariant(subject: string, expKey: string, variants: VariantDef[]): VariantDef | null {
  const vs = [...variants].sort((a, b) => a.variant_key.localeCompare(b.variant_key));
  const total = vs.reduce((s, v) => s + v.weight, 0);
  if (!total) return null;
  const b = bucket(subject, `variant:${expKey}`) / 10000 * total;
  let acc = 0;
  for (const v of vs) { acc += v.weight; if (b < acc) return v; }
  return vs[vs.length - 1];
}

export interface ExperimentDef {
  id: string; exp_key: string; layer: string; traffic_pct: number; segment_key?: string | null;
  created_at: string; variants: VariantDef[];
}
/**
 * One experiment per layer per visitor. Inside a layer the 10,000 buckets are cut into consecutive slices, one per
 * experiment, in the order the experiments were created, so adding a new experiment never moves anyone already placed.
 * Returns the experiment this visitor falls into for that layer (or null), ignoring segment eligibility.
 */
export function layerSlot(subject: string, layer: string, exps: ExperimentDef[]): ExperimentDef | null {
  const b = bucket(subject, `layer:${layer}`);
  let start = 0;
  for (const e of [...exps].sort((x, y) => x.created_at.localeCompare(y.created_at) || x.exp_key.localeCompare(y.exp_key))) {
    const width = Math.round(e.traffic_pct * 100);
    if (b >= start && b < start + width) return e;
    start += width;
    if (start >= 10000) break;
  }
  return null;
}
