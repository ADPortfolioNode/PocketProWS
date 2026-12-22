# PocketProWS first-send check — build checklist

Batch in dojo `~/workspace/pocketprows-dojo/`, base main `add14116`
(PR #51, verified live 2026-12-22; mailer blob ef6fdfd3 matches main).
NOT merged, no push/PR — merge once, one approval, only on Deo's go.

- [x] Test target recorded: deoism+muse@gmail.com (Deo's own mailbox)
- [x] SMTP only local .env: POCKETPROWS_SMTP_* names in .env.example
      (empty placeholders), status names missing settings, no values
      in code/chat/report
- [x] Exact review holds: status carries test_preview (exact
      subject/body); UI review screen shows recipient/from/subject/
      body; backend POST /api/mail/test refuses without confirm:true
- [x] One fixed test message only; bad recipient refused;
      unconfigured names missing settings
- [x] No recruiter mail queued/sent: test path touches no profile,
      job, pack or queue; response flags recruiter_mail_queued/sent
      false; fake-SMTP test asserts exactly one message
- [x] Targeted tests: backend mailer/concierge/batch 17 passed;
      frontend testemail+email 4 passed
- [x] Full suites zero regression: backend 220 passed, frontend
      34/34, vite build compiled
- [x] Denise rendered walk (placeholder SMTP, no real send):
      identity PocketProWS, card in Resources, filled
      deoism+muse@gmail.com, review exact text read back, approve
      present, back-to-edit kept address, 24 controls, mobile 390
      no overflow, 0 page errors; screenshot
      your_files/pocketprows-first-send/denise-first-send-review.png
- [x] Next-touch adoption same batch: concierge brain/body/face/nerves
      (/api/architecture), administrative clones + timeline (/api/clones,
      rendered in chat), always-infers inference on every chat reply,
      voice Talk same handler, dynamic network start (wildcard+127+::1
      bind-test, identity-probed 127 link, LAN link or honest none)
- [x] Adoption tests: backend 222 passed, frontend 34/34, build ok;
      Denise start walk local+network-honest lines read back
- [ ] Merge once (Deo's go — given 2026-12-22)
- [ ] Live proof: Deo enters SMTP in local .env, restarts, approves
      test to deoism+muse@gmail.com, confirms receipt in Gmail
- [ ] Reclaim dojo resources (last, only at 100%)

Checklist 10/13 = 77% before merge — Denise not HAPPY until 100%.
