import * as tf from '@tensorflow/tfjs-core';
import { loadLayersModel } from '@tensorflow/tfjs-layers';
// The model is tiny, so plain JS inference is fast enough and leaves the GPU to hand tracking.
import '@tensorflow/tfjs-backend-cpu';

export const EMOJI = {
  airplane: '✈️', apple: '🍎', bicycle: '🚲', butterfly: '🦋', car: '🚗', cat: '🐱', clock: '🕒',
  cloud: '☁️', cup: '☕', eyeglasses: '👓', fish: '🐟', flower: '🌸', 'hot air balloon': '🎈',
  house: '🏠', 'ice cream': '🍦', key: '🔑', lightning: '⚡', moon: '🌙', mushroom: '🍄', pizza: '🍕',
  rainbow: '🌈', 'smiley face': '😊', snowman: '⛄', star: '⭐', sun: '☀️', tree: '🌳', umbrella: '☂️',
  heart: '❤️',
};

const SIDE = 28;

/**
 * Renders strokes the way the Quick, Draw! bitmaps were made: longest side scaled to
 * 256 units, centred, 16-unit round pen, 40 units of margin in total per side pair,
 * white on black. Matching this closely matters more for accuracy than model size.
 * @returns Float32Array of 28×28 values in 0–1
 */
export function rasterize(strokes) {
  const pts = strokes.flatMap((s) => s.points);
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const x0 = Math.min(...xs), y0 = Math.min(...ys);
  const w = Math.max(...xs) - x0, h = Math.max(...ys) - y0;
  const k = 255 / Math.max(w, h, 1);

  const c = document.createElement('canvas');
  c.width = c.height = SIDE;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.fillRect(0, 0, SIDE, SIDE);
  ctx.scale(SIDE / 304, SIDE / 304);
  ctx.translate(24 + (256 - w * k) / 2, 24 + (256 - h * k) / 2);
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 16;
  ctx.lineCap = ctx.lineJoin = 'round';
  for (const { points } of strokes) {
    ctx.beginPath();
    points.forEach((p, i) => ctx[i ? 'lineTo' : 'moveTo']((p.x - x0) * k, (p.y - y0) * k));
    if (points.length === 1) ctx.lineTo((points[0].x - x0) * k + 0.01, (points[0].y - y0) * k);
    ctx.stroke();
  }
  const { data } = ctx.getImageData(0, 0, SIDE, SIDE);
  return Float32Array.from({ length: SIDE * SIDE }, (_, i) => data[i * 4] / 255);
}

export class Recognizer {
  async load(base = 'model') {
    const at = (f) => new URL(`${base}/${f}`, document.baseURI).href;
    const res = await fetch(at('labels.json'));
    if (!res.ok) throw new Error(`labels.json: HTTP ${res.status}`);
    this.labels = await res.json();
    this.model = await loadLayersModel(at('model.json'));
    this.scores(new Float32Array(SIDE * SIDE)); // warm up
  }

  scores(pixels) {
    return tf.tidy(() => this.model.predict(tf.tensor4d(pixels, [1, SIDE, SIDE, 1])).dataSync());
  }

  /** @returns the three best guesses, [{ label, emoji, p }], best first */
  predict(strokes) {
    return [...this.scores(rasterize(strokes))]
      .map((p, i) => ({ label: this.labels[i], emoji: EMOJI[this.labels[i]], p }))
      .sort((a, b) => b.p - a.p)
      .slice(0, 3);
  }
}
