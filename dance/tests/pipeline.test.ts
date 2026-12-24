import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/config';
import { windowFeatures } from '../src/features';
import { LABELS, MOVEMENTS } from '../src/movements';
import { Net } from '../src/net';
import { findReps } from '../src/reps';
import { Spotter, type Hit } from '../src/spotter';
import { focusOn, split, trainAndTest } from '../src/train';
import { dance, recording, seeded } from './synth';

const frames = recording('chapa', 1).frames;
const farther = (k: number, dx: number) =>
  frames.map((f) => ({
    t: f.t,
    landmarks: f.landmarks.map((p) => ({ ...p, x: 0.5 + (p.x - 0.5) * k + dx, y: 0.5 + (p.y - 0.5) * k })),
  }));
const biggestGap = (a: Float32Array, b: Float32Array) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));

describe('features', () => {
  it('are the same near or far, left or right of the picture', () => {
    const a = windowFeatures(frames, 4 / 3, 3000)!;
    expect(biggestGap(a, windowFeatures(farther(0.5, 0.2), 4 / 3, 3000)!)).toBeLessThan(1e-3);
  });

  it('mirror a left movement into a right one', () => {
    const swap: Record<number, number> = {};
    for (const [l, r] of [[7, 8], [11, 12], [13, 14], [15, 16], [23, 24], [25, 26], [27, 28], [31, 32]]) {
      swap[l] = r;
      swap[r] = l;
    }
    const flipped = frames.map((f) => ({
      t: f.t,
      landmarks: f.landmarks.map((_, i) => ({ ...f.landmarks[swap[i] ?? i], x: 1 - f.landmarks[swap[i] ?? i].x })),
    }));
    const a = windowFeatures(frames, 4 / 3, 3000, { mirror: true })!;
    expect(biggestGap(a, windowFeatures(flipped, 4 / 3, 3000)!)).toBeLessThan(1e-3);
  });

  it('refuse a window where tracking was lost', () => {
    const holed = frames.filter((f) => f.t < 2300 || f.t > 2700);
    expect(windowFeatures(holed, 4 / 3, 3000)).toBeNull();
    expect(windowFeatures(frames, 4 / 3, 500)).toBeNull();
  });
});

describe('finding reps after the beep', () => {
  it('finds every rep of every movement', () => {
    for (const m of MOVEMENTS) expect(findReps(recording(m.id, 5)).filter((r) => r && !r.odd).length).toBeGreaterThanOrEqual(9);
  });

  it('finds none when you stood still', () => {
    const still = recording('chapa', 5);
    still.frames = still.frames.map((f) => ({ ...f, landmarks: still.frames[0].landmarks }));
    expect(findReps(still).every((r) => r === null)).toBe(true);
  });

  it('never counts one rep twice', () => {
    const times = findReps(recording('chapa', 6)).flatMap((r) => (r ? [r.t] : []));
    for (const a of times) for (const b of times) if (a !== b) expect(Math.abs(a - b)).toBeGreaterThanOrEqual(CONFIG.rep.apartMs);
  });
});

it('trusts the reps you confirmed over its own guess', () => {
  const s = { ...recording('chapa', 1), reps: [2000, 5000] };
  const { study, test } = split([s]);
  expect([...study, ...test].flatMap((x) => x.reps)).toEqual([2000, 5000]);
});

it('teaching one movement turns the others into counter-examples', () => {
  const [a, b] = focusOn([recording('chapa', 1), recording('hombro', 2)], 'chapa');
  expect([a.label, b.label, b.cues.length]).toEqual(['chapa', 'none', 0]);
});

it('network survives saving and loading', () => {
  const net = new Net(8, 5, 3, seeded(1));
  const x = Float32Array.from([1, 0, -1, 2, 0.5, 0, 0, 1]);
  const back = Net.from(JSON.parse(JSON.stringify(net)));
  expect(biggestGap(net.predict(x), back.predict(x))).toBeLessThan(1e-3);
});

it('never tests on footage it studied', () => {
  const { study, test } = split([recording('chapa', 1), recording('none', 2), recording('hombro', 3), recording('hombro', 4)]);
  for (const a of study)
    for (const b of test) if (a.session.id === b.session.id) expect(a.to <= b.from || b.to <= a.from).toBe(true);
});

it('spots movements thrown into a dance it has never seen', { timeout: 180_000 }, async () => {
  const sessions = LABELS.flatMap((l, i) => [recording(l, 10 + i), recording(l, 30 + i)]);
  const { net, report } = await trainAndTest(sessions, () => {}, seeded(7));
  expect(report.moves).toHaveLength(6);

  let caught = 0;
  let invented = 0;
  let total = 0;
  for (const seed of [101, 102, 103]) {
    const reps = Array.from({ length: 18 }, (_, i) => ({ label: MOVEMENTS[(i * 5) % 6].id, t: 4000 + i * 4000 }));
    const spotter = new Spotter(net, 4 / 3);
    const hits = dance({ seed, ms: 80_000, groove: 0.3, reps }).map((f) => spotter.push(f)).filter((h): h is Hit => !!h);
    const good = hits.filter((h) => reps.some((r) => r.label === h.label && Math.abs(h.t - CONFIG.windowMs / 2 - r.t) < 800));
    caught += good.length;
    invented += hits.length - good.length;
    total += reps.length;
  }
  expect(caught / total).toBeGreaterThan(0.8);
  expect(invented).toBeLessThanOrEqual(5);
});
