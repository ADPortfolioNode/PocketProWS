import pathlib
from backend.pocketpro_standard import architecture, clone_name, clones, focus_state, infer
from backend.chat import answer

ROOT = pathlib.Path(__file__).resolve().parents[2]

def test_brain_clones_inference():
    a = architecture()
    assert a["roles"]["concierge"].startswith("brain")
    assert len(a["standards"]) == 11 and any("ADD-proof" in p for p in a["design_pillars"])
    c = clones("fix search trace")
    assert c["timeline"][0]["node"] == "ROOT"
    # Standard 10: every clone name exactly 5 chars, derived from task.
    assert all(len(x["id"]) == 5 and len(x["name"]) == 5 for x in c["clones"])
    assert len({x["id"] for x in c["clones"]}) == len(c["clones"])
    assert clone_name("merge media ui", 1).startswith("MMU")
    assert infer("hi", "hello")["always_infers"] is True
    r = answer("help")
    assert r["always_infers"] and r["inference"] and r["timeline"][-1]["node"] == "next"
    assert r["next_step"] and r["focus"]["where_am_i"]

def test_chat_inspection_park_where_continue():
    # Standard 9 dialogue: where-am-I / continue resume state, park asks.
    assert "You are here" in answer("where am i")["answer"]
    assert "Picking up" in answer("continue")["answer"]
    assert "what to park" in answer("park")["answer"] or "Parked" in answer("park x")["answer"]
    f = focus_state({"steps": [{"step": "documents", "done": True},
                               {"step": "interview", "done": False}],
                     "current_step": "interview"}, "call recruiter")
    assert f["where_am_i"].startswith("Step 2 of 2") and "call recruiter" in f["resume"]

def test_start_network_standard():
    s = (ROOT / "start.sh").read_text()
    assert "Network:" in s and "127.0.0.1" in s and "localhost:" not in s
    # Network PRIMARY printed before Local; verbose steps; LAN detection.
    assert s.index("Network:") < s.index("Local:")
    assert "PRIMARY" in s and "[step" in s and "Total start time" in s
    assert "PowerShell cannot run" in s and "detect_lan_ip" in s
    assert "ipconfig" in s and "getifaddr" in s
    assert "0.0.0.0" in (ROOT / "scripts/resolve_host_ports.sh").read_text()
    assert '"::1"' in (ROOT / "scripts/resolve_host_ports.sh").read_text()
    vite = (ROOT / "frontend/vite.config.js").read_text()
    assert vite.count('host: "0.0.0.0"') >= 2  # server + preview
    compose = (ROOT / "docker-compose.yml").read_text()
    assert '"0.0.0.0:${POCKETPROWS_FE_PORT' in compose
    assert '"127.0.0.1:${POCKETPROWS_BE_PORT' in compose

def test_preflight_and_workflow_doc():
    assert (ROOT / "scripts/workflow_preflight.py").is_file()
    doc = (ROOT / "docs/BUILD_WORKFLOW.md").read_text()
    assert "PocketProWS" in doc and "merge once" in doc.lower()
    import importlib.util
    spec = importlib.util.spec_from_file_location(
        "workflow_preflight", ROOT / "scripts/workflow_preflight.py")
    mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)
    parse_checklist = mod.parse_checklist
    r = parse_checklist("- [x] a\n- [ ] merge go\n")
    assert r["checked"] == 1 and r["total"] == 2
