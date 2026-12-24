/**
 * Lesson 1: features.
 * Turns 1.5 s of body points into one fixed list of numbers the classifier can compare.
 */
import { CONFIG } from './config';
import type { PoseFrame } from './types';

/** [left, right] pairs of the MediaPipe points we use. Hands and face detail are left out as noise. */
const PAIRS = [
  [7, 8], // ears
  [11, 12], // shoulders
  [13, 14], // elbows
  [15, 16], // wrists
  [23, 24], // hips
  [25, 26], // knees
  [27, 28], // ankles
  [31, 32], // foot tips
];
const POINTS = [0, ...PAIRS.flat()];
const MIRRORED = [0, ...PAIRS.flatMap(([l, r]) => [r, l])];
/** x and y for each point, plus where the hips have travelled. */
const PER_STEP = POINTS.length * 2 + 2;
export const FEATURE_COUNT = PER_STEP * CONFIG.steps;

/** Shoulders, hips, knees and ankles: without these we can't judge a movement. */
const KEY_POINTS = [11, 12, 23, 24, 25, 26, 27, 28];
export const wholeBodyVisible = (f: PoseFrame) =>
  KEY_POINTS.every((i) => {
    const p = f.landmarks[i];
    return p && p.visibility >= CONFIG.minVisibility && p.y > -0.02 && p.y < 1.02;
  });

export const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  return s.length ? s[s.length >> 1] : 0;
};

export function torsoLength(f: PoseFrame, aspect: number) {
  const l = f.landmarks;
  const dx = ((l[11].x + l[12].x - l[23].x - l[24].x) / 2) * aspect;
  const dy = (l[11].y + l[12].y - l[23].y - l[24].y) / 2;
  return Math.hypot(dx, dy);
}

/** Index of the last frame at or before t, or -1. Frames are in time order. */
export function frameBefore(frames: PoseFrame[], t: number) {
  let lo = 0;
  let hi = frames.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (frames[mid].t <= t) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

type WindowOptions = { lengthMs?: number; mirror?: boolean };

/** Features for the window ending at `end`, or null if the body wasn't tracked throughout. */
export function windowFeatures(
  frames: PoseFrame[],
  aspect: number,
  end: number,
  { lengthMs = CONFIG.windowMs, mirror = false }: WindowOptions = {},
): Float32Array | null {
  const start = end - lengthMs;
  const first = frameBefore(frames, start);
  const last = frameBefore(frames, end);
  if (first < 0 || last <= first) return null;
  if (end - frames[last].t > CONFIG.maxGapMs) return null;
  for (let i = first; i < last; i++) if (frames[i + 1].t - frames[i].t > CONFIG.maxGapMs) return null;

  // Torso length is the ruler, so distance from the camera stops mattering.
  // The median over the window ignores moments when you bend towards the camera.
  const scale = median(frames.slice(first, last + 1).map((f) => torsoLength(f, aspect)));
  if (scale < 0.02) return null;

  const order = mirror ? MIRRORED : POINTS;
  const flip = mirror ? -1 : 1;
  const out = new Float32Array(FEATURE_COUNT);
  const hipsX: number[] = [];
  const hipsY: number[] = [];

  for (let s = 0; s < CONFIG.steps; s++) {
    const t = start + (lengthMs * s) / (CONFIG.steps - 1);
    const i = Math.max(first, frameBefore(frames, t));
    const a = frames[i];
    const b = frames[Math.min(i + 1, last)];
    const k = b.t > a.t ? Math.min(1, (t - a.t) / (b.t - a.t)) : 0;
    const x = (p: number) => (a.landmarks[p].x + (b.landmarks[p].x - a.landmarks[p].x) * k) * aspect * flip;
    const y = (p: number) => a.landmarks[p].y + (b.landmarks[p].y - a.landmarks[p].y) * k;

    const hx = (x(23) + x(24)) / 2;
    const hy = (y(23) + y(24)) / 2;
    hipsX.push(hx);
    hipsY.push(hy);
    order.forEach((p, j) => {
      out[s * PER_STEP + j * 2] = clip((x(p) - hx) / scale);
      out[s * PER_STEP + j * 2 + 1] = clip((y(p) - hy) / scale);
    });
  }

  // Measuring from the hips hides jumping and travelling, so add the hips' own path back in.
  const mx = median(hipsX);
  const my = median(hipsY);
  for (let s = 0; s < CONFIG.steps; s++) {
    out[s * PER_STEP + PER_STEP - 2] = clip((hipsX[s] - mx) / scale);
    out[s * PER_STEP + PER_STEP - 1] = clip((hipsY[s] - my) / scale);
  }
  return out;
}

const clip = (v: number) => Math.max(-4, Math.min(4, v));
