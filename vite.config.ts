import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  // Three.js makes one chunk of about 650 KiB; it stays one, so the page can be packed into a single file.
  build: { chunkSizeWarningLimit: 900 },
  // A classic worker, inlined by the import in main.ts, also starts in a sandboxed frame.
  worker: { format: 'iife' },
});
