#!/usr/bin/env bash
set -euo pipefail

# PocketProWS one-command startup.
# Same pattern as the other PocketPro projects: one command, persistent data
# (the Chroma data dir is never wiped by this script), silo-safe ports.
#
# Usage: ./start.sh [--native] [--build] [--rebuild] [--no-build] [--test] [--down]
#   (default)  start the Docker Compose stack (docker-compose.yml), the
#              standard PocketPro startup; same ports, same health and
#              pairing checks, data in the pocketprows-data volume
#   --native   run the local venv/Vite processes instead of Docker
#   --build    recreate the venv from scratch + clean frontend install
#              and build, then start
#   --rebuild  reinstall backend deps + frontend install and build
#              (cached), then start
#   --no-build start without building (errors if the venv or frontend
#              deps are missing)
#   --test     monitored startup: wait for both health endpoints and
#              report PASS/FAIL (the stack keeps running either way)
#   --down     stop the stack (data is kept)
#
# Run from the pocketprows folder in Git Bash.
# Backend :5003, frontend :3003 (Vite dev, proxies /api). If a port is held
# by another app, it bumps to 5004..5013 and the stack still starts; a stale
# PocketProWS server is stopped instead and the port is kept.
# start-dev.sh is an alias for ./start.sh.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"
START_TS=$(date +%s 2>/dev/null || echo 0)
# Verbose start (PocketPro standard 7): a plain [step N] line before
# every phase; silent start is a regression.
step() { echo "[step $1] $2"; }
echo "================================================="
echo "PocketProWS starting (verbose PocketPro start)"
echo "If you see no output at all, this script did not run."
echo "PowerShell cannot run ./start.sh - use Git Bash (or start.ps1)."
echo "Folder: $SCRIPT_DIR"
echo "================================================="
step 1 "Reading options and checking folders/config (values are never printed)"

# shellcheck source=scripts/resolve_host_ports.sh
. "${SCRIPT_DIR}/scripts/resolve_host_ports.sh"

# --- Flags ---
BUILD=false
REBUILD=false
NO_BUILD=false
TEST_REQUESTED=false
DOWN=false
# Docker is the standard startup (same as the other PocketPro apps);
# --native opts into the local venv/Vite processes instead.
DOCKER_MODE=true

while [ "${#}" -gt 0 ]; do
    case "$1" in
        --build) BUILD=true; shift ;;
        --rebuild) REBUILD=true; shift ;;
        --no-build) NO_BUILD=true; shift ;;
        --test) TEST_REQUESTED=true; shift ;;
        --down) DOWN=true; shift ;;
        --docker) DOCKER_MODE=true; shift ;;
        --native) DOCKER_MODE=false; shift ;;
        -h|--help)
            echo "Usage: $0 [--native] [--build] [--rebuild] [--no-build] [--test] [--down]"
            echo "  (default)  start the Docker Compose stack (builds images first if missing)"
            echo "  --native   run the local venv/Vite processes instead of Docker"
            echo "  --build    rebuild from scratch (Docker: images, no cache; native: recreate the venv + clean frontend install), then start"
            echo "  --rebuild  rebuild (cached), then start"
            echo "  --no-build start without building (errors if the images or deps are missing)"
            echo "  --test     monitored startup: wait for both health endpoints, report PASS/FAIL"
            echo "  --down     stop the stack (data is kept)"
            exit 0
            ;;
        *) echo "Unknown arg: $1" >&2; echo "Usage: $0 [--native] [--build] [--rebuild] [--no-build] [--test] [--down]" >&2; exit 2 ;;
    esac
done

# --- Stop (data is kept) ---
if [ "${DOWN}" = true ]; then
    step 2 "Stopping PocketProWS (data is kept)"
    echo "Stopping PocketProWS (data is kept)..."
    bash "${SCRIPT_DIR}/stop-dev.sh"
    exit 0
fi

# --- Venv helpers (Windows .venv/Scripts, Linux/macOS .venv/bin) ---
find_venv_python() {
    if [ -x .venv/Scripts/python.exe ]; then
        echo ".venv/Scripts/python.exe"
    elif [ -x .venv/Scripts/python ]; then
        echo ".venv/Scripts/python"
    elif [ -x .venv/bin/python ]; then
        echo ".venv/bin/python"
    else
        echo ""
    fi
}

find_venv_pip() {
    if [ -x .venv/Scripts/pip.exe ]; then
        echo ".venv/Scripts/pip.exe"
    elif [ -x .venv/Scripts/pip ]; then
        echo ".venv/Scripts/pip"
    elif [ -x .venv/bin/pip ]; then
        echo ".venv/bin/pip"
    else
        echo ""
    fi
}

venv_missing() {
    [ -z "$(find_venv_python)" ]
}

frontend_missing() {
    [ ! -x frontend/node_modules/.bin/vite ]
}

# --- Build steps ---
# Free frontend/node_modules ahead of a clean install. npm ci deletes
# the tree first, and on Windows that dies with EPERM when a
# still-running copy of THIS app (Vite plus its esbuild/rollup helper
# processes) or an antivirus scan holds a native binary open. Stop
# only this app's own processes, retry the removal, and - at worst -
# fail with a clear message instead of npm's raw EPERM dump.
free_frontend_modules() {
    [ -d frontend/node_modules ] || return 0
    # Stop this app's running stack (pidfiles + uvicorn pattern), so
    # its Vite/esbuild children let go of node_modules.
    bash "${SCRIPT_DIR}/stop-dev.sh" >/dev/null 2>&1 || true
    local attempt
    for attempt in 1 2 3; do
        rm -rf frontend/node_modules 2>/dev/null || true
        [ ! -d frontend/node_modules ] && return 0
        sleep 2
    done
    # Windows under Git Bash: stop whatever still holds files inside
    # THIS frontend folder, matched by executable path or command
    # line. Only this app's own helpers live there (esbuild.exe,
    # rollup's native binary, Vite's node), so another project's
    # processes are never touched.
    case "$(uname -s)" in
        MINGW*|MSYS*|CYGWIN*)
            if command -v cygpath >/dev/null 2>&1 && command -v powershell.exe >/dev/null 2>&1; then
                PPWS_FE_WIN="$(cygpath -w "${SCRIPT_DIR}/frontend" 2>/dev/null || true)"
                if [ -n "${PPWS_FE_WIN}" ]; then
                    export PPWS_FE_WIN
                    powershell.exe -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { \$_.ProcessId -ne \$PID -and ((\$_.ExecutablePath -like \"\$env:PPWS_FE_WIN*\") -or (\$_.CommandLine -like \"*\$env:PPWS_FE_WIN*\")) } | ForEach-Object { Stop-Process -Id \$_.ProcessId -Force -ErrorAction SilentlyContinue }" >/dev/null 2>&1 || true
                    sleep 1
                    rm -rf frontend/node_modules 2>/dev/null || true
                fi
            fi
            ;;
    esac
    if [ -d frontend/node_modules ]; then
        echo "ERROR: frontend/node_modules is locked by another program (an editor or antivirus, most likely)." >&2
        echo "Close it, then run ./start.sh --build again." >&2
        exit 1
    fi
}

# --build recreates the venv from scratch (the --no-cache analogue);
# --rebuild reuses the existing venv and install caches.
run_build() {
    local from_scratch="$1"
    if [ "${from_scratch}" = true ] || venv_missing; then
        # find_python (scripts/resolve_host_ports.sh) verifies the
        # interpreter actually runs: on Windows, `python3` is often just
        # the Microsoft Store shortcut, which prints "Python was not
        # found..." instead of running.
        if ! find_python; then
            echo "ERROR: No working Python 3 found (tried python3, python, py -3.12, py -3, python3.12)." >&2
            echo "On Windows, 'python3' is often just the Microsoft Store shortcut:" >&2
            echo "install Python from python.org (check 'Add Python to PATH'), or" >&2
            echo "turn the Store shortcut off in Settings > Apps > Advanced app settings > App execution aliases." >&2
            exit 1
        fi
        if [ "${from_scratch}" = true ]; then
            echo "Building from scratch: recreating the venv..."
            rm -rf .venv
        else
            echo "Creating the venv..."
        fi
        "${PY_CMD[@]}" -m venv .venv
    fi

    local pip
    pip="$(find_venv_pip)"
    if [ -z "${pip}" ]; then
        echo "ERROR: No venv pip found (.venv/Scripts/pip or .venv/bin/pip)." >&2
        exit 1
    fi
    echo "Installing backend deps..."
    "${pip}" install -r backend/requirements-dev.txt

    if ! command -v npm >/dev/null 2>&1; then
        echo "ERROR: 'npm' not found. Install Node.js, then run ./start.sh --build again." >&2
        exit 1
    fi
    if [ "${from_scratch}" = true ]; then
        echo "Installing frontend deps (clean, from the lockfile)..."
        free_frontend_modules
        (cd frontend && npm ci)
    else
        echo "Installing frontend deps..."
        (cd frontend && npm install)
    fi
    echo "Building the frontend..."
    (cd frontend && npm run build)
}

# Native build + preflight. Docker mode skips both: the images carry
# their own Python/Node, and --build/--rebuild map to image builds below.
step 2 "Checking runtime (Docker stack by default, --native for local venv/Vite)"
if [ "${DOCKER_MODE}" = false ]; then
    step 3 "Build/test phase if needed (long phases stream output - slow, not stuck)"
    if [ "${BUILD}" = true ]; then
        run_build true
    elif [ "${REBUILD}" = true ]; then
        run_build false
    elif [ "${NO_BUILD}" = false ] && { venv_missing || frontend_missing; }; then
        echo "First run (or missing deps) — building once. Use --no-build to skip this."
        run_build false
    fi

    # --- Preflight: the servers must be runnable now ---
    VENV_PY="$(find_venv_python)"
    if [ -z "${VENV_PY}" ]; then
        echo "ERROR: No venv python found (.venv/Scripts/python or .venv/bin/python)." >&2
        echo "Run ./start.sh --build to create it." >&2
        exit 1
    fi
    if frontend_missing; then
        echo "ERROR: Vite not found (frontend/node_modules/.bin/vite)." >&2
        echo "Run ./start.sh --build to install the frontend deps." >&2
        exit 1
    fi
fi

# --- Stop stale PocketProWS servers, then resolve ports ---
# A stale server of this app holds its port; stopping it keeps the port.
# Anything else holding the port gets a bump instead (never stopped).
step 4 "Port check: bind-test wildcard + 127.0.0.1 + ::1; a busy port gets a plain message and the next port, the holder is never stopped"
echo "Stopping any stale PocketProWS servers..."
bash "${SCRIPT_DIR}/stop-dev.sh" >/dev/null 2>&1 || true
sleep 1

resolve_pocketprows_ports || {
    echo "ERROR: Unable to resolve host ports." >&2
    exit 1
}
export POCKETPROWS_BE_PORT POCKETPROWS_FE_PORT
echo "Backend host port: ${POCKETPROWS_BE_PORT}"
echo "Frontend host port: ${POCKETPROWS_FE_PORT}"

# --- Start ---
step 5 "Starting servers (frontend binds 0.0.0.0 for WiFi; backend stays on 127.0.0.1 behind the frontend proxy so email-send endpoints are not directly LAN-exposed)"
if [ "${DOCKER_MODE}" = true ]; then
    # Docker stack: same resolved host ports, same session record, same
    # health/pairing checks below — only the processes are containers.
    if ! command -v docker >/dev/null 2>&1; then
        echo "ERROR: Docker is not on PATH. Install Docker Desktop, then run again" >&2
        echo "— or run ./start.sh --native for the local venv/Vite flow." >&2
        exit 1
    fi
    if ! docker compose version >/dev/null 2>&1; then
        echo "ERROR: 'docker compose' is not available. Update Docker Desktop, then run again" >&2
        echo "— or run ./start.sh --native for the local venv/Vite flow." >&2
        exit 1
    fi
    if ! docker info >/dev/null 2>&1; then
        echo "ERROR: Docker is installed but not running. Start Docker Desktop, then run again" >&2
        echo "— or run ./start.sh --native for the local venv/Vite flow." >&2
        exit 1
    fi
    if [ "${BUILD}" = true ]; then
        echo "Building the Docker images from scratch..."
        docker compose build --no-cache
    elif [ "${REBUILD}" = true ]; then
        echo "Building the Docker images..."
        docker compose build
    fi
    # Session record BEFORE `up`: if the up fails partway (a port the
    # resolver could not see being the known case), the half-created
    # stack must still be stoppable — stop-dev.sh keys its compose down
    # off this file.
    {
        echo "POCKETPROWS_MODE=docker"
        echo "POCKETPROWS_BE_PORT=${POCKETPROWS_BE_PORT}"
        echo "POCKETPROWS_FE_PORT=${POCKETPROWS_FE_PORT}"
    } > /tmp/pocketprows-session.env
    echo "Starting the PocketProWS Docker stack..."
    # A failed `up` (e.g. a port taken between resolving and starting)
    # stops only this app's own half-created stack and says so plainly;
    # another app holding a port is never stopped to make room.
    if [ "${NO_BUILD}" = true ]; then
        UP_CMD="docker compose up -d --no-build"
    else
        UP_CMD="docker compose up -d"
    fi
    # shellcheck disable=SC2086
    if ! ${UP_CMD}; then
        echo "ERROR: PocketProWS could not start its Docker stack (see the Docker message above)." >&2
        echo "If a port was taken in the meantime, just run ./start.sh again — it will pick the next free port. Nothing else was stopped." >&2
        docker compose down >/dev/null 2>&1 || true
        rm -f /tmp/pocketprows-session.env
        exit 1
    fi
else
    "${VENV_PY}" -m uvicorn backend.main:app --host 127.0.0.1 --port "${POCKETPROWS_BE_PORT}" > /tmp/pocketprows-be.log 2>&1 &
    BE_PID=$!
    echo "${BE_PID}" > /tmp/pocketprows-be.pid
    (cd frontend && exec ./node_modules/.bin/vite) > /tmp/pocketprows-fe.log 2>&1 &
    FE_PID=$!
    echo "${FE_PID}" > /tmp/pocketprows-fe.pid

    # Session record: this run's ports and process ids, assigned once here
    # and fixed for the session's whole lifetime — the pairing is never
    # renegotiated mid-session. stop-dev.sh ends exactly this session from
    # this file, and a later start replaces it wholesale.
    {
        echo "POCKETPROWS_MODE=native"
        echo "POCKETPROWS_BE_PORT=${POCKETPROWS_BE_PORT}"
        echo "POCKETPROWS_FE_PORT=${POCKETPROWS_FE_PORT}"
        echo "POCKETPROWS_BE_PID=${BE_PID}"
        echo "POCKETPROWS_FE_PID=${FE_PID}"
    } > /tmp/pocketprows-session.env
fi

# --- Wait for both servers to answer on their resolved ports ---
wait_for() {
    local url="$1"
    local timeout="$2"
    local tries=0
    while [ "$tries" -lt "$timeout" ]; do
        if curl -s -f "$url" >/dev/null 2>&1; then
            return 0
        fi
        sleep 1
        tries=$((tries + 1))
    done
    return 1
}

fail_startup() {
    if [ "${TEST_REQUESTED}" = true ]; then
        echo "STARTUP TEST FAILED" >&2
    else
        echo "PocketProWS failed to come up; stopping what was started." >&2
    fi
    if [ "${DOCKER_MODE}" = true ]; then
        echo "--- container logs (tail) ---" >&2
        docker compose logs --tail 20 >&2 || true
        docker compose down >/dev/null 2>&1 || true
        rm -f /tmp/pocketprows-session.env
    else
        echo "--- backend log (tail) ---" >&2
        tail -20 /tmp/pocketprows-be.log >&2 || true
        echo "--- frontend log (tail) ---" >&2
        tail -20 /tmp/pocketprows-fe.log >&2 || true
        # Only the processes this very run started (never a pid read
        # back from a file, which could have been reused by another app).
        [ -n "${BE_PID:-}" ] && kill "${BE_PID}" 2>/dev/null || true
        [ -n "${FE_PID:-}" ] && kill "${FE_PID}" 2>/dev/null || true
    fi
    exit 1
}

if [ "${TEST_REQUESTED}" = true ]; then
    BE_TIMEOUT=60
    FE_TIMEOUT=30
else
    BE_TIMEOUT=30
    FE_TIMEOUT=15
fi

# Identity check before any ready URL is printed: the answering server
# must be PocketProWS itself, not whatever else might hold a port.
# Without curl that cannot be proven, so startup fails plainly instead
# of claiming success (Git Bash ships curl; this is the honest path).
step 6 "Identity checks (2): backend health, then PocketProWS identity through the frontend proxy - no ready link prints until both pass"
if ! command -v curl >/dev/null 2>&1; then
    echo "ERROR: 'curl' was not found, so PocketProWS cannot check that it started correctly." >&2
    echo "Install curl (Git Bash includes it), then run ./start.sh again." >&2
    fail_startup
fi
if ! wait_for "http://127.0.0.1:${POCKETPROWS_BE_PORT}/api/health" "${BE_TIMEOUT}" || ! wait_for "http://127.0.0.1:${POCKETPROWS_FE_PORT}/" "${FE_TIMEOUT}"; then
    fail_startup
fi
# Pairing check: the health endpoint reached THROUGH the frontend's
# proxy must be the PocketProWS backend itself. Another program can
# answer on a port and pass the plain waits while every /api call
# 404s against it — require the app identity before calling it up.
paired=""
for _try in 1 2 3 4 5 6 7 8 9 10; do
    if curl -s "http://127.0.0.1:${POCKETPROWS_FE_PORT}/api/health" | grep -Eq '"app": ?"PocketProWS"'; then
        paired=1
        break
    fi
    sleep 1
done
if [ -z "${paired}" ]; then
    echo "ERROR: the frontend is not connected to the PocketProWS backend —" >&2
    echo "/api/health through the frontend (port ${POCKETPROWS_FE_PORT}) did not" >&2
    echo "come from PocketProWS. Another program may be holding the backend" >&2
    echo "port, or this frontend was started against a different backend." >&2
    fail_startup
fi

# LAN IP detection (standard 3): LAN_IP / POCKETPROWS_LAN_IP override
# wins; then Windows PowerShell/ipconfig (Git Bash), macOS getifaddr,
# Linux ip route/hostname. Private ranges only; loopback/APIPA never
# printed; no LAN = plain not-available, never a fake link.
detect_lan_ip() {
    local cand=""
    case "$(uname -s 2>/dev/null || echo unknown)" in
        MINGW*|MSYS*|CYGWIN*)
            if command -v powershell.exe >/dev/null 2>&1; then
                cand=$(powershell.exe -NoProfile -Command "Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object { \$_.IPAddress -match '^(192\\.168\\.|10\\.|172\\.(1[6-9]|2[0-9]|3[01])\\.)' } | Sort-Object -Property InterfaceMetric | Select-Object -First 1 -ExpandProperty IPAddress" 2>/dev/null | tr -d '\r' | head -1 || true)
            fi
            if [ -z "$cand" ] && command -v ipconfig.exe >/dev/null 2>&1; then
                cand=$(ipconfig.exe 2>/dev/null | grep -Eo '(192\.168\.[0-9]+\.[0-9]+|10\.[0-9]+\.[0-9]+\.[0-9]+|172\.(1[6-9]|2[0-9]|3[01])\.[0-9]+\.[0-9]+)' | head -1 || true)
            fi
            ;;
        Darwin*)
            for iface in en0 en1 en2; do
                cand=$(ipconfig getifaddr "$iface" 2>/dev/null || true)
                [ -n "$cand" ] && break
            done
            ;;
        *)
            if command -v ip >/dev/null 2>&1; then
                cand=$(ip route get 1.1.1.1 2>/dev/null | grep -Eo 'src [0-9.]+' | awk '{print $2}' | grep -E '^(192\.168\.|10\.|172\.(1[6-9]|2[0-9]|3[01])\.)' | head -1 || true)
            fi
            if [ -z "$cand" ]; then
                cand=$(hostname -I 2>/dev/null | tr ' ' '\n' | grep -E '^(192\.168\.|10\.|172\.(1[6-9]|2[0-9]|3[01])\.)' | head -1 || true)
            fi
            ;;
    esac
    [ -n "$cand" ] && echo "$cand"
    return 0
}

print_success() {
    echo ""
    echo "================================================="
    echo "PocketProWS Started Successfully"
    echo "================================================="
    echo ""
    step 7 "Ready links: network WiFi link PRIMARY (share this one), local identity-probed link second"
    LAN_IP="${LAN_IP:-${POCKETPROWS_LAN_IP:-}}"
    if [ -z "$LAN_IP" ]; then LAN_IP=$(detect_lan_ip || true); fi
    if [ -n "$LAN_IP" ]; then
        if curl -s -m 3 "http://${LAN_IP}:${POCKETPROWS_FE_PORT}/api/health" 2>/dev/null | grep -Eq '"app": ?"PocketProWS"'; then
            echo "  Network:  http://${LAN_IP}:${POCKETPROWS_FE_PORT} (PRIMARY - share on your WiFi, verified answering as PocketProWS; anyone on the same WiFi can open it, only use a network you trust)"
        else
            echo "  Network:  http://${LAN_IP}:${POCKETPROWS_FE_PORT} (PRIMARY - share on your WiFi; not verified from this computer, if it does not open check the firewall; anyone on the same WiFi can open it)"
        fi
    else
        echo "  Network:  not available - no LAN address detected (never a fake link); use the local link below"
    fi
    echo "  Local:    http://127.0.0.1:${POCKETPROWS_FE_PORT} (this computer, identity-probed)"
    echo "  Backend:  http://127.0.0.1:${POCKETPROWS_BE_PORT}/api/health"
    if [ "${START_TS:-0}" -gt 0 ] 2>/dev/null; then echo "  Total start time: $(( $(date +%s) - START_TS ))s"; fi
    echo ""
    echo "To view logs, run:"
    if [ "${DOCKER_MODE}" = true ]; then
        echo "  docker compose logs -f"
    else
        echo "  tail -f /tmp/pocketprows-be.log /tmp/pocketprows-fe.log"
    fi
    echo "To stop (data is kept), run:"
    echo "  ./start.sh --down"
}

if [ "${TEST_REQUESTED}" = true ]; then
    echo ""
    echo "STARTUP TEST PASSED — backend and frontend are up"
    print_success
    exit 0
fi

print_success
