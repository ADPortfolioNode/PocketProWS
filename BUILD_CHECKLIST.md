# PocketProWS next-touch complete + WiFi — build checklist

Batch in dojo `~/workspace/pocketprows-dojo/`, base main `de4da268`
(PR #52, verified live 2026-12-30; dojo blobs matched main for every
touched file except this checklist's local merged-tick). Deo 2026-12-30:
touch all PocketPro, complete next-touch 1-11 incl. WiFi, pull dojo,
one merge. Exact-review-before-send preserved; no recruiter mail sent.
Prior batch: first-send check merged PR #52 main de4da268.

- [x] 1 Concierge brain/body/face/nerves (/api/architecture, pillars+standards listed)
- [x] 2 Administrative clones + timeline (/api/clones, rendered in chat)
- [x] 3 Dynamic network start: bind-test wildcard+127.0.0.1+::1, plain busy + next port, holder untouched, network WiFi PRIMARY, identity-probed 127.0.0.1 second, never localhost, frontend 0.0.0.0 (vite server+preview, compose publish 0.0.0.0; backend 127.0.0.1 behind proxy), LAN detect PowerShell/ipconfig + getifaddr + ip route/hostname, LAN_IP override, honest not-available/not-verified, never fake
- [x] 4 Concierge always infers, cited or honest none, on every reply
- [x] 5 Checklist gate: this file, flag = unchecked box, under 100% not done
- [x] 6 ADD-proof pillar: one next step + where-am-I/focus on every reply, park a thought persisted per profile, continue/next resume, embedded not a separate card
- [x] 7 Verbose start: banner (no output = did not run, PowerShell cannot run ./start.sh), [step 1-7], total start time, failures name step/next action
- [x] 8 Denise verbose shared inline with delivery (controls/checks dynamic, flags as boxes)
- [x] 9 Denise chat inspection: help/where-am-i/park/continue/status/nonsense dialogue live, one concierge, inference once, typed=voice same handler (Talk button), next_step specific
- [x] 10 Clone names exactly 5 characters derived from task (HELP1, WAIR1, PCRK1, CONT1), trailing digit disambiguates
- [x] 11 Optimized workflow: docs/BUILD_WORKFLOW.md + scripts/workflow_preflight.py, targeted then full once, dynamic counts, merge once
- [x] Exact review before send preserved; no recruiter mail queued/sent in this batch
- [x] Targeted tests 30 passed (next-touch/chat/startup-ports/mailer/concierge-email)
- [x] Full suites once, zero regression: backend 224 passed, frontend 34/34, vite build compiled
- [x] Denise walk: held 5003/3003 -> plain busy -> 5004/3004 holders untouched, verbose steps + network-primary/honest-none + local second read back, identity PocketProWS via FE proxy, FE listening 0.0.0.0 (ss), chat dialogue above, clones 5-char; non-loopback TCP blocked by VM sandbox (proven environmental with plain server), so network-verified probe honestly reported not-verified here
- [x] Merge once on Deo go (this batch) — PR #53, main 7b3e9887
- [ ] Live proof: Git Bash PocketProWS folder, git pull origin main, ./start.sh --build, network WiFi link opens on phone, local 127 link second
- [ ] Reclaim dojo resources (last, only at 100%)

## Next-touch Jan 2 2027 — gaps only (base main 7b3e9887, PR #53 verified live)

- [x] Dynamic WiFi (SBA PR #42 pattern): private-LAN origin (192.168/10/172.16-31) always same-origin /api via frontend proxy, ignoring baked VITE_API_URL/backend_host (frontend/src/api.js, all 35 fetch calls + document link routed through apiUrl); frontend/.dockerignore excludes .env/.env.*, Dockerfile blanks VITE_API_URL/VITE_BACKEND_URL; vite server+preview allowedHosts (any Host/LAN IP, server_name _ equivalent) + Cache-Control no-store shell; FastAPI-served dist index.html no-store too
- [x] Recursive spider for remote API endpoints: backend/spider.py children-can-be-parents (API JSON links + HTML hrefs, relative resolved), bounded depth/nodes, cycle-safe, GET-only, gated boards (Indeed/Dice/Monster/LinkedIn/Glassdoor) open-by-hand refused, private/loopback refused, honest per-node status; POST /api/spider, Spider links button + indented tree on job cards, typed concierge "spider <url>" same walk; nothing applied/submitted/emailed
- [x] Thread scroll timestamped fixed labels: backend append_chat stores id + fixed role label (You/Concierge/Topic) + UTC ts, append-only, earlier entries never rewritten/relabelled; frontend appendThread/normalizeThread preserve server label/ts, local appends stamped, render label + <time> on every entry incl. topic, log scrolls to newest on append
- [x] Exact review before send preserved; no email sent in this batch
- [x] Targeted tests: backend test_next_touch_jan2 6 passed, frontend nexttouch+chat 6 passed
- [x] Full suites once, zero regression: backend 230 passed (224+6), frontend 38/38 (34+4), vite build compiled
- [x] Denise walk: real backend+frontend servers, identity PocketProWS via FE /api proxy, LAN Host 192.168.1.42 shell 200 + Cache-Control no-store + title read back, spider gated/private honest refusals rendered from endpoint, thread greeting/You/Concierge labels+timestamps read back live; servers stopped after; contrast thread-meta muted-on-white / #dbe4ee-on-ink
- [ ] Merge once (this Jan 2 batch)
- [ ] Live proof: Git Bash cd "/d/2024 RESET/pocketprows", git pull origin main, ./start.sh --build, network WiFi link on phone (page loads, concierge answers), Spider links on a job, thread labels/times visible
- [ ] Reclaim dojo resources (last, only at 100%)

Checklist 23/28 = 82% — not complete, Denise not HAPPY until 100% (live proof + reclaim + this merge unchecked at write time).
