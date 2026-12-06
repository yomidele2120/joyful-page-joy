// Run: node --experimental-strip-types --test supabase/functions/_shared/ie/insights.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildInsightPrompt, parseInsights } from './insights.ts';

test('parses plain, fenced and chatty replies', () => {
  const j = '[{"title":"A","body":"b"},{"title":"C","body":"d"}]';
  assert.equal(parseInsights(j).length, 2);
  assert.equal(parseInsights('```json\n' + j + '\n```').length, 2);
  assert.equal(parseInsights('Here you go: ' + j + ' Hope it helps').length, 2);
});
test('drops malformed items, caps count and length, survives rubbish', () => {
  assert.deepEqual(parseInsights('nonsense'), []); assert.deepEqual(parseInsights('[1,2'), []); assert.deepEqual(parseInsights(undefined as never), []);
  const many = JSON.stringify(Array.from({ length: 9 }, (_, i) => ({ title: 'T' + i, body: 'x'.repeat(900) })));
  const r = parseInsights(many); assert.equal(r.length, 5); assert.equal(r[0].body.length, 400);
  assert.equal(parseInsights('[{"title":"","body":"x"},{"title":"ok"},{"title":"a","body":"b"}]').length, 1);
});
test('prompt is capped', () => { assert.ok(buildInsightPrompt({ a: 'x'.repeat(20000) }).length < 6100); });
