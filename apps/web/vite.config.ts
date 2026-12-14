import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Geliştirmede /api ve /v1 istekleri Gateway'e (8780) yönlendirilir.
// Üretimde arayüz derlenir (npm run build) ve Gateway tarafından aynı porttan sunulur.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': { target: 'http://127.0.0.1:8780', changeOrigin: false },
      '/v1': { target: 'http://127.0.0.1:8780', changeOrigin: false },
      // Yerel ajan sunucusu (yonga ui). Host başlığı hedefe göre yazılır; sunucu yalnızca kendi adresini kabul eder.
      '/agent': { target: 'http://127.0.0.1:8781', changeOrigin: true },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 1500,
  },
});
