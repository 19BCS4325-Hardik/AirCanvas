// Copies third-party runtime files out of node_modules into public/vendor, so
// the app serves them itself instead of loading them from a CDN.
import { cpSync, mkdirSync, rmSync } from 'node:fs';

const out = 'public/vendor';
rmSync(out, { recursive: true, force: true });
mkdirSync(`${out}/mediapipe`, { recursive: true });
for (const f of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm']) {
  cpSync(`node_modules/@mediapipe/tasks-vision/wasm/${f}`, `${out}/mediapipe/${f}`);
}
for (const d of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
  cpSync(`node_modules/pdfjs-dist/${d}`, `${out}/pdfjs/${d}`, { recursive: true });
}
