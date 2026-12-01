# Implementation Plan: Authentication & Role-Based Access

**Branch**: `001-auth-rbac` | **Date**: 2026-12-01 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/001-auth-rbac/spec.md`

## Summary

Gardien sign-in to Suivi Visiteurs (identifier + password, lockout after 5 failures for 15 min),
Responsable sign-in to Gestion Visiteurs (password, 15-min inactivity logout, growing delay instead
of lockout), strict deny-by-default RBAC between the two roles, server-side sessions that end on
logout, expiry, inactivity or password change, and an append-only audit log.

Technical approach: a Fastify 5 backend validates every request and response with the Zod schemas of
a shared `packages/contract`, from which the OpenAPI document is generated. PostgreSQL 17 stores
accounts, opaque session tokens (hashed), lockout counters and the audit log. Two Expo/React Native
apps share `packages/mobile-core` (theme, i18n, session store). Because this is the first plan, it
also settles the project-wide decisions PWD-1…PWD-6 in [research.md](research.md), which later plans
reuse.

Work is organised as **contract first, then three parallel tracks** (see Parallel Development).

## Technical Context

**Language/Version**: TypeScript (strict, constitution [DECISION]) everywhere; Node.js 24 LTS for
the backend and tooling.

**Primary Dependencies**: backend — Fastify 5, `fastify-type-provider-zod`, Zod, Drizzle ORM +
drizzle-kit, `argon2`, `@fastify/swagger`. Apps — React Native via Expo (development builds),
`expo-secure-store`, React Navigation. Shared — Zod (contract). All justified in research.md;
versions pinned in lockfiles at bootstrap.

**Storage**: PostgreSQL 17 (research PWD-2). On the phone: session token and device id in secure
storage only. Photo storage and offline storage: decided in plans 002 and 005.

**Testing**: Vitest (backend, contract suite), Jest + React Native Testing Library (apps), Maestro
(Android end-to-end), contract suite run against the mock and the real backend (PWD-6).

**Target Platform**: Android phones (CDC §10), Linux server in Docker behind an HTTPS reverse proxy.

**Project Type**: mobile + API — two Android apps and one backend in a monorepo.

**Performance Goals**: sign-in in < 15 s end-to-end including typing (SC-001); server login response
≤ 1 s at p95 including Argon2 (leaves headroom within the 2 s target [DECISION]).

**Constraints**: HTTPS only; tokens never logged; identical credential-failure responses in content
and timing (R-6); configurable timeouts without an app release (FR-008); French UI, dark mode,
one-hand use (FR-019).

**Scale/Scope**: ≤ 10 active guards, 1 Responsable, a few devices; 4 endpoints in this feature.

No NEEDS CLARIFICATION remain: all were resolved in research.md.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle / rule | Status | How |
|---|---|---|
| I. Two distinct Android apps, one central backend, no direct DB access | ✅ | `apps/guard`, `apps/supervisor`, `backend`; apps only call the API |
| II. Business rules / domain integrity | ✅ n/a in 001 | PostgreSQL chosen for the partial unique index of 002 (PWD-2) |
| III. Two roles, strictly separated; guard id+password, generic error, lockout, logout everywhere; supervisor password, inactivity logout | ✅ | R-2…R-8; contract permission table; separate login endpoints |
| III. Hashed passwords, HTTPS, expiring sessions [CDC] | ✅ | Argon2id (R-1), reverse proxy TLS, R-2 |
| III. [REC] server-side authorization, slow hash, revoke sessions on password change | ✅ | R-8, R-1, sessions table `end_reason = password_changed` |
| IV. Every action logged (who, what, when); append-only [REC] | ✅ | `audit_log` with DB trigger (R-9) |
| V. Offline | ✅ n/a | out of scope; contract keeps `deviceId` for 005 |
| VI. Documented API, both apps through the same API, HTTPS; [REC] OpenAPI, stable error codes, contract tests | ✅ | generated OpenAPI 3.1, RFC 9457 + codes, contract suite on mock and backend |
| VII. French, dark mode, large controls, one hand | ✅ | `packages/mobile-core` theme + i18n; login screens built on it |
| VIII. Acceptance mapped to CDC §9 | ✅ | criterion 7 → SC-002 (generated RBAC test); criterion 6 → SC-005 |
| Technology [DECISION]: React Native Android, TS strict, Node.js backend, shared contract types | ✅ | Expo/RN, `tsconfig.base.json` strict, Fastify on Node 24, `packages/contract` |
| Open decisions compared on ≥ 2 options with C1–C7 | ✅ | research PWD-1…PWD-4 (plus PWD-5, PWD-6) |
| Native modules checked for Android/maintenance | ✅ | only `expo-secure-store` in 001 (maintained by Expo, Android Keystore) |
| Dependencies justified and minimal | ✅ | each one listed with its reason in research.md |
| Ownership: owner per area, contract agreed by all three before dependent work | ✅ | CODEOWNERS policy, contract freeze = task 1 |

**Post-design re-check (after Phase 1)**: ✅ unchanged. The design added no unjustified complexity.
Two choices go beyond the minimum and are justified in research.md: a custom stateful mock
(PWD-6: Prism cannot simulate lockout/revocation) and a `packages/mobile-core` package (PWD-4:
required by the constitution, a single home for shared mobile code).

## Project Structure

### Documentation (this feature)

```text
specs/001-auth-rbac/
├── plan.md              # This file
├── research.md          # Phase 0: project-wide decisions PWD-1..6 + auth decisions R-1..10
├── data-model.md        # Phase 1
├── quickstart.md        # Phase 1
├── contracts/
│   ├── auth.openapi.yaml       # frozen in task 1
│   └── rbac-and-errors.md      # permission table, error catalogue, audit events
└── tasks.md             # Phase 2 (/speckit-tasks)
```

### Source Code (repository root)

```text
package.json                 # npm workspaces; scripts: lint, typecheck, test, test:contract, mock
tsconfig.base.json           # "strict": true — extended by every package
.github/CODEOWNERS           # ownership policy below
.github/workflows/ci.yml     # typecheck, lint, unit tests, contract suite (mock + real)
docker-compose.yml           # postgres (+ api, proxy later)

packages/contract/           # OWNERS: all three
├── src/
│   ├── auth.ts              # Zod schemas: login requests/responses, SessionInfo
│   ├── errors.ts            # Problem schema + error codes
│   ├── permissions.ts       # route → allowed roles (deny by default)
│   ├── client.ts            # typed fetch client (used by both apps and the contract suite)
│   └── index.ts
├── openapi.json             # generated, committed, diffed in CI against specs/.../auth.openapi.yaml
├── mock/                    # stateful mock server + seeded scenarios
└── tests/                   # contract suite, runs with --target=mock|real

backend/                     # OWNER: Elhassane
├── src/
│   ├── app.ts               # Fastify instance, Zod type provider, error handler (problem+json)
│   ├── config.ts            # env: timeouts, lockout values
│   ├── db/                  # Drizzle schema, migrations, seed
│   ├── auth/                # hashing, sessions, guard lockout, supervisor throttle, routes
│   ├── rbac/                # preHandler built from contract permissions
│   └── audit/               # audit_log writer
└── tests/
    ├── unit/
    ├── integration/         # against PostgreSQL in Docker
    └── rbac/                # generated: every supervisor-only route × guard token → 403

packages/mobile-core/        # OWNER: Samer · required reviewer: Aymene
├── src/
│   ├── theme/               # light/dark, large touch targets
│   ├── i18n/                # fr (default), ar (optional, RTL-ready); error code → message map
│   ├── ui/                  # Button, TextField, PasswordField, ErrorBanner, LogoutButton
│   ├── session/             # secure token store, deviceId, API base URL (mock|real), 401 handling
│   └── idle/                # idle timer (used by the supervisor app)
└── tests/

apps/guard/                  # OWNER: Aymene — Suivi Visiteurs (Expo)
├── app/                     # screens: Login, Home (Entrée / Sortie placeholders), header with logout
└── tests/ , e2e/            # Jest + Maestro flows

apps/supervisor/             # OWNER: Samer — Gestion Visiteurs (Expo)
├── app/                     # screens: Login, Dashboard placeholder, logout, idle logout
└── tests/ , e2e/
```

**Structure Decision**: npm-workspaces monorepo with one folder per owner and two shared packages
(research PWD-4). `packages/contract` is platform-neutral and imported by all three;
`packages/mobile-core` is imported by the two apps only.

## Parallel Development

### Ownership and CODEOWNERS policy

```text
# .github/CODEOWNERS — GitHub usernames to fill in at bootstrap
/backend/                @<elhassane>
/apps/guard/             @<aymene>
/apps/supervisor/        @<samer>
/packages/mobile-core/   @<samer> @<aymene>
/packages/contract/      @<elhassane> @<aymene> @<samer>
/specs/  /.specify/      @<elhassane> @<aymene> @<samer>
/.github/  /package.json  /tsconfig.base.json  @<elhassane> @<aymene> @<samer>
```

Branch protection on the feature branch and `main`: pull request required, approval by **every**
listed code owner (so a contract change needs all three, constitution). Short-lived personal
branches merged into `001-auth-rbac`; nobody edits another owner's folder (constitution).

### Step 0 — Bootstrap (Elhassane, ~half a day, before anything else)

Root `package.json` with workspaces, `tsconfig.base.json` (strict), lint/format config, empty
packages, CI skeleton, CODEOWNERS. Everyone else starts their day-one work right after it is merged.

### Step 1 — Contract freeze (all three, one session of a few hours)

Review [contracts/auth.openapi.yaml](contracts/auth.openapi.yaml) and
[contracts/rbac-and-errors.md](contracts/rbac-and-errors.md), agree, then Elhassane transcribes them
into `packages/contract` (Zod, permissions, errors, typed client) and starts the stateful mock.
**Freeze = PR merged with the three approvals.** Any later change goes through the same review.

### Day-one work (independent of the contract)

| Elhassane (backend) | Aymene (Suivi Visiteurs) | Samer (Gestion Visiteurs + mobile-core) |
|---|---|---|
| Bootstrap (step 0), CI pipeline | Expo app scaffold `apps/guard`, navigation | Expo app scaffold `apps/supervisor`, navigation |
| Docker Compose PostgreSQL, Drizzle setup, migrations for `guards`, `supervisor`, `sessions`, `guard_login_attempts`, `supervisor_login_throttle`, `audit_log` | Login screen layout (identifier, password, big button) on `mobile-core` UI | `mobile-core`: theme light/dark, large controls, FR i18n (+ AR RTL readiness) |
| Argon2id hashing, token generation and hashing, audit writer | Home screen with large Entrée / Sortie buttons (placeholders), logout on every screen | `mobile-core`: secure token store, deviceId, idle timer |
| Seed script with the quickstart accounts | Camera/OCR spike for plan 002 (on-device vs server) | Login screen layout, dashboard placeholder |

### Contract-dependent work (after step 1, in parallel)

| Elhassane | Aymene | Samer |
|---|---|---|
| Routes from the contract; lockout, throttle, sessions, revocation, idle check, RBAC preHandler, error handler | Wire guard login, logout, session check and error mapping to the typed client **against the mock** | Wire supervisor login, logout, idle logout, throttle message **against the mock** |
| Backend tests + generated RBAC test; contract suite `--target=real` | Jest tests + Maestro flows on the mock | Jest tests + Maestro flows on the mock |

### Integration checkpoints

| Checkpoint | Condition | Then |
|---|---|---|
| **CP1** Contract frozen | contract PR merged; `test:contract --target=mock` green | both apps develop against the mock |
| **CP2** Backend conforms | `test:contract --target=real` green in CI for all 4 endpoints | apps switch `--api=real` (config only, no code change) |
| **CP3** Feature accepted | quickstart manual validation 1–9 passes on real phones against the real backend | 001 merged to `main`; contract v1.0.0 tagged |

If CP2 slips, the mobile tracks are not blocked: they keep working on the mock and on day-one items
for 002/004.

## Complexity Tracking

No constitution violations. Nothing to justify.
