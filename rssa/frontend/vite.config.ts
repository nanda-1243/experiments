import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const API = process.env.RSSA_API ?? 'http://127.0.0.1:8765';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { '/api': { target: API, changeOrigin: true } },
  },
  build: {
    chunkSizeWarningLimit: 4000,
    sourcemap: false,
  },
});
