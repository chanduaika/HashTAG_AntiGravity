import { defineConfig } from 'vite';
import { readdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

function hashtagPrecacheManifest() {
  return {
    name: 'hashtag-precache-manifest',
    async closeBundle() {
      const outputDir = resolve(import.meta.dirname, 'dist');
      const collect = async (directory, prefix = '') => {
        const entries = await readdir(directory, { withFileTypes: true });
        const files = await Promise.all(entries.map(async entry => {
          const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
          return entry.isDirectory() ? collect(join(directory, entry.name), relative) : [relative];
        }));
        return files.flat();
      };
      const assets = (await collect(outputDir))
        .filter(file => /^assets\/.*\.(?:js|css|woff2?|png|jpe?g|svg|webp|ico)$/i.test(file))
        .map(file => `/${file}`);
      await writeFile(join(outputDir, 'precache-manifest.json'), JSON.stringify({ version: 1, assets }));
    },
  };
}

export default defineConfig({
  plugins: [hashtagPrecacheManifest()],
  server: { host: '127.0.0.1', port: 4174, strictPort: true },
  preview: { host: '127.0.0.1', port: 4174, strictPort: true },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        home: resolve(import.meta.dirname, 'index.html'),
        catalog: resolve(import.meta.dirname, 'catalog.html'),
        product: resolve(import.meta.dirname, 'product.html'),
        checkout: resolve(import.meta.dirname, 'checkout.html'),
        account: resolve(import.meta.dirname, 'account.html'),
        repair: resolve(import.meta.dirname, 'repair.html'),
        technician: resolve(import.meta.dirname, 'technician.html'),
        technicianSignin: resolve(import.meta.dirname, 'technician-signin.html'),
        technicianSignup: resolve(import.meta.dirname, 'technician-signup.html'),
        admin: resolve(import.meta.dirname, 'admin.html'),
        support: resolve(import.meta.dirname, 'support.html'),
        signup: resolve(import.meta.dirname, 'signup.html'),
        signin: resolve(import.meta.dirname, 'signin.html'),
        resetPassword: resolve(import.meta.dirname, 'reset-password.html'),
      },
    },
  },
});
