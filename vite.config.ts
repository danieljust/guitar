import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  // A classic worker, inlined by the import in main.ts, also starts in a sandboxed frame.
  worker: { format: 'iife' },
});
