---
description: "Tasks for feature 004 — Account administration & Bloc contacts"
---

# Tasks: Account Administration & Bloc Contacts

**Input**: `specs/004-account-admin-contacts/` — plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md

**Tests**: included (limit concurrency, restricted-session matrix, policy, contract suite, Maestro,
quickstart).

**Organization**: by checkpoint. `[USn]` = spec 004: US1 change a guard's password, US2 Bloc
numbers, US3 early unlock, US4 Responsable's own password, US5 create/deactivate guards.

## Format

Same as [001 tasks](../001-auth-rbac/tasks.md).

---

## Task 1 — Contract freeze

- [X] T001 @Elhassane — **Batch 2** (with 003:T001, 005:T001) — Freeze `contracts/admin.openapi.yaml` + `contracts/changes.md`; add `packages/contract/src/{admin,password}.ts` (`passwordPolicy`), `allowedWhenRestricted` column in `permissions.ts`, new error codes → next contract minor version (merge order) · deps: 002:T001 · review: all three

## Before freeze

- [X] T002 [P] [US5] @Elhassane — Migration: `guards.deactivated_at`, identifier CHECK, `sessions.restricted`, phone CHECK, trigger `guards_active_limit` with advisory lock; concurrency test (5 parallel creations at 8 active → exactly 2) in `backend/src/db/`, `backend/tests/integration/guard-limit.test.ts` · deps: 001:T004, 002:T002
- [X] T003 [P] @Elhassane — CLI `admin:reset-supervisor-password` (hidden input, policy, hash, end supervisor sessions, audit `system`) in `backend/src/cli/`; procedure in `docs/operations/reset-responsable-password.md` · deps: 001:T005, 001:T028 · review: all three (docs) · done 2026-12-09: also sets the first password at installation; refuses to run without a terminal (no password through a pipe or an argument); audit details `installation`, `endedSessions` (the audit refuses keys naming a password); 10 tests in `backend/tests/integration/reset-supervisor-password.test.ts`. The interactive prompt itself was not typed through by hand here; the procedure assumes a compose service named `api` (research D-4), to match when the server compose file is written
- [X] T004 [P] [US4] @Samer — `mobile-core` PasswordChangeForm + PasswordRulesHint (temporary local rule copy) in `packages/mobile-core/src/ui/` · deps: 001:T012 · review: Aymene
- [X] T005 [P] [US1] [US2] [US3] [US5] @Samer — Admin screens with fake data: guards list/detail and actions, contacts list/edit, in `apps/supervisor/app/admin/` · deps: 001:T009, 001:T012
- [X] T006 [P] @Aymene — First-login screen layout using PasswordChangeForm (fake API) in `apps/guard/app/first-login/` · deps: T004, 001:T008
- [X] T007 @Aymene — Route to first-login on `mustChangePassword` or `403 PASSWORD_CHANGE_REQUIRED` in `apps/guard/app/_layout.tsx` · deps: T006, 001:T033

---

## CP1 — Contract frozen, mock and suite green

- [X] T008 @Samer — Contract tests for the 8 endpoints + restricted-session behaviour in `packages/contract/tests/contract/admin.contract.test.ts` · deps: T001, 001:T018 · review: Elhassane (+ all three, `packages/contract`)
- [X] T009 [P] @Samer — Mock extension: `g01`–`g09`, `gnew` (`Initial01`), 10-active limit, restricted sessions, Bloc 07 without representative, in `packages/contract/mock/admin.ts`, registered in `packages/contract/mock/server.ts` · deps: T001, 002:T010 · review: Elhassane (+ all three, `packages/contract`)
- [X] T010 @Samer — Replace the local rule copy with `passwordPolicy` from the contract in `packages/mobile-core/src/ui/` · deps: T001, T004 · review: Aymene

**Checkpoint CP1**: T008 green on the mock.

---

## CP2 — Implementation in parallel; backend conforms

### Elhassane — backend

- [X] T011 [US4] @Elhassane — Restricted session at login, `POST /v1/auth/password` (guard while restricted, supervisor always; other sessions ended), route × restricted matrix test, in `backend/src/auth/password.ts`, `backend/tests/integration/restricted.test.ts` · deps: T001, T002, 001:T024, 001:T028
- [X] T012 [US1] @Elhassane — `PUT /v1/guards/{id}/password` (must-change, lock cleared, sessions revoked) + tests in `backend/src/admin/guards.ts` · deps: T001, T002, 001:T028
- [X] T013 [US3] @Elhassane — `GET /v1/guards` with lock state + `POST /v1/guards/{id}/unlock` + tests · deps: T001, T002, 001:T024
- [X] T014 [US5] @Elhassane — `POST /v1/guards` (identifier 1–32 of letters, digits, `.` `_` `-`, [DECISION 2026-12-01]), deactivate (sessions ended), reactivate, `ACTIVE_GUARD_LIMIT`/`IDENTIFIER_TAKEN` mapping + tests · deps: T001, T002, T012
- [X] T015 [US2] @Elhassane — `PATCH /v1/blocs/{number}` with phone normalization + tests in `backend/src/admin/blocs.ts` · deps: T001, 002:T017
- [X] T016 @Elhassane — Audit of all admin actions; test that no entry contains a password or phone value · deps: T011, T012, T013, T014, T015
- [X] T017 @Elhassane — Contract suite `--target=real` green; RBAC test covers rows and `allowedWhenRestricted` · deps: T008, T011, T012, T013, T014, T015

### Aymene — Suivi Visiteurs

- [X] T018 [US5] @Aymene — First-login flow on the mock with `gnew` + Jest + Maestro `first-login` in `apps/guard/` · deps: T007, T009, T010
- [X] T019 [US2] @Aymene — Maestro check: after a number change on the mock, the call screen dials the new number, in `apps/guard/e2e/` · deps: T009, 002:T024

### Samer — Gestion Visiteurs

- [X] T020 [US1] [US3] [US5] @Samer — Guards admin wired to the mock: list with active count/limit and lock state, create, reset, deactivate (warning on last active guard), reactivate, unlock, in `apps/supervisor/app/admin/guards/` · deps: T005, T009, T010
- [X] T021 [US2] @Samer — Contacts wired to the mock, Bloc without representative shown, in `apps/supervisor/app/admin/blocs/` · deps: T005, T009
- [X] T022 [US4] @Samer — Own password change in `apps/supervisor/app/admin/account/` · deps: T009, T010
- [X] T023 @Samer — Jest + Maestro `admin` flows on the mock · deps: T020, T021, T022 (Jest green; Maestro run 2026-12-10 by Elhassane on emulator Pixel_8_API37: pass)

**Checkpoint CP2**: T017 green →

- [X] T024 [P] @Aymene — Guard app on `--api=real`; rerun T018, T019 · deps: T017, T018, T019
- [X] T025 [P] @Samer — Supervisor app on `--api=real`; rerun T023 · deps: T017, T023 · done 2026-12-10: admin.yaml passed on the real backend (Elhassane, emulator)

---

## CP3 — Feature accepted

- [X] T026 [P] [US1] [US2] [US5] @Aymene — Quickstart steps 1, 2, 5 on the guard phone (guard side of §9-6) · deps: T024 · review: all three · done 2026-12-08: Redmi Note 10S, real backend: (1) reset → « Session terminée », old password refused, new one forces a change; (2) Bloc 05 number change → call screen and dialer show the new number, call recorded; (5) deactivation → « Session terminée », generic login refusal, past visit still shows g01. Review pending (all three)
- [X] T027 [P] [US1] [US2] [US3] [US4] [US5] @Samer — Quickstart steps 1–6 and 8 on the supervisor phone; record in `specs/004-account-admin-contacts/acceptance.md` · deps: T025 · review: all three — run on the phone 2026-12-31 on the real backend, app inside the guard development build; reserves in acceptance.md
- [X] T028 @Elhassane — Quickstart step 7: run the CLI procedure on the server; merge to `main`, tag the contract version (merge order) · deps: T003, T016, T026, T027 · review: all three — checks in acceptance.md; merged 2026-12-31 (pull request #73), tag `v1.1.0` on the contract's freeze commit; approved by Samer and Elhassane 2026-12-31 (reported by Aymene); server check run on the PC only, to repeat on the hosted server

---

## Dependencies & Execution Order

- Needs from 001: sessions + revocation (001:T028), guard login (001:T024), app scaffolds; from 002: `blocs` table (002:T002) and `GET /blocs` (002:T017), call screen (002:T024); contract batch 1 (002:T001), 002's mock (002:T010).
- Critical chain: 002:T001 → T001 (batch 2) → T008 (Samer) → T012 → T014 → T017 → T025 → T027 → T028.

## Task count

| Owner | Tasks |
|---|---|
| Elhassane | 11 |
| Aymene | 6 |
| Samer | 11 |
| **Total** | **28** |
