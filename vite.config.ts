import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  worker: {
    format: 'es',
  },
  assetsInclude: ['**/*.mid', '**/*.midi'],
  build: {
    outDir: 'dist',
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 3000,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('opensheetmusicdisplay')) return 'osmd';
          if (id.includes('spessasynth')) return 'spessasynth';
          if (id.includes('tonal')) return 'tonal';
          return undefined;
        },
      },
    },
  },
});
