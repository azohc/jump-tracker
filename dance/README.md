# play alta: dance

Teach your laptop to recognise a chapa, then dance and try to fool it.

**It starts empty.** You show it examples, it learns in your browser, you test it. The code can handle five
more movements (`src/movements.ts`), but the screens teach one at a time: change `FOCUS` there to switch.

## Run it

Needs Node 22 or newer and Chrome or Chromium.

```
npm install
npm run dev
```

Open the `localhost` address it prints.

## Use it

1. **Show it a chapa.** One per beep, 10 times, both legs, whole body in view.
2. **Check what it saw.** Your reps replay as stick figures. Tap away the ones that aren't chapas.
3. **Show it what isn't a chapa.** Dance for a minute. Other movements you recorded count here too.
4. **Let it learn.** It tests itself on parts it hadn't studied.
5. **Try to fool it.** A bar shows how sure it is while you move.

If it makes chapas up, record more dancing that looks like what fooled it. If it misses some, record another
round, less cleanly.

## Speed

The corner shows two numbers. Aim for 30 on both.

- **Camera is low (about 15):** add light. On Linux, webcams often halve their speed in dim rooms; this turns
  that off, at the cost of a darker picture: `v4l2-ctl -c exposure_dynamic_framerate=0` (package `v4l-utils`).
- **Tracked is lower than camera:** the laptop can't keep up. Check that `chrome://gpu` says WebGL is
  hardware accelerated.

## How it works

```
webcam → 33 body points → features → classifier → spotter → "Chapa"
         (Google's model)            (yours)
```

Read the files in this order. Each starts with a short lesson.

| Lesson | File | Idea |
|---|---|---|
| 1 | `src/features.ts` | Make points comparable, near or far |
| 2 | `src/reps.ts` | Find the reps: the movement that repeats after each beep |
| 3 | `src/net.ts` | A neural network, written out in full |
| 4 | `src/train.ts` | Training, augmentation and honest testing |
| 5 | `src/spotter.ts` | From single guesses to live detection |

`src/config.ts` holds every number worth changing.

## Good to know

- The automated test uses stick figures. It proves the pipeline works, not that it knows footvolley.
- It judges which movement you did, not how well, and doesn't measure jumps yet.
- It only learns from the people you record.
- Video is never saved. Body points stay in the browser; use Export to back them up or move them.
- `public/models/pose_landmarker_lite.task` is Google's MediaPipe Pose Landmarker (lite).
