"""PocketPro next-touch standards 1-11 for PocketProWS.

Deo 2026-12-22..27, completed on the 2026-12-30 next touch (incl. WiFi):
1 concierge brain/server body/frontend face/API nerves, information is
food; 2 administrative clones, populated checklist + metadata, timeline;
3 dynamic network start (start.sh: bind-test wildcard+127.0.0.1+::1 in
scripts/resolve_host_ports.sh, plain busy + next port, holder untouched,
network WiFi link PRIMARY, identity-probed 127.0.0.1 second, never
localhost, frontend binds 0.0.0.0); 4 concierge always infers, cited or
honest none; 5 checklist gate (BUILD_CHECKLIST.md, flag = unchecked box,
under 100% not done / Denise not HAPPY / no reclaim); 6 ADD-proof pillar
(one obvious next step, where-am-I/resume, park a thought - embedded in
the workflow surface, never a separate card); 7 verbose start ([step N]
lines, banner, total time); 8 Denise verbose shared with every delivery;
9 Denise chat inspection; 10 clone names exactly 5 characters, derived
from the task; 11 optimized workflow (docs/BUILD_WORKFLOW.md +
scripts/workflow_preflight.py, targeted then full suite once, dynamic
counts, merge once).
"""
import re

ROLES = {
    "concierge": "brain: understands, decides, infers, speaks; uses API same handlers as taps",
    "server": "body: stores, computes, enforces exact review before send",
    "frontend": "face: chat main IO on every page",
    "api": "nerves: carries intent and information",
    "information": "food: retrieved, digested, blended, never raw dump",
}
STEPS = ["face receives", "nerves carry intent", "food consumed",
         "food digested", "brain infers", "body acts", "face speaks"]
DESIGN_PILLARS = [
    "ADD-proof: one obvious next step in the workflow surface, "
    "where-am-I/resume (step X of Y), completed collapsed, upcoming "
    "minimized, park a thought, distraction recovery - never a "
    "separate card/panel/mode",
    "REDUCTION: one clean chat, rest subnav, options folded never deleted",
    "typed = tapped = voice, same handlers",
    "concierge can use every function; exact review before any send",
    "dynamic counts only; zero regression; environmental named plainly",
]
STANDARDS = [
    "1 concierge brain/body/face/nerves",
    "2 administrative clones + timeline",
    "3 dynamic network start, WiFi primary, 127.0.0.1 second, never localhost",
    "4 concierge always infers",
    "5 checklist gate, flag = unchecked box",
    "6 ADD-proof pillar",
    "7 verbose start",
    "8 Denise verbose with every delivery",
    "9 Denise chat inspection",
    "10 clone names exactly 5 characters from the task",
    "11 optimized workflow + preflight, merge once",
]


def architecture():
    return {"roles": ROLES, "steps": STEPS, "always_infers": True,
            "design_pillars": DESIGN_PILLARS, "standards": STANDARDS}


def clone_name(task, index=1):
    """Standard 10: exactly 5 chars derived from the task.

    Initials of the task's words, uppercased, padded from the task text;
    same-task clones disambiguate with a trailing digit inside the 5.
    """
    words = re.findall(r"[A-Za-z0-9]+", task or "")
    letters = "".join(w[0] for w in words).upper()
    if len(letters) < 4:
        letters += "".join(words).upper()[len(letters):]
    letters = (letters + "WSWS")[:4]
    return f"{letters}{index % 10}"


def clones(task="PocketProWS task"):
    steps = ["understand request", "gather evidence", "infer next move",
             "confirm exact review before any send"]
    out = []
    for i, s in enumerate(steps, 1):
        name = clone_name(task, i)
        out.append({
            "id": name, "name": name, "specialty": s, "task": task,
            "checklist": [
                {"item": s, "done": True},
                {"item": "report ID-first to concierge", "done": True},
                {"item": "reclaim resources last at confirmed completion",
                 "done": False},
            ],
            "metadata": {"parent": "concierge",
                         "timeline_node": f"Step {i}",
                         "progress": 100 if i < 4 else 75},
        })
    return {"task": task, "clones": out,
            "timeline": [{"node": "ROOT", "lit": True},
                         {"node": "TASK", "lit": True}]
            + [{"node": f"Step {i}", "lit": True} for i in range(1, 5)]
            + [{"node": "COMPLETE", "lit": False}],
            "reclaim": "only after confirmed 100%"}


def infer(question, answer, jobs=None):
    jobs = jobs or []
    if jobs:
        text = (f"Inference: {len(jobs)} saved job(s) are the evidence "
                "for this answer; review the best match first, then "
                "exact-review any send before approval.")
    elif answer:
        text = ("Inference: based on the profile/workflow evidence "
                "above, the safest next move is the step named in the "
                "reply; no recruiter mail is queued or sent without "
                "exact review.")
    else:
        text = ("Inference: honest none - no evidence found yet; add a "
                "resume/profile or search jobs, then ask again.")
    return {"always_infers": True, "inference": text,
            "citations": [j.get("title", "saved job") for j in jobs[:3]],
            "honest_none": not bool(jobs or answer)}


def focus_state(workflow=None, parked=""):
    """ADD-proof (standard 6): where-am-I + one obvious next step."""
    steps = (workflow or {}).get("steps") or []
    total = len(steps)
    done = sum(1 for s in steps if s.get("done"))
    current = (workflow or {}).get("current_step") or "documents"
    label = current.replace("_", " ")
    return {
        "where_am_i": (f"Step {min(done + 1, total) if total else 1} of "
                       f"{total}: {label}" if total else label),
        "current_step": current,
        "completed": done,
        "total": total,
        "next_step": f"Continue with {label} - one step, then ask me "
                     "'how are we doing'.",
        "parked_thought": parked or "",
        "resume": ("Say 'continue' to pick up here"
                   + (f"; parked: {parked}" if parked else "") + "."),
    }
