// Checks the JavaScript loaded at start against the 150 KB gzipped budget.
// "Loaded at start" is the entry script plus everything it imports statically;
// chunks behind a dynamic import() load on first use and don't count.
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

const BUDGET = 150 * 1024;
const dist = resolve(import.meta.dirname, '../dist');
const html = readFileSync(join(dist, 'index.html'), 'utf8');
const entry = html.match(/<script[^>]+src="([^"]+)"/)?.[1];
if (!entry) throw new Error('no entry script in dist/index.html');

const seen = new Map();
function add(file) {
  if (seen.has(file)) return;
  const code = readFileSync(file, 'utf8');
  seen.set(file, gzipSync(code).length);
  for (const [, spec] of code.matchAll(/(?:\bfrom|\bimport)\s*["'](\.[^"']+)["']/g)) {
    add(join(dirname(file), spec));
  }
}
add(join(dist, entry));

let total = 0;
for (const [file, size] of seen) {
  total += size;
  console.log(`${(size / 1024).toFixed(1).padStart(7)} KB  ${file.slice(dist.length + 1)}`);
}
const ok = total <= BUDGET;
console.log(`${(total / 1024).toFixed(1).padStart(7)} KB  start-up JavaScript, gzipped (budget 150 KB) ${ok ? 'ok' : 'OVER BUDGET'}`);
process.exit(ok ? 0 : 1);
