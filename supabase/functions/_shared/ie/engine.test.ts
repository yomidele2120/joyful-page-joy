// Run: node --experimental-strip-types --test supabase/functions/_shared/ie/engine.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDecision, defaultPayload, type Snapshot } from './engine.ts';
import { bucket, layerSlot, pickVariant, type ExperimentDef } from './bucket.ts';
import { compare, guardrailBreached, isSignificant, normCdf } from './stats.ts';

const keys = new Map<string, any>([
  ['ads.max_sponsored_per_page', { key: 'ads.max_sponsored_per_page', value_type: 'number', default_value: 4, min_value: 0, max_value: 12 }],
  ['home.featured_category', { key: 'home.featured_category', value_type: 'text', default_value: '' }],
]);
const snap = (o: Partial<Snapshot> = {}): Snapshot => ({
  engine_on: true, version: 7, values: { 'ads.max_sponsored_per_page': 3 }, keys, rules: [], segments: [], flags: [], experiments: [], ...o,
});

test('engine off: everyone gets plain defaults and version 0', () => {
  const p = buildDecision(snap({ engine_on: false, values: { 'ads.max_sponsored_per_page': 1 } }), 'visitor001', {});
  assert.equal(p.v, 0); assert.equal(p.config['ads.max_sponsored_per_page'], 4); assert.equal(p.personalised, false);
});
test('no consent payload: live config, nothing personal, only 100% unsegmented flags', () => {
  const s = snap({ flags: [{ key: 'a', enabled: true, rollout_pct: 100, segment_keys: [] }, { key: 'b', enabled: true, rollout_pct: 50, segment_keys: [] }, { key: 'c', enabled: true, rollout_pct: 100, segment_keys: ['x'] }] });
  const p = defaultPayload(s);
  assert.equal(p.config['ads.max_sponsored_per_page'], 3); assert.deepEqual(p.flags, { a: true, b: false, c: false }); assert.deepEqual(p.experiments, []);
});
test('invalid published values fall back to the default for that key', () => {
  assert.equal(defaultPayload(snap({ values: { 'ads.max_sponsored_per_page': 99 } })).config['ads.max_sponsored_per_page'], 4);
});
test('rules apply on top of the live config, via segments, with validation', () => {
  const s = snap({
    segments: [{ key: 'new_buyers', condition: { attr: 'orders_count', eq: 0 } }],
    rules: [{ rule_key: 'r', enabled: true, priority: 5, definition: { conditions: { segment: 'new_buyers' }, actions: { config: { 'home.featured_category': 'laptops', 'ads.max_sponsored_per_page': 500 }, flags: { f1: true }, offer: 'coupon:WELCOME5' } } }],
  });
  const p = buildDecision(s, 'visitor001', { orders_count: 0 });
  assert.equal(p.config['home.featured_category'], 'laptops');
  assert.equal(p.config['ads.max_sponsored_per_page'], 3);            // 500 is out of bounds so it was ignored
  assert.equal(p.flags.f1, true); assert.equal(p.offer, 'coupon:WELCOME5');
  assert.equal(buildDecision(s, 'visitor001', { orders_count: 2 }).config['home.featured_category'], '');
});
test('flag rollout is stable and roughly proportional', () => {
  const s = snap({ flags: [{ key: 'half', enabled: true, rollout_pct: 50, segment_keys: [] }] });
  let on = 0; const N = 4000;
  for (let i = 0; i < N; i++) { const a = buildDecision(s, `visitor${i}`, {}).flags.half; if (a) on++; assert.equal(a, buildDecision(s, `visitor${i}`, {}).flags.half); }
  assert.ok(on > N * 0.45 && on < N * 0.55, `got ${on}`);
});
const exp = (key: string, layer: string, pct: number, created: string, extra: Partial<ExperimentDef> = {}): ExperimentDef => ({
  id: key, exp_key: key, layer, traffic_pct: pct, created_at: created,
  variants: [{ variant_key: 'control', weight: 50, is_control: true }, { variant_key: 'b', weight: 50, config_overrides: { 'home.featured_category': 'phones' } }], ...extra,
});
test('experiments in one layer never overlap and keep their slice when a new one is added', () => {
  const e1 = exp('e1', 'home', 30, '2026-01-01'), e2 = exp('e2', 'home', 30, '2026-02-01');
  let both = 0, c1 = 0, c2 = 0, moved = 0; const N = 5000;
  for (let i = 0; i < N; i++) {
    const s = `visitor${i}`; const a = layerSlot(s, 'home', [e1, e2]);
    if (a?.exp_key === 'e1') c1++; if (a?.exp_key === 'e2') c2++; if (a && layerSlot(s, 'home', [e1, e2])?.exp_key !== a.exp_key) both++;
    const before = layerSlot(s, 'home', [e1]); const after = layerSlot(s, 'home', [e1, e2, exp('e3', 'home', 20, '2026-03-01')]);
    if (before && before.exp_key !== after?.exp_key) moved++;
  }
  assert.equal(both, 0); assert.equal(moved, 0);
  assert.ok(Math.abs(c1 / N - 0.3) < 0.03 && Math.abs(c2 / N - 0.3) < 0.03, `${c1} ${c2}`);
});
test('different layers can run together; variants split by weight; overrides beat rules; segment gates entry', () => {
  const s = snap({ segments: [{ key: 'vip', condition: { attr: 'orders_count', gte: 3 } }], experiments: [exp('e1', 'home', 100, '2026-01-01'), exp('e2', 'ads', 100, '2026-01-01', { segment_key: 'vip' })] });
  const p = buildDecision(s, 'visitor001', { orders_count: 0 });
  assert.deepEqual(p.experiments.map(e => e.key), ['e1']);                         // e2 needs the vip segment
  assert.deepEqual(buildDecision(s, 'visitor001', { orders_count: 5 }).experiments.map(e => e.key), ['e1', 'e2']);
  let b = 0; const N = 4000; for (let i = 0; i < N; i++) if (pickVariant(`v${i}`, 'e1', exp('e1', 'home', 100, 'x').variants)?.variant_key === 'b') b++;
  assert.ok(b > N * 0.46 && b < N * 0.54, String(b));
  const withB = [...Array(200).keys()].map(i => buildDecision(s, `visitor${i}`, {})).find(x => x.experiments[0]?.variant === 'b')!;
  assert.equal(withB.config['home.featured_category'], 'phones');
});
test('hash is deterministic and spread across the range', () => {
  assert.equal(bucket('abc12345', 's'), bucket('abc12345', 's')); assert.notEqual(bucket('abc12345', 's'), bucket('abc12345', 't'));
  const seen = new Set(); for (let i = 0; i < 2000; i++) seen.add(Math.floor(bucket(`x${i}`, 'q') / 1000)); assert.equal(seen.size, 10);
});
test('stats: normal CDF, a real difference, no difference, too little data', () => {
  assert.ok(Math.abs(normCdf(1.96) - 0.975) < 1e-3); assert.ok(Math.abs(normCdf(0) - 0.5) < 1e-6);
  const real = compare({ n: 5000, x: 250 }, { n: 5000, x: 330 }, 1000);       // 5.0% vs 6.6%
  assert.ok(isSignificant(real)); assert.ok(real.lift! > 0.3 && real.ci95[0] > 0);
  assert.ok(!isSignificant(compare({ n: 5000, x: 250 }, { n: 5000, x: 255 }, 1000)));
  const small = compare({ n: 50, x: 5 }, { n: 50, x: 15 }, 1000);
  assert.equal(small.reliable, false); assert.match(small.reason, /at least 1000/);
  assert.equal(compare({ n: 5000, x: 2 }, { n: 5000, x: 9 }, 1000).reliable, false);
});
test('guardrail only trips on a clear, reliable drop', () => {
  assert.equal(guardrailBreached({ n: 5000, x: 500 }, { n: 5000, x: 380 }, 15, 1000), true);
  assert.equal(guardrailBreached({ n: 5000, x: 500 }, { n: 5000, x: 470 }, 15, 1000), false);
  assert.equal(guardrailBreached({ n: 100, x: 50 }, { n: 100, x: 10 }, 15, 1000), false);
});

import { assembleSnapshot, type RawRows } from './engine.ts';
test('assembleSnapshot: rules need a live version; only running, in-window experiments with a control and 2+ variants count', () => {
  const rows: RawRows = {
    state: { live_version: 3, engine_on: true }, version: { config_values: { 'ads.max_sponsored_per_page': 2 } },
    keys: [...keys.values()],
    rules: [
      { id: 'r1', rule_key: 'has_version', enabled: true, priority: 1, exclusive_group: null, starts_at: null, expires_at: null, live_version_id: 'v1' },
      { id: 'r2', rule_key: 'no_version', enabled: true, priority: 1, exclusive_group: null, starts_at: null, expires_at: null, live_version_id: null },
    ],
    ruleVersions: [{ id: 'v1', version: 4, definition: { conditions: { attr: 'a', eq: 1 }, actions: { flags: { x: true } } } }],
    segments: [], flags: [],
    experiments: [
      { id: 'e1', exp_key: 'ok', layer: 'home', traffic_pct: 50, segment_key: null, created_at: '2026-01-01', status: 'running', starts_at: null, ends_at: null },
      { id: 'e2', exp_key: 'expired', layer: 'home', traffic_pct: 50, segment_key: null, created_at: '2026-01-01', status: 'running', starts_at: null, ends_at: '2026-01-02T00:00:00Z' },
      { id: 'e3', exp_key: 'nocontrol', layer: 'home', traffic_pct: 50, segment_key: null, created_at: '2026-01-01', status: 'running', starts_at: null, ends_at: null },
      { id: 'e4', exp_key: 'paused', layer: 'home', traffic_pct: 50, segment_key: null, created_at: '2026-01-01', status: 'paused', starts_at: null, ends_at: null },
    ],
    variants: [
      { experiment_id: 'e1', variant_key: 'control', weight: 50, is_control: true, config_overrides: {} }, { experiment_id: 'e1', variant_key: 'b', weight: 50, is_control: false, config_overrides: {} },
      { experiment_id: 'e2', variant_key: 'control', weight: 50, is_control: true, config_overrides: {} }, { experiment_id: 'e2', variant_key: 'b', weight: 50, is_control: false, config_overrides: {} },
      { experiment_id: 'e3', variant_key: 'a', weight: 50, is_control: false, config_overrides: {} }, { experiment_id: 'e3', variant_key: 'b', weight: 50, is_control: false, config_overrides: {} },
    ],
  };
  const s = assembleSnapshot(rows, new Date('2026-06-01T00:00:00Z'));
  assert.deepEqual(s.rules.map(r => [r.rule_key, r.version]), [['has_version', 4]]);
  assert.deepEqual(s.experiments.map(e => e.exp_key), ['ok']);
  assert.equal(s.engine_on, true); assert.equal(s.version, 3);
  assert.equal(assembleSnapshot({ ...rows, version: null }).engine_on, false);        // state says on but the version row is missing: stay off
});
