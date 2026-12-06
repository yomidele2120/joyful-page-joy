// Checks used by the admin function before anything is saved. Pure, so it is tested without a database.
import { validateCondition, validateConfigValue, validateRuleDefinition, type ConfigKeyDef, type Known } from './rules.ts';

export function buildKnown(r: { attrKeys: string[]; segmentKeys: string[]; keys: ConfigKeyDef[]; flagKeys: string[]; offerIds: string[] }): Known {
  return { attrs: new Set(r.attrKeys), segments: new Set(r.segmentKeys), config: new Map(r.keys.map(k => [k.key, k])), flags: new Set(r.flagKeys), offers: new Set(r.offerIds) };
}

/** A published config is always a full snapshot: every active key, taking the new value or else the default. */
export function prepareConfigPublish(values: unknown, keys: ConfigKeyDef[]): { errors: string[]; full: Record<string, unknown> } {
  const errors: string[] = []; const full: Record<string, unknown> = {};
  if (!values || typeof values !== 'object' || Array.isArray(values)) return { errors: ['values must be an object'], full };
  const v = values as Record<string, unknown>;
  const known = new Set(keys.map(k => k.key));
  for (const k of Object.keys(v)) if (!known.has(k)) errors.push(`unknown config key "${k}"`);
  for (const k of keys) {
    const val = k.key in v ? v[k.key] : k.default_value;
    const e = validateConfigValue(k, val);
    if (e) errors.push(e); else full[k.key] = val;
  }
  return { errors, full };
}

export interface RuleSaveInput { rule_key?: unknown; label?: unknown; priority?: unknown; exclusive_group?: unknown; starts_at?: unknown; expires_at?: unknown; definition?: unknown }
export function validateRuleSave(i: RuleSaveInput, known: Known): string[] {
  const errs: string[] = [];
  if (typeof i.rule_key !== 'string' || !/^[a-z][a-z0-9_]{1,63}$/.test(i.rule_key)) errs.push('rule_key: lowercase letters, numbers and underscores, starting with a letter');
  if (typeof i.label !== 'string' || !i.label.trim() || i.label.length > 120) errs.push('label: required, up to 120 characters');
  if (!Number.isInteger(i.priority) || (i.priority as number) < 0 || (i.priority as number) > 1000) errs.push('priority: whole number 0 to 1000');
  if (i.exclusive_group != null && (typeof i.exclusive_group !== 'string' || !/^[a-z][a-z0-9_]{0,39}$/.test(i.exclusive_group))) errs.push('exclusive_group: lowercase letters, numbers and underscores');
  for (const f of ['starts_at', 'expires_at'] as const) if (i[f] != null && Number.isNaN(Date.parse(String(i[f])))) errs.push(`${f}: not a valid date`);
  if (i.starts_at && i.expires_at && Date.parse(String(i.expires_at)) <= Date.parse(String(i.starts_at))) errs.push('expires_at must be after starts_at');
  return [...errs, ...validateRuleDefinition(i.definition, known)];
}

export function validateSegmentSave(i: { key?: unknown; label?: unknown; condition?: unknown }, known: Known): string[] {
  const errs: string[] = [];
  if (typeof i.key !== 'string' || !/^[a-z][a-z0-9_]{1,63}$/.test(i.key)) errs.push('key: lowercase letters, numbers and underscores, starting with a letter');
  if (typeof i.label !== 'string' || !i.label.trim() || i.label.length > 120) errs.push('label: required, up to 120 characters');
  // A segment may not refer to another segment (keeps evaluation simple and avoids loops).
  const noSeg: Known = { ...known, segments: new Set() };
  return [...errs, ...validateCondition(i.condition, noSeg, 'condition')];
}

export interface ExperimentSaveInput {
  exp_key?: unknown; label?: unknown; hypothesis?: unknown; layer?: unknown; segment_key?: unknown; primary_metric?: unknown;
  traffic_pct?: unknown; min_sample?: unknown; guardrail?: unknown; ends_at?: unknown;
  variants?: { variant_key?: unknown; is_control?: unknown; weight?: unknown; config_overrides?: unknown }[];
}
export function validateExperimentSave(i: ExperimentSaveInput, known: Known): string[] {
  const errs: string[] = [];
  if (typeof i.exp_key !== 'string' || !/^[a-z][a-z0-9_]{1,63}$/.test(i.exp_key)) errs.push('exp_key: lowercase letters, numbers and underscores');
  if (typeof i.label !== 'string' || !i.label.trim() || i.label.length > 120) errs.push('label: required, up to 120 characters');
  if (typeof i.layer !== 'string' || !/^[a-z][a-z0-9_]{0,39}$/.test(i.layer)) errs.push('layer: lowercase letters, numbers and underscores');
  if (!['orders', 'add_to_cart', 'checkout_start', 'return_7d'].includes(String(i.primary_metric))) errs.push('primary_metric: not a known metric');
  if (!Number.isInteger(i.traffic_pct) || (i.traffic_pct as number) < 1 || (i.traffic_pct as number) > 100) errs.push('traffic_pct: whole number 1 to 100');
  if (!Number.isInteger(i.min_sample) || (i.min_sample as number) < 100) errs.push('min_sample: whole number, at least 100');
  if (i.segment_key != null && !known.segments.has(String(i.segment_key))) errs.push(`segment_key: unknown segment "${String(i.segment_key)}"`);
  if (i.ends_at != null && Number.isNaN(Date.parse(String(i.ends_at)))) errs.push('ends_at: not a valid date');
  const g = i.guardrail as { metric?: unknown; max_drop_pct?: unknown } | undefined | null;
  if (g && Object.keys(g).length) {
    if (!['orders', 'add_to_cart', 'checkout_start', 'return_7d'].includes(String(g.metric))) errs.push('guardrail.metric: not a known metric');
    if (typeof g.max_drop_pct !== 'number' || g.max_drop_pct <= 0 || g.max_drop_pct > 100) errs.push('guardrail.max_drop_pct: number above 0, up to 100');
  }
  const vs = i.variants ?? [];
  if (vs.length < 2 || vs.length > 6) errs.push('variants: between 2 and 6');
  if (vs.filter(v => v.is_control === true).length !== 1) errs.push('variants: exactly one must be the control');
  const seen = new Set<string>();
  vs.forEach((v, n) => {
    const p = `variants[${n}]`;
    if (typeof v.variant_key !== 'string' || !/^[a-z][a-z0-9_]{0,31}$/.test(v.variant_key)) errs.push(`${p}.variant_key: lowercase letters, numbers and underscores`);
    else if (seen.has(v.variant_key)) errs.push(`${p}.variant_key: used twice`); else seen.add(v.variant_key);
    if (!Number.isInteger(v.weight) || (v.weight as number) < 1 || (v.weight as number) > 100) errs.push(`${p}.weight: whole number 1 to 100`);
    for (const [k, val] of Object.entries((v.config_overrides ?? {}) as Record<string, unknown>)) {
      const cd = known.config.get(k);
      if (!cd) { errs.push(`${p}.config_overrides: unknown config key "${k}"`); continue; }
      const e = validateConfigValue(cd, val); if (e) errs.push(`${p}.config_overrides: ${e}`);
    }
  });
  return errs;
}
