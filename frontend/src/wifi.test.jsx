import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Clickable WiFi phone link in the header (Deo: "wifi links for all
// pocketpro" + clickable add-on). Source-level checks, same style as
// hero.test.jsx (no @testing-library in this scaffold): the navbar
// renders WifiLink, which asks the backend for the LAN address and
// links it at this page's real port; no address means plain words.
const appText = readFileSync("src/App.jsx", "utf8");
const cssText = readFileSync("src/theme.css", "utf8");
const viteText = readFileSync("vite.config.js", "utf8");

describe("clickable WiFi phone link", () => {
  it("navbar renders the link and it fetches the LAN address", () => {
    expect(appText).toContain("<WifiLink />");
    expect(appText).toContain('fetch("/api/wifi-link")');
    expect(appText).toContain("📱 Open on your phone (same WiFi):");
  });

  it("href uses the LAN host at the page's current port", () => {
    expect(appText).toContain("window.location");
    expect(appText).toMatch(/protocol.*host.*port/);
  });

  it("no usable address is plain text, never an invented link", () => {
    expect(appText).toContain(
      "could not find your WiFi address — use the localhost link on this computer");
    expect(appText).toContain("ppws-wifi-link is-plain");
  });

  it("link is styled readable on the dark navbar", () => {
    expect(cssText).toMatch(/\.ppws-wifi-link\s*\{[^}]*color:\s*#b9ecd2/);
    expect(cssText).toMatch(/\.ppws-wifi-link\s*\{[^}]*text-decoration:\s*underline/);
  });

  it("frontend binds 0.0.0.0 so the phone can reach it", () => {
    expect(viteText).toContain('server: { host: "0.0.0.0"');
    expect(viteText).toContain('preview: { host: "0.0.0.0"');
  });
});
