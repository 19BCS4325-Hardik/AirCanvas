// Pose classification from the 21 MediaPipe hand landmarks.
export const GESTURES = {
  draw: 'Draw',
  hover: 'Hover',
  pinch: 'Pinch',
  palm: 'Open palm',
  fist: 'Fist',
  none: '–',
};

const WRIST = 0, THUMB_IP = 3, THUMB_TIP = 4, INDEX_MCP = 5, INDEX_TIP = 8, MIDDLE_MCP = 9, PINKY_MCP = 17;
const FINGERS = [[5, 6, 8], [9, 10, 12], [13, 14, 16], [17, 18, 20]]; // [mcp, pip, tip]

// Pinch distance as a fraction of hand size. Letting go needs a wider gap than
// starting, so the pinch doesn't flicker at the threshold.
const PINCH_ON = 0.3;
const PINCH_OFF = 0.45;

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0));

/** Cosine of the bend at `b`: -1 is straight, +1 is fully folded. */
function bend(a, b, c) {
  const u = [a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0)];
  const v = [c.x - b.x, c.y - b.y, (c.z ?? 0) - (b.z ?? 0)];
  return (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (Math.hypot(...u) * Math.hypot(...v) || 1);
}

/** Palm size: the larger of palm length and (scaled) palm width, so tilting the hand matters less. */
export function handSize(p) {
  return Math.max(dist(p[WRIST], p[MIDDLE_MCP]), dist(p[INDEX_MCP], p[PINKY_MCP]) * 1.3) || 1e-6;
}

/**
 * @param image 21 points in an isotropic 2D space (e.g. pixels, not raw normalised coordinates)
 * @param world MediaPipe worldLandmarks; 3D, so fingers pointing at the camera still read as straight
 * @param wasPinching whether this hand is already pinching (applies the wider release threshold)
 */
export function classifyPose(image, world = image, wasPinching = false) {
  const flat = image.map(({ x, y }) => ({ x, y }));
  const wrist = world[WRIST];
  const [index, middle, ring, pinky] = FINGERS.map(([mcp, pip, tip]) =>
    bend(world[mcp], world[pip], world[tip]) < -0.75 && dist(world[tip], wrist) > dist(world[pip], wrist) * 1.05);

  // In a fist the thumb also rests near the index tip, but that tip is folded back to the palm.
  const reaching = dist(world[INDEX_TIP], wrist) > dist(world[INDEX_MCP], wrist) * 1.08;
  const gap = dist(flat[THUMB_TIP], flat[INDEX_TIP]) / handSize(flat);
  if (reaching && gap < (wasPinching ? PINCH_OFF : PINCH_ON)) return 'pinch';

  const size = handSize(world);
  const thumb = dist(world[THUMB_TIP], world[PINKY_MCP]) > dist(world[THUMB_IP], world[PINKY_MCP]) * 1.05
    && dist(world[THUMB_TIP], world[INDEX_MCP]) > size * 0.45;

  if (index && middle && ring && pinky) return thumb ? 'palm' : 'none';
  if (index && middle && !ring && !pinky) return 'hover';
  if (index && !middle && !ring && !pinky) return 'draw';
  if (!index && !middle && !ring && !pinky && !thumb) return 'fist';
  return 'none';
}

/** Changes its value only after the same new value arrives `frames` times in a row. */
export class Stabilizer {
  constructor(frames = 4, initial = 'none') {
    this.frames = frames;
    this.value = initial;
    this.candidate = initial;
    this.count = 0;
  }

  push(v) {
    if (v !== this.candidate) {
      this.candidate = v;
      this.count = 0;
    }
    this.count++;
    if (v !== this.value && this.count >= this.frames) this.value = v;
    return this.value;
  }
}

/** Progress (0–1) of a pose held for `ms`. Fires once, then needs the pose to be released. */
export class Hold {
  constructor(ms) {
    this.ms = ms;
    this.reset();
  }

  reset() {
    this.since = null;
    this.fired = false;
    this.progress = 0;
  }

  /** @returns true on the one update where the hold completes */
  update(active, t) {
    if (!active) {
      this.reset();
      return false;
    }
    this.since ??= t;
    this.progress = this.fired ? 0 : Math.min((t - this.since) / this.ms, 1);
    if (this.fired || this.progress < 1) return false;
    this.fired = true;
    this.progress = 0;
    return true;
  }
}

/** Detects quick horizontal open-palm swipes from the wrist position. */
export class SwipeDetector {
  constructor({ windowMs = 280, distance = 260, speed = 1100, cooldown = 600, returnMs = 1300 } = {}) {
    Object.assign(this, { windowMs, distance, speed, cooldown, returnMs });
    this.samples = [];
    this.last = { t: -Infinity, dir: 0 };
  }

  /** x, y in world units. @returns -1 (hand moved left), 1 (right) or 0 */
  push({ t, x, y, palm }) {
    this.samples.push({ t, x, y, palm });
    while (t - this.samples[0].t > this.windowMs) this.samples.shift();
    const first = this.samples[0];
    const dt = t - first.t;
    if (dt < 60 || t - this.last.t < this.cooldown) return 0;
    const dx = x - first.x;
    // Motion blur can hide the pose for a few frames, so most of the window is enough.
    const palms = this.samples.filter((s) => s.palm).length / this.samples.length;
    if (palms < 0.6 || Math.abs(dx) < this.distance || Math.abs(dx) / (dt / 1000) < this.speed) return 0;
    if (Math.abs(y - first.y) > Math.abs(dx) * 0.6) return 0;
    const dir = Math.sign(dx);
    // Bringing the hand back after a swipe must not undo it.
    if (dir !== this.last.dir && t - this.last.t < this.returnMs) return 0;
    this.last = { t, dir };
    this.samples = [];
    return dir;
  }

  reset() {
    this.samples = [];
  }
}
