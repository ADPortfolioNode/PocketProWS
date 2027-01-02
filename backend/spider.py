"""Recursive spider for remote job/API endpoints (next-touch standard).

Children can be parents: a job-source API response links to postings,
a posting links to the employer's apply/careers pages, and those link
onward — so the spider walks that tree instead of stopping at the
first response. Bounded (depth + node caps), cycle-safe (each URL is
visited once), GET-only (it never applies, submits, or sends mail),
and honest per node: gated boards are named open-by-hand and never
fetched, private/loopback targets are refused, and a failed fetch is
reported on its node instead of sinking the walk.
"""
import ipaddress
import json
import re
from html.parser import HTMLParser
from urllib.parse import urljoin, urlparse

from .connectors.http import get as http_get

# Boards with no public search API in this app: open by hand, never spidered.
GATED_HOSTS = ("indeed.", "dice.", "monster.", "linkedin.", "glassdoor.")
_APPLY_WORDS = ("apply", "application")
_CAREER_WORDS = ("career", "jobs", "vacanc", "opening", "position")
_URL_RE = re.compile(r"https?://[^\s\"'<>)\]]+")


def _host(url):
    return (urlparse(url).hostname or "").lower()


def _refusal(url):
    """Why this URL must not be fetched, or '' when it may be."""
    parsed = urlparse(url or "")
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        return "not an http(s) URL"
    host = parsed.hostname.lower()
    if host in ("localhost",) or host.endswith(".local"):
        return "private/local address — refused"
    try:
        ip = ipaddress.ip_address(host)
    except ValueError:
        ip = None
    if ip is not None and (ip.is_private or ip.is_loopback
                           or ip.is_link_local or ip.is_reserved):
        return "private/local address — refused"
    if any(g in host for g in GATED_HOSTS):
        return "gated board — open by hand, not spidered"
    return ""


def classify(url):
    low = (url or "").lower()
    if any(w in low for w in _APPLY_WORDS):
        return "apply"
    if any(w in low for w in _CAREER_WORDS):
        return "careers"
    if "/api" in low or low.endswith(".json"):
        return "api"
    return "page"


class _LinkParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.links = []

    def handle_starttag(self, tag, attrs):
        if tag == "a":
            href = dict(attrs).get("href") or ""
            if href:
                self.links.append(href)


def _links_from_json(value, out):
    """URLs nested anywhere in an API payload (children of the response)."""
    if isinstance(value, dict):
        for v in value.values():
            _links_from_json(v, out)
    elif isinstance(value, list):
        for v in value:
            _links_from_json(v, out)
    elif isinstance(value, str):
        out.extend(_URL_RE.findall(value))


def extract_links(body, base_url):
    """Child URLs from a JSON API payload or an HTML page, resolved
    against the parent so relative children become walkable parents."""
    found = []
    text = body or ""
    stripped = text.lstrip()
    if stripped.startswith(("{", "[")):
        try:
            _links_from_json(json.loads(text), found)
        except ValueError:
            found.extend(_URL_RE.findall(text))
    else:
        parser = _LinkParser()
        try:
            parser.feed(text)
        except Exception:  # noqa: BLE001 - malformed page, keep what parsed
            pass
        found.extend(parser.links)
    children, seen = [], set()
    for raw in found:
        url = urljoin(base_url, raw).split("#")[0]
        if url and url not in seen and url != base_url:
            seen.add(url)
            children.append(url)
    return children


def _fetch(url):
    r = http_get(url, timeout=10, follow_redirects=True,
                 headers={"User-Agent": "PocketProWS spider (read-only)"})
    return r.status_code, (r.text or "")[:400_000]


def spider_urls(seed_urls, max_depth=3, max_nodes=32, fetch=None):
    """Walk seed URLs recursively. Returns nodes in visit order, each
    {url, depth, parent, kind, status, children, message}; a child at
    depth d becomes a parent at depth d+1 until max_depth. Counts in
    the summary are derived from the walk, never hardcoded."""
    fetch = fetch or _fetch
    max_depth = max(0, min(int(max_depth), 5))
    max_nodes = max(1, min(int(max_nodes), 128))
    nodes, visited = [], set()
    queue = [(u, 0, "") for u in (seed_urls or []) if u]
    while queue and len(nodes) < max_nodes:
        url, depth, parent = queue.pop(0)
        if url in visited:
            continue
        visited.add(url)
        node = {"url": url, "depth": depth, "parent": parent,
                "kind": classify(url), "status": "ok", "children": 0,
                "message": ""}
        refusal = _refusal(url)
        if refusal:
            node["status"] = "refused"
            node["message"] = refusal
            nodes.append(node)
            continue
        try:
            code, body = fetch(url)
        except Exception as e:  # noqa: BLE001 - honest per-node failure
            node["status"] = "error"
            node["message"] = str(e)[:200]
            nodes.append(node)
            continue
        if code >= 400:
            node["status"] = "error"
            node["message"] = f"HTTP {code}"
            nodes.append(node)
            continue
        children = extract_links(body, url)
        node["children"] = len(children)
        nodes.append(node)
        if depth < max_depth:
            for child in children:
                if child not in visited:
                    queue.append((child, depth + 1, url))
    summary = {
        "nodes": len(nodes),
        "fetched": sum(1 for n in nodes if n["status"] == "ok"),
        "refused": sum(1 for n in nodes if n["status"] == "refused"),
        "errors": sum(1 for n in nodes if n["status"] == "error"),
        "max_depth_reached": max((n["depth"] for n in nodes), default=0),
        "truncated": bool(queue) and len(nodes) >= max_nodes,
    }
    return {"nodes": nodes, "summary": summary,
            "note": "Read-only GET walk. Nothing was applied to, "
                    "submitted, or emailed."}
