// Run: node --experimental-strip-types --test supabase/functions/_shared/ie/admin.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildKnown, prepareConfigPublish, validateExperimentSave, validateRuleSave, validateSegmentSave } from './admin.ts';

const keys = [
  { key: 'ads.max_sponsored_per_page', value_type: 'number' as const, default_value: 4, min_value: 0, max_value: 12 },
  { key: 'home.featured_category', value_type: 'text' as const, default_value: '' },
];
const known = buildKnown({ attrKeys: ['orders_count'], segmentKeys: [], keys, flagKeys: [], offerIds: ['coupon:WELCOME5'] });

test('publish: fills missing keys from defaults, rejects unknown and out-of-range', () => {
  const ok = prepareConfigPublish({ 'ads.max_sponsored_per_page': 6 }, keys);
  assert.deepEqual(ok.errors, []); assert.deepEqual(ok.full, { 'ads.max_sponsored_per_page': 6, 'home.featured_category': '' });
  const bad = prepareConfigPublish({ 'ads.max_sponsored_per_page': 40, nope: 1 }, keys);
  assert.equal(bad.errors.length, 2);
  assert.ok(prepareConfigPublish([], keys).errors.length);
});
test('rule save: full validation of fields and definition', () => {
  const good = { rule_key: 'new_buyer_coupon', label: 'New buyers', priority: 10, definition: { conditions: { attr: 'orders_count', eq: 0 }, actions: { offer: 'coupon:WELCOME5' } } };
  assert.deepEqual(validateRuleSave(good, known), []);
  const e = validateRuleSave({ ...good, rule_key: 'Bad Key', priority: 5000, starts_at: '2026-12-10', expires_at: '2026-12-01', definition: { conditions: { attr: 'orders_count', eq: 0 }, actions: { offer: 'coupon:FAKE' } } }, known);
  assert.ok(e.some(x => x.startsWith('rule_key')) && e.some(x => x.startsWith('priority')) && e.some(x => x.includes('after starts_at')) && e.some(x => x.includes('unknown offer')));
});

test('segments: need a valid condition, cannot use other segments', () => {
  const k2 = buildKnown({ attrKeys: ['orders_count'], segmentKeys: ['other'], keys, flagKeys: [], offerIds: [] });
  assert.deepEqual(validateSegmentSave({ key: 'new_buyers', label: 'New', condition: { attr: 'orders_count', eq: 0 } }, k2), []);
  assert.ok(validateSegmentSave({ key: 'x1', label: 'X', condition: { segment: 'other' } }, k2).length);
  assert.ok(validateSegmentSave({ key: 'Bad', label: '', condition: { attr: 'nope', eq: 1 } }, k2).length >= 3);
});
test('experiments: shape, one control, overrides validated, guardrail checked', () => {
  const good = { exp_key: 'shelf_test', label: 'Shelf order', layer: 'home', primary_metric: 'orders', traffic_pct: 50, min_sample: 1000,
    guardrail: { metric: 'checkout_start', max_drop_pct: 15 },
    variants: [{ variant_key: 'control', is_control: true, weight: 50 }, { variant_key: 'b', is_control: false, weight: 50, config_overrides: { 'home.featured_category': 'laptops' } }] };
  assert.deepEqual(validateExperimentSave(good, known), []);
  const bad = { ...good, traffic_pct: 0, min_sample: 5, guardrail: { metric: 'x', max_drop_pct: 0 },
    variants: [{ variant_key: 'a', is_control: true, weight: 50 }, { variant_key: 'a', is_control: true, weight: 0, config_overrides: { 'ads.max_sponsored_per_page': 99, nope: 1 } }] };
  const e = validateExperimentSave(bad, known);
  for (const frag of ['traffic_pct', 'min_sample', 'guardrail.metric', 'guardrail.max_drop_pct', 'exactly one', 'used twice', 'weight', 'above the maximum', 'unknown config key']) assert.ok(e.some(x => x.includes(frag)), frag);
});
