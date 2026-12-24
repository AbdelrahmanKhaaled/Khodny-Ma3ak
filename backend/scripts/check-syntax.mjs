import { readdirSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';
import { spawnSync } from 'node:child_process';

const roots = ['src', 'tests', 'scripts', 'prisma', 'eslint.config.js', 'prisma.config.js'];
const files = [];
const walk = (p) => {
  const s = statSync(p, { throwIfNoEntry: false });
  if (!s) return;
  if (s.isDirectory()) return readdirSync(p).forEach((f) => walk(join(p, f)));
  if (['.js', '.mjs'].includes(extname(p))) files.push(p);
};
roots.forEach(walk);

let failed = 0;
for (const f of files) {
  const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
  if (r.status !== 0) { failed++; console.error(`FAIL ${f}\n${r.stderr}`); }
}
console.log(`syntax check: ${files.length - failed}/${files.length} files OK`);
process.exit(failed ? 1 : 0);