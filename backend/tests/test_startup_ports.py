"""PocketPro port-conflict standard for PocketProWS startup.

One command (./start.sh, --build supported), bind-tested port+1
avoidance with a plain message, never stop another app/container,
identity check before the ready URL, dynamic session ports.
"""
import os
import shutil
import socket
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BASH = shutil.which("bash")


def _read(rel):
    return (ROOT / rel).read_text(encoding="utf-8")


def test_no_unscoped_kills_or_global_prune():
    for rel in ("start.sh", "stop-dev.sh", "scripts/resolve_host_ports.sh"):
        # Code lines only: comments may name the forbidden pattern.
        text = "\n".join(
            line for line in _read(rel).splitlines()
            if not line.lstrip().startswith("#")
        )
        # An unscoped pkill on the uvicorn module would stop other
        # PocketPro apps (DeoShop runs the exact same command).
        assert 'pkill -f "uvicorn' not in text, rel
        assert "pkill -f vite" not in text, rel
        assert "docker system prune" not in text, rel
        assert "docker volume prune" not in text, rel
        assert "killall" not in text, rel


def test_identity_check_gates_ready_url():
    start = _read("start.sh")
    assert '"app": ?"PocketProWS"' in start
    # The identity/pairing check must not be skippable when curl is
    # missing: no success claim without proving the answering server.
    assert "if command -v curl" not in start
    assert start.index("PocketProWS Started Successfully") > start.index(
        '"app": ?"PocketProWS"'
    )


def _resolve(env_extra):
    env = dict(os.environ)
    env.pop("POCKETPROWS_BE_PORT", None)
    env.pop("POCKETPROWS_FE_PORT", None)
    env.update(env_extra)
    return subprocess.run(
        [BASH, "-c",
         '. scripts/resolve_host_ports.sh && resolve_pocketprows_ports '
         '&& echo "BE=${POCKETPROWS_BE_PORT} FE=${POCKETPROWS_FE_PORT}"'],
        cwd=ROOT, env=env, capture_output=True, text=True, timeout=120,
    )


def _free_port():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    return port


def test_busy_port_bumps_plus_one_with_plain_message():
    if not BASH:
        return
    holder = socket.socket()
    holder.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    holder.bind(("127.0.0.1", 0))
    holder.listen(1)
    busy = holder.getsockname()[1]
    try:
        result = _resolve({
            "POCKETPROWS_BE_PORT": str(busy),
            "POCKETPROWS_FE_PORT": str(_free_port()),
        })
    finally:
        holder.close()
    assert result.returncode == 0, result.stderr
    assert f"BE={busy + 1}" in result.stdout
    assert "is busy" in result.stderr
    assert "Nothing else was stopped" in result.stderr


def test_invalid_port_is_named_plainly():
    if not BASH:
        return
    result = _resolve({"POCKETPROWS_BE_PORT": "not-a-port"})
    assert result.returncode != 0
    assert "not a valid port" in result.stderr


def test_backend_and_frontend_never_share_a_port():
    if not BASH:
        return
    port = _free_port()
    result = _resolve({
        "POCKETPROWS_BE_PORT": str(port),
        "POCKETPROWS_FE_PORT": str(port),
    })
    assert result.returncode == 0, result.stderr
    assert f"BE={port} FE={port + 1}" in result.stdout


def test_port_standard_shape():
    root = Path(__file__).resolve().parents[2]
    start = (root / "start.sh").read_text()
    resolver = (root / "scripts" / "resolve_host_ports.sh").read_text()
    assert '("0.0.0.0", port)' in resolver
    assert '("127.0.0.1", port)' in resolver
    assert "ws_run_bounded 5" in resolver  # stub-safe proven Python
    assert "port is already allocated" in start  # compose-up +1 retry
    assert "is busy — using" in start
    assert "--connect-timeout 2 --max-time 3" in start
