import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Im Dev-Betrieb läuft der Fastify-Server separat (Port 8080); /api wird dorthin weitergeleitet.
export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    proxy: {
      '/api': `http://localhost:${process.env.PORT ?? 8080}`,
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
