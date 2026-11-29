import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig({
  plugins: [react()],
  base: './',
  build: {
    outDir: 'dist-renderer',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, 'index.html'),
        pill: path.resolve(__dirname, 'pill.html'),
        picker: path.resolve(__dirname, 'picker.html'),
      },
    },
  },
  server: {
    port: 5173,
    strictPort: true,
  },
});
