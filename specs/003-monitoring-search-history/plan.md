# Implementation Plan: Monitoring, Search & Visit History

**Branch**: `003-monitoring-search-history` | **Date**: 2026-12-01 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/003-monitoring-search-history/spec.md`

## Summary

The Responsable's dashboard shows vehicles present, entries today and open review items, refreshed
by a 1-second poll of a versioned summary (`304` when unchanged), which does not count as user
activity. Search uses combinable filters sent in a POST body, a trigram index for partial plates
and keyset pagination. Vehicle history shows entry/exit photos through 10-minute signed URLs, with
thumbnails generated on first request. Deleting a photo, a visit or a whole vehicle history removes
the records in one transaction and the files through an outbox worker, and writes an audit entry
without the plate. An « À vérifier » list gathers every flagged item, including the types 005 will
produce. Time correction is not planned (TODO(TIME_CORRECTION)).

## Technical Context

**Language/Version**: unchanged (TypeScript strict, Node.js 24 LTS).

**Primary Dependencies**: PWD-1…PWD-6 reused. New: `sharp` (thumbnails), PostgreSQL extension
`pg_trgm`. No new mobile dependency.

**Storage**: PostgreSQL — indexes, `review_items`, `file_deletion_outbox`, version sequence;
`PhotoStore` (002) gains thumbnails.

**Testing**: as 001/002; plus a search performance test on a generated 12-month dataset.

**Target Platform / Project Type**: unchanged.

**Performance Goals**: dashboard change visible ≤ 2 s p95 (SC-002); first search page ≤ 2 s p95 on
12 months of data (SC-004); thumbnail ≤ 300 ms after first generation.

**Constraints**: refreshes without `X-User-Interaction`; no plates in URLs or audit; signed photo
URLs only in supervisor responses; additive contract.

**Scale/Scope**: ~75 000 visits/year, 1 Responsable, 9 endpoints.

No NEEDS CLARIFICATION remain. Configuration added: `RESIDENCE_TIMEZONE` (required, no default:
the CDC does not name the country), `PHOTO_URL_SECRET`, `PHOTO_URL_TTL_SECONDS=600`.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle / rule | Status | How |
|---|---|---|
| I. Supervisor features in Gestion Visiteurs only | ✅ | all routes supervisor-only |
| III. Strict separation; guard cannot reach admin/consultation | ✅ | permission rows; RBAC test; photo links never in guard responses |
| III. Auto-logout on inactivity still holds | ✅ | polling without `X-User-Interaction` (D-1) |
| IV. Photos viewable by the Responsable; retained until deleted by the Responsable; every action logged | ✅ | signed URLs; no automatic purge; audit entries |
| IV. Personal data access limited | ✅ | signed URLs expire in 10 min; deletion removes plates everywhere incl. idempotency records (D-4) |
| VI. Additive contract, stable codes, contract tests | ✅ | additive contract; changes.md |
| VII. Dashboard, combinable search incl. duration > N h, present list, 2 s | ✅ | D-1, D-2 |
| VIII. §9 criterion 5 | ✅ | quickstart 1–2 |
| Open decisions compared (≥ 2 options, C1–C7) | ✅ | D-1 updates, D-2 indexing/paging, D-3 photo serving |
| TODO(TIME_CORRECTION) respected | ✅ | not planned |
| Minimal dependencies | ✅ | `sharp` only |

**Post-design re-check**: ✅. The outbox worker is the one added mechanism; justified below.

## Project Structure

### Documentation

```text
specs/003-monitoring-search-history/
├── plan.md  research.md  data-model.md  quickstart.md
└── contracts/  monitoring.openapi.yaml  changes.md
```

### Source Code (changes only)

```text
packages/contract/src/   monitoring.ts  search.ts  review.ts  (Movement.photo additive)
packages/contract/mock/  seeded 60-day history, review items of every type, version counter
packages/contract/tests/ suite for the 9 endpoints

backend/src/
├── db/                  # pg_trgm, indexes, review_items + triggers, outbox, version sequence,
│                        #   photo_deleted columns, idempotency_records.resource_id
├── monitoring/          # summary + ETag
├── search/              # filter → SQL, keyset cursor, total
├── photos/              # signed URLs, thumbnail generation (sharp), photo route
├── deletion/            # 3 scopes, transaction + outbox; worker
└── review/

packages/mobile-core/src/ui/   # (Samer) DataTable/list row, FilterSheet, DateRangePicker,
                               #   ConfirmDialog, PhotoViewer
apps/supervisor/app/           # (Samer) dashboard (polling hook), present list, search,
                               #   vehicle history, deletion, « À vérifier »
```

**Structure Decision**: unchanged monorepo (PWD-4).

## Parallel Development

Aymene has no guard-app work in 003; his track carries 005's preparatory work and reviews.

### Before the freeze

| Elhassane | Aymene | Samer |
|---|---|---|
| Migrations: pg_trgm, indexes, `review_items` + triggers on 002 tables, outbox, version sequence | **Offline storage spike for 005**: expo-sqlite queue skeleton, photo files in the document directory | Dashboard, present list, search and history screens with fake data |
| 12-month dataset generator for the performance test | Review `mobile-core` components (required reviewer) | `mobile-core`: FilterSheet, DateRangePicker, ConfirmDialog, PhotoViewer |
| Thumbnail + signed-URL module | | Polling hook (foreground only, no interaction header) |

### Step 1 — Contract freeze

**Batch 2 (003 + 004 + 005)** — frozen together, after batch 1's freeze but without waiting for
002's backend (constitution v1.1.2 [REC]). Review `monitoring.openapi.yaml` and `changes.md`;
Elhassane writes the Zod schemas; PR to `packages/contract` approved by all three; version number
assigned in merge order. **Samer** then writes 003's contract tests and mock extension, reviewed by
Elhassane.

### After the freeze

| Elhassane | Aymene | Samer |
|---|---|---|
| Summary/ETag, search, history, photo route, deletion + worker, review routes | 005 spikes continue; review Samer's `mobile-core` PRs | Wire all screens to the mock; deletion confirmations; review list and resolve |
| Contract suite `--target=real`; deletion and signature tests; search perf test | | Jest + Maestro flows on the mock |

### Integration checkpoints

| Checkpoint | Condition | Then |
|---|---|---|
| **CP1** | contract merged; suite green on mock | supervisor app built on the mock |
| **CP2** | suite green on real backend; perf test ≤ 2 s; deletion tests green | supervisor app switches to real |
| **CP3** | quickstart manual steps 1–7 pass with a real guard phone feeding data | merge to `main`, tag the contract version (merge order) |

## Complexity Tracking

| Addition | Why needed | Simpler alternative rejected because |
|---|---|---|
| `file_deletion_outbox` + worker | Records and files must disappear together, without orphans (planning rule) | Deleting files in the request can leave orphans after a crash; deleting first can leave dangling records |
| `review_items` with types for 005 | One place to see all flagged items; 005 must not change the contract | Separate lists per flag multiply screens and endpoints |
