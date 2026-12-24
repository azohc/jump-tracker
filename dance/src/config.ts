/** Every number worth tuning, in one place. All are first guesses until tested on real recordings. */
export const CONFIG = {
  /** The classifier always looks at this much movement at once. */
  windowMs: 1500,
  /** Each window is resampled to this many moments, whatever the camera's frame rate. */
  steps: 16,
  /** A window with a hole longer than this (body lost, laptop stalled) is not used. */
  maxGapMs: 300,
  minVisibility: 0.5,

  recording: { countdownMs: 6000, reps: 10, danceMs: 60_000, tailMs: 1500 },

  /** Finding the rep after each beep. */
  rep: { searchMs: 3000, smoothMs: 500, minSpeed: 0.35, nudgeMs: 400, apartMs: 1000, oddRatio: 1.5 },

  training: {
    hidden: 48,
    examples: 24_000,
    learningRate: 0.002,
    weightDecay: 0.0005,
    batch: 32,
    /** Share of examples that are "none". High, because most of a dance is not a fundamento. */
    noneShare: 0.4,
    /** Random changes to each example, so the model learns the movement and not the recording. */
    shiftMs: 200,
    speed: 0.15,
    noise: 0.03,
    spreadFloor: 0.1,
    /** Share of reps that get dance motion mixed in, and how much of it at most. */
    blendShare: 0.7,
    blendMax: 1,
    /** "none" examples stay at least this far from any rep. */
    clearOfRepMs: 1200,
  },

  spotter: { everyMs: 80, minConfidence: 0.8, inARow: 3, restMs: 1200 },
};
