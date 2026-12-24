/** Webcam in, body points out. This model is already trained (by Google); we only use it. */
import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';
import type { PoseFrame } from './types';

export type Pose = { paused: boolean };

export async function startCamera(video: HTMLVideoElement) {
  if (!navigator.mediaDevices) throw new Error('The camera needs localhost or https.');
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 60 }, facingMode: 'user' },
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

  const pose: Pose = { paused: false };
  let last = -1;
  const look: VideoFrameRequestCallback = (now, info) => {
    // The time the camera took the picture; `now` only if the browser doesn't say.
    const t = info.captureTime ?? now;
    if (t > last && !pose.paused) {
      last = t;
      const body = model.detectForVideo(video, t).landmarks[0];
      onFrame(body ? { t, landmarks: body.map((p) => ({ x: p.x, y: p.y, z: p.z, visibility: p.visibility ?? 0 })) } : null);
    }
    // Asking only once we're done means a slow laptop skips frames instead of falling behind.
    video.requestVideoFrameCallback(look);
  };
  video.requestVideoFrameCallback(look);
  return pose;
}
