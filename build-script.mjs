import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = process.cwd();
const out = path.join(root, 'dist');

execFileSync(process.execPath, [path.join(root, 'check-project-script.mjs')], { stdio: 'inherit' });

const ADMIN_ALLOWLIST = [
  '_headers',
  '404.html',
  'apple-touch-icon.png',
  'card.js',
  'centers.js',
  'cms-config.js',
  'curriculum.js',
  'dar-ihsan-glass.css',
  'de-core.js',
  'eval-scheduler.js',
  'fr-names.js',
  'icon-192.png',
  'icon-512.png',
  'icon-maskable-512.png',
  'icons.css',
  'icons.js',
  'index.html',
  'logo-sq.png',
  'logo.png',
  'manage-theme.css',
  'manage.html',
  'manage.js',
  'manage.webmanifest',
  'mobile-admin.css',
  'navback.js',
  'parent.html',
  'pdf-writer.js',
  'portal.css',
  'pwa.css',
  'pwa.js',
  'qr-encoder.js',
  'qr-gen.js',
  'sw.js',
  'username.js',
  'xlsx-writer.js',
  'zip-builder.js'
];

const FORBIDDEN_PARENTS_FILES = new Set([
  'parent.js',
  'parent-modern.css',
  'parent.webmanifest',
  'parent-guard.js'
]);

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

let copied = 0;
for (const rel of ADMIN_ALLOWLIST) {
  if (FORBIDDEN_PARENTS_FILES.has(rel)) {
    throw new Error(`Forbidden Parents file in Admin allowlist: ${rel}`);
  }
  const src = path.join(root, rel);
  if (!fs.existsSync(src)) {
    throw new Error(`Missing required Admin build file: ${rel}`);
  }
  const dst = path.join(out, rel);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
  copied++;
}

console.log(`Admin production build completed at ${out} (${copied} verified files).`);
