---
description: "Tasks for feature 001 — Authentication & RBAC"
---

# Tasks: Authentication & Role-Based Access

**Input**: `specs/001-auth-rbac/` — plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md

**Tests**: included — the constitution (Principle VIII) and the plan require backend rule tests,
the contract suite on mock and real backend, app tests and the quickstart acceptance.

**Organization**: grouped by checkpoint (before freeze → CP1 → CP2 → CP3), as required for
contract-first parallel work. `[USn]` = user story of spec 001: US1 Gardien sign-in, US2 role
separation, US3 Responsable sign-in, US4 lockout, US5 session end.

## Format

`- [ ] T### [P?] [USn?] @Owner — description in path · deps: … · review: …`

- **Owner**: Elhassane (`backend/`), Aymene (`apps/guard/`), Samer (`apps/supervisor/`,
  `packages/mobile-core/`). Nobody edits another owner's folder.
- **review**: only stated when another person must approve: `packages/contract/`, CI, `.github/`
  and root files → all three; `packages/mobile-core/` → Aymene.
- **deps**: task IDs of this feature (`T005`) or of an earlier feature (`001:T005`).
- **Numbering exception**: T001 is the contract freeze by team rule; in 001 it can only happen
  after the bootstrap T002.

---

## Task 1 — Contract freeze

- [X] T001 @Elhassane — Transcribe `contracts/auth.openapi.yaml` and `contracts/rbac-and-errors.md` into `packages/contract/src/{auth,errors,permissions,client,index}.ts` (Zod schemas, error codes, permission table, typed fetch client sending `X-User-Interaction` when asked), generate `packages/contract/openapi.json`, add the CI check comparing it with the spec YAML; open the PR after the freeze session · deps: T002 · review: all three (merge = freeze, contract 1.0.0)

## Before freeze (independent of the contract)

**Purpose**: everything that can start on day one, right after the bootstrap.

- [X] T002 @Elhassane — Bootstrap the monorepo: root `package.json` (npm workspaces: `backend`, `apps/*`, `packages/*`), `tsconfig.base.json` with `"strict": true`, ESLint + Prettier config, empty `backend/` and `packages/contract/`, `.github/CODEOWNERS` (policy of plan.md, real GitHub usernames), `.github/workflows/ci.yml` (install, typecheck, lint, test) · deps: — · review: all three
- [X] T003 [P] @Elhassane — Docker Compose PostgreSQL 17 in `docker-compose.yml`; Drizzle + drizzle-kit setup in `backend/src/db/` · deps: T002 · review: all three (root file)
- [X] T004 @Elhassane — Migrations for `guards`, `supervisor`, `sessions`, `guard_login_attempts`, `supervisor_login_throttle`, `audit_log` with append-only trigger, per data-model.md, in `backend/src/db/schema.ts` and `backend/src/db/migrations/` · deps: T003
- [X] T005 [P] @Elhassane — Argon2id hashing with a fixed dummy hash for unknown identifiers (R-1, R-6) in `backend/src/auth/hashing.ts`; random token generation and SHA-256 hashing in `backend/src/auth/tokens.ts`, with unit tests in `backend/tests/unit/` · deps: T002
- [X] T006 [P] @Elhassane — Audit writer (never passwords or tokens) in `backend/src/audit/audit.ts` + unit test · deps: T004
- [X] T007 @Elhassane — Seed script with the quickstart accounts (`g01`, `g02` at 4 failures, `glocked`, supervisor) in `backend/src/db/seed.ts` · deps: T004, T005
- [X] T008 [P] @Aymene — Scaffold Expo app (development build, TypeScript strict extending the base, React Navigation, `--api=mock|real` config) in `apps/guard/` · deps: T002
- [X] T009 [P] @Samer — Scaffold Expo app (same setup) in `apps/supervisor/` · deps: T002
- [X] T010 @Samer — Create `packages/mobile-core/` with theme (light/dark, large touch targets ≥ 48 dp) in `packages/mobile-core/src/theme/` · deps: T002 · review: Aymene
- [X] T011 [P] @Samer — i18n: French default, Arabic RTL-ready, placeholder error-code → message map in `packages/mobile-core/src/i18n/` · deps: T010 · review: Aymene
- [X] T012 [P] @Samer — UI primitives Button, TextField, PasswordField, ErrorBanner, LogoutButton in `packages/mobile-core/src/ui/` · deps: T010 · review: Aymene
- [X] T013 [P] @Samer — Session store: `expo-secure-store` token, `deviceId` (UUID on first launch), API base URL from `--api`, global 401 handler hook in `packages/mobile-core/src/session/` · deps: T010 · review: Aymene
- [X] T014 [P] [US5] @Samer — Idle timer driven by user touches in `packages/mobile-core/src/idle/` · deps: T010 · review: Aymene
- [X] T015 [P] [US1] @Aymene — Login screen layout (identifier, password, large button, no API yet) in `apps/guard/app/login/` · deps: T008, T012
- [X] T016 [P] [US5] @Aymene — Home with large Entrée / Sortie placeholders and a header with LogoutButton on every screen in `apps/guard/app/(home)/` · deps: T008, T012
- [X] T017 [P] [US3] @Samer — Login screen layout (password only) and Dashboard placeholder in `apps/supervisor/app/login/` and `apps/supervisor/app/(home)/` · deps: T009, T012

> Aymene's camera/OCR spike, listed as day-one work in plan 001, is tracked as **002:T005**.

**Checkpoint**: bootstrap merged; apps and `mobile-core` scaffolded; database schema ready.

---

## CP1 — Contract frozen, mock and contract suite green

- [X] T018 @Elhassane — Contract test suite for the 4 endpoints (schemas, identical `INVALID_CREDENTIALS` for the 3 failure cases, `ACCOUNT_TEMPORARILY_LOCKED` after 5 failures, `LOGIN_THROTTLED` + `Retry-After`, `SESSION_EXPIRED`/`SESSION_REVOKED`, logout) runnable with `--target=mock|real` in `packages/contract/tests/contract/auth.contract.test.ts` · deps: T001 · review: all three
- [X] T019 [P] @Elhassane — Stateful mock with the quickstart scenarios (`g01`, `g02`, `glocked`, supervisor idle 60 s, `POST /v1/__mock/revoke`) in `packages/contract/mock/` · deps: T001 · review: all three
- [X] T020 @Elhassane — CI job running the suite against the mock on every PR in `.github/workflows/ci.yml` · deps: T018, T019 · review: all three

**Checkpoint CP1**: contract 1.0.0 merged; `npm run test:contract -- --target=mock` green → both apps develop against the mock.

---

## CP2 — Implementation in parallel; backend conforms

### Elhassane — backend

- [X] T021 @Elhassane — Fastify app with Zod type provider, RFC 9457 error handler, `config.ts` (timeouts and lockout values from env, data-model.md) in `backend/src/app.ts`, `backend/src/config.ts` · deps: T001, T002
- [X] T022 [US2] @Elhassane — Deny-by-default RBAC `preHandler` built from `permissions.ts`; startup fails if a route has no row, in `backend/src/rbac/` · deps: T021
- [X] T023 [P] [US1] [US4] @Elhassane — Integration tests first (failing): generic error for 3 cases, equal timing order of magnitude, lock on 5th failure, correct password refused while locked, unlock after `GUARD_LOCKOUT_MINUTES`, reset on success, 10 parallel wrong attempts never exceed the threshold, in `backend/tests/integration/guard-login.test.ts` · deps: T004, T007
- [X] T024 [US1] [US4] @Elhassane — `POST /v1/auth/guard/login` with atomic lockout counter keyed by normalized identifier (R-4) in `backend/src/auth/guard-login.ts` · deps: T005, T006, T022, T023
- [X] T025 [P] [US3] @Elhassane — Tests first: growing delay after 3 failures, `Retry-After`, other source unaffected (SC-010), never locked, in `backend/tests/integration/supervisor-login.test.ts` · deps: T004, T007
- [X] T026 [US3] @Elhassane — `POST /v1/auth/supervisor/login` with per (IP, deviceId) throttle (R-5) in `backend/src/auth/supervisor-login.ts` · deps: T005, T006, T022, T025
- [X] T027 [P] [US5] @Elhassane — Tests first: absolute expiry, supervisor idle 15 min, only `X-User-Interaction` requests refresh activity, logout ends the session, revocation function ends a guard's sessions, in `backend/tests/integration/sessions.test.ts` · deps: T004, T007
- [X] T028 [US5] @Elhassane — Session validation hook, `GET /v1/auth/session`, `POST /v1/auth/logout`, `revokeGuardSessions(guardId, reason)` for 004, in `backend/src/auth/sessions.ts` · deps: T021, T027
- [X] T029 [US2] @Elhassane — Generated RBAC test: every supervisor-only route × guard token → 403 `FORBIDDEN_ROLE`, no data change; every route has a permission row, in `backend/tests/rbac/rbac.test.ts` · deps: T022, T028
- [X] T030 @Elhassane — Audit of all FR-015 events + test that no row contains a password or token in `backend/tests/integration/audit.test.ts` · deps: T024, T026, T028
- [X] T031 @Elhassane — Run the contract suite against the real backend in CI (`--target=real`, PostgreSQL service) in `.github/workflows/ci.yml` · deps: T018, T024, T026, T028 · review: all three

### Aymene — Suivi Visiteurs

- [X] T032 [US1] [US4] @Aymene — Wire login to the typed client against the mock; map `INVALID_CREDENTIALS`, `ACCOUNT_TEMPORARILY_LOCKED`, network unreachable to French messages, in `apps/guard/app/login/` · deps: T001, T013, T015, T019
- [X] T033 [US5] @Aymene — Logout from every screen; on `SESSION_EXPIRED`/`SESSION_REVOKED` return to login without recording anything, in `apps/guard/app/(home)/` and `apps/guard/app/_layout.tsx` · deps: T016, T032
- [X] T034 [P] [US1] @Aymene — Jest + RNTL tests for login and error mapping in `apps/guard/tests/` · deps: T032
- [X] T035 [US1] [US4] [US5] @Aymene — Maestro flows on the mock: login, lockout (`g02`), `logout-everywhere`, revoked session, in `apps/guard/e2e/` · deps: T033

### Samer — Gestion Visiteurs and mobile-core

- [X] T036 @Samer — Final error-code → French message map from `errors.ts` in `packages/mobile-core/src/i18n/errors.ts` · deps: T001, T011 · review: Aymene
- [X] T037 [US3] @Samer — Wire supervisor login; map `INVALID_CREDENTIALS`, `LOGIN_THROTTLED` (countdown) and network unreachable (spec edge case) to French messages, in `apps/supervisor/app/login/` · deps: T001, T013, T017, T019, T036
- [X] T038 [US5] @Samer — Manual logout; idle logout using `idleTimeoutSeconds` + `mobile-core` idle timer; send `X-User-Interaction` only on user actions, in `apps/supervisor/app/(home)/` · deps: T014, T037
- [X] T039 [P] [US3] @Samer — Jest + RNTL tests in `apps/supervisor/tests/` · deps: T037
- [X] T040 [US3] [US5] @Samer — Maestro flows on the mock: login, throttle, idle logout (60 s mock), in `apps/supervisor/e2e/` · deps: T038

**Checkpoint CP2**: T031 green (`--target=real` for all 4 endpoints) →

- [X] T041 [P] @Aymene — Switch to `--api=real`; run T035 flows against the real backend · deps: T031, T035
- [X] T042 [P] @Samer — Switch to `--api=real`; run T040 flows against the real backend · deps: T031, T040 — run on the phone 2026-12-31 on the real backend, app inside the guard development build; reserves in acceptance.md

---

## CP3 — Feature accepted (quickstart on real phones, real backend)

- [X] T043 [P] [US1] [US4] [US5] @Aymene — Quickstart manual steps 1, 2, 3, 6, 8 on a real Android phone; record results in `specs/001-auth-rbac/acceptance.md` · deps: T041 · review: all three
- [X] T044 [P] [US3] [US5] @Samer — Quickstart steps 4, 5 (SC-010, SC-006) on real phones; record in `specs/001-auth-rbac/acceptance.md` · deps: T042 · review: all three — run on the phone 2026-12-31 on the real backend, app inside the guard development build; reserves in acceptance.md
- [X] T045 [US2] @Elhassane — Quickstart steps 7, 9 (RBAC test output, `audit_log` check); merge `001-auth-rbac` to `main`, tag contract `v1.0.0` · deps: T029, T030, T043, T044 · review: all three — checks in acceptance.md; merged 2026-12-31 (pull request #73), tag `v1.0.0` on the contract's freeze commit; approved by Samer and Elhassane 2026-12-31 (reported by Aymene)

---

## Dependencies & Execution Order

- **T002 → everything**. T001 (freeze) needs T002; all CP1/CP2 work needs T001.
- Before-freeze tasks run in parallel across the three tracks.
- **Within backend**: tests (T023, T025, T027) before their routes (T024, T026, T028).
- **Apps** depend on the mock (T019), not on the backend, until T041/T042.
- Critical chain: T002 → T001 → T018 → (T021 → T022 → T024/T026/T028) → T031 → T041/T042 → T043/T044 → T045.

### Parallel example (after T001)

```text
Elhassane: T023, T025, T027 (tests) then T024, T026, T028
Aymene:    T032 → T033 → T035
Samer:     T036 → T037 → T038 → T040
```

## Implementation Strategy

MVP = US1 + US2 (guard sign-in with role separation): T001–T024, T029, T032–T035. US3–US5 complete
the CDC requirements before CP3.

## Task count

| Owner | Tasks |
|---|---|
| Elhassane | 22 |
| Aymene | 9 |
| Samer | 14 |
| **Total** | **45** |
