import { Scene } from './scene.js';
import { view } from './view.js';

async function openPdf(file) {
  // Loaded on demand: most visits never open a PDF.
  const [pdfjs, { default: worker }] = await Promise.all([
    import('pdfjs-dist/build/pdf.min.mjs'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker;
  const at = (d) => new URL(`vendor/pdfjs/${d}/`, document.baseURI).href;
  return pdfjs.getDocument({
    data: await file.arrayBuffer(),
    cMapUrl: at('cmaps'),
    cMapPacked: true,
    standardFontDataUrl: at('standard_fonts'),
    wasmUrl: at('wasm'),
    iccUrl: at('iccs'),
  }).promise;
}

async function openImage(file) {
  const img = new Image();
  img.src = URL.createObjectURL(file);
  await img.decode();
  return img;
}

const isPdf = (f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);

/** Slides from images and/or PDFs. Each one has its own annotation scene. */
export class Slides {
  pages = [];
  index = 0;
  blank = new Scene(); // annotations before any slides are loaded
  #token = 0;

  constructor(canvas) {
    this.canvas = canvas;
  }

  get scene() {
    return this.pages[this.index]?.scene ?? this.blank;
  }

  /** Replaces the current deck. @returns names of files that could not be opened */
  async load(files) {
    const pages = [], failed = [];
    for (const file of files) {
      try {
        if (isPdf(file)) {
          const pdf = await openPdf(file);
          for (let i = 1; i <= pdf.numPages; i++) pages.push({ pdf, number: i, scene: new Scene() });
        } else {
          pages.push({ image: await openImage(file), scene: new Scene() });
        }
      } catch (e) {
        console.error(file.name, e);
        failed.push(file.name);
      }
    }
    if (pages.length) {
      for (const p of this.pages) if (p.image) URL.revokeObjectURL(p.image.src);
      this.pages = pages;
      this.index = 0;
      await this.render();
    }
    return failed;
  }

  /** @returns false at either end of the deck */
  go(step) {
    const next = this.index + step;
    if (next < 0 || next >= this.pages.length) return false;
    this.scene.endStroke();
    this.scene.finish();
    this.index = next;
    this.scene.dirty = true;
    this.render();
    return true;
  }

  async render() {
    const page = this.pages[this.index];
    if (!page) return;
    const token = ++this.#token;
    let source = page.image;
    let w = source?.naturalWidth || 1600, h = source?.naturalHeight || 900;
    let pdfPage;
    if (page.pdf) {
      pdfPage = await page.pdf.getPage(page.number);
      ({ width: w, height: h } = pdfPage.getViewport({ scale: 1 }));
    }
    const fit = Math.min(view.w / w, view.h / h);
    const cw = Math.round(w * fit * view.dpr), ch = Math.round(h * fit * view.dpr);
    if (pdfPage) {
      // Render off-screen, so quick page flips never show a half-drawn or stale page.
      source = document.createElement('canvas');
      source.width = cw;
      source.height = ch;
      await pdfPage.render({ canvas: source, viewport: pdfPage.getViewport({ scale: fit * view.dpr }) }).promise;
    }
    if (token !== this.#token) return;
    this.canvas.width = cw;
    this.canvas.height = ch;
    this.canvas.style.width = `${cw / view.dpr}px`;
    this.canvas.style.height = `${ch / view.dpr}px`;
    this.canvas.getContext('2d').drawImage(source, 0, 0, cw, ch);
  }
}
