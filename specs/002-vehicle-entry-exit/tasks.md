---
description: "Tasks for feature 002 — Vehicle entry & exit"
---

# Tasks: Vehicle Entry & Exit Registration (online)

**Input**: `specs/002-vehicle-entry-exit/` — plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md

**Tests**: included (constitution Principle VIII; plan: rule tests, concurrency test, OCR benchmark,
contract suite on mock and real, Maestro, quickstart).

**Organization**: by checkpoint. `[USn]` = spec 002: US1 entry, US2 exit, US3 known vehicle, US4
no two open visits, US5 lookup and present list, US6 call a representative.

## Format

Same as [001 tasks](../001-auth-rbac/tasks.md): `- [ ] T### [P?] [USn?] @Owner — description in
path · deps · review`. Cross-feature dependency: `001:T024`.

---

## Task 1 — Contract freeze

- [X] T001 @Elhassane — **Batch 1** (same session as 001:T001) — Freeze `contracts/visits.openapi.yaml` and `contracts/rules-and-errors.md`; then add `packages/contract/src/{plates,visits,blocs,calls}.ts`, open-enum parsing for response enums and `Problem.code` (D-8), new error codes, permission rows, regenerate `openapi.json` → next contract minor version (merge order) · deps: 001:T001, T007 · review: all three

## Before freeze (independent of the contract)

- [X] T002 [P] @Elhassane — Migrations: `blocs` (+ seed 01–11), `vehicles`, `photos`, `visits` with CHECKs and partial unique index `visits_one_open_per_vehicle`, `exit_without_entry_events`, `calls` (with timing columns), `idempotency_records`, `quarantined_items`, in `backend/src/db/` · deps: 001:T004
- [X] T003 [P] @Elhassane — `PhotoStore` interface + local-disk implementation (UUID names, sharded paths, ≤ 2 MB JPEG check) and orphan sweeper in `backend/src/photos/` + unit tests · deps: 001:T002
- [X] T004 [P] @Elhassane — Idempotency module (store and replay in the caller's transaction; `IDEMPOTENCY_KEY_REUSED`) in `backend/src/idempotency/` + tests · deps: T002
- [X] T005 [P] [US1] @Aymene — **Camera/OCR spike**: expo-camera + `@react-native-ml-kit/text-recognition` on ≥ 30 plate photos (day/night), read rate, timings, module maintenance and Android compatibility; report in `specs/002-vehicle-entry-exit/spike-ocr.md`; spike code in `apps/guard/spikes/ocr/` · deps: 001:T008 · review: all three (report)
- [X] T006 [P] [US1] @Aymene — Capture screen: framing guide, torch, compression to 1600 px / q 0.7 / no EXIF, camera-permission denied path, in `apps/guard/app/capture/` · deps: 001:T008, T005
- [X] T007 [P] @Aymene — Plate test cases (standard, spaces, dashes, OCR confusions, foreign plates) for `normalizePlate` in `specs/002-vehicle-entry-exit/contracts/plate-cases.md` · deps: — · review: all three
- [X] T008 [P] @Samer — `mobile-core` components PlateField, BlocPicker (01–11), ApartmentPicker (01–42), BigActionButton, FlagBadge, CallButton in `packages/mobile-core/src/ui/` · deps: 001:T012 · review: Aymene

---

## CP1 — Contract frozen, mock and suite green, spike confirmed

- [X] T009 @Aymene — Contract tests for the 6 endpoints (entry 201/200 replay/409/422, exit 200/201/404, quarantined 202 when `capturedOffline=true`, `/blocs` no-store, permission rows) in `packages/contract/tests/contract/visits.contract.test.ts` · deps: T001, 001:T018 · review: Elhassane (+ all three, `packages/contract`)
- [X] T010 [P] @Aymene — Mock extension: seeded plates `1234567.123.16` (known) and `7654321.456.16` (present), all rules of rules-and-errors.md, in `packages/contract/mock/visits.ts`, registered in `packages/contract/mock/server.ts` · deps: T001, 001:T019 · review: Elhassane (+ all three, `packages/contract`)
- [X] T011 @Aymene — Spike sign-off: D-1/D-2 confirmed or D-1 reopened (team decision recorded in `research.md`) · deps: T005 · review: all three

**Checkpoint CP1**: T009 green on the mock, T011 signed off → guard app builds all flows on the mock.

---

## CP2 — Implementation in parallel; backend conforms

### Elhassane — backend

- [X] T012 [P] [US1] [US4] @Elhassane — Tests first: entry rules 1–9, two simultaneous entries → one open visit (SC-005), close-on-reentry, non-standard confirmation, sans photo, Bloc/Apt bounds, idempotent replay, 202 path, no plate in `audit_log`, in `backend/tests/integration/entries.test.ts` · deps: T002, T004
- [X] T013 [US1] [US3] [US4] @Elhassane — Entry service and `POST /v1/visits/entries` (multipart) in `backend/src/visits/entries.ts` · deps: T001, T003, T004, T012, 001:T022, 001:T028
- [X] T014 [P] [US2] @Elhassane — Tests first: exit rules, `NO_OPEN_VISIT`, exit without entry, exit photo, replay, in `backend/tests/integration/exits.test.ts` · deps: T002, T004
- [X] T015 [US2] @Elhassane — Exit service and `POST /v1/visits/exits` in `backend/src/visits/exits.ts` · deps: T013, T014
- [X] T016 [P] [US3] [US5] @Elhassane — `POST /v1/vehicles/lookup` and `GET /v1/visits/present` + tests in `backend/src/visits/lookup.ts`, `present.ts` · deps: T001, T002, 001:T022
- [X] T017 [P] [US6] @Elhassane — `GET /v1/blocs` (no-store) and `POST /v1/calls` (idempotent, timing fields) + tests in `backend/src/blocs/`, `backend/src/calls/` · deps: T001, T002, T004, 001:T022
- [X] T018 @Elhassane — Contract suite `--target=real` green for the 6 endpoints; RBAC test (001:T029) covers the new rows · deps: T009, T013, T015, T016, T017

### Aymene — Suivi Visiteurs

- [X] T019 [US1] @Aymene — ML Kit wrapper + `normalizePlate` from the contract + `npm run ocr:bench` script in `apps/guard/app/ocr/` · deps: T001, T011
- [X] T020 [US1] [US3] @Aymene — Entry flow on the mock: photo → OCR → validate → lookup → known vehicle prefilled / first visit required fields → non-standard confirmation → sans photo → send, in `apps/guard/app/entry/` · deps: T006, T008, T010, T019
- [X] T021 [US4] @Aymene — « Déjà présent » warning and close-previous path in `apps/guard/app/entry/` · deps: T020
- [X] T022 [US2] @Aymene — Exit flow incl. no-open-visit warning and « sortie sans entrée » in `apps/guard/app/exit/` · deps: T020
- [X] T023 [P] [US5] @Aymene — Vehicle record, lookup by typing, present list in `apps/guard/app/vehicle/`, `apps/guard/app/present/` · deps: T010, T019
- [X] T024 [P] [US6] @Aymene — Call screen (fetch `/blocs` each time, `tel:`), Bloc list, « aucun numéro disponible » for a Bloc without representative (spec edge case), optional reason, in `apps/guard/app/vehicle/call/` · deps: T008, T010
- [X] T025 [US1] [US2] [US4] [US6] @Aymene — Jest tests + Maestro flows (entry, exit, already present, exit without entry, call) on the mock in `apps/guard/tests/`, `apps/guard/e2e/` · deps: T021, T022, T023, T024
- [X] T026 @Aymene — OCR benchmark job on the plate photo set in `.github/workflows/ci.yml` · deps: T019 · review: all three

### Samer — mobile-core

- [X] T027 @Samer — Adjust `mobile-core` components from the guard flows' feedback in `packages/mobile-core/src/ui/` · deps: T008, T020 · review: Aymene (no written feedback existed: fixed CallButton unhandled rejection when no dialer, picker options 56 dp with 16 dp gaps; Aymene to review)

**Checkpoint CP2**: T018 green →

- [X] T028 @Aymene — Switch guard app to `--api=real`; run T025 flows on the real backend · deps: T018, T025

---

## CP3 — Feature accepted

- [X] T029 [US1] [US2] [US3] [US4] [US5] [US6] @Aymene — Quickstart manual steps 1–10 on a real phone (CDC §9 criteria 1–4, SC-001, SC-002); record in `specs/002-vehicle-entry-exit/acceptance.md` · deps: T028 · review: all three
- [X] T030 @Elhassane — Verify no plate in `audit_log` and photo files named by UUID on real data; merge to `main`, tag the contract version (merge order) · deps: T018, T029 · review: all three — checks in acceptance.md; merged 2026-12-31 (pull request #73), tag `v1.0.0` on the contract's freeze commit; approved by Samer and Elhassane 2026-12-31 (reported by Aymene)

---

## Dependencies & Execution Order

- Needs from 001: contract package (001:T001), mock and suite infrastructure (001:T018, 001:T019), DB setup (001:T004), Fastify app + RBAC + sessions (001:T021/T022/T028), guard app scaffold (001:T008), `mobile-core` UI (001:T012).
- T001 waits for the plate cases T007 (input to `normalizePlate`).
- Backend tests (T012, T014) before services (T013, T015).
- Critical chain: 001:T001 → T001 (batch 1, same session) → T009 (Aymene) → T012 → T013 → T015 → T018 → T028 → T029 → T030.

## Task count

| Owner | Tasks |
|---|---|
| Elhassane | 12 |
| Aymene | 16 |
| Samer | 2 |
| **Total** | **30** |
