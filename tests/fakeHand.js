// A stylised right hand in hand-size units: wrist at (0,0), fingers pointing up (-y).
const MCP = [[0.3, -0.97], [0.08, -1], [-0.14, -0.95], [-0.35, -0.85]];
const POSES = {
  draw: [0, 1, 0, 0, 0], hover: [0, 1, 1, 0, 0], palm: [1, 1, 1, 1, 1], fist: [0, 0, 0, 0, 0], thumbsUp: [1, 0, 0, 0, 0],
};

/** 21 {x, y, z} points. `pose` is a gesture name; `gap` is the pinch opening in hand sizes. */
export function handPoints(pose, { gap = 0.08 } = {}) {
  const up = POSES[pose] ?? [0, 0, 1, 1, 1];
  const p = [[0, 0]];
  p.push(...(up[0]
    ? [[0.25, -0.2], [0.5, -0.45], [0.75, -0.65], [0.98, -0.82]]
    : [[0.22, -0.2], [0.4, -0.5], [0.35, -0.8], [0.12, -0.85]]));
  MCP.forEach(([x, y], i) => {
    p.push([x, y], ...(up[i + 1]
      ? [[x, y - 0.42], [x, y - 0.68], [x, y - 0.9]]
      : [[x, y - 0.35, -0.2], [x, y - 0.1, -0.3], [x, y + 0.2, -0.15]]));
  });
  if (pose === 'pinch') {
    p[6] = [0.48, -1.35]; p[7] = [0.62, -1.3]; p[8] = [0.7, -1.15];
    p[2] = [0.45, -0.45]; p[3] = [0.65, -0.75]; p[4] = [0.7, -1.15 + gap];
  }
  return p.map(([x, y, z = 0]) => ({ x, y, z }));
}
