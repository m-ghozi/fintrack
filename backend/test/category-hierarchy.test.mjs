import test from 'node:test';
import assert from 'node:assert/strict';
import { rollUpCategorySpending } from '../src/common/category-hierarchy.ts';

const categories = [
  { id: 'food', parentId: null },
  { id: 'lunch', parentId: 'food' },
  { id: 'coffee', parentId: 'food' },
  { id: 'transport', parentId: null },
];

test('parent category includes spending from child subcategories', () => {
  const direct = new Map([['lunch', 85000]]);
  const spent = rollUpCategorySpending(direct, categories);

  assert.equal(spent.get('food'), 85000);
  assert.equal(spent.get('lunch'), 85000);
  assert.equal(spent.get('transport'), undefined);
});

test('parent direct spending and child spending add without double counting', () => {
  const direct = new Map([
    ['food', 20000],
    ['lunch', 85000],
    ['coffee', 15000],
  ]);
  const spent = rollUpCategorySpending(direct, categories);

  assert.equal(spent.get('food'), 120000);
  assert.equal(spent.get('lunch'), 85000);
  assert.equal(spent.get('coffee'), 15000);
});

test('spending rolls up through multiple ancestor levels', () => {
  const nested = [
    { id: 'food', parentId: null },
    { id: 'lunch', parentId: 'food' },
    { id: 'office', parentId: 'lunch' },
  ];
  const spent = rollUpCategorySpending(new Map([['office', 50000]]), nested);

  assert.equal(spent.get('food'), 50000);
  assert.equal(spent.get('lunch'), 50000);
  assert.equal(spent.get('office'), 50000);
});

test('malformed parent cycles terminate without inflating totals', () => {
  const cyclic = [
    { id: 'a', parentId: 'b' },
    { id: 'b', parentId: 'a' },
  ];
  const spent = rollUpCategorySpending(new Map([['a', 10000]]), cyclic);

  assert.equal(spent.get('a'), 10000);
  assert.equal(spent.get('b'), 10000);
});
