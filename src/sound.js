// Small synthesised effects, so there are no audio files to load.
// [frequency Hz, start s, length s, optional end frequency]
const EFFECTS = {
  select: [[660, 0, 0.07], [990, 0.05, 0.09]],
  undo: [[520, 0, 0.12, 300]],
  clear: [[700, 0, 0.35, 120]],
  recognise: [[523, 0, 0.12], [659, 0.09, 0.12], [784, 0.18, 0.12], [1047, 0.27, 0.3]],
};

let ctx;
let muted = localStorage.getItem('aircanvas-muted') === '1';

export const isMuted = () => muted;

export function setMuted(m) {
  muted = m;
  localStorage.setItem('aircanvas-muted', m ? '1' : '0');
}

/** Must first be called from a click, or the browser keeps audio suspended. */
export function unlock() {
  ctx ??= new AudioContext();
  ctx.resume();
}

export function play(name) {
  if (muted || !ctx) return;
  for (const [f, at, len, end] of EFFECTS[name]) {
    const t = ctx.currentTime + at;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(f, t);
    if (end) osc.frequency.exponentialRampToValueAtTime(end, t + len);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.14, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + len);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + len + 0.02);
  }
}
