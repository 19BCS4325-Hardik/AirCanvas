import { defineConfig } from 'vite';

// Only allow network connections to our own origin. MediaPipe otherwise posts
// usage metrics to Google; this keeps the app fully local.
const localOnly = {
  name: 'local-only-csp',
  transformIndexHtml: {
    order: 'pre',
    handler: (_html, ctx) => [{
      tag: 'meta',
      attrs: {
        'http-equiv': 'Content-Security-Policy',
        content: `connect-src 'self' blob: data:${ctx.server ? ' ws:' : ''}`,
      },
      injectTo: 'head-prepend',
    }],
  },
};

export default defineConfig({
  base: './', // relative paths, so it works under any GitHub Pages repo name
  plugins: [localOnly],
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
});
