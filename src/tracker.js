import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';

// Tried in order whenever the app can't hold 30 FPS.
const LEVELS = [
  { width: 640, hands: 2 },
  { width: 480, hands: 2 },
  { width: 320, hands: 2 },
  { width: 320, hands: 1 },
];

export const CONNECTIONS = HandLandmarker.HAND_CONNECTIONS;

export class Tracker {
  level = 0;
  ms = 0;
  #input = document.createElement('canvas');
  #ctx = this.#input.getContext('2d', { alpha: false });
  #lastFrame = -1;

  async load() {
    const at = (p) => new URL(p, document.baseURI).href;
    const files = await FilesetResolver.forVisionTasks(at('vendor/mediapipe'));
    const create = (delegate) => HandLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: at('models/hand_landmarker.task'), delegate },
      runningMode: 'VIDEO',
      numHands: LEVELS[0].hands,
    });
    try {
      this.landmarker = await create('GPU');
      this.delegate = 'GPU';
    } catch (e) {
      console.warn('GPU delegate unavailable, using CPU', e);
      this.landmarker = await create('CPU');
      this.delegate = 'CPU';
    }
  }

  get width() {
    return LEVELS[this.level].width;
  }

  /** @returns the landmarker result, or null if the camera has no new frame yet */
  detect(video, now) {
    if (video.readyState < 2 || video.currentTime === this.#lastFrame) return null;
    this.#lastFrame = video.currentTime;
    const start = performance.now();
    const w = Math.min(this.width, video.videoWidth);
    const h = Math.round((w * video.videoHeight) / video.videoWidth);
    if (this.#input.width !== w || this.#input.height !== h) {
      this.#input.width = w;
      this.#input.height = h;
    }
    this.#ctx.drawImage(video, 0, 0, w, h);
    const result = this.landmarker.detectForVideo(this.#input, now);
    this.ms += 0.1 * (performance.now() - start - this.ms);
    return result;
  }

  /** Drops to a cheaper setting. @returns false if already at the cheapest */
  async downgrade() {
    if (this.level === LEVELS.length - 1) return false;
    const before = LEVELS[this.level];
    const after = LEVELS[++this.level];
    if (after.hands !== before.hands) await this.landmarker.setOptions({ numHands: after.hands });
    return true;
  }
}
