import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTaste, rankRecommended } from './recommend.ts';

const DAY = 86_400_000, now = Date.now();
const views = [
  { id: 'v1', name: 'Waterproof Laptop Backpack 30L', category_id: 'bags', t: now - DAY },
  { id: 'v2', name: 'School Backpack for Kids', category_id: 'bags', t: now - 2 * DAY },
  { id: 'v3', name: 'Old Phone Case', category_id: 'phones', t: now - 90 * DAY },
];
const pool = [
  { id: 'v1', name: 'Waterproof Laptop Backpack 30L', category_id: 'bags', vendor_id: 'a' },
  { id: 'c1', name: 'Travel Backpack Large', category_id: 'bags', vendor_id: 'a' },
  { id: 'c2', name: 'Hiking Backpack 40L', category_id: 'bags', vendor_id: 'a' },
  { id: 'c3', name: 'Canvas Backpack', category_id: 'bags', vendor_id: 'b' },
  { id: 'c4', name: 'Phone Case Silicone', category_id: 'phones', vendor_id: 'c' },
  { id: 'c5', name: 'Kitchen Blender', category_id: 'home', vendor_id: 'd' },
];

test('recommends the kind of thing viewed, skips viewed items, caps one vendor, ignores unrelated', () => {
  const out = rankRecommended(buildTaste(views, now), pool, 8, 2, now).map(p => p.id);
  assert.ok(!out.includes('v1'));
  assert.ok(!out.includes('c5'));
  assert.ok(out.length >= 3);
  assert.ok(out.indexOf('c3') < out.indexOf('c4'), 'recent bag interest beats a 90-day-old phone view');
  assert.ok(out.filter(id => ['c1', 'c2'].includes(id)).length <= 2);
});
test('no history gives nothing (the page then shows popular products)', () => {
  assert.deepEqual(rankRecommended(buildTaste([], now), pool, 8, 2, now), []);
});
