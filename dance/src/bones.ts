import type { Landmark } from './types';

/** Pairs of body points to join up when drawing. */
export const BONES = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24],
  [23, 25], [25, 27], [27, 31], [24, 26], [26, 28], [28, 32],
];

/** Draw one stick figure into a square canvas, centred on `cx`, mirrored like the camera view. */
export function drawFigure(c: CanvasRenderingContext2D, body: Landmark[], aspect: number, cx: number, colour: string) {
  const size = c.canvas.width;
  c.clearRect(0, 0, size, size);
  c.strokeStyle = c.fillStyle = colour;
  c.lineWidth = size / 50;
  c.lineCap = 'round';
  const at = (i: number): [number, number] => [size / 2 - (body[i].x - cx) * aspect * size, body[i].y * size];
  for (const [a, b] of BONES) {
    c.beginPath();
    c.moveTo(...at(a));
    c.lineTo(...at(b));
    c.stroke();
  }
  c.beginPath();
  c.arc(...at(0), size / 28, 0, Math.PI * 2);
  c.fill();
}
