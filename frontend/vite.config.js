import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Ports come from start.sh (POCKETPROWS_BE_PORT / POCKETPROWS_FE_PORT),
// which bumps +1 while the default is taken. Defaults keep the old behaviour.
// The backend host defaults to 127.0.0.1 (native flow); the Docker stack
// sets POCKETPROWS_BE_HOST=backend so the proxy reaches the backend service.
const bePort = Number(process.env.POCKETPROWS_BE_PORT || 5003);
const fePort = Number(process.env.POCKETPROWS_FE_PORT || 3003);
const beHost = process.env.POCKETPROWS_BE_HOST || "127.0.0.1";

export default defineConfig({
  plugins: [react()],
  // host 0.0.0.0 (not vite's "localhost", which can resolve to ::1 and
  // leave 127.0.0.1 unbound): the health check and printed URL work,
  // and a phone on the same WiFi can open the phone link. The backend
  // stays on 127.0.0.1 — phones reach it only through this proxy, so
  // the concierge/admin/email-send endpoints are never directly on
  // the LAN.
  server: { host: "0.0.0.0", port: fePort, strictPort: true, proxy: { "/api": `http://${beHost}:${bePort}` } },
  preview: { host: "0.0.0.0", port: fePort, strictPort: true, proxy: { "/api": `http://${beHost}:${bePort}` } },
  test: { environment: "jsdom" },
});
