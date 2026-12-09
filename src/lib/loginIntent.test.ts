import { test } from 'node:test';
import assert from 'node:assert/strict';
import { signInBlock } from './loginIntent.ts';

test('buyers page blocks vendors only', () => {
  assert.ok(signInBlock('buyer', ['vendor']));
  assert.equal(signInBlock('buyer', []), null);
  assert.equal(signInBlock('buyer', ['user']), null);
  assert.equal(signInBlock('buyer', ['admin', 'vendor']), null);
});
test('suppliers page blocks non-vendors', () => {
  assert.ok(signInBlock('seller', []));
  assert.ok(signInBlock('seller', ['user']));
  assert.equal(signInBlock('seller', ['vendor']), null);
});
