import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const API = process.env.RSSA_API ?? 'http://127.0.0.1:8765';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { '/api': { target: API, changeOrigin: true } },
  },
  // the SGP4 worker (satellite.js) needs ES-module output
  worker: { format: 'es' },
  build: {
    chunkSizeWarningLimit: 4000,
    sourcemap: false,
  },
});
