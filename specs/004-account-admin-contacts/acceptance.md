# Acceptance: 004 Account Administration & Bloc Contacts

Manual validation steps from [quickstart.md](quickstart.md#manual-validation), recorded on real phones against the real backend (task T027, @Samer).

| | |
|---|---|
| Date | 2026-12-31 |
| Phone | Xiaomi Redmi Note 10S, Android 13, USB; taps played over adb by a script; guards other than the one named are HTTP clients on the PC |
| App | Gestion Visiteurs JavaScript from Metro inside the **guard's** development build (same native modules except `expo-sharing`, replaced by a stub), `--api=real`, branch `acceptance-final` |
| Backend | `src/server.ts` on the developer PC over USB, PostgreSQL 17 in Docker, seed data |

| Step | What to check | What was done | Result |
|---|---|---|---|
| 1 | Reset a guard password (§9-6) | `g01`'s password reset while signed in | ✅ session `SESSION_REVOKED`, old password refused, the new one must be changed |
| 2 | Change a Bloc number (§9-6) | Bloc 05's number changed | ✅ « Contact enregistré. », a guard session gets the new number at once (dialer checked in T026) |
| 3 | Unlock a locked guard | `g02` locked by 5 wrong passwords | ✅ « Bloqué jusqu'à 01:10 », unlocked, signs in at once |
| 4 | Create guards up to the limit of 10 | 10th and 11th active guards | ✅ 10th created; « Limite atteinte : 10 gardiens actifs au maximum. »; possible again after one deactivation |
| 5 | Deactivate a signed-in guard | `g02` deactivated while signed in | ✅ next action `SESSION_REVOKED`, generic login refusal; past visits: server run |
| 6 | Responsable own password | Password changed, signed out | ✅ old password refused on the phone, new one accepted |
| 8 | Guard token returns 403 (§9-7, SC-006) | Guard token on the 20 supervisor-only routes (server run below) | ✅ 403 |

## Server run without a phone (T027 steps, T028)

2026-12-30/31, developer PC (Windows 11), branch `acceptance-final`: real backend (`src/server.ts`), PostgreSQL 17 in Docker, fresh migrated and seeded database, requests sent over HTTP by a script. **No phone and no app screen: this does not replace the phone run.**

| Step | What was done | Result |
|---|---|---|
| 1 | Reset `g01`'s password | ✅ open session `SESSION_REVOKED`, old password 401, new one restricted until changed |
| 2 | Change Bloc 05's number | ✅ next guard request returns the new number |
| 3 | Lock `g02`, unlock | ✅ 423, `lockedUntil` shown, then signs in at once |
| 4 | Create up to 10 active guards | ✅ 11th refused (`ACTIVE_GUARD_LIMIT`); possible after one deactivation |
| 5 | Deactivate the signed-in `g01` | ✅ next action refused, generic login error, past visits still show `g01` |
| 6 | Change the Responsable's password | ✅ old 401, new 200 |
| 7, T028 | `admin:reset-supervisor-password` in an interactive terminal: different entries, weak password, valid password | ✅ first two change nothing; the third ends the 2 open sessions; password never displayed; `system.supervisor_password_reset` in the audit |
| 8 | Guard token on the supervisor routes | ✅ 403 |

T028 « on the server »: run on the PC, outside Docker; to repeat in the container of the hosted server. Merged 2026-12-31 (pull request #73), contract tag `v1.1.0`.
