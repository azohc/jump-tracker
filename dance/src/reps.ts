/**
 * Lesson 2: labels.
 * A model learns from examples with the answer attached. The beep says roughly when you moved. To find
 * the exact moment we use a simple idea: the real reps look like each other, a wave or a walk doesn't.
 * It's still a guess, so you get to check it before anything is learned from it.
 */
import { CONFIG } from './config';
import { median, torsoLength, windowFeatures } from './features';
import type { PoseFrame, Session } from './types';

/** `odd` means it doesn't look like the others, so it's probably not a real rep. */
export type FoundRep = { t: number; odd: boolean };

const MOVING = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];

/** Average speed of the body between two frames, in torso lengths per second. */
function speed(a: PoseFrame, b: PoseFrame, aspect: number, scale: number) {
  const dt = (b.t - a.t) / 1000;
  if (dt <= 0 || dt * 1000 > CONFIG.maxGapMs) return 0;
  let sum = 0;
  for (const p of MOVING) {
    const u = a.landmarks[p];
    const v = b.landmarks[p];
    sum += Math.hypot((v.x - u.x) * aspect, v.y - u.y);
  }
  return sum / MOVING.length / scale / dt;
}

/** The body's speed over time, evened out so single shaky frames don't count. */
function speeds({ frames, aspect }: Session) {
  const { smoothMs } = CONFIG.rep;
  const scale = median(frames.map((f) => torsoLength(f, aspect))) || 1;
  const raw = frames.slice(1).map((f, i) => ({ t: (f.t + frames[i].t) / 2, v: speed(frames[i], f, aspect, scale) }));
  return raw.map((m) => {
    const near = raw.filter((n) => Math.abs(n.t - m.t) <= smoothMs / 2);
    return { t: m.t, v: near.reduce((s, n) => s + n.v, 0) / near.length };
  });
}
type Moment = ReturnType<typeof speeds>[number];

/** The moments that were busier than those around them. */
function bursts(smooth: Moment[]): number[] {
  const { smoothMs, minSpeed } = CONFIG.rep;
  // Judge "busy" against this recording's own peaks, so camera jitter doesn't count as movement.
  const peaks = smooth.map((m) => m.v).sort((a, b) => b - a);
  const enough = Math.max(minSpeed, (peaks[Math.floor(peaks.length * 0.05)] ?? 0) * 0.4);
  return smooth
    .filter((m) => m.v > enough && !smooth.some((n) => n.v > m.v && Math.abs(n.t - m.t) <= smoothMs / 2))
    .map((m) => m.t);
}

/** Slide a window until the movement sits in its middle. */
function centred(smooth: Moment[], t: number) {
  for (let i = 0; i < 4; i++) {
    const near = smooth.filter((m) => Math.abs(m.t - t) <= CONFIG.windowMs / 2);
    const total = near.reduce((s, m) => s + m.v ** 2, 0);
    if (total) t = near.reduce((s, m) => s + m.t * m.v ** 2, 0) / total;
  }
  return t;
}

const difference = (a: Float32Array, b: Float32Array) => Math.sqrt(a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0) / a.length);

/** How much the body moves within a window, whatever its pose. */
function movement(x: Float32Array) {
  const perStep = x.length / CONFIG.steps;
  let sum = 0;
  for (let i = 0; i < perStep; i++) {
    let mean = 0;
    for (let s = 0; s < CONFIG.steps; s++) mean += x[s * perStep + i] / CONFIG.steps;
    for (let s = 0; s < CONFIG.steps; s++) sum += (x[s * perStep + i] - mean) ** 2;
  }
  return Math.sqrt(sum / x.length);
}

/** The rep after each cue, or null where nothing moved. */
export function findReps(session: Session): (FoundRep | null)[] {
  const { frames, aspect, cues } = session;
  const at = (t: number, mirror = false) => windowFeatures(frames, aspect, t + CONFIG.windowMs / 2, { mirror });
  const smooth = speeds(session);
  const moments = bursts(smooth);
  const options = cues.map((cue, i) => {
    const until = cues[i + 1] ?? cue + CONFIG.rep.searchMs;
    return moments
      .filter((t) => t >= cue && t < until)
      .flatMap((t) => {
        const x = at(t);
        return x ? [{ t, x }] : [];
      });
  });

  // The model rep: the one that finds the closest match after most of the other beeps, left or right.
  let model: Float32Array | null = null;
  let bestScore = Infinity;
  options.forEach((mine, i) => {
    for (const o of mine) {
      const flipped = at(o.t, true)!;
      const matches = options.flatMap((others, j) =>
        j === i || !others.length ? [] : [Math.min(...others.map((n) => Math.min(difference(o.x, n.x), difference(flipped, n.x))))],
      );
      // Standing still also looks like itself, so similarity only counts relative to movement.
      const score = (matches.length ? median(matches) : 1) / (movement(o.x) + 0.01);
      if (score < bestScore) {
        bestScore = score;
        model = at(centred(smooth, o.t)) ?? o.x;
      }
    }
  });
  if (!model) return cues.map(() => null);

  // After each beep, take the moment that looks most like it, nudged until the two line up.
  const matches = options.flatMap((mine, cue) =>
    mine.flatMap((o) => {
      const tries = [];
      for (let shift = -CONFIG.rep.nudgeMs; shift <= CONFIG.rep.nudgeMs; shift += 50)
        for (const mirror of [false, true]) {
          const x = at(o.t + shift, mirror);
          if (x) tries.push({ cue, t: o.t + shift, d: difference(x, model!) });
        }
      return tries;
    }),
  );
  matches.sort((a, b) => a.d - b.d);
  // Best matches choose first, so one rep between two beeps isn't counted twice.
  const found: ({ t: number; d: number } | null)[] = cues.map(() => null);
  for (const m of matches)
    if (!found[m.cue] && !found.some((f) => f && Math.abs(f.t - m.t) < CONFIG.rep.apartMs)) found[m.cue] = m;

  const usual = median(found.flatMap((f) => (f && f.d > 0 ? [f.d] : [])));
  return found.map((f) => f && { t: f.t, odd: f.d > usual * CONFIG.rep.oddRatio });
}
