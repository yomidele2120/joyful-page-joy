import test from 'node:test';
import assert from 'node:assert/strict';
import { headWord, nameWords, rankSimilar } from './similar.ts';

const p = (id: string, name: string, extra: Record<string, unknown> = {}) => ({ id, name, category_id: 'fashion', price: 20000, ...extra });

test('head word is what the product is', () => {
  assert.equal(headWord('Waterproof Laptop Backpack 30L'), 'backpack');
  assert.equal(headWord('Silicone Case for iPhone 15'), 'case');
  assert.equal(headWord('Leather School Bags'), 'bag');
  assert.deepEqual(nameWords('Men Black Rucksack 20L'), ['backpack']);
});

test('a backpack shows other backpacks, not shoes or laptop chargers', () => {
  const base = p('1', 'Waterproof Laptop Backpack 30L');
  const pool = [
    p('2', 'School Backpack for Kids'), p('3', 'Leather Rucksack'), p('4', 'Men Running Shoes'),
    p('5', 'Laptop Charger 65W', { category_id: 'electronics' }), p('6', 'Travel Backpack Anti-theft'), p('7', 'Ladies Handbag'),
  ];
  const ids = rankSimilar(base, pool).map(x => x.id).sort();
  assert.deepEqual(ids, ['2', '3', '6']);
});

test('products with brand and model names still find their own kind', () => {
  const base = p('1', 'Samsung Galaxy S24 Ultra', { brand: 'Samsung', category_id: 'phones' });
  const pool = [p('2', 'Samsung Galaxy A15', { brand: 'Samsung', category_id: 'phones' }), p('3', 'Samsung Refrigerator', { brand: 'Samsung', category_id: 'appliances' }), p('4', 'Tecno Camon 30', { brand: 'Tecno', category_id: 'phones' })];
  assert.deepEqual(rankSimilar(base, pool).map(x => x.id), ['2']);
});

test('nothing similar returns an empty list (the page falls back to the category)', () => {
  assert.deepEqual(rankSimilar(p('1', 'Ceramic Tile 60x60'), [p('2', 'Cotton T-Shirt')]), []);
});
