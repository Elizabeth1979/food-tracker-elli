import assert from 'node:assert/strict';
import { test } from 'node:test';
import { knownUnits } from '../supabase/functions/meal-photo/units.ts';

// The owner's "קורנפלקס עם חלב וכף סוכר פעמיים" failed every few tries: the milk's unit wasn't on the list.
test('an answer with a unit the app doesn\'t know keeps the food, by its weight', () => {
  const cereal = { name: 'קורנפלקס', qty: 2, unit: 'כוס', grams: 60 };
  const { items } = knownUnits({ label: null, items: [cereal, { name: 'חלב 3%', qty: 400, unit: 'מ״ל', grams: 412 }, { name: 'סוכר', qty: 2, unit: 'כף', grams: 24 }] });
  assert.deepEqual(items[0], cereal);
  assert.deepEqual(items[1], { name: 'חלב 3%', qty: 412, unit: 'גרם', grams: 412 });
  assert.equal(items[2].unit, 'כף');
});

test('the same for a dish\'s ingredients, and what wasn\'t there stays out', () => {
  const { items } = knownUnits({ items: [
    { id: null, qty: 1, unit: 'מנה', grams: 300, parts: [{ name: 'חלב', qty: 1, unit: 'ליטר', grams: 1030 }] },
    { id: 'moh-1', qty: 0, unit: 'טיפה', grams: 5, parts: [] },
  ] });
  assert.deepEqual(items[0].parts[0], { name: 'חלב', qty: 1030, unit: 'גרם', grams: 1030 });
  assert.equal(items[1].qty, 0);
});
