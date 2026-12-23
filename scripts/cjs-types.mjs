// Copies dist/types (ES module declarations) to dist/types-cjs with .d.cts files, so TypeScript projects that
// `require('@kemypay/node')` (module "NodeNext" / "Node16") get declarations of the right module kind.
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const FROM = 'dist/types';
const TO = 'dist/types-cjs';
rmSync(TO, { recursive: true, force: true });

function copy(dir, out) {
  mkdirSync(out, { recursive: true });
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      copy(path, join(out, name));
    } else if (name.endsWith('.d.ts')) {
      const text = readFileSync(path, 'utf8').replace(/(['"]\.{1,2}\/[^'"]+)\.js(['"])/g, '$1.cjs$2');
      writeFileSync(join(out, name.replace(/\.d\.ts$/, '.d.cts')), text);
    }
  }
}
copy(FROM, TO);
console.log('Built dist/types-cjs');
