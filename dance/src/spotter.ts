/**
 * Lesson 5: spotting in real time.
 * The classifier only judges one window. The spotter slides that window along live movement and
 * decides when a run of confident guesses counts as one rep.
 */
import { CONFIG } from './config';
import { windowFeatures } from './features';
import { LABELS, NONE } from './movements';
import type { Net } from './net';
import type { MovementId, PoseFrame } from './types';

export type Hit = { label: MovementId; t: number; confidence: number };

export class Spotter {
  private frames: PoseFrame[] = [];
  private nextLook = -Infinity;
  private restUntil = -Infinity;
  /** The latest guess: one probability per movement, or null while the body isn't tracked. */
  latest: Float32Array | null = null;
  private streak = { label: -1, count: 0 };

  constructor(
    private net: Net,
    private aspect: number,
  ) {}

  push(frame: PoseFrame): Hit | null {
    this.frames.push(frame);
    const oldest = frame.t - CONFIG.windowMs - 1000;
    while (this.frames.length && this.frames[0].t < oldest) this.frames.shift();
    if (frame.t < this.nextLook) return null;
    this.nextLook = frame.t + CONFIG.spotter.everyMs;

    const x = windowFeatures(this.frames, this.aspect, frame.t);
    this.latest = x && this.net.predict(x);
    if (!this.latest) {
      this.streak = { label: -1, count: 0 };
      return null;
    }
    const p = this.latest;
    const label = p.indexOf(Math.max(...p));
    const sure = label !== NONE && p[label] >= CONFIG.spotter.minConfidence;
    this.streak = sure
      ? { label, count: this.streak.label === label ? this.streak.count + 1 : 1 }
      : { label: -1, count: 0 };

    // The rest stops one rep from being counted twice as it leaves the window.
    if (this.streak.count < CONFIG.spotter.inARow || frame.t < this.restUntil) return null;
    this.restUntil = frame.t + CONFIG.spotter.restMs;
    return { label: LABELS[label] as MovementId, t: frame.t, confidence: p[label] };
  }
}
