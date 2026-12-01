# Implementation Plan: Offline Operation & Synchronization (Suivi Visiteurs)

**Branch**: `005-offline-sync` | **Date**: 2026-12-01 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/005-offline-sync/spec.md`

## Summary

Suivi Visiteurs keeps working without network: entries, exits and calls are stored in a local
SQLite queue with their photos as files, survive restarts, and are replayed in order to **002's
unchanged endpoints** with the same idempotency key, the original capture time and
`capturedOffline=true`. Sync runs in the foreground as soon as the network returns, with a
background task as fallback. Guards who already signed in on the phone can sign in offline against a
local scrypt verifier, with the same 5-attempt / 15-minute lockout. The server attributes each item
to the guard who made it under device–guard rules, flags wrong device clocks (5-minute offset), and
quarantines every rule violation; quarantined items are resolved by the Responsable in a screen built
by **Samer**.

## Technical Context

**Language/Version**: unchanged.

**Primary Dependencies**: PWD-1…PWD-6 reused. New (guard app): `expo-sqlite`, `expo-file-system`,
`@react-native-community/netinfo`, `expo-background-task`, `react-native-quick-crypto` (scrypt).
Each checked for Android compatibility and maintenance in Aymene's spike before CP1.

**Storage**: phone — SQLite (`pending_items`, caches), document directory (photos), secure storage
(verifiers, lockout). Server — no schema change; one read endpoint.

**Testing**: as before; plus a soak test (100 items, kills, reboot, interrupted sync) and airplane-mode
Maestro flows.

**Target Platform / Project Type**: unchanged; Android background execution via WorkManager.

**Performance Goals**: 100 pending items synced within 1 min of reconnection (SC-003); an offline
entry no slower than online (SC-004).

**Constraints**: **002's contract unchanged**; no readable password stored; no item lost or
duplicated (SC-001, SC-002); photos never in the cache directory.

**Scale/Scope**: outages of hours to days; ≤ a few hundred pending items per phone.

No NEEDS CLARIFICATION remain. Spec FR-007 and the « Device clock wrong » edge case were amended on
2026-12-01 [DECISION] to match research D-3 (device clock at send time vs server clock, 5 min). The
7-day offline sign-in limit (FR-012) and the 30-day guard–device window (FR-014) are [DECISION]s of
the same date.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle / rule | Status | How |
|---|---|---|
| V. Offline [CDC-OPT]; must not break Principle II | ✅ | server applies 002's rules to replays; violations quarantined |
| V. Offline capture time (v1.1.1): device time, « hors ligne », server receipt time | ✅ | 002 fields; drift flag (D-3) |
| V. [REC] client UUIDs, idempotent upload, pending indicator, conflicts reported not overwritten; Gestion online only | ✅ | D-1, D-2, D-8; supervisor app unchanged except resolution screen |
| II. Guard attribution preserved; times not typed | ✅ | `madeByGuardId` + D-5; device time only |
| III. Passwords never stored readable; lockout 5 / 15 min | ✅ | scrypt verifier; offline lockout (D-4) |
| IV. Every sync / acceptance / refusal logged | ✅ | 002 audit actions + `item.quarantined`, `sync.attribution_rejected` |
| VI. Contract additive; 002 unchanged | ✅ | this feature's contract adds one endpoint; sync.md |
| VII. Offline status and pending items visible | ✅ | header indicator, « Refusés » list |
| Open decisions compared (≥ 2 options) | ✅ | D-1 storage, D-2 sync runner, D-3 threshold, D-4 verifier |
| Native modules checked | ✅ with condition | spike before CP1 |
| Minimal dependencies | ✅ | 5 new, each required by a spec requirement |

**Post-design re-check**: ✅. The 7-day and 30-day limits are now spec requirements (FR-012, FR-014).

## Project Structure

### Documentation

```text
specs/005-offline-sync/
├── plan.md  research.md  data-model.md  quickstart.md
└── contracts/  sync.md
```

### Source Code (changes only)

```text
packages/contract/src/   quarantine.ts (detail schema), errors.ts (+3 codes), permissions.ts
packages/contract/mock/  network-down switch, deterministic quarantine, drift
backend/src/
├── offline/             # attribution check, drift flag, quarantine reasons
└── quarantine/          # GET /quarantined-items/{id}

apps/guard/app/          # (Aymene)
├── offline/db/          # expo-sqlite schema, migrations, queue repository
├── offline/sync/        # engine (single-flight FIFO, backoff), triggers, background task
├── offline/auth/        # scrypt verifier, offline lockout, re-auth prompt on reconnection
├── offline/cache/       # present list, vehicles, blocs snapshots
└── ui/                  # status header, pending count, « Refusés » list, storage warnings

packages/mobile-core/src/ui/   # (Samer) OfflineBanner, StatusPill (used by guard app)
apps/supervisor/app/review/    # (Samer) quarantined item detail + resolve
```

**Structure Decision**: unchanged monorepo. Offline code lives entirely in `apps/guard`.

## Parallel Development

### Before the freeze

| Elhassane | Aymene | Samer |
|---|---|---|
| Attribution check + tests using 001 sessions | **Spike**: expo-sqlite, file storage, NetInfo, background task, quick-crypto on a low-end Android phone (maintenance + timings) | `mobile-core`: OfflineBanner, StatusPill |
| Drift flag + tests | Queue schema, repository, state machine (unit-tested, no network) | Quarantine detail screen with fake data, linked from 003's review list |
| Replay tests of 002 endpoints with `capturedOffline=true` | Offline verifier + lockout (unit-tested) | |

### Step 1 — Contract freeze

**Batch 2 (003 + 004 + 005)** — frozen with 003 and 004 (constitution v1.1.2 [REC]). Review
`sync.md` (one endpoint, reasons, mock switches); Elhassane writes the Zod schema; PR approved by
all three; version number assigned in merge order. 002's schemas are not edited (CI fails if
`visits.ts` changes in this feature). **Aymene** then writes 005's contract tests and mock
extension, reviewed by Elhassane.

### After the freeze

| Elhassane | Aymene | Samer |
|---|---|---|
| Quarantine detail endpoint; contract suite `--target=real` | Sync engine against the mock with the network switch; caches; re-auth on reconnection | Wire detail + resolve to the mock |
| Soak test support (server counts per idempotency key) | UI indicators, « Refusés » list, storage checks; Maestro airplane-mode flows; soak test | Jest + Maestro resolution flow |

### Integration checkpoints

| Checkpoint | Condition | Then |
|---|---|---|
| **CP1** | contract merged; suite green on mock; spike confirms the 5 modules | guard app builds offline mode on the mock |
| **CP2** | suite green on real; replay and attribution tests green | guard app syncs to the real backend |
| **CP3** | quickstart steps 1–8 on real phones; soak test: 0 lost, 0 duplicates | merge to `main`, tag the contract version (merge order) |

## Complexity Tracking

| Addition | Why needed | Simpler alternative rejected because |
|---|---|---|
| Background task in addition to foreground sync | Sync must start when the network returns even if the app is not on screen | Foreground only would leave items pending until a guard opens the app |
| Offline sign-in refused after 7 days without an online login on that phone ([DECISION] 2026-12-01, FR-012) | A deactivated guard could otherwise keep using a phone that never reconnects | No limit — rejected by the team decision |
