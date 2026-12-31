# Acceptance: 005 Offline Mode & Synchronization

Manual validation steps from [quickstart.md](quickstart.md#manual-validation), recorded on real phones against the real backend (tasks T028, @Aymene, and T029, @Samer).

## T028: guard side (@Aymene)

**Status: steps 1–5, 7 and 8 pass; review by all three pending.**

| | |
|---|---|
| Date | 2026-12-30 |
| Phone | Xiaomi Redmi Note 10S, Android 13, USB |
| App | development build loaded from Metro, `--api=real`, branch `005-aymene-offline-ui` |
| Backend | `npm run start -w backend` on the developer PC (`TEST_SUPPORT=true`), PostgreSQL 17 in Docker, `db:seed` data |
| How | taps played over adb by a script; server connections cut by a relay on the PC (the USB link stays up in airplane mode) |

| Step | What was done | Result |
|---|---|---|
| 1 | Real airplane mode: 3 entries and 2 exits, all with photos | ✅ « Hors connexion », 5 pending, 5 photos on the phone |
| 2 | App force-stopped, then phone rebooted, still in airplane mode | ✅ 5 pending and 5 photos after each; offline sign-in needed to reopen (FR-012) |
| 3 | Airplane mode off | ✅ network seen after 7.5 s; password asked once (offline sign-in, FR-012), then 5/5 on the server in 3.7 s, each applied once, photos stored, flagged offline, capture times kept; no photo left on the phone. Not « without touching the phone »: the password is required after an offline sign-in |
| 4 | Answer dropped after the server recorded an entry, network cut, then restored | ✅ entry received twice, applied once; 2 entries → 2 visits |
| 5 | Offline sign-out and sign-in of `g01`; 5 wrong passwords; `gnew`, never signed in on this phone | ✅ in; locked at the 5th, the right password refused while locked; `gnew` refused |
| 7 | Phone set 1 h ahead, offline entry, reconnection | ✅ one `offline_clock_drift` review item, time unchanged, warning shown in the app |
| 8 | Phone filled to 42 MB free, offline entry with a photo | ✅ refused, « Mémoire du téléphone pleine : rien n'a été enregistré. Libérez de l'espace. »; space freed → same entry accepted, then on the server with its photo |

Soak test on the real backend (`npm run soak:offline`, on Node, not on the phone): 100/100 items, 7 kills,
12 lost answers, 0 lost, 0 duplicates; clean run of 100 items in 3.7 s (SC-003: under 60).

Found and fixed during this run: queued items with a photo never left the phone (`expo/fetch` refuses
`{ uri }` parts; the engine now uses `photoUpload`); after setting the clock back, the retry could wait up
to an hour; with a network but no server the plate lookup now falls back to the phone's data; the last
button of a list was half under the navigation bar.

## T029: Responsable side (@Samer)

| | |
|---|---|
| Date | 2026-12-31 |
| Phone | Xiaomi Redmi Note 10S, Android 13, USB; taps played over adb by a script; guards other than the one named are HTTP clients on the PC |
| App | Gestion Visiteurs JavaScript from Metro inside the **guard's** development build (same native modules except `expo-sharing`, replaced by a stub), `--api=real`, branch `acceptance-final` |
| Backend | `src/server.ts` on the developer PC over USB, PostgreSQL 17 in Docker, seed data |

| Step | What to check | What was done | Result |
|---|---|---|---|
| 6 | Conflict: detail and resolve (Responsable side) | `g01` in Suivi Visiteurs on the phone, real airplane mode, offline sign-in, exit with a photo; `g02`'s online exit from the PC; airplane mode off | ✅ guard: « Refusés (1) » with plate and reason; Responsable (same phone, other app): plate, times, authors, photo and reason in « À vérifier », resolved with a note, no refused item left |

## T029 step 6, server run without a phone

2026-12-30/31, developer PC (Windows 11), branch `acceptance-final`: real backend (`src/server.ts`), PostgreSQL 17 in Docker, fresh migrated and seeded database, requests sent over HTTP by a script. **No phone and no app screen: this does not replace the phone run.**

| Step | What was done | Result |
|---|---|---|
| 6 | `g01` registers an exit offline, `g02` registers the same exit online, `g01`'s item is sent | ✅ quarantined (202, `NO_OPEN_VISIT`); detail with data, author and photo; resolved with a note |

## Background sync and offline lists, after T029

2026-12-31, Redmi Note 10S, guard development build, local backend, test data.

| What | What was done | Result |
|---|---|---|
| Wake-up by itself | App process closed, screen off, network back | ✅ Android started the job about 12 min later. ❌ Nothing was sent: the task was defined in `app/_layout.tsx`, which is never loaded without a screen. Fixed: defined in `index.ts` |
| Sending, after the fix | Same state, one entry with a photo waiting; the same job started by hand (`cmd jobscheduler run`) | ✅ on the server within 12 s, screen still off. The fixed version was not left to wake up by itself, nor tried in a release build |
| « Véhicules présents » and vehicle record in airplane mode | 59 vehicles online, then offline; one exit and one entry queued | ✅ same 59 with « données du … »; the vehicle that left is gone, the new one shows « hors ligne » |
