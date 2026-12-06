// Run: node --experimental-strip-types --test supabase/functions/_shared/ie/rules.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { validateRuleDefinition, validateCondition, evalCondition, decide, validateConfigValue, type Known, type RuleRow } from './rules.ts';

const known: Known = {
  attrs: new Set(['orders_count', 'views_laptops', 'device', 'churn_risk']),
  segments: new Set(['buyers']),
  config: new Map([
    ['home.shelf_order', { key: 'home.shelf_order', value_type: 'json', default_value: [] }],
    ['ads.max_sponsored_per_page', { key: 'ads.max_sponsored_per_page', value_type: 'number', default_value: 4, min_value: 0, max_value: 12 }],
    ['home.featured_category', { key: 'home.featured_category', value_type: 'text', default_value: '' }],
  ]),
  flags: new Set(['new_checkout']), offers: new Set(['coupon:WELCOME5']),
};
const rule = (o: Partial<RuleRow> & { rule_key: string }): RuleRow => ({
  enabled: true, priority: 10, definition: { conditions: { attr: 'orders_count', eq: 0 }, actions: { config: { 'ads.max_sponsored_per_page': 2 } } }, ...o,
});

test('valid rule passes', () => {
  assert.deepEqual(validateRuleDefinition({ conditions: { and: [{ attr: 'orders_count', eq: 0 }, { not: { attr: 'device', eq: 'tablet' } }] }, actions: { config: { 'ads.max_sponsored_per_page': 3 }, offer: 'coupon:WELCOME5' } }, known), []);
});
test('unknown attribute, segment, config key, bad bounds, bad shape are all rejected', () => {
  const e = validateRuleDefinition({ conditions: { and: [{ attr: 'nope', eq: 1 }, { segment: 'ghost' }, { attr: 'orders_count', gte: 'x' }] }, actions: { config: { 'ads.max_sponsored_per_page': 99, 'made.up': 1 } } }, known);
  assert.ok(e.some(x => x.includes('unknown attribute "nope"')));
  assert.ok(e.some(x => x.includes('unknown segment "ghost"')));
  assert.ok(e.some(x => x.includes('gte: must be a number')));
  assert.ok(e.some(x => x.includes('above the maximum 12')));
  assert.ok(e.some(x => x.includes('unknown config key "made.up"')));
});
test('extra fields, empty actions, two comparisons, mixed and/or keys rejected', () => {
  assert.ok(validateRuleDefinition({ conditions: { attr: 'orders_count', eq: 0 }, actions: {}, sneaky: 1 }, known).length >= 2);
  assert.ok(validateCondition({ attr: 'orders_count', eq: 0, gt: 1 }, known).length > 0);
  assert.ok(validateCondition({ and: [{ attr: 'orders_count', eq: 0 }], or: [] }, known).length > 0);
});
test('depth and size limits', () => {
  let c: any = { attr: 'orders_count', eq: 0 }; for (let i = 0; i < 10; i++) c = { not: c };
  assert.ok(validateCondition(c, known).some(x => x.includes('too deeply')));
  const big = { and: Array.from({ length: 80 }, () => ({ attr: 'orders_count', eq: 0 })) };
  assert.ok(validateCondition(big, known).some(x => x.includes('too many')));
});
test('evaluation: comparisons, missing values, and/or/not, segment', () => {
  const a = { orders_count: 0, views_laptops: 4, device: 'phone' };
  const seg = new Set(['buyers']);
  assert.equal(evalCondition({ attr: 'views_laptops', gte: 3 }, a, seg), true);
  assert.equal(evalCondition({ attr: 'views_laptops', between: [5, 9] }, a, seg), false);
  assert.equal(evalCondition({ attr: 'churn_risk', gt: 0.5 }, a, seg), false);          // missing never matches
  assert.equal(evalCondition({ attr: 'churn_risk', ne: 1 }, a, seg), false);            // not even "not equal"
  assert.equal(evalCondition({ attr: 'churn_risk', exists: false }, a, seg), true);
  assert.equal(evalCondition({ not: { attr: 'device', in: ['tablet', 'desktop'] } }, a, seg), true);
  assert.equal(evalCondition({ or: [{ segment: 'ghost' }, { segment: 'buyers' }] }, a, seg), true);
  assert.equal(evalCondition({ attr: 'device', gt: 1 }, a, seg), false);                // text is never greater than a number
});
test('priority, tie-break by version, merge of different keys', () => {
  const rules = [
    rule({ rule_key: 'low', priority: 1, definition: { conditions: { attr: 'orders_count', eq: 0 }, actions: { config: { 'ads.max_sponsored_per_page': 8, 'home.featured_category': 'x' } } } }),
    rule({ rule_key: 'high', priority: 50, definition: { conditions: { attr: 'orders_count', eq: 0 }, actions: { config: { 'ads.max_sponsored_per_page': 2 } } } }),
  ];
  const d = decide(rules, { orders_count: 0 }, new Set());
  assert.equal(d.config['ads.max_sponsored_per_page'], 2);     // high wins the shared key
  assert.equal(d.config['home.featured_category'], 'x');       // low still supplies a key high doesn't set
  const tie = decide([rule({ rule_key: 'a', version: 1 }), rule({ rule_key: 'b', version: 3, definition: { conditions: { attr: 'orders_count', eq: 0 }, actions: { config: { 'ads.max_sponsored_per_page': 5 } } } })], { orders_count: 0 }, new Set());
  assert.equal(tie.config['ads.max_sponsored_per_page'], 5);
});
test('exclusive group keeps only the best rule', () => {
  const mk = (k: string, p: number, cat: string) => rule({ rule_key: k, priority: p, exclusive_group: 'shelf', definition: { conditions: { attr: 'orders_count', eq: 0 }, actions: { config: { 'home.featured_category': cat } } } });
  const d = decide([mk('a', 5, 'phones'), mk('b', 9, 'laptops'), mk('c', 1, 'tv')], { orders_count: 0 }, new Set());
  assert.deepEqual(d.winners, ['b']); assert.deepEqual(d.matched, ['b', 'a', 'c']);
  assert.equal(d.config['home.featured_category'], 'laptops');
});
test('disabled, not started, expired rules never apply; schedule boundaries', () => {
  const now = new Date('2026-12-10T12:00:00Z');
  const r = (o: Partial<RuleRow>) => rule({ rule_key: 'r', ...o });
  assert.equal(decide([r({ enabled: false })], { orders_count: 0 }, new Set(), now).winners.length, 0);
  assert.equal(decide([r({ starts_at: '2026-12-11T00:00:00Z' })], { orders_count: 0 }, new Set(), now).winners.length, 0);
  assert.equal(decide([r({ expires_at: '2026-12-10T12:00:00Z' })], { orders_count: 0 }, new Set(), now).winners.length, 0);   // expiry is exclusive
  assert.equal(decide([r({ starts_at: '2026-12-10T12:00:00Z', expires_at: '2026-12-31T00:00:00Z' })], { orders_count: 0 }, new Set(), now).winners.length, 1);
});
test('a broken rule is skipped, others still work; invalid config values are dropped at decision time', () => {
  const broken = rule({ rule_key: 'broken', definition: { conditions: null as any, actions: { config: { 'ads.max_sponsored_per_page': 1 } } } });
  const ok = rule({ rule_key: 'ok', priority: 1 });
  assert.deepEqual(decide([broken, ok], { orders_count: 0 }, new Set()).winners, ['ok']);
  const d = decide([ok], { orders_count: 0 }, new Set(), new Date(), (k, v) => validateConfigValue(known.config.get(k)!, v) === null && v !== 2);
  assert.deepEqual(d.config, {});
});
test('config value validation', () => {
  const n = known.config.get('ads.max_sponsored_per_page')!;
  assert.equal(validateConfigValue(n, 5), null); assert.ok(validateConfigValue(n, -1)); assert.ok(validateConfigValue(n, '5'));
  assert.ok(validateConfigValue({ key: 'k', value_type: 'text', default_value: '', allowed_values: ['a'] }, 'b'));
});
