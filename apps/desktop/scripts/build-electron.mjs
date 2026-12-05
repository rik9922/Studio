import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const desktopRoot = path.resolve(__dirname, '..');

await Promise.all([
  esbuild.build({
    entryPoints: [path.join(desktopRoot, 'src/main/index.ts')],
    outfile: path.join(desktopRoot, 'dist/main/index.cjs'),
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node24',
    sourcemap: true,
    external: ['electron', 'node:sqlite'],
  }),
  esbuild.build({
    entryPoints: [path.join(desktopRoot, 'src/preload/index.ts')],
    outfile: path.join(desktopRoot, 'dist/preload/index.cjs'),
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node24',
    sourcemap: true,
    external: ['electron'],
  }),
]);

console.log('[desktop] Built main and preload bundles.');
