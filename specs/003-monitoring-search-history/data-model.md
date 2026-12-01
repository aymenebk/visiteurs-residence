# Data Model: 003 Monitoring, Search & History

Uses 002's tables. Additions:

## Indexes and extension

- `CREATE EXTENSION pg_trgm`; GIN trigram index on `vehicles.plate`.
- B-tree: `visits(entered_at DESC, id DESC)`, `visits(exited_at)`, `visits(bloc, apartment)`,
  `visits(entry_guard_id)`, `visits(exit_guard_id)`.

## monitoring_version

A sequence advanced by triggers on INSERT/UPDATE/DELETE of `visits` and
`exit_without_entry_events`. Its current value is the dashboard `version` / `ETag`.

## review_items

| Field | Type | Rules |
|---|---|---|
| id | uuid PK | |
| type | enum | `visit_without_photo`, `exit_without_entry`, `nonstandard_plate`, `closed_on_reentry`, `offline_clock_drift`, `sync_quarantined` |
| visit_id | uuid FK → visits ON DELETE CASCADE | NULL allowed |
| vehicle_id | uuid FK → vehicles ON DELETE CASCADE | NULL allowed |
| event_id | uuid FK → exit_without_entry_events ON DELETE CASCADE | NULL allowed |
| quarantine_id | uuid FK → quarantined_items ON DELETE CASCADE | NULL allowed |
| created_at | timestamptz | NOT NULL |
| resolved_at | timestamptz | NULL while open |
| resolved_note | text | max 500 characters, NULL allowed |

CHECK: exactly the reference matching the type is set. Filled by triggers on 002's tables
(`offline_clock_drift` and `sync_quarantined` start appearing with 005).

## file_deletion_outbox

| Field | Type | Rules |
|---|---|---|
| photo_id | uuid PK | file name in the PhotoStore (original and thumbnail) |
| enqueued_at | timestamptz | NOT NULL |
| attempts | integer | NOT NULL default 0 |
| last_error | text | NULL |

## Change to 002's `idempotency_records` (backend-internal, no contract change)

Add `resource_id uuid NULL` (visit or event created). A deletion also removes idempotency records of
the deleted resources, because their stored response contains the plate.

## Deletion scopes (spec Q1)

| Scope | Rows removed | Files queued |
|---|---|---|
| Photo | `photos` row; the visit's `*_photo_id` set to NULL and `*_photo_deleted` set to true | 1 |
| Visit | visit, its photos, its review items, its idempotency records | ≤ 2 |
| Vehicle history | vehicle, all its visits, events, calls, quarantined items, photos, review items, idempotency records | all |

Photo-only deletion sets `visits.entry_photo_deleted` / `exit_photo_deleted` (new boolean columns,
default false) so the history shows « photo supprimée » rather than « sans photo ». 002's CHECK
becomes `entry_photo_id IS NOT NULL OR entry_without_photo OR entry_photo_deleted` (same for exit).

## Audit entries (no plate)

`deletion.photo`, `deletion.visit`, `deletion.vehicle_history` with `details = { itemId, photos: n,
visits: n }`; `review.resolved`; `photo.viewed` is **not** logged (too frequent; access is already
limited to the supervisor).
