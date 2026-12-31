# Acceptance: 006 Exports

Manual validation steps from [quickstart.md](quickstart.md#manual-validation), recorded on real phones against the real backend (task T016, @Samer).

| | |
|---|---|
| Date | 2026-12-31 |
| Phone | Xiaomi Redmi Note 10S, Android 13, USB; taps played over adb by a script; guards other than the one named are HTTP clients on the PC |
| App | Gestion Visiteurs JavaScript from Metro inside the **guard's** development build (same native modules except `expo-sharing`, replaced by a stub), `--api=real`, branch `acceptance-final` |
| Backend | `src/server.ts` on the developer PC over USB, PostgreSQL 17 in Docker, seed data |

| Step | What to check | What was done | Result |
|---|---|---|---|
| 1 | CSV opens correctly in Excel on Windows, French settings (SC-005) | CSV created on the phone (6 777 visits) and the server run's CSV with an Arabic plate, each opened as a file argument of Excel (Office12) with Windows in French format | ✅ 8 columns, accents and Arabic correct. Dates show as `#####` until the column is widened, Bloc `05` shows as `5`. Share sheet: real debug build of this app (EAS, arm64), « Télécharger et partager » opens Android's « Partager l'export » with the CSV (WhatsApp, Gmail, Print…); closed without sending |
| 2 | PDF: same rows, filters, date, Arabic right to left | PDF of the same search | ✅ 6 777 rows; layout looked at in the server run |
| 3 | Row count equals the search total (SC-001) | Bloc 05, 74 892 visits in the database | ✅ search 6 777 = export 6 777 |
| 4 | Empty search states no results | Search without result | ✅ « Aucun résultat. », export not offered |
| 5 | Cancel a large export: status « annulé », no file | PDF of all 74 892 visits, cancelled | ✅ « Annulé », nothing to download |
| 6 | Link and file gone after 1 h | Server run below (end time moved) | ✅ 404, file gone; not waited 1 h on the phone |
| 7 | Export from an existing search in < 30 s (SC-004) | From the filtered search to « Prêt » | ✅ 10 s with the script's slow taps |

## Server run without a phone (T016 steps, T017)

2026-12-30/31, developer PC (Windows 11), branch `acceptance-final`: real backend (`src/server.ts`), PostgreSQL 17 in Docker, fresh migrated and seeded database, requests sent over HTTP by a script. **No phone and no app screen: this does not replace the phone run.**

| Step | What was done | Result |
|---|---|---|
| 1 | CSV of Bloc 05 over one month (74 884 visits in the database), imported in Excel 16 for Windows as UTF-8 with `;` | ✅ accents and Arabic correct, 8 columns. The PC was not in French settings here; done since, see step 1 above |
| 2 | Same search as PDF | ✅ 602 rows, 19 pages, filters and date at the top, Arabic right to left (first page looked at) |
| 3 | Rows against the search total | ✅ 602 = 602 |
| 4 | Search without result | ✅ PDF: « Aucun passage ne correspond aux filtres. »; CSV: filters and header, no row. The app does not offer the export when the total is 0 (`SearchScreen.tsx`), as the spec allows |
| 5 | Export of everything, cancelled while running | ✅ `cancelled`, no download, no file |
| 6 | Expiry: kept 60 min; end time then moved to now in the database instead of waiting 1 h | ✅ job 404, link 404, file gone in 2 s |
| 7, T017 | Guard token on `POST /v1/exports`; audit | ✅ 403; one `export.requested` per export, no plate |
| SC-004 | CSV from an existing search | ✅ 0.2 s on the server (app side to do); all 74 884 visits in 2.3 s |

Typst 0.15.1. Merged 2026-12-31 (pull request #73), contract tag `v1.2.0`.

Exported files on the phone (2026-12-31, real build): the earlier file is deleted on the sign-in screen and
before a new export; the last one stays in the app's private storage until then.
