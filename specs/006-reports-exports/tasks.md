---
description: "Tasks for feature 006 — Exports of search results"
---

# Tasks: Exports of Search Results

**Input**: `specs/006-reports-exports/` — plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md

**Tests**: included (CSV byte tests, row comparison, performance, contract suite, Maestro,
quickstart including Excel).

**Organization**: by checkpoint. `[USn]` = spec 006: US1 export search results, US2 Responsable
only.

## Format

Same as [001 tasks](../001-auth-rbac/tasks.md). Aymene has no task in 006; his capacity goes to
005 hardening.

---

## Task 1 — Contract freeze

- [X] T001 @Elhassane — **Batch 3** (needs 003's `VisitSearch` only; not 005's freeze) — Freeze `contracts/exports.openapi.yaml` + `contracts/changes.md`; add `packages/contract/src/exports.ts`, `EXPORT_NOT_FOUND`, `EXPORT_QUEUE_FULL`, permission rows, CSV/PDF format notes in `packages/contract/README.md` → next contract minor version (merge order) · deps: 003:T001 · review: all three

## Before freeze

- [X] T002 [P] [US1] @Elhassane — CSV writer [DECISION 2026-12-01]: UTF-8 BOM, `;`, no `sep=` line, CRLF, quoting, formula guard, 2 header lines + column header; byte-level tests, in `backend/src/exports/csv.ts`, `backend/tests/unit/csv.test.ts` · deps: 001:T002 · done 2026-12-09: lines and French filter text shared with the PDF in `backend/src/exports/format.ts`; 21 tests
- [X] T003 [P] [US1] @Elhassane — Typst template `visits.typ`, Noto Sans + Noto Naskh Arabic, Typst binary in `backend/Dockerfile`; render 75 000 fake rows, in `backend/src/exports/templates/` · deps: 001:T002 · done 2026-12-09 with Typst 0.15.1 (fonts bundled, OFL). Measured, correcting research D-1 ("streams through large tables"): one table of 75 000 rows runs out of memory, and `counter(page).final()` makes it never finish, so the template draws one table per page (28 rows on page 1, then 32, fixed row height so Arabic never overflows) and computes the page total itself; PDF tags (`--no-pdf-tags`) cut 75 000 rows from 119 MB to 7 MB. 75 000 rows render in ~52 s. Reserve: `backend/Dockerfile` is written but its build was not completed (the machine's disk filled up); CI installs Typst from the release archive

- [X] T004 [P] [US1] @Elhassane — `export_jobs` table, worker (`FOR UPDATE SKIP LOCKED`, concurrency 1, max 3 queued), cancel, 1-hour purge ([REC] FR-011, revisit with TODO(LEGAL_BASIS)), in `backend/src/exports/jobs.ts` + tests · deps: 001:T004 · done 2026-12-09: migration 0008 (after 005's 0007); the 3-job limit is taken under an advisory lock; cancellation checked between pages of 1 000 rows; files in `EXPORT_DIR`, apart from photos; 13 tests in `backend/tests/integration/export-jobs.test.ts`
- [X] T005 [P] [US1] @Samer — Export UI with fake jobs: format choice, progress, cancel, recent exports, Excel-settings help text, in `apps/supervisor/app/exports/` · deps: 003:T018
- [X] T006 [P] [US1] @Samer — Download with `expo-file-system` + share sheet with `expo-sharing` using a fixture file · deps: 001:T009

---

## CP1 — Contract frozen, mock and suite green

- [X] T007 @Samer — Contract tests: create (202), poll, queue full (409), cancel/delete, signed download (403 on bad signature), guard → 403, in `packages/contract/tests/contract/exports.contract.test.ts` · deps: T001, 003:T008 · review: Elhassane (+ all three, `packages/contract`)
- [X] T008 [P] @Samer — Mock extension: jobs finishing in ~3 s with progress, fixture CSV (accents + Arabic) and 3-page PDF, `EXPORT_QUEUE_FULL` on a 4th job, in `packages/contract/mock/exports.ts`, registered in `packages/contract/mock/server.ts` · deps: T001, 003:T009 · review: Elhassane (+ all three, `packages/contract`)

---

## CP2 — Implementation in parallel; backend conforms

### Elhassane — backend

- [X] T009 [US1] [US2] @Elhassane — Routes: create job from `VisitSearch` via 003's search builder in a REPEATABLE READ snapshot, poll, delete, signed `GET /v1/export-files/{id}`; audit without plate values, in `backend/src/exports/routes.ts` · deps: T001, T002, T003, T004, 003:T011, 003:T004 · done 2026-12-09: signed links reuse `PHOTO_SIGNING_SECRET` with a distinct label (hex signature, 10 min); audit `export.requested` / `completed` / `failed` / `downloaded` / `deleted` with `plateContains: "(présent)"`
- [X] T010 [US1] @Elhassane — Row comparison test: for a filter matrix, CSV and PDF rows = search results (SC-001); empty search file; no photos, in `backend/tests/integration/exports.test.ts` · deps: T009 · done 2026-12-09: 14-filter matrix, CSV and PDF rows compared with every page of the search; real Typst PDFs checked when the binary is present (28 tests)
- [X] T011 [US1] @Elhassane — Performance test: 1 000 visits < 10 s (SC-002); 75 000-visit CSV and PDF complete, in `backend/tests/perf/exports.perf.ts` · deps: T009, 003:T003 · done 2026-12-09 (`npm run perf:exports -w backend`, also in CI): 1 000 visits, request to file ready, slowest of 5 runs: CSV 0.3 s, PDF 0.8 s; 75 242 visits: CSV 6 s (6.7 MB), PDF 72 s (7.4 MB)
- [X] T012 @Elhassane — Contract suite `--target=real` green · deps: T007, T009 · done 2026-12-09: 89 passed on `--target=real` (exports: 10, plus 3 mock-only that need the mock's clock: progress mid-job, queue full, 1-hour purge; the link-expiry and `/Count 3` checks are mock-only too). The exports suite now polls on the real backend instead of skipping it

### Samer — Gestion Visiteurs

- [X] T013 [US1] @Samer — Export from the search screen wired to the mock: create, progress, cancel, download, share · deps: T005, T006, T008
- [X] T014 [US1] @Samer — Jest + Maestro `export` flow on the mock · deps: T013 (Jest green, 104 tests; `e2e/export.yaml` written but NOT run — no Maestro/device on this machine, run it before T015)

**Checkpoint CP2**: T012 green →

- [X] T015 @Samer — Supervisor app exports on the real backend; rerun T014 · deps: T012, T014 — run on the phone 2026-12-31 on the real backend, app inside the guard development build; reserves in acceptance.md

---

## CP3 — Feature accepted

- [X] T016 [US1] @Samer — Quickstart steps 1–6, including opening the CSV in Excel on Windows with French regional settings (SC-005) and an export from an existing search in < 30 s (SC-004); record in `specs/006-reports-exports/acceptance.md` · deps: T015 · review: all three — done 2026-12-31, details in acceptance.md; approved by Samer and Elhassane 2026-12-31 (reported by Aymene)
- [X] T017 [US2] @Elhassane — Quickstart step 7 (guard → 403, audit without plate values); merge to `main`, tag the contract version (merge order) · deps: T010, T011, T016 · review: all three — checks in acceptance.md; 006's code merged 2026-12-31 (pull request #73), tag `v1.2.0` on the contract's freeze commit; approved by Samer and Elhassane 2026-12-31 (reported by Aymene)

---

## Dependencies & Execution Order

- Needs from 003: search builder (003:T011), signing (003:T004), search screen (003:T018), dataset (003:T003); contract schemas (003:T001), 003's mock (003:T009).
- T002–T004 can start right after the 001 bootstrap and DB setup.
- Critical chain: 003:T001 → T001 (batch 3) → T007 (Samer) → T009 → T010/T011 → T012 → T015 → T016 → T017.

## Task count

| Owner | Tasks |
|---|---|
| Elhassane | 9 |
| Aymene | 0 |
| Samer | 8 |
| **Total** | **17** |
