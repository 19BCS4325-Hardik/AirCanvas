// Doodle -> emoji animation: dots spread along the strokes fly to the emoji's pixels.
export const MORPH_MS = 1100;
const DOTS = 700;
const FONT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';

export const emojiSize = (b) => Math.max(b.w, b.h, 60);

function text(ctx, emoji, x, y, size) {
  ctx.font = `${size}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff';
  ctx.fillText(emoji, x, y + size * 0.06);
}

export function drawEmoji(ctx, o, grow = 1) {
  const b = o.bounds();
  text(ctx, o.emoji, b.cx, b.cy, emojiSize(b) * 0.9 * grow);
}

/** `n` points spaced evenly along all strokes. */
function alongStrokes(strokes, n) {
  const segs = [];
  let total = 0;
  for (const { points, color } of strokes) {
    points.forEach((b, i) => {
      const a = points[Math.max(i - 1, 0)];
      const len = Math.hypot(b.x - a.x, b.y - a.y) || 0.01;
      segs.push({ a, b, len, color });
      total += len;
    });
  }
  const out = [];
  let i = 0, before = 0;
  for (let k = 0; k < n; k++) {
    const d = (k / n) * total;
    while (i < segs.length - 1 && before + segs[i].len < d) before += segs[i++].len;
    const { a, b, len, color } = segs[i];
    const f = Math.min((d - before) / len, 1);
    out.push({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, color });
  }
  return out;
}

/** `n` coloured points covering the emoji glyph, centred on (0, 0) with side 1. */
function emojiPoints(emoji, n) {
  const S = 80;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  text(ctx, emoji, S / 2, S / 2, S * 0.9);
  const { data } = ctx.getImageData(0, 0, S, S);
  const solid = [];
  for (let i = 0; i < S * S; i++) if (data[i * 4 + 3] > 128) solid.push(i);
  if (!solid.length) return null;
  return Array.from({ length: n }, (_, k) => {
    const i = solid[Math.floor((k / n) * solid.length)];
    return {
      x: (i % S) / S - 0.5,
      y: Math.floor(i / S) / S - 0.5,
      color: `rgb(${data[i * 4]},${data[i * 4 + 1]},${data[i * 4 + 2]})`,
    };
  });
}

function prepare(o) {
  const b = o.bounds();
  const from = alongStrokes(o.strokes, DOTS);
  const to = emojiPoints(o.emoji, DOTS);
  if (!to) return [];
  const size = emojiSize(b);
  // Pair dots by direction from the centre, so they flow outwards instead of crossing over.
  const byAngle = (cx, cy) => (p, q) => Math.atan2(p.y - cy, p.x - cx) - Math.atan2(q.y - cy, q.x - cx);
  from.sort(byAngle(b.cx, b.cy));
  to.sort(byAngle(0, 0));
  return from.map((a, i) => ({ a, b: { x: b.cx + to[i].x * size, y: b.cy + to[i].y * size, color: to[i].color }, delay: Math.random() * 0.25 }));
}

export function drawMorph(ctx, o, now) {
  const m = o.morph;
  m.dots ??= prepare(o);
  const t = Math.max((now - m.start) / MORPH_MS, 0);
  const r = emojiSize(o.bounds()) / 45;
  const fade = Math.min(Math.max((t - 0.7) / 0.3, 0), 1); // dots -> real glyph
  ctx.globalAlpha = 1 - fade;
  for (const d of m.dots) {
    const u = Math.min(Math.max((t / 0.75 - d.delay) / 0.75, 0), 1);
    const e = u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2;
    ctx.fillStyle = e < 0.5 ? d.a.color : d.b.color;
    ctx.beginPath();
    ctx.arc(d.a.x + (d.b.x - d.a.x) * e, d.a.y + (d.b.y - d.a.y) * e, r, 0, 7);
    ctx.fill();
  }
  ctx.globalAlpha = fade;
  if (fade) drawEmoji(ctx, o, 1 + 0.12 * Math.sin(fade * Math.PI));
  ctx.globalAlpha = 1;
}
