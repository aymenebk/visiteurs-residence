# Acceptance: 001 Authentication & RBAC

Manual validation steps from [quickstart.md](quickstart.md#manual-validation-maps-to-the-specs-success-criteria),
recorded on real phones against the real backend. Each owner fills in their own rows (tasks T043, T044,
T045).

## T043: Suivi Visiteurs (guard app), steps 1, 2, 3, 6, 8 (@Aymene)

| | |
|---|---|
| Date | 2026-12-04 |
| Phone | Samsung Galaxy A15 (`SM-A155F`), Android 16 (API 36) |
| App | development build, `--api=real`, commit `e783994` (branch `001-aymene-maestro-flows`), Wi-Fi |
| Backend | `npm run start -w backend` on the developer PC, PostgreSQL 17 in Docker, contract 1.0.0, `db:seed` accounts; `GUARD_LOCKOUT_MINUTES=1` for step 3 only (as the quickstart allows) |
| Revocation (step 6) | `POST /v1/__mock/revoke?guard=g01` on `apps/guard/e2e/scripts/real-control.mjs`: ends g01's open sessions with `end_reason = password_changed`, as a password change does |

| Step | Criterion | What was done | Result |
|---|---|---|---|
| 1 | SC-001 | `g01` / `Gardien01` → home screen | ✅ about 1 s (target < 15 s) |
| 2 | SC-003 | `g01`/wrong, `nobody`/wrong, `nobody`/`Gardien01` | ✅ same message all three times: « Identifiant ou mot de passe incorrect. » |
| 3 | SC-004, SC-009 | `g02` (seeded at 4 failures) / wrong → correct password at once → correct password after 1 min | ✅ « Accès temporairement bloqué… » on the wrong password; correct password still refused while locked; accepted after the lockout |
| 6 | SC-005 | `g01` signed in, session revoked on the server, then « Véhicules présents » | ✅ back to login with « Session terminée. Veuillez vous reconnecter. » |
| 8 | FR-004 | « Se déconnecter » looked for on every signed-in screen | ✅ present on all 10: home, entry, exit, vehicle search, vehicle record (`1234567.123.16`), present vehicles, Bloc list, call a Bloc, capture screen, OCR spike |

Automated counterpart: the four Maestro flows of `apps/guard/e2e/` pass on the same phone against the
mock (T035) and the real backend (T041); see `apps/guard/e2e/README.md`. The flow
`logout-everywhere` still covers only the home screen; step 8 above checked the 002 screens by hand.

## T044: Gestion Visiteurs (supervisor app), steps 4, 5

| | |
|---|---|
| Date | 2026-12-31 |
| Phone | Xiaomi Redmi Note 10S, Android 13, USB (device A); device B is an HTTP client on the PC |
| App | Gestion Visiteurs JavaScript from Metro inside the **guard's** development build (same native modules except `expo-sharing`, replaced by a stub), `--api=real`, branch `acceptance-final` |
| Backend | `src/server.ts` on the developer PC over USB, PostgreSQL 17 in Docker, seed data; idle limit 1 min for step 5 only |

| Step | Criterion | What was done | Result |
|---|---|---|---|
| 4 | SC-010 | Wrong passwords typed on the phone, then the right one from device B | ✅ growing waits on the screen (2, 10, 26, 58 s as read by the script); device B signs in at once meanwhile |
| 5 | SC-006 | Signed in, phone left alone (`idle-logout`) | ✅ « Session expirée. Veuillez vous reconnecter. » after 1 min; the server answers `SESSION_EXPIRED` to the old token (T045) |

T042: `login`, `manual-logout` and `idle-logout` pass on the real backend. `throttle` does not suit the
script used in place of Maestro (it types too slowly); step 4 covers it.

## T045: backend, steps 7, 9

2026-12-30/31, developer PC (Windows 11), branch `acceptance-final`: real backend (`src/server.ts`), PostgreSQL 17 in Docker, fresh migrated and seeded database, requests sent over HTTP by a script. **No phone and no app screen: this does not replace the phone run.**

| Step | What was done | Result |
|---|---|---|
| 7 (SC-002) | `tests/rbac` in the backend suite, then a guard token on the 20 supervisor-only routes of the running server | ✅ suite passes; 20/20 answer 403 `FORBIDDEN_ROLE` |
| 9 (SC-008) | `audit_log` after the whole run of 001–006 | ✅ 97 rows, one per event type exercised; the 9 passwords and phone number used and every session token searched in the rows: none found |

Server side of T044, still to be done on phones: step 4, growing wait on device A (2 s, 4 s) while device B signs in at once; step 5, with a 1 min idle limit the session ends after 60 s (`SESSION_EXPIRED`) although the summary was polled 12 times.

Merged 2026-12-31 (pull request #73), contract tag `v1.0.0`.
