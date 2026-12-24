import { CONFIG } from './config';
import { BONES } from './bones';
import { wholeBodyVisible } from './features';
import { FOCUS, LABELS, MOVEMENTS, nameOf } from './movements';
import { Net } from './net';
import { startCamera, startPose, type Pose } from './pose';
import { reviewReps } from './review';
import { Spotter } from './spotter';
import * as store from './store';
import { focusOn, trainAndTest } from './train';
import type { Label, PoseFrame, Session } from './types';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const video = $<HTMLVideoElement>('video');
const overlay = $<HTMLCanvasElement>('overlay');
const message = $('message');
const tally = $('tally');
const panel = $('panel');
const review = $('review');
const speed = $('speed');
const sureness = $('sureness');
const bar = $('bar');
const stop = $('stop');
const file = $<HTMLInputElement>('file');

let sessions: Session[] = [];
let model: store.SavedModel | undefined;
let notice = '';
let onFrame: ((f: PoseFrame | null) => void) | null = null;
let pose: Pose | null = null;

// ---------- Stage ----------

function say(big = '', small = '', hit = false) {
  message.className = hit ? 'message hit' : 'message';
  message.replaceChildren(big);
  if (small) message.append(Object.assign(document.createElement('small'), { textContent: small }));
}

function drawBody(f: PoseFrame | null) {
  if (overlay.width !== video.videoWidth) {
    overlay.width = video.videoWidth;
    overlay.height = video.videoHeight;
  }
  const c = overlay.getContext('2d')!;
  c.clearRect(0, 0, overlay.width, overlay.height);
  if (!f) return;
  c.strokeStyle = wholeBodyVisible(f) ? '#00a862' : '#a0a0ad';
  c.lineWidth = overlay.height / 120;
  c.lineCap = 'round';
  for (const [a, b] of BONES) {
    const [p, q] = [f.landmarks[a], f.landmarks[b]];
    c.beginPath();
    c.moveTo(p.x * overlay.width, p.y * overlay.height);
    c.lineTo(q.x * overlay.width, q.y * overlay.height);
    c.stroke();
  }
}

let audio: AudioContext | null = null;
function beep(pitch: number, seconds = 0.15) {
  audio ??= new AudioContext();
  const tone = audio.createOscillator();
  const volume = audio.createGain();
  tone.frequency.value = pitch;
  volume.gain.setValueAtTime(0.4, audio.currentTime);
  volume.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + seconds);
  tone.connect(volume).connect(audio.destination);
  tone.start();
  tone.stop(audio.currentTime + seconds);
}

async function ensureCamera() {
  if (pose) return;
  say('', 'Starting camera…');
  await startCamera(video);
  pose = await startPose(video, (f) => {
    drawBody(f);
    if (pose?.speed) speed.textContent = `camera ${pose.speed.camera} fps, tracked ${pose.speed.tracked} fps`;
    onFrame?.(f);
  });
}

/** Full-screen until `finished` or Stop. Resolves true if it ran to the end. */
async function live(loop: (finish: () => void) => void): Promise<boolean> {
  document.body.classList.add('live');
  stop.hidden = false;
  const lock = await navigator.wakeLock?.request('screen').catch(() => null);
  const done = await new Promise<boolean>((resolve) => {
    stop.onclick = () => resolve(false);
    loop(() => resolve(true));
  });
  onFrame = null;
  void lock?.release();
  stop.hidden = true;
  tally.textContent = '';
  sureness.hidden = true;
  say();
  document.body.classList.remove('live');
  return done;
}

// ---------- Record ----------

async function record(label: Label) {
  await ensureCamera();
  audio ??= new AudioContext(); // must start from a tap
  const { countdownMs, reps, danceMs, tailMs } = CONFIG.recording;
  const every = MOVEMENTS.find((m) => m.id === label)?.repEveryMs;
  const total = every ? reps * every + tailMs : danceMs;
  const frames: PoseFrame[] = [];
  const cues: number[] = [];
  let begin: number | null = null;
  let visibleSince: number | null = null;
  let count = -1;

  const finished = await live((finish) => {
    say('Step back', 'Whole body in view');
    onFrame = (f) => {
      // Before starting, wait for the whole body, then count down so you can settle.
      if (begin === null) {
        if (!f || !wholeBodyVisible(f)) {
          visibleSince = null;
          say('Step back', 'Whole body in view');
          return;
        }
        visibleSince ??= f.t;
        const left = Math.ceil((countdownMs - (f.t - visibleSince)) / 1000);
        if (left > 0) {
          say(String(left), every ? `${nameOf(label)}: one on every beep` : `Dance, walk, wave your arms. Anything but a ${nameOf(FOCUS).toLowerCase()}`);
          return;
        }
        begin = f.t;
      }
      if (!f) return;
      const at = f.t - begin;
      if (at >= total) {
        beep(440, 0.6);
        finish();
        return;
      }
      frames.push(f);
      if (!every) {
        say('', `${Math.ceil((total - at) / 1000)} s`);
        return;
      }
      const n = Math.floor(at / every);
      if (n > count && n < reps) {
        count = n;
        cues.push(f.t);
        beep(880);
        say(String(n + 1), `of ${reps}`);
      }
    };
  });
  if (!finished) {
    notice = 'Stopped, nothing saved.';
    return;
  }

  const session: Session = {
    id: crypto.randomUUID(),
    label,
    createdAt: new Date().toISOString(),
    aspect: video.videoWidth / video.videoHeight,
    cues,
    frames,
  };
  await store.saveSession(session);
  sessions.push(session);
  if (every) await check();
  else notice = 'Saved. That teaches it what to ignore.';
}

// ---------- Check ----------

const focusSessions = () => sessions.filter((s) => s.label === FOCUS);

/** Show every rep of the movement and keep only the ones you agree with. */
async function check() {
  const mine = focusSessions();
  const kept = await reviewReps(review, mine, nameOf(FOCUS).toLowerCase());
  if (!kept) {
    notice = 'Closed without saving your choices.';
    return;
  }
  for (const s of mine) {
    s.reps = kept.get(s.id)!;
    await store.saveSession(s);
  }
  const good = mine.reduce((n, s) => n + s.reps!.length, 0);
  notice = good ? `${good} good ${good === 1 ? 'example' : 'examples'} to learn from.` : 'No examples kept. Record another round.';
}

// ---------- Train ----------

async function learn() {
  if (pose) pose.paused = true; // give training the whole processor
  const { net, report } = await trainAndTest(focusOn(sessions, FOCUS), (p) => say(`${Math.round(p * 100)}%`, 'Learning')).finally(() => {
    if (pose) pose.paused = false;
  });
  model = { net: net.toJSON(), report, trainedAt: new Date().toISOString(), sessions: sessions.length, focus: FOCUS };
  await store.saveModel(model);
  notice = 'It has learned. Now try to fool it.';
}

// ---------- Dance ----------

async function dance() {
  if (!model) return;
  await ensureCamera();
  const spotter = new Spotter(Net.from(model.net), video.videoWidth / video.videoHeight);
  const name = nameOf(FOCUS);
  const mine = LABELS.indexOf(FOCUS);
  let count = 0;
  let clearAt = 0;
  await live(() => {
    sureness.hidden = false;
    $('surenessName').textContent = name;
    onFrame = (f) => {
      if (!f || !wholeBodyVisible(f)) {
        bar.style.width = '0%';
        if (performance.now() > clearAt) say('', 'Step back, whole body in view');
        return;
      }
      const hit = spotter.push(f);
      const share = Math.round((spotter.latest?.[mine] ?? 0) * 100);
      bar.style.width = `${share}%`;
      $('surenessValue').textContent = `${share}%`;
      if (hit?.label === FOCUS) {
        tally.textContent = `${++count} so far`;
        say(name, '', true);
        clearAt = performance.now() + 1200;
      } else if (performance.now() > clearAt) say();
    };
  });
  notice = `It counted ${count}. If it missed some or made some up, record another round and learn again.`;
}

// ---------- Backup ----------

function exportAll() {
  const blob = new Blob([JSON.stringify({ sessions, model })], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `play-alta-dance-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

async function importAll() {
  const chosen = file.files?.[0];
  file.value = '';
  if (!chosen) return;
  const data = JSON.parse(await chosen.text()) as { sessions?: Session[]; model?: store.SavedModel };
  if (!Array.isArray(data.sessions)) throw new Error('That file has no recordings in it.');
  for (const s of data.sessions) await store.saveSession(s);
  if (data.model) await store.saveModel((model = data.model));
  sessions = await store.allSessions();
  notice = `Loaded ${data.sessions.length} recordings.`;
}

// ---------- Panel ----------

let busy = false;
/** Run one thing at a time, and show what went wrong instead of failing silently. */
async function act(job: () => Promise<void> | void) {
  if (busy) return;
  busy = true;
  notice = '';
  render();
  try {
    await job();
  } catch (e) {
    const denied = e instanceof DOMException && e.name === 'NotAllowedError';
    notice = denied ? 'Camera blocked. Allow it in the browser’s address bar and try again.' : String((e as Error).message ?? e);
  }
  busy = false;
  say();
  render();
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = '') {
  const e = document.createElement(tag);
  e.textContent = text;
  if (className) e.className = className;
  return e;
}
function button(text: string, job: () => Promise<void> | void, className = '', enabled = true) {
  const b = el('button', text, className);
  b.disabled = busy || !enabled;
  b.onclick = () => void act(job);
  return b;
}
function row(...items: HTMLElement[]) {
  const r = el('div', '', 'row');
  r.append(...items);
  return r;
}

type Step = { title: string; why: string; status: string; label: string; run: () => Promise<void>; done: boolean; ready: boolean };

function steps(): Step[] {
  const name = nameOf(FOCUS).toLowerCase();
  const mine = focusSessions();
  const good = mine.reduce((n, s) => n + (s.reps?.length ?? 0), 0);
  const unchecked = mine.some((s) => !s.reps);
  const others = sessions.filter((s) => s.label !== FOCUS).length;
  const fresh = model?.focus === FOCUS;
  const report = fresh ? model!.report.moves.find((m) => m.label === FOCUS) : undefined;
  return [
    {
      title: `Show it a ${name}`,
      why: `Do one ${name} on each beep, 10 times. Use both legs.`,
      status: mine.length ? `${mine.length} ${mine.length === 1 ? 'round' : 'rounds'}` : '',
      label: mine.length ? 'Another round' : 'Start',
      run: () => record(FOCUS),
      done: mine.length > 0,
      ready: true,
    },
    {
      title: 'Check what it saw',
      why: 'Remove anything that isn’t one. It believes whatever you leave in.',
      status: good && !unchecked ? `${good} good` : '',
      label: unchecked || !mine.length ? 'Check' : 'Check again',
      run: check,
      done: mine.length > 0 && !unchecked,
      ready: mine.length > 0,
    },
    {
      title: `Show it what isn’t a ${name}`,
      why: 'Dance for a minute, so it learns what to ignore.',
      status: others ? `${others} ${others === 1 ? 'round' : 'rounds'}` : '',
      label: others ? 'Another minute' : 'Start',
      run: () => record('none'),
      done: others > 0,
      ready: true,
    },
    {
      title: 'Let it learn',
      why: report
        ? `Quick test on parts it hadn’t studied: caught ${report.caught} of ${report.reps}, false alarms ${model!.report.invented}.`
        : 'It guesses, checks the answer and adjusts, 24,000 times.',
      status: '',
      label: fresh ? 'Learn again' : 'Learn',
      run: learn,
      done: fresh,
      ready: good > 1 && !unchecked && others > 0,
    },
    {
      title: 'Try to fool it',
      why: `Dance and sneak in a ${name}. The bar shows how sure it is.`,
      status: '',
      label: 'Dance',
      run: dance,
      done: false,
      ready: fresh,
    },
  ];
}

function render() {
  panel.replaceChildren(el('h1', `Teach it: ${nameOf(FOCUS).toLowerCase()}`));
  if (notice) panel.append(el('p', notice, 'notice'));
  const list = steps();
  const next = list.findIndex((s) => !s.done);
  list.forEach((s, i) => {
    const box = el('section', '', i === next ? 'step next' : 'step');
    const head = el('h2', `${i + 1}. ${s.title}`);
    if (s.status) head.append(el('span', s.status));
    box.append(head, el('p', s.why), button(s.label, s.run, i === next ? 'primary' : '', s.ready));
    panel.append(box);
  });
  panel.append(
    el('p', 'Everything stays in this browser. Video is never saved.'),
    row(button('Export', exportAll, '', sessions.length > 0), button('Import', () => file.click())),
  );
  if (!pose && !busy) say('', 'The camera starts when you do.');
}

file.onchange = () => void act(importAll);
void act(async () => {
  sessions = await store.allSessions();
  model = await store.loadModel();
});
