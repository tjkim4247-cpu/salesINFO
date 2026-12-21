import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const project = new URL('../', import.meta.url);
await build({
  absWorkingDir: fileURLToPath(project),
  entryPoints: ['./cloudflare/entry.mjs'],
  outfile: './pages-dist/_worker.js',
  bundle: true,
  platform: 'browser',
  format: 'esm',
  target: 'es2024',
});
