// Builds dist/index.mjs (ES module) and dist/index.cjs (CommonJS) from src/index.ts. Types come from tsc.
import { build } from 'esbuild';
import { rmSync } from 'node:fs';

rmSync('dist', { recursive: true, force: true });

const common = {
  entryPoints: ['src/index.ts'],
  bundle: true,
  platform: 'node',
  target: 'node18',
  sourcemap: true,
  legalComments: 'none',
};

await build({ ...common, format: 'esm', outfile: 'dist/index.mjs' });
await build({ ...common, format: 'cjs', outfile: 'dist/index.cjs' });
console.log('Built dist/index.mjs and dist/index.cjs');
