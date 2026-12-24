/** Stick figures with known movements. They prove the pipeline works, not that it knows footvolley. */
import { MOVEMENTS } from '../src/movements';
import type { Label, MovementId, PoseFrame, Session } from '../src/types';

export function seeded(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Points = Record<number, [number, number]>;
/** Standing body in torso lengths, hips at the origin, y down. */
const STAND: Points = {
  0: [0, -1.5], 7: [0.12, -1.5], 8: [-0.12, -1.5], 11: [0.35, -1], 12: [-0.35, -1],
  13: [0.5, -0.5], 14: [-0.5, -0.5], 15: [0.5, 0], 16: [-0.5, 0], 23: [0.2, 0], 24: [-0.2, 0],
  25: [0.2, 0.85], 26: [-0.2, 0.85], 27: [0.2, 1.7], 28: [-0.2, 1.7], 31: [0.25, 1.85], 32: [-0.25, 1.85],
};
const move = (p: Points, ids: number[], x: number, y: number) => ids.forEach((i) => (p[i] = [p[i][0] + x, p[i][1] + y]));
const ALL = Object.keys(STAND).map(Number);
const bump = (u: number, at = 0, w = 0.25) => Math.exp(-(((u - at) / w) ** 2));

/** u is seconds from the middle of the rep. side is 1 (left) or -1 (right). */
const SHAPES: Record<MovementId, (p: Points, u: number, side: number) => void> = {
  chapa: (p, u, side) => {
    const [knee, ankle, toe] = side > 0 ? [25, 27, 31] : [26, 28, 32];
    move(p, [knee], side * 0.4 * bump(u), -0.35 * bump(u));
    move(p, [ankle, toe], side * 0.05 * bump(u), -0.8 * bump(u));
  },
  hombro: (p, u, side) => {
    move(p, side > 0 ? [11, 13] : [12, 14], 0, -0.3 * bump(u));
    move(p, [0, 7, 8], -side * 0.2 * bump(u), 0.05 * bump(u));
    move(p, ALL.filter((i) => i < 25), 0, 0.25 * bump(u, -0.35));
  },
  cabeca: (p, u) => {
    move(p, [0, 7, 8, 11, 12], 0, 0.3 * bump(u, -0.3));
    move(p, [0, 7, 8], 0.2 * bump(u, 0.05), -0.15 * bump(u, 0.05));
    move(p, [13, 14, 15, 16], 0, -0.6 * bump(u));
  },
  skater: (p, u, side) => {
    // Leap out fast, then walk back.
    const back = 1 / (1 + Math.exp(-(u - 1.7) * 5));
    move(p, ALL, (side * 1.6 * (1 - back)) / (1 + Math.exp(-u * 9)), -0.3 * bump(u));
    move(p, side > 0 ? [26, 28, 32] : [25, 27, 31], side * 0.5 * bump(u, 0.35), -0.3 * bump(u, 0.35));
  },
  boxjump: (p, u) => {
    move(p, ALL, 0, -0.9 * bump(u, 0.1, 0.35));
    move(p, [25, 26, 27, 28, 31, 32], 0, -0.5 * bump(u, 0.1));
    move(p, [15, 16], 0, -1 * bump(u));
  },
  straddle: (p, u) => {
    move(p, ALL, 0, -0.35 * bump(u));
    move(p, [25, 27, 31], 0.6 * bump(u, 0.15), 0);
    move(p, [26, 28, 32], -0.6 * bump(u, 0.15), 0);
  },
};

type Options = { seed: number; reps?: { label: MovementId; t: number }[]; ms: number; groove?: number; fps?: number };

export function dance({ seed, reps = [], ms, groove = 0.15, fps = 30 }: Options): PoseFrame[] {
  const rnd = seeded(seed);
  const size = 0.17 + rnd() * 0.05;
  const cx = 0.45 + rnd() * 0.1;
  const styles = reps.map(() => ({ side: rnd() < 0.5 ? 1 : -1, speed: 0.85 + rnd() * 0.3, size: 0.85 + rnd() * 0.3 }));
  const f = Array.from({ length: 6 }, () => 0.3 + rnd() * 1.2);
  const frames: PoseFrame[] = [];
  for (let t = 0; t < ms; t += (1000 / fps) * (0.8 + rnd() * 0.4)) {
    if (rnd() < 0.03) continue; // dropped frame
    const p: Points = Object.fromEntries(ALL.map((i) => [i, [...STAND[i]]])) as Points;
    const s = (n: number) => Math.sin((t / 1000) * f[n] * 2 * Math.PI) * groove;
    move(p, ALL, s(0), Math.abs(s(1)) * 0.4);
    move(p, [13, 15], s(2), s(3) * 2);
    move(p, [14, 16], s(3), s(2) * 2);
    move(p, [0, 7, 8], s(4) * 0.4, 0);
    move(p, [25], s(5) * 0.5, 0);
    reps.forEach((r, i) => {
      const u = ((t - r.t) / 1000) * styles[i].speed;
      if (u < -1.2 || u > 3) return;
      const before = Object.fromEntries(ALL.map((k) => [k, [...p[k]]])) as Points;
      SHAPES[r.label](p, u, styles[i].side);
      for (const k of ALL) for (const a of [0, 1]) p[k][a] = before[k][a] + (p[k][a] - before[k][a]) * styles[i].size;
    });
    const landmarks = Array.from({ length: 33 }, (_, i) => {
      const [x, y] = p[i] ?? [0, 0];
      const n = () => (rnd() - 0.5) * 0.008;
      return { x: cx + (x * size * 3) / 4 + n(), y: 0.45 + y * size + n(), z: 0, visibility: 0.95 };
    });
    frames.push({ t, landmarks });
  }
  return frames;
}

export function recording(label: Label, seed: number, reps = 10): Session {
  const base = { id: `${label}-${seed}`, label, createdAt: `2026-01-01T00:00:${String(seed % 60).padStart(2, '0')}Z`, aspect: 4 / 3 };
  if (label === 'none') return { ...base, cues: [], frames: dance({ seed, ms: 60_000, groove: 0.35 }) };
  const every = MOVEMENTS.find((m) => m.id === label)!.repEveryMs;
  const rnd = seeded(seed + 999);
  const cues = Array.from({ length: reps }, (_, i) => 1000 + i * every);
  const frames = dance({
    seed,
    ms: 1000 + reps * every,
    groove: 0.05,
    reps: cues.map((c) => ({ label, t: c + 700 + rnd() * 700 })),
  });
  return { ...base, cues, frames };
}
