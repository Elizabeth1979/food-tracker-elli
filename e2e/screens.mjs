// Screen test: the main flows, clicked through like on a phone, in test mode (no sign-in, sample photo answer).
// Run: npm run test:screens. Starts `vite --mode demo` itself. Needs a Chromium: Playwright's
// (`npx playwright install chromium`) or one named by CHROMIUM_PATH.
// Elements are found the way a person (or a screen reader) finds them: by role and visible or accessible name,
// never by CSS class, so a redesign that keeps behavior keeps this test green.
import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const PORT = 5175;
const URL = `http://localhost:${PORT}/`;
let server, browser, page;
const native = []; // browser confirm/prompt boxes that opened: there should be none
afterEach(() => assert.deepEqual(native.splice(0), [], 'a browser dialog opened instead of the app\'s own'));

before(async () => {
  server = spawn('npx', ['vite', '--mode', 'demo', '--port', String(PORT), '--strictPort'], { stdio: 'ignore', detached: true });
  for (let i = 0; ; i++) {
    try { if ((await fetch(URL)).ok) break; } catch { /* not up yet */ }
    if (i > 60) throw new Error('test-mode server did not start');
    await new Promise((r) => setTimeout(r, 500));
  }
  browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  page = await browser.newPage({ viewport: { width: 400, height: 860 }, hasTouch: true, isMobile: true, locale: 'he-IL' });
  await page.clock.setFixedTime(new Date('2026-10-21T13:00:00')); // lunchtime: the add window starts on lunch
  page.on('dialog', (d) => { native.push(d.message()); void d.dismiss(); }); // the app asks in its own windows
  await page.goto(URL);
});
after(async () => {
  await browser?.close();
  if (server) process.kill(-server.pid);
});

// ---- the vocabulary of the app, by role and name ----
const button = (name, scope = page) => scope.getByRole('button', { name, exact: typeof name === 'string' });
const dialog = () => page.getByRole('dialog');
const asked = (title) => page.getByRole('dialog', { name: title }); // the app's own confirm/prompt, over another window
// Something logged that day in the last half hour asks before it's added again ("כבר רשמת…"); where a test means to
// add it anyway, yes, once `done` (what shows when it's added) or the question shows.
const againIfAsked = async (done) => {
  const q = asked(/^כבר רשמת/);
  await q.or(done).first().waitFor();
  if (await q.count()) await button('הוסף שוב', q).tap();
};
// The ＋ window adds to the meal of the time of day, so a test picks the meal by setting the clock (same day).
const at = (time) => page.clock.setFixedTime(new Date(`2026-10-21T${time}:00`));
const openFoods = async () => { await button(/הגדרות/).tap(); await button(/המזונות והארוחות שלי/).tap(); };
const mealTab = (name) => dialog().getByRole('group', { name: 'ארוחה' }).getByRole('button', { name: new RegExp(name) });
const meal = (label) => page.getByRole('region', { name: label });
const entries = (label) => meal(label).getByRole('button', { name: /^מחק: / }); // one delete button per entry
const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// a food's details window, from its row in the diary (the first food of the meal by default)
const openEntry = async (label, n = 0) => {
  const name = (await entries(label).nth(n).getAttribute('aria-label')).replace(/^מחק: /, '');
  await meal(label).getByRole('button', { name: new RegExp(`^${esc(name)}`) }).first().tap();
  await dialog().waitFor();
};
// the meal's photos, seen in its first food's details (the list itself doesn't show them)
const photoCount = async (label) => {
  if (!(await entries(label).count())) return 0;
  await openEntry(label);
  const n = await dialog().getByRole('button', { name: /^תמונה \d+:/ }).count();
  await button('סגור', dialog()).tap();
  await dialog().waitFor({ state: 'detached' });
  return n;
};
// A photo of a package's label, through the add window's one camera button.
const scanLabel = async (note = 'תווית') => {
  await dialog().getByLabel('צילום', { exact: true }).setInputFiles({ name: 'label.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(await sampleJpeg(), 'base64') });
  await dialog().getByRole('textbox', { name: /^הערה/ }).fill(note);
  await button('זהה מזונות', dialog()).tap();
  await dialog().getByRole('status').filter({ hasText: 'נקרא מהתווית' }).waitFor();
};
const openAdd = async () => { await button(/הוספה$/).tap(); await dialog().waitFor(); };
// The day's vitamins and minerals, folded under one summary; `vitamin(name)` reads a row's amount (opens it if needed).
const vitamins = () => page.getByRole('group', { name: 'ויטמינים ומינרלים שצרכת היום' });
const vitaminRows = async () => {
  if (!(await vitamins().evaluate((d) => d.open))) await vitamins().getByText('ויטמינים ומינרלים שצרכת היום').tap();
  return (await vitamins().innerText()).replace(/\s+/g, ' ');
};
const vitamin = async (name) => Number((await vitaminRows()).match(new RegExp(`${name}(?: ✓ הושג| מעל היעד)? ([\\d.]+) /`))[1]);
// The on-screen keyboard (about half a phone screen). Headless Chromium has none, so the page shrinks to what's left
// above it, which is what Android does once the page asks for it (interactive-widget=resizes-content); otherwise
// the keyboard just covers the bottom and nothing moves.
const keyboardOpen = async (check) => {
  const full = page.viewportSize();
  const meta = await page.locator('meta[name=viewport]').getAttribute('content');
  assert.match(meta, /interactive-widget=resizes-content/, 'the page asks to shrink above the keyboard, not under it');
  await page.setViewportSize({ ...full, height: 470 });
  try { await check(); } finally { await page.setViewportSize(full); }
};
const sampleJpeg = () => page.evaluate(() => { const c = document.createElement('canvas'); c.width = c.height = 64; return c.toDataURL('image/jpeg').split(',')[1]; });

test('one ＋ opens the add window, with no meal to choose', async () => {
  await openAdd();
  assert.equal(await dialog().getByRole('group', { name: 'ארוחה' }).count(), 0);
});

// The owner: typed letters didn't show for a long time while the search ran. On a phone-speed CPU, each shows at once.
test('typing in the search shows each letter at once, even on a slow phone', async () => {
  const box = dialog().getByRole('searchbox', { name: 'חיפוש' });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
  await box.focus();
  const waits = [];
  for (const ch of 'שני') {
    const t = Date.now();
    await page.keyboard.insertText(ch);
    await page.waitForFunction(([el, n]) => el.value.length === n, [await box.elementHandle(), waits.length + 1]);
    waits.push(Date.now() - t);
  }
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  await cdp.detach();
  console.log('letter waits (ms):', waits.join(', '));
  assert.ok(Math.max(...waits) < 500, `letters took ${waits.join(', ')} ms`);
  await box.fill('');
});

test('search, pick an amount, add; a fruit counts toward vitamin C', async () => {
  await dialog().getByRole('searchbox', { name: 'חיפוש' }).fill('ענבים');
  // the owner's ask: a result's calories on the name's line, like the usual foods, not under it
  const hit = button(/^ענבים/, dialog()).first();
  const [name, kcal] = await Promise.all([hit.getByText(/^ענבים/).boundingBox(), hit.getByText(/^\d+ קק״ל$/).boundingBox()]);
  assert.ok(Math.abs(kcal.y + kcal.height / 2 - (name.y + name.height / 2)) < name.height / 2, 'calories level with the name');
  await dialog().getByText(/״שלי״ = .* השאר: משרד הבריאות/).waitFor(); // the owner asked which results are hers
  await keyboardOpen(async () => { // the owner's bug: results scrolled under "סיום" and a cut-off row peeked out below it
    const [done, sheet] = await Promise.all([button('סיום', dialog()).boundingBox(), dialog().boundingBox()]);
    const under = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('button')?.textContent ?? '',
      [done.x + done.width / 2, (done.y + done.height + sheet.y + sheet.height) / 2]);
    assert.doesNotMatch(under, /ענבים/, 'no result shows below "סיום"');
  });
  await hit.tap();
  // and once picked, the amount's calories sit on the name's line too, above the amount box
  const [title, total] = await Promise.all([dialog().getByRole('heading', { name: /^ענבים/ }).boundingBox(), dialog().getByText(/^\d+ קק״ל$/).boundingBox()]);
  assert.ok(Math.abs(total.y + total.height / 2 - (title.y + title.height / 2)) < title.height / 2, 'the amount\'s calories level with the name');
  await keyboardOpen(async () => { // the owner's bug: the amount's keyboard hid "הוסף" until it was closed
    const box = await button('הוסף', dialog()).boundingBox();
    assert.ok(box.y + box.height <= page.viewportSize().height, '"הוסף" shows above the keyboard');
  });
  await button('הוסף', dialog()).tap();
  await button(/^סיום · נוספו 1/, dialog()).tap();
  await dialog().waitFor({ state: 'detached' });
  assert.equal(await entries('ארוחת צהריים').count(), 1); // lunchtime: filed under lunch
  assert.equal(await button('בחירה לשמירה כארוחה', meal('ארוחת צהריים')).count(), 0); // one food isn't a saved meal: it's one tap in "הרגילים שלך"
  assert.ok((await vitamin('ויטמין C')) > 0, 'the grapes, the day\'s only food, give vitamin C (MoH data)');
  await vitamins().getByText('ויטמינים ומינרלים שצרכת היום').tap();
});

test('in the evening, a photo goes to the review list', async () => {
  await at('19:00');
  await openAdd();
  // any real image will do: test mode answers every photo with the same sample meal
  assert.ok(await dialog().getByLabel('צילום', { exact: true }).count()); // the camera has its own button
  // the gallery picks several photos at once; one is taken back
  const jpeg = Buffer.from(await sampleJpeg(), 'base64');
  await dialog().getByLabel('מהגלריה').setInputFiles([{ name: 'meal.jpg', mimeType: 'image/jpeg', buffer: jpeg }, { name: 'drink.jpg', mimeType: 'image/jpeg', buffer: jpeg }]);
  const picked = dialog().getByRole('list', { name: 'התמונות שנבחרו' }).getByRole('img');
  assert.equal(await picked.count(), 2);
  await button('הסר תמונה 2', dialog()).tap();
  assert.equal(await picked.count(), 1);
  // the photo waits for an optional note (what a photo can't tell), then it's read
  await dialog().getByRole('textbox', { name: /^הערה/ }).fill('גבינה בולגרית מגורדת');
  await button('זהה מזונות', dialog()).tap();
  // while it's being read: a visible status, and no buttons to press (the owner found them confusing)
  await dialog().getByRole('status').filter({ hasText: 'מזהה מזונות בתמונה' }).waitFor();
  // the note stays in view, not the empty box's example
  assert.equal(await dialog().getByRole('textbox', { name: /^מה אכלת/ }).inputValue(), 'גבינה בולגרית מגורדת');
  assert.equal(await button('המשך לבדיקה', dialog()).count(), 0);
  assert.equal(await button(/זיהוי חכם/, dialog()).count(), 0);
  await dialog().getByRole('combobox', { name: 'מזון' }).first().waitFor();
});

test('add what the photo missed, then add all to the chosen meal', async () => {
  // a fat the photo can only guess is offered, not added: it isn't in the list until tapped (the owner's bread got butter she never had)
  const oil = dialog().getByText(/^ניחוש: אולי היה גם שמן זית/);
  assert.equal(await oil.count(), 1);
  const addAll = dialog().getByRole('button', { name: /^הוסף \(\d+\)$/ });
  const before = await addAll.innerText();
  await button('הוסף: שמן זית, 1 כף', dialog()).tap();
  await dialog().getByText(/^ניחוש שהוספתם/).waitFor();
  assert.notEqual(await addAll.innerText(), before, 'adding the guessed oil counts it');
  // the guide's article on it opens over the list; back closes only the article
  await button('למה תמונה מפספסת שמן?', dialog()).tap();
  const why = page.getByRole('dialog', { name: 'למה תמונה מפספסת קלוריות' });
  await why.waitFor();
  await page.keyboard.press('Escape');
  await why.waitFor({ state: 'detached' });
  assert.equal(await dialog().getByText(/^ניחוש שהוספתם/).count(), 1);
  // this meal had none, so it's removed
  await button('הסר: שמן זית, 1 כף', dialog()).tap();
  assert.equal(await dialog().getByText(/^ניחוש/).count(), 0);
  assert.equal(await addAll.innerText(), before);
  const foods = dialog().getByRole('combobox', { name: 'מזון' });
  const rows = await foods.count();
  // the photo got a food wrong and the matches don't have it: search the whole database instead
  await foods.first().selectOption('?');
  await dialog().getByRole('searchbox', { name: 'חיפוש מזון אחר' }).fill('גבינה בולגרית');
  await dialog().getByRole('button', { name: /^גבינה בולגרית/ }).first().tap();
  assert.match(await foods.first().evaluate((s) => s.selectedOptions[0].text), /^גבינה בולגרית/);
  await dialog().getByRole('textbox', { name: 'הוספת מזון לרשימה' }).fill('פיתה');
  await button('הוסף', dialog()).tap();
  assert.equal(await foods.count(), rows + 1);
  assert.match(await foods.last().evaluate((s) => s.selectedOptions[0].text), /^פיתה, פיתה ביס/);
  // a size the database doesn't list: added on the spot, and kept on the food (the other pita row has it too)
  await dialog().getByRole('textbox', { name: 'הוספת מזון לרשימה' }).fill('פיתה');
  await button('הוסף', dialog()).tap();
  const units = dialog().getByRole('combobox', { name: 'יחידה' });
  await units.last().selectOption('+');
  // a known size fills its usual grams (the owner didn't know what a spoon of her labneh weighs); a new name clears them
  await dialog().getByRole('textbox', { name: 'שם היחידה' }).fill('כפית');
  await dialog().getByRole('status').filter({ hasText: 'כפית = 5 ג׳' }).waitFor();
  assert.equal(await dialog().getByRole('spinbutton', { name: 'שוקלות יחד (גרם)' }).inputValue(), '5');
  await dialog().getByRole('textbox', { name: 'שם היחידה' }).fill('פיתה ענקית');
  await dialog().getByRole('status').filter({ hasText: 'כפית = 5 ג׳' }).waitFor({ state: 'detached' });
  assert.equal(await dialog().getByRole('spinbutton', { name: 'שוקלות יחד (גרם)' }).inputValue(), '');
  await dialog().getByRole('spinbutton', { name: 'שוקלות יחד (גרם)' }).fill('150');
  await button('שמור', dialog()).tap();
  await page.waitForFunction(() => [...document.querySelectorAll('select[aria-label="יחידה"]')].at(-1).selectedOptions[0].text === 'פיתה ענקית (150 ג׳)');
  assert.equal(await dialog().getByRole('spinbutton', { name: 'כמות' }).last().inputValue(), '1');
  const pitaUnits = await units.nth(-2).evaluate((s) => [...s.options].map((o) => o.text));
  assert.ok(pitaUnits.includes('פיתה ענקית (150 ג׳)'), `${pitaUnits}`);
  await button('הסר: פיתה', dialog()).last().tap();
  // typing shows matching foods to pick from, keeping the amount typed
  await dialog().getByRole('textbox', { name: 'הוספת מזון לרשימה' }).fill('2 עגבני');
  await button('עגבניה, טריה', dialog()).tap();
  assert.equal(await foods.count(), rows + 2);
  assert.equal(await foods.last().evaluate((s) => s.selectedOptions[0].text), 'עגבניה, טריה');
  assert.equal(await dialog().getByRole('spinbutton', { name: 'כמות' }).last().inputValue(), '2');
  assert.equal(await dialog().getByRole('textbox', { name: 'הוספת מזון לרשימה' }).inputValue(), '');
  await button('הסר: 2 עגבני', dialog()).tap();
  await button(`הוסף (${rows + 1})`, dialog()).tap();
  await at('13:00'); // back to lunchtime, when the diary shows every meal unfolded
  await button(/^סיום/, dialog()).tap();
  await dialog().waitFor({ state: 'detached' });
});

test('a restaurant dish the search doesn\'t know: a question, then its ingredients, logged as the dish', async () => {
  await at('22:00'); // snack time: a meal no other test uses
  await openAdd();
  await dialog().getByRole('searchbox', { name: 'חיפוש' }).fill('מרק תירס');
  await button('זיהוי חכם: ״מרק תירס״', dialog()).tap();
  // words alone: a line saying it's being read, not the big photo frame (the owner thought it wanted a photo)
  const reading = dialog().getByRole('status').filter({ hasText: 'מזהה את המנה…' });
  assert.ok((await reading.boundingBox()).height < 60);
  // where the answer changes the calories a lot, the AI asks first: one tap, pressed until tapped again
  const how = dialog().getByRole('group', { name: 'איך היה המרק?' });
  await how.waitFor();
  await button('סמיך ושמנתי', how).tap();
  assert.equal(await button('סמיך ושמנתי', how).getAttribute('aria-pressed'), 'true');
  assert.equal(await button('צלול', how).getAttribute('aria-pressed'), 'false');
  await button('המשך', dialog()).tap();
  // no database food is that soup, so it comes back as its ingredients, each matched and editable
  await dialog().getByText('״מרק תירס״ לא נמצא במאגר, אז פירקנו אותו למרכיבים. אפשר לתקן כל אחד; ביומן הוא יופיע בשורה אחת בשמו.').waitFor();
  const foods = dialog().getByRole('combobox', { name: 'מזון' });
  assert.equal(await foods.count(), 3);
  assert.match(await foods.first().evaluate((s) => s.selectedOptions[0].text), /^תירס/);
  const kcal = parseInt(await dialog().getByText(/^\d+ קק״ל$/).last().innerText()); // the list's total
  // the owner's ask: the ingredients go in as one line under the dish's name, their calories added up
  await button('הוסף (1)', dialog()).tap();
  await button(/^סיום/, dialog()).tap();
  await dialog().waitFor({ state: 'detached' });
  await at('13:00');
  const soup = button('מחק: מרק תירס', meal('נשנושים ואחר'));
  assert.equal(await entries('נשנושים ואחר').count(), 1);
  assert.match(await meal('נשנושים ואחר').innerText(), new RegExp(`מרק תירס[\\s\\S]*${kcal}`));
  // the owner's ask: the diary's edit window shows the ingredients too. They're kept with the entry (so still there
  // after a reload), follow the amount as it's typed, and stay with the dish when it's changed
  await page.reload();
  const parts = async () => [...(await dialog().innerText()).matchAll(/: ([\d.]+) ג׳, (\d+) קק״ל/g)].map((m) => [Number(m[1]), Number(m[2])]);
  const amount = dialog().getByRole('spinbutton').first();
  await openEntry('נשנושים ואחר');
  const first = await parts();
  assert.equal(first.length, 3);
  assert.equal(first.reduce((t, [, k]) => t + k, 0), kcal);
  const doubled = first.map(([g]) => g * 2);
  await amount.fill(String(Number(await amount.inputValue()) * 2));
  assert.deepEqual((await parts()).map(([g]) => g), doubled);
  await button('שמור', dialog()).tap();
  await dialog().waitFor({ state: 'detached' });
  await openEntry('נשנושים ואחר');
  assert.deepEqual((await parts()).map(([g]) => g), doubled);
  await button('סגור', dialog()).tap();
  await dialog().waitFor({ state: 'detached' });
  await soup.tap(); // gone again, so the later tests' days are as before
  await page.waitForFunction(() => !document.querySelector('[aria-label="מחק: מרק תירס"]'));
});

test('a name that means two dishes asks which, and the answer decides it; a typed salad asks about its oil', async () => {
  await at('22:00');
  await openAdd();
  const smart = async (q) => {
    await dialog().getByRole('searchbox', { name: 'חיפוש' }).fill(q);
    await button(`זיהוי חכם: ״${q}״`, dialog()).tap();
  };
  await smart('סלט עוף');
  const which = dialog().getByRole('group', { name: 'איזה סלט עוף?' });
  await button('סלט ירוק עם עוף', which).tap();
  await button('המשך', dialog()).tap();
  // the green one's ingredients, not the deli one's (chicken and mayo), marked as the AI's estimate
  await dialog().getByText(/הערכת AI.*״סלט עוף״ לא נמצא במאגר/).waitFor();
  const foods = dialog().getByRole('combobox', { name: 'מזון' });
  assert.match(await foods.first().evaluate((s) => s.selectedOptions[0].text), /^חסה/);
  await button(/^הוסף \(1\)/, dialog()).tap();
  await dialog().getByRole('searchbox', { name: 'חיפוש' }).waitFor(); // back on the list, for the next one
  await smart('סלט ירקות');
  const oil = dialog().getByRole('group', { name: 'שמן או רוטב על הסלט?' });
  await button('בלי', oil).tap();
  await button('המשך', dialog()).tap();
  await button(/^הוסף \(1\)/, dialog()).waitFor(); // the guessed oil is gone: "בלי"
  assert.equal(await foods.count(), 1);
  assert.doesNotMatch(await foods.first().evaluate((s) => s.selectedOptions[0].text), /^שמן/);
  await button(/^הוסף \(1\)/, dialog()).tap();
  await button(/^סיום/, dialog()).tap();
  await dialog().waitFor({ state: 'detached' });
  await at('13:00');
  assert.match(await meal('נשנושים ואחר').innerText(), /סלט עוף\s*הערכת AI/); // the diary says so too
  for (let n = await entries('נשנושים ואחר').count(); n > 0; n--) { // gone again, so the later tests' days are as before
    await entries('נשנושים ואחר').first().tap();
    await page.waitForFunction((n) => document.querySelectorAll('[aria-label="נשנושים ואחר"] [aria-label^="מחק: "]').length === n - 1, n);
  }
});

// A stand-in for the browser's speech recognition: headless Chromium has no microphone. Like Android's, it stops by
// itself after each thing said; `said` are those, one per listen, and then there's only quiet.
const speak = (...said) => page.evaluate((said) => {
  window.SpeechRecognition = class {
    start() {
      setTimeout(() => this.onstart(), 200);
      setTimeout(() => {
        const words = said.shift();
        if (words) this.onresult({ results: [[{ transcript: words }]] }); else this.onerror({ error: 'no-speech' });
        this.onend();
      }, 700);
    }
    stop() { this.onend(); }
    abort() {}
  };
}, said);
const finishTalking = () => button('סיימתי, לרשום ביומן', dialog()).tap();

// The owner, on ADHD: no searching, no photos, no measuring. Say it, and it's in the diary.
test('say what you ate, tap once, and it\'s logged, with no questions and no list to check', async () => {
  const snacks = 'נשנושים ואחר';
  const tell = async (...said) => { await speak(...said); await button('מה אכלתי').tap(); };
  await at('22:00');
  const before = await entries(snacks).count();
  await tell('אכלתי', 'סלט ירקות');
  // it listens as it opens, and shows it: the owner heard nothing back and saw no sign that anyone was listening
  const moving = () => dialog().getByRole('status').evaluate((s) => s.getAnimations({ subtree: true }).length > 0);
  await dialog().getByRole('status').filter({ hasText: 'מפעיל את המיקרופון' }).waitFor();
  assert.equal(await moving(), false, 'no sign of listening before the microphone is on');
  await dialog().getByRole('status').filter({ hasText: 'מקשיב' }).waitFor();
  assert.equal(await moving(), true, 'the microphone moves while it listens');
  // the owner's bug: stopping to remember what was eaten sent the half sentence off. A pause keeps listening, and
  // nothing is logged until "סיימתי"
  const box = dialog().getByRole('textbox', { name: 'מה אכלתי' });
  await page.waitForFunction(() => document.querySelector('dialog textarea')?.value === 'אכלתי סלט ירקות');
  await page.waitForTimeout(2000); // quiet, over more than one restart
  assert.equal(await box.inputValue(), 'אכלתי סלט ירקות');
  await dialog().getByRole('status').filter({ hasText: 'מקשיב' }).waitFor();
  assert.equal(await entries(snacks).count(), before);
  await finishTalking();
  await dialog().getByRole('status').filter({ hasText: 'נרשם ביומן' }).waitFor();
  assert.equal(await entries(snacks).count(), before + 1);
  // the oil nobody mentioned isn't logged, only offered
  await dialog().getByRole('button', { name: /^שמן זית/ }).tap();
  await page.waitForFunction((n) => document.querySelectorAll('[aria-label="נשנושים ואחר"] [aria-label^="מחק: "]').length === n, before + 2);
  // the owner's bug: the amounts couldn't be changed here. A tap on a food opens the diary's window, over this one
  const salad = dialog().getByRole('button', { name: /^שינוי כמות: סלט ירקות/ });
  await salad.tap();
  const amount = page.getByRole('dialog', { name: /^סלט ירקות/ });
  await amount.getByRole('spinbutton').first().fill('7');
  await button('שמור', amount).tap();
  await amount.waitFor({ state: 'detached' });
  await salad.filter({ hasText: /(^|\D)7 / }).waitFor();
  assert.equal(await entries(snacks).count(), before + 2);
  // the same again: it asks, and "no" says what happened instead of just going back
  await speak('סלט ירקות');
  await button('אכלתי עוד משהו', dialog()).tap();
  await page.waitForFunction(() => document.querySelector('dialog textarea')?.value === 'סלט ירקות');
  await finishTalking();
  await button('ביטול', asked(/^כבר רשמת/)).tap();
  await dialog().getByRole('status').filter({ hasText: 'לא נרשם שוב' }).waitFor();
  assert.equal(await entries(snacks).count(), before + 2);
  // something else, said next; what was logged can be taken out right there
  await speak('מרק תירס');
  await box.fill('');
  await button('לדבר', dialog()).tap();
  await page.waitForFunction(() => document.querySelector('dialog textarea')?.value === 'מרק תירס');
  await finishTalking();
  const soup = button('הסר: מרק תירס', dialog());
  await soup.waitFor();
  assert.equal(await entries(snacks).count(), before + 3);
  // the owner couldn't tell where a dish's calories come from: its ingredients show under it, adding up to its
  // calories, and follow a changed amount
  const soupLine = dialog().getByRole('listitem').filter({ hasText: 'מרק תירס' });
  const ingredients = async () => [...(await soupLine.innerText()).matchAll(/: ([\d.]+) ג׳, (\d+) קק״ל/g)].map((m) => [Number(m[1]), Number(m[2])]);
  const total = async () => Number(await soupLine.locator('b').innerText().then((t) => t.match(/\d+/)[0]));
  const parts = await ingredients();
  assert.equal(parts.length, 3);
  const grams = parts.reduce((s, [g]) => s + g, 0);
  assert.equal(parts.reduce((s, [, k]) => s + k, 0), await total());
  await dialog().getByRole('button', { name: /^שינוי כמות: מרק תירס/ }).tap();
  const soupAmount = page.getByRole('dialog', { name: 'מרק תירס' });
  await soupAmount.getByRole('spinbutton').first().fill(String(grams * 2));
  await button('שמור', soupAmount).tap();
  await soupAmount.waitFor({ state: 'detached' });
  await soupLine.filter({ hasText: `${grams * 2} ג׳` }).waitFor();
  assert.deepEqual((await ingredients()).map(([g]) => g), parts.map(([g]) => g * 2));
  await soup.tap();
  await soup.waitFor({ state: 'detached' });
  assert.equal(await entries(snacks).count(), before + 2);
  for (const b of [1, 0]) { await dialog().getByRole('button', { name: /^הסר: / }).nth(b).tap(); await page.waitForFunction((n) => document.querySelectorAll('[aria-label="נשנושים ואחר"] [aria-label^="מחק: "]').length === n, before + b); }
  await button('סיום', dialog()).tap();
  await dialog().waitFor({ state: 'detached' });
  // nothing heard: it says so, and typing does the same job
  await tell();
  await finishTalking();
  await dialog().getByRole('alert').filter({ hasText: 'לא שמעתי' }).waitFor();
  await dialog().getByRole('textbox', { name: 'מה אכלתי' }).fill('מרק תירס');
  await button('לרשום ביומן', dialog()).tap();
  await soup.tap();
  await soup.waitFor({ state: 'detached' });
  await button('סיום', dialog()).tap();
  await dialog().waitFor({ state: 'detached' });
  assert.equal(await entries(snacks).count(), before);
  await at('13:00');
});

test('the owner\'s spaghetti bolognese: plain spaghetti, and no olive oil guess when the sauce has it', async () => {
  await openAdd();
  await dialog().getByRole('searchbox', { name: 'חיפוש' }).fill('ספגטי בולונז');
  await button('זיהוי חכם: ״ספגטי בולונז״', dialog()).tap();
  const foods = dialog().getByRole('combobox', { name: 'מזון' });
  await foods.first().waitFor();
  assert.match(await foods.first().evaluate((s) => s.selectedOptions[0].text), /^אטריות\/פסטה, חיטה, מבושלות/); // not whole wheat
  assert.match(await foods.nth(1).evaluate((s) => s.selectedOptions[0].text), /^רוטב בולונז עם שמן/);
  assert.equal(await dialog().getByText(/^ניחוש/).count(), 0, 'the sauce already has oil');
  // a sauce without oil in its name brings the guess back
  await foods.nth(1).selectOption({ label: 'חיפוש מזון אחר…' });
  await dialog().getByRole('searchbox', { name: 'חיפוש מזון אחר' }).fill('רסק עגבניות');
  await dialog().getByRole('button', { name: /^רסק עגבניות/ }).first().tap();
  await dialog().getByText(/^ניחוש: אולי היה גם שמן זית/).waitFor();
  await button('סגור', dialog()).tap();
  await dialog().waitFor({ state: 'detached' });
});

test('the same food again within half an hour asks first; no keeps it out, yes adds it', async () => {
  const before = await entries('ארוחת צהריים').count();
  await openAdd();
  await dialog().getByRole('searchbox', { name: 'חיפוש' }).fill('ענבים'); // logged at lunch, a moment ago
  await button(/^ענבים/, dialog()).first().tap();
  await button('הוסף', dialog()).tap();
  const again = asked(/^כבר רשמת ״ענבים״ הרגע/);
  await again.getByText('להוסיף שוב?').waitFor();
  await button('ביטול', again).tap();
  await again.waitFor({ state: 'detached' });
  await button('הוסף', dialog()).tap(); // still on the amount: change your mind
  await button('הוסף שוב', asked(/^כבר רשמת/)).tap();
  await button(/^סיום · נוספו 1/, dialog()).tap();
  await dialog().waitFor({ state: 'detached' });
  assert.equal(await entries('ארוחת צהריים').count(), before + 1);
  await button(/^מחק: ענבים/, meal('ארוחת צהריים')).last().tap();
  await page.waitForFunction((n) => document.querySelectorAll('[aria-label="ארוחת צהריים"] [aria-label^="מחק: "]').length === n, before);
});

test('the meal photo is kept with the meal, in its foods\' details; a backup carries it; delete, then restore it', async () => {
  // the owner: the photo crowded the diary list and sat by no food; it's in each food's details instead
  assert.equal(await meal('ארוחת ערב').getByRole('button', { name: /^תמונה / }).count(), 0);
  const photo = button('תמונה 1: ארוחת ערב', dialog());
  await openEntry('ארוחת ערב', 1);
  await photo.tap();
  const viewer = page.getByRole('dialog', { name: 'תמונה: ארוחת ערב' });
  assert.ok(await viewer.getByRole('img', { name: 'הארוחה שצולמה' }).isVisible());
  await button('סגור', viewer).tap();
  await viewer.waitFor({ state: 'detached' });
  await button('סגור', dialog()).tap();
  await dialog().waitFor({ state: 'detached' });
  // the backup file holds the photo itself
  await button(/הגדרות/).tap();
  const [download] = await Promise.all([page.waitForEvent('download'), button('הורדת גיבוי').tap()]);
  const backup = await readFile(await download.path());
  const { Photo } = JSON.parse(backup.toString());
  assert.equal(Photo.length, 1);
  assert.match(Photo[0].path, /^\d{4}-\d\d-\d\d\/dinner\..+\.jpg$/);
  assert.ok(Photo[0].jpeg.length > 100);
  // delete it, and restoring the backup brings it back
  await button('יומן').tap();
  await openEntry('ארוחת ערב');
  await photo.tap();
  // the app asks in its own window, not the browser's; cancel keeps it
  await button('מחק תמונה', viewer).tap();
  await button('ביטול', asked('למחוק את התמונה?')).tap();
  await asked('למחוק את התמונה?').waitFor({ state: 'detached' });
  assert.ok(await page.getByRole('img', { name: 'הארוחה שצולמה' }).isVisible());
  await button('מחק תמונה', viewer).tap();
  await button('מחק תמונה', asked('למחוק את התמונה?')).tap();
  await viewer.waitFor({ state: 'detached' });
  assert.equal(await photo.count(), 0); // gone from the food's details too
  await button('סגור', dialog()).tap();
  await dialog().waitFor({ state: 'detached' });
  await button(/הגדרות/).tap();
  await page.getByLabel('שחזור מגיבוי').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: backup });
  await Promise.all([page.waitForEvent('load'), button('שחזור', asked(/^השחזור יחליף/)).tap()]);
  await button('יומן').tap();
  await entries('ארוחת ערב').first().waitFor();
  assert.equal(await photoCount('ארוחת ערב'), 1);
});

test('the diary shows them under the right meals, with a total', async () => {
  assert.equal(await entries('ארוחת צהריים').count(), 1);
  assert.equal(await entries('ארוחת ערב').count(), 5); // 4 from the sample photo + the pita
  assert.ok(await page.getByText(/^נצרכו/).isVisible());
  assert.doesNotMatch(await page.getByText(/^נצרכו/).locator('..').innerText(), /נצרכו\s*0\b/);
  // the two daily goals: protein a minimum to reach, carbs a limit to stay under; fat is left to Reports
  const summary = page.getByRole('region', { name: 'סיכום היום' });
  // not tailored yet: the nutrition-label defaults, marked as general, with a way to tailor them
  assert.match(await summary.innerText(), /חלבון[\s\S]*\/ לפחות 50 ג׳[\s\S]*פחמימות[\s\S]*\/ עד 275 ג׳/);
  assert.ok(await summary.getByText(/^יעדים כלליים/).isVisible());
  assert.match(await summary.innerText(), /פחמימות[\s\S]*שומן[\s\S]*\/ 78 ג׳/); // fat last, for reference
  // where the goals come from, with the guidance tables
  await page.getByText('איך נקבעו היעדים?').tap();
  assert.equal(await summary.getByRole('table').count(), 2);
  await button('עוד על פחמימות וקטו', summary).tap(); // the guide's article, from where the question comes up
  const carbs = page.getByRole('dialog', { name: 'פחמימות: 130 גרם, דל פחמימות וקטו' });
  await carbs.waitFor();
  await page.keyboard.press('Escape');
  await carbs.waitFor({ state: 'detached' });
  await page.getByText('איך נקבעו היעדים?').tap();
});

test('tap an entry to change its amount and meal', async () => {
  await button(/^ענבים/, meal('ארוחת צהריים')).tap();
  await dialog().waitFor();
  await mealTab('ערב').tap();
  await dialog().getByRole('spinbutton').first().fill('20');
  await button('שמור', dialog()).tap();
  await dialog().waitFor({ state: 'detached' });
  assert.equal(await entries('ארוחת צהריים').count(), 0);
  assert.equal(await entries('ארוחת ערב').count(), 6);
  assert.equal(await button(/^ענבים/, meal('ארוחת ערב')).filter({ hasText: /\b20 / }).count(), 1); // the photo had grapes too
});

test('delete an entry, then undo', async () => {
  await entries('ארוחת ערב').first().tap();
  assert.equal(await entries('ארוחת ערב').count(), 5);
  await button('בטל').tap();
  await page.waitForFunction(() => document.querySelectorAll('[aria-label^="מחק: "]').length === 6);
});

test('save a meal from the foods you pick, then add it again in one tap', async () => {
  const dinner = meal('ארוחת ערב');
  const picks = dinner.locator('button[aria-pressed]'); // while picking, each food is a toggle button
  const choose = button('בחירה לשמירה כארוחה', dinner);
  const focused = () => page.evaluate(() => ({ pressed: document.activeElement?.getAttribute('aria-pressed'), text: document.activeElement?.textContent }));
  await choose.tap();
  assert.equal(await entries('ארוחת ערב').count(), 0); // picking, not deleting
  assert.equal(await picks.count(), 6);
  assert.equal((await focused()).pressed, 'false'); // focus moves to the first food
  await picks.first().tap();
  assert.equal(await picks.first().getAttribute('aria-pressed'), 'true');
  assert.ok(await button('שמור כארוחה (1)', dinner).isDisabled()); // one food isn't a saved meal: it's one tap in "הרגילים שלך"
  await button('ביטול', dinner).tap();
  assert.equal(await entries('ארוחת ערב').count(), 6);
  assert.equal((await focused()).text, 'בחירה לשמירה כארוחה'); // and back to where it started
  await choose.tap();
  assert.equal(await dinner.locator('button[aria-pressed="true"]').count(), 0); // a fresh pick each time
  for (let i = 0; i < 6; i++) await picks.nth(i).tap();
  await button('שמור כארוחה (6)', dinner).tap();
  await asked('שמירה כארוחה').getByRole('textbox', { name: 'שם הארוחה' }).fill('ערב קבוע');
  await button('שמור', asked('שמירה כארוחה')).tap();
  await page.getByText('"ערב קבוע" נשמרה').waitFor();
  // six foods logged once, just now, at breakfast: the newest (the saved meal heading the list once it's had twice: below)
  await at('08:00');
  await openAdd();
  await button('כתיבה', dialog()).tap();
  await dialog().getByRole('textbox', { name: /^מה אכלת/ }).fill('מלפפון, עגבניה, גזר, תפוח, בננה, חסה');
  await button('המשך לבדיקה', dialog()).tap();
  await button(/^הוסף \(6\)/, dialog()).tap();
  await button(/^סיום/, dialog()).tap();
  await dialog().waitFor({ state: 'detached' });
  await at('22:00');
  await openAdd();
  // one list of foods and saved meals
  const usual = dialog().getByRole('region', { name: 'הרגילים שלך' });
  const rows = usual.getByRole('button', { name: /^הוסף: |\(ארוחה שמורה\)/ }); // a food's ＋, or a saved meal
  await button(/^ערב קבוע \(ארוחה שמורה\)/, usual).waitFor(); // the month loads after opening
  // 10 shown, the rest behind "עוד"; the saved meal is among them, marked as one
  assert.equal(await rows.count(), 10);
  await button(/^עוד \d/, usual).tap();
  assert.ok(await rows.count() > 10);
  assert.equal(await dialog().getByRole('region', { name: 'ארוחות שמורות' }).count(), 0);
  await button(/^ערב קבוע \(ארוחה שמורה\)/, usual).tap();
  await button(/^סיום · נוספו 6/, dialog()).tap();
  await dialog().waitFor({ state: 'detached' });
  assert.equal(await entries('נשנושים ואחר').count(), 6);
  await at('13:00');
});

test('a usual food: ＋ adds last time\'s amount; its name opens the amount picker, filled with it', async () => {
  await openAdd();
  const usual = dialog().getByRole('region', { name: 'הרגילים שלך' });
  const grapes = button(/^ענבים/, usual);
  const amount = async () => (await grapes.innerText()).split('\n')[1].split(' ')[0]; // the amount line under the name
  const last = await amount();
  await grapes.tap();
  const qty = dialog().getByRole('spinbutton');
  assert.equal(await qty.inputValue(), last);
  await qty.fill(String(Number(last) * 2));
  await button('הוסף', dialog()).tap();
  await button('הוסף שוב', asked(/^כבר רשמת ״ענבים״/)).tap(); // logged at lunch a moment ago
  const plus = button(/^הוסף: ענבים/, usual);
  assert.equal(await plus.getAttribute('aria-pressed'), 'true'); // back on the list, marked as added
  assert.equal(await amount(), String(Number(last) * 2)); // showing the amount just added
  await plus.tap(); // a second tap takes it back out
  await page.waitForFunction(() => document.querySelector('[aria-label^="הוסף: ענבים"]')?.getAttribute('aria-pressed') === 'false');
  await button('סיום', dialog()).tap();
  await dialog().waitFor({ state: 'detached' });
  assert.equal(await entries('ארוחת צהריים').count(), 0);
});

test('the day\'s quick add: one tap adds the usual amount to the meal of the time of day, בטל takes it back', async () => {
  const quick = page.getByRole('region', { name: 'הוספה מהירה' });
  const first = quick.getByRole('listitem').first().getByRole('button');
  const name = (await first.innerText()).split(/[,\n]/)[0]; // the name's head, as the toast shows it
  const before = await entries('ארוחת צהריים').count();
  await first.tap(); // 13:00: lunch
  await page.getByRole('status').filter({ hasText: `נוסף ״${name}״ לצהריים` }).waitFor();
  assert.ok(await entries('ארוחת צהריים').count() > before);
  await button('בטל', page.getByRole('status').filter({ hasText: 'נוסף' })).tap();
  await page.waitForFunction((n) => document.querySelectorAll('[aria-label="ארוחת צהריים"] [aria-label^="מחק: "]').length === n, before);
  assert.equal(await dialog().count(), 0); // no window: that's the point
  await button('יום קודם').tap();
  assert.equal(await quick.count(), 0); // today only
  await button('יום הבא').tap();
});

test('the quick add is yours to choose: עריכה picks what it offers; nothing picked goes back to the usual ones', async () => {
  const quick = page.getByRole('region', { name: 'הוספה מהירה' });
  const chips = quick.getByRole('listitem');
  const edit = page.getByRole('dialog', { name: 'עריכת הוספה מהירה' });
  const chosen = edit.getByRole('button', { pressed: true });
  const auto = await chips.count();
  await button('עריכת הוספה מהירה', quick).tap();
  // the most logged first, not the newest: the saved meal, had twice, over the six breakfast foods; and it counts as one
  // thing: its foods (grapes twice in it) don't count again on their own, or they'd come first
  await edit.getByRole('button', { name: /^ערב קבוע \(ארוחה שמורה\)/ }).first().waitFor();
  assert.match(await edit.getByRole('button').filter({ hasText: /\d/ }).first().innerText(), /^ערב קבוע/); // a row has its calories
  assert.equal(await chosen.count(), auto); // opens on what it shows now
  while (await chosen.count()) await chosen.first().tap();
  await edit.getByRole('status').filter({ hasText: 'לא נבחר כלום' }).waitFor();
  await button(/^ערב קבוע \(ארוחה שמורה\)/, edit).tap();
  await button('שמירה', edit).tap();
  await edit.waitFor({ state: 'detached' });
  assert.equal(await chips.count(), 1);
  assert.match(await chips.innerText(), /^ערב קבוע/);
  await button('יום קודם').tap(); await button('יום הבא').tap(); // kept
  await chips.first().waitFor();
  assert.equal(await chips.count(), 1);
  // nothing picked: the usual ones again
  await button('עריכת הוספה מהירה', quick).tap();
  await chosen.first().tap();
  await button('שמירה', edit).tap();
  await edit.waitFor({ state: 'detached' });
  for (let i = 0; (await chips.count()) !== auto; i++) { assert.ok(i < 50, 'not back to automatic'); await page.waitForTimeout(100); }
});

test('what fits in what\'s left: today only, the usual things that fit, one tap each', async () => {
  const ask = button(/^מה נכנס ב־\d+ קק״ל\?$/);
  // over the goal (2022 of 2000): nothing to ask; taking out snack foods (the saved meal again) until it asks
  assert.match(await page.getByRole('region', { name: 'סיכום היום' }).innerText(), /חריגה/);
  assert.equal(await ask.count(), 0);
  for (let n = 6; !(await ask.count()); n--) {
    assert.ok(n > 0, 'never asked');
    await entries('נשנושים ואחר').first().tap();
    await page.waitForFunction((n) => document.querySelectorAll('[aria-label^="מחק: "]').length === 12 + n - 1, n);
  }
  const left = Number((await ask.innerText()).match(/\d+/)[0]);
  await ask.tap();
  const fits = dialog().getByRole('region', { name: /^מה נכנס ב־\d+ קק״ל שנותרו$/ });
  const rows = fits.getByRole('button', { name: /^הוסף: |\(ארוחה שמורה\)/ });
  await rows.first().waitFor(); // the month loads after opening
  // each row's calories: the last line of its name button (a food's ＋ is named "הוסף: …" and has no text)
  const kcal = () => fits.getByRole('button').evaluateAll((bs) => bs.filter((b) => !b.getAttribute('aria-label') && b.innerText.includes('\n'))
    .map((b) => Number(b.innerText.trim().split('\n').at(-1))));
  const all = await kcal();
  assert.ok(all.length > 0 && all.length === await rows.count() && all.length <= 9, `${all}`);
  assert.ok(all.every((n) => n > 0 && n <= left), `${all} should all fit in ${left}`);
  assert.ok(await fits.getByRole('heading', { name: /רעיונות$/ }).isVisible()); // beyond the usual foods
  // nothing already eaten today
  const had = await page.evaluate(() => [...document.querySelectorAll('[aria-label^="מחק: "]')].map((b) => b.getAttribute('aria-label').slice(5)));
  for (const name of had) assert.equal(await fits.getByRole('button', { name: `הוסף: ${name}`, exact: true }).count(), 0, name);
  // one tap adds it at the usual amount; what's left drops by it, and the row stays to take it back
  const first = rows.first();
  await first.tap();
  await againIfAsked(fits.getByRole('button', { pressed: true }));
  await page.waitForFunction(() => document.querySelector('[aria-pressed="true"]'));
  assert.equal(await first.getAttribute('aria-pressed'), 'true');
  await fits.getByRole('heading', { name: `מה נכנס ב־${left - all[0]} קק״ל שנותרו` }).waitFor();
  await first.tap();
  await fits.getByRole('heading', { name: `מה נכנס ב־${left} קק״ל שנותרו` }).waitFor();
  // and back to the whole usual list
  await button('כל הרגילים', fits).tap();
  assert.ok(await dialog().getByRole('region', { name: 'הרגילים שלך' }).isVisible());
  await button('סיום', dialog()).tap();
  await dialog().waitFor({ state: 'detached' });
  // past days don't ask
  await button('יום קודם').tap();
  await page.getByText('היום', { exact: true }).waitFor({ state: 'detached' });
  assert.equal(await button(/^מה נכנס ב־/).count(), 0);
  await button('יום הבא').tap();
  await page.getByText('היום', { exact: true }).waitFor();
});

// The owner's evening of 2026-12-23: 80 g of protein short, and it offered the beef she'd had for lunch, ghee, and coffee
// with ghee. On its own page, with its own diary.
test('what fits when protein is short: only proteins, not what was eaten today, and ideas beyond the usual foods', async () => {
  const day = '2026-10-21', before = '2026-08-20'; // two months back still counts as usual
  const e = (date, foodId, name, grams, kcal, protein, carbs, fat) => ({ id: `${date}${foodId}`, created_at: `${date}T10:00:00Z`, date, meal: 'lunch', foodId, name, grams, kcal, protein, carbs, fat });
  const Entry = [
    e(day, 'moh-647', 'בשר בקר, צלי בשמן קנולה', 150, 242, 26.4, 2.7, 13.8), e(day, 'moh-3499', 'תפוחי אדמה', 700, 1408, 19.4, 124.2, 91.2),
    e(before, 'moh-4424', 'חמאה מזוככת, סמנה', 15, 132, 0, 0, 15), e(before, 'moh-1564', 'ביצה קשה שלמה, ללא קליפה, עם מלח', 99, 152, 12.4, 1, 10.4), e(before, 'moh-1815', 'שקדים', 10.5, 61, 2.2, 1, 5.2),
  ];
  const data = {
    Entry, Food: [], Weight: [],
    SavedMeal: [{ id: 'm', name: 'קפה עם סמנה', items: [{ foodId: 'moh-4424', name: 'חמאה מזוככת, סמנה', grams: 10, kcal: 88, protein: 0, carbs: 0, fat: 10 }] }],
    Profile: [{ id: 'test-user', kcal: 1930, carbs: 130, fat: 101, protein: 126, recent: Entry.map((x) => x.foodId) }],
  };
  const context = await browser.newContext({ viewport: { width: 400, height: 860 }, hasTouch: true, isMobile: true, locale: 'he-IL' });
  try {
    const p = await context.newPage();
    p.setDefaultTimeout(10000);
    await p.clock.setFixedTime(new Date(`${day}T19:00:00`));
    await p.addInitScript((d) => localStorage.setItem('food-tracker-test-data', d), JSON.stringify(data));
    await p.goto(URL);
    await button(/^מה נכנס ב־280 קק״ל\?$/, p).tap();
    const fits = p.getByRole('region', { name: /^מה נכנס ב־/ });
    const add = fits.getByRole('button', { name: /^הוסף: / });
    const named = async () => (await add.evaluateAll((bs) => bs.map((b) => b.getAttribute('aria-label').slice(6))));
    await add.first().waitFor();
    assert.ok(await fits.getByText(/חסרים עוד 81 ג׳ חלבון/).isVisible());
    const names = await named();
    assert.match(names[0], /^ביצה קשה/); // the one usual food that fits: no beef (had today), ghee or almonds
    assert.match(names[1], /^דג טונה, משומר במים/); // then ideas
    const text = await fits.innerText();
    assert.doesNotMatch(text, /בשר בקר|סמנה|שקדים/);
    assert.equal(text.match(/ · [\d.]+ ג׳ חלבון/g)?.length, names.length, text); // each says how much protein it brings
    // an idea is one tap too, at its serving, and can be taken back
    await add.nth(1).tap();
    await fits.getByRole('heading', { name: 'מה נכנס ב־168 קק״ל שנותרו' }).waitFor();
    assert.equal(await add.nth(1).getAttribute('aria-pressed'), 'true'); // still in its place
    await add.nth(1).tap();
    await fits.getByRole('heading', { name: 'מה נכנס ב־280 קק״ל שנותרו' }).waitFor();
  } finally { await context.close(); }
});

test('water: a glass at a time on its own line, not under a meal', async () => {
  const water = page.getByRole('group', { name: 'מים' });
  // the owner's order: water, then the quick add, then what the day gave (the macros)
  const top = async (l) => (await l.boundingBox()).y;
  const quick = page.getByRole('region', { name: 'הוספה מהירה' });
  assert.ok(await top(water) < await top(quick), 'water above the quick add');
  assert.ok(await top(quick) < await top(page.getByText('חלבון', { exact: true }).first()), 'the quick add above the macros');
  const amount = () => water.getByRole('status').innerText();
  assert.match(await amount(), /^0 \/ 2 ליטר$/);
  assert.ok(await button('פחות כוס מים', water).isDisabled()); // nothing to take back yet
  await button('עוד כוס מים', water).tap();
  await button('עוד כוס מים', water).tap();
  await water.getByRole('status').filter({ hasText: /^0\.5 \// }).waitFor();
  assert.equal(await entries('ארוחת צהריים').count(), 0); // logged at lunchtime, but not listed as lunch food
  // water found by search counts on the water line too, and isn't offered again as a usual thing: it has its own line
  await openAdd();
  await dialog().getByRole('searchbox', { name: 'חיפוש' }).fill('מים');
  await button(/^מים ללא פירוט נוסף/, dialog()).first().tap();
  await dialog().getByRole('spinbutton').first().fill('2');
  await button('הוסף', dialog()).tap();
  await button(/^סיום · נוספו 1/, dialog()).tap();
  await dialog().waitFor({ state: 'detached' });
  assert.equal(await entries('ארוחת צהריים').count(), 0);
  await button('יום קודם').tap(); await button('יום הבא').tap(); // the quick add reloads the month with the water
  await quick.getByRole('listitem').first().waitFor();
  assert.equal(await button(/^מים/, quick).count(), 0);
  await openAdd();
  await dialog().getByRole('region', { name: 'הרגילים שלך' }).waitFor();
  await page.waitForTimeout(300); // the month loads after opening
  assert.equal(await button(/^מים/, dialog().getByRole('region', { name: 'הרגילים שלך' })).count(), 0);
  await button('סגור', dialog()).tap();
  while (await button('פחות כוס מים', water).isEnabled()) await button('פחות כוס מים', water).tap();
  await water.getByRole('status').filter({ hasText: /^0 \// }).waitFor();
});

test('moving between days', async () => {
  await button('יום קודם').tap();
  await page.getByText('היום', { exact: true }).waitFor({ state: 'detached' });
  assert.equal(await page.getByRole('button', { name: /^מחק: / }).count(), 0); // yesterday is empty
  await button('יום הבא').tap();
  await page.getByText('היום', { exact: true }).waitFor();
  assert.equal(await entries('ארוחת ערב').count(), 6);
});

test('deleting a meal\'s last food takes its photos too (two of them), and undo brings them back', async () => {
  await button('יום קודם').tap();
  await openAdd();
  // a second photo of the same meal, added on the note screen: both are kept with the meal
  await dialog().getByLabel('מהגלריה').setInputFiles({ name: 'meal.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(await sampleJpeg(), 'base64') });
  await dialog().getByLabel('עוד מהגלריה').setInputFiles({ name: 'drink.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(await sampleJpeg(), 'base64') });
  await button('זהה מזונות', dialog()).tap();
  await button(/^הוסף \(/, dialog()).tap();
  await button(/^סיום/, dialog()).tap();
  const foods = entries('ארוחת צהריים');
  await foods.first().waitFor();
  assert.equal(await photoCount('ארוחת צהריים'), 2);
  while (await foods.count() > 1) { await foods.first().tap(); assert.equal(await photoCount('ארוחת צהריים'), 2); } // not the last: the photos stay
  await foods.first().tap();
  await page.getByRole('status').filter({ hasText: 'נמחק עם תמונות הארוחה' }).waitFor();
  await button('בטל').tap();
  await foods.first().waitFor();
  assert.equal(await foods.count(), 1);
  assert.equal(await photoCount('ארוחת צהריים'), 2);
  // without undo it's gone for good: still gone after a reload
  await foods.first().tap();
  await page.getByRole('status').filter({ hasText: 'נמחק' }).waitFor({ state: 'detached', timeout: 10_000 });
  await page.reload();
  await button('יום קודם').tap();
  await meal('ארוחת צהריים').getByText('עוד לא נרשם כלום').waitFor();
  await button('יום הבא').tap();
  // the list has no food left to show them by, so the backup tells: no lunch photo is kept
  await button(/הגדרות/).tap();
  const [download] = await Promise.all([page.waitForEvent('download'), button('הורדת גיבוי').tap()]);
  const { Photo } = JSON.parse((await readFile(await download.path())).toString());
  assert.equal(Photo.filter((p) => /\/lunch\./.test(p.path)).length, 0);
  await button('יומן').tap();
});

test('a food added after the meal photo doesn\'t show it; the photo goes with the last food logged with it', async () => {
  // the owner's bug: a mandarin added to lunch later showed the lunch photo
  await button('יום קודם').tap();
  await openAdd();
  await dialog().getByLabel('מהגלריה').setInputFiles({ name: 'meal.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(await sampleJpeg(), 'base64') });
  await button('זהה מזונות', dialog()).tap();
  await button(/^הוסף \(/, dialog()).tap();
  await dialog().getByRole('searchbox', { name: 'חיפוש' }).fill('מנדרינה');
  await button(/^קלמנטינה\/מנדרינה, טריה/, dialog()).tap();
  await button('הוסף', dialog()).tap();
  await button(/^סיום/, dialog()).tap();
  await dialog().waitFor({ state: 'detached' });
  const foods = entries('ארוחת צהריים');
  const n = await foods.count();
  assert.equal(await photoCount('ארוחת צהריים'), 1); // a food from the photo shows it
  await openEntry('ארוחת צהריים', n - 1); // the mandarin, logged last
  assert.match(await dialog().getByRole('heading').first().innerText(), /מנדרינה/);
  assert.equal(await dialog().getByRole('button', { name: /^תמונה \d+:/ }).count(), 0);
  await button('סגור', dialog()).tap();
  await dialog().waitFor({ state: 'detached' });
  // deleting the photo's foods: the last of them takes it, though the mandarin is still there
  for (let left = n; left > 2; left--) { await foods.first().tap(); await foods.nth(left - 1).waitFor({ state: 'detached' }); }
  await foods.first().tap();
  await page.getByRole('status').filter({ hasText: 'נמחק עם תמונת הארוחה' }).waitFor();
  await page.getByRole('status').filter({ hasText: 'נמחק' }).waitFor({ state: 'detached', timeout: 10_000 });
  await foods.first().tap();
  assert.doesNotMatch(await page.getByRole('status').filter({ hasText: 'נמחק' }).innerText(), /תמונ/);
  await page.getByRole('status').filter({ hasText: 'נמחק' }).waitFor({ state: 'detached', timeout: 10_000 });
  await button('יום הבא').tap();
});

test('moving a meal\'s last food to another meal takes its photo along', async () => {
  await button('יום קודם').tap();
  await openAdd();
  await dialog().getByLabel('מהגלריה').setInputFiles({ name: 'meal.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(await sampleJpeg(), 'base64') });
  await button('זהה מזונות', dialog()).tap();
  await button(/^הוסף \(/, dialog()).tap();
  await button(/^סיום/, dialog()).tap();
  const foods = entries('ארוחת צהריים');
  await foods.first().waitFor();
  assert.equal(await photoCount('ארוחת ערב'), 0);
  for (let n = await foods.count(); n > 0; n--) {
    await openEntry('ארוחת צהריים');
    await mealTab('ערב').tap();
    await button('שמור', dialog()).tap();
    await dialog().waitFor({ state: 'detached' });
    if (n > 1) assert.equal(await photoCount('ארוחת צהריים'), 1); // other food is still at lunch: the photo stays
  }
  assert.equal(await photoCount('ארוחת ערב'), 1);
  // and it's really moved: still at dinner after a reload
  await page.reload();
  await button('יום קודם').tap();
  await entries('ארוחת ערב').first().waitFor();
  assert.equal(await photoCount('ארוחת ערב'), 1);
  await button('יום הבא').tap();
});

test('the phone back button closes a window, and returns from the reports tab to the diary', async () => {
  await openAdd();
  await page.keyboard.press('Escape'); // the same close request Android's back gesture sends
  await dialog().waitFor({ state: 'detached' });
  await button(/דוחות/).tap();
  assert.ok(await button(/CSV/).isEnabled()); // reports opened, and today's entries are in range
  const mealHeadings = () => page.getByRole('heading', { name: /^ארוחת/ }).count();
  assert.equal(await mealHeadings(), 0); // each day's food list is for the PDF only; the diary shows it on screen
  await page.emulateMedia({ media: 'print' });
  assert.ok(await mealHeadings() > 0);
  await page.emulateMedia({ media: 'screen' });
  await page.goBack();
  await button(/הוספה$/).waitFor();
});

test('reports over days say how each vitamin\'s average stands; one day doesn\'t', async () => {
  const card = page.getByRole('heading', { name: /^ויטמינים ומינרלים/ }).locator('..');
  const levels = async () => /(נמוך|סביר)\s/.test(await card.innerText());
  await button(/דוחות/).tap();
  await button('יום').tap();
  await card.waitFor();
  assert.equal(await levels(), false); // one day is too noisy to judge
  // a week with another logged day: grapes yesterday too
  await button('יומן').tap();
  await button('יום קודם').tap();
  const before = await page.getByRole('button', { name: /^מחק: / }).count();
  await openAdd();
  await dialog().getByRole('searchbox', { name: 'חיפוש' }).fill('ענבים');
  await button(/^ענבים/, dialog()).first().tap();
  await button('הוסף', dialog()).tap();
  await againIfAsked(button(/^סיום · נוספו 1/, dialog())); // the photo meal there has grapes
  await button(/^סיום · נוספו 1/, dialog()).tap();
  await dialog().waitFor({ state: 'detached' });
  await button('יום הבא').tap(); // reports end on the diary's day
  await button(/דוחות/).tap();
  await button('שבוע').tap();
  await card.getByText('בממוצע: נמוך = פחות מ־70% מהיעד, סביר = 70% ומעלה.').waitFor();
  assert.ok(await levels());
  await button('יומן').tap(); // yesterday as it was, as the other tests expect
  await button('יום קודם').tap();
  await button(/^מחק: ענבים/).last().tap();
  await page.waitForFunction((n) => document.querySelectorAll('[aria-label^="מחק: "]').length === n, before);
  await button('יום הבא').tap();
});

test('the foods page, from Settings: search first, then my foods and saved meals; the database only through search', async () => {
  assert.equal(await page.getByRole('navigation').getByRole('button', { name: /מזונות/ }).count(), 0); // not in the bar
  await openFoods();
  const mine = page.getByRole('region', { name: /^המזונות שלי/ });
  assert.ok(await mine.getByText('מזונות שתוסיפו או תערכו יופיעו כאן.').isVisible());
  assert.ok(await page.getByRole('region', { name: /^ארוחות שמורות/ }).getByText('ערב קבוע').isVisible());
  // a food of my own shows under "המזונות שלי", and is marked "שלי" in search
  await button('מזון חדש', mine).tap();
  await dialog().getByRole('textbox', { name: 'שם' }).fill('מסטיק בדיקה');
  await button(/מלא אפסים/, dialog()).tap();
  await button('שמור', dialog()).tap();
  await dialog().waitFor({ state: 'detached' });
  await mine.getByRole('button', { name: 'הוסף ליומן: מסטיק בדיקה' }).waitFor();
  const grapes = page.getByRole('button', { name: /^הוסף ליומן: ענבים/ });
  assert.equal(await grapes.count(), 0); // the database stays closed until a search
  const search = page.getByRole('searchbox', { name: 'חיפוש במאגר' });
  await search.fill('ענבים');
  await grapes.first().waitFor();
  assert.equal(await page.getByRole('region', { name: /^המזונות שלי/ }).count(), 0); // while searching, only results
  await search.fill('מסטיק בדיקה');
  await page.getByText('שלי', { exact: true }).first().waitFor(); // results trail the typing
  // rows show just the name; tapping it opens the values and the edit buttons
  const edit = button('עריכה: מסטיק בדיקה');
  assert.ok(!(await edit.isVisible()));
  await page.getByText('מסטיק בדיקה', { exact: true }).tap();
  await edit.waitFor();
  await search.fill('');
  // one tap on a saved meal adds it to today, at the meal of the time of day (lunch); "בטל" takes it back
  const regular = page.getByRole('button', { name: 'הוסף ליומן: ערב קבוע' });
  await regular.tap();
  await page.getByRole('status').filter({ hasText: '״ערב קבוע״ נוסף לארוחת צהריים' }).waitFor();
  await regular.tap();
  await button('בטל', page.getByRole('status').filter({ hasText: 'ערב קבוע' })).tap();
  await button('יומן').tap();
  assert.equal(await entries('ארוחת צהריים').count(), 6); // added once, the second add undone
});

test('the guide: a tab in the bar, an article with its sources; back closes it, back again returns to the diary', async () => {
  // the day's vitamins link to the article on daily values
  await vitaminRows();
  await button('מה זה ערך יומי?', vitamins()).tap();
  const dv = page.getByRole('dialog', { name: 'ויטמינים ומינרלים: מה זה "ערך יומי"' });
  await dv.waitFor();
  await page.keyboard.press('Escape');
  await dv.waitFor({ state: 'detached' });
  await page.getByRole('navigation').getByRole('button', { name: 'מדריך' }).tap();
  await page.getByRole('heading', { name: 'מדריך', level: 1 }).waitFor();
  await button(/^למה תמונה מפספסת קלוריות/).tap();
  const article = page.getByRole('dialog', { name: 'למה תמונה מפספסת קלוריות' });
  await article.getByRole('heading', { name: 'מקורות' }).waitFor();
  assert.ok(await article.getByText('מידע כללי, לא ייעוץ רפואי.').isVisible());
  // a source opens in a new tab, and says so to screen readers
  const source = article.getByRole('link', { name: /^ScienceDaily.*\(נפתח בלשונית חדשה\)$/ });
  assert.equal(await source.getAttribute('target'), '_blank');
  assert.match(await source.getAttribute('rel'), /noopener/);
  await page.keyboard.press('Escape'); // the phone's back gesture
  await article.waitFor({ state: 'detached' });
  await button(/^מה זו קלוריה/).waitFor(); // still on the guide
  await page.goBack();
  await button(/הוספה$/).waitFor();
});

test('a supplement from its label: every vitamin per tablet, logged, and summed in the day', async () => {
  const before = {};
  for (const name of ['ויטמין D', 'ויטמין C', 'ברזל', 'מגנזיום', 'אבץ']) before[name] = await vitamin(name);
  await vitamins().getByText('ויטמינים ומינרלים שצרכת היום').tap();
  await openAdd();
  // the same camera button as a meal: test mode takes a photo noted "תווית" for a multivitamin's label, per tablet
  await scanLabel();
  assert.equal(await dialog().getByRole('textbox', { name: 'שם המוצר' }).inputValue(), 'מולטי ויטמין');
  assert.ok(await dialog().getByText('הערכים לטבליה אחת:').isVisible());
  // "עריכה" opens the full form, filled in; closing it comes back to the check
  await button('עריכה', dialog()).tap();
  assert.equal(await dialog().getByRole('spinbutton', { name: 'ויטמין D (מק״ג)' }).inputValue(), '25');
  await page.keyboard.press('Escape');
  await button('המשך', dialog()).waitFor();
  await button('עריכה', dialog()).tap();
  assert.equal(await dialog().getByRole('spinbutton', { name: 'ויטמין D (מק״ג)' }).inputValue(), '25');
  assert.equal(await dialog().getByRole('spinbutton', { name: 'ברזל (מ״ג)' }).inputValue(), '14');
  // one the label missed can be added by hand
  await dialog().getByRole('combobox', { name: 'ויטמין או מינרל נוסף' }).selectOption('מגנזיום (מ״ג)');
  await dialog().getByRole('spinbutton', { name: 'מגנזיום (מ״ג)' }).fill('50');
  await button('שמור', dialog()).tap();
  // then straight to the amount, 2 tablets: calories and macros only, no vitamins while adding
  await dialog().getByRole('spinbutton').first().fill('2');
  assert.doesNotMatch(await dialog().innerText(), /ויטמין D/);
  await button('הוסף', dialog()).tap();
  await button(/^סיום/, dialog()).tap();
  await dialog().waitFor({ state: 'detached' });
  // the day's vitamins are folded away until asked for, then a row each against the label's daily value,
  // the 2 tablets added on top of what the food already had
  assert.doesNotMatch(await vitamins().innerText(), /ויטמין D/);
  const rows = await vitaminRows();
  for (const row of [/נתרן מעל היעד \d+ \/ עד 2300 מ״ג/, /B12 ✓ הושג [\d.]+ \/ 2.4 מק״ג/, /ויטמין D ✓ הושג [\d.]+ \/ 20 מק״ג/, /ויטמין C ✓ הושג [\d.]+ \/ 90 מ״ג/,
    /ברזל ✓ הושג [\d.]+ \/ 18 מ״ג/, /אשלגן ✓ הושג [\d.]+ \/ 2600 מ״ג/, /מגנזיום [\d.]+ \/ 420 מ״ג/, /אבץ ✓ הושג [\d.]+ \/ 11 מ״ג/]) assert.match(rows, row);
  assert.match(rows, /ויטמין D[\s\S]*ויטמין C[\s\S]*ברזל[\s\S]*מגנזיום[\s\S]*אבץ/);
  for (const [name, tablets] of Object.entries(before)) assert.equal(Math.round(((await vitamin(name)) - tablets) * 100) / 100, { 'ויטמין D': 50, 'ויטמין C': 160, 'ברזל': 28, 'מגנזיום': 100, 'אבץ': 20 }[name], name);
  // a row opens which foods gave it, what it does and how its goal was set; back closes it
  await button(/^ויטמין D/, vitamins()).tap();
  const d = page.getByRole('dialog', { name: 'ויטמין D' });
  await d.getByRole('row', { name: /מולטי ויטמין 50/ }).waitFor();
  for (const h of ['ממה הגיע היום', 'למה זה חשוב', 'איך נקבע היעד']) await d.getByRole('heading', { name: h }).waitFor();
  await page.keyboard.press('Escape');
  await d.waitFor({ state: 'detached' });
  // sodium says it in salt, too
  await button(/^נתרן/, vitamins()).tap();
  await page.getByRole('dialog', { name: 'נתרן' }).getByText(/מ״ג נתרן הם כ־[\d.]+ ג׳ מלח/).waitFor();
  await page.keyboard.press('Escape');
  // and a food's own, per tablet, when it is opened in the foods page
  await openFoods();
  const mine = page.getByRole('region', { name: /^המזונות שלי/ });
  await mine.getByText('מולטי ויטמין').tap();
  await mine.getByText('ויטמין D 25 מק״ג').waitFor();
  await button('יומן').tap();
  // in the usual list, a food of your own says so; the database's don't
  await openAdd();
  const usual = dialog().getByRole('region', { name: 'הרגילים שלך' });
  assert.match(await button(/^מולטי ויטמין/, usual).innerText(), /שלי/);
  assert.doesNotMatch(await button(/^ענבים/, usual).innerText(), /שלי/);
  await button('סגור', dialog()).tap();
});

test('a label scanned again offers the food it made, says it was logged today, and a wrong guess can be switched', async () => {
  await openAdd();
  await scanLabel(); // the multivitamin of the test before: the same but for the magnesium added there by hand
  const have = dialog().getByRole('region', { name: 'כבר יש לך' });
  await have.getByText(/כבר יש לך ״מולטי ויטמין״, עם ויטמינים או מינרלים אחרים/).waitFor();
  await have.getByText(/כבר רשום ביום הזה: .*2 טבליה/).waitFor();
  const mine = () => page.evaluate(() => JSON.stringify(localStorage).split('source').length); // foods of one's own
  const before = await mine();
  await button('לעדכן את הקיים לערכים מהתווית', have).tap(); // the magnesium isn't on the label, so it's gone
  await dialog().getByRole('spinbutton').first().waitFor();
  await page.keyboard.press('Escape'); // back to the list, nothing logged
  await scanLabel();
  await have.getByText(/כבר יש לך ״מולטי ויטמין״, עם אותם ערכים/).waitFor();
  // found by its values under any name, too
  await dialog().getByRole('textbox', { name: 'שם המוצר' }).fill('ויטמינים');
  assert.ok(await have.isVisible());
  await button('להשתמש בקיים', have).tap();
  await dialog().getByRole('spinbutton').first().waitFor(); // straight to the amount
  assert.equal(await mine(), before);
  await page.keyboard.press('Escape');
  // taken for a label: one tap reads the same photo as a meal, and one tap back
  await scanLabel();
  await button('זו ארוחה, לא תווית', dialog()).tap();
  await button(/^זו תווית, לא ארוחה/, dialog()).waitFor();
  assert.ok(await dialog().getByRole('combobox', { name: 'מזון' }).count());
  await button('זו תווית, לא ארוחה', dialog()).tap();
  await have.waitFor();
  await button('סגור', dialog()).tap();
});

test('a label noted with another food: the product first, then the other food, not lost', async () => {
  await openAdd();
  await scanLabel('תווית עם קצת נפוליאון');
  await dialog().getByRole('status').filter({ hasText: 'זיהינו גם: גבינת שמנת נפוליאון' }).waitFor();
  await button('להשתמש בקיים', dialog()).tap();
  await dialog().getByRole('spinbutton').first().waitFor();
  await button('הוסף', dialog()).tap();
  const again = button('הוסף שוב'); // the multivitamin was logged by an earlier test
  const cheese = dialog().getByRole('combobox', { name: 'מזון' });
  await again.or(cheese).first().waitFor();
  if (await again.count()) await again.tap();
  await cheese.waitFor();
  assert.match(await cheese.locator('option:checked').innerText(), /גבינת שמנת.*נפוליאון/);
  await button(/^הוסף \(1\)/, dialog()).tap();
  await button(/^סיום · נוספו 2/, dialog()).tap();
  await dialog().waitFor({ state: 'detached' });
  // put the day back as it was
  for (const name of [/^מחק: גבינת שמנת.*נפוליאון/, /^מחק: מולטי ויטמין/]) {
    const del = page.getByRole('button', { name }), n = await del.count();
    await del.last().tap();
    for (let i = 0; i < 50 && (await del.count()) === n; i++) await page.waitForTimeout(100);
    assert.equal(await del.count(), n - 1);
  }
});

test('a new food: calories that don\'t fit its macros, or a food you have, ask first; the label photo stays with the food', async () => {
  await openFoods();
  const mine = page.getByRole('region', { name: /^המזונות שלי/ });
  const form = (title = 'מזון חדש') => page.getByRole('dialog', { name: title });
  const warn = asked('לשמור בכל זאת?');
  const fill = async (name, kcal) => {
    await form().getByRole('textbox', { name: 'שם' }).fill(name);
    for (const [field, x] of [['קלוריות', kcal], ['פחמימות (ג׳)', 1.5], ['שומן (ג׳)', 5], ['חלבון (ג׳)', 11]]) await form().getByRole('spinbutton', { name: field }).fill(String(x));
    await button('שמור', form()).tap();
  };
  // the owner's cottage cheese, its sodium (350) read as calories: 11 g protein, 5 g fat and 1.5 g carbs make 95
  await button('מזון חדש', mine).tap();
  await fill('קוטג׳ בדיקה', 350);
  await warn.getByText(/350 קלוריות לא מתאימות לפחמימות \(1\.5 ג׳\), לשומן \(5 ג׳\) ולחלבון \(11 ג׳\), שנותנים בערך 95/).waitFor(); // says which numbers to check
  await button('ביטול', warn).tap();
  assert.ok(await form().isVisible()); // back in the form, to fix it
  await button('שמור', form()).tap();
  await button('שמור בכל זאת', warn).tap();
  await form().waitFor({ state: 'detached' });
  // the same numbers under another name: it's the food you have
  await button('מזון חדש', mine).tap();
  await fill('קוטג קטן', 350);
  await warn.getByText(/כבר יש לך ״קוטג׳ בדיקה״/).waitFor();
  await button('ביטול', warn).tap();
  await button('סגור', form()).tap();
  assert.equal(await mine.getByText('קוטג קטן').count(), 0);
  // a saved meal is two foods or more
  await button('ארוחה חדשה').tap();
  const editor = page.getByRole('dialog', { name: 'ארוחה שמורה חדשה' });
  await editor.getByRole('textbox', { name: 'שם הארוחה' }).fill('בוקר בדיקה');
  const addToMeal = async (q, name) => {
    await editor.getByRole('searchbox', { name: 'הוסף מזון לארוחה' }).fill(q);
    await editor.getByRole('button', { name }).first().tap();
    await button('הוסף לארוחה', editor).tap();
  };
  await addToMeal('קוטג׳ בדיקה', /^קוטג׳ בדיקה/);
  await button('שמור ארוחה', editor).tap();
  await editor.getByText(/לפחות שני מזונות/).waitFor();
  await addToMeal('מלפפון', /^מלפפון/);
  await button('שמור ארוחה', editor).tap();
  await editor.waitFor({ state: 'detached' });
  // fixing the food fixes the meal: 100 g of it, 255 kcal less
  const kcal = async () => Number((await page.getByRole('region', { name: /^ארוחות שמורות/ }).getByText(/^קוטג׳ בדיקה · .* קק״ל$/).innerText()).match(/(\d+) קק״ל/)[1]);
  await page.getByText('בוקר בדיקה', { exact: true }).tap();
  const before = await kcal();
  await mine.getByText('קוטג׳ בדיקה', { exact: true }).tap();
  await button('עריכה: קוטג׳ בדיקה').tap();
  await form('עריכת מזון').getByRole('spinbutton', { name: 'קלוריות' }).fill('95');
  await button('שמור', form('עריכת מזון')).tap();
  await form('עריכת מזון').waitFor({ state: 'detached' }); // no question: the numbers fit
  assert.equal(await kcal(), before - 255);
  // the multivitamin was read from a label: its photo is kept, to check the values against
  await mine.getByText('מולטי ויטמין', { exact: true }).tap();
  await button('עריכה: מולטי ויטמין').tap();
  await form('עריכת מזון').getByText('הטבלה שנסרקה').tap();
  assert.ok(await form('עריכת מזון').getByRole('img', { name: 'טבלת הערכים של מולטי ויטמין' }).isVisible());
  await button('סגור', form('עריכת מזון')).tap();
  await button('יומן').tap();
});

test('settings show the goals first; tailoring is a few steps; a weigh-in in reports only logs', async () => {
  const spin = (name, scope = page) => scope.getByRole('spinbutton', { name });
  const goals = page.getByRole('region', { name: 'היעדים שלך' });
  const weighIn = async (kg, cm) => {
    await button(/דוחות/).tap();
    await spin('משקל היום (ק״ג)').fill(kg);
    await spin(/^מותניים/).fill(cm);
    await button('שמור שקילה').tap();
    await page.getByRole('status').filter({ hasText: 'השקילה נשמרה' }).waitFor();
  };
  const next = () => button('הבא', dialog());
  // a week ago: a weigh-in in Reports, then from the diary's hint to Settings
  await page.clock.setFixedTime(new Date('2026-10-14T09:00:00'));
  await weighIn('76', '90');
  await button('יומן').tap();
  await button('התאמה אישית').tap();
  assert.match(await goals.innerText(), /2000 קק״ל · חלבון 50 ג׳[\s\S]*כלליים/);
  // manual editing warns when the macros don't add up to the calories
  await button('עריכה ידנית', goals).tap();
  await spin('שומן (ג׳)', goals).fill('10');
  assert.ok(await goals.getByText(/^הפחמימות, השומן והחלבון שווים יחד \d+ קק״ל, לא 2000/).isVisible());
  await button('ביטול', goals).tap();
  // tailoring, step by step: what's missing is named; the weight comes from the last weigh-in
  await button('התאמה אישית', goals).tap();
  assert.equal(await spin('משקל (ק״ג)', dialog()).inputValue(), '76');
  assert.ok(await next().isDisabled());
  await spin('גיל', dialog()).fill('45');
  await spin('גובה (ס״מ)', dialog()).fill('165');
  await next().tap();
  await next().tap();
  await dialog().getByRole('radio', { name: 'דל פחמימות: עד 130 ג׳' }).check();
  await next().tap();
  assert.ok(await dialog().getByText(/^1.8 ג׳ × 68.1 ק״ג \(לא 76/).isVisible()); // the protein arithmetic, in her numbers
  await button('השתמש ביעדים האלה', dialog()).tap();
  await dialog().waitFor({ state: 'detached' });
  await page.getByRole('status').filter({ hasText: 'היעדים עודכנו' }).waitFor();
  assert.match(await goals.innerText(), /חלבון 123 ג׳ · פחמימות 130 ג׳[\s\S]*מותאמים/);
  const kcal = async () => Number((await goals.innerText()).match(/(\d+) קק״ל/)[1]);
  const kcalBefore = await kcal();
  // today: a new weigh-in alone keeps the goals; tailoring again follows the new weight
  await page.clock.setFixedTime(new Date('2026-10-21T13:00:00'));
  await weighIn('75', '88');
  await button(/הגדרות/).tap();
  assert.equal(await kcal(), kcalBefore);
  await button('עדכון ההתאמה האישית', goals).tap();
  assert.equal(await spin('משקל (ק״ג)', dialog()).inputValue(), '75');
  for (let i = 0; i < 3; i++) await next().tap();
  await button('השתמש ביעדים האלה', dialog()).tap();
  await dialog().waitFor({ state: 'detached' });
  assert.ok(await kcal() < kcalBefore);
  await button(/דוחות/).tap();
  await button('חודש').tap();
  await page.getByRole('img', { name: /^משקל: מ־76 ק״ג .* ל־75 ק״ג/ }).waitFor();
  await page.getByRole('img', { name: /^מותניים: מ־90 ס״מ .* ל־88 ס״מ/ }).waitFor();
  await button('יומן').tap();
  const summary = page.getByRole('region', { name: 'סיכום היום' });
  assert.match(await summary.innerText(), /\/ לפחות 123 ג׳[\s\S]*\/ עד 130 ג׳/);
  assert.equal(await summary.getByText(/^יעדים כלליים/).count(), 0);
});


