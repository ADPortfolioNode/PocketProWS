import { describe, expect, it } from "vitest";
import { isPrivateLanHost, resolveApiUrl } from "./api.js";
import { appendThread, formatThreadTime, normalizeThread } from "./thread.js";

// Next-touch Jan 2: dynamic WiFi same-origin + thread fixed labels.
describe("dynamic WiFi api origin", () => {
  it("private LAN always same-origin, ignoring baked/backend_host", () => {
    for (const host of ["192.168.1.42", "10.0.0.5", "172.16.0.9", "172.31.255.1"]) {
      expect(isPrivateLanHost(host)).toBe(true);
      expect(resolveApiUrl("/api/health", {
        location: { hostname: host },
        baked: "http://127.0.0.1:5003",
        backendHost: "http://localhost:9999",
      })).toBe("/api/health");
    }
    expect(isPrivateLanHost("172.32.0.1")).toBe(false);
    expect(isPrivateLanHost("127.0.0.1")).toBe(false);
  });

  it("loopback baked URL ignored off-loopback, kept on loopback", () => {
    expect(resolveApiUrl("/api/health", {
      location: { hostname: "example.com" }, baked: "http://localhost:5003",
    })).toBe("/api/health");
    expect(resolveApiUrl("/api/health", {
      location: { hostname: "127.0.0.1" }, baked: "http://127.0.0.1:5003",
    })).toBe("http://127.0.0.1:5003/api/health");
    expect(resolveApiUrl("/api/health", { location: { hostname: "127.0.0.1" } }))
      .toBe("/api/health");
  });
});

describe("thread appends", () => {
  it("fixed label + timestamp, earlier entries never change", () => {
    const t1 = new Date("2027-01-02T01:00:00Z");
    const log1 = appendThread([], { role: "user", text: "hi" }, t1);
    expect(log1[0].label).toBe("You");
    expect(log1[0].ts).toBe(t1.toISOString());
    const log2 = appendThread(log1, { role: "assistant", text: "hello" },
      new Date("2027-01-02T01:01:00Z"));
    expect(log2).toHaveLength(2);
    expect(log2[0]).toBe(log1[0]); // identity preserved, not relabelled
    expect(log2[1].label).toBe("Concierge");
    expect(formatThreadTime(log2[1].ts)).not.toBe("");
    expect(formatThreadTime("")).toBe("");
  });

  it("server history keeps stored label/ts exactly", () => {
    const msgs = normalizeThread([
      { id: "a", role: "user", text: "x", label: "You", ts: "2027-01-01T00:00:00Z" },
      { role: "assistant", text: "old entry, no ts" },
    ]);
    expect(msgs[0].ts).toBe("2027-01-01T00:00:00Z");
    expect(msgs[1].label).toBe("Concierge");
    expect(msgs[1].ts).toBeUndefined(); // never invent a time
  });
});
