#!/bin/bash
# PocketProWS dev stop.
# End the recorded session first: start.sh writes the session's exact
# ports and process ids to a session file, and those pids are this app's
# own by construction. The pid files and sweeps below are the backstop
# for sessions started before the record existed or whose file was lost.
SESSION_FILE=/tmp/pocketprows-session.env
ROOT="$(cd "$(dirname "$0")" && pwd)"

# Stop one recorded pid only when it still provably belongs to THIS
# checkout. A pid file can outlive its server, and the number can be
# reused by another app — killing it blind would stop that app, which
# the PocketPro port standard forbids. On Linux the process working
# directory / command line must reference this checkout; elsewhere
# (Git Bash) the recorded pid is this app's own by construction and
# the scoped sweep below handles orphans.
kill_own_pid() {
    local pid="$1"
    case "${pid}" in
        ''|*[!0-9]*) return 0 ;;
    esac
    [ "${pid}" = "$$" ] && return 0
    case "$(uname -s)" in
        Linux*)
            [ -d "/proc/${pid}" ] || return 0
            local cwd cmd
            cwd="$(readlink "/proc/${pid}/cwd" 2>/dev/null || true)"
            cmd="$(tr '\0' ' ' < "/proc/${pid}/cmdline" 2>/dev/null || true)"
            case "${cwd}" in
                "${ROOT}"|"${ROOT}"/*) ;;
                *)
                    case "${cmd}" in
                        *"${ROOT}"*) ;;
                        *) return 0 ;;
                    esac
                    ;;
            esac
            ;;
    esac
    kill "${pid}" 2>/dev/null || true
}
# A Docker session has no host processes to kill: bring this app's
# compose stack down instead (its own project only; the data volume is
# kept). Checked before the session file is removed below.
if [ -f "${SESSION_FILE}" ] && grep -q '^POCKETPROWS_MODE=docker' "${SESSION_FILE}"; then
    if command -v docker >/dev/null 2>&1; then
        (cd "$(cd "$(dirname "$0")" && pwd)" && docker compose down) >/dev/null 2>&1 || true
    fi
fi
if [ -f "${SESSION_FILE}" ]; then
    for key in POCKETPROWS_BE_PID POCKETPROWS_FE_PID; do
        pid="$(sed -n "s/^${key}=//p" "${SESSION_FILE}" | head -1)"
        kill_own_pid "${pid}"
    done
    rm -f "${SESSION_FILE}"
fi
kill_own_pid "$(cat /tmp/pocketprows-be.pid 2>/dev/null || true)"
kill_own_pid "$(cat /tmp/pocketprows-fe.pid 2>/dev/null || true)"
# NOTE: no bare `pkill -f "uvicorn backend.main:app"` here. Other
# PocketPro apps run that exact command (DeoShop does), so an unscoped
# pkill would stop another app on every PocketProWS start — the port
# standard is bump +1, never stop another app. The scoped orphan
# sweep below is the backstop, and it only touches this checkout.

# Orphan sweep: a server started outside start.sh (or whose pid file was
# lost) survives the kills above, keeps this app's usual ports, and goes
# on serving a stale frontend/backend pairing — the page then talks to
# whatever holds the backend port and every workflow 404s. A bare
# `pkill -f vite` stays deliberately OFF the table (it could kill another
# project's dev server); instead, stop only processes that provably
# belong to THIS checkout:
# - Linux: working directory inside this repo AND a vite/esbuild/uvicorn
#   command line.
# - Windows (Git Bash): node/python/esbuild whose executable path or
#   command line references this checkout (the same rule start.sh's
#   free_frontend_modules uses for locked node_modules).
case "$(uname -s)" in
    Linux*)
        for proc in /proc/[0-9]*; do
            cwd="$(readlink "${proc}/cwd" 2>/dev/null)" || continue
            case "${cwd}" in
                "${ROOT}"|"${ROOT}"/*) ;;
                *) continue ;;
            esac
            cmd="$(tr '\0' ' ' < "${proc}/cmdline" 2>/dev/null)"
            case "${cmd}" in
                *vite*|*esbuild*|*"uvicorn backend.main"*)
                    kill "${proc#/proc/}" 2>/dev/null || true
                    ;;
            esac
        done
        ;;
    MINGW*|MSYS*|CYGWIN*)
        if command -v cygpath >/dev/null 2>&1 && command -v powershell.exe >/dev/null 2>&1; then
            PPWS_ROOT_WIN="$(cygpath -w "${ROOT}" 2>/dev/null || true)"
            if [ -n "${PPWS_ROOT_WIN}" ]; then
                export PPWS_ROOT_WIN
                powershell.exe -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { \$_.ProcessId -ne \$PID -and \$_.Name -in 'node.exe','python.exe','esbuild.exe' -and ((\$_.ExecutablePath -like \"\$env:PPWS_ROOT_WIN*\") -or (\$_.CommandLine -like \"*\$env:PPWS_ROOT_WIN*\")) } | ForEach-Object { Stop-Process -Id \$_.ProcessId -Force -ErrorAction SilentlyContinue }" >/dev/null 2>&1 || true
            fi
        fi
        ;;
esac
echo "PocketProWS dev stopped."
