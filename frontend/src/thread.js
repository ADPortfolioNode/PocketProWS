// Thread standard (next-touch): the concierge thread renders as a
// scrolling transcript over time — every append carries a fixed
// label and a timestamp, and earlier entries never change label,
// time, or place when later ones arrive.
//
// Labels are fixed by role at append time and stored on the message;
// they never re-derive from the active profile or workflow step, so
// switching clients cannot relabel history.
export const THREAD_LABELS = { user: "You", assistant: "Concierge", topic: "Topic" };

let seq = 0;

export function stampMessage(message, now = new Date()) {
  if (message.ts && message.label && message.id) return message;
  seq += 1;
  return {
    ...message,
    id: message.id || `m-${now.getTime()}-${seq}`,
    label: message.label || THREAD_LABELS[message.role] || "Concierge",
    ts: message.ts || now.toISOString(),
  };
}

// Append-only: returns a new array, prior entries keep identity.
export function appendThread(log, message, now) {
  return [...(log || []), stampMessage(message, now)];
}

// Server history is truth: keep its id/label/ts exactly; only fill a
// fixed label for old entries that predate labels (never invent a time).
export function normalizeThread(messages) {
  return (messages || []).map((m) => ({
    ...m,
    label: m.label || THREAD_LABELS[m.role] || "Concierge",
  }));
}

export function formatThreadTime(ts) {
  if (!ts) return "";
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString([], {
    month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
  });
}
