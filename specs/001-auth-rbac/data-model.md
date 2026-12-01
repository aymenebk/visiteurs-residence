# Data Model: 001 Authentication & RBAC

**Engine**: PostgreSQL 17 (research PWD-2). All timestamps `timestamptz`, stored in UTC.
Tables below are the ones 001 needs; later features add their own. Field types are logical; exact
DDL is produced by migrations in the implementation phase.

## guards

| Field | Type | Rules |
|---|---|---|
| id | uuid PK | |
| identifier | text | NOT NULL; stored lower-cased and trimmed; UNIQUE; never changed (004 FR-004) |
| password_hash | text | NOT NULL; Argon2id (R-1) |
| active | boolean | NOT NULL default true (CDC §5) |
| must_change_password | boolean | NOT NULL default false (used by 004 Q2) |
| password_changed_at | timestamptz | NOT NULL |
| created_at | timestamptz | NOT NULL default now() |

At most 10 active guards (CDC §10): enforced by feature 004 (creation/reactivation).

## supervisor

Single row (one Responsable, CDC §2, §5).

| Field | Type | Rules |
|---|---|---|
| id | smallint PK | CHECK (id = 1) |
| password_hash | text | NOT NULL; Argon2id |
| password_changed_at | timestamptz | NOT NULL |

## sessions

| Field | Type | Rules |
|---|---|---|
| id | uuid PK | |
| token_hash | bytea | NOT NULL UNIQUE; SHA-256 of the bearer token (R-2) |
| role | enum `guard` \| `supervisor` | NOT NULL |
| guard_id | uuid FK → guards | CHECK: NOT NULL iff role = `guard` |
| device_id | text | NOT NULL |
| created_at | timestamptz | NOT NULL |
| last_activity_at | timestamptz | NOT NULL; updated only by user-initiated requests (R-3) |
| expires_at | timestamptz | NOT NULL; created_at + absolute lifetime |
| ended_at | timestamptz | NULL while active |
| end_reason | enum | `logout`, `idle_timeout`, `expired`, `password_changed`, `deactivated` |

Index: `(guard_id) WHERE ended_at IS NULL` for revocation.

**State transitions**

```text
          login OK
 (none) ───────────► ACTIVE ──logout──────────────► ENDED(logout)
                       │──now > expires_at────────► ENDED(expired)
                       │──idle > timeout (supervisor)► ENDED(idle_timeout)
                       │──guard password changed──► ENDED(password_changed)
                       └──guard deactivated (004)─► ENDED(deactivated)
```

A session is usable iff `ended_at IS NULL AND now() < expires_at` and, for the supervisor,
`now() - last_activity_at < idle timeout`. The first request that finds it unusable sets `ended_at`
and `end_reason`, and is answered `SESSION_EXPIRED` or `SESSION_REVOKED`.

## guard_login_attempts (lockout, R-4)

| Field | Type | Rules |
|---|---|---|
| identifier_key | text PK | normalized identifier, existing **or not** |
| failed_count | smallint | NOT NULL, 0–5 |
| locked_until | timestamptz | NULL unless locked |
| last_failed_at | timestamptz | NOT NULL |

```text
 failed_count 0..4 ──fail──► +1 ; on 5th fail ─► LOCKED (locked_until = now + 15 min, count = 5)
 LOCKED ──now ≥ locked_until or Responsable unlock (004)──► row deleted (count 0)
 any state ──login OK──► row deleted
```

## supervisor_login_throttle (R-5)

| Field | Type | Rules |
|---|---|---|
| source_key | text PK | client IP + deviceId |
| failed_count | integer | NOT NULL |
| next_allowed_at | timestamptz | NOT NULL |

Delay after failure n: 0 for n ≤ 3, then 2^(n−3) s, max 300 s. Successful login deletes the row.

## audit_log (R-9, shared by all features)

| Field | Type | Rules |
|---|---|---|
| id | bigint identity PK | |
| occurred_at | timestamptz | NOT NULL default now() |
| actor_role | enum `guard` \| `supervisor` \| `anonymous` | NOT NULL |
| actor_guard_id | uuid FK → guards | NULL unless a known guard |
| attempted_identifier | text | for failed guard logins only |
| action | text | e.g. `auth.login`, `auth.logout`, `auth.lockout`, `auth.session_end`, `access.denied` |
| outcome | enum `success` \| `failure` \| `denied` | NOT NULL |
| source_ip | inet | |
| device_id | text | |
| details | jsonb | never passwords or tokens |

Append-only: trigger rejects UPDATE and DELETE.

## Configuration (server environment, not in the database)

| Key | Default | Source |
|---|---|---|
| `GUARD_SESSION_TTL_HOURS` | 12 | REC |
| `SUPERVISOR_IDLE_TIMEOUT_MINUTES` | 15 | DECISION Q2 |
| `SUPERVISOR_SESSION_TTL_HOURS` | 12 | REC |
| `GUARD_LOCKOUT_THRESHOLD` | 5 | CDC §3.1 |
| `GUARD_LOCKOUT_MINUTES` | 15 | DECISION Q1 |
