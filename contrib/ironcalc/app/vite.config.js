import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Relative asset URLs: the page is served under the service's prefix.
export default defineConfig({
  base: './',
  plugins: [react()],
  build: { target: 'es2022', chunkSizeWarningLimit: 20000 },
});
