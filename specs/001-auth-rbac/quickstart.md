# Quickstart & Validation: 001 Authentication & RBAC

How to run the feature and prove it works. Script names are the ones the tasks will create.
Contract: [contracts/](contracts/) · Data model: [data-model.md](data-model.md).

## Prerequisites

- Node.js 24 LTS, npm; Docker (PostgreSQL 17 for the backend); Android emulator or phone.
- `npm install` at the repository root (npm workspaces).

## Mode A — apps against the mock (available right after the contract freeze)

```bash
npm run mock -w packages/contract          # stateful mock on http://localhost:4010/v1
npm run start -w apps/guard -- --api=mock
npm run start -w apps/supervisor -- --api=mock
```

Seeded mock scenarios:

| Account | Password | Behavior |
|---|---|---|
| guard `g01` | `Gardien01` | normal guard |
| guard `g02` | `Gardien02` | already 4 failures: next wrong password locks it |
| guard `glocked` | any | locked, `retryAfterSeconds` counting down |
| supervisor | `Responsable01` | idle timeout shortened to 60 s for testing |
| `POST /v1/__mock/revoke?guard=g01` | — | revokes g01's sessions (simulates a password change) |

## Mode B — apps against the real backend

```bash
npm run db:up -w backend                                      # PostgreSQL 17 in Docker
npm run db:migrate -w backend && npm run db:seed -w backend   # same accounts as the mock
npm run dev -w backend                                        # http://localhost:3000/v1
npm run start -w apps/guard -- --api=real
```

## Automated checks

| Command | Proves |
|---|---|
| `npm run test:contract -- --target=mock` | the mock matches the contract |
| `npm run test:contract -- --target=real` | the backend matches the contract (gate for checkpoint CP2) |
| `npm test -w backend` | lockout, throttling, sessions, revocation, RBAC, audit (unit + integration on PostgreSQL) |
| `npm test -w apps/guard` / `-w apps/supervisor` | login screens, error mapping, logout, idle timer |
| `npm run e2e -w apps/guard` (Maestro) | end-to-end guard flows on an emulator |

## Manual validation (maps to the spec's success criteria)

1. **SC-001**: open Suivi Visiteurs, sign in as `g01` → home screen in < 15 s.
2. **SC-003**: try `g01`/wrong, `nobody`/wrong, `nobody`/`Gardien01` → same message every time.
3. **SC-004 / SC-009**: 5 wrong passwords on `g02` (or the 1 needed) → « Accès temporairement
   bloqué »; correct password still refused; after 15 min (backend: set `GUARD_LOCKOUT_MINUTES=1`)
   → accepted.
4. **SC-010**: on device A, 6 wrong Responsable passwords → growing wait; on device B, correct
   password → accepted immediately.
5. **SC-006**: sign in to Gestion Visiteurs, do nothing for the idle period → login screen; the old
   token now gets `SESSION_EXPIRED`.
6. **SC-005**: with `g01` signed in, revoke (mock endpoint, or change the password in the DB) →
   next action returns `SESSION_REVOKED` and the app goes to login.
7. **SC-002**: `npm test -w backend -- rbac` → every supervisor-only route answers 403 to a guard
   token, no data changed.
8. **FR-004**: logout is reachable from every guard screen (Maestro flow `logout-everywhere`).
9. **SC-008**: after the above, the `audit_log` table holds one row per event, no passwords or
   tokens.
