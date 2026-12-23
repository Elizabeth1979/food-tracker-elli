import { unitsOf } from './search.ts';
import type { Food } from './db';

// Ideas for "what can I still eat?" beyond the usual foods: ready or quick to make, each a normal serving of a MoH
// database food. High in protein first (what's mostly missing in the evening), then light things for when it isn't.
export const IDEAS: { id: string; qty: number; unit: string }[] = [
  { id: 'moh-1360', qty: 1, unit: 'קופסה' }, // tuna in water
  { id: 'moh-825', qty: 1, unit: 'יחידה בינונית' }, // chicken breast, pan-seared without oil
  { id: 'moh-8260', qty: 1, unit: 'מנה בינונית' }, // baked tilapia
  { id: 'moh-1298', qty: 1, unit: 'פרוסה דקה' }, // baked salmon
  { id: 'moh-503', qty: 0.5, unit: 'גביע' }, // cottage cheese
  { id: 'moh-9707', qty: 1, unit: 'גביע' }, // protein yogurt
  { id: 'moh-1564', qty: 2, unit: 'יחידה' }, // hard-boiled eggs
  { id: 'moh-8442', qty: 4, unit: 'פרוסה' }, // turkey pastrami
  { id: 'moh-10141', qty: 3, unit: 'פרוסה בינונית' }, // firm tofu
  { id: 'moh-8221', qty: 0.5, unit: 'כוס' }, // edamame
  { id: 'moh-3201', qty: 1, unit: 'יחידה בינונית' }, // apple
  { id: 'moh-3339', qty: 1, unit: 'כוס' }, // strawberries
  { id: 'moh-3626', qty: 1, unit: 'יחידה גדולה' }, // carrot
  { id: 'moh-2590', qty: 3, unit: 'כוס' }, // air-popped popcorn
  { id: 'moh-1815', qty: 10, unit: 'יחידה' }, // almonds
];

// The ideas as foods with their serving, without hidden foods and what `skip` says (the usual foods, shown on their own).
export const ideasOf = (foods: Food[], skip: (id: string) => boolean) => IDEAS.flatMap(({ id, qty, unit }) => {
  const f = skip(id) ? undefined : foods.find((x) => x.id === id && !x.hidden);
  const u = f && unitsOf(f).find((x) => x.n === unit);
  return f && u ? [{ f, qty, unit: u }] : [];
});
