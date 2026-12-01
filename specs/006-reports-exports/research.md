# Research: 006 Exports of Search Results

**Date**: 2026-12-01 · **Plan**: [plan.md](plan.md) · **Spec**: [spec.md](spec.md)

Reused, not reopened: **PWD-1…PWD-6** ([001 research](../001-auth-rbac/research.md)); 001 R-8, R-9;
002 D-5 (no plates in URLs or audit), D-8 (additive contract); 003 D-2 (`VisitSearch` filters, POST
body), D-3 (signed URLs), `RESIDENCE_TIMEZONE`.

Criteria C1–C7 (constitution). Ratings ++ / + / 0 / −.

## D-1 PDF generation → **server-side with the Typst CLI**

| Criterion | Typst CLI (server) | pdfkit (server, Node) | Headless Chromium (server) | expo-print (on the phone) |
|---|---|---|---|---|
| French accents | ++ | ++ | ++ | ++ |
| Arabic (shaping + right-to-left), e.g. guard identifiers or optional Arabic labels | ++ built in | − no bidi, manual shaping | ++ | ++ |
| All results, not just one page (spec FR-002), e.g. 75 000 rows | + streams through large tables | + | 0 high memory on long HTML tables | − whole document in the phone's WebView memory |
| C4 | + seconds to a few minutes in a job | + | 0 | − ties up the phone |
| C7 deployment | + one static binary (~40 MB) + 2 fonts in the API image | ++ npm only | − ~300 MB browser, sandbox flags | ++ nothing on the server |
| C6 | 0 small template language to learn | + | + HTML/CSS | + HTML/CSS |

**Decision**: Typst CLI, invoked by the export worker with the rows as a JSON file and a versioned
template (`backend/src/exports/templates/visits.typ`). Fonts bundled: Noto Sans and Noto Naskh
Arabic. pdfkit is rejected for Arabic, Chromium for image size and memory, on-device for FR-002 with
large exports.

## D-2 Large exports → **background job with progress, cancel and a signed download**

| | Synchronous streamed response | Background job + download |
|---|---|---|
| Progress / cancel (spec edge case) | − | ++ |
| Phone sleeps or network drops mid-export | − start again | ++ download later |
| PDF (needs the whole data before rendering) | − long request, proxy timeouts | ++ |
| Complexity | ++ | 0 job table + worker |

**Decision**: every export (CSV and PDF) is a job: `POST /v1/exports` → `202 { exportId }`, poll
`GET /v1/exports/{id}` for progress, then download through a 10-minute signed URL. Worker: rows in
table `export_jobs` claimed with `FOR UPDATE SKIP LOCKED` (compared with `pg-boss`: a dependency for
one job type; and Redis-based queues: a new service, C7 −). Concurrency 1; at most 3 queued jobs.
Files are deleted **1 hour** after completion or as soon as the Responsable deletes the job
(exports contain personal data) — **[REC 2026-12-01]**, spec FR-011, to revisit when
TODO(LEGAL_BASIS) is resolved.

The data query reuses 003's search builder with the same filters, read in one REPEATABLE READ
transaction so the export is a consistent snapshot of what the search matched.

## D-3 CSV that opens correctly in Excel (spec Q1) — `;`, UTF-8 BOM, French-locale Excel, no `sep=` line: [DECISION 2026-12-01]

- **UTF-8 with BOM** (`EF BB BF`): Excel then reads French accents and Arabic correctly
  (decision from the clarification; encoding details settled here).
- **Separator `;`**, compared with `,`: Excel uses the regional list separator; with French
  regional settings it is `;`, and a comma file lands in column A. A `sep=;` first line is rejected:
  Excel then ignores the BOM. Known limit: Excel with English regional settings shows `;` files in
  one column (Data → From Text fixes it); documented in the export screen help.
- CRLF line endings; every field quoted; `"` doubled.
- **Formula injection guard**: values starting with `=`, `+`, `-`, `@`, tab or CR are prefixed
  with `'`.
- Dates `AAAA-MM-JJ HH:MM` in `RESIDENCE_TIMEZONE`; status in French (« présent » / « sorti »).
- Lines 1–2: `Export du;<date>` and `Filtres;<readable filters>` (spec FR-008), then an empty line,
  then the header: `Matricule;Bloc;Appartement;Entrée;Sortie;Gardien entrée;Gardien sortie;Statut`.

## D-4 Saving the file on the phone (Samer)

Download with `expo-file-system`, then the Android share sheet via `expo-sharing` (save to Files,
send by e-mail…), compared with opening the URL in the browser (would leave the file in the browser's
downloads with no control). Both modules are maintained by Expo.

## D-5 Audit without plates

`export.requested` / `export.completed` / `export.downloaded` / `export.deleted` with format, row
count and filters — the plate fragment is recorded as `plateContains: "(présent)"`, never its value
(002 D-5).
