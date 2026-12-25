// The unit words the app's parser and food database understand.
export const UNITS = ['גרם', 'כף', 'כפית', 'כוס', 'ספל', 'יחידה', 'פרוסה', 'גביע', 'מנה', 'חופן', 'עלה'] as const;

type Amount = { qty?: unknown; unit?: unknown; grams?: unknown; parts?: unknown };
// The SDK only hints the list to the model (its schema has no enum), so an answer can bring another unit ("מ״ל" of milk),
// and the whole answer was then refused.
// Such an item keeps its weight instead: 200 מ״ל that weigh 206 g are 206 גרם. An amount of 0 (it wasn't there) stays 0.
function knownUnit(i: Amount): Amount {
  const parts = Array.isArray(i.parts) ? { parts: i.parts.map(knownUnit) } : {};
  const known = (UNITS as readonly unknown[]).includes(i.unit);
  return { ...i, ...parts, ...(!known && { unit: 'גרם', qty: i.qty === 0 ? 0 : i.grams }) };
}
export const knownUnits = <T extends { items?: unknown }>(answer: T): T => (Array.isArray(answer.items) ? { ...answer, items: answer.items.map(knownUnit) } : answer);
