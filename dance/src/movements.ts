import type { Label, MovementId } from './types';

export type Movement = {
  id: MovementId;
  name: string;
  kind: 'fundamento' | 'jump';
  /** Time between beeps while recording. Jumps need longer to get back into place. */
  repEveryMs: number;
};

export const MOVEMENTS: Movement[] = [
  { id: 'chapa', name: 'Chapa', kind: 'fundamento', repEveryMs: 3000 },
  { id: 'hombro', name: 'Hombro', kind: 'fundamento', repEveryMs: 3000 },
  { id: 'cabeca', name: 'Cabeça', kind: 'fundamento', repEveryMs: 3000 },
  { id: 'skater', name: 'Lateral Skater Jump', kind: 'jump', repEveryMs: 5000 },
  { id: 'boxjump', name: '1-2 Box Jump', kind: 'jump', repEveryMs: 5000 },
  { id: 'straddle', name: 'Low Box Straddle Jump', kind: 'jump', repEveryMs: 5000 },
];

/** Class order for the network's outputs. "none" is a class of its own: dancing, walking, resting. */
export const LABELS: Label[] = [...MOVEMENTS.map((m) => m.id), 'none'];
export const NONE = LABELS.indexOf('none');

export const nameOf = (label: Label) => MOVEMENTS.find((m) => m.id === label)?.name ?? 'Dancing';

/** The one movement the screens teach for now. The other five wait until this one works well. */
export const FOCUS: MovementId = 'chapa';
