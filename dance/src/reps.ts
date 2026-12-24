/**
 * Lesson 2: labels.
 * A model learns from examples with the answer attached. The beep tells us roughly when you moved;
 * the fastest moment after it tells us exactly. That saves labelling every rep by hand.
 */
import { CONFIG } from './config';
import { median, torsoLength } from './features';
import type { PoseFrame, Session } from './types';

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

/** The time of the rep after each cue, or null where there was no clear movement. */
export function findReps(session: Session): (number | null)[] {
  const { frames, aspect, cues } = session;
  const scale = median(frames.map((f) => torsoLength(f, aspect))) || 1;
  const moments = frames.slice(1).map((f, i) => ({
    t: (f.t + frames[i].t) / 2,
    v: speed(frames[i], f, aspect, scale),
  }));

  return cues.map((cue) => {
    const near = moments.filter((m) => m.t >= cue && m.t <= cue + CONFIG.rep.searchMs);
    let best: number | null = null;
    let bestSpeed = CONFIG.rep.minSpeed;
    for (const m of near) {
      const around = near.filter((n) => Math.abs(n.t - m.t) <= CONFIG.rep.smoothMs / 2);
      const v = around.reduce((s, n) => s + n.v, 0) / around.length;
      if (v > bestSpeed) {
        bestSpeed = v;
        best = m.t;
      }
    }
    return best;
  });
}
