import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Ports come from start.sh (POCKETPROWS_BE_PORT / POCKETPROWS_FE_PORT),
// which bumps +1 while the default is taken. Defaults keep the old behaviour.
// The backend host defaults to 127.0.0.1 (native flow); the Docker stack
// sets POCKETPROWS_BE_HOST=backend so the proxy reaches the backend service.
const bePort = Number(process.env.POCKETPROWS_BE_PORT || 5003);
const fePort = Number(process.env.POCKETPROWS_FE_PORT || 3003);
const beHost = process.env.POCKETPROWS_BE_HOST || "127.0.0.1";

// Dynamic WiFi (SBA PR #42 pattern): the page answers on any Host —
// the LAN IP a phone opens, not only loopback (allowedHosts, the
// vite equivalent of nginx server_name _;) — and the shell is never
// cached (no-store), so a rebuild cannot keep serving a stale bundle
// on the WiFi origin. /api is always same-origin through this proxy;
// see src/api.js (private-LAN origin ignores baked/stale API URLs).
const noStore = { "Cache-Control": "no-store, no-cache, must-revalidate" };

export default defineConfig({
  plugins: [react()],
  // Never the name that can resolve to ::1 and leave 127.0.0.1 unbound.
  // Frontend binds 0.0.0.0 (WiFi network link primary, standard 3);
  // backend stays 127.0.0.1 behind this proxy.
  server: { host: "0.0.0.0", port: fePort, strictPort: true, allowedHosts: true, headers: noStore, proxy: { "/api": `http://${beHost}:${bePort}` } },
  preview: { host: "0.0.0.0", port: fePort, strictPort: true, allowedHosts: true, headers: noStore, proxy: { "/api": `http://${beHost}:${bePort}` } },
  test: { environment: "jsdom" },
});
