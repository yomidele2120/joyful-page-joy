import test from 'node:test';
import assert from 'node:assert/strict';
import { greetingDue, lagosDay } from './greeting.ts';

test('greeting is due on a first visit and once a new day starts, not again the same day', () => {
  const noon = Date.UTC(2026, 11, 8, 11, 0);          // 8 Dec 2026, 12:00 in Lagos
  assert.equal(greetingDue(null, noon), true);
  assert.equal(greetingDue(lagosDay(noon), noon), false);
  assert.equal(greetingDue(lagosDay(noon), noon + 60 * 60_000 * 6), false);   // same Lagos day, later
  assert.equal(greetingDue(lagosDay(noon), noon + 60 * 60_000 * 13), true);   // past midnight in Lagos
});
test('lagos day rolls over at 23:00 UTC', () => {
  assert.equal(lagosDay(Date.UTC(2026, 11, 8, 22, 59)), '2026-12-08');
  assert.equal(lagosDay(Date.UTC(2026, 11, 8, 23, 0)), '2026-12-09');
});
