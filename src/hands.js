import { classifyPose, Stabilizer } from './gestures.js';
import { OneEuro2D } from './filter.js';
import { landmarkToWorld } from './view.js';

const LOST_FRAMES = 6; // keep a hand this long through tracking dropouts

const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

class Hand {
  constructor() {
    this.stabilizer = new Stabilizer(4);
    this.tipFilter = new OneEuro2D();
    this.pinchFilter = new OneEuro2D();
    this.missing = 0;
  }

  update(points, worldLandmarks, t) {
    this.missing = 0;
    this.points = points;
    this.wrist = points[0];
    this.raw = classifyPose(points, worldLandmarks, this.gesture === 'pinch');
    this.gesture = this.stabilizer.push(this.raw);
    this.tip = this.tipFilter.next(points[8], t);
    this.pinchPoint = this.pinchFilter.next(mid(points[4], points[8]), t);
  }
}

/** Keeps each physical hand attached to the same state between frames. */
export class Hands {
  constructor() {
    this.list = [];
    this.primary = null;
  }

  update(result, t) {
    const seen = result.landmarks.map((lm, i) => ({
      points: lm.map(landmarkToWorld),
      world: result.worldLandmarks?.[i] ?? lm,
    }));
    // Pair detections with known hands, closest wrists first.
    const pairs = [];
    for (const hand of this.list) {
      for (const s of seen) {
        pairs.push({ hand, s, d: Math.hypot(hand.wrist.x - s.points[0].x, hand.wrist.y - s.points[0].y) });
      }
    }
    pairs.sort((a, b) => a.d - b.d);
    const used = new Set();
    for (const { hand, s, d } of pairs) {
      if (used.has(hand) || used.has(s) || d > 500) continue;
      used.add(hand).add(s);
      hand.update(s.points, s.world, t);
    }
    for (const hand of this.list) if (!used.has(hand)) hand.missing++;
    this.list = this.list.filter((h) => h.missing <= LOST_FRAMES);
    for (const s of seen) {
      if (used.has(s)) continue;
      const hand = new Hand();
      hand.update(s.points, s.world, t);
      this.list.push(hand);
    }

    // One hand drives the cursor. It keeps that role unless it's idle and the other hand is pointing.
    if (!this.list.includes(this.primary)) this.primary = this.list[0] ?? null;
    if (this.primary?.gesture === 'none') {
      this.primary = this.list.find((h) => h.gesture === 'draw' || h.gesture === 'hover') ?? this.primary;
    }
  }
}
