---
description: "Tasks for feature 005 — Offline mode & synchronization"
---

# Tasks: Offline Operation & Synchronization (Suivi Visiteurs)

**Input**: `specs/005-offline-sync/` — plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md

**Tests**: included (queue state machine, verifier, replay/attribution/drift, soak test, airplane-mode
Maestro, contract suite, quickstart).

**Organization**: by checkpoint. `[USn]` = spec 005: US1 register offline, US2 automatic sync, US3
survive restarts, US4 refused items reported, US5 recognise vehicles offline.

## Format

Same as [001 tasks](../001-auth-rbac/tasks.md). **002's contract MUST NOT change** in this feature.

---

## Task 1 — Contract freeze

- [X] T001 @Elhassane — **Batch 2** (with 003:T001, 004:T001; uses 003's review types from the same batch) — Freeze `contracts/sync.md`; add `packages/contract/src/quarantine.ts`, reasons `ATTRIBUTION_REJECTED` / `GUARD_INACTIVE`, `QUARANTINED_ITEM_NOT_FOUND`, permission row; CI check failing if `visits.ts` changes → next contract minor version (merge order) · deps: 002:T001 · review: all three

## Before freeze

- [X] T002 [P] @Aymene — **Spike** on a low-end Android phone: `expo-sqlite`, `expo-file-system` (document directory), NetInfo, `expo-background-task`, `react-native-quick-crypto` scrypt timing; maintenance and compatibility report in `specs/005-offline-sync/spike-offline.md` · deps: 001:T008 · review: all three (report) · done 2026-12-09: measured on a Redmi Note 10S (report `spike-offline.md`); reserve: the unattended 30-min background wake-up (MIUI) is not measured yet, to recheck at T012
- [X] T003 [US1] [US3] @Aymene — SQLite schema, migrations, queue repository and state machine with unit tests (FIFO `seq`, crash between `sending` and the answer) in `apps/guard/src/offline/db/` (not `app/`: Expo Router turns every file under `app/` into a route) · deps: T002 · done ahead of the spike: unit-tested on `node:sqlite` behind a `SqlDriver`; the expo-sqlite adapter (`expoSqliteDriver.ts`) is verified on the phone by T002/T012
- [X] T004 [P] [US1] @Aymene — Offline verifier (scrypt) + offline lockout 5/15 min + 7-day offline sign-in limit [DECISION 2026-12-01, FR-012] with unit tests in `apps/guard/src/offline/auth/` (not `app/`: Expo Router turns every file under `app/` into a route) · deps: T002 · done ahead of the spike: unit-tested with Node scrypt behind a `Kdf` interface; the scrypt parameters and the react-native-quick-crypto implementation are timed and wired by T002/T012/T019
- [X] T005 [P] [US2] @Elhassane — Attribution check (`madeByGuardId` active + online session on same `deviceId` ≤ 30 days, [DECISION 2026-12-01] FR-014) → quarantine `ATTRIBUTION_REJECTED`/`GUARD_INACTIVE`, + tests, in `backend/src/offline/attribution.ts` · deps: 002:T013, 002:T015, 001:T028 · done 2026-12-09: `checkAttribution` inside the item transaction; the sending guard needs no other session; an unknown author keeps madeBy = null. Reserve: offline **calls** are not checked (no call quarantine in the contract); to settle with the team
- [X] T006 [P] [US2] @Elhassane — Clock-drift flag (`|receivedAt − sentAt| > 5 min` or future `capturedAt`) → review item `offline_clock_drift`, + tests, in `backend/src/offline/drift.ts` · deps: 002:T013, 003:T002 · done 2026-12-09: flag on the visit, the « sortie sans entrée » event or the quarantined item (migration 0007 widens the review_items check); offline calls are not flagged (no review reference for calls)
- [X] T007 [P] [US2] @Elhassane — Replay tests of 002 endpoints with `capturedOffline=true`: same key → one record, official time = `capturedAt`, `EXIT_BEFORE_ENTRY`, every rule violation → 202, every acceptance and refusal written to `audit_log` (FR-010), in `backend/tests/integration/offline-replay.test.ts` · deps: 002:T013, 002:T015 · done 2026-12-09; found and fixed: `sentAt` was part of the idempotency hash (backend and mock), so a retry after a lost answer got 422 `IDEMPOTENCY_KEY_REUSED`; it is now left out. New audit actions `item.replayed`, `item.refused`
- [X] T008 [P] [US1] @Samer — `mobile-core` OfflineBanner, StatusPill in `packages/mobile-core/src/ui/` · deps: 001:T012 · review: Aymene
- [X] T009 [P] [US4] @Samer — Quarantined item detail screen (data, photo, reason, made by / sent by, clock offset) with fake data, opened from « À vérifier », in `apps/supervisor/app/review/quarantine/` · deps: 003:T021

---

## CP1 — Contract frozen, mock and suite green, spike confirmed

- [X] T010 @Aymene — Contract tests: `GET /v1/quarantined-items/{id}`, replay semantics of 002 endpoints (201/200/202) in `packages/contract/tests/contract/sync.contract.test.ts` · deps: T001, 002:T009 · review: Elhassane (+ all three, `packages/contract`)
- [X] T011 [P] @Aymene — Mock extension: `__mock/network?down=true`, deterministic quarantine for `0000000.000.00`, drift on a 10-min-off `sentAt`, in `packages/contract/mock/sync.ts`, registered in `packages/contract/mock/server.ts` · deps: T001, 002:T010 · review: Elhassane (+ all three, `packages/contract`)
- [X] T012 @Aymene — Spike sign-off for the 5 modules (or replacement recorded in `research.md`) · deps: T002 · review: all three · done 2026-12-31: 5 modules kept, scrypt `N = 65536` (`research.md` D-4); approved by Samer and Elhassane 2026-12-31 (reported by Aymene)

---

## CP2 — Implementation in parallel; backend conforms

### Elhassane — backend

- [X] T013 [US4] @Elhassane — `GET /v1/quarantined-items/{id}` with photo links + tests in `backend/src/quarantine/` · deps: T001, 003:T012 · done 2026-12-09, `backend/tests/integration/quarantined-items.test.ts`
- [X] T014 [US2] @Elhassane — Soak-test support: per-idempotency-key counters endpoint for tests only (disabled in production) in `backend/src/offline/test-support.ts` · deps: T007 · done 2026-12-09: `GET /v1/__test/sync-counters[?keys=…]` (received / applied per key, duplicates, missing) and `POST /v1/__test/sync-counters/reset`, only with `TEST_SUPPORT=true`; the server refuses to start with it under `NODE_ENV=production`; counts are in memory
- [X] T015 @Elhassane — Contract suite `--target=real` green; 002 suite still green unchanged · deps: T005, T006, T010, T013 · done 2026-12-09: 46 passed on `sync` + `visits` with `--target=real` (3 mock-only skipped); quarantine detail suite no longer skipped on real; added a resend-with-fresh-`sentAt` contract test

### Aymene — Suivi Visiteurs

- [X] T016 [US1] [US2] @Aymene — Offline capture path: entry/exit/call written to the queue with photo file, `capturedOffline=true`, `madeByGuardId`, in `apps/guard/app/offline/` and the 002 flows · deps: T003, T012, 002:T021, 002:T022, 002:T024 · done 2026-12-09 ahead of the T012 sign-off: unit-tested (OfflineCapture on node:sqlite, the three flows against the mock with its network switch); file storage measured on the phone by the spike; reserve: the flows are run end to end on the phone by T023. Code in `apps/guard/src/offline/capture/` (not `app/`)
- [X] T017 [US2] @Aymene — Sync engine (single flight, FIFO, backoff) triggered by NetInfo, foreground, 30 s timer; on the mock with the network switch, in `apps/guard/app/offline/sync/` · deps: T011, T016 · done 2026-12-09 on the mock with the network switch (20 tests: FIFO, single flight, backoff, 202, crash recovery); NetInfo/AppState triggers wired in `OfflineRuntime`; reserve: run on the phone by T023. Code in `apps/guard/src/offline/sync/` (not `app/`)
- [X] T018 [US2] @Aymene — Background task (best effort) using the same engine · deps: T017 · done 2026-12-30: `apps/guard/src/offline/sync/background.ts` (`offline-sync`, 15 min, same engine), unit-tested; reserve: never seen waking up by itself on the phone
- [X] T019 [US1] @Aymene — Offline sign-in with T004; re-authentication prompt on reconnection; delete verifier on `SESSION_REVOKED` / login failure online, in `apps/guard/app/offline/auth/` · deps: T004, T017 · done 2026-12-09, unit-tested against the mock (15 tests: verifier, offline sign-in, lockout, 7 days, re-authentication banner, verifier deleted on INVALID_CREDENTIALS / SESSION_REVOKED); native scrypt measured on the phone by the spike; reserve: Keystore storage of the verifier and the full flow are run on the phone by T023; the scrypt `N` is settled at T012. Code in `apps/guard/src/offline/auth/` and the session (not `app/`)
- [X] T020 [P] [US5] @Aymene — Caches (present list, vehicles, Blocs) refreshed on reconnection and every 5 min; each refresh replaces the snapshots so items deleted by the Responsable disappear (003 decision 2026-12-01); offline recognition and « déjà présent » from cache + queue, in `apps/guard/src/offline/cache/` (not `app/`: Expo Router turns every file under `app/` into a route) · deps: T003, T011 · the 002 flows are wired to `OfflineKnowledge` in T016; unit-tested on node:sqlite (expo-sqlite adapter verified by T002/T012)
- [X] T021 [US1] [US3] @Aymene — Status header (offline, pending count, oldest item age), storage checks (200 MB warn / 50 MB refuse), clock warning, warning at sign-out when items are pending (spec edge case), using T008 · deps: T008, T017 · done 2026-12-30: `OfflineStatus.tsx`, `clock.ts`, storage limits in `capture.ts`, sign-out dialog; pending count and sign-out warning seen on a Redmi Note 10S; clock warning and full phone seen in T028
- [X] T022 [US4] @Aymene — « Refusés » list from 202 answers, acknowledgement, in `apps/guard/app/offline/refused/` · deps: T017 · done 2026-12-30: `RefusedScreen.tsx`, route `app/(home)/offline/refused.tsx`; refusal and acknowledgement run on the Redmi Note 10S against the mock
- [X] T023 [US1] [US2] [US3] @Aymene — Jest tests + Maestro airplane-mode flows on the mock in `apps/guard/tests/`, `apps/guard/e2e/offline/` · deps: T019, T020, T021, T022 · done 2026-12-30: 248 Jest tests; the three `e2e/offline/` flows pass on a Redmi Note 10S on the mock; reserve: played over adb by a local runner reading the same YAML, not by Maestro, with the server cut instead of airplane mode (the phone was the computer's Internet access)
- [X] T024 [US2] [US3] @Aymene — Soak test script (100 items, app kills, reboot, interrupted sync) in `apps/guard/scripts/soak-offline.ts` · deps: T017, T014 · done 2026-12-30: `npm run soak:offline`, real backend, 100 items, 7 kills, 12 lost answers: 0 lost, 0 duplicates (3 runs); reserve: runs on Node, a process kill stands in for the reboot

### Samer — Gestion Visiteurs

- [X] T025 [US4] @Samer — Quarantine detail + resolve wired to the mock + Jest/Maestro flow · deps: T009, T011 (Jest green; Maestro run 2026-12-10 by Elhassane on emulator Pixel_8_API37: pass)

**Checkpoint CP2**: T015 green →

- [X] T026 [P] @Aymene — Guard app syncing to the real backend; rerun T023 · deps: T015, T023 · done 2026-12-30: `capture-and-sync` and `logout-pending` pass on the Redmi Note 10S on the real backend, connections cut by a relay on the computer (same runner reserve as T023); `refused` is mock-only
- [X] T027 [P] @Samer — Supervisor app on the real backend; rerun T025 · deps: T015, T025 — run on the phone 2026-12-31 on the real backend, app inside the guard development build; reserves in acceptance.md

---

## CP3 — Feature accepted

- [X] T028 [US1] [US2] [US3] [US4] [US5] @Aymene — Quickstart steps 1–5, 7, 8 on real phones; soak test on the real backend: 0 lost, 0 duplicates (SC-001, SC-002), 100 pending items synced within 1 min (SC-003); record in `specs/005-offline-sync/acceptance.md` · deps: T024, T026 · review: all three · done 2026-12-30: steps 1–5, 7, 8 and the soak test pass (`acceptance.md`); review by all three pending
- [X] T029 [US4] @Samer — Quickstart step 6 (Responsable side: detail and resolve) · deps: T027, T028 · review: all three — run on the phone 2026-12-31 on the real backend, app inside the guard development build; reserves in acceptance.md
- [X] T030 @Elhassane — Merge to `main`, tag the contract version (merge order) · deps: T015, T028, T029 · review: all three — checks in acceptance.md; merged 2026-12-31 (pull request #73), tag `v1.1.0` on the contract's freeze commit; approved by Samer and Elhassane 2026-12-31 (reported by Aymene)

---

## Dependencies & Execution Order

- Needs from 002: entry/exit/calls services (002:T013, T015, T017) and guard flows (002:T021, T022, T024); from 003: review items (003:T002), photo links (003:T012), « À vérifier » (003:T021); contract batch 1 (002:T001), 002's mock (002:T010).
- Aymene's spike T002 and queue T003/T004 can start right after 001:T008 — well before the freeze.
- Critical chain: 002:T001 → T001 (batch 2) → T010 (Aymene) → T015 → T026 → T028 → T029 → T030, with Aymene's chain T002 → T003 → T016 → T017 → T019/T022 → T023 → T026 running alongside.

## Task count

| Owner | Tasks |
|---|---|
| Elhassane | 8 |
| Aymene | 17 |
| Samer | 5 |
| **Total** | **30** |
