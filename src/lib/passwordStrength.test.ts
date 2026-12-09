import { test } from 'node:test';
import assert from 'node:assert/strict';
import { passwordStrength } from './passwordStrength.ts';

test('strength grows with variety and length', () => {
  assert.equal(passwordStrength('').score, 0);
  assert.equal(passwordStrength('abc123').score, 1);
  assert.equal(passwordStrength('abcdefgh').score, 1);
  assert.ok(passwordStrength('Abcdefg1').score >= 2);
  assert.equal(passwordStrength('Correct-Horse-9-Battery').score, 4);
});
