# Contract notes: 006 (additive; version number assigned in merge order)

## Endpoints added

| Endpoint | Roles |
|---|---|
| `POST /v1/exports` | supervisor |
| `GET /v1/exports` | supervisor |
| `GET /v1/exports/{exportId}` | supervisor |
| `DELETE /v1/exports/{exportId}` | supervisor |
| `GET /v1/export-files/{exportId}` | signed URL (no bearer) |

## Schemas

Added: `ExportJob`, export request (reuses 003's `VisitSearch` minus `cursor`/`limit`). Nothing
changed.

## New error codes

`EXPORT_NOT_FOUND` (404), `EXPORT_QUEUE_FULL` (409). Reused: `SEARCH_INVALID`, `SIGNATURE_INVALID`.

## File formats (documented in the contract package README)

- CSV: UTF-8 with BOM, `;`, CRLF, all fields quoted, formula guard, 2 header lines (date, filters),
  blank line, column header — research D-3.
- PDF: A4 landscape, title, production date, filters, table with the same columns, page numbers.
- Never photos (spec Q2).

## Mock extension

Jobs complete after ~3 s with progress steps; files served from fixtures: a CSV containing French
accents and Arabic text, and a 3-page PDF; `EXPORT_QUEUE_FULL` on a 4th job.
