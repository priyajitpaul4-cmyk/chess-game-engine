import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Relative base keeps the build working from any path (e.g. GitHub Pages).
  base: './',
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: false,
    // Needed when the app is served through the Arena preview proxy.
    allowedHosts: true,
  },
  preview: {
    host: '0.0.0.0',
    allowedHosts: true,
  },
  // Engine tests run full-strength searches, so they need room.
  test: { environment: 'node', testTimeout: 60_000 },
});
