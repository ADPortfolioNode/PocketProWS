import { useEffect, useRef, useState } from "react";
import { apiUrl } from "./api.js";
import { appendThread, formatThreadTime, normalizeThread } from "./thread.js";

// PocketProWS — Recruiter Workstation, single-page dashboard.
//
// PROFILE model (Anthony, 2026-11-07): the PROFILE is the unit of
// separation. One profile holds exactly ONE client (the job seeker — the
// client seeks work; the employer hires), never two people in one profile.
// Each profile gets its own personal resources: work history, documents,
// interview answers, job search preferences, saved jobs, workflow, RAG.
// Profiles are kept strictly separate.
//
// HEADER: dynamically populated from the ACTIVE profile — GET
// /api/profiles/active — showing the active profile's client name, target
// roles, location/remote preference and workflow step. It is re-fetched
// every time the active profile is switched, created, edited, or an
// interview answer is saved, so it is never hard-coded and never stale.
// No client name is hard-coded anywhere in this file.
const WORKFLOW_LABELS = {
  documents: "Documents", interview: "Interview", preferences: "Preferences",
  job_search: "Job search", applications: "Applications", follow_up: "Follow-up",
};
// Which panel each workflow step lives in. The page focuses ONE panel at
// a time — the current step's — and minimizes the rest (Anthony,
// 2026-11-21: the user's step dominates the content area).
const PANEL_FOR_STEP = {
  documents: "documents", interview: "interview", preferences: "interview",
  job_search: "search", applications: "agents", follow_up: "agents",
};
const PANEL_ORDER = ["documents", "interview", "search", "agents"];

// Presentational only: photography + one-line guidance for the "How it
// works" workflow cards. No behavior reads these.
const HERO_IMAGE = "https://images.unsplash.com/photo-1497366216548-37526070297c?auto=format&fit=crop&w=2000&q=70";
const CONCIERGE_IMAGE = "https://images.unsplash.com/photo-1519389950473-47ba0277781c?auto=format&fit=crop&w=1200&q=70";
const STEP_IMAGES = {
  interview: "https://images.unsplash.com/photo-1521791136064-7986c2920216?auto=format&fit=crop&w=900&q=70",
  documents: "https://images.unsplash.com/photo-1454165804606-c3d57bc86b40?auto=format&fit=crop&w=900&q=70",
  preferences: "https://images.unsplash.com/photo-1573164713988-8665fc963095?auto=format&fit=crop&w=900&q=70",
  job_search: "https://images.unsplash.com/photo-1486312338219-ce68d2c6f44d?auto=format&fit=crop&w=900&q=70",
  applications: "https://images.unsplash.com/photo-1434030216411-0b793f4b4173?auto=format&fit=crop&w=900&q=70",
  follow_up: "https://images.unsplash.com/photo-1423666639041-f56000c27a9a?auto=format&fit=crop&w=900&q=70",
};
const STEP_ALT = {
  interview: "A recruiter shaking hands with a client at the start of a conversation",
  documents: "A desk with a laptop, notebook and planning documents",
  preferences: "A professional working at a computer, setting her preferences",
  job_search: "Hands typing on a laptop, searching for roles",
  applications: "Writing application notes in a notebook beside a laptop",
  follow_up: "A phone call follow-up with notes on the desk",
};
// Where each workflow step lives on the page: clicking a workflow card
// (or a step row in the Workflow panel) jumps to that step's panel.
const STEP_TARGETS = {
  interview: "#interview", documents: "#documents", preferences: "#interview",
  job_search: "#search", applications: "#agents", follow_up: "#agents",
};
// Steps whose panels only exist once a client is active: with no profile
// yet, their cards lead to the client panel first — that is the flow.
const PROFILE_FIRST_STEPS = ["documents", "applications", "follow_up"];
const STEP_GUIDE = {
  documents: "Start here — add the client's resume first. Its skills, certifications and contact details are pulled straight from the file, before any interview.",
  interview: "Answer the concierge's questions one at a time — every answer is saved into the client's profile. Skills are confirmed from the resume, never typed in.",
  preferences: "The interview fills in target roles, location and remote preference, so searches stay focused on the right openings.",
  job_search: "Search across the connected job sources and review the matches, grouped by where they came from.",
  applications: "Track each saved job as it moves from saved to applied, interviewing, offer and hired.",
  follow_up: "Run the agents to surface follow-ups that are due, use the drafts they prepare, and mark steps done as the work gets done.",
};

// A minimized workflow panel: the step is still on the page (its anchor
// target exists and the workflow cards still land here), but it takes a
// single slim bar until the user opens it or the workflow reaches it.
function MinPanel({ id, title, blurb, onOpen }) {
  return (
    <section className="card ppws-card ppws-panel-min" id={id}>
      <div className="card-body">
        <h2 className="ppws-card-title ppws-min-title">{title}</h2>
        <p className="ppws-min-blurb">{blurb}</p>
        <button className="btn btn-sm ppws-btn-accent ms-auto" onClick={onOpen}>Open this step</button>
      </div>
    </section>
  );
}

// The persistent step rail (redesign, 2026-11-24): the six workflow
// steps as one always-visible stepper — done, current, upcoming —
// each step one click from its panel. It replaces the workflow card's
// step list and the "How it works" cards once a client is active:
// the workflow, not the marketing, owns the screen.
function StepRail({ steps, currentStep, onStep, stepTarget }) {
  return (
    <nav className="ppws-step-rail" aria-label="Workflow steps">
      <p className="ppws-rail-label">Workflow</p>
      <ol className="ppws-rail-steps">
        {steps.map((s, i) => (
          <li key={s.step} className={`ppws-rail-step${s.done ? " is-done" : ""}${s.step === currentStep ? " is-current" : ""}`}>
            <a className="ppws-rail-link" href={stepTarget(s.step)} onClick={() => onStep(s.step)}>
              <span className="ppws-rail-num" aria-hidden="true">{s.done ? "✓" : i + 1}</span>
              <span className="ppws-rail-name">{WORKFLOW_LABELS[s.step]}</span>
              {s.step === currentStep && <span className="ppws-rail-current">Current</span>}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}

// Email the finished apply pack — the final step of application prep
// (Anthony, 2026-11-23). Two steps by design: compose, then a review
// screen naming the exact recipient, subject and attachment; only the
// "Approve and send" button on that screen sends, and the backend
// requires the same explicit approval. Nothing sends from the edit
// step, and nothing ever sends itself.
function SubmitControl({ job, packs, onSubmit }) {
  const pk = packs[job.id] || job.apply_pack || null;
  if (!pk) return null;
  if (pk.emailed) {
    return <span className="ppws-submitted">Submitted ✓ — emailed to {pk.emailed.to} on {(pk.emailed.at || "").slice(0, 10)}</span>;
  }
  return <button className="btn btn-sm btn-success" onClick={() => onSubmit(job)}>Submit application</button>;
}


// First-send check: one fixed test message to your own mailbox.
// Compose (your address) -> review the exact subject/body -> only
// "Approve and send test" posts, with confirm: true. No profile,
// job or recruiter mail is touched by this check.
function TestEmail() {
  const [mail, setMail] = useState(null);
  const [to, setTo] = useState("");
  const [stage, setStage] = useState("edit");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  useEffect(() => {
    fetch(apiUrl("/api/mail/status")).then((r) => r.json()).then(setMail)
      .catch(() => setMail({ configured: false, missing: [] }));
  }, []);
  if (mail === null) return <div className="ppws-email"><p className="mb-1">Checking email…</p></div>;
  const preview = mail.test_preview || { subject: "", body: "" };
  const send = async () => {
    setBusy(true); setMsg("");
    try {
      const r = await fetch(apiUrl("/api/mail/test"), {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ to, confirm: true }),
      });
      const res = await r.json().catch(() => ({}));
      if (!r.ok) { setMsg(`Not sent: ${res.detail || `the server returned ${r.status}`}`); setStage("edit"); return; }
      setStage("sent");
      setMsg(`Test sent to ${res.emailed.to} — check that mailbox. No recruiter mail was queued or sent.`);
    } catch { setMsg("Not sent: could not reach the server — check the app is still running."); setStage("edit"); }
    finally { setBusy(false); }
  };
  return (
    <div className="ppws-email ppws-test-email">
      <p className="mb-1"><strong>Email first-send check</strong> — prove sending works with one test message to your own mailbox. Nothing else is queued or sent.</p>
      {!mail.configured ? (
        <p className="mb-1">Email is not configured yet — add {mail.missing && mail.missing.length ? mail.missing.join(", ") : "the POCKETPROWS_SMTP_* settings"} to the app's local .env (never in chat) and restart, then run this check.</p>
      ) : stage === "sent" ? (
        <p className="ppws-email-sent">{msg}</p>
      ) : stage === "edit" ? (
        <>
          {msg && <p className="ppws-email-error">{msg}</p>}
          <label className="ppws-email-field">Send the test to (your own mailbox)
            <input className="form-control" type="email" value={to} onChange={(e) => setTo(e.target.value)} placeholder="you@example.com" />
          </label>
          <button className="btn btn-sm ppws-btn-accent" disabled={!to.includes("@")} onClick={() => setStage("review")}>Review test send</button>
        </>
      ) : (
        <>
          <p className="mb-1">Send to <strong>{to}</strong> from <strong>{mail.from}</strong> — subject “{preview.subject}”. This is the exact message:</p>
          <pre className="ppws-doc-view-text">{preview.body}</pre>
          <button className="btn btn-sm ppws-btn-accent" disabled={busy} onClick={send}>{busy ? "Sending…" : "Approve and send test"}</button>
          <button className="btn btn-sm btn-outline-secondary ms-2" disabled={busy} onClick={() => setStage("edit")}>Back to edit</button>
        </>
      )}
    </div>
  );
}

function EmailApplication({ profileId, job, pack, docs, clientName, onSent, submitMode = false }) {
  const [mail, setMail] = useState(null);
  const [to, setTo] = useState("");
  const [subject, setSubject] = useState(`Application for ${job.title} — ${clientName}`);
  const [body, setBody] = useState(pack.cover_letter || "");
  const [docId, setDocId] = useState("");
  const [stage, setStage] = useState("edit");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [ready, setReady] = useState(null);

  useEffect(() => {
    fetch(apiUrl("/api/mail/status")).then((r) => r.json()).then(setMail)
      .catch(() => setMail({ configured: false, missing: [] }));
  }, []);
  useEffect(() => {
    if (!submitMode) return;
    fetch(apiUrl(`/api/profiles/${profileId}/saved-jobs/${job.id}/submission`))
      .then((r) => r.json())
      .then((res) => {
        setReady(res);
        if (res && res.application_email) setTo((cur) => cur || res.application_email);
      })
      .catch(() => setReady(null));
  }, [submitMode, profileId, job.id]);
  useEffect(() => { if (!docId && docs.length) setDocId(docs[0].id); }, [docs, docId]);

  if (mail === null) {
    return <div className="ppws-email"><p className="mb-1">Checking email…</p></div>;
  }
  if (!mail.configured) {
    return (
      <div className="ppws-email">
        <p className="mb-1"><strong>{submitMode ? "Submit this application:" : "Email this application:"}</strong> email is not configured yet — add {mail.missing && mail.missing.length ? mail.missing.join(", ") : "the POCKETPROWS_SMTP_* settings"} to the app's .env and restart, and this pack can be emailed from here, with your approval on each send.</p>
      </div>
    );
  }
  const attachDoc = docs.find((d) => d.id === docId);
  const attachName = attachDoc ? (attachDoc.filename || attachDoc.title || attachDoc.id) : "none";
  const send = async () => {
    setBusy(true); setMsg("");
    try {
      const r = await fetch(apiUrl(`/api/profiles/${profileId}/saved-jobs/${job.id}/email-application`), {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ to, subject, body, document_id: docId || null, confirm: true }),
      });
      const res = await r.json().catch(() => ({}));
      if (!r.ok) { setMsg(`Not sent: ${res.detail || `the server returned ${r.status}`}`); setStage("edit"); return; }
      setStage("sent");
      setMsg(submitMode ? `Submitted — emailed to ${res.emailed.to} — this job is now marked Applied.` : `Emailed to ${res.emailed.to} — this job is now marked Applied.`);
      if (onSent) onSent();
    } catch { setMsg("Not sent: could not reach the server — check the app is still running."); setStage("edit"); }
    finally { setBusy(false); }
  };
  return (
    <div className="ppws-email">
      <p className="mb-1"><strong>{submitMode ? "Submit this application" : "Email this application"}</strong> (from {mail.from})</p>
      {submitMode && ready && ready.checks && (
        <ul className="ppws-submit-checks">
          {ready.checks.map((c) => (
            <li key={c.key} className={c.ok ? "is-ok" : "is-missing"}>{c.ok ? "✓" : "—"} {c.label}{c.detail ? ` — ${c.detail}` : ""}</li>
          ))}
        </ul>
      )}
      {pack.emailed && <p className="ppws-email-sent">Already emailed to {pack.emailed.to} on {(pack.emailed.at || "").slice(0, 10)}.</p>}
      {stage === "sent" && <p className="ppws-email-sent">{msg}</p>}
      {stage === "edit" && (
        <>
          {msg && <p className="ppws-email-error">{msg}</p>}
          <label className="ppws-email-field">To
            <input className="form-control" type="email" value={to} onChange={(e) => setTo(e.target.value)} placeholder="hiring@company.com" />
          </label>
          <label className="ppws-email-field">Subject
            <input className="form-control" value={subject} onChange={(e) => setSubject(e.target.value)} />
          </label>
          <label className="ppws-email-field">Attach
            <select className="form-control" value={docId} onChange={(e) => setDocId(e.target.value)}>
              <option value="">No attachment</option>
              {docs.map((d) => <option key={d.id} value={d.id}>{d.filename || d.title || d.id}</option>)}
            </select>
          </label>
          <label className="ppws-email-field">Cover letter (the email body)
            <textarea className="form-control" rows={8} value={body} onChange={(e) => setBody(e.target.value)} />
          </label>
          <button className="btn btn-sm ppws-btn-accent" disabled={!to.includes("@")} onClick={() => setStage("review")}>{submitMode ? "Review submission" : "Review send"}</button>
        </>
      )}
      {stage === "review" && (
        <>
          <p className="mb-1">{submitMode ? <>Submit your application to <strong>{to}</strong> — subject “{subject}” — attachment: {attachName}. This emails your application from your mailbox — the submission for this job.</> : <>Send to <strong>{to}</strong> — subject “{subject}” — attachment: {attachName}. This sends a real email from your mailbox.</>}</p>
          <button className="btn btn-sm ppws-btn-accent" disabled={busy} onClick={send}>{busy ? "Sending…" : submitMode ? "Authorize and submit" : "Approve and send"}</button>
          <button className="btn btn-sm btn-outline-secondary ms-2" disabled={busy} onClick={() => setStage("edit")}>Back to edit</button>
        </>
      )}
    </div>
  );
}

export default function App() {
  const [ready, setReady] = useState(false);
  const [health, setHealth] = useState(null);
  const [profiles, setProfiles] = useState([]);
  const [activeId, setActiveId] = useState("");
  const [header, setHeader] = useState(null);
  const [editOpen, setEditOpen] = useState(false);
  const [editForm, setEditForm] = useState(null);
  const [editBusy, setEditBusy] = useState(false);
  const [active, setActive] = useState(null);
  const [newName, setNewName] = useState("");
  const [profileMsg, setProfileMsg] = useState("");
  const [query, setQuery] = useState("AI Engineer");
  const [location, setLocation] = useState("Remote");
  const [results, setResults] = useState(null);
  const [spiderByJob, setSpiderByJob] = useState({});
  const [spiderBusy, setSpiderBusy] = useState("");
  const [showOmitted, setShowOmitted] = useState(false);
  const [chatQ, setChatQ] = useState("");
  // Concierge conversation: a real transcript, not a single answer.
  // With an active profile it is the server's stored history (one
  // source of truth); without one it lives in this session only.
  const [chatLog, setChatLog] = useState([]);
  const [chatBusy, setChatBusy] = useState(false);
  const [chatMeta, setChatMeta] = useState(null);
  const chatLogRef = useRef(null);
  const [interview, setInterview] = useState(null);
  const [interviewA, setInterviewA] = useState("");
  const [docs, setDocs] = useState([]);
  const [docMsg, setDocMsg] = useState("");
  const [docFile, setDocFile] = useState(null);
  const [docBusy, setDocBusy] = useState(false);
  const [docInputKey, setDocInputKey] = useState(0);
  const [viewDoc, setViewDoc] = useState(null);
  const [status, setStatus] = useState(null);
  const [agentMsg, setAgentMsg] = useState("");
  // Step focus: which workflow panel dominates the content area. Null
  // means "follow the workflow" — the current step's panel. Clicking a
  // workflow card, a step row, or a minimized panel's Open button moves
  // the focus without touching the workflow state itself.
  const [focusPanel, setFocusPanel] = useState(null);
  const [resourcesOpen, setResourcesOpen] = useState(false);
  // Apply packs: generated per saved job, expanded inline in the list.
  const [packs, setPacks] = useState({});
  const [openPack, setOpenPack] = useState("");
  const [submitFor, setSubmitFor] = useState("");
  const [packBusy, setPackBusy] = useState("");
  const [copied, setCopied] = useState("");
  // Page submission (Anthony, 2026-11-26): one selection per job and
  // one submission for the page — the selected packs are prepared in
  // one LM batch, reviewed once, then submitted in one request.
  const [selectedJobs, setSelectedJobs] = useState([]);
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchMsg, setBatchMsg] = useState("");
  const [batchReview, setBatchReview] = useState(null);
  const [batchDocId, setBatchDocId] = useState("");
  const [batchMail, setBatchMail] = useState(null);

  const loadStatus = async (id) => {
    if (!id) { setStatus(null); return; }
    const s = await fetch(apiUrl(`/api/profiles/${id}/status`)).then((x) => x.json()).catch(() => null);
    setStatus(s && !s.detail ? s : null);
  };

  const loadProfiles = async () => {
    const r = await fetch(apiUrl("/api/profiles")).then((x) => x.json()).catch(() => ({ profiles: [] }));
    setProfiles(r.profiles || []);
    return r.profiles || [];
  };

  // The header comes from the active profile endpoint — one source of truth.
  const loadHeader = async () => {
    const r = await fetch(apiUrl("/api/profiles/active")).then((x) => x.json()).catch(() => null);
    if (!r) return null;
    setHeader(r.header);
    if (r.active_profile_id) setActiveId(r.active_profile_id);
    return r;
  };

  // Edit profile: the client's own facts (contact, roles, preferences,
  // cover-letter settings) — corrected here when the record is wrong.
  // Skills, certifications and education stay document-derived and are
  // NOT editable here, by design.
  const openEditProfile = () => {
    const c = active?.client || {};
    setEditForm({
      name: c.name || "", current_role: c.current_role || "",
      target_roles: (c.target_roles || []).join(", "),
      location: c.location || "", remote_preference: c.remote_preference || "",
      employment_type: c.employment_type || "", salary_text: c.salary_text || "",
      cover_letter_tone: c.cover_letter_tone || "",
      cover_letter_highlights: c.cover_letter_highlights || "",
      email: c.email || "", phone: c.phone || "",
      linkedin: c.linkedin || "", github: c.github || "",
    });
    setEditOpen(true);
  };

  const saveEditProfile = async () => {
    if (!activeId || !editForm) return;
    setEditBusy(true);
    const { name, target_roles, ...rest } = editForm;
    const clientPatch = { ...rest,
      target_roles: target_roles.split(",").map((s) => s.trim()).filter(Boolean) };
    await fetch(apiUrl(`/api/profiles/${activeId}`), { method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, client: clientPatch }) }).catch(() => null);
    setEditBusy(false);
    setEditOpen(false);
    await loadActive(activeId);
  };

  const loadActive = async (id) => {
    if (!id) { setActive(null); setInterview(null); setDocs([]); setHeader(null); return; }
    // Header first (fresh from the store), then every profile-scoped panel.
    await loadHeader();
    const p = await fetch(apiUrl(`/api/profiles/${id}`)).then((x) => x.json()).catch(() => null);
    if (!p || p.detail) { setActive(null); setInterview(null); setDocs([]); return; }
    setActive(p);
    if (p?.header) setHeader(p.header);
    const iv = await fetch(apiUrl(`/api/profiles/${id}/interview`)).then((x) => x.json()).catch(() => null);
    setInterview(iv);
    const d = await fetch(apiUrl(`/api/profiles/${id}/documents`)).then((x) => x.json()).catch(() => ({ documents: [] }));
    setDocs(d.documents || []);
    const ch = await fetch(apiUrl(`/api/profiles/${id}/chat`)).then((x) => x.json()).catch(() => null);
    // Thread: server entries keep their fixed label + timestamp;
    // local topic notes already appended stay appended, unrelabelled.
    setChatLog((prev) => [...normalizeThread(ch?.messages),
      ...prev.filter((m) => m.role === "topic")]);
    loadStatus(id);
  };

  useEffect(() => {
    fetch(apiUrl("/api/health")).then((r) => r.json()).then(setHealth).catch(() => null).finally(() => setReady(true));
    loadProfiles();
    loadHeader();
  }, []);

  useEffect(() => { if (activeId) loadActive(activeId); }, [activeId]);

  // A page selection belongs to one profile's saved jobs — never carry
  // it across a profile switch.
  useEffect(() => {
    setSelectedJobs([]);
    setBatchReview(null);
    setBatchMsg("");
  }, [activeId]);

  // Thread scrolls over time: appends land at the end and the
  // newest entry is kept in view; earlier entries never move/relabel.
  useEffect(() => {
    const el = chatLogRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [chatLog, chatBusy]);

  // One singular concierge conversation (Anthony, 2026-11-25):
  // topics are announced in the same chat as the workflow moves,
  // so the conversation blends seamlessly and both sides always
  // share the same understanding of what is being discussed.
  const lastTopicRef = useRef(null);
  useEffect(() => {
    const step = active?.workflow?.current_step;
    if (!activeId || !step || lastTopicRef.current === step) return;
    lastTopicRef.current = step;
    const idx = (active.workflow.steps || []).findIndex((s) => s.step === step);
    setChatLog((log) => appendThread(log, {
      role: "topic",
      text: `Topic: ${WORKFLOW_LABELS[step] || step} — step ${idx + 1} of ${(active.workflow.steps || []).length}. We discuss this here, in this one conversation.`,
    }));
  }, [activeId, active?.workflow?.current_step]);

  if (!ready) return <main><h1>PocketProWS</h1><p>Starting up…</p></main>;

  const switchProfile = async (id) => {
    if (!id) {
      await fetch(apiUrl("/api/profiles/active"), { method: "DELETE" });
      setActiveId(""); setActive(null); setHeader(null); return;
    }
    // Tell the server which profile is active, then re-render everything
    // (header + all panels) from that profile's own data.
    await fetch(apiUrl("/api/profiles/active"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ profile_id: id }) });
    setActiveId(id);
  };

  const createProfile = async () => {
    // An empty name is allowed: the interview's first question is the
    // client's name, so a nameless profile gets named on Q1.
    // A failure must NEVER be silent (the old code just returned): if the
    // page is talking to a stale or wrong backend, this is the first thing
    // that breaks, and the user deserves to see why.
    let p = null;
    try {
      const r = await fetch(apiUrl("/api/profiles"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: newName }) });
      p = await r.json().catch(() => null);
      if (!r.ok || !p?.id) {
        setProfileMsg(`Could not add that client — the server replied ${r.status}${p?.detail ? `: ${p.detail}` : ""}. If the status above does not say "Backend: ok", the page is not connected to the PocketProWS backend; restart with ./start.sh and open the address it prints.`);
        return;
      }
    } catch {
      setProfileMsg("Could not add that client — the backend could not be reached at all. Restart with ./start.sh and open the address it prints, then try again.");
      return;
    }
    setProfileMsg("");
    setNewName("");
    await loadProfiles();
    await switchProfile(p.id);
  };

  const deleteProfile = async () => {
    if (!activeId || !window.confirm(`Delete the profile for ${header?.client_name || "this client"} and all of their documents, interview answers and saved jobs?`)) return;
    await fetch(apiUrl(`/api/profiles/${activeId}`), { method: "DELETE" });
    await fetch(apiUrl("/api/profiles/active"), { method: "DELETE" });
    setActiveId("");
    setHeader(null);
    await loadProfiles();
    await loadHeader();
  };

  const answerInterview = async () => {
    if (!interviewA.trim()) return;
    const r = await fetch(apiUrl(`/api/profiles/${activeId}/interview/answer`), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ answer: interviewA }) });
    const res = await r.json();
    const note = (res.error || res.detail)
      ? `⚠ ${res.error || res.detail}`
      : res.complete
        ? `All done — thank you! ${res.saved} ${res.summary || ""}`
        : `${res.saved} Next: ${res.next_question}`;
    setChatLog((log) => appendThread(log, { role: "assistant", text: note }));
    setInterviewA("");
    loadActive(activeId);
  };

  const ask = async (preset) => {
    const text = (typeof preset === "string" ? preset : chatQ).trim();
    if (!text || chatBusy) return;
    setChatQ("");
    setChatBusy(true);
    setChatLog((log) => appendThread(log, { role: "user", text }));
    try {
      const r = await fetch(apiUrl("/api/chat"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: text, profile_id: activeId }) });
      const res = await r.json();
      setChatMeta(res);
      if (res.history) {
        // Server history is the truth; attach this turn's job cards to
        // the concierge's latest message.
        const hist = normalizeThread(res.history);
        if (hist.length && res.jobs?.length) hist[hist.length - 1].jobs = res.jobs;
        setChatLog(hist);
      } else {
        setChatLog((log) => appendThread(log, { role: "assistant", text: res.answer || "…", jobs: res.jobs }));
      }
    } catch {
      setChatLog((log) => appendThread(log, { role: "assistant", text: "⚠ I couldn't reach the backend just now — check the status pill above, then ask me again." }));
    } finally {
      setChatBusy(false);
    }
  };

  const clearChat = async () => {
    if (activeId) await fetch(apiUrl(`/api/profiles/${activeId}/chat`), { method: "DELETE" }).catch(() => {});
    setChatLog([]);
  };

  const openSubmit = (j) => {
    setSubmitFor(j.id);
    if (openPack !== j.id) togglePack(j);
  };
  // Build (or rebuild) the pack in place — the Regenerate letter
  // button re-runs this without closing the panel.
  const buildPack = async (j) => {
    setPackBusy(j.id);
    try {
      const r = await fetch(apiUrl(`/api/profiles/${activeId}/saved-jobs/${j.id}/apply-pack`), { method: "POST" });
      const res = await r.json();
      if (res.apply_pack) setPacks((m) => ({ ...m, [j.id]: res.apply_pack }));
    } finally {
      setPackBusy("");
    }
  };

  const togglePack = async (j) => {
    if (openPack === j.id) { setOpenPack(""); setSubmitFor(""); return; }
    setOpenPack(j.id);
    if (packs[j.id]) return;
    if (j.apply_pack) { setPacks((m) => ({ ...m, [j.id]: j.apply_pack })); return; }
    await buildPack(j);
  };

  const toggleSelectedJob = (j) => {
    setSelectedJobs((prev) => {
      if (prev.includes(j.id)) return prev.filter((id) => id !== j.id);
      if (prev.length >= 20) {
        setBatchMsg("One page submission prepares at most 20 jobs — submit this page, then select the next ones.");
        return prev;
      }
      return [...prev, j.id];
    });
  };

  const updateBatchItem = (jobId, patch) => {
    setBatchReview((review) => review ? {
      ...review,
      items: review.items.map((item) => item.job_id === jobId ? { ...item, ...patch } : item),
    } : review);
  };

  const prepareSelected = async () => {
    if (!selectedJobs.length || batchBusy) return;
    setBatchBusy(true);
    setBatchMsg("Preparing the selected page in one LM batch…");
    try {
      const r = await fetch(apiUrl(`/api/profiles/${activeId}/saved-jobs/apply-packs/batch`), {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ job_ids: selectedJobs }),
      });
      const res = await r.json().catch(() => ({}));
      if (!r.ok) {
        setBatchMsg(`Not prepared: ${res.detail || `the server returned ${r.status}`}`);
        return;
      }
      setPacks((m) => ({ ...m, ...(res.packs || {}) }));
      const clientName = active?.client?.name || "";
      const items = (res.results || [])
        .filter((row) => row.status === "prepared")
        .map((row) => {
          const pack = res.packs[row.job_id] || {};
          return {
            job_id: row.job_id,
            title: pack.title || row.job_id,
            company: pack.company || "",
            to: row.application_email || "",
            subject: `Application for ${pack.title || "the role"} — ${clientName}`,
            body: pack.cover_letter || "",
          };
        });
      setBatchReview({ items });
      setBatchDocId(docs[0]?.id || "");
      const mail = await fetch(apiUrl("/api/mail/status")).then((x) => x.json()).catch(() => ({ configured: false, missing: [] }));
      setBatchMail(mail);
      const skipped = res.batch?.skipped || 0;
      setBatchMsg(`Prepared ${items.length} submission${items.length === 1 ? "" : "s"} in one LM batch${skipped ? `; ${skipped} already-submitted job${skipped === 1 ? " was" : "s were"} skipped` : ""}. Review the page once, then authorize the page submission.`);
    } catch {
      setBatchMsg("Not prepared: could not reach the server — check the app is still running.");
    } finally {
      setBatchBusy(false);
    }
  };

  const submitSelectedPage = async () => {
    if (!batchReview?.items.length || batchBusy) return;
    setBatchBusy(true);
    try {
      const r = await fetch(apiUrl(`/api/profiles/${activeId}/saved-jobs/submissions/batch`), {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          confirm: true,
          document_id: batchDocId || null,
          submissions: batchReview.items.map((item) => ({
            job_id: item.job_id, to: item.to, subject: item.subject, body: item.body,
          })),
        }),
      });
      const res = await r.json().catch(() => ({}));
      if (!r.ok) {
        setBatchMsg(`Not submitted: ${res.detail || `the server returned ${r.status}`}`);
        return;
      }
      const sentIds = new Set((res.results || []).filter((row) => row.status === "sent").map((row) => row.job_id));
      const failed = (res.results || []).filter((row) => row.status === "failed");
      setSelectedJobs((prev) => prev.filter((id) => !sentIds.has(id)));
      if (failed.length) {
        setBatchReview((review) => review ? {
          ...review,
          items: review.items.filter((item) => !sentIds.has(item.job_id)),
        } : review);
        setBatchMsg(`Submitted ${sentIds.size} job${sentIds.size === 1 ? "" : "s"}; ${failed.length} failed: ${failed.map((row) => row.error).join("; ")}`);
      } else {
        setBatchReview(null);
        setBatchMsg(`Submitted the page — ${sentIds.size} application${sentIds.size === 1 ? "" : "s"} emailed and marked Applied.`);
      }
      loadActive(activeId);
    } catch {
      setBatchMsg("Not submitted: could not reach the server — check the app is still running.");
    } finally {
      setBatchBusy(false);
    }
  };

  const copyText = async (label, text) => {
    try { await navigator.clipboard.writeText(text); setCopied(label); } catch { setCopied(""); }
  };

  // Recursive spider (children can be parents): walk a posting's
  // apply/careers links onward, read-only. Typed "spider <url>" in
  // the concierge runs the same walk.
  const spiderJob = async (job) => {
    if (!job.url || spiderBusy) return;
    setSpiderBusy(job.id);
    try {
      const r = await fetch(apiUrl("/api/spider"), { method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: job.url, max_depth: 3, max_nodes: 32 }) });
      const res = await r.json().catch(() => ({}));
      setSpiderByJob((m) => ({ ...m, [job.id]: res.nodes ? res
        : { nodes: [], summary: null, note: res.detail || "Spider could not run." } }));
    } catch {
      setSpiderByJob((m) => ({ ...m, [job.id]: { nodes: [], summary: null,
        note: "Spider could not reach the backend — check the status pill above." } }));
    } finally { setSpiderBusy(""); }
  };

  const search = async () => {
    const r = await fetch(apiUrl(`/api/jobs/search?q=${encodeURIComponent(query)}&location=${encodeURIComponent(location)}&profile_id=${encodeURIComponent(activeId)}`));
    setResults(await r.json());
    if (activeId) loadActive(activeId);
  };

  // Choose stages the file; the Upload file button submits it — an
  // explicit step, so the client always knows when a file has
  // actually been sent (Anthony, 2026-11-23).
  const uploadDoc = async () => {
    const file = docFile;
    if (!file || !activeId) return;
    setDocBusy(true);
    const fd = new FormData();
    fd.append("file", file);
    const r = await fetch(apiUrl(`/api/profiles/${activeId}/documents`), { method: "POST", body: fd }).catch(() => null);
    if (!r) {
      setDocMsg("Upload failed: could not reach the server — check the app is still running, then try again.");
    } else {
      const raw = await r.text().catch(() => "");
      let res = {};
      try { res = JSON.parse(raw); } catch { /* plain-text error body */ }
      if (res.document) {
        const d = res.extracted || {};
        setDocMsg(`Added “${file.name}” — digested into ${header?.client_name || "this client"}'s resource. Found: skills ${d.skills?.join(", ") || "none"}, certifications ${d.certifications?.length || 0}, email ${d.email || "—"}.`);
      } else {
        const why = res.detail || (raw ? `the server returned ${r.status} — ${raw.slice(0, 120)}` : `the server returned ${r.status}`);
        setDocMsg(`Upload failed: ${why}`);
      }
    }
    setDocBusy(false);
    setDocFile(null);
    setDocInputKey((k) => k + 1);
    loadActive(activeId);
  };

  const editDoc = async (doc) => {
    const title = window.prompt("Document title:", doc.title);
    if (title === null) return;
    await fetch(apiUrl(`/api/profiles/${activeId}/documents/${doc.id}`), { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title }) });
    loadActive(activeId);
  };

  const redigestDoc = async (doc) => {
    const r = await fetch(apiUrl(`/api/profiles/${activeId}/documents/${doc.id}/redigest`), { method: "POST" });
    const res = await r.json().catch(() => ({}));
    if (res.document) {
      const d = res.extracted || {};
      setDocMsg(`Re-digested “${doc.title}” — found: skills ${d.skills?.join(", ") || "none"}, certifications ${d.certifications?.join("; ") || "none"}, email ${d.email || "—"}.`);
    } else {
      setDocMsg(`Re-digest failed: ${res.detail || "unknown error"}`);
    }
    loadActive(activeId);
  };

  const deleteDoc = async (doc) => {
    if (!window.confirm(`Delete “${doc.title}”? It will also be removed from this profile's RAG store.`)) return;
    await fetch(apiUrl(`/api/profiles/${activeId}/documents/${doc.id}`), { method: "DELETE" });
    if (viewDoc?.document?.id === doc.id) setViewDoc(null);
    loadActive(activeId);
  };

  // Clicking a document views it (Anthony, 2026-11-22): the viewer
  // shows the text the app extracted plus the digest, with a link to
  // the original file. Clicking the same document again closes it.
  const viewDocument = async (doc) => {
    if (viewDoc?.document?.id === doc.id) { setViewDoc(null); return; }
    const r = await fetch(apiUrl(`/api/profiles/${activeId}/documents/${doc.id}/view`));
    const res = await r.json().catch(() => ({}));
    if (res.document) setViewDoc(res);
    else setDocMsg(`Could not view “${doc.title}”: ${res.detail || "unknown error"}`);
  };

  const markStep = async (step) => {
    await fetch(apiUrl(`/api/profiles/${activeId}/workflow`), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ step }) });
    loadActive(activeId);
  };

  // Workflow agents: run them on demand, then show what they reported.
  // The agents do the operable work (search, follow-ups, resource checks);
  // applying to an employer stays external — the app only records it.
  const runAgents = async () => {
    setAgentMsg("Agents running…");
    const r = await fetch(apiUrl(`/api/profiles/${activeId}/agents/run`), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({}) });
    const res = await r.json();
    setAgentMsg((res.reports || []).map((x) => x.summary).join(" "));
    loadActive(activeId);
  };

  const setJobStatus = async (job, next) => {
    await fetch(apiUrl(`/api/profiles/${activeId}/saved-jobs/${job.id}/status`), { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: next }) });
    loadActive(activeId);
  };

  const NEXT_STATUS = { saved: "applied", applied: "interviewing", interviewing: "offer", offer: "hired" };
  const NEXT_LABEL = { saved: "Mark applied", applied: "Mark interviewing", interviewing: "Mark offer", offer: "Mark hired" };

  const who = header?.client_name || (activeId ? "(name not set yet — answer the first interview question)" : "nobody yet");

  const stepTarget = (step) => (!activeId && PROFILE_FIRST_STEPS.includes(step) ? "#client" : STEP_TARGETS[step]);

  // The panel that dominates right now: the user's chosen focus, else
  // the workflow's current step. Other workflow panels render minimized.
  const currentPanel = PANEL_FOR_STEP[active?.workflow?.current_step] || "documents";
  const shownPanel = focusPanel || currentPanel;
  const panelOrder = (panel) => (!activeId ? undefined : panel === shownPanel ? 2 : 11 + PANEL_ORDER.indexOf(panel));
  const focusSection = (panel) => (activeId && shownPanel === panel ? " ppws-panel-focus" : "");

  return (
    <div className="ppws-app">
      <nav className="navbar sticky-top ppws-navbar">
        <div className="container d-flex align-items-center gap-2 flex-wrap py-1">
          <a className="navbar-brand ppws-brand" href="#top">PocketProWS <span className="ppws-brand-sub">— Recruiter Workstation</span></a>
          <div className="d-flex align-items-center gap-2 ms-auto flex-wrap">
            {(() => {
              // The server answering /api calls must identify itself as
              // PocketProWS. Anything else — another app holding the port,
              // a stale dev server proxying to it — is a wrong backend,
              // and the pill must say so instead of parroting its status.
              const wrongApp = health && health.app !== "PocketProWS";
              const ok = health && !wrongApp && health.status === "ok";
              return (
                <span className={`badge ppws-status-pill ${ok ? "is-up" : "is-down"}`} title={!health ? "Backend not reachable — search and chat will report honestly." : wrongApp ? `The server answering /api calls identifies as "${health.app || "unknown"}", not PocketProWS. This page is connected to a different program.` : `Backend: ${health.status} · free sources: ${health.free_sources?.join(", ")}`}>
                  <span aria-hidden="true">●</span> {!health ? "Backend not reachable" : wrongApp ? "Backend: wrong app — not PocketProWS" : `Backend: ${health.status}`}
                  <span className="d-none d-xl-inline">{!health ? " — search and chat will report honestly." : wrongApp ? " — restart with ./start.sh and open the address it prints." : ` · free sources: ${health.free_sources?.join(", ")}`}</span>
                </span>
              );
            })()}
            <span className="badge ppws-client-chip">Client: {who}</span>
          </div>
        </div>
      </nav>

      <header className={`ppws-hero${activeId ? " is-compact" : ""}`} id="top" style={{ backgroundImage: `url(${HERO_IMAGE})` }}>
        <div className="ppws-hero-overlay">
          <div className="container">
            <div className="row align-items-center g-4">
              <div className="col-12 col-lg-7">
                <p className="ppws-eyebrow">Recruiter Workstation</p>
                <h1 className="ppws-hero-title">One client. One plan. Every step, guided.</h1>
                {!activeId && (
                  <>
                    <p className="ppws-hero-sub">PocketProWS keeps each client&rsquo;s interview, documents, job search and follow-ups in one focused workspace — one profile per client, with the workflow laid out step by step.</p>
                    <div className="d-flex flex-wrap gap-2">
                      <a className="btn ppws-btn-accent btn-lg" href="#client">Choose your client</a>
                      <a className="btn btn-outline-light btn-lg" href="#search">Search jobs</a>
                    </div>
                  </>
                )}
              </div>
              <div className="col-12 col-lg-5">
                <div className="ppws-glass-card">
                  <p className="ppws-glass-label">Active profile</p>
                  <p className="ppws-glass-client"><strong>Client: {who}</strong> — the client seeks work; the employer hires.</p>
                  {header && (
                    <p className="ppws-glass-summary">
                      {header.target_roles?.length ? `Target roles: ${header.target_roles.join(", ")}` : "Target roles: not set yet"}
                      {header.location ? ` · Location: ${header.location}` : ""}
                      {header.remote_preference ? ` (${header.remote_preference})` : ""}
                      {header.employment_type ? ` · ${header.employment_type}` : ""}
                      {header.current_step ? ` · Workflow: ${WORKFLOW_LABELS[header.current_step] || header.current_step}` : ""}
                    </p>
                  )}
                  {activeId && active?.client && !editOpen && (
                    <button className="btn btn-sm btn-outline-light mt-2" onClick={openEditProfile}>Edit profile</button>
                  )}
                  {editOpen && editForm && (
                    <div className="ppws-edit-form">
                      {[["name", "Name"], ["current_role", "Current role"], ["target_roles", "Target roles (comma separated)"], ["location", "Location"], ["remote_preference", "Remote preference"], ["employment_type", "Employment type"], ["salary_text", "Salary expectations"], ["cover_letter_tone", "Cover letter tone"], ["email", "Email"], ["phone", "Phone"], ["linkedin", "LinkedIn"], ["github", "GitHub"]].map(([key, label]) => (
                        <label key={key} className="ppws-edit-field">{label}
                          <input className="form-control form-control-sm" value={editForm[key]} onChange={(e) => setEditForm({ ...editForm, [key]: e.target.value })} />
                        </label>
                      ))}
                      <label className="ppws-edit-field">Cover letter highlights
                        <textarea className="form-control form-control-sm" rows={3} value={editForm.cover_letter_highlights} onChange={(e) => setEditForm({ ...editForm, cover_letter_highlights: e.target.value })} />
                      </label>
                      <p className="ppws-edit-note">Skills, certifications and education come from the client's documents — replace or re-digest a document to change those.</p>
                      <div className="d-flex gap-2">
                        <button className="btn btn-sm ppws-btn-accent" disabled={editBusy} onClick={saveEditProfile}>{editBusy ? "Saving…" : "Save profile"}</button>
                        <button className="btn btn-sm btn-outline-light" onClick={() => setEditOpen(false)}>Cancel</button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </header>

      {!activeId && (
      <section className="ppws-section ppws-howto" aria-label="How it works">
        <div className="container">
          <div className="ppws-section-head">
            <p className="ppws-eyebrow ppws-eyebrow-dark">Workflow guidance</p>
            <h2 className="ppws-section-title">How it works — six guided steps</h2>
            <p className="ppws-section-sub">Every client moves through the same six steps. Here is what happens at each one.</p>
          </div>
          <div className="row g-4">
            {Object.keys(WORKFLOW_LABELS).map((step, i) => (
              <div className="col-12 col-sm-6 col-lg-4" key={step}>
                <article className="card ppws-step-card h-100">
                  <div className="ppws-step-media">
                    <img src={STEP_IMAGES[step]} alt={STEP_ALT[step]} loading="lazy" />
                    <span className="ppws-step-badge">Step {i + 1}</span>
                  </div>
                  <div className="card-body">
                    <h3 className="ppws-step-title"><a className="ppws-step-link stretched-link" href={stepTarget(step)} onClick={() => setFocusPanel(PANEL_FOR_STEP[step])}>{WORKFLOW_LABELS[step]}</a></h3>
                    <p className="ppws-step-guide">{STEP_GUIDE[step]}</p>
                    <p className="ppws-step-cta">{!activeId && PROFILE_FIRST_STEPS.includes(step) ? "Choose a client first" : "Open this step"} <span aria-hidden="true">→</span></p>
                  </div>
                </article>
              </div>
            ))}
          </div>
        </div>
      </section>
      )}

      <main className="container ppws-main">
        <div className="ppws-workspace">
          {active && active.workflow && (
            <aside className="ppws-step-rail-wrap">
              <StepRail steps={active.workflow.steps} currentStep={active.workflow.current_step} onStep={(step) => setFocusPanel(PANEL_FOR_STEP[step])} stepTarget={stepTarget} />
            </aside>
          )}
          <div className="ppws-work-col">
          <div className="col-12 col-lg-5">
            <section className="card ppws-card h-100" id="client">
              <div className="card-body">
                <h2 className="ppws-card-title">Who is our client?</h2>
                <p>One profile per client — each profile has its own work history, documents, interview, workflow and saved jobs. Pick a profile, or add a new one. Switching profiles re-loads the header and every panel from that profile&rsquo;s own data.</p>
                <div className="row g-2">
                  <div className="col-12">
                    <select className="form-select" aria-label="active profile" value={activeId} onChange={(e) => switchProfile(e.target.value)}>
                      <option value="">— choose a profile —</option>
                      {profiles.map((p) => <option key={p.id} value={p.id}>{p.client?.name || p.id}</option>)}
                    </select>
                  </div>
                  <div className="col-12">
                    <input className="form-control" aria-label="new profile client name" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="New client's name…" />
                  </div>
                  <div className="col-12 d-flex flex-wrap gap-2">
                    <button className="btn ppws-btn-accent" onClick={createProfile}>Add profile</button>
                    {activeId && <button className="btn btn-outline-danger" onClick={deleteProfile}>Delete this profile</button>}
                  </div>
                </div>
                {profileMsg && <p className="text-danger mt-2 mb-0" role="alert">{profileMsg}</p>}
              </div>
            </section>
          </div>

          {active && active.workflow && (
            <div className="col-12 col-lg-7">
              <section className="card ppws-card h-100" id="workflow">
                <div className="card-body">
                  <h2 className="ppws-card-title">Workflow — {header?.client_name || active.id}</h2>
                  <div className="d-flex flex-wrap justify-content-between align-items-baseline gap-2">
                    <p className="mb-1">Current step: <strong>{WORKFLOW_LABELS[active.workflow.current_step] || active.workflow.current_step}</strong></p>
                    <span className="ppws-progress-count">{active.workflow.steps.filter((s) => s.done).length} of {active.workflow.steps.length} steps done</span>
                  </div>
                  <div className="progress ppws-progress" role="progressbar" aria-label="Workflow progress" aria-valuenow={active.workflow.steps.filter((s) => s.done).length} aria-valuemin={0} aria-valuemax={active.workflow.steps.length}>
                    <div className="ppws-progress-bar" style={{ width: `${active.workflow.steps.length ? Math.round((active.workflow.steps.filter((s) => s.done).length / active.workflow.steps.length) * 100) : 0}%` }} />
                  </div>
                  <p className="ppws-workflow-next">Step {active.workflow.steps.filter((s) => s.done).length + 1} of {active.workflow.steps.length}: <strong>{WORKFLOW_LABELS[active.workflow.current_step] || active.workflow.current_step}</strong> — use the step rail on the left to jump to any step.</p>
                  {active.workflow.steps.filter((s) => !s.done && (s.step === "applications" || s.step === "follow_up")).map((s) => (
                    <button key={s.step} className="btn btn-sm ppws-btn-accent" onClick={() => markStep(s.step)}>Mark {WORKFLOW_LABELS[s.step]} done</button>
                  ))}
                </div>
              </section>
            </div>
          )}

          {activeId && status && shownPanel !== "agents" && (
            <div className="col-12" style={{ order: panelOrder("agents") }}>
              <MinPanel id="agents" title="Agents — applications & follow-up" blurb="Pipeline, follow-ups due and saved-job statuses live here." onOpen={() => setFocusPanel("agents")} />
            </div>
          )}

          {activeId && status && shownPanel === "agents" && (
            <div className="col-12" style={{ order: panelOrder("agents") }}>
              <section className={`card ppws-card${focusSection("agents")}`} id="agents">
                <div className="card-body">
                  <h2 className="ppws-card-title">Agents — workflow status for {status.client_name || activeId}</h2>
                  <p>The agents run on demand and report here — the same status the concierge reports when you ask “what’s the status?” Applying to an employer stays outside the app; the agents record what happened, they never submit an application.</p>
                  <button className="btn ppws-btn-accent" onClick={runAgents}>Run agents (search · application · follow-up · resources)</button>
                  {agentMsg && <p className="ppws-agent-msg">{agentMsg}</p>}
                  {status.integrity && (status.integrity.passed
                    ? <p className="alert alert-success ppws-alert" role="status">✓ Workflow integrity check: passed.</p>
                    : <p className="alert alert-danger ppws-alert" role="alert">⚠ Workflow integrity check FAILED: {status.integrity.problems.join("; ")}</p>)}
                  <p><strong>Pipeline:</strong> {status.pipeline.total} saved job(s) — {Object.entries(status.pipeline.counts).map(([k, v]) => `${v} ${k}`).join(", ")}.</p>
                  {status.follow_ups_due.length > 0 ? (
                    <div><p><strong>Follow-ups due ({status.follow_ups_due.length}):</strong></p>
                      <ul className="ppws-list">{status.follow_ups_due.map((f) => (
                        <li key={f.job_id}>{f.title} — employer {f.company} ({f.status}, last change {f.last_status_at ? f.last_status_at.slice(0, 10) : "unknown"})
                          {f.draft && <p className="ppws-draft">Draft: {f.draft}</p>}
                        </li>))}</ul></div>
                  ) : <p>No follow-ups due right now.</p>}
                  <p><strong>Resources:</strong> {status.resources.document_count} document(s), {status.resources.healthy_count} healthy in RAG, {status.resources.interview_notes_in_rag} interview note(s) in RAG.
                    {status.resources.documents.filter((d) => d.status !== "ok").map((d) => ` ${d.title}: ${d.problems.join("; ")}.`)}
                  </p>
                  {status.last_runs.length > 0 && (
                    <div><p><strong>Last agent runs:</strong></p>
                      <ul className="ppws-list">{status.last_runs.map((r, i) => <li key={i}>{r.agent} — {r.ran_at ? r.ran_at.slice(0, 16).replace("T", " ") : ""}: {r.summary}</li>)}</ul>
                    </div>
                  )}
                  {status.saved_jobs.length > 0 && (
                    <div><p><strong>Saved jobs — application status:</strong></p>
                      <div className="ppws-batch-submit">
                        <p className="mb-1"><strong>Page submission:</strong> select jobs below, prepare them in one LM batch, review the page once, then submit the page.</p>
                        <button className="btn btn-sm ppws-btn-accent" disabled={!selectedJobs.length || batchBusy} onClick={prepareSelected}>{batchBusy ? "Working…" : `Prepare selected submissions (${selectedJobs.length})`}</button>
                        {batchMsg && <p className="ppws-batch-msg">{batchMsg}</p>}
                        {batchReview && (
                          <div className="ppws-batch-review">
                            <p className="mb-1"><strong>Review this page submission</strong> — every recipient, subject and letter below is exactly what will be sent.</p>
                            {batchMail && !batchMail.configured && <p className="ppws-email-error">Email is not configured yet — add {batchMail.missing?.length ? batchMail.missing.join(", ") : "the POCKETPROWS_SMTP_* settings"} to the app's .env and restart before submitting this page.</p>}
                            <label className="ppws-email-field">Attach to every submission
                              <select className="form-control" value={batchDocId} onChange={(e) => setBatchDocId(e.target.value)}>
                                <option value="">No attachment</option>
                                {docs.map((d) => <option key={d.id} value={d.id}>{d.filename || d.title || d.id}</option>)}
                              </select>
                            </label>
                            {batchReview.items.map((item) => (
                              <div key={item.job_id} className="ppws-batch-item">
                                <p className="mb-1"><strong>{item.title}</strong>{item.company ? ` — employer ${item.company}` : ""}</p>
                                <label className="ppws-email-field">To
                                  <input className="form-control" type="email" value={item.to} onChange={(e) => updateBatchItem(item.job_id, { to: e.target.value })} placeholder="hiring@company.com" />
                                </label>
                                <label className="ppws-email-field">Subject
                                  <input className="form-control" value={item.subject} onChange={(e) => updateBatchItem(item.job_id, { subject: e.target.value })} />
                                </label>
                                <label className="ppws-email-field">Cover letter (the email body)
                                  <textarea className="form-control" rows={6} value={item.body} onChange={(e) => updateBatchItem(item.job_id, { body: e.target.value })} />
                                </label>
                              </div>
                            ))}
                            <button className="btn btn-sm ppws-btn-accent" disabled={batchBusy || !batchMail?.configured || batchReview.items.some((item) => !item.to.includes("@") || !item.body.trim())} onClick={submitSelectedPage}>{batchBusy ? "Submitting…" : "Authorize and submit selected page"}</button>
                          </div>
                        )}
                      </div>
                      <ul className="ppws-list ppws-saved-jobs">{status.saved_jobs.map((j) => (
                        <li key={j.id}><label className="ppws-job-select"><input type="checkbox" checked={selectedJobs.includes(j.id)} disabled={!!(j.apply_pack?.emailed || packs[j.id]?.emailed)} onChange={() => toggleSelectedJob(j)} /> Select</label><span className="ppws-saved-job-text">{j.title} — employer {j.company} · {j.application_status || "saved"}{(j.sent_at || j.apply_pack?.emailed) && <span className="ppws-sent"> · SENT ✓{(j.sent_at || j.apply_pack?.emailed?.at || "") ? ` ${(j.sent_at || j.apply_pack?.emailed?.at || "").slice(0, 10)}` : ""}{j.follow_up_due_at ? ` · follow-up ${j.follow_up_due_at.slice(0, 10)}` : ""}</span>}</span>
                          <button className="btn btn-sm ppws-btn-accent" onClick={() => togglePack(j)}>{openPack === j.id ? "Hide apply pack" : j.apply_pack || packs[j.id] ? "View apply pack" : "Apply pack"}</button>
                          <SubmitControl job={j} packs={packs} onSubmit={openSubmit} />
                          {NEXT_STATUS[j.application_status || "saved"] && <button className="btn btn-sm btn-outline-primary" onClick={() => setJobStatus(j, NEXT_STATUS[j.application_status || "saved"])}>{NEXT_LABEL[j.application_status || "saved"]}</button>}
                          {(j.application_status || "saved") !== "rejected" && (j.application_status || "saved") !== "hired" && <button className="btn btn-sm btn-outline-danger" onClick={() => setJobStatus(j, "rejected")}>Mark rejected</button>}
                          {openPack === j.id && (
                            <div className="ppws-pack">
                              {packBusy === j.id && <p>Building the apply pack…</p>}
                              {packs[j.id] && (
                                <>
                                  <p><strong>Fit:</strong> {packs[j.id].fit.summary}
                                    {packs[j.id].fit.matched.length > 0 && <> Matched: {packs[j.id].fit.matched.join(", ")}.</>}
                                    {packs[j.id].fit.missing.length > 0 && <> Not on the resume: {packs[j.id].fit.missing.join(", ")}.</>}</p>
                                  <p className="ppws-pack-provider">Cover letter written by: {packs[j.id].provider === "template" ? "the built-in template (no LM key configured)" : packs[j.id].provider}
                                    {packs[j.id].letter_check && (
                                      packs[j.id].letter_check.checked ? (
                                        packs[j.id].letter_check.verdict === "pass"
                                          ? <span className="ppws-check-badge is-pass">✓ LM-checked</span>
                                          : <span className="ppws-check-badge is-flagged">⚠ LM check found problems</span>
                                      ) : <span className="ppws-check-badge is-off">Not LM-checked</span>
                                    )}</p>
                                  {packs[j.id].letter_check && (
                                    packs[j.id].letter_check.checked ? (
                                      packs[j.id].letter_check.verdict === "pass" ? (
                                        <p className="ppws-pack-check">LM check ({packs[j.id].letter_check.provider}): passed — nothing invented, nothing on your record left out.{packs[j.id].letter_check.revised ? " One correction pass was applied first." : ""}</p>
                                      ) : (
                                        <div className="ppws-pack-check is-flagged">
                                          <p className="mb-1">LM check ({packs[j.id].letter_check.provider}) found problems{packs[j.id].letter_check.revised ? " — the letter below is the corrected version, but these remain:" : ":"}</p>
                                          <ul className="mb-1">{packs[j.id].letter_check.issues.map((it, ii) => <li key={ii}>{it}</li>)}</ul>
                                        </div>
                                      )
                                    ) : (
                                      <p className="ppws-pack-check">LM check unavailable ({packs[j.id].letter_check.reason}) — the basic checks below still ran; read the letter carefully before sending.</p>
                                    )
                                  )}
                                  {packs[j.id].letter_check?.lint_issues?.length > 0 && (
                                    <div className="ppws-pack-check is-flagged">
                                      <p className="mb-1">Basic checks found problems in this letter:</p>
                                      <ul className="mb-1">{packs[j.id].letter_check.lint_issues.map((it, ii) => <li key={ii}>{it}</li>)}</ul>
                                    </div>
                                  )}
                                  <div className="ppws-pack-letter" style={{ whiteSpace: "pre-line" }}>{packs[j.id].cover_letter}</div>
                                  <div className="ppws-pack-actions">
                                    <button className="btn btn-sm btn-outline-primary" onClick={() => copyText(`letter-${j.id}`, packs[j.id].cover_letter)}>{copied === `letter-${j.id}` ? "Copied ✓" : "Copy cover letter"}</button>
                                    <button className="btn btn-sm btn-outline-secondary" disabled={packBusy === j.id} onClick={() => buildPack(j)}>{packBusy === j.id ? "Regenerating…" : "Regenerate letter"}</button>
                                  </div>
                                  {packs[j.id].answers.map((a, ai) => (
                                    <div key={ai} className="ppws-pack-answer">
                                      <p className="mb-1"><strong>{a.question}</strong></p>
                                      <p className="mb-1">{a.answer}</p>
                                      <button className="btn btn-sm btn-outline-secondary" onClick={() => copyText(`ans-${j.id}-${ai}`, a.answer)}>{copied === `ans-${j.id}-${ai}` ? "Copied ✓" : "Copy answer"}</button>
                                    </div>
                                  ))}
                                  <p className="ppws-pack-note">{packs[j.id].note} <a href={j.url} target="_blank" rel="noreferrer">Open the posting</a></p>
                                  <EmailApplication profileId={activeId} job={j} pack={packs[j.id]} docs={docs} clientName={active?.client?.name || ""} onSent={() => loadActive(activeId)} submitMode={submitFor === j.id} />
                                </>
                              )}
                            </div>
                          )}
                        </li>))}</ul></div>
                  )}
                </div>
              </section>
            </div>
          )}

          {activeId && shownPanel !== "documents" && (
            <div className="col-12" style={{ order: panelOrder("documents") }}>
              <MinPanel id="documents" title="Documents — resume first" blurb="The resume comes first: skills are pulled from it before the interview." onOpen={() => setFocusPanel("documents")} />
            </div>
          )}

          {activeId && shownPanel === "documents" && (
            <div className="col-12" style={{ order: panelOrder("documents") }}>
              <section className={`card ppws-card${focusSection("documents")}`} id="documents">
                <div className="card-body">
                  <h2 className="ppws-card-title">Start here — add the resume first</h2>
                  <p>You own these files. Add the client&rsquo;s <strong>resume first</strong>: I pull its skills, certifications, education and contact details straight from the file, and the interview then confirms what&rsquo;s on it — matching always uses the skills the resume lists. Work history or certificates can follow. Edit renames a document; delete removes it from the resource and RAG too.</p>
                  <div className="ppws-upload-row">
                    <label className="form-label ppws-file-label">Add a document: <input key={docInputKey} className="form-control" type="file" onChange={(e) => setDocFile(e.target.files?.[0] || null)} /></label>
                    <button className="btn ppws-btn-accent" disabled={!docFile || docBusy} onClick={uploadDoc}>{docBusy ? "Uploading…" : "Upload file"}</button>
                    {docFile && !docBusy && <span className="ppws-doc-chosen">Ready: {docFile.name}</span>}
                  </div>
                  {docMsg && <p className="ppws-doc-msg">{docMsg}</p>}
                  <ul className="ppws-list ppws-doc-list">{docs.map((d) => (
                    <li key={d.id}><span className="ppws-doc-text"><button type="button" className="ppws-doc-title-btn" onClick={() => viewDocument(d)} title="View this document">{d.title}</button> ({d.text_chars} chars digested)
                      {d.digest?.skills?.length ? ` — skills: ${d.digest.skills.join(", ")}` : ""}</span>
                      <span className="ppws-doc-actions">
                        <button className="btn btn-sm btn-outline-primary" onClick={() => editDoc(d)}>Edit</button>
                        <button className="btn btn-sm btn-outline-secondary" onClick={() => redigestDoc(d)}>Re-digest</button>
                        <button className="btn btn-sm btn-outline-danger" onClick={() => deleteDoc(d)}>Delete</button>
                      </span>
                    </li>))}</ul>
                  {!docs.length && <p>No documents yet for this profile.</p>}
                  {viewDoc && (
                    <div className="ppws-doc-view">
                      <div className="ppws-doc-view-head">
                        <strong>{viewDoc.document.title}</strong>
                        <span className="ppws-doc-view-tools">
                          <a className="btn btn-sm btn-outline-primary" href={apiUrl(`/api/profiles/${activeId}/documents/${viewDoc.document.id}/file`)} target="_blank" rel="noreferrer">Open original</a>
                          <button className="btn btn-sm btn-outline-secondary" onClick={() => setViewDoc(null)}>Close</button>
                        </span>
                      </div>
                      <p className="ppws-doc-view-digest">What the app read from it — skills: {viewDoc.document.digest?.skills?.join(", ") || "none"} · certifications: {viewDoc.document.digest?.certifications?.join("; ") || "none"} · education: {viewDoc.document.digest?.education?.join("; ") || "none"} · email: {viewDoc.document.digest?.email || "—"}</p>
                      <div className="ppws-doc-view-text">{viewDoc.text || "(no readable text was extracted from this file)"}</div>
                      {viewDoc.truncated && <p className="ppws-doc-view-digest">Showing the first part of a long document.</p>}
                    </div>
                  )}
                </div>
              </section>
            </div>
          )}

          {activeId && shownPanel !== "search" && (
            <div className="col-12" style={{ order: panelOrder("search") }}>
              <MinPanel id="search" title="Job search" blurb="Search the connected job sources with the resume's skills behind the profile." onOpen={() => setFocusPanel("search")} />
            </div>
          )}

          {(!activeId || shownPanel === "search") && (
          <div className="col-12" style={{ order: panelOrder("search") }}>
            <section className={`card ppws-card${focusSection("search")}`} id="search">
              <div className="card-body">
                <h2 className="ppws-card-title">Job search {activeId ? `— for client ${header?.client_name || activeId}` : "(choose a profile first)"}</h2>
                <div className="row g-2">
                  <div className="col-12 col-md-5">
                    <input className="form-control" aria-label="job query" value={query} onChange={(e) => setQuery(e.target.value)} />
                  </div>
                  <div className="col-12 col-md-4">
                    <input className="form-control" aria-label="location" value={location} onChange={(e) => setLocation(e.target.value)} />
                  </div>
                  <div className="col-12 col-md-3 d-grid">
                    <button className="btn ppws-btn-accent" onClick={search}>Search jobs</button>
                  </div>
                </div>
                {results && <p className="ppws-results-total">{results.total} jobs found across {results.results.length} sources.</p>}
                {results && results.omitted_count > 0 && (
                  <div className="ppws-omitted">
                    <p className="mb-1">{results.omitted_count} job{results.omitted_count === 1 ? "" : "s"} omitted — their stated requirements would disqualify this client.{" "}
                      <button className="btn btn-sm btn-outline-secondary" onClick={() => setShowOmitted((v) => !v)}>{showOmitted ? "Hide omitted" : "Show what was omitted"}</button></p>
                    {showOmitted && (
                      <ul className="ppws-list">{results.omitted.map((o) => (
                        <li key={o.id}>{o.title} — employer {o.company} · {o.reasons.join("; ")}</li>
                      ))}</ul>
                    )}
                  </div>
                )}
                {results && results.results.map((s) => (
                  <div key={s.source} className="ppws-source-block"><h3 className="ppws-source-title">{s.source} — {s.status}{s.count ? ` (${s.count})` : ""}</h3>
                    {s.message && <p>{s.message}</p>}
                    <ul className="ppws-job-list">{s.jobs.map((j) => (
                      <li key={j.id}>
                        <a href={j.url}>{j.title}</a> — employer {j.company} ({j.location})
                        {j.application_email && <span className="ppws-job-email"> · Apply by email: {j.application_email}</span>}
                        {j.missing_fields?.length > 0 && <span className="ppws-job-missing"> · Missing: {j.missing_fields.join(", ")}</span>}
                        {j.url && <> <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => spiderJob(j)} disabled={spiderBusy === j.id}>{spiderBusy === j.id ? "Spidering…" : "Spider links"}</button></>}
                        {spiderByJob[j.id] && (
                          <div className="ppws-spider" aria-label={`spider links for ${j.title}`}>
                            {spiderByJob[j.id].summary && <p className="mb-1">{spiderByJob[j.id].summary.nodes} node(s) · {spiderByJob[j.id].summary.fetched} fetched · {spiderByJob[j.id].summary.refused} open-by-hand/refused · depth {spiderByJob[j.id].summary.max_depth_reached}. {spiderByJob[j.id].note}</p>}
                            {!spiderByJob[j.id].summary && <p className="mb-1">{spiderByJob[j.id].note}</p>}
                            <ul className="ppws-spider-list">{(spiderByJob[j.id].nodes || []).map((n) => (
                              <li key={n.url} style={{ marginLeft: `${n.depth * 1.1}rem` }}>
                                [{n.kind}/{n.status}] <a href={n.url} target="_blank" rel="noreferrer">{n.url}</a>{n.message ? ` — ${n.message}` : ""}
                              </li>))}</ul>
                          </div>
                        )}
                      </li>))}</ul>
                  </div>
                ))}
              </div>
            </section>
          </div>
          )}

          {activeId && !resourcesOpen && (
            <div className="col-12" style={{ order: 15 }}>
              <MinPanel id="resources" title="Resources" blurb="The connected job sources, free and gated." onOpen={() => setResourcesOpen(true)} />
            </div>
          )}

          {(!activeId || resourcesOpen) && (
          <div className="col-12" style={{ order: 15 }}>
            <section className="card ppws-card" id="resources">
              <div className="card-body">
                <h2 className="ppws-card-title">Resources</h2>
                <p>Free sources (verified 2026-11-07): Adzuna, Jooble, USAJOBS (free keys) + Remotive, RemoteOK, Arbeitnow (no key) + web search — Google first, Bing fallback (no key, added 2026-11-24). Indeed, Dice and Monster are gated — no public search API. Research doc: <code>your_files/pocketprows-job-board-apis-2026-11-07.md</code>.</p>
                <div className="ppws-source-groups">
                  <p className="ppws-source-group"><span className="ppws-source-group-label">Free — API key:</span> <span className="badge ppws-source-badge">Adzuna</span> <span className="badge ppws-source-badge">Jooble</span> <span className="badge ppws-source-badge">USAJOBS</span></p>
                  <p className="ppws-source-group"><span className="ppws-source-group-label">Free — no key:</span> <span className="badge ppws-source-badge">Remotive</span> <span className="badge ppws-source-badge">RemoteOK</span> <span className="badge ppws-source-badge">Arbeitnow</span> <span className="badge ppws-source-badge">Web search</span></p>
                  <p className="ppws-source-group"><span className="ppws-source-group-label">Gated — no public search API:</span> <span className="badge ppws-source-badge is-gated">Indeed</span> <span className="badge ppws-source-badge is-gated">Dice</span> <span className="badge ppws-source-badge is-gated">Monster</span></p>
                </div>
                <TestEmail />
              </div>
            </section>
          </div>
          )}
          </div>
          {active && active.workflow && (
            <aside className="ppws-workflow-side" aria-label="Workflow at a glance">
              <section className="card ppws-card">
                <div className="card-body">
                  <h2 className="ppws-card-title">Workflow at a glance</h2>
                  <p className="mb-1">Active workflow: <strong>{WORKFLOW_LABELS[active.workflow.current_step] || active.workflow.current_step}</strong></p>
                  <p className="mb-1">{active.workflow.steps.filter((s) => s.done).length} of {active.workflow.steps.length} steps done.</p>
                  {status && <p className="mb-1">Pipeline: {Object.entries(status.pipeline.counts).map(([k, v]) => `${v} ${k}`).join(", ") || "no saved jobs yet"}.</p>}
                  {status && <p className="mb-0">Follow-ups due: {status.follow_ups_due.length}.</p>}
                </div>
              </section>
            </aside>
          )}
          <aside className="ppws-concierge-dock">
{activeId && shownPanel !== "interview" && (
            <div className="col-12" style={{ order: panelOrder("interview") }}>
              <MinPanel id="interview" title="Concierge recruiter — interview & preferences" blurb="One question at a time; skills are confirmed from the resume, never typed in." onOpen={() => setFocusPanel("interview")} />
            </div>
          )}

          {(!activeId || shownPanel === "interview") && (
          <div className={activeId ? "col-12" : "col-12 col-lg-7"} style={{ order: panelOrder("interview") }}>
            <section className={`card ppws-card h-100${focusSection("interview")}`} id="interview">
              <div className="card-body">
                <div className="row g-3">
                  <div className="col-12 col-md-8">
                    <div className="ppws-concierge-head">
                      <div className={`ppws-avatar${chatBusy ? " is-thinking" : ""}`} aria-hidden="true"><span className="ppws-avatar-lens" /></div>
                      <h2 className="ppws-card-title">Concierge recruiter — chat face · main IO</h2>
                    </div>
                    {active?.workflow?.current_step && <p className="ppws-topic-line">Topic: {WORKFLOW_LABELS[active.workflow.current_step] || active.workflow.current_step} · step {(active.workflow.steps || []).findIndex((s) => s.step === active.workflow.current_step) + 1} of {(active.workflow.steps || []).length} — one conversation for every topic.</p>}
                    <p>Hi! I&rsquo;m your friendly recruiter concierge. The resume comes first — add it under Documents and I pull the skills from it — then I ask who our client is (the client seeks work, the employer hires) and go one question at a time. Each answer is saved into that profile&rsquo;s resource, and I tell you what I saved. Every question says why I&rsquo;m asking it, and in the chat below you can ask me &ldquo;explain my workflow&rdquo; anytime — I&rsquo;ll walk the whole process and show exactly where this client stands in it.</p>
                    {activeId && interview && !interview.complete && (
                      <div className="ppws-interview">
                        <p><strong>Question {interview.step + 1} of {interview.total}:</strong> {interview.next_question}</p>
                        {interview.why && <p className="ppws-why">Why I ask: {interview.why}</p>}
                        <div className="d-flex flex-column flex-sm-row gap-2">
                          <input className="form-control" aria-label="interview answer" value={interviewA} onChange={(e) => setInterviewA(e.target.value)} placeholder="Your answer…" />
                          <button className="btn ppws-btn-accent" onClick={answerInterview}>Save answer</button>
                        </div>
                      </div>
                    )}
                    {activeId && interview?.complete && <p className="alert alert-success ppws-alert" role="status">✓ Interview complete. {interview.summary}</p>}
                    {!activeId && <p>Add or choose a profile above to start the interview.</p>}
                    <div className="ppws-chat-log" ref={chatLogRef} aria-label="concierge conversation">
                      {chatLog.every((m) => m.role === "topic") && !chatBusy && (
                        <div className="ppws-chat-empty">
                          <p className="mb-2">Ask me anything about this client&rsquo;s search — or start with one of these:</p>
                          <div className="ppws-chat-chips">
                            {["Explain my workflow", "What jobs match this client's resume?", "How are we doing?", "Remote Python jobs"].map((chip) => (
                              <button key={chip} type="button" className="btn btn-sm ppws-chip" onClick={() => ask(chip)}>{chip}</button>
                            ))}
                          </div>
                        </div>
                      )}
                      {chatLog.map((m, i) => m.role === "topic" ? (
                        <div key={m.id || i} className="ppws-topic-note" role="note">
                          <span className="ppws-thread-meta"><strong>{m.label || "Topic"}</strong>{m.ts && <> · <time dateTime={m.ts}>{formatThreadTime(m.ts)}</time></>}</span>
                          <div>{m.text}</div>
                        </div>
                      ) : (
                        <div key={m.id || i} className={`ppws-msg ${m.role === "user" ? "ppws-msg-user" : "ppws-msg-bot"}`}>
                          <span className="ppws-thread-meta"><strong>{m.label || (m.role === "user" ? "You" : "Concierge")}</strong>{m.ts && <> · <time dateTime={m.ts}>{formatThreadTime(m.ts)}</time></>}</span>
                          <p style={{ whiteSpace: "pre-line" }} className="mb-0">{m.text}</p>
                          {m.jobs?.length > 0 && (
                            <div className="ppws-msg-jobs">
                              {m.jobs.map((j) => (
                                <a key={j.id || j.url} className="ppws-job-mini" href={j.url} target="_blank" rel="noreferrer">
                                  <strong>{j.title}</strong>
                                  <span>{j.company} · {j.location}</span>
                                </a>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                      {chatMeta?.inference && <div className="ppws-msg ppws-msg-bot" aria-label="concierge inference"><strong>Concierge inference:</strong> {chatMeta.inference}<div aria-label="concierge timeline">{(chatMeta.timeline||[]).map(t=><span key={t.node}>● {t.node} </span>)}</div><div>Agentic clones: {(chatMeta.clones?.clones||[]).map(c=>`${c.id}: ${c.specialty}`).join(" · ")}</div></div>}
                      {chatBusy && <div className="ppws-msg ppws-msg-bot ppws-msg-typing"><span className="ppws-thread-meta"><strong>Concierge</strong></span>Thinking…</div>}
                    </div>
                    <form className="d-flex flex-column flex-sm-row gap-2 mt-2" onSubmit={(e) => { e.preventDefault(); ask(); }}>
                      <input className="form-control" aria-label="concierge question" value={chatQ} onChange={(e) => setChatQ(e.target.value)} placeholder="Ask about a role, skill or location…" disabled={chatBusy} />
                      <button className="btn ppws-btn-outline" type="submit" disabled={chatBusy}>{chatBusy ? "Asking…" : "Ask"}</button><button className="btn btn-sm ppws-btn-outline" type="button" onClick={()=>{const SR=window.SpeechRecognition||window.webkitSpeechRecognition; if(!SR){setChatLog(log=>appendThread(log,{role:"assistant",text:"Voice is not supported in this browser — typing uses the same concierge."}));return;} const rec=new SR(); rec.onresult=e=>ask(e.results[0][0].transcript); rec.start();}}>Talk</button>
                      {chatLog.length > 0 && <button className="btn btn-sm btn-link ppws-chat-clear" type="button" onClick={clearChat}>Clear chat</button>}
                    </form>
                  </div>
                  <div className="col-md-4 d-none d-md-block">
                    <img className="ppws-side-img" src={CONCIERGE_IMAGE} alt="A recruiting team collaborating around a table with laptops" loading="lazy" />
                  </div>
                </div>
              </div>
            </section>
          </div>
          )}

                    </aside>
        </div>
      </main>

      <footer className="ppws-footer">
        <div className="container d-flex flex-column flex-md-row justify-content-between align-items-md-center gap-2">
          <span className="ppws-footer-brand">PocketProWS — Recruiter Workstation</span>
          <span>One profile per client · The client seeks work; the employer hires</span>
          <a className="ppws-footer-link" href="#top">Back to top ↑</a>
        </div>
      </footer>
    </div>
  );
}
