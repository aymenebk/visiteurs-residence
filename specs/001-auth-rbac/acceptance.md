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

## T044: Gestion Visiteurs (supervisor app), steps 4, 5 (@Samer)

To fill.

## T045: backend, steps 7, 9 (@Elhassane)

To fill.
