"""PocketProWS — Recruiter workstation. FastAPI is the ONLY server.

Routing answer (Anthony asked "node server routing?"): NO Node server.
FastAPI serves the API AND the built React static files (frontend/dist).
Node/Vite is a build-time tool only — `npm run build` produces static
HTML/JS, and FastAPI serves it. No Node runtime is needed in production,
which is exactly what the Asura DirectAdmin Python-app host supports.

Job sources — 6 FREE public APIs (verified live 2026-11-07):
adzuna, jooble, usajobs (free keys), remotive, remoteok, arbeitnow
(no key). Indeed / Dice / Monster stay GATED — no public search API.
Plus websearch (2026-11-24): keyless search over the open web —
Google first, Bing as the fallback, no key, no account. (Google
answers some automated clients with a script shell, and
DuckDuckGo serves a 202 bot-challenge to Python clients; Bing
answers in about a second, so it carries any search Google's
page leaves empty.)

Terminology (Anthony, 2026-11-07): the CLIENT is the job seeker — the
client seeks work; the EMPLOYER is the company posting the job — the
employer hires. A "person" is never an employer in this app.

Profile model (Anthony, 2026-11-07): the PROFILE is the unit of
separation. One profile holds exactly ONE client (one person per profile,
never two). Each profile gets its own personal resources: work history,
documents, interview answers, job search preferences, saved jobs, workflow
state, RAG store. Profiles are kept strictly separate — profile A's data
never appears in profile B. The HEADER is dynamically populated from the
ACTIVE profile (GET /api/profiles/active) and updates the moment the
active profile is switched, created, or edited — never hard-coded, never
stale. Everything is scoped by profile_id (the single scoping key).
"""
import os
from pathlib import Path

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from . import profiles as profiles_mod
from . import agents as agents_mod
from . import llm as llm_mod
from .chat import answer as concierge_answer
from .pocketpro_standard import architecture as _architecture, clones as _clones
from .connectors.adzuna import AdzunaConnector
from .connectors.arbeitnow import ArbeitnowConnector
from .connectors.gated import GatedConnector
from .connectors.jooble import JoobleConnector
from .connectors.remoteok import RemoteOKConnector
from .connectors.remotive import RemotiveConnector
from .connectors.usajobs import USAJobsConnector
from .connectors.websearch import WebSearchConnector
from .vector_store import upsert_jobs

app = FastAPI(title="PocketProWS", version="0.3.0")

FREE_CONNECTORS = [
    AdzunaConnector(), JoobleConnector(), USAJobsConnector(),
    RemotiveConnector(), RemoteOKConnector(), ArbeitnowConnector(),
    WebSearchConnector(),
]
CONNECTORS = FREE_CONNECTORS + [
    GatedConnector("indeed"), GatedConnector("dice"), GatedConnector("monster"),
]
_NO_KEY = {"remotive", "remoteok", "arbeitnow", "websearch"}


@app.get("/api/health")
def health():
    return {"status": "ok", "app": "PocketProWS", "version": "0.3.0",
            "sources": [c.name for c in CONNECTORS],
            "free_sources": [c.name for c in FREE_CONNECTORS]}


@app.get("/api/architecture")
def architecture():
    return _architecture()

@app.get("/api/clones")
def clones():
    return _clones()

@app.get("/api/sources")
def sources():
    return {"sources": [
        {"name": c.name,
         "status": "ok" if c in FREE_CONNECTORS else "gated",
         "free": c in FREE_CONNECTORS,
         "key_configured": _key_configured(c.name)}
        for c in CONNECTORS]}


def _key_configured(name):
    from . import config
    if name in _NO_KEY:
        return True  # no key needed
    return {"adzuna": bool(config.ADZUNA_APP_ID and config.ADZUNA_APP_KEY),
            "jooble": bool(config.JOOBLE_API_KEY),
            "usajobs": bool(config.USAJOBS_API_KEY and config.USAJOBS_USER_AGENT)}.get(name, False)


@app.get("/api/jobs/search")
def jobs_search(q: str = "", location: str = "", limit: int = 10, source: str = "",
                profile_id: str = ""):
    results, all_jobs = [], []
    for c in CONNECTORS:
        if source and c.name != source:
            continue
        r = c.search(q, location, limit)
        results.append({"source": r.source, "status": r.status,
                        "message": r.message, "count": len(r.jobs), "jobs": r.jobs})
        all_jobs.extend(r.jobs)
    # Missing-fields annotation (Anthony, 2026-11-25): every searched
    # post is flagged for the fields it does not carry, and the
    # application email is filled when the posting prints one. The
    # per-source lists and all_jobs share the same dicts, so annotate
    # through the per-source lists and rebuild all_jobs from them —
    # the disqualifier, the save and the response all see the same
    # annotated jobs.
    if all_jobs:
        from . import job_fields as jf_mod
        for res in results:
            res["jobs"] = jf_mod.annotate_jobs(res["jobs"])
        all_jobs = [j for res in results for j in res["jobs"]]
    # Disqualifier filter (Anthony, 2026-11-22): with a profile in
    # play, omit jobs whose STATED requirements the client's record
    # provably fails (degree level, named certifications, clearance).
    # Omitted jobs are reported with reasons, never silently dropped,
    # and never saved to the profile.
    omitted = []
    profile = None
    if profile_id:
        profile = profiles_mod._load().get(profile_id)
    if profile and all_jobs:
        from . import disqualify as dq_mod
        kept_ids = set()
        all_jobs, omitted = dq_mod.filter_jobs(profile["client"], all_jobs)
        kept_ids = {j["id"] for j in all_jobs}
        for r in results:
            r["jobs"] = [j for j in r["jobs"] if j["id"] in kept_ids]
            r["count"] = len(r["jobs"])
    if all_jobs:
        upsert_jobs(all_jobs)
    if profile_id and all_jobs:
        # Scope the search to the active profile: remember what it found.
        profiles = profiles_mod._load()
        p = profiles.get(profile_id)
        if p:
            seen = {j["id"] for j in p["saved_jobs"]}
            for j in all_jobs:
                if j["id"] not in seen:
                    agents_mod._ensure_job_status(j)
                    p["saved_jobs"].append(j)
            profiles_mod._save(profiles)
    return {"query": q, "location": location, "total": len(all_jobs),
            "results": results, "profile_id": profile_id,
            "omitted": omitted, "omitted_count": len(omitted)}


def _err_status(err: str) -> int:
    """Validation errors are 400; only a missing profile is 404."""
    return 404 if "profile not found" in err else 400


# ------------------------------------------------------------ profiles
@app.post("/api/profiles")
def create_profile(payload: dict):
    res = profiles_mod.create_profile(payload.get("name", ""))
    if "error" in res:
        raise HTTPException(400, res["error"])
    return res


@app.get("/api/profiles")
def list_profiles():
    return {"profiles": profiles_mod.list_profiles()}


# NOTE: /active routes must be declared BEFORE /{profile_id} or FastAPI
# would match the literal "active" as a profile id.
@app.get("/api/profiles/active")
def active_profile():
    """Header data: the active profile, read fresh from the store every
    call, so the header updates the moment the profile is switched, created
    or edited. Returns active_profile_id null when no profile is active."""
    p = profiles_mod.get_active_profile()
    if not p:
        return {"active_profile_id": None, "header": None, "profile": None}
    return {"active_profile_id": p["id"], "header": profiles_mod.header_for(p),
            "profile": _profile_view(p)}


@app.post("/api/profiles/active")
def set_active_profile(payload: dict):
    pid = payload.get("profile_id", "")
    if not profiles_mod.set_active_profile(pid):
        raise HTTPException(404, "profile not found")
    return active_profile()


@app.delete("/api/profiles/active")
def clear_active_profile():
    profiles_mod.clear_active_profile()
    return {"active_profile_id": None, "header": None, "profile": None}


def _profile_view(p: dict) -> dict:
    p = dict(p)
    p["workflow"] = profiles_mod.workflow_state(p)
    p["interview"] = profiles_mod.interview_status(p)
    p["header"] = profiles_mod.header_for(p)
    return p


@app.get("/api/profiles/{profile_id}")
def get_profile(profile_id: str):
    p = profiles_mod.get_profile(profile_id)
    if not p:
        raise HTTPException(404, "profile not found")
    return _profile_view(p)


@app.patch("/api/profiles/{profile_id}")
def patch_profile(profile_id: str, payload: dict):
    p, err = profiles_mod.update_profile(profile_id, payload)
    if err:
        raise HTTPException(400, err)
    if not p:
        raise HTTPException(404, "profile not found")
    return _profile_view(p)


@app.delete("/api/profiles/{profile_id}")
def delete_profile(profile_id: str):
    if not profiles_mod.delete_profile(profile_id):
        raise HTTPException(404, "profile not found")
    return {"deleted": profile_id}


# ------------------------------------------------------------ interview
@app.get("/api/profiles/{profile_id}/interview")
def interview_get(profile_id: str):
    p = profiles_mod.get_profile(profile_id)
    if not p:
        raise HTTPException(404, "profile not found")
    return profiles_mod.interview_status(p)


@app.post("/api/profiles/{profile_id}/interview/answer")
def interview_answer(profile_id: str, payload: dict):
    res = profiles_mod.answer_interview(profile_id, payload.get("answer", ""))
    if "error" in res:
        raise HTTPException(_err_status(res["error"]), res["error"])
    return res


# ------------------------------------------------------------ workflow
@app.get("/api/profiles/{profile_id}/workflow")
def workflow_get(profile_id: str):
    p = profiles_mod.get_profile(profile_id)
    if not p:
        raise HTTPException(404, "profile not found")
    return profiles_mod.workflow_state(p)


@app.post("/api/profiles/{profile_id}/workflow")
def workflow_mark(profile_id: str, payload: dict):
    st = profiles_mod.mark_workflow_step(profile_id, payload.get("step", ""))
    if st is None:
        raise HTTPException(404, "profile not found or bad step")
    return st


# ------------------------------------------------------------ agents + status
@app.get("/api/profiles/{profile_id}/status")
def status_get(profile_id: str, follow_up_days: int = 7):
    st = agents_mod.profile_status(profile_id, follow_up_days=follow_up_days)
    if "error" in st:
        raise HTTPException(404, st["error"])
    return st


@app.post("/api/profiles/{profile_id}/agents/run")
def agents_run(profile_id: str, payload: dict):
    if not profiles_mod.get_profile(profile_id):
        raise HTTPException(404, "profile not found")
    agents = payload.get("agents") or None
    days = payload.get("follow_up_days", agents_mod.DEFAULT_FOLLOW_UP_DAYS)
    try:
        days = int(days)
    except (TypeError, ValueError):
        days = agents_mod.DEFAULT_FOLLOW_UP_DAYS
    return agents_mod.run_agents(profile_id, agents=agents,
                                 follow_up_days=days)


@app.get("/api/profiles/{profile_id}/applications")
def applications_get(profile_id: str):
    p = profiles_mod.get_profile(profile_id)
    if not p:
        raise HTTPException(404, "profile not found")
    return {"profile_id": profile_id,
            "pipeline": agents_mod.application_pipeline(p),
            "jobs": [agents_mod._ensure_job_status(dict(j)) for j in p["saved_jobs"]]}


@app.post("/api/profiles/{profile_id}/saved-jobs/{job_id}/apply-pack")
def apply_pack_generate(profile_id: str, job_id: str):
    from . import apply_pack as pack_mod
    res = pack_mod.generate_pack(profile_id, job_id)
    if "error" in res:
        raise HTTPException(_err_status(res["error"]), res["error"])
    return res


@app.get("/api/profiles/{profile_id}/saved-jobs/{job_id}/apply-pack")
def apply_pack_get(profile_id: str, job_id: str):
    from . import apply_pack as pack_mod
    res = pack_mod.get_pack(profile_id, job_id)
    if "error" in res:
        raise HTTPException(_err_status(res["error"]), res["error"])
    return res


@app.post("/api/profiles/{profile_id}/saved-jobs/apply-packs/batch")
def apply_packs_batch(profile_id: str, payload: dict):
    """Prepare one selected page of saved jobs (Anthony, 2026-11-26):
    one request for the page, one LM generation call and one LM check
    call for all selected letters — never one LM round-trip per job."""
    from . import batch_submissions as batch_mod
    res = batch_mod.prepare_batch(profile_id, payload.get("job_ids") or [])
    if "error" in res:
        raise HTTPException(res.get("http", 400), res["error"])
    return res


@app.get("/api/mail/status")
def mail_status():
    from . import mailer as mail_mod
    return mail_mod.status()


@app.post("/api/mail/test")
def mail_test(payload: dict):
    """First-send check: one fixed test message to the client's own
    mailbox, only with explicit approval of the exact text shown by
    /api/mail/status test_preview (payload confirm: true, set by the
    UI's review step). No profile, job or recruiter mail is touched."""
    from . import mailer as mail_mod
    if payload.get("confirm") is not True:
        raise HTTPException(400, "sending the test requires your explicit "
                                 "approval for this message (confirm)")
    try:
        return mail_mod.send_test(payload.get("to") or "")
    except RuntimeError as exc:
        raise HTTPException(400, str(exc))


@app.post("/api/profiles/{profile_id}/saved-jobs/{job_id}/email-application")
def email_application(profile_id: str, job_id: str, payload: dict):
    """Email a finished apply pack — the final step of application
    prep. Sends ONLY with the caller's explicit approval for this
    message (payload confirm: true, set by the UI's review step), to
    the recipient given, with the reviewed text. On success the send
    is recorded on the pack and a still-'saved' job moves to
    'applied' — it was applied, by email, at the client's direction."""
    from . import apply_pack as pack_mod
    if payload.get("confirm") is not True:
        raise HTTPException(400, "sending requires your explicit approval "
                                 "for this message (confirm)")
    res = pack_mod.email_pack(profile_id, job_id, payload.get("to") or "",
                              payload.get("subject") or "",
                              payload.get("body") or "",
                              payload.get("document_id"))
    if "error" in res:
        raise HTTPException(res.get("http", 400), res["error"])
    return res


@app.get("/api/profiles/{profile_id}/saved-jobs/{job_id}/submission")
def job_submission(profile_id: str, job_id: str):
    """Submission readiness for one saved job (Anthony, 2026-11-24):
    is everything collected — pack, contact, document, application
    email — for the Submit button to send this application on the
    client's authorization?"""
    from . import submission as submission_mod
    res = submission_mod.for_job(profile_id, job_id)
    if "error" in res:
        raise HTTPException(res.get("http", 400), res["error"])
    return res


@app.post("/api/profiles/{profile_id}/saved-jobs/submissions/batch")
def submissions_batch(profile_id: str, payload: dict):
    """Submit one reviewed page of selected jobs (Anthony, 2026-11-26):
    the client reviews every recipient, subject and letter on the page,
    then authorizes the page once (payload confirm: true). The batch
    validates everything before the first email sends."""
    from . import batch_submissions as batch_mod
    if payload.get("confirm") is not True:
        raise HTTPException(400, "submitting the page requires your explicit "
                                 "approval for the reviewed submissions (confirm)")
    res = batch_mod.submit_batch(profile_id, payload.get("submissions") or [],
                                 payload.get("document_id"))
    if "error" in res:
        raise HTTPException(res.get("http", 400), res["error"])
    return res


@app.patch("/api/profiles/{profile_id}/saved-jobs/{job_id}/status")
def application_status_set(profile_id: str, job_id: str, payload: dict):
    res = agents_mod.set_application_status(profile_id, job_id,
                                            payload.get("status", ""),
                                            payload.get("note", ""))
    if "error" in res:
        raise HTTPException(400, res["error"])
    return res


@app.get("/api/profiles/{profile_id}/follow-ups")
def follow_ups_get(profile_id: str, days: int = 7):
    p = profiles_mod.get_profile(profile_id)
    if not p:
        raise HTTPException(404, "profile not found")
    due = agents_mod.follow_up_due(p, days=days)
    return {"profile_id": profile_id, "follow_up_days": days,
            "due": [{"job_id": j["id"], "title": j.get("title", ""),
                     "company": j.get("company", ""),
                     "status": agents_mod._job_status(j),
                     "last_status_at": j.get("last_status_at"),
                     "draft": j.get("draft") or j.get("follow_up_draft", "")} for j in due]}


# ------------------------------------------------------------ documents (AED)
@app.get("/api/profiles/{profile_id}/documents")
def documents_list(profile_id: str):
    docs = profiles_mod.list_documents(profile_id)
    if docs is None:
        raise HTTPException(404, "profile not found")
    return {"documents": docs,
            "permissions": "Add / Edit / Delete — you own these files; "
                           "adding a document digests it into this profile's "
                           "resource and RAG store."}


@app.post("/api/profiles/{profile_id}/documents")
async def document_add(profile_id: str, file: UploadFile = File(...)):
    if not profiles_mod.get_profile(profile_id):
        raise HTTPException(404, "profile not found")
    data = await file.read()
    try:
        res = profiles_mod.add_document(profile_id, file.filename, data)
    except Exception as e:  # noqa: BLE001 - the client gets the real reason,
        raise HTTPException(500,  # never a bare 'unknown error'
                            f"upload failed while reading {file.filename}: {e}")
    if "error" in res:
        raise HTTPException(_err_status(res["error"]), res["error"])
    return res


@app.patch("/api/profiles/{profile_id}/documents/{doc_id}")
def document_edit(profile_id: str, doc_id: str, payload: dict):
    res = profiles_mod.edit_document(profile_id, doc_id, payload)
    if "error" in res:
        raise HTTPException(_err_status(res["error"]), res["error"])
    return res


@app.post("/api/profiles/{profile_id}/documents/{doc_id}/replace")
async def document_replace(profile_id: str, doc_id: str, file: UploadFile = File(...)):
    if not profiles_mod.get_profile(profile_id):
        raise HTTPException(404, "profile not found")
    data = await file.read()
    res = profiles_mod.edit_document(profile_id, doc_id, {}, data=data,
                                     filename=file.filename)
    if "error" in res:
        raise HTTPException(_err_status(res["error"]), res["error"])
    return res


@app.post("/api/profiles/{profile_id}/documents/{doc_id}/redigest")
def document_redigest(profile_id: str, doc_id: str):
    res = profiles_mod.redigest_document(profile_id, doc_id)
    if "error" in res:
        raise HTTPException(_err_status(res["error"]), res["error"])
    return res


@app.get("/api/profiles/{profile_id}/documents/{doc_id}/view")
def document_view(profile_id: str, doc_id: str):
    res = profiles_mod.view_document(profile_id, doc_id)
    if "error" in res:
        status = 404 if "not found" in res["error"] else _err_status(res["error"])
        raise HTTPException(status, res["error"])
    return res


_DOC_MEDIA_TYPES = {
    ".pdf": "application/pdf",
    ".txt": "text/plain; charset=utf-8",
    ".md": "text/markdown; charset=utf-8",
    ".csv": "text/csv; charset=utf-8",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
}


@app.get("/api/profiles/{profile_id}/documents/{doc_id}/file")
def document_file(profile_id: str, doc_id: str):
    res = profiles_mod.document_file(profile_id, doc_id)
    if "error" in res:
        status = 404 if "not found" in res["error"] else _err_status(res["error"])
        raise HTTPException(status, res["error"])
    media = _DOC_MEDIA_TYPES.get(res["path"].suffix.lower(),
                                 "application/octet-stream")
    return FileResponse(res["path"], media_type=media,
                        filename=res["filename"],
                        content_disposition_type="inline")


@app.delete("/api/profiles/{profile_id}/documents/{doc_id}")
def document_delete(profile_id: str, doc_id: str):
    if not profiles_mod.delete_document(profile_id, doc_id):
        raise HTTPException(404, "profile or document not found")
    return {"deleted": doc_id}


@app.get("/api/profiles/{profile_id}/saved-jobs")
def saved_jobs(profile_id: str):
    p = profiles_mod.get_profile(profile_id)
    if not p:
        raise HTTPException(404, "profile not found")
    return {"profile_id": profile_id, "saved_jobs": p["saved_jobs"]}


@app.get("/api/llm/status")
def llm_status():
    return llm_mod.status()


@app.get("/api/profiles/{profile_id}/chat")
def chat_history(profile_id: str):
    # Opening a conversation greets first (the concierge speaks first
    # in an empty transcript — see profiles.ensure_greeting).
    messages = profiles_mod.ensure_greeting(profile_id)
    if messages is None:
        raise HTTPException(404, "profile not found")
    return {"profile_id": profile_id, "messages": messages}


@app.delete("/api/profiles/{profile_id}/chat")
def chat_clear(profile_id: str):
    if not profiles_mod.clear_chat(profile_id):
        raise HTTPException(404, "profile not found")
    return {"profile_id": profile_id, "messages": []}


@app.post("/api/chat")
def chat(payload: dict):
    return concierge_answer(payload.get("message", ""),
                            profile_id=payload.get("profile_id", ""),
                            mode=payload.get("mode", ""))


@app.post("/api/spider")
def spider(payload: dict):
    """Recursive spider over remote job/API endpoints: children can be
    parents (API -> posting -> apply/careers -> onward), bounded and
    GET-only. Gated boards are open-by-hand; nothing is submitted."""
    from .spider import spider_urls
    urls = payload.get("urls") or ([payload["url"]] if payload.get("url") else [])
    if not urls:
        raise HTTPException(400, "give a url or urls to spider")
    return spider_urls(urls, max_depth=payload.get("max_depth", 3),
                       max_nodes=payload.get("max_nodes", 32))


# Serve the built React frontend (if built) — same pattern as PocketProNYL.
DIST = Path(__file__).resolve().parent.parent / "frontend" / "dist"
if DIST.exists():
    app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")

    @app.get("/{full_path:path}")
    def serve_frontend(full_path: str):
        candidate = DIST / full_path
        if full_path and candidate.is_file() and candidate.name != "index.html":
            return FileResponse(candidate)
        # Never cache the SPA shell (SBA PR #42 pattern): a cached
        # index.html on the WiFi origin keeps serving the old bundle
        # after a rebuild while the host PC looks fixed.
        return FileResponse(
            DIST / "index.html",
            headers={"Cache-Control": "no-store, no-cache, must-revalidate"})
