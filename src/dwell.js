import { Hold } from './gestures.js';

/** Clicks any [data-dwell] element the fingertip rests on. */
export class Dwell {
  hold = new Hold(1000);
  target = null;

  /** @param p fingertip in CSS pixels, or null when not pointing */
  update(p, t) {
    const el = p ? document.elementFromPoint(p.x, p.y)?.closest('[data-dwell]') ?? null : null;
    if (el !== this.target) {
      this.target?.classList.remove('hovered');
      el?.classList.add('hovered');
      this.target = el;
      this.hold.reset();
    }
    if (this.hold.update(!!el, t)) el.click();
  }

  get progress() {
    return this.hold.progress;
  }
}
