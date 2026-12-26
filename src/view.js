// Coordinate systems.
//  - px:    CSS pixels, origin top-left of the window.
//  - world: origin at the window centre, window height = 1000 units.
// Drawings live in world units, so they keep their place when the window resizes.
export const view = { w: 1, h: 1, dpr: 1, k: 1, vw: 1280, vh: 720 };

export function resizeView(canvases) {
  view.w = innerWidth;
  view.h = innerHeight;
  view.dpr = Math.min(devicePixelRatio || 1, 2);
  view.k = view.h / 1000;
  for (const c of canvases) {
    c.width = Math.round(view.w * view.dpr);
    c.height = Math.round(view.h * view.dpr);
  }
}

export const toWorld = (x, y) => ({ x: (x - view.w / 2) / view.k, y: (y - view.h / 2) / view.k });
export const toPx = (p) => ({ x: p.x * view.k + view.w / 2, y: p.y * view.k + view.h / 2 });

/** Normalised camera landmark -> world, matching the mirrored `object-fit: cover` video. */
export function landmarkToWorld(l) {
  const s = Math.max(view.w / view.vw, view.h / view.vh);
  return toWorld(view.w / 2 - (l.x - 0.5) * view.vw * s, view.h / 2 + (l.y - 0.5) * view.vh * s);
}

/** Clears a canvas and leaves its context set up to draw in world units. */
export function beginWorld(ctx) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  const s = view.k * view.dpr;
  ctx.setTransform(s, 0, 0, s, ctx.canvas.width / 2, ctx.canvas.height / 2);
}
