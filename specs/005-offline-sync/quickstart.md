# Quickstart & Validation: 005 Offline Mode & Synchronization

Setup as in [001 quickstart](../001-auth-rbac/quickstart.md). Contract: [contracts/sync.md](contracts/sync.md).

## Automated checks

| Command | Proves |
|---|---|
| `npm run test:contract -- --target=mock` / `--target=real` | this feature's contract, and 002's endpoints unchanged |
| `npm test -w backend -- offline` | replay with same key → one record; attribution rules; drift flag at 5 min; quarantine reasons; exit before entry |
| `npm test -w apps/guard -- queue` | FIFO, state machine, crash between "sending" and the answer → no duplicate |
| `npm run e2e -w apps/guard -- offline` (Maestro, airplane mode) | offline entries/exits, indicator, reconnection sync |
| `npm run soak:offline -w apps/guard` | 100 items with app kills, a reboot and an interrupted sync → 0 lost, 0 duplicates (SC-001, SC-002) |

## Manual validation

1. **Offline capture**: airplane mode → « Hors ligne · N en attente »; register 3 entries and 2
   exits (with photos) → accepted, pending count 5.
2. **Restart**: force-stop the app, reboot the phone → still 5 pending, photos present.
3. **Sync**: network back → all 5 synced within 1 min (SC-003) without touching the phone;
   Gestion Visiteurs shows them, flagged « hors ligne », with capture times.
4. **Interrupted sync**: cut the network halfway; restore → no duplicates on the server.
5. **Offline sign-in**: `g01` signs out offline, signs in offline with the right password → works;
   5 wrong passwords → locked 15 min on the phone. A guard who never signed in on this phone →
   refused until online.
6. **Conflict**: guard A offline registers the exit of a vehicle; guard B online registers the
   same exit; A reconnects → A sees the item in « Refusés »; the Responsable sees it in « À
   vérifier », opens the detail (data, photo, reason) and resolves it.
7. **Wrong clock**: set the phone 1 h late, register offline, reconnect → item flagged
   `offline_clock_drift`; time not changed.
8. **Storage**: fill the phone to < 50 MB free → capture refused with a message.
