import { useEffect, useId, useRef, useState } from 'react';
import type { Ctx } from './App';
import { addEntries, amountLabel, client, isDish, itemFor, matchMeal, mealNow, partsFor, readMeal, sum, type Entry, type Item } from './lib';
import { confirmAgain } from './AddDialog';
import { itemsOf, offersOf, partsOf, rowsFor, type Row } from './Review';
import { Modal, Reading, Why } from './ui';
import { Icon } from './icons';
import { canListen, listen } from './speech';

const rowItem = (r: Row) => itemFor(r.food!, Number(r.qty) || 0, r.unit);
const MIC_ERRORS: Record<string, string> = {
  'not-allowed': 'אין לאפליקציה הרשאה למיקרופון. אפשר לאשר בהגדרות הדפדפן, או לכתוב כאן.',
  network: 'הדיבור לא זמין בלי חיבור לאינטרנט. אפשר לכתוב כאן.',
};
const IDLE = 'המיקרופון נכבה אחרי דקה של שקט. מה שאמרתם נשאר כאן.';
const NOT_HEARD = 'לא שמעתי כלום. אפשר לנסות שוב, או לכתוב כאן.';

// "מה אכלתי": say it and it's in the diary, for days when searching, measuring and checking a list is too much.
// It listens as it opens and waits through pauses (remembering takes time): nothing is searched or logged until the tap on
// "סיימתי". Then no questions and no list to check: a usual amount is close enough here. What it logged shows at once, each food removable and a tap away from its
// amount (the diary's own window), and a dish the database lacks with the ingredients its calories come from. Fats nobody mentioned are only offered, as in the
// review list. For exact amounts there's also ＋.
export function TellDialog({ ctx, date, logged, onAdded, onRemoved, onEdit, onClose }: { ctx: Ctx; date: string; logged: Entry[]; onAdded: (e: Entry[]) => void; onRemoved: (e: Entry[]) => void; onEdit: (e: Entry) => void; onClose: () => void }) {
  const [text, setText] = useState('');
  const [listening, setListening] = useState(false);
  const [micOn, setMicOn] = useState(false); // "listening" is shown only once the microphone really is
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  const [ids, setIds] = useState<string[]>([]);
  const added = logged.filter((e) => ids.includes(e.id)); // from the diary, so a change or a delete there shows here
  const [parts, setParts] = useState<Record<string, Item[]>>({}); // a dish's ingredients by entry id: only here, the diary keeps just their sum
  const [offers, setOffers] = useState<Row[]>([]);
  const [missing, setMissing] = useState<string[]>([]);
  const [told, setTold] = useState(false); // showing what was logged
  const mic = useRef<ReturnType<typeof listen> | null>(null);
  const open = useRef(true); // closed while it was still searching: nothing is logged
  const why = useId();

  const log = async (items: Item[]) => {
    ctx.addRecent(items.flatMap((i) => (i.foodId ? [i.foodId] : [])));
    const es = await addEntries(date, mealNow(), items);
    onAdded(es);
    setIds((cur) => [...cur, ...es.map((e) => e.id)]);
    return es;
  };
  const send = async (said: string) => {
    setErr(''); setNote(''); setBusy(true);
    try {
      const seen = await readMeal([], said);
      const rows = rowsFor(ctx, await matchMeal(ctx.foods, ctx.recent, seen, said, []));
      if (!open.current) return;
      const items = itemsOf(rows);
      if (!items.length) return setErr('לא מצאתי אוכל במה שנאמר. אפשר לתקן את הטקסט ולנסות שוב.');
      if (!(await confirmAgain(logged, items))) return setNote('לא נרשם שוב. מה שרשמתם קודם נשאר ביומן.');
      const es = await log(items);
      setParts((cur) => ({ ...cur, ...Object.fromEntries(es.filter(isDish).map((e) => [e.id, partsOf(rows, e.name)])) }));
      setOffers(offersOf(rows));
      setMissing(rows.flatMap((r) => (r.food || r.offer ? [] : [r.p.query])));
      setText(''); setTold(true);
    } catch (x: any) { setErr(x.message); } finally { setBusy(false); }
  };
  const start = () => {
    setTold(false); setErr(''); setNote(''); setListening(true); setMicOn(false);
    const kept = text.trim(); // going on after a stop adds to what's there
    const all = (said: string) => `${kept} ${said}`.trim();
    mic.current = listen(() => setMicOn(true), (said) => setText(all(said)), (said, why) => {
      setListening(false);
      setText(all(said));
      if (why === 'finished' && all(said)) void send(all(said));
      else setErr(MIC_ERRORS[why] ?? (all(said) ? IDLE : NOT_HEARD));
    });
  };
  useEffect(() => {
    open.current = true;
    if (canListen()) start();
    return () => { open.current = false; mic.current?.cancel(); };
  }, []);
  const type = (s: string) => { mic.current?.cancel(); setListening(false); setText(s); };
  const again = () => (canListen() ? start() : setTold(false));
  const remove = async (e: Entry) => {
    await client.models.Entry.delete({ id: e.id });
    onRemoved([e]);
  };
  const accept = async (r: Row) => { setOffers((cur) => cur.filter((x) => x !== r)); await log([rowItem(r)]); };

  if (told)
    return (
      <Modal title="מה אכלתי" onClose={onClose} footer={<button className="btn primary" onClick={onClose}>סיום</button>}>
        <div className="form">
          <p role="status">{added.length ? <><strong>נרשם ביומן</strong> · בערך {sum(added).kcal} קק״ל</> : 'הכול הוסר מהיומן'}</p>
          <ul className="list" aria-label="מה שנרשם">
            {added.map((e) => (
              <li key={e.id} className="row pick static">
                <button className="grow" onClick={() => onEdit(e)}><span className="grow"><span className="sr-only">שינוי כמות: </span>{e.name}<small className="muted">{amountLabel(e)}</small>{parts[e.id] && partsFor(parts[e.id], e.grams).map((p, i) => <small key={i} className="muted">{p.name}: {p.grams} ג׳, {p.kcal} קק״ל</small>)}</span><Icon name="pencil" /></button>
                <b>{e.kcal}<span className="sr-only"> קק״ל</span></b>
                <button className="icon del" aria-label={`הסר: ${e.name}`} onClick={() => remove(e)}><Icon name="x" /></button>
              </li>
            ))}
          </ul>
          {missing.length > 0 && <p className="warn-text">לא מצאתי: {missing.join(', ')}</p>}
          {offers.length > 0 && <p className="muted small">אולי היה גם? רק אם רוצים:</p>}
          {offers.map((r) => <button key={r.id} className="btn" onClick={() => accept(r)}><Icon name="plus" />{r.p.text} ({rowItem(r).kcal} קק״ל)</button>)}
          <button className="btn" onClick={again}><Icon name={canListen() ? 'mic' : 'pencil'} />אכלתי עוד משהו</button>
        </div>
      </Modal>
    );
  const empty = !text.trim();
  return (
    <Modal title="מה אכלתי" onClose={onClose}>
      <div className="form">
        <div role="status" className={listening ? 'listening' : undefined}>
          {listening ? <><span className={micOn ? 'mic on' : 'mic'}><Icon name="mic" /></span><strong>{micOn ? 'מקשיב… ספרו מה אכלתם' : 'מפעיל את המיקרופון…'}</strong><span className="muted small">אפשר לעצור ולחשוב, זה יחכה לכם.</span></>
            : !busy && (note || 'אפשר לספר חופשי, גם בלי כמויות.')}
        </div>
        {busy && <Reading file={null} text="מחפש ורושם ביומן…" />}
        <label>
          <span>מה אכלתי</span>
          <textarea rows={3} maxLength={500} value={text} readOnly={busy} onChange={(e) => type(e.target.value)} placeholder="סלט עם קופסת טונה, ועוגת שוקולד עם סוכריות" autoFocus={!canListen()} />
        </label>
        {err && <p className="error" role="alert">{err}</p>}
        {listening ? <button className="btn primary" onClick={() => mic.current?.finish()}><Icon name="check" />סיימתי, לרשום ביומן</button> : !busy && <>
          <button className="btn primary" disabled={empty} aria-describedby={empty ? why : undefined} onClick={() => send(text)}>לרשום ביומן</button>
          {empty && <Why id={why}>ספרו או כתבו מה אכלתם</Why>}
          {canListen() && <button className="btn" onClick={start}><Icon name="mic" />{empty ? 'לדבר' : 'להמשיך לדבר'}</button>}
        </>}
      </div>
    </Modal>
  );
}
