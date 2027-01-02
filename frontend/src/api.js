// Dynamic WiFi API origin (PocketProSBA PR #42 pattern, next-touch).
//
// A private-LAN page origin (192.168/10/172.16-31) was served by this
// app's frontend, which proxies /api to the backend — so it ALWAYS
// uses same-origin /api there, ignoring any baked/stale API URL or
// backend_host link. A baked loopback API URL points a phone at
// itself; that is how a WiFi link dies while the host PC works.
export const isPrivateLanHost = (hostname) =>
  /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(hostname || "");

export function resolveApiUrl(path, { location, baked = "", backendHost = "" } = {}) {
  const clean = path.startsWith("/") ? path : `/${path}`;
  const hostname = location?.hostname || "";
  // Private LAN first: same-origin wins over every baked/stale value.
  if (isPrivateLanHost(hostname)) return clean;
  const pageIsLoopback = ["localhost", "127.0.0.1", "::1"].includes(hostname);
  const candidate = backendHost || baked;
  if (candidate) {
    const base = candidate.replace(/\/api\/?$/, "").replace(/\/+$/, "");
    const candidateIsLoopback = /:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/i.test(base);
    // A loopback candidate off-loopback can never be reached: same-origin.
    if (!(candidateIsLoopback && !pageIsLoopback)) return `${base}${clean}`;
  }
  return clean;
}

export function apiUrl(path) {
  if (typeof window === "undefined") return path;
  const params = new URLSearchParams(window.location.search);
  return resolveApiUrl(path, {
    location: window.location,
    baked: import.meta.env?.VITE_API_URL || import.meta.env?.VITE_BACKEND_URL || "",
    backendHost: params.get("backend_host") || params.get("backendUrl") || "",
  });
}
