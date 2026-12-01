# Data Model: 002 Vehicle Entry & Exit

PostgreSQL 17 (PWD-2). Adds to 001's tables. `timestamptz` in UTC. No plate is stored outside
`vehicles.plate`.

## blocs (seeded with 01–11; contacts edited in 004)

| Field | Type | Rules |
|---|---|---|
| number | smallint PK | CHECK (number BETWEEN 1 AND 11) |
| representative_name | text | NULL allowed (spec edge case: no representative) |
| representative_phone | text | NULL allowed |
| updated_at | timestamptz | NOT NULL |

## vehicles

| Field | Type | Rules |
|---|---|---|
| id | uuid PK | |
| plate | text | NOT NULL UNIQUE; normalized (research D-9) |
| plate_nonstandard | boolean | NOT NULL; true if it does not match the standard pattern |
| created_at | timestamptz | NOT NULL |

## photos

| Field | Type | Rules |
|---|---|---|
| id | uuid PK | also the file name in the PhotoStore |
| bytes | integer | CHECK (bytes <= 2097152) |
| sha256 | bytea | NOT NULL |
| width, height | smallint | |
| created_at | timestamptz | NOT NULL |

## visits

| Field | Type | Rules |
|---|---|---|
| id | uuid PK | |
| vehicle_id | uuid FK → vehicles | NOT NULL |
| bloc | smallint FK → blocs | NOT NULL, 1–11 |
| apartment | smallint | NOT NULL, CHECK (apartment BETWEEN 1 AND 42) |
| entry_guard_id | uuid FK → guards | NOT NULL |
| entered_at | timestamptz | NOT NULL — official time (server time online; capture time offline) |
| entry_captured_at | timestamptz | NOT NULL — device time at capture |
| entry_sent_at | timestamptz | NOT NULL |
| entry_offline | boolean | NOT NULL |
| entry_photo_id | uuid FK → photos | NULL iff `entry_without_photo` |
| entry_without_photo | boolean | NOT NULL — flag « sans photo » |
| exit_guard_id | uuid FK → guards | NULL while open |
| exited_at | timestamptz | NULL while open; CHECK (exited_at IS NULL OR exited_at >= entered_at) |
| exit_captured_at, exit_sent_at | timestamptz | NULL while open |
| exit_offline | boolean | NULL while open |
| exit_photo_id | uuid FK → photos | NULL allowed |
| exit_without_photo | boolean | NULL while open |
| closed_on_reentry | boolean | NOT NULL default false (spec US4) |

**Index `visits_one_open_per_vehicle`**: `UNIQUE (vehicle_id) WHERE exited_at IS NULL` — the rule
"one open visit per vehicle" holds even when two guards save at the same moment (SC-005).

Other indexes: `(entered_at)`, `(exited_at)` (also used by 003).

**Visit states**

```text
 (none) ──entry──► OPEN ──exit (photo or sans photo)──────────► CLOSED
                     └──new entry with "close previous" ───────► CLOSED (closed_on_reentry)
```

## exit_without_entry_events (spec Q2)

| Field | Type | Rules |
|---|---|---|
| id | uuid PK | |
| vehicle_id | uuid FK → vehicles | created if the plate is unknown |
| guard_id | uuid FK → guards | NOT NULL |
| occurred_at, captured_at, sent_at | timestamptz | NOT NULL |
| offline | boolean | NOT NULL |
| photo_id | uuid FK → photos | NULL if « sans photo » |

Shown to the Responsable in 003's review list.

## calls (CDC-OPT)

| Field | Type | Rules |
|---|---|---|
| id | uuid PK | |
| vehicle_id | uuid FK → vehicles | NULL when called from the Bloc list |
| guard_id | uuid FK → guards | NOT NULL |
| bloc | smallint FK → blocs | NOT NULL |
| occurred_at | timestamptz | NOT NULL — server time online, capture time offline |
| captured_at, sent_at | timestamptz | NOT NULL |
| offline | boolean | NOT NULL |
| reason | text | NULL; max 200 characters |

## idempotency_records (research D-6)

| Field | Type | Rules |
|---|---|---|
| key | uuid PK | client-generated |
| guard_id | uuid | NOT NULL |
| route | text | NOT NULL |
| request_hash | bytea | NOT NULL |
| status | smallint | NOT NULL |
| response | jsonb | NOT NULL |
| created_at | timestamptz | NOT NULL; purged after 30 days |

## quarantined_items (written only when `capturedOffline = true`, used by 005)

Defined now because the `202` response is part of this contract.

| Field | Type | Rules |
|---|---|---|
| id | uuid PK | |
| idempotency_key | uuid | NOT NULL UNIQUE |
| kind | enum `entry` \| `exit` | |
| payload | jsonb | original request data (contains the plate; deleted with resolution per 003/005) |
| photo_id | uuid FK → photos | NULL allowed |
| reason | text | the error code that would have been returned |
| made_by_guard_id, submitted_by_guard_id | uuid | |
| created_at | timestamptz | |
| resolved_at, resolved_by | | NULL until 005/003 resolution |

## Audit (001 `audit_log`)

New actions: `visit.entry`, `visit.exit`, `visit.closed_on_reentry`, `visit.exit_without_entry`,
`vehicle.lookup`, `call.started`, `item.quarantined`. `details` holds ids and flags, **never a
plate** (research D-5).
