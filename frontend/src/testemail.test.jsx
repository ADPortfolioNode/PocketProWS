import { describe, expect, it, vi, afterEach } from "vitest";
import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";

// First-send check: review the exact test message first; only
// "Approve and send test" posts, with confirm: true. Reviewing
// sends nothing, and no recruiter mail is involved.

const PREVIEW = { subject: "PocketProWS first-send check",
  body: "This is the PocketProWS first-send check.\n\nNo recruiter mail was queued or sent for this check." };

function mockFetch(calls, mailStatus) {
  const routes = {
    "/api/health": { status: "ok", app: "PocketProWS", free_sources: [] },
    "/api/profiles": { profiles: [] },
    "/api/profiles/active": { active_profile_id: "", header: null },
    "/api/mail/status": mailStatus,
  };
  return vi.fn(async (url, opts = {}) => {
    const method = opts.method || "GET";
    calls.push({ url, method, body: opts.body ? JSON.parse(opts.body) : null });
    if (url === "/api/mail/test" && method === "POST") {
      return { ok: true, status: 200, json: async () => ({
        test: true, recruiter_mail_queued: false, recruiter_mail_sent: false,
        emailed: { to: "deoism+muse@gmail.com", subject: PREVIEW.subject,
                   from: "sender@example.com", attachment: "", at: "2026-12-22T17:00:00Z" } }) };
    }
    const data = routes[url];
    if (!data) return { ok: false, status: 404, json: async () => ({ detail: "not found" }) };
    return { ok: true, status: 200, json: async () => data };
  });
}

afterEach(() => { document.body.innerHTML = ""; vi.unstubAllGlobals(); });

describe("email first-send check", () => {
  it("holds at exact review, then sends one approved test", async () => {
    const calls = [];
    vi.stubGlobal("fetch", mockFetch(calls,
      { configured: true, from: "sender@example.com", missing: [], test_preview: PREVIEW }));
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(<App />);
    await vi.waitFor(() => {
      expect(container.querySelector(".ppws-test-email")).toBeTruthy();
      expect(container.querySelector(".ppws-test-email").textContent)
        .toContain("Email first-send check");
    }, { timeout: 3000 });
    const testPosts = () => calls.filter((c) => c.url === "/api/mail/test" && c.method === "POST");
    expect(testPosts().length).toBe(0);
    const toInput = container.querySelector('.ppws-test-email input[type="email"]');
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
    setter.call(toInput, "deoism+muse@gmail.com");
    toInput.dispatchEvent(new Event("input", { bubbles: true }));
    [...container.querySelectorAll("button")].find((b) => b.textContent === "Review test send").click();
    await vi.waitFor(() => {
      const box = container.querySelector(".ppws-test-email").textContent;
      expect(box).toContain("deoism+muse@gmail.com");
      expect(box).toContain(PREVIEW.subject);
      expect(box).toContain("No recruiter mail was queued or sent");
    }, { timeout: 3000 });
    expect(testPosts().length).toBe(0); // reviewing is not sending
    [...container.querySelectorAll("button")].find((b) => b.textContent === "Approve and send test").click();
    await vi.waitFor(() => {
      expect(testPosts().length).toBe(1);
      expect(testPosts()[0].body).toEqual({ to: "deoism+muse@gmail.com", confirm: true });
      expect(container.querySelector(".ppws-test-email").textContent)
        .toContain("Test sent to deoism+muse@gmail.com");
    }, { timeout: 3000 });
    root.unmount();
  });

  it("names missing SMTP settings honestly when unconfigured", async () => {
    const calls = [];
    vi.stubGlobal("fetch", mockFetch(calls,
      { configured: false, from: "", test_preview: PREVIEW,
        missing: ["POCKETPROWS_SMTP_HOST", "POCKETPROWS_SMTP_USER", "POCKETPROWS_SMTP_PASSWORD"] }));
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(<App />);
    await vi.waitFor(() => {
      const box = container.querySelector(".ppws-test-email").textContent;
      expect(box).toContain("not configured yet");
      expect(box).toContain("POCKETPROWS_SMTP_HOST");
      expect(box).toContain("local .env");
    }, { timeout: 3000 });
    expect([...container.querySelectorAll("button")]
      .some((b) => b.textContent === "Review test send")).toBe(false);
    root.unmount();
  });
});
