import { test } from 'node:test';
import assert from 'node:assert/strict';
import { festiveActive } from './festive.ts';

test('on from 1 December to 3 January Lagos time, off otherwise', () => {
  assert.equal(festiveActive(Date.parse('2026-11-30T22:59:00Z'), undefined), false);  // 23:59 on 30 Nov in Lagos
  assert.equal(festiveActive(Date.parse('2026-11-30T23:00:00Z'), undefined), true);   // midnight 1 Dec in Lagos
  assert.equal(festiveActive(Date.parse('2026-12-25T12:00:00Z'), undefined), true);
  assert.equal(festiveActive(Date.parse('2027-01-03T22:00:00Z'), undefined), true);
  assert.equal(festiveActive(Date.parse('2027-01-03T23:00:00Z'), undefined), false);  // 4 Jan in Lagos
  assert.equal(festiveActive(Date.parse('2026-06-15T12:00:00Z'), undefined), false);
});
test('the switch overrides the dates', () => {
  assert.equal(festiveActive(Date.parse('2026-12-25T12:00:00Z'), 'off'), false);
  assert.equal(festiveActive(Date.parse('2026-06-15T12:00:00Z'), 'on'), true);
});
