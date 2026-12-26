/** Pinch to grab, drag to move, two pinches to scale. */
export class Grabber {
  held = new Map(); // hand -> doodle it grabbed (null: pinched on empty space)
  object = null;
  anchor = null;

  /** @returns true while something is held */
  update(hands, scene) {
    const pinching = hands.filter((h) => h.gesture === 'pinch');
    let changed = false;
    for (const h of [...this.held.keys()]) {
      if (!pinching.includes(h)) {
        this.held.delete(h);
        changed = true;
      }
    }
    for (const h of pinching) {
      if (this.held.has(h)) continue;
      const hit = this.object ?? scene.pick(h.pinchPoint);
      this.held.set(h, hit);
      changed = true;
    }
    const holders = pinching.filter((h) => this.held.get(h));
    // The second hand may pinch first on empty space: it still counts for scaling.
    const active = holders.length ? pinching : [];
    const object = holders.length ? this.held.get(holders[0]) : null;
    if (object !== this.object) {
      this.object = object;
      if (object) scene.raise(object);
      changed = true;
    }
    if (!object) return false;

    // Fingers already opening (but not yet confirmed as a release) must not nudge the object.
    if (active.some((h) => h.raw !== 'pinch')) {
      if (changed) this.anchor = null;
      return true;
    }

    const [a, b] = active.map((h) => h.pinchPoint);
    const centre = b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : a;
    const spread = b ? Math.max(Math.hypot(a.x - b.x, a.y - b.y), 30) : 0;
    // Re-anchor whenever a hand joins or leaves, so the object never jumps.
    if (changed || !this.anchor) {
      this.anchor = { centre, spread, x: object.x, y: object.y, scale: object.scale };
    }
    const s = this.anchor;
    const scale = b ? Math.min(Math.max(s.scale * (spread / s.spread), 0.2), 6) : s.scale;
    const ratio = scale / s.scale;
    object.scale = scale;
    object.x = centre.x + (s.x - s.centre.x) * ratio;
    object.y = centre.y + (s.y - s.centre.y) * ratio;
    scene.dirty = true;
    return true;
  }

  release() {
    this.held.clear();
    this.object = this.anchor = null;
  }
}
