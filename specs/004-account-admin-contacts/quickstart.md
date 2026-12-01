# Quickstart & Validation: 004 Account Administration & Bloc Contacts

Setup as in [001 quickstart](../001-auth-rbac/quickstart.md). Contract: [contracts/](contracts/).

## Automated checks

| Command | Proves |
|---|---|
| `npm run test:contract -- --target=mock` / `--target=real` | mock and backend match this feature's contract |
| `npm test -w backend -- admin` | limit under 5 parallel creations at 8 active → exactly 2 succeed; reactivation at 10 → 409; restricted session matrix; reset revokes sessions; audit has no passwords (SC-005) |
| `npm test -w packages/contract -- password` | policy accepts/refuses the documented cases |
| `npm run e2e -w apps/guard -- first-login` | new guard must set a password before reaching Home |
| `npm run e2e -w apps/supervisor -- admin` | guards list, create, reset, deactivate, unlock, contacts |

## Manual validation

1. **§9-6 password**: Responsable resets `g01`'s password → old password refused at the next
   attempt (SC-001); `g01`'s open session gets « Session terminée »; `g01` signs in with the new
   one and must change it.
2. **§9-6 number**: change Bloc 05's number → on a guard phone, « Appeler le représentant » for a
   vehicle in Bloc 05 dials the new number (SC-002).
3. **Unlock**: lock `g02` with wrong passwords; Responsable sees « verrouillé jusqu'à HH:MM »,
   unlocks; `g02` signs in at once (SC-003).
4. **Create / limit**: create guards until 10 are active → the next creation is refused with the
   reason; deactivate one → creation possible again.
5. **Deactivate a signed-in guard**: its next action returns to login; login refused with the
   generic message; its past visits still show its identifier.
6. **Responsable own password**: change it in the app; sign out; old password refused.
7. **CLI reset**: follow `docs/operations/reset-responsable-password.md` on the server; old
   supervisor sessions end; `audit_log` has `system.supervisor_password_reset`.
8. **§9-7**: with a guard token, every route in this feature returns 403 (SC-006).
