import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const jsFiles = [
  'app.js',
  'async-utils.js',
  'auth.js',
  'commerce.js',
  'products.js',
  'repair.js',
  'server.mjs',
  'supabase.js',
  'technician-signup.js',
  'technician-tools.js',
  'admin.js',
  'vite.config.js',
  'public/service-worker.js',
];

let checks = 0;
for (const rel of jsFiles) {
  const full = path.join(root, rel);
  execFileSync(process.execPath, ['--check', full], { stdio: 'pipe' });
  checks++;
}

const requiredHtml = [
  'index.html',
  'catalog.html',
  'product.html',
  'checkout.html',
  'account.html',
  'repair.html',
  'support.html',
  'signin.html',
  'signup.html',
  'reset-password.html',
  'technician.html',
  'technician-signin.html',
  'technician-signup.html',
  'admin.html',
];

for (const html of requiredHtml) {
  const full = path.join(root, html);
  if (!fs.existsSync(full)) throw new Error(`Missing HTML page: ${html}`);
  checks++;
}

const distDir = path.join(root, 'dist');
if (fs.existsSync(distDir)) {
  const manifestPath = path.join(distDir, 'precache-manifest.json');
  if (!fs.existsSync(manifestPath)) throw new Error('Missing dist/precache-manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (!Array.isArray(manifest.assets) || manifest.assets.length === 0) {
    throw new Error('dist/precache-manifest.json has no assets');
  }
  for (const asset of manifest.assets) {
    const target = path.join(distDir, asset.replace(/^\//, ''));
    if (!fs.existsSync(target)) throw new Error(`Precache asset missing on disk: ${asset}`);
  }
  checks += manifest.assets.length;
}

console.log(`verify-app: ${checks} checks passed (syntax, HTML entries, dist precache manifest).`);
