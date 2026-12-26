// Records docs/demo.gif from the running app with a simulated hand, so no webcam is needed.
//   node scripts/record-demo.mjs && training/.venv/bin/python scripts/frames-to-gif.py
import { createServer } from 'vite';
import { chromium } from 'playwright-core';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';

const FRAMES = '.shots/demo';
rmSync(FRAMES, { recursive: true, force: true });
mkdirSync(FRAMES, { recursive: true });
const server = await createServer({ server: { port: 5197 }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu'] });
const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
await page.addInitScript(() => {
  const c = document.createElement('canvas');
  c.width = 1280; c.height = 720;
  const g = c.getContext('2d');
  setInterval(() => {
    const bg = g.createLinearGradient(0, 0, 1280, 720);
    bg.addColorStop(0, '#2b3448'); bg.addColorStop(1, '#141924');
    g.fillStyle = bg; g.fillRect(0, 0, 1280, 720);
  }, 33);
  navigator.mediaDevices.getUserMedia = async () => c.captureStream(30);
});
await page.goto('http://localhost:5197/');
await page.click('#enable');
await page.waitForSelector('#onboarding:not([hidden])', { timeout: 40000 });
await page.click('#gotit');
await page.keyboard.press('d');
await page.waitForFunction(() => window.aircanvas.state.canRecognize);

const cdp = await page.context().newCDPSession(page);
let n = 0;
const times = [];
cdp.on('Page.screencastFrame', ({ data, sessionId, metadata }) => {
  writeFileSync(`${FRAMES}/${String(n++).padStart(5, '0')}.jpg`, Buffer.from(data, 'base64'));
  times.push(metadata.timestamp);
  cdp.send('Page.screencastFrameAck', { sessionId });
});

await page.evaluate(async () => {
  const { handPoints } = await import('/tests/fakeHand.js');
  const { tracker, view } = window.aircanvas;
  const hand = (window.hand = { pose: 'hover', x: -300, y: 350 });
  const tip = handPoints('draw')[8];
  let last = 0;
  tracker.detect = (_v, now) => {
    if (now - last < 30) return null;
    last = now;
    const p = handPoints(hand.pose);
    const a = hand.pose === 'pinch' ? { x: (p[4].x + p[8].x) / 2, y: (p[4].y + p[8].y) / 2 } : tip;
    const s = Math.max(view.w / view.vw, view.h / view.vh);
    return {
      landmarks: [p.map((q) => ({
        x: 0.5 - ((hand.x + (q.x - a.x) * 150) * view.k) / (view.vw * s),
        y: 0.5 + ((hand.y + (q.y - a.y) * 150) * view.k) / (view.vh * s), z: 0,
      }))],
      worldLandmarks: [p],
    };
  };
});
await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 90, everyNthFrame: 3 });
await page.evaluate(async () => {
  const { view } = window.aircanvas;
  const { hand } = window;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const glide = async (x, y, speed = 850) => {
    const x0 = hand.x, y0 = hand.y, t0 = performance.now(), ms = (Math.hypot(x - x0, y - y0) / speed) * 1000;
    for (let f = 0; f < 1; ) {
      f = ms ? Math.min((performance.now() - t0) / ms, 1) : 1;
      hand.x = x0 + (x - x0) * f; hand.y = y0 + (y - y0) * f;
      await sleep(10);
    }
  };
  const stroke = async (pts) => {
    await glide(...pts[0], 1500);
    hand.pose = 'draw'; await sleep(220);
    for (const p of pts.slice(1)) await glide(...p);
    await sleep(120);
    hand.pose = 'hover'; await sleep(180);
  };
  const button = async (selector) => {
    const r = document.querySelector(selector).getBoundingClientRect();
    await glide((r.x + r.width / 2 - view.w / 2) / view.k, (r.y + r.height / 2 - view.h / 2) / view.k, 1500);
    await sleep(1250);
  };
  const arc = (cx, cy, rx, ry, a0, a1, n = 30) =>
    Array.from({ length: n + 1 }, (_, i) => { const a = a0 + ((a1 - a0) * i) / n; return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)]; });

  await button('[aria-label=Orange]');
  await stroke([[-330, 0], [-330, 200], [-70, 200], [-70, 0], [-330, 0]]);
  await stroke([[-355, 0], [-200, -150], [-45, 0]]);
  await stroke([[-230, 200], [-230, 100], [-170, 100], [-170, 200]]);
  await sleep(2900);
  await button('[aria-label=Pink]');
  await stroke(arc(230, 60, 130, 130, -1.57, 4.75));
  await stroke(arc(185, 20, 8, 12, 0, 6.3, 8));
  await stroke(arc(275, 20, 8, 12, 0, 6.3, 8));
  await stroke(arc(230, 75, 70, 55, 2.8, 0.35, 16));
  await sleep(2900);
  await glide(-200, 60, 1300);
  hand.pose = 'pinch'; await sleep(300);
  await glide(-60, -120, 500); await glide(-230, 40, 500);
  hand.pose = 'hover'; await sleep(500);
  hand.pose = 'palm'; await sleep(2300);
});
await cdp.send('Page.stopScreencast');
writeFileSync(`${FRAMES}/times.json`, JSON.stringify(times));
await browser.close();
await server.close();
console.log(`${n} frames`);
process.exit(0);
