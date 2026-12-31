# Acceptance: 003 Monitoring, Search & History

Manual validation steps from [quickstart.md](quickstart.md#manual-validation), recorded on real phones against the real backend (task T024, @Samer).

| | |
|---|---|
| Date | 2026-12-31 |
| Phone | Xiaomi Redmi Note 10S, Android 13, USB; taps played over adb by a script; guards other than the one named are HTTP clients on the PC |
| App | Gestion Visiteurs JavaScript from Metro inside the **guard's** development build (same native modules except `expo-sharing`, replaced by a stub), `--api=real`, branch `acceptance-final` |
| Backend | `src/server.ts` on the developer PC over USB, PostgreSQL 17 in Docker, seed data |

| Step | What to check | What was done | Result |
|---|---|---|---|
| 1 | Count matches open visits (SC-001) | Entry sent while the dashboard is open and nobody touches the phone | ✅ 6 → 7 = open visits in the database; new figure read 2.4–3.5 s after the entry, reading time of the script (about 2 s) included; the app polls every second. SC-002 (2 s) not timed apart |
| 2 | Find a vehicle in < 30 s (SC-003) | Date + partial plate typed in the filters | ✅ found. ⚠️ 56 s with the script's slow taps: the 30 s of SC-003 are to be timed by hand |
| 3 | Filters, alone and combined | Bloc, guard, present, exited, over 24 h, without photo, non-standard, re-entry, Bloc + present | ✅ same totals as the server; the 30 h vehicle is listed. Apartment, exit period and offline flag: server run only |
| 4 | Vehicle history, thumbnails, full photo | Record of a vehicle with two photos; then one entered with a real photo in Suivi Visiteurs on the same phone | ✅ thumbnails and full photo shown (after the fix below) |
| 5 | Deletion: photo, visit, whole history | Photo, visit and whole history deleted | ✅ three confirmations, « Photo supprimée », files gone from the disk, outbox empty |
| 6 | À vérifier: resolve with a note | « Sortie sans entrée » resolved with a note | ✅ leaves the open list, note shown in the resolved list |
| 7 | Guard token returns 403 (SC-006) | Guard token on the 20 supervisor-only routes (server run below) | ✅ 403 |

Found and fixed on the phone: **no photo was ever displayed** (the server's links are relative and the
app used them as they are; the mock sent absolute links, so the tests did not see it: the mock now
answers like the backend); « Fermer » of the photo and « Fermer » of the filters were under the Android
navigation bar, as was half of « Se déconnecter »; titles touched the status bar.

## Server run without a phone (T024 steps, T025)

2026-12-30/31, developer PC (Windows 11), branch `acceptance-final`: real backend (`src/server.ts`), PostgreSQL 17 in Docker, fresh migrated and seeded database, requests sent over HTTP by a script. **No phone and no app screen: this does not replace the phone run.**

| Step | What was done | Result |
|---|---|---|
| 1 | Entry by a guard, then the summary | ✅ count 1 → 2 = open visits, 39 ms; polling does not keep the session alive (001 step 5) |
| 2 | Search by date and partial plate | ✅ found, 24 ms |
| 3 | 12 filters alone and one combination, compared with SQL counts | ✅ all equal; « plus de 24 h » lists the 30 h vehicle |
| 4 | History, thumbnails, full photo, forged link | ✅ 200, 200, 403 |
| 5, T025 | Delete a photo, a visit, a whole history | ✅ files and thumbnails gone from the disk, `file_deletion_outbox` empty, `photoDeleted` shown, vehicle 404, no plate in the audit |
| 6 | Resolve an item with a note | ✅ leaves the open list |
| 7 | Guard token on the supervisor routes | ✅ 403 |

T025 « on the server »: checked on the PC; to repeat on the hosted server. Merged 2026-12-31 (pull request #73), contract tag `v1.1.0`.
