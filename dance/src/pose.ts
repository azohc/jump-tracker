/** Webcam in, body points out. This model is already trained (by Google); we only use it. */
import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';
import type { PoseFrame } from './types';

/** Frames per second: what the camera delivers, and how many of those we manage to track. */
export type Speed = { camera: number; tracked: number };
export type Pose = { paused: boolean; speed: Speed | null };

export async function startCamera(video: HTMLVideoElement) {
  if (!navigator.mediaDevices) throw new Error('The camera needs localhost or https.');
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    // Small on purpose: the pose model shrinks the picture anyway, and many webcams are only
    // fast at small sizes.
    video: { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 60 }, facingMode: 'user' },
  });
  video.srcObject = stream;
  await video.play();
}

export async function startPose(video: HTMLVideoElement, onFrame: (f: PoseFrame | null) => void): Promise<Pose> {
  const files = await FilesetResolver.forVisionTasks(new URL('wasm', document.baseURI).href);
  const create = (delegate: 'GPU' | 'CPU') =>
    PoseLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: new URL('models/pose_landmarker_lite.task', document.baseURI).href, delegate },
      runningMode: 'VIDEO',
      numPoses: 1,
    });
  const model = await create('GPU').catch(() => create('CPU'));

  const pose: Pose = { paused: false, speed: null };
  let last = -1;
  let tracked = 0;
  let since: { t: number; shown: number } | null = null;
  const look: VideoFrameRequestCallback = (now, info) => {
    // The time the camera took the picture; `now` only if the browser doesn't say.
    const t = info.captureTime ?? now;
    if (t > last && !pose.paused) {
      last = t;
      tracked++;
      const body = model.detectForVideo(video, t).landmarks[0];
      onFrame(body ? { t, landmarks: body.map((p) => ({ x: p.x, y: p.y, z: p.z, visibility: p.visibility ?? 0 })) } : null);
    }
    // presentedFrames also counts the frames we were too busy to look at.
    since ??= { t: now, shown: info.presentedFrames };
    const seconds = (now - since.t) / 1000;
    if (pose.paused) since = null;
    else if (seconds >= 1) {
      pose.speed = {
        camera: Math.round((info.presentedFrames - since.shown) / seconds),
        tracked: Math.round(tracked / seconds),
      };
      since = null;
    }
    if (!since) tracked = 0;
    // Asking only once we're done means a slow laptop skips frames instead of falling behind.
    video.requestVideoFrameCallback(look);
  };
  video.requestVideoFrameCallback(look);
  return pose;
}
