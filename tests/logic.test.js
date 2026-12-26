import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyPose, Stabilizer, Hold, SwipeDetector } from '../src/gestures.js';
import { OneEuro2D } from '../src/filter.js';
import { handPoints } from './fakeHand.js';

const transform = (pts, scale, angle) => pts.map(({ x, y, z }) => ({
  x: (x * Math.cos(angle) - y * Math.sin(angle)) * scale,
  y: (x * Math.sin(angle) + y * Math.cos(angle)) * scale,
  z: z * scale,
}));

test('classifies each pose at any size and tilt', () => {
  for (const pose of ['draw', 'hover', 'pinch', 'palm', 'fist']) {
    for (const scale of [40, 150, 500]) {
      for (const angle of [-0.8, 0, 0.8]) {
        assert.equal(classifyPose(transform(handPoints(pose), scale, angle)), pose, `${pose} ×${scale} @${angle}`);
      }
    }
  }
});

test('thumbs-up is not a fist (it must not undo)', () => {
  assert.equal(classifyPose(handPoints('thumbsUp')), 'none');
});

test('pinch needs a wider gap to release than to start', () => {
  const half = handPoints('pinch', { gap: 0.4 });
  assert.notEqual(classifyPose(half, half, false), 'pinch');
  assert.equal(classifyPose(half, half, true), 'pinch');
});

test('stabilizer ignores short flickers', () => {
  const s = new Stabilizer(4);
  for (let i = 0; i < 4; i++) s.push('draw');
  assert.equal(s.value, 'draw');
  s.push('fist'); s.push('fist'); s.push('fist'); s.push('draw');
  assert.equal(s.value, 'draw');
  for (let i = 0; i < 4; i++) s.push('fist');
  assert.equal(s.value, 'fist');
});

test('hold fires once until released', () => {
  const h = new Hold(1000);
  const fired = [0, 500, 999, 1000, 1500, 3000].map((t) => h.update(true, t));
  assert.deepEqual(fired, [false, false, false, true, false, false]);
  h.update(false, 3100);
  h.update(true, 3200);
  assert.equal(h.update(true, 4200), true);
});

const run = (d, from, to, ms, t0, palm = true) => {
  let out = 0;
  for (let t = 0; t <= ms; t += 33) out ||= d.push({ t: t0 + t, x: from + ((to - from) * t) / ms, y: 0, palm });
  return out;
};

test('swipes: direction, slow moves, wrong pose, return stroke', () => {
  const d = new SwipeDetector();
  assert.equal(run(d, 300, -300, 300, 0), -1);
  assert.equal(run(d, -300, 300, 300, 700), 0, 'return stroke ignored');
  assert.equal(run(d, -300, 300, 300, 3000), 1);
  assert.equal(run(new SwipeDetector(), -300, 300, 1500, 0), 0, 'slow move');
  assert.equal(run(new SwipeDetector(), -300, 300, 300, 0, false), 0, 'not a palm');
});

test('One Euro filter reduces jitter but keeps up with motion', () => {
  let seed = 1;
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 8;
  const f = new OneEuro2D();
  const still = Array.from({ length: 90 }, (_, i) => f.next({ x: noise(), y: 0 }, i * 33).x).slice(20);
  assert.ok(Math.max(...still.map(Math.abs)) < 2.2, `jitter ${Math.max(...still.map(Math.abs))}`);
  const g = new OneEuro2D();
  let p;
  for (let i = 0; i <= 30; i++) p = g.next({ x: i * 40, y: 0 }, i * 33); // 1200 units/s
  assert.ok(1200 - p.x < 45, `lag ${1200 - p.x}`);
});
