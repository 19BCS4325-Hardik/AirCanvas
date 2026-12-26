// Browser tests: node tests/e2e.mjs [scenario…]   (needs Google Chrome; trains nothing, ~30 s)
// Scenarios run in parallel. Screenshots go to $SHOTS (default .shots/).
import { createServer, preview, build } from 'vite';
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, statSync, existsSync } from 'node:fs';

const SHOTS = process.env.SHOTS ?? '.shots';
const PHOTOS = process.env.PHOTOS; // optional folder with MediaPipe's sample hand photos
mkdirSync(SHOTS, { recursive: true });

const server = await createServer({ server: { port: 5199 }, logLevel: 'error' });
await server.listen();
const DEV = 'http://localhost:5199/';
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu'] });

/** Page whose webcam shows a drawn canvas (or a photo). */
async function open({ url = DEV, photo, camera = true, init, viewport = { width: 1280, height: 720 } } = {}) {
  const ctx = await browser.newContext({ viewport, acceptDownloads: true });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  if (camera) {
    await page.addInitScript((src) => {
      const c = document.createElement('canvas');
      c.width = 1280; c.height = 720;
      const g = c.getContext('2d');
      const img = new Image();
      if (src) img.src = src;
      setInterval(() => {
        const bg = g.createLinearGradient(0, 0, 1280, 720);
        bg.addColorStop(0, '#2b3448'); bg.addColorStop(1, '#141924');
        g.fillStyle = bg;
        g.fillRect(0, 0, 1280, 720);
        if (img.width) {
          const s = Math.min(1280 / img.width, 720 / img.height);
          g.drawImage(img, (1280 - img.width * s) / 2, (720 - img.height * s) / 2, img.width * s, img.height * s);
        }
      }, 33);
      navigator.mediaDevices.getUserMedia = async () => c.captureStream(30);
    }, photo && `data:image/jpeg;base64,${readFileSync(photo).toString('base64')}`);
  }
  if (init) await page.addInitScript(init);
  await page.goto(url);
  return page;
}

async function start(page) {
  await page.click('#enable');
  await page.waitForSelector('#onboarding:not([hidden])', { timeout: 40000 });
}

/** Replaces the tracker's output with simulated hands, positioned in world units. */
async function simulate(page) {
  await page.evaluate(async () => {
    const { handPoints } = await import('/tests/fakeHand.js');
    const { tracker, view } = window.aircanvas;
    window.sim = [];
    let last = 0;
    tracker.detect = (_v, now) => {
      if (now - last < 30) return null;
      last = now;
      const out = { landmarks: [], worldLandmarks: [] };
      for (const { pose, x, y, size = 190, gap } of window.sim) {
        const p = handPoints(pose, { gap });
        const a = pose === 'pinch' ? { x: (p[4].x + p[8].x) / 2, y: (p[4].y + p[8].y) / 2 } : handPoints('draw')[8];
        const s = Math.max(view.w / view.vw, view.h / view.vh);
        out.landmarks.push(p.map((q) => ({
          x: 0.5 - ((x + (q.x - a.x) * size) * view.k) / (view.vw * s),
          y: 0.5 + ((y + (q.y - a.y) * size) * view.k) / (view.vh * s),
          z: 0,
        })));
        out.worldLandmarks.push(p);
      }
      return out;
    };
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    window.pose = async (pose, x, y, ms = 260) => { window.sim = pose ? [{ pose, x, y }] : []; await sleep(ms); };
    /** Glide the first hand (or several) through points at `speed` units/s. */
    window.glide = async (pts, speed = 900) => {
      for (const p of pts) {
        const h = window.sim[0];
        const from = { ...h }, d = Math.hypot(p[0] - h.x, p[1] - h.y), t0 = performance.now(), ms = (d / speed) * 1000;
        for (let f = 0; f < 1; ) {
          f = ms ? Math.min((performance.now() - t0) / ms, 1) : 1;
          h.x = from.x + (p[0] - from.x) * f; h.y = from.y + (p[1] - from.y) * f;
          await sleep(12);
        }
      }
      await sleep(120);
    };
    window.stroke = async (pts) => {
      const [x, y] = pts[0];
      if (!window.sim.length) await window.pose('hover', x, y);
      window.sim[0].pose = 'hover';
      await window.glide([[x, y]], 2500);
      await window.pose('draw', x, y);
      await window.glide(pts.slice(1));
      await window.pose('hover', ...pts.at(-1));
    };
  });
}

const HOUSE = [
  [[-150, 0], [-150, 220], [150, 220], [150, 0], [-150, 0]],
  [[-180, 0], [0, -170], [180, 0]],
  [[-35, 220], [-35, 110], [35, 110], [35, 220]],
];
const counts = (page) => page.evaluate(() => window.aircanvas.board.objects.map((o) => ({ n: o.strokes.length, emoji: o.emoji, x: o.x, y: o.y, scale: o.scale })));
const gesture = (page) => page.textContent('#gesture');

const scenarios = {
  async denied() {
    const page = await open({ camera: false }); // headless Chrome refuses the camera
    await page.click('#enable');
    await page.waitForSelector('#error:not([hidden])');
    const text = await page.textContent('#error');
    await page.screenshot({ path: `${SHOTS}/denied.png` });
    assert.match(text, /blocked|No camera/);
    assert.ok(await page.isEnabled('#enable'));
    return text.slice(0, 40);
  },

  async photos() {
    if (!PHOTOS) return 'skipped (set PHOTOS)';
    const seen = await Promise.all(['pointing_up.jpg', 'fist.jpg', 'left_hands.jpg'].map(async (f) => {
      const page = await open({ photo: `${PHOTOS}/${f}` });
      await start(page);
      await page.click('#gotit');
      await page.keyboard.press('d');
      await page.waitForFunction(() => document.getElementById('gesture').textContent !== 'No hand', null, { timeout: 15000 });
      await page.waitForTimeout(1500);
      await page.screenshot({ path: `${SHOTS}/photo-${f}.png` });
      assert.deepEqual(page.errors, []);
      return [f, await gesture(page), await page.textContent('#fps'), await page.evaluate(() => [window.aircanvas.tracker.delegate, window.aircanvas.hands.list.length])];
    }));
    assert.equal(seen[0][1], 'Draw');
    assert.equal(seen[1][1], 'Fist');
    assert.equal(seen[2][3][1], 2);
    return seen;
  },

  async draw() {
    const page = await open();
    await start(page);
    await page.screenshot({ path: `${SHOTS}/onboarding.png` });
    await simulate(page);
    // Dismiss the onboarding with the fingertip only.
    const w = await page.evaluate(() => {
      const r = document.getElementById('gotit').getBoundingClientRect(), v = window.aircanvas.view;
      return [(r.x + r.width / 2 - v.w / 2) / v.k, (r.y + r.height / 2 - v.h / 2) / v.k];
    });
    await page.evaluate(([x, y]) => window.pose('hover', x, y, 1700), w);
    assert.ok(await page.isHidden('#onboarding'), 'dwell dismisses onboarding');

    // Dwell on the red swatch while "drawing": selects it and leaves no ink.
    const red = await page.evaluate(() => {
      const r = document.querySelector('[aria-label=Red]').getBoundingClientRect(), v = window.aircanvas.view;
      return [(r.x + r.width / 2 - v.w / 2) / v.k, (r.y + r.height / 2 - v.h / 2) / v.k];
    });
    await page.evaluate(([x, y]) => window.pose('draw', x, y, 800), red);
    await page.screenshot({ path: `${SHOTS}/dwell.png` });
    await page.waitForTimeout(700);
    assert.equal(await page.getAttribute('[aria-label=Red]', 'aria-checked'), 'true');
    assert.equal((await counts(page)).length, 0, 'no ink on the toolbar');

    await page.evaluate(async (strokes) => { for (const s of strokes) await window.stroke(s); }, HOUSE);
    let c = await counts(page);
    assert.deepEqual(c.map((o) => o.n), [3], 'three strokes, one doodle');
    await page.screenshot({ path: `${SHOTS}/house.png` });
    await page.waitForSelector('#guesses:not([hidden])', { timeout: 5000 });
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${SHOTS}/morph.png` });
    await page.waitForTimeout(1200);
    await page.screenshot({ path: `${SHOTS}/recognised.png` });
    const guess = (await page.textContent('#guesses ol')).trim();
    if (!process.env.UNTRAINED) {
      assert.match(guess, /^🏠 house/);
      assert.equal((await counts(page))[0].emoji, '🏠');
    }

    // Grab, drag, release.
    await page.evaluate(async () => {
      await window.pose('pinch', 0, 100);
      await window.glide([[350, 150]]);
      await window.pose('hover', 350, 150);
    });
    c = await counts(page);
    assert.ok(Math.abs(c[0].x - 350) < 25 && Math.abs(c[0].y - 50) < 25, `moved: ${JSON.stringify(c)}`);

    // Two-handed scale, 200 -> 400 units apart.
    await page.evaluate(async () => {
      window.sim = [{ pose: 'pinch', x: 250, y: 150 }, { pose: 'pinch', x: 450, y: 150 }];
      await new Promise((r) => setTimeout(r, 400));
      for (let i = 0; i <= 40; i++) {
        window.sim[0].x = 250 - i * 2.5; window.sim[1].x = 450 + i * 2.5;
        await new Promise((r) => setTimeout(r, 15));
      }
      await new Promise((r) => setTimeout(r, 400));
    });
    c = await counts(page);
    assert.ok(Math.abs(c[0].scale - 2) < 0.12, `scaled: ${c[0].scale}`);
    await page.screenshot({ path: `${SHOTS}/scaled.png` });

    // Save a PNG.
    const [dl] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('s')]);
    await dl.saveAs(`${SHOTS}/saved.png`);
    assert.ok(statSync(`${SHOTS}/saved.png`).size > 5000);

    // Fist undoes one step per fist; palm clears; fist brings a cleared drawing back.
    await page.evaluate(() => window.pose('hover', -200, 100));
    const before = await page.evaluate(() => window.aircanvas.board.history.length);
    await page.evaluate(() => window.pose('fist', -200, 100, 1200));
    assert.equal(await page.evaluate(() => window.aircanvas.board.history.length), before - 1);
    await page.evaluate(() => window.pose('palm', -200, 100, 1200));
    assert.equal((await counts(page)).length, 1, 'not cleared before 1.5 s');
    await page.screenshot({ path: `${SHOTS}/clearing.png` });
    await page.waitForTimeout(900);
    assert.equal((await counts(page)).length, 0, 'palm clears');
    await page.evaluate(() => window.pose('fist', -200, 100, 900));
    assert.equal((await counts(page)).length, 1, 'fist restores after clear');
    assert.deepEqual(page.errors, []);
    return guess;
  },

  async present() {
    const page = await open();
    await start(page);
    await page.click('#gotit');
    await simulate(page);
    await page.keyboard.press('p');
    await page.screenshot({ path: `${SHOTS}/present-empty.png` });
    // Two-page PDF made by Chrome, plus an image.
    const pdfPage = await (await browser.newContext()).newPage();
    await pdfPage.setContent('<h1 style="font-size:90px">Slide one</h1><h1 style="font-size:90px;break-before:page">Slide two</h1>');
    const pdf = await pdfPage.pdf({ width: '960px', height: '540px' });
    const png = await pdfPage.screenshot();
    await page.setInputFiles('#files', [
      { name: 'deck.pdf', mimeType: 'application/pdf', buffer: pdf },
      { name: 'pic.png', mimeType: 'image/png', buffer: png },
      { name: 'bad.pdf', mimeType: 'application/pdf', buffer: Buffer.from('nope') },
    ]);
    await page.waitForFunction(() => document.getElementById('page').textContent === '1 / 3');
    assert.match(await page.textContent('#toast'), /bad\.pdf/);

    await page.evaluate(async () => { await window.pose('draw', -100, 0, 500); });
    await page.screenshot({ path: `${SHOTS}/laser.png` });
    assert.equal(await page.evaluate(() => window.aircanvas.slides.scene.objects.length), 0, 'laser leaves no ink');

    await page.keyboard.press('l');
    await page.evaluate(async () => { await window.stroke([[-300, 100], [0, 130], [300, 100]]); });
    assert.equal(await page.evaluate(() => window.aircanvas.slides.scene.objects.length), 1);
    await page.screenshot({ path: `${SHOTS}/annotate.png` });

    const swipe = (from, to) => page.evaluate(async ([a, b]) => {
      await window.pose(null, 0, 0, 350); // hand leaves, then returns elsewhere
      await window.pose('palm', a, 0, 350);
      await window.glide([[b, 0]], 2200);
    }, [from, to]);
    await swipe(350, -350); // left -> next
    assert.equal(await page.textContent('#page'), '2 / 3');
    await page.evaluate(() => window.glide([[350, 0]], 2200)); // immediate return is ignored
    assert.equal(await page.textContent('#page'), '2 / 3');
    await page.waitForTimeout(1400);
    await swipe(-350, 350); // right -> previous
    assert.equal(await page.textContent('#page'), '1 / 3');
    assert.equal(await page.evaluate(() => window.aircanvas.slides.scene.objects.length), 1, 'annotation kept per slide');
    assert.deepEqual(page.errors, []);
    return 'ok';
  },

  // The production build must load everything itself and contact no other host.
  async local() {
    await build({ logLevel: 'error' });
    const p = await preview({ preview: { port: 5198 }, logLevel: 'error' });
    const photo = PHOTOS && existsSync(`${PHOTOS}/pointing_up.jpg`) ? `${PHOTOS}/pointing_up.jpg` : undefined;
    const page = await open({
      url: 'http://localhost:5198/',
      photo,
      // MediaPipe sends usage metrics once a minute; run that timer faster so the test sees an attempt.
      init: () => {
        const { setInterval: original } = window;
        window.setInterval = (f, ms, ...a) => original(f, ms === 60000 ? 3000 : ms, ...a);
        window.violations = [];
        addEventListener('securitypolicyviolation', (e) => window.violations.push(e.blockedURI));
      },
    });
    const outside = [];
    page.on('response', (r) => { if (/^https?:/.test(r.url()) && !r.url().startsWith('http://localhost:5198/')) outside.push(r.url()); });
    await start(page);
    await page.click('#gotit');
    await page.waitForTimeout(12000);
    const fps = await page.textContent('#fps');
    const blocked = await page.evaluate(() => window.violations);
    const gesture = await page.textContent('#gesture');
    const gpu = await page.evaluate(() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL);
    });
    await page.close();
    await p.close();
    assert.deepEqual(outside, []);
    return { fps, gesture, gpu, blocked };
  },
};

const wanted = process.argv.slice(2);
const names = wanted.length ? wanted : Object.keys(scenarios);
const results = await Promise.allSettled(names.map((n) => scenarios[n]()));
results.forEach((r, i) => console.log(r.status === 'fulfilled' ? `✔ ${names[i]}` : `✘ ${names[i]}`, r.value ?? r.reason?.stack ?? ''));
await browser.close();
await server.close();
process.exit(results.some((r) => r.status === 'rejected') ? 1 : 0);
