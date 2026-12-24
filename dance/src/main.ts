import { CONFIG } from './config';
import { wholeBodyVisible } from './features';
import { MOVEMENTS, nameOf } from './movements';
import { Net } from './net';
import { startCamera, startPose, type Pose } from './pose';
import { findReps } from './reps';
import { Spotter } from './spotter';
import * as store from './store';
import { trainAndTest } from './train';
import type { Label, PoseFrame, Session } from './types';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const video = $<HTMLVideoElement>('video');
const overlay = $<HTMLCanvasElement>('overlay');
const message = $('message');
const tally = $('tally');
const panel = $('panel');
const speed = $('speed');
const stop = $('stop');
const file = $<HTMLInputElement>('file');

let sessions: Session[] = [];
let model: store.SavedModel | undefined;
let notice = '';
let lastSaved: string | null = null;
let onFrame: ((f: PoseFrame | null) => void) | null = null;
let pose: Pose | null = null;

// ---------- Stage ----------

function say(big = '', small = '', hit = false) {
  message.className = hit ? 'message hit' : 'message';
  message.replaceChildren(big);
  if (small) message.append(Object.assign(document.createElement('small'), { textContent: small }));
}

const BONES = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [27, 31], [24, 26], [26, 28], [28, 32]];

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
  say();
  document.body.classList.remove('live');
  return done;
}

// ---------- Record ----------

async function record(label: Label) {
  await ensureCamera();
  audio ??= new AudioContext(); // must start from a tap
  const { countdownMs, reps, danceMs } = CONFIG.recording;
  const every = MOVEMENTS.find((m) => m.id === label)?.repEveryMs;
  const total = every ? reps * every : danceMs;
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
          say(String(left), every ? `${nameOf(label)}: one on every beep` : 'Dance, walk, stretch. No fundamentos, no jumps from the list');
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
      if (n > count) {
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
  lastSaved = session.id;
  const fps = Math.round((frames.length / total) * 1000);
  const found = findReps(session).filter((r) => r !== null).length;
  notice = `${nameOf(label)} saved${every ? `: found ${found} of ${reps} reps` : ''}. Tracking ran at ${fps} frames per second.`;
}

// ---------- Train ----------

async function learn() {
  if (pose) pose.paused = true; // give training the whole processor
  const { net, report } = await trainAndTest(sessions, (p) => say(`${Math.round(p * 100)}%`, 'Learning')).finally(() => {
    if (pose) pose.paused = false;
  });
  model = { net: net.toJSON(), report, trainedAt: new Date().toISOString(), sessions: sessions.length };
  await store.saveModel(model);
  notice = 'Trained. Test yourself: dance and sneak some in.';
}

// ---------- Dance ----------

async function dance() {
  if (!model) return;
  await ensureCamera();
  const spotter = new Spotter(Net.from(model.net), video.videoWidth / video.videoHeight);
  const counts = new Map<string, number>();
  const show = () => [...counts].map(([n, c]) => `${n} ${c}`).join('   ');
  let clearAt = 0;
  await live(() => {
    say('', 'Dance');
    onFrame = (f) => {
      if (!f || !wholeBodyVisible(f)) {
        if (performance.now() > clearAt) say('', 'Step back, whole body in view');
        return;
      }
      const hit = spotter.push(f);
      if (hit) {
        const name = nameOf(hit.label);
        counts.set(name, (counts.get(name) ?? 0) + 1);
        say(name, '', true);
        tally.textContent = show();
        clearAt = performance.now() + 1200;
      } else if (performance.now() > clearAt) say();
    };
  });
  notice = counts.size ? `Spotted: ${show()}.` : 'Spotted nothing this time.';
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
  lastSaved = null;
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

function render() {
  panel.replaceChildren(el('h1', 'play alta: dance'));
  if (notice) panel.append(el('p', notice, 'error'));
  if (lastSaved) {
    const id = lastSaved;
    panel.append(
      button('Delete that recording', async () => {
        await store.deleteSession(id);
        sessions = sessions.filter((s) => s.id !== id);
        notice = 'Deleted.';
      }),
    );
  }

  panel.append(el('h2', '1. Record'), el('p', 'Tap one, step back, move on each beep. 3 rounds of each is a good start.'));
  for (const label of [...MOVEMENTS.map((m) => m.id), 'none'] as Label[]) {
    const mine = sessions.filter((s) => s.label === label);
    const amount = mine.reduce((n, s) => n + (label === 'none' ? CONFIG.recording.danceMs / 60_000 : s.cues.length), 0);
    const b = button(nameOf(label), () => record(label), 'move');
    b.append(el('span', label === 'none' ? `${amount} min` : `${amount} reps`));
    panel.append(b);
  }

  const canTrain = sessions.some((s) => s.label === 'none') && sessions.some((s) => s.label !== 'none');
  panel.append(el('h2', '2. Train'));
  if (!canTrain) panel.append(el('p', 'Needs at least one movement and one round of dancing.'));
  panel.append(button('Train', learn, model ? '' : 'primary', canTrain));
  if (model) {
    const { report } = model;
    panel.append(el('p', 'On recordings it had not studied, it caught:'));
    const table = el('table');
    for (const m of report.moves) {
      const tr = el('tr');
      tr.append(el('td', nameOf(m.label)), el('td', `${m.caught} of ${m.reps}`));
      table.append(tr);
    }
    const tr = el('tr');
    tr.append(el('td', 'Wrong or invented'), el('td', `${report.invented} in ${Math.round(report.testedSeconds)} s`));
    table.append(tr);
    panel.append(table);
    for (const [k, n] of Object.entries(report.mixUps)) {
      const [did, said] = k.split(' → ') as Label[];
      panel.append(el('p', `Did ${nameOf(did)}, it said ${nameOf(said)}: ${n}×`));
    }
    if (model.sessions !== sessions.length) panel.append(el('p', 'Recordings have changed since. Train again to use them.'));
  }

  panel.append(el('h2', '3. Dance'), button('Dance', dance, model ? 'primary' : '', !!model));
  panel.append(
    el('h2', 'Backup'),
    el('p', 'Body points stay in this browser. Video is never saved.'),
    row(button('Export', exportAll, '', sessions.length > 0), button('Import', () => file.click())),
  );
}

file.onchange = () => void act(importAll);
void act(async () => {
  sessions = await store.allSessions();
  model = await store.loadModel();
});
