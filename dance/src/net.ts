/**
 * Lesson 3: the classifier.
 * A small neural network written out in full, so nothing is hidden. Features go in, get mixed into
 * `hidden` learned patterns, and come out as one probability per movement.
 */
export type NetData = { sizes: [number, number, number]; weights: number[][]; mean: number[]; spread: number[] };

export class Net {
  /** w1: features -> patterns, b1: their offsets, w2: patterns -> movements, b2: offsets. */
  private params: Float32Array[];
  private grads: Float32Array[];
  private m: Float32Array[];
  private v: Float32Array[];
  private step = 0;
  private h: Float32Array;
  /** What each feature usually is, and how much it usually varies. */
  private mean: Float32Array;
  private spread: Float32Array;

  constructor(
    readonly inputs: number,
    readonly hidden: number,
    readonly outputs: number,
    random: () => number = Math.random,
  ) {
    const init = (n: number, from: number) =>
      Float32Array.from({ length: n }, () => (random() * 2 - 1) * Math.sqrt(3 / from));
    this.params = [
      init(inputs * hidden, inputs),
      new Float32Array(hidden),
      init(hidden * outputs, hidden),
      new Float32Array(outputs),
    ];
    const zeros = () => this.params.map((p) => new Float32Array(p.length));
    this.grads = zeros();
    this.m = zeros();
    this.v = zeros();
    this.h = new Float32Array(hidden);
    this.mean = new Float32Array(inputs);
    this.spread = new Float32Array(inputs).fill(1);
  }

  /**
   * Learn the usual value and variation of each feature. Dividing by it lets a 15 cm shoulder lift
   * count as much as a 1 m jump. The floor stops camera jitter in still points being blown up.
   */
  normaliseFrom(examples: Float32Array[], floor: number) {
    for (let i = 0; i < this.inputs; i++) {
      const mean = examples.reduce((s, x) => s + x[i], 0) / examples.length;
      const variance = examples.reduce((s, x) => s + (x[i] - mean) ** 2, 0) / examples.length;
      this.mean[i] = mean;
      this.spread[i] = Math.max(floor, Math.sqrt(variance));
    }
  }

  private normalise(x: Float32Array) {
    return x.map((v, i) => (v - this.mean[i]) / this.spread[i]);
  }

  /** Forward pass: returns probabilities that add up to 1. */
  predict(raw: Float32Array): Float32Array {
    return this.forward(this.normalise(raw));
  }

  private forward(x: Float32Array): Float32Array {
    const [w1, b1, w2, b2] = this.params;
    for (let j = 0; j < this.hidden; j++) {
      let s = b1[j];
      const row = j * this.inputs;
      for (let i = 0; i < this.inputs; i++) s += w1[row + i] * x[i];
      this.h[j] = s > 0 ? s : 0; // a pattern is either absent (0) or present by some amount
    }
    const p = new Float32Array(this.outputs);
    let max = -Infinity;
    for (let k = 0; k < this.outputs; k++) {
      let s = b2[k];
      for (let j = 0; j < this.hidden; j++) s += w2[k * this.hidden + j] * this.h[j];
      p[k] = s;
      if (s > max) max = s;
    }
    let total = 0;
    for (let k = 0; k < p.length; k++) total += p[k] = Math.exp(p[k] - max);
    for (let k = 0; k < p.length; k++) p[k] /= total;
    return p;
  }

  /** One example: guess, compare with the answer, and note how each weight should change. */
  learn(raw: Float32Array, answer: number): number {
    const x = this.normalise(raw);
    const p = this.forward(x);
    const [, , w2] = this.params;
    const [g1, gb1, g2, gb2] = this.grads;
    const back = new Float32Array(this.hidden);
    for (let k = 0; k < this.outputs; k++) {
      const error = p[k] - (k === answer ? 1 : 0);
      gb2[k] += error;
      for (let j = 0; j < this.hidden; j++) {
        g2[k * this.hidden + j] += error * this.h[j];
        back[j] += error * w2[k * this.hidden + j];
      }
    }
    for (let j = 0; j < this.hidden; j++) {
      if (this.h[j] <= 0) continue;
      gb1[j] += back[j];
      const row = j * this.inputs;
      for (let i = 0; i < this.inputs; i++) g1[row + i] += back[j] * x[i];
    }
    return -Math.log(Math.max(p[answer], 1e-9));
  }

  /** Apply the noted changes (the Adam method: steady steps, sized per weight). */
  update(batch: number, rate: number, decay: number) {
    this.step++;
    const c1 = 1 - 0.9 ** this.step;
    const c2 = 1 - 0.999 ** this.step;
    this.params.forEach((p, n) => {
      const g = this.grads[n];
      const m = this.m[n];
      const v = this.v[n];
      for (let i = 0; i < p.length; i++) {
        const gi = g[i] / batch;
        m[i] = 0.9 * m[i] + 0.1 * gi;
        v[i] = 0.999 * v[i] + 0.001 * gi * gi;
        p[i] -= rate * (m[i] / c1 / (Math.sqrt(v[i] / c2) + 1e-8) + decay * p[i]);
      }
      g.fill(0);
    });
  }

  toJSON(): NetData {
    return {
      sizes: [this.inputs, this.hidden, this.outputs],
      weights: this.params.map(short),
      mean: short(this.mean),
      spread: short(this.spread),
    };
  }

  static from(data: NetData): Net {
    const net = new Net(...data.sizes);
    net.params = data.weights.map((w) => Float32Array.from(w));
    net.mean = Float32Array.from(data.mean);
    net.spread = Float32Array.from(data.spread);
    return net;
  }
}

const short = (a: Float32Array) => Array.from(a, (v) => +v.toFixed(5));
