// The browser's own speech recognition, in Hebrew. Android Chrome and iPhone Safari send the sound to Google or Apple
// to turn into text; the app gets only the text. Not in every browser (Firefox), so callers keep a text field too.
type Heard = { results: ArrayLike<ArrayLike<{ transcript: string }>> };
type Recognition = {
  lang: string; interimResults: boolean;
  onstart: (() => void) | null; onresult: ((e: Heard) => void) | null; onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null;
  start(): void; abort(): void;
};
type Maker = new () => Recognition;
const maker = () => {
  const w = window as unknown as { SpeechRecognition?: Maker; webkitSpeechRecognition?: Maker };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};
export const canListen = () => !!maker();

const START_MS = 10_000; // nothing heard at all
const PAUSE_MS = 3_000; // quiet after words; iPhones sometimes never say that they stopped
// Listens until a pause. `onStart`: the microphone is really on (the first time, the browser asks for permission before). `onText` gets the words so far; `onDone` is called once, with the error's code if there was one.
export function listen(onStart: () => void, onText: (text: string) => void, onDone: (text: string, error?: string) => void) {
  const rec = new (maker()!)();
  let text = '', timer = 0, over = false;
  const cancel = () => { over = true; clearTimeout(timer); rec.abort(); };
  const finish = (error?: string) => { if (over) return; cancel(); onDone(text, error); };
  const wait = (ms: number) => { clearTimeout(timer); timer = window.setTimeout(finish, ms); };
  rec.lang = 'he-IL';
  rec.interimResults = true;
  rec.onstart = () => { if (over) return; onStart(); wait(START_MS); };
  rec.onresult = (e) => {
    if (over) return;
    text = Array.from(e.results, (r) => r[0].transcript.trim()).join(' ').trim();
    onText(text);
    wait(PAUSE_MS);
  };
  rec.onerror = (e) => finish(e.error);
  rec.onend = () => finish();
  try { rec.start(); } catch { queueMicrotask(() => finish('start')); }
  return { finish: () => finish(), cancel };
}
