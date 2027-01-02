"""Next-touch Jan 2 gaps only: dynamic WiFi (SBA PR #42 pattern),
recursive spider for remote API endpoints, thread scroll with
timestamped fixed labels."""
import pathlib

from fastapi.testclient import TestClient

from backend.main import app
from backend.spider import extract_links, spider_urls

client = TestClient(app)

ROOT = pathlib.Path(__file__).resolve().parents[2]


def _read(rel):
    return (ROOT / rel).read_text()


# --- dynamic WiFi -----------------------------------------------------

def test_private_lan_page_always_same_origin_api():
    api = _read("frontend/src/api.js")
    assert "isPrivateLanHost" in api and "192\\.168" in api
    # Private-LAN check runs before any baked/backend_host candidate.
    assert api.index("isPrivateLanHost(hostname)") < api.index("backendHost || baked")
    app = _read("frontend/src/App.jsx")
    assert 'fetch("/api' not in app and "fetch(`/api" not in app
    assert app.count("apiUrl(") >= 30


def test_frontend_env_never_baked_and_shell_never_cached():
    ignore = _read("frontend/.dockerignore")
    assert ".env" in ignore and ".env.*" in ignore
    dockerfile = _read("frontend/Dockerfile")
    assert "ENV VITE_API_URL= VITE_BACKEND_URL=" in dockerfile
    vite = _read("frontend/vite.config.js")
    # Any-Host (LAN IP) + no-store shell, server and preview.
    assert vite.count("allowedHosts: true") == 2
    assert "no-store" in vite
    main = _read("backend/main.py")
    assert "no-store" in main  # FastAPI-served dist shell too


# --- recursive spider ---------------------------------------------------

PAGES = {
    "https://api.example.com/jobs": (200, '{"jobs": [{"url": '
        '"https://example.com/jobs/1", "apply_url": '
        '"https://example.com/jobs/1/apply"}]}'),
    "https://example.com/jobs/1": (200, '<a href="/careers">Careers</a>'
        '<a href="https://www.indeed.com/viewjob?jk=1">Indeed</a>'),
    "https://example.com/jobs/1/apply": (200, '<a href="/jobs/1">back</a>'),
    "https://example.com/careers": (200, '<a href="/jobs/2">Role 2</a>'),
    "https://example.com/jobs/2": (200, "<p>posting</p>"),
}


def test_spider_children_become_parents():
    walk = spider_urls(["https://api.example.com/jobs"],
                       fetch=lambda u: PAGES[u])
    by_url = {n["url"]: n for n in walk["nodes"]}
    # API (0) -> posting (1) -> careers (2) -> posting 2 (3): recursion.
    assert by_url["https://api.example.com/jobs"]["depth"] == 0
    assert by_url["https://example.com/jobs/1"]["depth"] == 1
    assert by_url["https://example.com/careers"]["depth"] == 2
    assert by_url["https://example.com/jobs/2"]["depth"] == 3
    assert by_url["https://example.com/careers"]["parent"] == \
        "https://example.com/jobs/1"
    assert by_url["https://example.com/jobs/1/apply"]["kind"] == "apply"
    # Cycle back to /jobs/1 visited once; gated board refused, not fetched.
    assert [n["url"] for n in walk["nodes"]].count(
        "https://example.com/jobs/1") == 1
    indeed = by_url["https://www.indeed.com/viewjob?jk=1"]
    assert indeed["status"] == "refused" and "open by hand" in indeed["message"]
    s = walk["summary"]
    assert s["nodes"] == len(walk["nodes"])  # dynamic, not hardcoded
    assert s["max_depth_reached"] == 3 and s["refused"] == 1


def test_spider_refuses_private_and_bounds_depth():
    walk = spider_urls(["http://192.168.1.10/admin", "http://127.0.0.1:5003/api"],
                       fetch=lambda u: (_ for _ in ()).throw(AssertionError(u)))
    assert all(n["status"] == "refused" for n in walk["nodes"])
    shallow = spider_urls(["https://api.example.com/jobs"], max_depth=0,
                          fetch=lambda u: PAGES[u])
    assert shallow["summary"]["nodes"] == 1
    assert extract_links('{"a": {"b": ["https://x.example/1"]}}',
                         "https://api.example.com/") == ["https://x.example/1"]


def test_spider_endpoint_and_concierge_command(monkeypatch):
    import backend.spider as spider_mod
    monkeypatch.setattr(spider_mod, "_fetch", lambda u: PAGES[u])
    r = client.post("/api/spider", json={"url": "https://api.example.com/jobs"})
    assert r.status_code == 200
    assert r.json()["summary"]["max_depth_reached"] == 3
    assert client.post("/api/spider", json={}).status_code == 400
    from backend.chat import answer
    res = answer("spider https://api.example.com/jobs")
    assert res["mode"] == "spider" and "node(s)" in res["answer"]
    assert "Nothing was applied" in res["answer"]


# --- thread -------------------------------------------------------------

def test_thread_append_fixed_label_timestamp():
    pid = client.post("/api/profiles", json={"name": "Thread Client"}).json()["id"]
    msgs = client.get(f"/api/profiles/{pid}/chat").json()["messages"]
    assert msgs and msgs[0]["label"] == "Concierge" and msgs[0]["ts"]
    first = dict(msgs[0])
    res = client.post("/api/chat", json={
        "message": "where am i", "profile_id": pid}).json()
    hist = res["history"]
    assert [m["label"] for m in hist][-2:] == ["You", "Concierge"]
    assert all(m["ts"] and m["id"] for m in hist)
    # Earlier entry unchanged by later appends (label/time/id fixed).
    assert hist[0]["id"] == first["id"] and hist[0]["ts"] == first["ts"]
    assert hist[0]["label"] == first["label"]
    app = _read("frontend/src/App.jsx")
    assert "appendThread" in app and "normalizeThread" in app
    assert "formatThreadTime" in app and "ppws-thread-meta" in app
    assert "scrollTop = el.scrollHeight" in app  # scrolls over time
