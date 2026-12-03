import { defineConfig } from 'vitest/config';
import vue from '@vitejs/plugin-vue';
import { fileURLToPath, URL } from 'node:url';

// 브라우저는 프런트엔드 9513 한 곳만 본다. /api는 같은 출처로 받아 백엔드로 넘긴다.
const backendPort = process.env.BACKEND_PORT ?? 9533;
const allowedHosts = ['p13.sumzip.com', 'localhost', '127.0.0.1', '.sumzip.com'];
const common = {
  host: '0.0.0.0',
  port: 9513,
  strictPort: true,
  allowedHosts,
  proxy: { '/api': { target: `http://127.0.0.1:${backendPort}`, changeOrigin: false } },
};

export default defineConfig({
  plugins: [vue()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: { ...common },
  preview: { ...common },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.spec.ts'],
    globals: false,
  },
});
