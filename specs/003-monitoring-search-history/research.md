# Research: 003 Monitoring, Search & History

**Date**: 2026-12-01 · **Plan**: [plan.md](plan.md) · **Spec**: [spec.md](spec.md)

Reused, not reopened: **PWD-1…PWD-6** ([001 research](../001-auth-rbac/research.md)); from 001
R-3 (only user-initiated requests count as activity), R-8 (permission table), R-9 (audit log); from
002 D-3 (`PhotoStore`), D-5 (no plates in URLs or audit), D-8 (additive contract, open enums).

Criteria C1–C7 (constitution); C4 = 2 s [DECISION]. Ratings ++ / + / 0 / −.

## D-1 Dashboard updates within 2 s → **short polling (1 s) of a versioned summary with ETag**

| Criterion | Polling 1 s + ETag | Server-Sent Events | WebSocket |
|---|---|---|---|
| C4 ≤ 2 s | + worst case ≈ 1 s + request | ++ push | ++ push |
| Server load | ++ 1 Responsable → 1 req/s, `304` when unchanged | + one open stream | + one socket |
| R-3 (refresh is not activity) | ++ plain request without `X-User-Interaction` | + | 0 activity rule must be re-implemented on the socket |
| Client support in React Native | ++ `fetch` | − no native `EventSource`; extra library | ++ built in |
| Auth / proxy / reconnect | ++ bearer as usual; nothing special | 0 token in headers needs the library; reconnect logic | − token on handshake, reconnect, proxy upgrade config |
| C7 | ++ | + | 0 |

**Decision**: polling, only while the dashboard or present list is on screen and the app is in the
foreground. `GET /v1/monitoring/summary` returns `version`; `ETag` = version; unchanged → `304`.
The present list is re-fetched only when the version changes. `version` comes from a PostgreSQL
sequence advanced by triggers on `visits` and `exit_without_entry_events`. With one supervisor this
is the simplest design that meets 2 s; WebSocket remains the upgrade path if several supervisors
appear.

## D-2 Search, indexing and pagination → **POST search body, pg_trgm for partial plates, keyset cursor**

- Filters in a **POST body** (`/v1/visits/search`), not a query string: plates stay out of URLs (002
  D-5).
- Partial plate: `pg_trgm` GIN index on `vehicles.plate` (`ILIKE '%…%'`, minimum 2 characters).
  Compared with a plain B-tree (only prefix search) and a separate full-text engine (C7 −).
- Other filters: B-tree on `visits(entered_at)`, `visits(exited_at)`, `(bloc, apartment)`,
  `(entry_guard_id)`, `(exit_guard_id)`; open visits via the partial index of 002.
- Pagination: **keyset** on `(entered_at DESC, id DESC)` with an opaque cursor, 50 rows per page,
  plus `total` (a `COUNT(*)` with the same filters — cheap at this volume). Compared with
  `OFFSET`: degrades on deep pages and skips/duplicates rows when guards add entries while paging.
- "Entries today" uses the residence time zone from configuration `RESIDENCE_TIMEZONE` (IANA name,
  required at deployment; the CDC does not name the country).

## D-3 Serving photos → **short-lived signed URLs + thumbnails generated on first request**

| | Signed URLs (HMAC, 10 min) | Streaming with bearer header |
|---|---|---|
| Access control | + URL only issued in supervisor responses; expires | ++ checked per request |
| React Native `Image` / caching | ++ plain URL, cache works | 0 headers supported but breaks most caching libraries |
| Leak risk | 0 URL usable by anyone for 10 min | + |
| Deletion | ++ deleted photo → 404 immediately | ++ |

**Decision**: signed URLs `GET /v1/photos/{photoId}?v=thumb|full&exp=…&sig=…` (HMAC-SHA256 with a
server secret), valid 10 minutes, issued only in supervisor-only responses. Thumbnails: 320 px JPEG
generated with **sharp** on first request and cached by the `PhotoStore` next to the original
(compared with generating at upload in 002: would add work to the 2 s guard path).

## D-4 Deleting photos, visits and whole histories with their files

A file system and a database cannot share one transaction. Guarantee chosen:

1. **One database transaction**: delete the rows (photo / visit + its photos / vehicle + all its
   visits, photos, exit-without-entry events, calls, quarantined items, idempotency records
   pointing to them), insert one audit entry **without the plate** (item type, internal id, counts,
   who, when — spec Q3), and insert the files to remove into `file_deletion_outbox`.
2. At commit, the records and every signed URL stop working at once (the photo route checks the row).
3. A worker deletes the files (original + thumbnail) listed in the outbox, retrying until success,
   then deletes the outbox row; normally within seconds.

Compared with "delete files first": a failed transaction would leave records pointing to missing
files. Compared with deleting files inside the request after commit: a crash would leave orphans
forever. The outbox gives no dangling records and no permanent orphan files.

## D-5 Where the Responsable sees flagged items → **one "À vérifier" list (review items)**

Table `review_items` filled by database triggers when a flagged fact is written. Types are defined
**now, including those 005 will produce**, so 005 does not change this contract:
`visit_without_photo`, `exit_without_entry`, `nonstandard_plate`, `closed_on_reentry`,
`offline_clock_drift`, `sync_quarantined`. The Responsable opens an item (goes to the visit,
vehicle or quarantined item) and marks it resolved with an optional note. Screen built by
**Samer** in Gestion Visiteurs; it is also where 005's refused items are resolved.

## D-6 Time correction

Not planned (spec Q2, provisional; TODO(TIME_CORRECTION) open).
