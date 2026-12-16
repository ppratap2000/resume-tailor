/* Assembles the static web app for GitHub Pages: web/ at the root, plus the shared core/ it imports.
   No bundler: the browser loads the ES modules as they are. Usage: node scripts/build-site.mjs [outDir] */
import { cp, rm, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const out = path.resolve(root, process.argv[2] || '_site');

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await cp(path.join(root, 'web'), out, { recursive: true });
await cp(path.join(root, 'core'), path.join(out, 'core'), { recursive: true });
console.log('Site built in ' + path.relative(root, out));
