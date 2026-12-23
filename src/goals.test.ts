// Goals from body measurements. Run: npm test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { Food } from './db';
import { IDEAS, ideasOf } from './ideas.ts';
import { DAILY_VALUES, DEFAULT_GOALS, MICRO_INFO, goalsLeft, goalsOf, hadToday, microLevel, suggestGoals, whatFits, type Body } from './goals.ts';

const her: Body = { sex: 'f', age: 45, heightCm: 165, weightKg: 75, activity: 1.375, aim: -0.2, carbsMax: 130 };

test('losing weight while building muscle: a modest deficit, high protein, macros adding up to the calories', () => {
  const g = suggestGoals(her);
  const keep = suggestGoals({ ...her, aim: 0 });
  assert.ok(g.kcal < keep.kcal && g.kcal >= keep.kcal * 0.75);
  assert.equal(g.protein, 123); // 1.8 g/kg of a BMI-25 weight (68 kg), not of all 75 kg
  assert.ok(Math.abs(g.carbs * 4 + g.fat * 9 + g.protein * 4 - g.kcal) < 15);
});

test('low-carb: carbs stay at 130 g or under, fat takes up the rest', () => {
  const big = suggestGoals({ ...her, weightKg: 95, activity: 1.725, aim: 0 });
  assert.equal(big.carbs, 130);
  assert.ok(Math.abs(big.carbs * 4 + big.fat * 9 + big.protein * 4 - big.kcal) < 15);
});

test('the standard plan: no carb cap, fat at 30% of the calories', () => {
  const g = suggestGoals({ ...her, carbsMax: 0 });
  assert.ok(g.carbs > 130);
  assert.ok(Math.abs((g.fat * 9) / g.kcal - 0.3) < 0.02);
});

test('until goals are tailored, empty ones fall back to the nutrition-label defaults', () => {
  assert.deepEqual(goalsOf(null), DEFAULT_GOALS);
  assert.deepEqual(goalsOf({ kcal: 1800, protein: null }), { ...DEFAULT_GOALS, kcal: 1800 });
});

test('never below resting needs, and more weight or training means more food', () => {
  const sitting = suggestGoals({ ...her, activity: 1.2 });
  assert.ok(sitting.kcal >= 10 * 75 + 6.25 * 165 - 5 * 45 - 161 - 5);
  assert.ok(suggestGoals({ ...her, activity: 1.55 }).kcal > suggestGoals(her).kcal);
  assert.ok(suggestGoals({ ...her, weightKg: 85 }).kcal > suggestGoals(her).kcal);
});

const x = (name: string, kcal: number, carbs: number, protein: number, fat = 0) => ({ name, kcal, carbs, protein, fat });
const names = (xs: { name: string }[]) => xs.map((r) => r.name);

test('what fits: only what fits the calories and carbs left; high protein only while protein is short, else most eaten', () => {
  const usual = [x('תפוח', 80, 20, 0), x('קוטג׳', 100, 3, 11), x('יוגורט', 120, 6, 12), x('עוגה', 350, 45, 4), x('קפה', 0, 0, 0), x('לחם', 150, 28, 5)];
  const left = goalsLeft({ kcal: 1800, carbs: 130, fat: 60, protein: 120 }, { kcal: 1600, carbs: 100, fat: 50, protein: 90 });
  assert.deepEqual(left, { kcal: 200, carbs: 30, fat: 10, protein: 30 });
  assert.deepEqual(names(whatFits(usual, left)), ['קוטג׳', 'יוגורט']);
  assert.deepEqual(names(whatFits(usual, { ...left, protein: 0 })), ['תפוח', 'קוטג׳', 'יוגורט', 'לחם']); // protein met: as given; cake too big, coffee is no food
  assert.deepEqual(names(whatFits(usual, { ...left, protein: 0, carbs: 10 })), ['קוטג׳', 'יוגורט']); // near the carb limit
  assert.deepEqual(names(whatFits(usual, { ...left, kcal: 50 })), []);
  assert.deepEqual(names(whatFits(usual, { ...left, kcal: 50 }, (r) => r.name === 'עוגה')), ['עוגה']);
  assert.equal(whatFits([...usual, ...usual, ...usual], left).length, 5);
});

// The owner's evening of 2026-12-23: 280 kcal, 3 g carbs and 80 g protein left, and it offered ghee and coffee with ghee.
test('what fits: ghee is never an answer, and a protein yogurt is, a gram of carbs over', () => {
  const left = { kcal: 280, carbs: 3.1, fat: -4, protein: 80.2 };
  const usual = [x('סמנה', 132, 0, 0, 15), x('קפה עם סמנה', 88, 0, 0.3, 10), x('חסה', 6, 0.2, 0.5), x('שקדים', 61, 1, 2.2, 5.2), x('ביצים', 152, 1, 12.4, 10.4), x('יוגורט חלבון', 164, 4.4, 25, 4)];
  assert.deepEqual(names(whatFits(usual, left)), ['יוגורט חלבון', 'ביצים']);
  assert.ok(!names(whatFits(usual, { ...left, protein: 0 })).some((n) => n.includes('סמנה')));
});

test('had today: a food eaten today, and a saved meal mostly made of such foods', () => {
  const eaten = new Set(['meat', 'tomato']);
  const it = (foodId: string, kcal: number) => ({ foodId, kcal });
  assert.ok(hadToday([it('meat', 242)], eaten));
  assert.ok(hadToday([it('meat', 242), it('rice', 200)], eaten));
  assert.ok(!hadToday([it('eggs', 150), it('tomato', 30)], eaten)); // only the tomato again
});

test('every vitamin and mineral with a daily value says what it does', () => {
  for (const key of Object.keys(DAILY_VALUES)) assert.ok(MICRO_INFO[key]?.why, key);
});

test("a period's vitamin average: low under 70% of the goal, ok up to it, good from it", () => {
  assert.deepEqual([13.9, 14, 19.9, 20, 30].map((v) => microLevel(v, 20)), ['low', 'ok', 'ok', 'good', 'good']);
});

test('every idea is a real database food with that unit; most are high in protein and fit a light evening', () => {
  const moh: Food[] = JSON.parse(readFileSync(new URL('../public/foods/moh.json', import.meta.url), 'utf8'));
  const ideas = ideasOf(moh, () => false).map(({ f, qty, unit }) => { const k = (qty * unit.g) / f.servingG; return x(f.name, f.kcal * k, f.carbs * k, f.protein * k, f.fat * k); });
  assert.equal(ideas.length, IDEAS.length);
  assert.ok(ideas.every((i) => i.kcal > 0 && i.kcal <= 220), 'a serving, not a meal');
  assert.ok(whatFits(ideas, { kcal: 280, carbs: 3.1, fat: -4, protein: 80 }, undefined, 20).length >= 8);
  assert.ok(whatFits(ideas, { kcal: 280, carbs: 30, fat: 10, protein: 0 }, undefined, 20).length >= 12); // protein met: the light ones too
  assert.equal(ideasOf(moh, (id) => id === IDEAS[0].id).length, IDEAS.length - 1);
});
