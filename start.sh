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
                    ws_run_bounded 30 powershell.exe -NoProfile -NonInteractive -Command "Get-CimInstance Win32_Process | Where-Object { \$_.ProcessId -ne \$PID -and ((\$_.ExecutablePath -like \"\$env:PPWS_FE_WIN*\") -or (\$_.CommandLine -like \"*\$env:PPWS_FE_WIN*\")) } | ForEach-Object { Stop-Process -Id \$_.ProcessId -Force -ErrorAction SilentlyContinue }" >/dev/null 2>&1 || true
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
        ws_run_bounded 300 "${PY_CMD[@]}" -m venv .venv || { echo "ERROR: Could not create the venv." >&2; exit 1; }
    fi

    local pip
    pip="$(find_venv_pip)"
    if [ -z "${pip}" ]; then
        echo "ERROR: No venv pip found (.venv/Scripts/pip or .venv/bin/pip)." >&2
        exit 1
    fi
    echo "Installing backend deps..."
    ws_run_bounded 900 "${pip}" install -r backend/requirements-dev.txt || { echo "ERROR: Backend deps install failed or took too long." >&2; exit 1; }

    if ! command -v npm >/dev/null 2>&1; then
        echo "ERROR: 'npm' not found. Install Node.js, then run ./start.sh --build again." >&2
        exit 1
    fi
    if [ "${from_scratch}" = true ]; then
        echo "Installing frontend deps (clean, from the lockfile)..."
        free_frontend_modules
        (cd frontend && ws_run_bounded 900 npm ci) || { echo "ERROR: Frontend install failed or took too long." >&2; exit 1; }
    else
        echo "Installing frontend deps..."
        (cd frontend && ws_run_bounded 900 npm install) || { echo "ERROR: Frontend install failed or took too long." >&2; exit 1; }
    fi
    echo "Building the frontend..."
    (cd frontend && ws_run_bounded 900 npm run build) || { echo "ERROR: Frontend build failed or took too long." >&2; exit 1; }
}

# Native build + preflight. Docker mode skips both: the images carry
# their own Python/Node, and --build/--rebuild map to image builds below.
if [ "${DOCKER_MODE}" = false ]; then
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
if [ "${DOCKER_MODE}" = true ]; then
    # Docker stack: same resolved host ports, same session record, same
    # health/pairing checks below — only the processes are containers.
    if ! command -v docker >/dev/null 2>&1; then
        echo "ERROR: Docker is not on PATH. Install Docker Desktop, then run again" >&2
        echo "— or run ./start.sh --native for the local venv/Vite flow." >&2
        exit 1
    fi
    if ! ws_run_bounded 15 docker compose version >/dev/null 2>&1; then
        echo "ERROR: 'docker compose' is not available. Update Docker Desktop, then run again" >&2
        echo "— or run ./start.sh --native for the local venv/Vite flow." >&2
        exit 1
    fi
    if ! ws_run_bounded 15 docker info >/dev/null 2>&1; then
        echo "ERROR: Docker is installed but not running. Start Docker Desktop, then run again" >&2
        echo "— or run ./start.sh --native for the local venv/Vite flow." >&2
        exit 1
    fi
    if [ "${BUILD}" = true ]; then
        echo "Building the Docker images from scratch (gives up after 30 minutes)..."
        ws_run_bounded 1800 docker compose build --no-cache || { echo "ERROR: Docker build failed or took too long. Is Docker Desktop running? Or run ./start.sh --native." >&2; exit 1; }
    elif [ "${REBUILD}" = true ]; then
        echo "Building the Docker images (gives up after 15 minutes)..."
        ws_run_bounded 900 docker compose build || { echo "ERROR: Docker build failed or took too long. Is Docker Desktop running? Or run ./start.sh --native." >&2; exit 1; }
    fi
    # Re-resolve after the build: a holder appearing during a long
    # build must not make the earlier check stale.
    resolve_pocketprows_ports || { echo "ERROR: Unable to resolve host ports." >&2; exit 1; }
    export POCKETPROWS_BE_PORT POCKETPROWS_FE_PORT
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
    # +1 retry: if Docker says a port is taken (probe/Docker disagree
    # on Windows, or a holder appeared after the check), bump the named
    # port, re-resolve, retry — bounded 10, plain busy words, never
    # stop the other app.
    attempt=0
    while :; do
        {
            echo "POCKETPROWS_MODE=docker"
            echo "POCKETPROWS_BE_PORT=${POCKETPROWS_BE_PORT}"
            echo "POCKETPROWS_FE_PORT=${POCKETPROWS_FE_PORT}"
        } > /tmp/pocketprows-session.env
        UP_LOG="$(mktemp)"; rc=0
        if [ "${NO_BUILD}" = true ]; then
            ws_run_bounded 900 docker compose up -d --no-build >"${UP_LOG}" 2>&1 || rc=$?
        else
            ws_run_bounded 900 docker compose up -d >"${UP_LOG}" 2>&1 || rc=$?
        fi
        cat "${UP_LOG}"
        if [ "${rc}" -eq 0 ]; then rm -f "${UP_LOG}"; break; fi
        if [ "${rc}" -eq 124 ]; then
            rm -f "${UP_LOG}"
            echo "ERROR: Docker took too long to start and this stopped waiting. Check Docker Desktop, then retry — or ./start.sh --native." >&2
            ws_run_bounded 120 ws_run_bounded 120 docker compose down >/dev/null 2>&1 || true
            rm -f /tmp/pocketprows-session.env
            exit 1
        fi
        if grep -qiE "port is already allocated|address already in use|bind.*failed|ports are not available" "${UP_LOG}" \
            && [ "${attempt}" -lt 10 ]; then
            attempt=$((attempt + 1)); bumped=""
            if grep -q ":${POCKETPROWS_FE_PORT}" "${UP_LOG}"; then
                echo "Port ${POCKETPROWS_FE_PORT} is busy — using $((POCKETPROWS_FE_PORT + 1)) for the frontend instead. Nothing else was stopped."
                POCKETPROWS_FE_PORT=$((POCKETPROWS_FE_PORT + 1)); bumped=1
            fi
            if grep -q ":${POCKETPROWS_BE_PORT}" "${UP_LOG}"; then
                echo "Port ${POCKETPROWS_BE_PORT} is busy — using $((POCKETPROWS_BE_PORT + 1)) for the backend instead. Nothing else was stopped."
                POCKETPROWS_BE_PORT=$((POCKETPROWS_BE_PORT + 1)); bumped=1
            fi
            if [ -z "${bumped}" ]; then
                echo "A port is busy — adding one and retrying. Nothing else was stopped."
                POCKETPROWS_FE_PORT=$((POCKETPROWS_FE_PORT + 1)); POCKETPROWS_BE_PORT=$((POCKETPROWS_BE_PORT + 1))
            fi
            rm -f "${UP_LOG}"
            ws_run_bounded 120 ws_run_bounded 120 docker compose down >/dev/null 2>&1 || true
            resolve_pocketprows_ports || { echo "ERROR: Unable to resolve host ports." >&2; exit 1; }
            export POCKETPROWS_BE_PORT POCKETPROWS_FE_PORT
            continue
        fi
        rm -f "${UP_LOG}"
        echo "ERROR: PocketProWS could not start its Docker stack (see the Docker message above). Nothing else was stopped." >&2
        ws_run_bounded 120 ws_run_bounded 120 docker compose down >/dev/null 2>&1 || true
        rm -f /tmp/pocketprows-session.env
        exit 1
    done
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
        if curl -s -f --connect-timeout 2 --max-time 3 "$url" >/dev/null 2>&1; then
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
        ws_run_bounded 20 docker compose logs --tail 20 >&2 || true
        ws_run_bounded 120 docker compose down >/dev/null 2>&1 || true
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
    if curl -s --connect-timeout 2 --max-time 3 "http://127.0.0.1:${POCKETPROWS_FE_PORT}/api/health" | grep -Eq '"app": ?"PocketProWS"'; then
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

print_success() {
    echo ""
    echo "================================================="
    echo "PocketProWS Started Successfully"
    echo "================================================="
    echo ""
    echo "  Backend:  http://127.0.0.1:${POCKETPROWS_BE_PORT}/api/health"
    echo "  Frontend: http://127.0.0.1:${POCKETPROWS_FE_PORT}"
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
