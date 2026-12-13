import { defineConfig } from 'vite';
// base './' -> the built site works from any folder / sub-path (e.g. a shared drive or static host)
export default defineConfig({
  base: './',
  build: { outDir: 'dist', chunkSizeWarningLimit: 1200 },
  server: { host: true, port: 5173 },
});
