# Research: 001 Authentication & RBAC

**Date**: 2026-12-01 · **Plan**: [plan.md](plan.md) · **Spec**: [spec.md](spec.md)

This document has two parts:

- **Part A — Project-wide decisions (PWD-1 … PWD-6).** Settled here because 001 is the first plan.
  Later plans MUST reuse them; changing one requires an update of this file, announced to all three
  developers, and a check of every plan that depends on it.
- **Part B — Decisions specific to authentication and RBAC (R-1 … R-10).**

Evaluation criteria for open decisions (constitution, Technology Decisions): **C1** relational
integrity & transactional safety · **C2** auth/RBAC maturity · **C3** photo handling · **C4**
performance (CDC §7 "en quelques secondes", team target 2 s [DECISION]) · **C5** compatibility with
TypeScript strict · **C6** team familiarity · **C7** deployment simplicity.

Rating scale used in the tables: ++ strong · + good · 0 neutral · − weak.

Left to later plans, as instructed: OCR approach and photo storage (plan 002), mobile offline
storage (plan 005).

---

## Part A — Project-wide decisions

### PWD-1 Backend framework → **Fastify 5 + Zod type provider**

| Criterion | NestJS 11 | Fastify 5 (+ `fastify-type-provider-zod`) | Express 5 |
|---|---|---|---|
| C1 integrity | 0 (ORM-dependent) | 0 (ORM-dependent) | 0 |
| C2 auth/RBAC | ++ Guards, decorators, Passport | + `preHandler` hooks; RBAC for 2 roles is ~30 lines | 0 middleware only |
| C3 photos | + Multer (or Fastify adapter) | ++ `@fastify/multipart`, streaming | + Multer |
| C4 performance | + | ++ | 0 |
| C5 TS strict | + but DTO classes duplicate contract types | ++ route types inferred from the shared Zod schemas | 0 manual typing |
| C6 familiarity | − steep (modules, DI, decorators) | + plain functions and plugins | ++ most known |
| C7 deployment | + | + | + |
| Contract-first fit | − OpenAPI generated from decorators: a 2nd source of truth | ++ request **and response** validated by the same schemas the apps import | − no built-in validation |

**Decision**: Fastify 5 with the Zod type provider. **Rationale**: the decisive factor is the
contract: with Fastify, the schemas in `packages/contract` are used directly to validate requests,
serialize responses and generate OpenAPI, so the backend cannot drift from what the apps were built
against. NestJS's main advantage (Guards/RBAC) matters little with exactly two roles.
**Reversal condition**: if the team already masters NestJS and not Fastify, NestJS + `nestjs-zod`
is acceptable; decide before T001 and update this entry.

**Implementation note (2026-12-02, 001:T021)**: requests and responses are validated with the
contract's Zod schemas directly in the route handlers (`backend/src/http/validate.ts`), the same
way the mock does, instead of through `fastify-type-provider-zod`. The goal is unchanged — the
backend cannot accept or send anything the contract does not allow — but version 7 of that
package requires `@fastify/swagger` and `openapi-types` as mandatory peers, two dependencies we
would not use (constitution: minimal dependencies).

### PWD-2 Database engine → **PostgreSQL 17**, accessed with **Drizzle ORM**

| Criterion | PostgreSQL 17 | MySQL 8 / MariaDB | SQLite |
|---|---|---|---|
| C1 integrity | ++ partial unique index `UNIQUE (vehicle_id) WHERE exited_at IS NULL`, CHECK, FK, transactional DDL, `timestamptz` | − no partial indexes (workaround: generated column + unique), DDL not transactional | + partial indexes, but single writer |
| C2 auth | 0 | 0 | 0 |
| C3 photos | + metadata only (files stored separately, plan 002) | + | 0 |
| C4 performance | ++ for this scale (10 guards, 11 blocs) | ++ | + |
| C5 TS | ++ Drizzle/Kysely/Prisma all typed | ++ | + |
| C6 familiarity | + (taught in BDA courses) | + | + |
| C7 deployment | + one container, `pg_dump` backups | + | ++ a file, but backups and concurrency for 3 apps are harder |

**Decision**: PostgreSQL 17. **Rationale**: the "one open visit per vehicle" rule of spec 002 is a
single native partial unique index, enforced even under concurrent entries by two guards (spec 002
SC-005); CHECK constraints cover Bloc 01–11 / Apartment 01–42; `timestamptz` covers UTC storage.

**Data access → Drizzle ORM + drizzle-kit SQL migrations.** Compared with Prisma (partial unique
indexes not expressible in the schema; needs hand-edited migrations; heavier engine) and Kysely
(excellent, but no migration generation). Drizzle declares partial indexes and CHECKs in TypeScript,
generates versioned SQL migrations (constitution Principle IV), and has no runtime engine.

### PWD-3 API contract tooling and type sharing → **Zod schemas in a shared package, OpenAPI generated**

| Criterion | A: Zod-first shared package | B: hand-written OpenAPI YAML → generated TS types | C: ts-rest |
|---|---|---|---|
| Single source of truth | ++ TS schemas; types inferred | ++ YAML; types generated | + |
| Runtime validation in backend | ++ same schemas | + via Ajv on the YAML | ++ |
| Runtime validation in apps | ++ apps can parse responses | − types only | ++ |
| Documented API (CDC §7) | + OpenAPI 3.1 generated | ++ YAML is the doc | + generated |
| Writing/reviewing effort | ++ TypeScript, autocomplete | − verbose YAML, generation step in each package | + but adds a framework |
| Mock server | + custom mock reuses schemas | ++ Prism from YAML | + |

**Decision**: A. `packages/contract` holds Zod schemas, inferred types, error codes, the role
permission table and a small typed `fetch` client. `openapi.json` is **generated** from it and
committed (documentation, and diff in review). **Rationale**: one TypeScript source used at runtime
by all three parts; types never generated or copied. The YAML in `specs/001-auth-rbac/contracts/`
is the design artifact frozen in the contract session; T001 transcribes it to Zod and CI checks that
the generated OpenAPI matches it.

### PWD-4 Repository structure and ownership of shared code → **npm workspaces monorepo**

```text
backend/               Elhassane
apps/guard/            Aymene   (Suivi Visiteurs)
apps/supervisor/       Samer    (Gestion Visiteurs)
packages/contract/     all three (schemas, types, error codes, permission table, client, mock)
packages/mobile-core/  Samer owner, Aymene required reviewer (theme, dark mode, i18n FR/AR,
                       UI primitives, session store, idle timer)
```

Options compared for the shared mobile code: (a) inside `packages/contract` — rejected: the contract
must stay platform-neutral (the backend imports it); (b) duplicated in each app — rejected: two
login screens, two themes, two session stores drift; (c) **`packages/mobile-core`** — chosen.
Owner **Samer** because his day-one work (theme, dark mode, FR/AR) is most of it; **Aymene** is a
required reviewer because the guard app depends on it equally.

Workspace tool: npm workspaces (compared with pnpm: pnpm's isolated `node_modules` needs
`node-linker=hoisted` for React Native; Yarn: an extra tool). Root `tsconfig.base.json` with
`"strict": true` (constitution [DECISION]); every package extends it.

### PWD-5 Mobile app framework → **Expo (development builds), React Native New Architecture**

Not on the constitution's list but needed by both apps from day one. Compared with bare React Native
CLI: Expo is the framework recommended by React Native, handles Android builds and monorepos, and
still allows any native module through development builds and config plugins (camera, OCR and secure
storage in plans 002/005). APKs are built locally (`expo prebuild` + Gradle) or with EAS Build
(CDC §8 deliverable). Same Expo SDK version in both apps, pinned at bootstrap.

### PWD-6 Testing stack and API mock

- Backend: **Vitest**, against a real PostgreSQL (Docker), no DB mocks for integrity rules.
- Contract: **one suite in `packages/contract/tests`** that runs against a base URL. It runs against
  the mock **and** against the real backend in CI: this proves both match the contract.
- Apps: **Jest (jest-expo) + React Native Testing Library**; end-to-end flows with **Maestro** on an
  Android emulator.
- Mock server — compared: **Prism** (zero code, serves OpenAPI examples, but stateless: cannot do
  "locked after 5 failures" or "session revoked after password change") vs **a small stateful
  Fastify mock in `packages/contract/mock`** reusing the same schemas. **Decision**: the stateful
  mock, because authentication flows are stateful and must be demonstrable before the backend
  exists. It ships seeded scenario accounts (see quickstart).

### Deployment (preliminary, confirmed in a later plan)

Docker Compose on one server: `postgres`, `api`, and a reverse proxy providing HTTPS (Caddy,
automatic certificates). Scored ++ on C7. Not frozen here; plan 002 adds photo storage to it.

---

## Part B — Authentication & RBAC decisions

### R-1 Password hashing → **Argon2id** (`argon2` package)
Compared with bcrypt (fine, but 72-byte limit and older design) and scrypt. Argon2id is the current
OWASP recommendation; parameters tuned so one verification takes ~200–400 ms on the server
(slows guessing without hurting SC-001). FR-018.

### R-2 Sessions → **opaque random tokens stored server-side**, not JWT
FR-016/FR-017 require immediate revocation (password change, logout) and FR-008 an inactivity
timeout enforced by the server. A JWT would need a deny-list and server state anyway. Token: 32
random bytes, sent as `Authorization: Bearer`, stored only as a SHA-256 hash in `sessions`.
- Guard sessions: absolute lifetime **12 h** [REC, spec Assumptions: cover a shift], configurable.
- Responsable sessions: inactivity **15 min** default [DECISION Q2] + absolute **12 h**; both
  configurable on the server (environment), so no app release is needed (FR-008).

### R-3 What counts as "activity" → **only user-initiated requests**
Background requests (dashboard refresh in 003) must not keep an idle Responsable signed in. Apps send
`X-User-Interaction: 1` on requests triggered by a user action; only those update
`last_activity_at`. The server checks idleness on **every** request. The supervisor app also runs a
local idle timer (from `idleTimeoutSeconds` in the login response) to return to the login screen
without waiting for a request.

### R-4 Guard lockout → **counter per normalized identifier, including unknown identifiers**
Table `guard_login_attempts` keyed by the lower-cased, trimmed identifier (existing or not, edge
case "lockout vs identifier secrecy"). 5th consecutive failure → `locked_until = now + 15 min`
[DECISION Q1]. While locked: refused with `ACCOUNT_TEMPORARILY_LOCKED` **without checking the
password** and without counting. Success → row reset (FR-006). Updates are a single atomic SQL
statement, so parallel attempts cannot exceed the threshold. Rows for unknown identifiers are purged
after expiry. Early unlock (004) = delete the row.

### R-5 Responsable throttling → **growing delay per (account, source)**, never a lock
Source = client IP as seen by the server, combined with the app's `deviceId` [DECISION Q3]. Delay
before the next attempt is accepted: none for the first 3 failures, then 2 s, 4 s, 8 s … capped at
5 min. Attempts arriving earlier get `LOGIN_THROTTLED` with `Retry-After`, without checking the
password. Other sources are unaffected (SC-010). Known limit: if the Responsable shares a public IP
with an attacker (same Wi-Fi), they share the delay; accepted and documented.

### R-6 Non-revealing errors and timing
Unknown identifier: the server still runs an Argon2 verification against a fixed dummy hash, so the
response time does not reveal whether the identifier exists. One error code and one French message
for all credential failures (`INVALID_CREDENTIALS`, FR-002, SC-003).

### R-7 Error format → **RFC 9457 `application/problem+json`** with a stable `code`
Catalogue in [contracts/rbac-and-errors.md](contracts/rbac-and-errors.md). Apps map `code` to French
messages in `packages/mobile-core`; they never display server text directly.

### R-8 RBAC enforcement → **deny by default + permission table in the contract**
Each route declares its allowed roles in `packages/contract` (`permissions.ts`); the backend
registers a `preHandler` from that table, and a route without an entry fails at startup. A generated
test calls **every** Responsable-only route with a guard token and expects `403 FORBIDDEN_ROLE` with
no data change (FR-014, SC-002). Later features only add rows to the table; the test covers them
automatically. Separate login endpoints per role: guard credentials cannot open a Responsable
session (FR-007).

### R-9 Audit log → **append-only `audit_log` table**
All authentication and access events of FR-015. Append-only enforced in the database (a trigger
rejects UPDATE/DELETE; the app's database role has no such privilege). Passwords and tokens are
never logged. Shared by all later features.

### R-10 Token storage on the phone → **expo-secure-store** (Android Keystore)
Session token and `deviceId` (random UUID created on first launch). Not offline storage (plan 005).
Contract forward-compatibility: the login response already carries `mustChangePassword` (004 Q2,
always `false` until 004 ships), so 004 adds behavior without changing the 001 contract.
