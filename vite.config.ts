import { defineConfig } from 'vite';

/** Where `npm run dev` runs the multiplayer server. */
const MULTIPLAYER = 'http://127.0.0.1:2567';

// `host: true` listens on every network interface, so phones on the same
// Wi-Fi can connect. A fixed port means one firewall rule keeps working, so
// multiplayer traffic is passed on from here rather than using its own port.
export default defineConfig({
  server: {
    host: true,
    port: 5173,
    strictPort: true,
    proxy: {
      '/matchmake': MULTIPLAYER,
      // Players connect to /<process>/<room>?sessionId=...
      '^/[\\w-]+/[\\w-]+\\?.*sessionId=': { target: MULTIPLAYER, ws: true },
    },
  },
  build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
});
