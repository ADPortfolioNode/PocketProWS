# PocketProWS frontend: Vite dev server, same as the native flow, so the
# /api proxy and the backend identity pairing behave identically.
# Container port is fixed at 3003; start.sh --docker publishes it on the
# resolved host port (3003, bumped +1 past foreign holders).
FROM node:20-slim

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .

EXPOSE 3003

# The dev server binds 0.0.0.0 (vite.config.js, and these CLI flags) so
# the published port reaches it and a phone on the same WiFi can open
# the phone link. The backend stays 127.0.0.1-published/proxied.
CMD ["./node_modules/.bin/vite", "--host", "0.0.0.0", "--port", "3003", "--strictPort"]
