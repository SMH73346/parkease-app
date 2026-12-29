import { defineConfig } from 'vite';

// base './' keeps every path relative, so the same build works inside the APK and on GitHub Pages (/Parkease/).
export default defineConfig({
  base: './',
  build: { target: 'es2019', chunkSizeWarningLimit: 2000 }
});
