# Quickstart & Validation: 006 Exports

Setup as in [001 quickstart](../001-auth-rbac/quickstart.md); the real backend image includes the
Typst binary and fonts. Contract: [contracts/](contracts/).

## Automated checks

| Command | Proves |
|---|---|
| `npm run test:contract -- --target=mock` / `--target=real` | this feature's contract |
| `npm test -w backend -- exports` | rows = search results for a filter matrix (SC-001); BOM, `;`, quoting, formula guard; no plate values in audit; files purged after expiry; queue limit; cancel |
| `npm run perf:exports -w backend` | 1 000-visit export ready < 10 s (SC-002); 75 000-visit CSV and PDF complete |
| `npm run e2e -w apps/supervisor -- export` | export from a search, progress, share sheet |

## Manual validation

1. From a search (e.g. Bloc 05, last month), export CSV → open the file in **Excel on Windows with
   French regional settings**: accents (é, è, à, ç) and Arabic text from the test data display
   correctly, one value per column (SC-005).
2. Same search as PDF → same rows, filters and date printed at the top, Arabic rendered right to
   left.
3. Compare the number of rows with the search total (SC-001).
4. Export an empty search → file states no results.
5. Start a large export, cancel it → status « annulé », no file.
6. Wait 1 h after an export → link and file gone.
7. With a guard token: `POST /v1/exports` → 403 (SC-003); `audit_log` has one entry per export
   without plate values.
