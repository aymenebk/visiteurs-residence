# Research: 004 Account Administration & Bloc Contacts

**Date**: 2026-12-01 · **Plan**: [plan.md](plan.md) · **Spec**: [spec.md](spec.md)

Reused, not reopened: **PWD-1…PWD-6** ([001 research](../001-auth-rbac/research.md)); 001 R-1
(Argon2id), R-2 (server sessions, revocation), R-4 (lockout table), R-8 (permission table), R-9
(audit log); 002 `GET /v1/blocs` (no-store) and D-8 (additive contract, open enums).

Criteria C1–C7 (constitution). Ratings ++ / + / 0 / −.

## D-1 Limit of 10 active guards under concurrent requests → **database trigger serialized by an advisory lock**

| Criterion | App code: count then insert (READ COMMITTED) | SERIALIZABLE transaction + retry | Trigger with `pg_advisory_xact_lock` |
|---|---|---|---|
| C1 correctness under concurrency | − two requests both see 9 → 11 active | ++ | ++ |
| Holds for every code path (CLI, seed, future routes) | − | − only where the code uses it | ++ enforced in the database |
| C6 simplicity | ++ | 0 retry loop to write and test | + one SQL function |
| C4 | ++ | 0 retries under contention | ++ lock held for milliseconds |

**Decision**: `BEFORE INSERT OR UPDATE OF active ON guards` trigger: when the new row is active,
take `pg_advisory_xact_lock(<constant>)`, count active guards excluding this row, raise
`ACTIVE_GUARD_LIMIT` if ≥ 10. The lock serializes only guard activations. The API maps the error to
`409 ACTIVE_GUARD_LIMIT`. A test fires 5 parallel creations at 8 active guards and expects exactly 2
successes.

## D-2 Enforcing `mustChangePassword` → **restricted session on the server**

`mustChangePassword` already exists in the 001 login response (always `false` so far). Now: if the
guard's flag is set, the session is created **restricted**: every route except `GET /auth/session`,
`POST /auth/logout` and `POST /auth/password` answers `403 PASSWORD_CHANGE_REQUIRED`. Compared with
enforcing only in the app: a modified client could skip the screen (constitution: UI hiding is not a
control). After the change the same session becomes normal; other sessions of that guard are ended.

## D-3 Password rules → **one Zod rule in `packages/contract`, applied by the backend and both apps**

At least 8 characters, at least one letter and one digit (spec Q1); maximum 128. The apps validate
while typing (immediate feedback), the backend re-validates (authoritative). Compared with
backend-only (slower feedback) and duplicated rules per app (drift).

## D-4 Responsable password reset (spec Q3) → **server-side CLI command, documented**

| | CLI inside the API container | Hidden HTTP endpoint with a secret | Manual SQL |
|---|---|---|---|
| Attack surface | ++ none from the network | − a reachable endpoint | ++ |
| Hashing + policy + audit + session revocation | ++ reuses the backend code | + | − easy to get wrong, no audit |
| C7 | + `docker compose exec api npm run admin:reset-supervisor-password` | + | 0 |

**Decision**: CLI. Reads the new password twice from the terminal without echo, checks the policy,
stores the Argon2id hash, ends all supervisor sessions, writes `audit_log` with actor `system`.
Documented in `docs/operations/reset-responsable-password.md`, part of the deployment procedure
(CDC §8). The same command sets the first password at installation.

## D-5 Representative phone validation → **light normalization + pattern, no country assumption**

| | Pattern `^\+?[0-9]{8,15}$` after removing spaces, dots, dashes | `libphonenumber-js` |
|---|---|---|
| Country needed | no | yes, a default region — the CDC does not name the country |
| Dependency | none | +1 (~150 KB metadata) |
| Catches obviously wrong input | + | ++ |

**Decision**: the pattern; stored normalized; displayed as entered by the device's dialer. The guard
app dials `tel:` with the stored value.

## D-6 "Effective immediately" (CDC §4.6, §9-6)

- Guard password changed or reset → 001 revocation (`SESSION_REVOKED`) on the guard's next request;
  the old password fails at once.
- Representative number changed → 002's `GET /blocs` is `no-store` and fetched each time the call
  screen opens, so the next call uses the new number. (Offline cache in 005 may be stale while
  offline; 005 refreshes it at every reconnection.)

## D-7 Guard identifiers [DECISION 2026-12-01]

1–32 characters, letters, digits, `.`, `_`, `-`; stored lower-case; unique; never renamed (spec
FR-004). The CDC gives no format; this keeps identifiers easy to type on a phone.

## D-8 Password reset of a guard by the Responsable

Sets the new password, `mustChangePassword = true` (spec 004 edge case [REC]), clears the lockout
row and revokes the guard's sessions — one transaction, one audit entry.
