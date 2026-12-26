import { startCamera } from './camera.js';
import { Tracker, CONNECTIONS } from './tracker.js';
import { Hands } from './hands.js';
import { GESTURES, Hold, SwipeDetector } from './gestures.js';
import { Scene } from './scene.js';
import { Grabber } from './grab.js';
import { Dwell } from './dwell.js';
import { Recognizer } from './recognizer.js';
import { Slides } from './slides.js';
import { view, resizeView, beginWorld, toPx } from './view.js';
import { play, unlock, isMuted, setMuted } from './sound.js';

const COLORS = ['#ffffff', '#ff5a5f', '#ff9f1c', '#ffe14d', '#4ade80', '#38bdf8', '#a78bfa', '#f472b6'];
const COLOR_NAMES = ['White', 'Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Purple', 'Pink'];
const SIZES = [6, 12, 20, 34]; // world units
const FINISH_MS = 1500; // pause that ends a doodle
const MORPH_CONFIDENCE = 0.7;
const MIN_FPS = 30;
const BACKDROP = '#10141c'; // behind saved drawings

const $ = (id) => document.getElementById(id);
const video = $('video');
const drawCtx = $('drawing').getContext('2d');
const debugCtx = $('debug').getContext('2d');
const fxCtx = $('fx').getContext('2d');

const tracker = new Tracker();
const hands = new Hands();
const recognizer = new Recognizer();
const slides = new Slides($('slide'));
const board = new Scene();
const grabber = new Grabber();
const dwell = new Dwell();
const palmHold = new Hold(1500);
const fistHold = new Hold(350); // long enough to ignore a fist passed through between poses
const swipe = new SwipeDetector();

const state = {
  color: COLORS[4],
  size: SIZES[1],
  presenting: false,
  laser: true, // presentation mode: pointing shows a laser dot instead of drawing
  running: false,
  strokeHand: null,
  lastStrokeEnd: 0,
  palmAnchor: null,
  swipeHand: null,
  canRecognize: false,
};

const scene = () => (state.presenting ? slides.scene : board);

// ---------- UI ----------

let toastTimer;
function toast(message) {
  $('toast').textContent = message;
  $('toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), 2600);
}

function radioButtons(container, values, key, label, style) {
  container.setAttribute('role', 'radiogroup');
  values.forEach((value, i) => {
    const b = document.createElement('button');
    b.dataset.dwell = '';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', value === state[key]);
    b.setAttribute('aria-label', label(i));
    b.title = label(i);
    const dot = document.createElement('i');
    dot.style.cssText = style(value);
    b.append(dot);
    b.onclick = () => {
      state[key] = value;
      for (const other of container.children) other.setAttribute('aria-checked', other === b);
      play('select');
    };
    container.append(b);
  });
}
radioButtons($('colors'), COLORS, 'color', (i) => COLOR_NAMES[i], (c) => `--c:${c}`);
radioButtons($('sizes'), SIZES, 'size', (i) => `Brush size ${i + 1}`, (s) => `--d:${s * 0.8 + 3}px`);

function undo() {
  if (scene().undo()) {
    play('undo');
    $('guesses').hidden = true;
  }
}

function clearAll() {
  if (scene().clear()) {
    play('clear');
    $('guesses').hidden = true;
  }
}

function toggleMute() {
  setMuted(!isMuted());
  $('mute').setAttribute('aria-pressed', isMuted());
  play('select');
}

function stopInteraction() {
  scene().endStroke();
  scene().finish();
  grabber.release();
  swipe.reset();
  state.strokeHand = null;
}

function togglePresent() {
  stopInteraction();
  state.presenting = !state.presenting;
  document.body.classList.toggle('presenting', state.presenting);
  $('present').setAttribute('aria-pressed', state.presenting);
  $('slidebar').hidden = !state.presenting;
  $('guesses').hidden = true;
  scene().dirty = true;
  play('select');
  updateSlideBar();
}

function toggleTool() {
  stopInteraction();
  state.laser = !state.laser;
  play('select');
  updateSlideBar();
}

function changeSlide(step) {
  stopInteraction();
  if (slides.go(step)) play('select');
  updateSlideBar();
}

function updateSlideBar() {
  const n = slides.pages.length;
  $('page').textContent = n ? `${slides.index + 1} / ${n}` : 'No slides';
  $('tool').textContent = state.laser ? 'Laser' : 'Pen';
  $('slide').hidden = !(state.presenting && n);
  $('empty').hidden = !(state.presenting && !n);
  $('toolbar').hidden = state.presenting && state.laser; // nothing to draw with, so keep the slide clear
}

async function openFiles(files) {
  if (!files.length) return;
  if (!state.presenting) togglePresent();
  stopInteraction();
  toast('Opening slides…');
  const failed = await slides.load([...files]);
  toast(failed.length ? `Could not open ${failed.join(', ')}` : 'Slides ready');
  scene().dirty = true;
  updateSlideBar();
}

function save() {
  const s = scene();
  if (!s.objects.length && !(state.presenting && slides.pages.length)) {
    toast('Nothing to save yet');
    return;
  }
  const c = document.createElement('canvas');
  c.width = $('drawing').width;
  c.height = $('drawing').height;
  const ctx = c.getContext('2d');
  beginWorld(ctx);
  s.render(ctx, Infinity); // Infinity: skip any running animation
  s.dirty = true;
  // Backdrop and slide go underneath.
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = 'destination-over';
  const slide = $('slide');
  if (state.presenting && slides.pages.length) {
    ctx.drawImage(slide, (c.width - slide.width) / 2, (c.height - slide.height) / 2);
  }
  ctx.fillStyle = BACKDROP;
  ctx.fillRect(0, 0, c.width, c.height);
  c.toBlob((blob) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `aircanvas-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    play('select');
    toast('Drawing saved');
  }, 'image/png');
}

function showHelp(show) {
  stopInteraction();
  $('onboarding').hidden = !show;
}

$('undo').onclick = undo;
$('save').onclick = save;
$('present').onclick = togglePresent;
$('mute').onclick = toggleMute;
$('mute').setAttribute('aria-pressed', isMuted());
$('help').onclick = () => showHelp(true);
$('gotit').onclick = () => {
  showHelp(false);
  play('select');
};
$('prev').onclick = () => changeSlide(-1);
$('next').onclick = () => changeSlide(1);
$('tool').onclick = toggleTool;
$('open').onclick = () => $('files').click();
$('files').onchange = (e) => {
  openFiles(e.target.files);
  e.target.value = '';
};
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => {
  e.preventDefault();
  if (state.running) openFiles(e.dataTransfer.files);
});

const KEYS = {
  d: () => ($('debug').hidden = !$('debug').hidden),
  z: undo,
  c: clearAll,
  s: save,
  m: toggleMute,
  p: togglePresent,
  h: () => showHelp($('onboarding').hidden),
  escape: () => showHelp(false),
  l: () => state.presenting && toggleTool(),
  arrowleft: () => state.presenting && changeSlide(-1),
  arrowright: () => state.presenting && changeSlide(1),
};
addEventListener('keydown', (e) => {
  if (!state.running || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
  KEYS[e.key.toLowerCase()]?.();
});

let resizeTimer;
function onResize() {
  resizeView([$('drawing'), $('debug'), $('fx')]);
  board.dirty = slides.scene.dirty = true;
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => slides.render(), 150);
}
addEventListener('resize', onResize);
onResize();

// ---------- Recognition ----------

function recognize(doodle) {
  if (!state.canRecognize || state.presenting) return;
  const guesses = recognizer.predict(doodle.strokes);
  $('guesses').querySelector('ol').replaceChildren(...guesses.map(({ label, emoji, p }) => {
    const li = document.createElement('li');
    const name = document.createElement('span');
    name.textContent = `${emoji ?? ''} ${label}`;
    const pct = document.createElement('span');
    pct.textContent = `${Math.round(p * 100)}%`;
    const meter = document.createElement('div');
    meter.className = 'meter';
    const fill = document.createElement('i');
    fill.style.width = `${p * 100}%`;
    meter.append(fill);
    li.append(name, pct, meter);
    return li;
  }));
  $('guesses').hidden = false;
  const [best] = guesses;
  if (best.p > MORPH_CONFIDENCE && best.emoji) {
    scene().setEmoji(doodle, best.emoji, performance.now());
    play('recognise');
  }
}

function finishDoodle() {
  const done = scene().finish();
  if (done) recognize(done);
}

// ---------- Hand input ----------

function endStroke(t) {
  if (!state.strokeHand) return;
  scene().endStroke();
  state.strokeHand = null;
  state.lastStrokeEnd = t;
}

/** Runs once per new camera frame. */
function interact(t) {
  const hand = hands.primary;
  const gesture = hand?.gesture ?? 'none';
  const tracked = hand?.missing === 0;
  const s = scene();
  const modal = !$('onboarding').hidden;

  if (state.strokeHand && (state.strokeHand !== hand || gesture !== 'draw')) endStroke(t);

  const tipPx = hand && toPx(hand.tip);
  const pointing = tracked && (gesture === 'draw' || gesture === 'hover');
  dwell.update(pointing && !state.strokeHand ? tipPx : null, t);

  if (modal) {
    palmHold.reset();
    fistHold.reset();
    return;
  }

  const canDraw = !(state.presenting && state.laser);
  // `raw` reacts before the stabilised gesture, so the end of a stroke has no tail.
  if (tracked && gesture === 'draw' && hand.raw === 'draw' && canDraw) {
    if (state.strokeHand) {
      s.addPoint(hand.tip);
    } else if (!document.elementFromPoint(tipPx.x, tipPx.y)?.closest('.bar')) {
      s.startStroke(hand.tip, state.color, state.size);
      state.strokeHand = hand;
      $('guesses').hidden = true;
    }
  }

  if (!state.strokeHand) {
    const pinching = hands.list.some((h) => h.gesture === 'pinch');
    if (s.active && (pinching || t - state.lastStrokeEnd > FINISH_MS)) finishDoodle();
    grabber.update(hands.list, s);
  }

  // Clearing needs a still palm, so waving or swiping never wipes the drawing.
  const palm = tracked && gesture === 'palm';
  if (palm && (!state.palmAnchor || Math.hypot(hand.wrist.x - state.palmAnchor.x, hand.wrist.y - state.palmAnchor.y) > 90)) {
    state.palmAnchor = { ...hand.wrist };
    palmHold.reset();
  }
  if (!palm) state.palmAnchor = null;
  if (palmHold.update(palm && s.objects.length > 0, t)) clearAll();
  if (fistHold.update(gesture === 'fist' && s.history.length > 0, t)) undo();

  if (hand !== state.swipeHand) {
    swipe.reset(); // the jump from one hand to another is not a swipe
    state.swipeHand = hand;
  }
  if (state.presenting && tracked) {
    const dir = swipe.push({ t, x: hand.wrist.x, y: hand.wrist.y, palm: hand.raw === 'palm' });
    if (dir) {
      palmHold.reset();
      changeSlide(-dir); // hand moves left -> next slide
    }
  }
}

// ---------- Rendering ----------

function drawDebug() {
  beginWorld(debugCtx);
  for (const hand of hands.list) {
    if (hand.missing) continue;
    debugCtx.lineWidth = 4;
    debugCtx.strokeStyle = hand === hands.primary ? '#5eead4' : '#fbbf24';
    debugCtx.beginPath();
    for (const { start, end } of CONNECTIONS) {
      debugCtx.moveTo(hand.points[start].x, hand.points[start].y);
      debugCtx.lineTo(hand.points[end].x, hand.points[end].y);
    }
    debugCtx.stroke();
    debugCtx.fillStyle = '#fff';
    for (const p of hand.points) {
      debugCtx.beginPath();
      debugCtx.arc(p.x, p.y, 6, 0, 7);
      debugCtx.fill();
    }
  }
}

function dot(p, r, fill, stroke) {
  fxCtx.beginPath();
  fxCtx.arc(p.x, p.y, r, 0, 7);
  if (fill) {
    fxCtx.fillStyle = fill;
    fxCtx.fill();
  }
  if (stroke) {
    fxCtx.strokeStyle = stroke;
    fxCtx.lineWidth = 3;
    fxCtx.stroke();
  }
}

function ring(p, r, progress, color) {
  if (!progress) return;
  dot(p, r, null, 'rgb(0 0 0 / 0.35)');
  fxCtx.beginPath();
  fxCtx.arc(p.x, p.y, r, -Math.PI / 2, -Math.PI / 2 + progress * 2 * Math.PI);
  fxCtx.strokeStyle = color;
  fxCtx.lineWidth = 9;
  fxCtx.lineCap = 'round';
  fxCtx.stroke();
}

function drawEffects() {
  beginWorld(fxCtx);
  // Outline the doodle a pinch would grab, or has grabbed.
  const s = scene();
  const near = grabber.object ?? hands.list.filter((h) => h.gesture === 'hover').map((h) => s.pick(h.tip, 0)).find(Boolean);
  if (near) {
    const b = near.bounds();
    const m = 14;
    fxCtx.strokeStyle = grabber.object ? '#5eead4' : 'rgb(255 255 255 / 0.55)';
    fxCtx.lineWidth = 3;
    fxCtx.setLineDash([12, 10]);
    fxCtx.strokeRect(near.x + b.x0 * near.scale - m, near.y + b.y0 * near.scale - m, b.w * near.scale + 2 * m, b.h * near.scale + 2 * m);
    fxCtx.setLineDash([]);
  }

  for (const hand of hands.list) {
    if (hand.gesture === 'pinch') dot(hand.pinchPoint, 14, '#5eead4', '#06231f');
  }
  const hand = hands.primary;
  if (!hand || hand.gesture === 'pinch') return;
  if (state.presenting && state.laser && hand.gesture === 'draw') {
    fxCtx.shadowColor = '#ff2d2d';
    fxCtx.shadowBlur = 30;
    dot(hand.tip, 11, '#ff2d2d');
    fxCtx.shadowBlur = 0;
    dot(hand.tip, 4, '#fff');
  } else if (hand.gesture === 'draw') {
    dot(hand.tip, Math.max(state.size / 2, 5), state.color, '#111');
  } else {
    dot(hand.tip, 9, 'rgb(255 255 255 / 0.85)', '#111');
  }
  ring(hand.tip, 32, dwell.progress, '#5eead4');
  ring(hand.points[9], 70, palmHold.progress, '#ff5a5f');
  ring(hand.points[9], 60, fistHold.progress, '#ffe14d');
}

// ---------- Main loop ----------

const perf = { since: 0, frames: 0, detections: 0, slow: 0, grace: 0 };

function measure(now) {
  perf.frames++;
  const dt = now - perf.since;
  if (dt < 1000) return;
  const fps = (perf.frames * 1000) / dt;
  const tracked = (perf.detections * 1000) / dt;
  $('fps').textContent = `${fps.toFixed(0)} FPS · hands ${tracked.toFixed(0)}/s, ${tracker.ms.toFixed(0)} ms`;
  // dt > 2 s means the tab was in the background, not that the machine is slow.
  perf.slow = fps < MIN_FPS && dt < 2000 && now > perf.grace ? perf.slow + 1 : 0;
  if (perf.slow >= 3) {
    perf.slow = 0;
    perf.grace = now + 3000;
    tracker.downgrade().then((ok) => ok && console.info(`Slow: detection lowered to ${tracker.width}px`));
  }
  Object.assign(perf, { since: now, frames: 0, detections: 0 });
}

function frame() {
  if (!state.running) return;
  requestAnimationFrame(frame);
  const now = performance.now();
  const result = tracker.detect(video, now);
  if (result) {
    perf.detections++;
    hands.update(result, now);
    interact(now);
    $('gesture').textContent = hands.primary ? GESTURES[hands.primary.gesture] : 'No hand';
    if (!$('debug').hidden) drawDebug();
  }
  if (scene().dirty) {
    beginWorld(drawCtx);
    scene().render(drawCtx, now);
  }
  drawEffects();
  measure(now);
}

// ---------- Start ----------

function showError(message) {
  $('error').textContent = message;
  $('error').hidden = false;
}

function stop(message) {
  state.running = false;
  stopInteraction();
  video.srcObject?.getTracks().forEach((t) => t.stop());
  $('ui').hidden = true;
  $('onboarding').hidden = true;
  $('start').hidden = false;
  $('enable').disabled = false;
  $('enable').textContent = 'Try again';
  showError(message);
}

$('enable').onclick = async () => {
  unlock();
  $('error').hidden = true;
  $('enable').disabled = true;
  $('enable').textContent = 'Waiting for camera…';
  let stream;
  try {
    stream = await startCamera(video);
  } catch (e) {
    stop(e.message);
    return;
  }
  $('enable').textContent = 'Loading hand tracking…';
  try {
    if (!tracker.landmarker) await tracker.load();
  } catch (e) {
    console.error(e);
    stop('Hand tracking could not start. Check that hardware acceleration is on, or try the latest Chrome or Edge.');
    return;
  }
  // Drawing works without the recogniser, so its failure isn't fatal.
  if (!state.canRecognize) {
    recognizer.load().then(
      () => (state.canRecognize = true),
      (e) => {
        console.error(e);
        toast('Doodle recognition could not be loaded');
      },
    );
  }
  const syncSize = () => {
    view.vw = video.videoWidth || view.vw;
    view.vh = video.videoHeight || view.vh;
  };
  video.onresize = syncSize;
  syncSize();
  stream.getVideoTracks()[0].onended = () => stop('The camera was disconnected.');
  $('start').hidden = true;
  $('ui').hidden = false;
  $('onboarding').hidden = false;
  state.running = true;
  Object.assign(perf, { since: performance.now(), frames: 0, detections: 0, grace: performance.now() + 5000 });
  requestAnimationFrame(frame);
};

// Lets the browser tests feed in hand poses. Stripped from production builds.
if (import.meta.env.DEV) window.aircanvas = { tracker, hands, board, slides, state, recognizer, view };
