// Builds the neon demo into one self-contained HTML file.
//   node prototype/neon/build.mjs [output.html]      (default: prototype/neon/dist/index.html)
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, runnerImport } from 'vite';

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(process.argv[2] ?? `${here}/dist/index.html`);

const { module } = await runnerImport(`${here}/section.ts`);
const result = await build({
  configFile: false,
  root: here,
  logLevel: 'warn',
  define: { __SECTION__: JSON.stringify(module.default) },
  build: {
    write: false,
    modulePreload: false,
    rollupOptions: { input: `${here}/main.ts`, output: { format: 'iife' } },
  },
});
const chunks = (Array.isArray(result) ? result[0] : result).output;
if (chunks.length !== 1) throw new Error(`Expected one chunk, got ${chunks.map((c) => c.fileName)}`);
const script = chunks[0].code.replace(/<\/script/gi, '<\\/script');
const html = readFileSync(`${here}/index.html`, 'utf8').replace('<!--script-->', () => `<script>${script}</script>`);
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, html);
console.log(`${out}: ${(html.length / 1024).toFixed(0)} KiB`);
