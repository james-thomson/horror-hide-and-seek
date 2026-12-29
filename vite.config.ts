import { defineConfig } from 'vite';

// `host: true` listens on every network interface, so phones on the same
// Wi-Fi can connect. Fixed ports mean one firewall rule keeps working.
export default defineConfig({
  server: { host: true, port: 5173, strictPort: true },
  preview: { host: true, port: 5173, strictPort: true },
  build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
});
