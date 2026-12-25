// The browser's own speech recognition, in Hebrew. Android Chrome and iPhone Safari send the sound to Google or Apple
// to turn into text; the app gets only the text. Not in every browser (Firefox), so callers keep a text field too.
type Heard = { results: ArrayLike<ArrayLike<{ transcript: string }>> };
type Recognition = {
  lang: string; interimResults: boolean;
  onstart: (() => void) | null; onresult: ((e: Heard) => void) | null; onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null;
  start(): void; stop(): void; abort(): void;
};
type Maker = new () => Recognition;
const maker = () => {
  const w = window as unknown as { SpeechRecognition?: Maker; webkitSpeechRecognition?: Maker };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};
export const canListen = () => !!maker();

const IDLE_MS = 60_000; // quiet this long: the microphone is turned off
const AGAIN_MS = 200; // before listening again after the browser stopped by itself
const LAST_WORDS_MS = 1_500; // how long "finished" waits for the last words to come back
// Why it stopped: the user finished, a minute of quiet, or an error's code.
export type Stopped = 'finished' | 'idle' | (string & {});
// Listens until told to finish. The browser stops by itself at every pause, so it's started again each time: a pause is
// for remembering, not the end. `onStart`: the microphone is really on (the first time, the browser asks for permission
// before). `onText` gets the words so far, `onDone` is called once.
export function listen(onStart: () => void, onText: (text: string) => void, onDone: (text: string, why: Stopped) => void) {
  let rec: Recognition | null = null;
  let before = '', now = ''; // words from before the last pause, and since
  let idle = 0, next = 0, over = false, finishing = false;
  const words = () => `${before} ${now}`.trim();
  const cancel = () => { over = true; clearTimeout(idle); clearTimeout(next); rec?.abort(); };
  const done = (why: Stopped) => { if (over) return; cancel(); onDone(words(), why); };
  const awake = () => { clearTimeout(idle); idle = window.setTimeout(() => done('idle'), IDLE_MS); };
  const start = () => {
    const r = rec = new (maker()!)();
    r.lang = 'he-IL';
    r.interimResults = true;
    r.onstart = () => { if (over) return; onStart(); if (!idle) awake(); };
    r.onresult = (e) => {
      if (over) return;
      now = Array.from(e.results, (x) => x[0].transcript.trim()).join(' ').trim();
      onText(words());
      awake();
    };
    r.onerror = (e) => { if (e.error !== 'no-speech') done(e.error); }; // nothing said yet: onend starts it again
    r.onend = () => {
      if (over) return;
      rec = null; before = words(); now = '';
      if (finishing) done('finished'); else next = window.setTimeout(start, AGAIN_MS);
    };
    try { r.start(); } catch { queueMicrotask(() => done('start')); }
  };
  const finish = () => {
    if (over || finishing) return;
    finishing = true;
    if (!rec) return done('finished'); // between two listens
    next = window.setTimeout(() => done('finished'), LAST_WORDS_MS);
    rec.stop();
  };
  start();
  return { finish, cancel };
}
