/**
 * Lesson 4: training and testing.
 * The test uses recordings the model never saw. Testing on what it studied would only measure memory.
 */
import { CONFIG } from './config';
import { FEATURE_COUNT, windowFeatures } from './features';
import { LABELS, NONE } from './movements';
import { Net } from './net';
import { findReps } from './reps';
import { Spotter } from './spotter';
import type { Label, MovementId, Session } from './types';

/** A stretch of one recording, with its reps. Only whole stretches are held back for testing. */
export type Span = { session: Session; from: number; to: number; reps: number[]; missed: number[] };

function span(session: Session, from: number, to: number): Span {
  const inside = (t: number) => t >= from && t < to;
  // What you confirmed always wins over what the app guessed.
  if (session.reps) return { session, from, to, reps: session.reps.filter(inside), missed: [] };
  const found = findReps(session);
  return {
    session,
    from,
    to,
    reps: found.flatMap((r) => (r && !r.odd && inside(r.t) ? [r.t] : [])),
    missed: session.cues.filter((c, i) => (!found[i] || found[i]!.odd) && inside(c)),
  };
}

const whole = (s: Session) => span(s, s.frames[0].t, s.frames[s.frames.length - 1].t + 1);

/** Teach one movement: everything else you recorded becomes an example of "not that". */
export const focusOn = (sessions: Session[], id: MovementId): Session[] =>
  sessions.map((s) => (s.label === id ? s : { ...s, label: 'none', cues: [], reps: [] }));

/** Hold back the last quarter of every recording for the test. */
export function split(sessions: Session[]): { study: Span[]; test: Span[] } {
  const study: Span[] = [];
  const test: Span[] = [];
  for (const s of sessions) {
    if (s.frames.length < 2) continue;
    const { from, to, reps } = whole(s);
    // Cut halfway between two reps, never through one.
    const n = Math.floor(reps.length * 0.75);
    const cut = reps.length > 1 ? (reps[n - 1] + reps[n]) / 2 : from + (to - from) * 0.75;
    study.push(span(s, from, cut));
    test.push(span(s, cut, to));
  }
  return { study, test };
}

type Centre = { span: Span; t: number };

/** Window centres to learn from: every rep, plus everything clearly not a rep. */
function centres(spans: Span[]): Centre[][] {
  const byClass: Centre[][] = LABELS.map(() => []);
  const half = CONFIG.windowMs / 2;
  for (const s of spans) {
    for (const t of s.reps) byClass[LABELS.indexOf(s.session.label)].push({ span: s, t });
    for (let t = s.from + half; t <= s.to - half; t += 150) {
      const nearRep = s.reps.some((r) => Math.abs(r - t) < CONFIG.training.clearOfRepMs);
      // A beep with no clear rep might still hide one, so don't teach it as "none".
      const unsure = s.missed.some((c) => t > c - half && t < c + CONFIG.rep.searchMs + half);
      if (!nearRep && !unsure) byClass[NONE].push({ span: s, t });
    }
  }
  return byClass;
}

/** Add how a dance window moves around its own average pose, leaving the pose itself out. */
function addMotion(x: Float32Array, dance: Float32Array, amount: number) {
  const perStep = x.length / CONFIG.steps;
  for (let i = 0; i < perStep; i++) {
    let mean = 0;
    for (let s = 0; s < CONFIG.steps; s++) mean += dance[s * perStep + i] / CONFIG.steps;
    for (let s = 0; s < CONFIG.steps; s++) x[s * perStep + i] += (dance[s * perStep + i] - mean) * amount;
  }
}

const pause = () => new Promise((r) => setTimeout(r));

export async function train(
  spans: Span[],
  onProgress: (share: number) => void = () => {},
  random: () => number = Math.random,
): Promise<Net> {
  const T = CONFIG.training;
  const net = new Net(FEATURE_COUNT, T.hidden, LABELS.length, random);
  const byClass = centres(spans);
  const moves = byClass.flatMap((c, i) => (i !== NONE && c.length ? [i] : []));
  if (!moves.length || !byClass[NONE].length) throw new Error('Record at least one movement and some dancing first.');

  const pick = <V>(list: V[]) => list[Math.floor(random() * list.length)];
  const jitter = (size: number) => (random() * 2 - 1) * size;

  /** One random training example, varied a little every time it comes up. */
  function example(): { x: Float32Array; label: number } | null {
    const label = random() < T.noneShare ? NONE : pick(moves);
    const { span: s, t } = pick(byClass[label]);
    const lengthMs = CONFIG.windowMs * (1 + jitter(T.speed));
    const end = t + jitter(T.shiftMs) + lengthMs / 2;
    if (end - lengthMs < s.from - CONFIG.windowMs / 2 || end > s.to + CONFIG.windowMs / 2) return null;
    // Mirroring teaches the left side from the right side, for free.
    const x = windowFeatures(s.session.frames, s.session.aspect, end, { lengthMs, mirror: random() < 0.5 });
    if (!x) return null;
    // Clean reps come from a calm body. Without this, "calm" itself becomes the clue and reps
    // inside a dance are missed. So add some dance motion on top of most of them.
    if (label !== NONE && random() < T.blendShare) {
      const d = pick(byClass[NONE]);
      const groove = windowFeatures(d.span.session.frames, d.span.session.aspect, d.t + CONFIG.windowMs / 2);
      if (groove) addMotion(x, groove, random() * T.blendMax);
    }
    for (let i = 0; i < x.length; i++) x[i] += jitter(T.noise);
    return { x, label };
  }

  const sample = Array.from({ length: 800 }, example).flatMap((e) => (e ? [e.x] : []));
  if (sample.length < 200) throw new Error('Too little usable tracking. Record again with your whole body in view.');
  net.normaliseFrom(sample, T.spreadFloor);

  let lastPause = Date.now();
  let inBatch = 0;
  for (let n = 1; n <= T.examples; n++) {
    const e = example();
    if (e) {
      net.learn(e.x, e.label);
      inBatch++;
    }
    if (n % T.batch === 0 && inBatch) {
      // Big steps first, small careful ones at the end.
      net.update(inBatch, T.learningRate * (1 - (0.95 * n) / T.examples), T.weightDecay);
      inBatch = 0;
    }
    if (Date.now() - lastPause > 30) {
      onProgress(n / T.examples);
      await pause();
      lastPause = Date.now();
    }
  }
  return net;
}

export type Report = {
  moves: { label: MovementId; reps: number; caught: number }[];
  /** Hits that matched no rep of the right movement. */
  invented: number;
  /** Which movement was called when another was done, e.g. "hombro → cabeca". */
  mixUps: Record<string, number>;
  testedSeconds: number;
};

/** Play the held-back recordings through the real spotter, exactly as a live dance would be. */
export function evaluate(net: Net, test: Span[]): Report {
  const report: Report = { moves: [], invented: 0, mixUps: {}, testedSeconds: 0 };
  const totals = new Map<Label, { reps: number; caught: number }>();
  for (const s of test) {
    const spotter = new Spotter(net, s.session.aspect);
    const left = [...s.reps];
    const total = totals.get(s.session.label) ?? { reps: 0, caught: 0 };
    total.reps += s.reps.length;
    for (const frame of s.session.frames) {
      if (frame.t < s.from || frame.t >= s.to) continue;
      const hit = spotter.push(frame);
      if (!hit) continue;
      const centre = hit.t - CONFIG.windowMs / 2;
      const near = left.findIndex((r) => Math.abs(r - centre) < 800);
      if (near >= 0 && hit.label === s.session.label) {
        total.caught++;
        left.splice(near, 1);
      } else {
        report.invented++;
        if (near >= 0) {
          const key = `${s.session.label} → ${hit.label}`;
          report.mixUps[key] = (report.mixUps[key] ?? 0) + 1;
        }
      }
    }
    totals.set(s.session.label, total);
    report.testedSeconds += (s.to - s.from) / 1000;
  }
  for (const [label, t] of totals) if (label !== 'none') report.moves.push({ label, ...t });
  return report;
}

/** Test honestly on held-back recordings, then train the model you'll dance with on everything. */
export async function trainAndTest(
  sessions: Session[],
  onProgress: (share: number) => void = () => {},
  random: () => number = Math.random,
) {
  const { study, test } = split(sessions);
  const report = evaluate(await train(study, (p) => onProgress(p / 2), random), test);
  const net = await train(sessions.filter((s) => s.frames.length > 1).map(whole), (p) => onProgress(0.5 + p / 2), random);
  return { net, report };
}
