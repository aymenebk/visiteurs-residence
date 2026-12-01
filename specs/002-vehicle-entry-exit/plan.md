# Implementation Plan: Vehicle Entry & Exit Registration (online)

**Branch**: `002-vehicle-entry-exit` | **Date**: 2026-12-01 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/002-vehicle-entry-exit/spec.md`

## Summary

Guards register entries and exits from a plate photo read on the phone (ML Kit), confirm or
correct the plate, choose Bloc 01–11 / Apartment 01–42, and send one multipart request with the
photo. The backend enforces the rules in one transaction: unique plate, **one open visit per
vehicle** (partial unique index), closing a forgotten visit on re-entry, flags « sans photo »,
non-standard plate and « sortie sans entrée ». Guards also look up vehicles, list vehicles present
and call a Bloc representative.

The contract carries, from the start, the device capture time (FR-024), an idempotency key, the send
time, an optional `madeByGuardId` and a `202 Quarantined` response, so that feature 005 replays these
same endpoints without changing them.

## Technical Context

**Language/Version**: TypeScript strict; Node.js 24 LTS (unchanged, 001).

**Primary Dependencies**: reused from 001 (PWD-1…PWD-6). New: `@react-native-ml-kit/text-recognition`
(D-1), `expo-camera` (D-2), `expo-image-manipulator` (compression), `@fastify/multipart`.

**Storage**: PostgreSQL 17 — tables `blocs`, `vehicles`, `photos`, `visits`,
`exit_without_entry_events`, `calls`, `idempotency_records`, `quarantined_items`. Photos on a local
disk volume behind `PhotoStore` (D-3).

**Testing**: as 001; plus an OCR benchmark on a plate photo set and concurrency tests on PostgreSQL.

**Target Platform**: Android (camera permission), Linux server in Docker.

**Project Type**: mobile + API (monorepo of 001).

**Performance Goals**: plate read + vehicle shown ≤ 2 s at p95 (SC-002, [DECISION]); lookup API
≤ 300 ms p95; entry/exit request with a 300 KB photo ≤ 1.5 s p95 on 4G.

**Constraints**: plates never in URLs or audit details (D-5); photos ≤ 2 MB JPEG without EXIF;
contract changes additive only (D-8).

**Scale/Scope**: ~200 passages/day, ≤ 10 guards, 6 endpoints.

No NEEDS CLARIFICATION remain. Plate characters are digits (`x` = digit), confirmed as a
[DECISION] on 2026-12-01 (D-9, spec Clarifications).

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle / rule | Status | How |
|---|---|---|
| I. Visitor vehicles only; two apps; central API | ✅ | no resident flow; guard app only calls the API |
| II. Unique plate; one open visit; server time online; Bloc/Apt bounds; re-entry closes old visit; non-editable times; non-standard plate only after confirmation (v1.1.1) | ✅ | UNIQUE plate, partial unique index, CHECKs, server rules (contracts/rules-and-errors.md) |
| II. Representative number used immediately | ✅ | `GET /blocs` with `no-store`, fetched when the call screen opens |
| III. RBAC deny by default | ✅ | permission rows added; 001's generated test covers them |
| IV. Photo kept per entry/exit; every action logged; [REC] DB constraints, UTC, migrations | ✅ | `photos`, audit actions, CHECKs, Drizzle migrations |
| IV. Personal data access limited | ✅ | no plates in URLs/logs (D-5); photo files named by UUID |
| V. Offline must not break Principle II | ✅ | capture time, idempotency, 202 quarantine defined now (D-7) |
| VI. Documented, additive contract, stable codes, contract tests | ✅ | the extended contract, D-8 conventions, suite on mock and real |
| VII. Big Entrée/Sortie buttons, framing guide, OCR with manual correction, ≤ 2 s, French, dark mode | ✅ | guard screens on `mobile-core` |
| VIII. CDC §9 criteria 1–4 mapped | ✅ | quickstart steps 1–4 |
| Open decisions: ≥ 2 options with C1–C7 | ✅ | research D-1 OCR, D-2 camera, D-3 storage |
| Native modules checked for Android & maintenance | ✅ with condition | ML Kit module confirmed by the spike before CP1 |
| Minimal dependencies | ✅ | 4 new, each justified |

**Post-design re-check**: ✅. Quarantine table and offline fields add scope to 002, justified by the
rule that 005 must not change this contract (Complexity Tracking).

## Project Structure

### Documentation (this feature)

```text
specs/002-vehicle-entry-exit/
├── plan.md  research.md  data-model.md  quickstart.md
└── contracts/
    ├── visits.openapi.yaml      # frozen in task 1 → next contract minor version (merge order)
    └── rules-and-errors.md      # server rules, error codes, permissions, mock data
```

### Source Code (changes only)

```text
packages/contract/src/
├── plates.ts            # normalizePlate, isStandardPlate (D-9)
├── visits.ts            # EntryRequest, ExitRequest, Visit, VehicleRecord, Quarantined …
├── blocs.ts  calls.ts
├── errors.ts            # open enum + new codes (D-8)
└── permissions.ts       # new rows
packages/contract/mock/  # visits, vehicles, blocs, calls with seeded plates
packages/contract/tests/ # contract suite for the 6 endpoints

backend/src/
├── db/                  # migrations: blocs (+ seed 01–11), vehicles, photos, visits + partial
│                        #   unique index, events, calls, idempotency, quarantine
├── photos/              # PhotoStore (local disk), multipart parsing, orphan sweeper
├── visits/              # entry/exit services and routes, lookup, present list
├── blocs/  calls/
└── idempotency/

packages/mobile-core/src/ui/   # (Samer) PlateField, BlocPicker, ApartmentPicker, BigActionButton,
                               #   FlagBadge, CallButton

apps/guard/app/                # (Aymene)
├── capture/             # camera screen with framing guide, torch, compression
├── ocr/                 # ML Kit wrapper + benchmark script
├── entry/  exit/        # flows incl. already-present, exit-without-entry, sans photo, non-standard
├── vehicle/             # lookup by photo or typing; record screen; call
└── present/             # vehicles present list
```

**Structure Decision**: unchanged monorepo (PWD-4). New shared UI components go to
`packages/mobile-core` (Samer) because the supervisor app reuses them in 003.

## Parallel Development

### Before the freeze (does not depend on the contract)

| Elhassane | Aymene | Samer |
|---|---|---|
| Migrations for all 002 tables + partial unique index; seed Blocs 01–11 | **Camera/OCR spike**: expo-camera + ML Kit on 30+ plate photos (day/night), report read rate and module maintenance → confirms D-1/D-2 | `mobile-core`: PlateField, BlocPicker (01–11), ApartmentPicker (01–42), BigActionButton, FlagBadge, CallButton |
| `PhotoStore` (local disk), orphan sweeper | Capture screen: framing guide, torch, compression (1600 px, q 0.7, no EXIF) | Start 003 supervisor screens with fake data (dashboard, present list) |
| Idempotency module | Draft `normalizePlate` test cases (shared with the contract) | Review Aymene's capture screen for theme/dark-mode consistency |

### Step 1 — Contract freeze (all three)

**Batch 1 (001 + 002)** — frozen together with 001's contract, without waiting for 001's backend
(constitution v1.1.2 [REC]). Review `contracts/visits.openapi.yaml` and `rules-and-errors.md`; Elhassane
writes the Zod schemas, `plates.ts` and permissions. Freeze = PR to `packages/contract` approved by all
three; version number assigned in merge order. **Aymene** then writes 002's contract tests and mock
extension, reviewed by Elhassane.

### After the freeze (in parallel)

| Elhassane | Aymene | Samer |
|---|---|---|
| Routes and services per rules-and-errors.md; concurrency test (two simultaneous entries → one open visit) | Entry and exit flows against the mock, including already-present, exit-without-entry, sans photo, non-standard plate | Finish `mobile-core` components from Aymene's feedback; review guard PRs touching `mobile-core` |
| Contract suite `--target=real`; RBAC test covers new rows | Vehicle record, lookup by typing, present list, call screen (`GET /blocs` each time) | — (003 work continues) |
| Audit entries without plates (test asserts it) | Jest + Maestro flows on the mock; OCR benchmark in CI on the photo set | |

### Integration checkpoints

| Checkpoint | Condition | Then |
|---|---|---|
| **CP1** | contract merged; suite green on mock; spike confirms D-1/D-2 | guard app builds all flows on the mock |
| **CP2** | suite green on real backend for the 6 endpoints; concurrency test green | guard app switches to `--api=real` |
| **CP3** | quickstart manual steps 1–10 pass on a real phone against the real backend | merge to `main`, tag the contract version (merge order) |

## Complexity Tracking

| Addition | Why needed | Simpler alternative rejected because |
|---|---|---|
| Offline fields + `202 Quarantined` + `quarantined_items` in an online feature | 005 must replay these endpoints without changing the contract (planning rule) | Adding them in 005 would change 002's contract and the guard app's request code |
| `idempotency_records` table | Retries (now) and offline replays (005) must not create duplicates | Relying on unique constraints alone cannot return the original response to a retry |
