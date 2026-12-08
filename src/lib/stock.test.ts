import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isSoldOut, parseNewStock, parseRestock } from './stock.ts';

test('a new product needs at least 1 in stock unless it is a preorder', () => {
  assert.deepEqual(parseNewStock('10', false), { ok: true, value: 10 });
  assert.equal(parseNewStock('0', false).ok, false);
  assert.equal(parseNewStock('', false).ok, false);
  assert.equal(parseNewStock('-3', false).ok, false);
  assert.equal(parseNewStock('2.5', false).ok, false);
  assert.equal(parseNewStock('1e3', false).ok, false);
  assert.deepEqual(parseNewStock('0', true), { ok: true, value: 0 });
});
test('restock needs a whole number from 1', () => {
  assert.deepEqual(parseRestock(' 25 '), { ok: true, value: 25 });
  assert.equal(parseRestock('0').ok, false);
  assert.equal(parseRestock('abc').ok, false);
  assert.equal(parseRestock('99999999').ok, false);
});
test('sold out means no stock and not a preorder', () => {
  assert.equal(isSoldOut({ stock_quantity: 0 }), true);
  assert.equal(isSoldOut({ stock_quantity: null }), true);
  assert.equal(isSoldOut({ stock_quantity: 0, is_preorder: true }), false);
  assert.equal(isSoldOut({ stock_quantity: 4 }), false);
});
