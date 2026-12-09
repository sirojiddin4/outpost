/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Relative base so dist/ works from any sub-path (GitHub Pages project sites, Cloudflare Pages).
export default defineConfig({
  base: './',
  plugins: [react()],
  worker: { format: 'es' },
  test: {
    include: process.env.ENGINE_TESTS ? ['tests/integration/**/*.test.ts'] : ['tests/unit/**/*.test.ts'],
    environment: 'node',
  },
});
