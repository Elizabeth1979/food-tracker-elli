import { useEffect, useRef, useState } from 'react';
import { goalsLeft, goalsOf, type Goals } from './goals';
import type { Ctx } from './App';
import { MEALS, WATER, pickItem, addDays, addEntries, amountLabel, client, deletePhoto, movePhoto, fmtDate, isDish, isWater, listPhotos, photoShows, loadEntries, mealNow, sum, today, type Entry, type MealKey, type MealPhoto } from './lib';
import { AiTag, DayGoals, GoalsInfo, Group, MicroGoals, Modal, Ring, WaterLine, confirmIt, promptIt } from './ui';
import { AddDialog, EntryDialog, Pick, QuickAdd } from './AddDialog';
import { TellDialog } from './Tell';
import { Icon } from './icons';
import { ArticleLink } from './Guide';

export default function Day({ ctx, date, setDate, onExport, onTailor }: { ctx: Ctx; date: string; setDate: (d: string) => void; onExport: () => void; onTailor: () => void }) {
  const [entries, setEntries] = useState<Entry[] | null>(null);
  // Home-screen shortcuts open straight into the add dialog: /?add=breakfast|lunch|dinner|snack|saved
  const [shortcut] = useState(() => {
    const add = new URLSearchParams(location.search).get('add');
    if (add) history.replaceState(null, '', '/');
    return add;
  });
  const [adding, setAdding] = useState<MealKey | null>(() => (shortcut ? (MEALS.some((m) => m.key === shortcut) ? (shortcut as MealKey) : mealNow()) : null));
  const [fitting, setFitting] = useState<Goals | null>(null); // the ＋ window opened on what fits in what's left
  const [telling, setTelling] = useState(false); // "מה אכלתי": say it and it's logged
  const [editing, setEditing] = useState<Entry | null>(null);
  const [quick, setQuick] = useState(0); // the quick-add row reloads when the ＋ window closes: it may have added the usual things
  const [msg, setMsg] = useState('');
  // The deleted entry, with its meal's photos when it was the meal's last food (they go with it unless undone).
  type Undo = { e: Entry; photos: MealPhoto[] };
  const [undo, setUndo] = useState<Undo | null>(null);
  const undone = useRef(new Set<Undo>()); // by the delete, not the id: an undone entry comes back with the same id
  const [toggled, setToggled] = useState<Record<string, boolean>>({}); // `${date}:${meal}` → open

  // A meal's photos show in its foods' details, not in the list: they'd crowd it and don't sit next to any one food.
  const [photos, setPhotos] = useState<MealPhoto[]>([]);
  const [viewing, setViewing] = useState<MealPhoto | null>(null);

  useEffect(() => {
    setEntries(null);
    loadEntries(date, date).then(setEntries);
    let current = true; // a slow answer for a day already left mustn't show its photos here
    setPhotos([]);
    listPhotos(date).then((ps) => current && setPhotos(ps));
    return () => { current = false; };
  }, [date]);

  const list = entries ?? [];
  const tot = sum(list);
  // Water has its own line in the summary, so the meals list only food.
  const waters = list.filter(isWater), food = list.filter((e) => !isWater(e));
  const drink = async () => {
    const es = await addEntries(date, mealNow(), [WATER]);
    setEntries((cur) => [...(cur ?? []), ...es]);
  };
  const goals = goalsOf(ctx.profile), goal = goals.kcal;
  const left = goalsLeft(goals, tot);

  // Today, meals before the current one start collapsed; a tap on the header overrides.
  const isOpen = (meal: MealKey) => toggled[`${date}:${meal}`] ?? !(date === today() && MEALS.findIndex((m) => m.key === meal) < MEALS.findIndex((m) => m.key === mealNow()));
  const setOpen = (meal: string, open: boolean) => setToggled((t) => ({ ...t, [`${date}:${meal}`]: open }));
  const added = (es: Entry[]) => {
    setEntries((cur) => [...(cur ?? []), ...es]);
    if (es[0]) setOpen(es[0].meal, true);
  };
  const dropped = (es: Entry[]) => setEntries((cur) => cur!.filter((x) => !es.some((e) => e.id === x.id)));
  // A meal photo belongs to the foods logged with it: it goes (or moves) with the last of them.
  const photosLeft = (e: Entry) => (isWater(e) ? [] : photos.filter((p) => photoShows(p, e) && !food.some((x) => x.id !== e.id && photoShows(p, x))));
  const remove = async (e: Entry) => {
    await client.models.Entry.delete({ id: e.id });
    setEntries((cur) => cur!.filter((x) => x.id !== e.id));
    const ps = photosLeft(e);
    setPhotos((cur) => cur.filter((p) => !ps.includes(p)));
    const u = { e, photos: ps };
    setUndo(u);
    setTimeout(() => {
      setUndo((cur) => (cur === u ? null : cur));
      if (!undone.current.delete(u)) ps.forEach((p) => void deletePhoto(p));
    }, 6000);
  };
  const restore = async (u: Undo) => {
    const { e, photos: ps } = u;
    undone.current.add(u);
    setUndo(null);
    setPhotos((cur) => [...cur, ...ps]);
    added(await addEntries(e.date, e.meal as MealKey, [{ ...pickItem(e), id: e.id }]));
  };
  const saved = async (old: Entry, e: Entry) => {
    setEntries((cur) => cur!.map((x) => (x.id === e.id ? e : x)));
    setEditing(null);
    const ps = e.meal === old.meal ? [] : photosLeft(old);
    if (!ps.length) return;
    const moved = await Promise.all(ps.map((p) => movePhoto(p, e.meal as MealKey)));
    setPhotos((cur) => [...cur.filter((p) => !ps.includes(p)), ...moved]);
  };
  const removePhoto = async (p: MealPhoto) => {
    if (!(await confirmIt('למחוק את התמונה?', 'מחק תמונה'))) return;
    await deletePhoto(p);
    setPhotos((cur) => cur.filter((x) => x.path !== p.path));
    setViewing(null);
  };
  // A meal is rarely eaten the same way twice, so a saved meal is the foods you pick from it, not all of it.
  const [picking, setPicking] = useState<{ meal: MealKey; ids: string[] } | null>(null);
  useEffect(() => setPicking(null), [date]);
  // Focus follows the mode: into the first food when picking starts, back to its button when it ends.
  const lastPicked = useRef<MealKey | null>(null);
  useEffect(() => {
    const key = picking?.meal ?? lastPicked.current;
    lastPicked.current = picking?.meal ?? null;
    if (key) document.querySelector<HTMLElement>(`#meal-${key} ${picking ? '[aria-pressed]' : 'footer button'}`)?.focus();
  }, [picking?.meal]);
  const togglePick = (id: string) => setPicking((p) => p && { ...p, ids: p.ids.includes(id) ? p.ids.filter((x) => x !== id) : [...p.ids, id] });
  const saveMeal = async () => {
    const items = food.filter((e) => picking!.ids.includes(e.id)).map(pickItem);
    const name = await promptIt('שמירה כארוחה', 'שם הארוחה', 'שמור');
    if (!name) return;
    const { data } = await client.models.SavedMeal.create({ name, items: JSON.stringify(items) });
    ctx.setMeals([...ctx.meals, data!]);
    setPicking(null);
    setMsg(`"${name}" נשמרה`);
  };

  return (
    <div className="day">
      <header className="datebar">
        <button className="icon" onClick={() => setDate(addDays(date, -1))} aria-label="יום קודם"><Icon name="chevron-right" /></button>
        <label className="date-pick">
          <b>{date === today() ? 'היום' : fmtDate(date, { weekday: 'long' })}</b>
          <span className="muted">{fmtDate(date, { day: 'numeric', month: 'long', year: 'numeric' })}</span>
          <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </label>
        <button className="icon" onClick={() => setDate(addDays(date, 1))} aria-label="יום הבא"><Icon name="chevron-left" /></button>
        {date !== today() && <button className="btn small" onClick={() => setDate(today())}>להיום</button>}
      </header>

      <section className="card pad stack" aria-label="סיכום היום">
        {/* Two ways in, first thing on the screen: say it and it's logged, roughly; or ＋ to choose the food and the amount */}
        <div className="summary-top">
          <Ring value={tot.kcal} goal={goal} size={140} center={<><b>{goal ? Math.abs(Math.round(goal - tot.kcal)) : tot.kcal}</b><small>{goal ? (goal - tot.kcal >= 0 ? 'נותרו' : 'חריגה') : 'קלוריות'}</small></>} />
          <div className="stack">
            <button className="btn primary" onClick={() => setTelling(true)}><Icon name="mic" />מה אכלתי</button>
            <button className="btn" onClick={() => setAdding(mealNow())}><Icon name="plus" />הוספה</button>
          </div>
        </div>
        {/* The owner's order: what she adds first (water, then the quick add), then what the day gave (macros, vitamins) */}
        <WaterLine ml={waters.reduce((t, e) => t + e.grams, 0)} onAdd={drink} onRemove={waters.length ? () => remove(waters.at(-1)!) : undefined} />
        {date === today() && <QuickAdd key={quick} ctx={ctx} date={date} onAdded={added} onRemoved={dropped} />}
        {/* Only today, and only while there's room left: "what can I still eat?" from the usual things */}
        {date === today() && entries && left.kcal > 0 && <button className="link start" onClick={() => { setFitting(left); setAdding(mealNow()); }}><Icon name="apple" />מה נכנס ב־{Math.round(left.kcal)} קק״ל?</button>}
        <div>
          <div className="kcal-line"><span>נצרכו</span><b>{tot.kcal}</b><span className="muted">מתוך {goal} קק״ל</span></div>
          <DayGoals n={tot} goals={goals} />
        </div>
        {/* The day's vitamins and minerals, from food and supplements, folded: a row each would crowd the summary */}
        <details aria-label="ויטמינים ומינרלים שצרכת היום">
          <summary><Icon name="chevron-down" />ויטמינים ומינרלים שצרכת היום</summary>
          <p className="muted small">כל מה שרשמת היום, אוכל ותוספים, מול הערך היומי שעל תוויות המזון. ערכי המזון ממאגר משרד הבריאות; ביוטין ויוד רק מתוספים ומתוויות שצילמת. נגיעה בשורה מראה ממה הגיע, למה זה חשוב ואיך נקבע היעד.</p>
          <MicroGoals n={tot} from={{ items: list, when: date === today() ? 'היום' : 'ביום הזה' }} more={<ArticleLink slug="6-vitamins">עוד על הערך היומי</ArticleLink>} />
          <ArticleLink slug="6-vitamins">מה זה ערך יומי?</ArticleLink>
        </details>
        {!ctx.profile?.body && <p className="muted small">יעדים כלליים, לא מותאמים לגוף שלך. <button className="link" onClick={onTailor}>התאמה אישית</button></p>}
        <GoalsInfo goals={goals} more={<><ArticleLink slug="3-protein">עוד על חלבון</ArticleLink><ArticleLink slug="7-carbs">עוד על פחמימות וקטו</ArticleLink></>} />
      </section>

      {msg && <div className="banner" onClick={() => setMsg('')}>{msg}</div>}
      {undo && <div className="toast" role="status">״{undo.e.name}״ נמחק{undo.photos.length > 1 ? ' עם תמונות הארוחה' : undo.photos.length ? ' עם תמונת הארוחה' : ''} <button onClick={() => restore(undo)}>בטל</button></div>}
      {entries === null && <div className="muted center">טוען…</div>}

      <Group title="ארוחות" body="">
      {MEALS.map((m) => {
        const es = food.filter((e) => e.meal === m.key);
        const open = isOpen(m.key);
        return (
          <section key={m.key} className="meal" aria-label={m.label}>
            <header>
              <h3 className="grow">
                <button className="meal-toggle" aria-expanded={open} aria-controls={`meal-${m.key}`} onClick={() => setOpen(m.key, !open)}>
                  <span className="meal-icon"><Icon name={m.icon} /></span>{m.label}<span className="grow" />
                  <b>{sum(es).kcal}</b><small className="muted">קק״ל</small><span className="chev"><Icon name="chevron-down" /></span>
                </button>
              </h3>
            </header>
            <div id={`meal-${m.key}`} hidden={!open}>
              {picking?.meal === m.key
                ? es.map((e) => <Pick key={e.id} name={e.name} detail={amountLabel(e)} kcal={e.kcal} on={picking.ids.includes(e.id)} onClick={() => togglePick(e.id)} />)
                : es.map((e) => (
                  <div key={e.id} className="row" role="button" tabIndex={0} onClick={() => setEditing(e)}>
                    <div className="grow"><div>{e.name}</div><small className="muted">{isDish(e) && <AiTag />}{amountLabel(e)}</small></div>
                    <b>{e.kcal}</b>
                    <button className="icon del" aria-label={`מחק: ${e.name}`} onClick={(ev) => { ev.stopPropagation(); remove(e); }}><Icon name="x" /></button>
                  </div>
                ))}
              {/* a saved meal is foods that go together (two or more); a single food is already one tap in "הרגילים שלך" */}
              {picking?.meal === m.key
                ? <footer>
                    <button disabled={picking.ids.length < 2} onClick={saveMeal}><Icon name="star" />שמור כארוחה ({picking.ids.length})</button>
                    <button onClick={() => setPicking(null)}>ביטול</button>
                  </footer>
                : es.length > 1 ? <footer><button onClick={() => setPicking({ meal: m.key, ids: [] })}><Icon name="star" />בחירה לשמירה כארוחה</button></footer> : !es.length && <p className="empty">עוד לא נרשם כלום</p>}
            </div>
          </section>
        );
      })}
      </Group>

      <div className="day-actions">
        <button className="btn" onClick={onExport}><Icon name="download" />ייצוא CSV / PDF</button>
      </div>

      {telling && <TellDialog ctx={ctx} date={date} logged={list} onAdded={added} onRemoved={dropped} onEdit={setEditing} onClose={() => { setTelling(false); setQuick((n) => n + 1); }} />}
      {adding && <AddDialog ctx={ctx} meal={adding} date={date} left={fitting ?? undefined} onClose={() => { setAdding(null); setFitting(null); setQuick((n) => n + 1); }} onAdded={added}
        onRemoved={dropped}
        onPhoto={(p) => { setPhotos((cur) => [...cur, p]); setOpen(p.meal, true); }} />}
      {viewing && (
        <Modal title={`תמונה: ${MEALS.find((m) => m.key === viewing.meal)!.label}`} onClose={() => setViewing(null)}>
          <img src={viewing.url} alt="הארוחה שצולמה" />
          <button className="btn danger" onClick={() => removePhoto(viewing)}>מחק תמונה</button>
        </Modal>
      )}
      {editing && (
        <EntryDialog ctx={ctx} entry={editing} photos={photos.filter((p) => photoShows(p, editing))} onPhoto={setViewing} onClose={() => setEditing(null)} onDelete={() => { remove(editing); setEditing(null); }}
          onSaved={(e) => saved(editing, e)} />
      )}
    </div>
  );
}


