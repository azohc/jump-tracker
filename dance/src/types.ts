/** One of the 33 MediaPipe body points. x and y run 0..1 across the image, y grows downward. */
export type Landmark = { x: number; y: number; z: number; visibility: number };

/** The body at one instant. `t` is the frame's own timestamp in ms, never frame number / fps. */
export type PoseFrame = { t: number; landmarks: Landmark[] };

/** One recording. `cues` are the beep times; a "none" recording has no cues. */
export type Session = {
  id: string;
  label: Label;
  createdAt: string;
  /** Image width / height, so x and y can be put on the same scale. */
  aspect: number;
  cues: number[];
  frames: PoseFrame[];
  /** The rep times you confirmed. Missing until you've checked them. */
  reps?: number[];
};

export type MovementId = 'chapa' | 'hombro' | 'cabeca' | 'skater' | 'boxjump' | 'straddle';
export type Label = MovementId | 'none';
