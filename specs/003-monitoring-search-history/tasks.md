---
description: "Tasks for feature 003 — Monitoring, search & history"
---

# Tasks: Monitoring, Search & Visit History

**Input**: `specs/003-monitoring-search-history/` — plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md

**Tests**: included (filter matrix, keyset paging, deletion, signatures, performance, contract suite,
Maestro, quickstart).

**Organization**: by checkpoint. `[USn]` = spec 003: US1 dashboard and present vehicles, US2
search, US3 history with photos, US4 deletion. « À vérifier » (review items) serves US3/US4 and
specs 002/005 flags.

## Format

Same as [001 tasks](../001-auth-rbac/tasks.md). Aymene has no task in 003 (no guard-app change);
he reviews `mobile-core` PRs and works on 005:T002–T004 in this period.

---

## Task 1 — Contract freeze

- [X] T001 @Elhassane — **Batch 2** (with 004:T001, 005:T001; does not wait for 002's backend) — Freeze `contracts/monitoring.openapi.yaml` + `contracts/changes.md`; add `packages/contract/src/{monitoring,search,review}.ts`, optional `Movement.photo` / `photoDeleted`, `signed-url` role marker, new error codes, permission rows → next contract minor version (merge order) · deps: 002:T001 · review: all three

## Before freeze

- [X] T002 [P] @Elhassane — Migrations: `pg_trgm` + indexes, `review_items` + triggers on 002 tables, `file_deletion_outbox`, `monitoring_version` sequence + triggers, `*_photo_deleted` columns and updated CHECKs, `idempotency_records.resource_id`, in `backend/src/db/` · deps: 002:T002
- [X] T003 [P] @Elhassane — 12-month dataset generator for performance tests in `backend/scripts/generate-dataset.ts` · deps: T002
- [X] T004 [P] [US3] @Elhassane — Signed URL module (HMAC, 10 min) and thumbnail generation with `sharp` cached in the `PhotoStore`, in `backend/src/photos/signing.ts`, `thumbnails.ts` + unit tests · deps: 002:T003
- [X] T005 [P] [US1] [US2] [US3] @Samer — Dashboard, present list, search and vehicle history screens with fake data in `apps/supervisor/app/` · deps: 001:T009, 001:T012
- [X] T006 [P] @Samer — `mobile-core`: DataTable row, FilterSheet, DateRangePicker, ConfirmDialog, PhotoViewer in `packages/mobile-core/src/ui/` · deps: 001:T012 · review: Aymene
- [X] T007 [P] [US1] @Samer — Polling hook: 1 s, foreground and screen-visible only, `If-None-Match`, never `X-User-Interaction`, in `apps/supervisor/app/hooks/useMonitoring.ts` · deps: 001:T009

---

## CP1 — Contract frozen, mock and suite green

- [X] T008 @Samer — Contract tests for the 9 endpoints (304 on unchanged version, search paging, signature 403, deleted photo 404, guard token never gets photo links) in `packages/contract/tests/contract/monitoring.contract.test.ts` · deps: T001, 001:T018 · review: Elhassane (+ all three, `packages/contract`)
- [X] T009 [P] @Samer — Mock extension: 60-day history, review items of every type incl. `sync_quarantined` and `offline_clock_drift`, a vehicle present 30 h, sample photos, version counter driven by the mock's guard endpoints, in `packages/contract/mock/monitoring.ts`, registered in `packages/contract/mock/server.ts` · deps: T001, 002:T010 · review: Elhassane (+ all three, `packages/contract`)

**Checkpoint CP1**: T008 green on the mock → Samer wires screens to the mock.

---

## CP2 — Implementation in parallel; backend conforms

### Elhassane — backend

- [X] T010 [US1] @Elhassane — `GET /v1/monitoring/summary` with ETag/304 and `RESIDENCE_TIMEZONE` "today", + tests, in `backend/src/monitoring/` · deps: T001, T002, 001:T022
- [X] T011 [US2] @Elhassane — Tests first then `POST /v1/visits/search`: filter → SQL builder (reused by 006), keyset cursor, total; filter-matrix test (SC-005) and stable paging under inserts, in `backend/src/search/`, `backend/tests/integration/search.test.ts` · deps: T001, T002
- [X] T012 [US3] @Elhassane — `GET /v1/vehicles/{id}` with photo links, `GET /v1/photos/{id}` (signature, thumb/full) + tests, in `backend/src/history/`, `backend/src/photos/routes.ts` · deps: T001, T004
- [X] T013 [US4] @Elhassane — Tests first then deletion of photo / visit / vehicle history in one transaction + outbox worker; files gone, idempotency records removed, audit without plate (SC-006), in `backend/src/deletion/`, `backend/tests/integration/deletion.test.ts` · deps: T001, T002, T012
- [X] T014 @Elhassane — `GET /v1/review-items`, `POST /v1/review-items/{id}/resolve` + tests in `backend/src/review/` · deps: T001, T002
- [X] T015 [US2] @Elhassane — Search performance test ≤ 2 s p95 on the 12-month dataset (SC-004) in `backend/tests/perf/search.perf.ts` · deps: T003, T011
- [X] T016 @Elhassane — Contract suite `--target=real` green for the 9 endpoints; RBAC rows covered · deps: T008, T010, T011, T012, T013, T014

### Samer — Gestion Visiteurs

- [X] T017 [US1] @Samer — Dashboard + present list wired to the mock with the polling hook in `apps/supervisor/app/(home)/` · deps: T005, T007, T009
- [X] T018 [US2] @Samer — Search screen: all filters, paging, « aucun résultat » in `apps/supervisor/app/search/` · deps: T005, T006, T009
- [X] T019 [US3] @Samer — Vehicle history with thumbnails and full photo, « photo supprimée » / « sans photo » in `apps/supervisor/app/vehicle/` · deps: T005, T006, T009
- [X] T020 [US4] @Samer — Deletion of photo / visit / history with ConfirmDialog; handles a visit deleted while viewed, in `apps/supervisor/app/vehicle/` · deps: T019
- [X] T021 @Samer — « À vérifier » list (all review types) and resolve with note in `apps/supervisor/app/review/` · deps: T006, T009
- [X] T022 [US1] [US2] [US3] [US4] @Samer — Jest + Maestro flows on the mock in `apps/supervisor/tests/`, `apps/supervisor/e2e/` · deps: T017, T018, T020, T021 (Jest green; Maestro run 2026-12-10 by Elhassane on emulator Pixel_8_API37: pass)

**Checkpoint CP2**: T016 and T015 green →

- [X] T023 @Samer — Switch supervisor app to `--api=real`; run T022 flows on the real backend · deps: T016, T022 · done 2026-12-10: monitoring.yaml passed on the real backend (Elhassane, emulator)

---

## CP3 — Feature accepted

- [X] T024 [US1] [US2] [US3] [US4] @Samer — Quickstart steps 1–7 with a real guard phone feeding data (needs 002 accepted); record in `specs/003-monitoring-search-history/acceptance.md` · deps: T023, 002:T029 · review: all three — run on the phone 2026-12-31 on the real backend, app inside the guard development build; reserves in acceptance.md
- [X] T025 @Elhassane — Verify outbox empties and files are removed on the server; merge to `main`, tag the contract version (merge order) · deps: T015, T016, T024 · review: all three — checks in acceptance.md; merged 2026-12-31 (pull request #73), tag `v1.1.0` on the contract's freeze commit; approved by Samer and Elhassane 2026-12-31 (reported by Aymene); server check run on the PC only, to repeat on the hosted server

---

## Dependencies & Execution Order

- Needs from 002: tables (002:T002), PhotoStore (002:T003), mock (002:T010), contract (002:T001); CP3 needs 002 accepted (002:T029).
- T011's search builder is reused by 006 (006:T009).
- The guard-device side of the deletion decision (items gone at the next cache refresh, ≤ 5 min online) is implemented by 005:T020; before 005, the guard app has no cache and always reads live data.
- Critical chain: 002:T001 → T001 (batch 2) → T008 (Samer) → (T011, T012 → T013) → T016 → T023 → T024 → T025.

## Task count

| Owner | Tasks |
|---|---|
| Elhassane | 12 |
| Aymene | 0 |
| Samer | 13 |
| **Total** | **25** |
