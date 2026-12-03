import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = process.cwd();
const ignored = new Set(['node_modules', 'dist', '.git']);
const forbidden = new Set(['parent.js', 'parent-modern.css', 'parent.webmanifest', 'parent-guard.js']);

function walk(dir) {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ignored.has(ent.name)) continue;
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

const files = walk(root);
for (const f of files) {
  const base = path.basename(f);
  if (forbidden.has(base)) {
    throw new Error(`Isolation violation: Parents-only file found in Admin project: ${base}`);
  }
}

const js = files.filter(f => f.endsWith('.js'));
for (const file of js) {
  execFileSync(process.execPath, ['--check', file], { stdio: 'inherit' });
}

if (!fs.existsSync(path.join(root, 'index.html')) || !fs.existsSync(path.join(root, 'manage.html'))) {
  throw new Error('Admin HTML entry points (index.html / manage.html) are missing');
}

console.log(`Admin syntax & isolation check passed: ${js.length} JS files; ${files.length} project files inspected.`);
