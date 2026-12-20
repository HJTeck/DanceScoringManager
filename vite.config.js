import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const hub = 'http://localhost:8080';
export default defineConfig({
  root: 'client',
  plugins: [react()],
  build: { outDir: '../dist', emptyOutDir: true },
  server: {
    host: true,
    fs: { allow: ['..'] },
    proxy: { '/api': hub, '/uploads': hub, '/ws': { target: hub, ws: true } },
  },
});
