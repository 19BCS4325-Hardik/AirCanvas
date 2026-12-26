const alpha = (cutoff, dt) => 1 / (1 + 1 / (2 * Math.PI * cutoff * dt));

/**
 * One Euro filter for a 2D point: smooths heavily when slow (no jitter) and
 * lightly when fast (no lag). Higher `beta` = less lag, higher `minCutoff` = less smoothing.
 */
export class OneEuro2D {
  constructor({ minCutoff = 1.4, beta = 0.006, dCutoff = 1 } = {}) {
    Object.assign(this, { minCutoff, beta, dCutoff });
    this.reset();
  }

  reset() {
    this.last = null;
    this.v = { x: 0, y: 0 };
  }

  /** @param t time in milliseconds */
  next(p, t) {
    if (!this.last || t - this.t > 500) {
      this.reset();
      this.last = { x: p.x, y: p.y };
    } else {
      const dt = Math.max(t - this.t, 1) / 1000;
      const ad = alpha(this.dCutoff, dt);
      this.v.x += ad * ((p.x - this.last.x) / dt - this.v.x);
      this.v.y += ad * ((p.y - this.last.y) / dt - this.v.y);
      const a = alpha(this.minCutoff + this.beta * Math.hypot(this.v.x, this.v.y), dt);
      this.last = { x: this.last.x + a * (p.x - this.last.x), y: this.last.y + a * (p.y - this.last.y) };
    }
    this.t = t;
    return { ...this.last };
  }
}
