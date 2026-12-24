/** The check screen: your reps on a loop, tap away the ones that aren't real. */
import { drawFigure } from './bones';
import { CONFIG } from './config';
import { frameBefore, median } from './features';
import { findReps } from './reps';
import type { Session } from './types';

/** Resolves with the rep times to keep per recording, or null if closed without saving. */
export function reviewReps(root: HTMLElement, sessions: Session[], name: string): Promise<Map<string, number[]> | null> {
  const cards = sessions.flatMap((session) =>
    findReps(session).flatMap((r) => {
      if (!r) return [];
      // Checked before? Start from your choices. Otherwise suggest dropping the odd ones.
      const keep = session.reps ? session.reps.includes(r.t) : !r.odd;
      return [{ session, t: r.t, keep }];
    }),
  );

  return new Promise((resolve) => {
    const title = document.createElement('h1');
    title.textContent = cards.length ? `Are these all ${name}s?` : 'It found no movement';
    const help = document.createElement('p');
    help.textContent = cards.length
      ? `Green ones are kept. Tap any that isn’t a ${name}, or that is cut off.`
      : 'Move on each beep, with your whole body in view.';
    const grid = document.createElement('div');
    grid.className = 'reps';
    const save = document.createElement('button');
    save.className = 'primary';
    const close = document.createElement('button');
    close.textContent = 'Cancel';
    const footer = document.createElement('footer');
    footer.append(save, close);

    const drawings = cards.map((card, i) => {
      const { frames, aspect } = card.session;
      const from = card.t - CONFIG.windowMs / 2;
      const clip = frames.slice(Math.max(0, frameBefore(frames, from)), frameBefore(frames, from + CONFIG.windowMs) + 1);
      const cx = median(clip.map((f) => (f.landmarks[23].x + f.landmarks[24].x) / 2));
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 320;
      const text = document.createElement('span');
      const button = document.createElement('button');
      button.className = 'rep';
      button.append(canvas, text);
      const show = () => {
        button.setAttribute('aria-pressed', String(card.keep));
        text.textContent = `${i + 1}. ${card.keep ? 'Keep' : 'Removed'}`;
        const n = cards.filter((c) => c.keep).length;
        save.textContent = `Keep ${n}`;
      };
      button.onclick = () => {
        card.keep = !card.keep;
        show();
      };
      show();
      grid.append(button);
      const c = canvas.getContext('2d')!;
      return (ms: number) => {
        const f = clip[Math.max(0, frameBefore(clip, from + ms))];
        if (f) drawFigure(c, f.landmarks, aspect, cx, card.keep ? '#00a862' : '#a0a0ad');
      };
    });

    let running = true;
    const loop = (now: number) => {
      if (!running) return;
      // Hold the last pose for a moment, so you can see where each loop starts.
      const ms = Math.min(CONFIG.windowMs, now % (CONFIG.windowMs + 400));
      drawings.forEach((draw) => draw(ms));
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);

    const finish = (result: Map<string, number[]> | null) => {
      running = false;
      root.hidden = true;
      root.replaceChildren();
      resolve(result);
    };
    save.hidden = !cards.length;
    save.onclick = () =>
      finish(new Map(sessions.map((s) => [s.id, cards.filter((c) => c.session === s && c.keep).map((c) => c.t)])));
    close.onclick = () => finish(null);
    root.replaceChildren(title, help, grid, footer);
    root.hidden = false;
  });
}
