// Intelligence engine: rule validation and evaluation. Pure functions, no database, no network, so they are easy to test.
// Run tests: node --experimental-strip-types --test supabase/functions/_shared/ie/*.test.ts

export type Scalar = string | number | boolean;
export type Attrs = Record<string, Scalar | null | undefined>;

export type Condition =
  | { and: Condition[] } | { or: Condition[] } | { not: Condition }
  | { segment: string }
  | ({ attr: string } & Partial<Record<Op, unknown>>);

export const OPS = ['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'in', 'nin', 'between', 'exists'] as const;
export type Op = (typeof OPS)[number];

export interface ConfigKeyDef {
  key: string; value_type: 'number' | 'text' | 'bool' | 'json';
  default_value: unknown; min_value?: number | null; max_value?: number | null; allowed_values?: unknown[] | null;
}

export interface Actions { config?: Record<string, unknown>; flags?: Record<string, boolean>; offer?: string }
export interface RuleDefinition { conditions: Condition; actions: Actions }

export interface RuleRow {
  rule_key: string; enabled: boolean; priority: number; exclusive_group?: string | null;
  starts_at?: string | null; expires_at?: string | null; version?: number; definition: RuleDefinition;
}

export interface Known { attrs: Set<string>; segments: Set<string>; config: Map<string, ConfigKeyDef>; flags?: Set<string>; offers?: Set<string> }

const MAX_DEPTH = 6;
const MAX_NODES = 60;

// ------------------------------------------------------------------ validation
export function validateCondition(c: unknown, known: Known, path = 'conditions', depth = 0, count = { n: 0 }): string[] {
  const errs: string[] = [];
  if (++count.n > MAX_NODES) return [`${path}: too many conditions (max ${MAX_NODES})`];
  if (depth > MAX_DEPTH) return [`${path}: nested too deeply (max ${MAX_DEPTH})`];
  if (!c || typeof c !== 'object' || Array.isArray(c)) return [`${path}: must be an object`];
  const o = c as Record<string, unknown>;
  const keys = Object.keys(o);

  if ('and' in o || 'or' in o) {
    const k = 'and' in o ? 'and' : 'or';
    if (keys.length !== 1) errs.push(`${path}: "${k}" cannot be combined with other keys`);
    const list = o[k];
    if (!Array.isArray(list) || list.length === 0) return [...errs, `${path}.${k}: needs a non-empty list`];
    list.forEach((x, i) => errs.push(...validateCondition(x, known, `${path}.${k}[${i}]`, depth + 1, count)));
    return errs;
  }
  if ('not' in o) {
    if (keys.length !== 1) errs.push(`${path}: "not" cannot be combined with other keys`);
    return [...errs, ...validateCondition(o.not, known, `${path}.not`, depth + 1, count)];
  }
  if ('segment' in o) {
    if (keys.length !== 1) errs.push(`${path}: "segment" cannot be combined with other keys`);
    if (typeof o.segment !== 'string' || !known.segments.has(o.segment)) errs.push(`${path}: unknown segment "${String(o.segment)}"`);
    return errs;
  }
  if ('attr' in o) {
    if (typeof o.attr !== 'string' || !known.attrs.has(o.attr)) errs.push(`${path}: unknown attribute "${String(o.attr)}"`);
    const ops = keys.filter(k => k !== 'attr');
    if (ops.length !== 1) errs.push(`${path}: needs exactly one comparison (${OPS.join(', ')})`);
    for (const op of ops) {
      if (!(OPS as readonly string[]).includes(op)) { errs.push(`${path}: unknown comparison "${op}"`); continue; }
      const v = o[op];
      if (op === 'in' || op === 'nin') { if (!Array.isArray(v) || v.length === 0 || v.length > 50 || !v.every(isScalar)) errs.push(`${path}.${op}: needs a list of 1 to 50 values`); }
      else if (op === 'between') { if (!Array.isArray(v) || v.length !== 2 || !v.every(x => typeof x === 'number')) errs.push(`${path}.between: needs [low, high] numbers`); else if ((v[0] as number) > (v[1] as number)) errs.push(`${path}.between: low is above high`); }
      else if (op === 'exists') { if (typeof v !== 'boolean') errs.push(`${path}.exists: must be true or false`); }
      else if (['gt', 'gte', 'lt', 'lte'].includes(op)) { if (typeof v !== 'number' || !Number.isFinite(v)) errs.push(`${path}.${op}: must be a number`); }
      else if (!isScalar(v)) errs.push(`${path}.${op}: must be text, a number or true/false`);
    }
    return errs;
  }
  return [`${path}: must contain and, or, not, segment or attr`];
}

const isScalar = (v: unknown): v is Scalar => ['string', 'number', 'boolean'].includes(typeof v);

export function validateConfigValue(def: ConfigKeyDef, v: unknown): string | null {
  switch (def.value_type) {
    case 'number':
      if (typeof v !== 'number' || !Number.isFinite(v)) return `${def.key}: must be a number`;
      if (def.min_value != null && v < def.min_value) return `${def.key}: below the minimum ${def.min_value}`;
      if (def.max_value != null && v > def.max_value) return `${def.key}: above the maximum ${def.max_value}`;
      break;
    case 'bool': if (typeof v !== 'boolean') return `${def.key}: must be true or false`; break;
    case 'text': if (typeof v !== 'string' || v.length > 500) return `${def.key}: must be text up to 500 characters`; break;
    case 'json': if (v === undefined || JSON.stringify(v).length > 4000) return `${def.key}: must be JSON up to 4000 characters`; break;
  }
  if (def.allowed_values && !def.allowed_values.some(a => JSON.stringify(a) === JSON.stringify(v))) return `${def.key}: not one of the allowed values`;
  return null;
}

export function validateRuleDefinition(def: unknown, known: Known): string[] {
  if (!def || typeof def !== 'object') return ['definition must be an object'];
  const d = def as Record<string, unknown>;
  const errs: string[] = [];
  for (const k of Object.keys(d)) if (!['conditions', 'actions'].includes(k)) errs.push(`unknown field "${k}"`);
  errs.push(...validateCondition(d.conditions, known));
  const a = d.actions as Actions | undefined;
  if (!a || typeof a !== 'object') return [...errs, 'actions: required'];
  for (const k of Object.keys(a)) if (!['config', 'flags', 'offer'].includes(k)) errs.push(`actions: unknown field "${k}"`);
  if (!a.config && !a.flags && !a.offer) errs.push('actions: needs at least one of config, flags, offer');
  for (const [k, v] of Object.entries(a.config ?? {})) {
    const cd = known.config.get(k);
    if (!cd) { errs.push(`actions.config: unknown config key "${k}"`); continue; }
    const e = validateConfigValue(cd, v); if (e) errs.push(`actions.config: ${e}`);
  }
  for (const [k, v] of Object.entries(a.flags ?? {})) {
    if (known.flags && !known.flags.has(k)) errs.push(`actions.flags: unknown flag "${k}"`);
    if (typeof v !== 'boolean') errs.push(`actions.flags.${k}: must be true or false`);
  }
  if (a.offer !== undefined && (typeof a.offer !== 'string' || (known.offers && !known.offers.has(a.offer)))) errs.push(`actions.offer: unknown offer "${String(a.offer)}"`);
  return errs;
}

// ------------------------------------------------------------------ evaluation
export function evalCondition(c: Condition, attrs: Attrs, segments: ReadonlySet<string>): boolean {
  const o = c as any;
  if ('and' in o) return o.and.every((x: Condition) => evalCondition(x, attrs, segments));
  if ('or' in o) return o.or.some((x: Condition) => evalCondition(x, attrs, segments));
  if ('not' in o) return !evalCondition(o.not, attrs, segments);
  if ('segment' in o) return segments.has(o.segment);
  const v = attrs[o.attr];
  const missing = v === null || v === undefined;
  if ('exists' in o) return o.exists ? !missing : missing;
  if (missing) return false;                                  // an unknown value never satisfies a comparison
  if ('eq' in o) return v === o.eq;
  if ('ne' in o) return v !== o.ne;
  if ('in' in o) return o.in.includes(v);
  if ('nin' in o) return !o.nin.includes(v);
  if (typeof v !== 'number') return false;
  if ('gt' in o) return v > o.gt;
  if ('gte' in o) return v >= o.gte;
  if ('lt' in o) return v < o.lt;
  if ('lte' in o) return v <= o.lte;
  if ('between' in o) return v >= o.between[0] && v <= o.between[1];
  return false;
}

export function evalSegments(segs: { key: string; condition: Condition }[], attrs: Attrs): Set<string> {
  const out = new Set<string>();
  for (const s of segs) { try { if (evalCondition(s.condition, attrs, new Set())) out.add(s.key); } catch { /* a broken segment matches nobody */ } }
  return out;
}

export interface Decision {
  matched: string[]; winners: string[];
  config: Record<string, unknown>; flags: Record<string, boolean>; offer: string | null;
}

// Higher priority wins. On a tie the newer version wins, then the rule key (so the result is always the same).
// In an exclusive group only the single best matching rule applies. Outside a group, rules merge: for any config key,
// flag or the offer, the highest-priority rule that sets it wins.
export function decide(rules: RuleRow[], attrs: Attrs, segments: ReadonlySet<string>, now = new Date(), valid?: (key: string, v: unknown) => boolean): Decision {
  const active = rules.filter(r => r.enabled
    && (!r.starts_at || new Date(r.starts_at) <= now)
    && (!r.expires_at || new Date(r.expires_at) > now));
  const matched: RuleRow[] = [];
  for (const r of active) { try { if (evalCondition(r.definition.conditions, attrs, segments)) matched.push(r); } catch { /* skip a rule that cannot be evaluated */ } }
  const order = (a: RuleRow, b: RuleRow) => b.priority - a.priority || (b.version ?? 0) - (a.version ?? 0) || a.rule_key.localeCompare(b.rule_key);
  matched.sort(order);

  const seenGroup = new Set<string>();
  const winners: RuleRow[] = [];
  for (const r of matched) {
    if (r.exclusive_group) { if (seenGroup.has(r.exclusive_group)) continue; seenGroup.add(r.exclusive_group); }
    winners.push(r);
  }
  const config: Record<string, unknown> = {}; const flags: Record<string, boolean> = {}; let offer: string | null = null;
  for (const r of winners) {                                  // best first: first writer of a key keeps it
    for (const [k, v] of Object.entries(r.definition.actions.config ?? {})) if (!(k in config) && (!valid || valid(k, v))) config[k] = v;
    for (const [k, v] of Object.entries(r.definition.actions.flags ?? {})) if (!(k in flags)) flags[k] = v;
    if (offer === null && r.definition.actions.offer) offer = r.definition.actions.offer;
  }
  return { matched: matched.map(r => r.rule_key), winners: winners.map(r => r.rule_key), config, flags, offer };
}
