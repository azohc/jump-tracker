# play alta: dance

Dance in front of your laptop and sneak in fundamentos and jumps. The app calls out the ones it recognises.

It knows six, once you teach it: chapa, hombro, cabeça, Lateral Skater Jump, 1-2 Box Jump and Low Box
Straddle Jump. **It starts empty.** You record, it trains in your browser, you dance.

## Run it

Needs Node 22 or newer and Chrome or Chromium.

```
npm install
npm run dev
```

Open the `localhost` address it prints.

## Use it

1. **Record.** Tap a movement, step back, do one rep per beep. Mix left and right. Do 3 rounds of each,
   and vary your spot, angle and clothes. The skeleton is green when your whole body is visible.
2. **Record dancing**, 3 rounds or more, with none of the six in it. This teaches it what to ignore.
3. **Train.** It shows how many reps it caught in recordings it had not studied.
4. **Dance.**

If it invents movements, record more dancing that looks like what fooled it. If it misses one, record
more of that one, less cleanly.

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
| 2 | `src/reps.ts` | Get labelled examples from beeps |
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
