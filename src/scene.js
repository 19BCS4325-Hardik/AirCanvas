import { drawMorph, drawEmoji, MORPH_MS } from './morph.js';

const MIN_STEP = 3; // ignore movements smaller than this (world units)
const JOIN_MARGIN = 45; // a stroke starting this close to the last doodle is added to it

/** Smooth path: quadratic curves through segment midpoints, with the raw points as controls. */
function buildPath(pts) {
  const path = new Path2D();
  path.moveTo(pts[0].x, pts[0].y);
  if (pts.length === 1) path.lineTo(pts[0].x + 0.01, pts[0].y); // round cap makes this a dot
  for (let i = 1; i < pts.length - 1; i++) {
    path.quadraticCurveTo(pts[i].x, pts[i].y, (pts[i].x + pts[i + 1].x) / 2, (pts[i].y + pts[i + 1].y) / 2);
  }
  if (pts.length > 1) path.lineTo(pts.at(-1).x, pts.at(-1).y);
  return path;
}

/** A doodle: a group of strokes in local coordinates plus a position and scale. */
class Doodle {
  strokes = [];
  x = 0;
  y = 0;
  scale = 1;
  emoji = null;
  morph = null;

  toLocal(p) {
    return { x: (p.x - this.x) / this.scale, y: (p.y - this.y) / this.scale };
  }

  /** Local bounding box, including line width. */
  bounds() {
    if (this.box) return this.box;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const { points, size } of this.strokes) {
      for (const p of points) {
        x0 = Math.min(x0, p.x - size / 2);
        y0 = Math.min(y0, p.y - size / 2);
        x1 = Math.max(x1, p.x + size / 2);
        y1 = Math.max(y1, p.y + size / 2);
      }
    }
    return (this.box = { x0, y0, x1, y1, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 });
  }

  /** Distance in world units from a world point to the bounding box (0 inside). */
  distanceTo(p) {
    const q = this.toLocal(p);
    const b = this.bounds();
    return Math.hypot(Math.max(b.x0 - q.x, 0, q.x - b.x1), Math.max(b.y0 - q.y, 0, q.y - b.y1)) * this.scale;
  }

  changed() {
    this.box = null;
    this.emoji = null;
    this.morph = null;
  }
}

/** Everything drawn on one surface. Points are kept as data; pixels are only a rendering of them. */
export class Scene {
  objects = [];
  active = null; // doodle still being drawn
  stroke = null; // stroke still being drawn
  history = [];
  dirty = true;

  startStroke(p, color, size) {
    if (!this.active) {
      const last = this.objects.at(-1);
      if (last && last.distanceTo(p) < JOIN_MARGIN) this.active = last;
      else this.objects.push((this.active = new Doodle()));
    }
    this.stroke = { color, size: size / this.active.scale, points: [this.active.toLocal(p)] };
    this.active.strokes.push(this.stroke);
    this.active.changed();
    this.history.push({ type: 'stroke', object: this.active, stroke: this.stroke });
    this.dirty = true;
  }

  addPoint(p) {
    const q = this.active.toLocal(p);
    const last = this.stroke.points.at(-1);
    if (Math.hypot(q.x - last.x, q.y - last.y) * this.active.scale < MIN_STEP) return;
    this.stroke.points.push(q);
    this.stroke.path = null;
    this.active.box = null;
    this.dirty = true;
  }

  endStroke() {
    this.stroke = null;
  }

  /** Closes the current group of strokes. @returns the finished doodle, or null */
  finish() {
    const done = this.active;
    this.active = null;
    return done;
  }

  setEmoji(object, emoji, now) {
    object.emoji = emoji;
    object.morph = { start: now };
    this.history.push({ type: 'morph', object });
    this.dirty = true;
  }

  clear() {
    this.endStroke();
    this.active = null;
    if (!this.objects.length) return false;
    this.history.push({ type: 'clear', objects: this.objects });
    this.objects = [];
    this.dirty = true;
    return true;
  }

  /** Reverts the last stroke, morph or clear. @returns false if there was nothing to undo */
  undo() {
    this.endStroke();
    for (let e; (e = this.history.pop()); ) {
      if (e.type === 'clear') {
        this.objects = e.objects;
      } else if (e.type === 'morph') {
        if (!e.object.emoji) continue; // already replaced by further drawing
        e.object.changed();
      } else {
        e.object.strokes = e.object.strokes.filter((s) => s !== e.stroke);
        e.object.changed();
        if (!e.object.strokes.length) {
          this.objects = this.objects.filter((o) => o !== e.object);
          if (this.active === e.object) this.active = null;
        }
      }
      this.dirty = true;
      return true;
    }
    return false;
  }

  /** Nearest doodle within `margin` of a world point; the topmost wins a tie. */
  pick(p, margin = 50) {
    let best = null, bestD = margin;
    for (const o of this.objects) {
      const d = o.distanceTo(p);
      if (d <= bestD) [best, bestD] = [o, d];
    }
    return best;
  }

  raise(object) {
    this.objects = [...this.objects.filter((o) => o !== object), object];
  }

  /** Draws into a context already set up in world units. */
  render(ctx, now) {
    this.dirty = false;
    ctx.lineCap = ctx.lineJoin = 'round';
    for (const o of this.objects) {
      ctx.save();
      ctx.translate(o.x, o.y);
      ctx.scale(o.scale, o.scale);
      if (o.morph && now - o.morph.start < MORPH_MS) {
        drawMorph(ctx, o, now);
        this.dirty = true; // keep animating
      } else if (o.emoji) {
        drawEmoji(ctx, o);
      } else {
        for (const s of o.strokes) {
          s.path ??= buildPath(s.points);
          ctx.strokeStyle = s.color;
          ctx.lineWidth = s.size;
          ctx.stroke(s.path);
        }
      }
      ctx.restore();
    }
  }
}
