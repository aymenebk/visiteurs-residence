# Implementation Plan: Exports of Search Results

**Branch**: `006-reports-exports` | **Date**: 2026-12-01 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/006-reports-exports/spec.md`

## Summary

From any search in Gestion Visiteurs, the Responsable exports all matching visits as CSV or PDF.
Each export is a background job on the server (progress, cancel), reusing 003's search filters on a
consistent snapshot, and is downloaded through a 10-minute signed URL, then shared or saved with the
Android share sheet. CSV is UTF-8 with BOM, `;`-separated, so it opens correctly in Excel with French
accents and Arabic text. PDF is rendered on the server with Typst, which handles Arabic right to
left. Exports contain data only, are restricted to the Responsable, logged without plate values, and
deleted from the server one hour after completion.

## Technical Context

**Language/Version**: unchanged.

**Primary Dependencies**: PWD-1…PWD-6 reused. New: Typst CLI binary + Noto Sans / Noto Naskh Arabic
fonts in the API image (D-1); `expo-sharing` in the supervisor app (D-4).

**Storage**: PostgreSQL table `export_jobs`; export files under a separate `exports/` prefix of the
file store, purged after 1 h.

**Testing**: as before; plus byte-level CSV tests, a filter-matrix row comparison, and an export
performance test.

**Target Platform / Project Type**: unchanged.

**Performance Goals**: 1 000 visits ready < 10 s p95 (SC-002); a 12-month export (~75 000 visits)
completes as a job without blocking other requests.

**Constraints**: no photos; Responsable only; same filters as 003; no plate values in audit or URLs;
files short-lived.

**Scale/Scope**: occasional use by 1 Responsable; 5 endpoints.

No NEEDS CLARIFICATION remain.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle / rule | Status | How |
|---|---|---|
| [CDC-OPT §4.7] export of search results, PDF or Excel/CSV | ✅ | CSV + PDF (spec Q1) |
| III. Responsable only | ✅ | permission rows; RBAC test |
| IV. Personal data limited; every action logged | ✅ | signed 10-min URLs; files purged after 1 h; audit without plate values (D-5); TODO(LEGAL_BASIS) still open |
| IV. Retention rules (CDC §10) unaffected | ✅ | exports are copies; deleting visits does not touch already-downloaded files (documented in the export screen) |
| VI. Additive contract, stable codes, contract tests | ✅ | this feature's contract |
| VII. French; (Arabic optional) | ✅ | French headers; Arabic data rendered correctly |
| Open decisions compared (≥ 2 options) | ✅ | D-1 PDF (4 options), D-2 job vs synchronous, D-3 separator |
| Minimal dependencies | ✅ | Typst binary, `expo-sharing` |

**Post-design re-check**: ✅ no violation.

## Project Structure

### Documentation

```text
specs/006-reports-exports/
├── plan.md  research.md  data-model.md  quickstart.md
└── contracts/  exports.openapi.yaml  changes.md
```

### Source Code (changes only)

```text
packages/contract/src/   exports.ts  permissions.ts  errors.ts (+2 codes)
packages/contract/mock/  timed jobs, fixture CSV (accents + Arabic) and PDF
backend/
├── Dockerfile           # + Typst binary and fonts
└── src/exports/         # routes, job table, worker (SKIP LOCKED), CSV writer, Typst runner,
                         #   templates/visits.typ, purge
apps/supervisor/app/exports/   # (Samer) export button on search results, format choice,
                               #   progress, cancel, download + share sheet, recent exports
```

**Structure Decision**: unchanged monorepo. Export generation is entirely server-side.

## Parallel Development

Aymene has no work in this feature beyond reviews; his capacity goes to 005 hardening (soak tests,
low-end phone checks).

### Before the freeze

| Elhassane | Aymene | Samer |
|---|---|---|
| CSV writer with byte-level tests (BOM, `;`, quoting, formula guard) | Review `mobile-core` changes | Export UI with fake jobs: format choice, progress, recent exports |
| Typst template + fonts in the image; render 75 000 fake rows | 005 soak/low-end phone tests | Download + share sheet with a fixture file |
| `export_jobs` table, worker, purge | | |

### Step 1 — Contract freeze

**Batch 3 (006)** — needs only 003's frozen `VisitSearch` schema, not 005's freeze (constitution
v1.1.2 [REC]). Review `exports.openapi.yaml` and `changes.md`; Elhassane writes Zod schemas; PR
approved by all three; version number assigned in merge order. **Samer** then writes 006's
contract tests and mock extension, reviewed by Elhassane.

### After the freeze

| Elhassane | Aymene | Samer |
|---|---|---|
| Routes, snapshot query via 003's search builder, signed download, audit | — | Wire UI to the mock, then real |
| Contract suite `--target=real`; filter-matrix row comparison; perf test | | Jest + Maestro export flow |

### Integration checkpoints

| Checkpoint | Condition | Then |
|---|---|---|
| **CP1** | contract merged; suite green on mock | supervisor export UI on the mock |
| **CP2** | suite green on real; CSV byte tests and perf test green | UI switches to real |
| **CP3** | quickstart steps 1–7, including opening the CSV in Excel with French settings | merge to `main`, tag the contract version (merge order) |

## Complexity Tracking

| Addition | Why needed | Simpler alternative rejected because |
|---|---|---|
| Typst binary in the API image | Arabic right-to-left in PDFs and exports of every row (FR-002) | pdfkit cannot lay out Arabic; Chromium is far heavier; on-device cannot hold large exports |
| Job table + worker | Progress, cancel, PDF needs all rows before rendering | A synchronous request times out on large exports and cannot be cancelled |
