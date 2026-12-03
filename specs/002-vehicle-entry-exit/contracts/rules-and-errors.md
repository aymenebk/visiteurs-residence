# Contract notes: 002 server rules, new error codes, permissions

## Endpoints and schemas added (additive only; version number assigned in merge order)

| Endpoint | Roles | New schemas |
|---|---|---|
| `POST /v1/vehicles/lookup` | guard, supervisor | `VehicleRecord`, `Visit`, `Movement` |
| `POST /v1/visits/entries` | guard | `EntryRequest`, `ItemTiming`, `Quarantined` |
| `POST /v1/visits/exits` | guard | `ExitRequest`, `ExitWithoutEntryEvent` |
| `GET /v1/visits/present` | guard, supervisor | — |
| `GET /v1/blocs` | guard, supervisor | `Bloc` |
| `POST /v1/calls` | guard | `CallRequest` |

Changed (non-breaking): `Problem.code` becomes an **open enum** (research D-8). Shared function
added: `normalizePlate()` and `isStandardPlate()`.

## New error codes

| code | HTTP | When |
|---|---|---|
| `VEHICLE_NOT_FOUND` | 404 | lookup of an unknown plate |
| `VISIT_ALREADY_OPEN` | 409 | entry for a plate with an open visit and `closePreviousOpenVisit=false` |
| `NO_OPEN_VISIT` | 404 | exit with no open visit and `recordWithoutEntry=false` |
| `PLATE_NONSTANDARD_UNCONFIRMED` | 422 | non-standard plate without `plateNonStandardConfirmed` |
| `PHOTO_REQUIRED` | 400 | no photo and `withoutPhoto=false` |
| `PHOTO_INVALID` | 400 | not JPEG, or > 2 MB |
| `IDEMPOTENCY_KEY_REUSED` | 422 | same key, different request |
| `ATTRIBUTION_REJECTED` | 422 | `madeByGuardId` ≠ session guard on an online request |
| `EXIT_BEFORE_ENTRY` | — | only as a quarantine reason (offline exit time earlier than the entry) |

## Server rules for an entry (one transaction)

1. Idempotency: known key → stored response.
2. Validate body (Zod) and photo; Bloc 1–11, Apartment 1–42 (also DB CHECKs).
3. `normalizePlate` (rules and cases: [plate-cases.md](plate-cases.md)); empty after normalization
   → 400 `VALIDATION_FAILED` (also offline, never quarantined); non-standard and not confirmed →
   `PLATE_NONSTANDARD_UNCONFIRMED`.
4. Upsert vehicle by plate.
5. Open visit exists? `closePreviousOpenVisit` → close it (`exited_at` = this entry's time, exit
   guard = current guard, no photo, `closed_on_reentry`), else `VISIT_ALREADY_OPEN`.
6. Official time: `now()` if `capturedOffline=false`, else `capturedAt`.
7. Insert visit. A unique-index violation (concurrent entry) → `VISIT_ALREADY_OPEN`.
8. Photo file written before the transaction; deleted if the transaction fails; a sweeper removes
   files without a row after 1 h.
9. Store idempotency record and audit entry (no plate); commit.

For `capturedOffline=true`, steps 3, 5 and 7 failures and `EXIT_BEFORE_ENTRY` return `202
Quarantined` instead of an error (consumed by 005).

## Server rules for an exit

Same steps 1–4; then: open visit → close it with official time and exit photo; none →
`recordWithoutEntry` ? exit-without-entry event (201) : `NO_OPEN_VISIT`.

## Behaviours settled after the freeze (2026-12-03) [DECISION]

The contract (1.0.0) left these open; the backend, the mock (002:T010) and the contract tests
(002:T009) all follow them. No schema change.

1. **Lookup of a vehicle with no visit** (created by a « sortie sans entrée »): `404
   VEHICLE_NOT_FOUND` until it has a visit, because `VehicleRecord.lastDestination` is required.
2. **Replay status** (same idempotency key, same request): the original answer is returned, except
   that `201` becomes `200` for entries and calls ("idempotent replay"). An exit-without-entry replay
   returns `201` again (the only status whose body fits); `200` and `202` are returned unchanged.
3. **Photo sent with `withoutPhoto: true`**: `400 VALIDATION_FAILED` with `fields: [{ path: "photo" }]`
   (the contract says the photo is absent iff `withoutPhoto`); the photo is not silently dropped.

## Permission table rows added

`POST /vehicles/lookup` guard+supervisor · `POST /visits/entries` guard · `POST /visits/exits`
guard · `GET /visits/present` guard+supervisor · `GET /blocs` guard+supervisor · `POST /calls`
guard. The generated RBAC test from 001 covers them automatically.

## Mock extension

The stateful mock gains these endpoints with seeded data: plates `1234567.123.16` (known, exited,
history of 3 visits), `7654321.456.16` (present), and the empty database case. Same rules as above,
including `VISIT_ALREADY_OPEN`, `NO_OPEN_VISIT`, idempotent replay and the 202 path.
