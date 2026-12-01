# Data Model: 005 Offline Mode & Synchronization

## On the phone (expo-sqlite, guard app only)

### pending_items

| Field | Type | Rules |
|---|---|---|
| idempotency_key | text PK | UUID v4 created at confirmation (002 D-6) |
| seq | integer | NOT NULL UNIQUE, increasing — sync order (FIFO) |
| kind | text | `entry` \| `exit` \| `call` |
| payload | text (JSON) | exactly 002's `EntryRequest` / `ExitRequest` / `CallRequest`, with `capturedOffline=true`, `madeByGuardId` |
| photo_path | text | NULL if « sans photo »; file in the document directory |
| captured_at | text | ISO time, device clock |
| status | text | `pending` \| `sending` \| `synced` \| `quarantined` \| `acknowledged` |
| attempts | integer | NOT NULL default 0 |
| last_error | text | NULL |
| server_result | text (JSON) | 2xx body or `Quarantined` body |

```text
 pending ──engine picks──► sending ──2xx──► synced ──(photo file + row deleted)
                              │──202─────► quarantined ──guard acknowledges──► acknowledged (deleted)
                              └──network/5xx──► pending (attempts+1, backoff)
 4xx other than 202 (bug) → pending with last_error, shown to the guard, reported in logs
```

### cache_present, cache_vehicles, cache_blocs

Snapshots of `GET /visits/present`, recent `VehicleRecord`s and `GET /blocs`, each with
`fetched_at`.

### Secure storage (expo-secure-store)

| Key | Content |
|---|---|
| `session` | server token (001 R-10) — may be absent after an offline sign-in |
| `deviceId` | 001 R-10 |
| `offline_verifiers` | per guard: `guardId`, `identifier`, `salt`, `verifier`, scrypt params, `lastOnlineLoginAt` |
| `offline_lockout` | per identifier: `failedCount`, `lockedUntil` |

## On the server — changes

No table change to 002/003. Server logic added:

- **Drift**: on an item with `capturedOffline=true`, `offset = receivedAt − sentAt`;
  `|offset| > OFFLINE_CLOCK_DRIFT_MINUTES` (default 5) or `capturedAt > receivedAt + 5 min` →
  review item `offline_clock_drift` on the created visit/event or quarantined item.
- **Attribution** (research D-5): uses `sessions(device_id, guard_id, created_at)` from 001.
- **Quarantine reasons** added: `ATTRIBUTION_REJECTED`, `GUARD_INACTIVE` (with 002's
  `VISIT_ALREADY_OPEN`, `NO_OPEN_VISIT`, `PLATE_NONSTANDARD_UNCONFIRMED`, `EXIT_BEFORE_ENTRY`,
  validation failures).
- Index `sessions(device_id, guard_id, created_at)`.

Configuration: `OFFLINE_CLOCK_DRIFT_MINUTES=5`, `OFFLINE_ATTRIBUTION_DAYS=30`.
