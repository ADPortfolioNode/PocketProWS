"""WiFi phone link: start.sh line + clickable in-app header link.

Detection fixtures cover Windows (PowerShell alias list + ipconfig),
Linux (ip route / ip addr / hostname -I), macOS (getifaddr list) and
none-usable; loopback/APIPA/CGNAT/virtual never win, WiFi beats
Ethernet. Frontend binds 0.0.0.0 (native + Docker publish); the
backend stays 127.0.0.1/proxied, so the concierge, admin and
email-send endpoints are never directly exposed on the LAN.
"""
import os
import shutil
import subprocess

import pytest

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
BASH = shutil.which("bash")


def read(rel):
    with open(os.path.join(ROOT, rel), encoding="utf-8") as fh:
        return fh.read()


def run_wifi(script, env_extra=None):
    env = {k: v for k, v in os.environ.items() if "LAN_IP" not in k}
    env.update(env_extra or {})
    full = '. "%s/scripts/wifi_link.sh"; %s' % (ROOT, script)
    return subprocess.run([BASH, "-c", full], capture_output=True,
                          text=True, env=env, cwd=ROOT, timeout=60)


pytestmark = pytest.mark.skipif(not BASH, reason="bash not available")


def test_windows_ipconfig_wifi_beats_ethernet_and_virtual():
    fixture = (
        "Ethernet adapter Ethernet:\n"
        "   IPv4 Address. . . . . . . . . . . : 10.0.0.5(Preferred)\n"
        "Wireless LAN adapter Wi-Fi:\n"
        "   IPv4 Address. . . . . . . . . . . : 192.168.1.42(Preferred)\n"
        "Ethernet adapter vEthernet (WSL):\n"
        "   IPv4 Address. . . . . . . . . . . : 172.20.0.1(Preferred)\n"
        "Wireless LAN adapter Wi-Fi 2:\n"
        "   Autoconfiguration IPv4 Address. . : 169.254.9.9(Preferred)\n"
    )
    r = run_wifi("parse_ipconfig_lan_ip <<'EOF'\n%sEOF" % fixture)
    assert r.returncode == 0, r.stderr
    assert r.stdout.strip() == "192.168.1.42"


def test_windows_powershell_alias_list():
    fixture = ("Wi-Fi|192.168.1.42\nEthernet|10.0.0.5\n"
               "vEthernet (Hyper-V)|172.20.0.1\nTailscale|100.64.1.2\n")
    r = run_wifi("parse_alias_ip_list <<'EOF'\n%sEOF" % fixture)
    assert r.stdout.strip() == "192.168.1.42"


def test_linux_ip_route_and_addr():
    r = run_wifi("echo '1.1.1.1 via 192.168.1.1 dev wlan0 "
                 "src 192.168.1.42 uid 1000' | parse_ip_route_lan_ip")
    assert r.stdout.strip() == "192.168.1.42"
    fixture = (
        "2: eth0    inet 10.0.0.5/24 scope global eth0\n"
        "3: wlan0    inet 192.168.1.42/24 scope global wlan0\n"
        "4: docker0    inet 172.17.0.1/16 scope global docker0\n"
    )
    r = run_wifi("parse_ip_addr_lan_ip <<'EOF'\n%sEOF" % fixture)
    assert r.stdout.strip() == "192.168.1.42"


def test_mac_getifaddr_and_hostname_list():
    r = run_wifi("echo '192.168.1.42' | pick_lan_ip_from_list")
    assert r.stdout.strip() == "192.168.1.42"
    r = run_wifi("echo '127.0.0.1 169.254.1.2 100.64.1.2 10.0.0.5' "
                 "| pick_lan_ip_from_list")
    assert r.stdout.strip() == "10.0.0.5"


def test_none_usable_is_empty_and_never_fatal():
    r = run_wifi("echo '127.0.0.1 169.254.1.2 100.64.1.2' "
                 "| pick_lan_ip_from_list; echo \"exit=$?\"")
    assert r.stdout.strip() == "exit=0"
    # Fallback line: plain words, no invented link.
    r = run_wifi("detect_lan_ip() { return 0; }; LAN_IP=; "
                 "print_wifi_link 3003")
    assert "could not find your WiFi address" in r.stdout
    assert "http://1" not in r.stdout


def test_override_wins_and_bad_override_ignored():
    r = run_wifi("detect_lan_ip", {"POCKETPROWS_LAN_IP": "192.168.9.9"})
    assert r.stdout.strip() == "192.168.9.9"
    r = run_wifi("lan_ip_usable 999.1.1.1 && echo bad || echo refused")
    assert r.stdout.strip() == "refused"


def test_print_wifi_link_exact_lines():
    r = run_wifi("LAN_IP=192.168.1.42 print_wifi_link 3004")
    assert ("Open on your phone (same WiFi): http://192.168.1.42:3004"
            in r.stdout)
    assert "only use it on a network you trust" in r.stdout


def test_start_sh_prints_after_identity_and_exports_to_backend():
    start = read("start.sh")
    assert "scripts/wifi_link.sh" in start
    assert "export POCKETPROWS_LAN_IP" in start
    # Identity/pairing gate still comes before the ready banner and
    # the phone line; the phone line carries the resolved FE port.
    assert start.index('grep -Eq \'"app": ?"PocketProWS"\'') < \
        start.index("PocketProWS Started Successfully")
    assert start.index("PocketProWS Started Successfully") < \
        start.index('print_wifi_link "${POCKETPROWS_FE_PORT}"')
    # Native backend loopback only.
    assert "uvicorn backend.main:app --host 127.0.0.1" in start
    # Detection is bounded in the helper, never a bare hang.
    helper = read("scripts/wifi_link.sh")
    assert "wifi_run_bounded 10" in helper
    assert "powershell.exe" in helper and "ipconfig" in helper
    assert "getifaddr" in helper
    assert "ip route get" in helper and "hostname -I" in helper


def test_compose_and_vite_bind_frontend_wifi_backend_local():
    compose = read("docker-compose.yml")
    assert '"0.0.0.0:${POCKETPROWS_FE_PORT:-3003}:3003"' in compose
    assert '"127.0.0.1:${POCKETPROWS_BE_PORT:-5003}:5003"' in compose
    assert 'POCKETPROWS_LAN_IP: "${POCKETPROWS_LAN_IP:-}"' in compose
    vite = read("frontend/vite.config.js")
    assert 'server: { host: "0.0.0.0"' in vite
    assert 'preview: { host: "0.0.0.0"' in vite


def test_backend_wifi_link_unit_and_endpoint(monkeypatch):
    from backend.wifi_link import detect_lan_ip, lan_ip_usable, pick_lan_ip
    assert lan_ip_usable("192.168.1.42")
    for bad in ("127.0.0.1", "169.254.1.2", "100.64.1.2", "999.1.1.1",
                "0.0.0.0", "224.0.0.1"):
        assert not lan_ip_usable(bad), bad
    assert pick_lan_ip(["10.0.0.5", "192.168.1.42"]) == "192.168.1.42"
    assert pick_lan_ip(["127.0.0.1"]) is None
    monkeypatch.setenv("POCKETPROWS_LAN_IP", "192.168.9.9")
    assert detect_lan_ip() == "192.168.9.9"

    from fastapi.testclient import TestClient
    from backend.main import app
    r = TestClient(app).get("/api/wifi-link")
    assert r.status_code == 200
    assert r.json() == {"app": "PocketProWS", "lan_ip": "192.168.9.9"}

    app_jsx = read("frontend/src/App.jsx")
    assert "/api/wifi-link" in app_jsx
    assert "Open on your phone (same WiFi):" in app_jsx
    assert "window.location" in app_jsx
    assert "<WifiLink />" in app_jsx
