# Maestro flows — Gestion Visiteurs (001:T040)

Flows on the contract mock: `login`, `throttle`, `manual-logout`, `idle-logout` (60 s on the mock), `admin` (004: guards, contacts, own password), `monitoring` (003: search, vehicle history, deletion, « À vérifier »), `quarantine` (005: item refused at sync, resolve), `export` (006: export the search results, download, share).
`subflows/` and `scripts/` are helpers, not run on their own.

## Run them

1. Mock on the computer: `npm run mock` (port 4010); `npm run mock:rich` for the `monitoring` flow (60 days of history, flagged items).
2. Android emulator running, development build installed and connected to Metro:
   `npm run android -w @visiteurs/supervisor -- --api=mock` (the app reaches the mock at `10.0.2.2:4010`).
3. Install Maestro (https://maestro.mobile.dev), then from the repository root:
   `maestro test apps/supervisor/e2e`

Each flow resets the mock first (`POST /v1/__mock/reset`; override with `-e MOCK_URL=http://<host>:4010`).
Flows do not use `clearState` (it would forget the Metro server): they log out first if a session is open.
`idle-logout` really waits about 60 s: the idle timer runs in the app, not on the mock clock.

On a physical phone, start the app with `EXPO_PUBLIC_MOCK_URL=http://<PC LAN IP>:4010`.

## Against the real backend (T042)

Backend on the computer (Docker Desktop running), from the repository root:

```bash
copy backend\.env.example backend\.env     # then add SUPERVISOR_IDLE_TIMEOUT_MINUTES=1 (see below)
npm run db:up -w backend
npm run db:migrate -w backend
npm run db:seed -w backend
npm run dev -w backend                      # http://localhost:3000
```

App (no `/v1` in the URL, the client adds it; restart Metro with `-c` after changing it):

- Emulator: `EXPO_PUBLIC_API_URL=http://10.0.2.2:3000`; real phone: `http://<PC LAN IP>:3000`
  (allow Node on private networks in Windows Firewall).
- PowerShell: `$env:EXPO_PUBLIC_API_URL="http://10.0.2.2:3000"; npm start -w @visiteurs/supervisor -- --api=real -c`

Run the same flows, telling the helper script not to call the mock:

```bash
maestro test apps/supervisor/e2e -e API=real
```

Differences from the mock:

- No reset between flows (`/v1/__mock/reset` does not exist). The supervisor password is the seed
  one, `Responsable01`. The wrong-password counter belongs to the IP address + device, so after the
  `throttle` flow wait for the countdown to end (it is done when the flow passes) or restart the
  backend before running it again.
- `idle-logout`: the real idle timeout is 15 minutes. Put `SUPERVISOR_IDLE_TIMEOUT_MINUTES=1` in
  `backend/.env` and restart the backend; the flow waits up to 90 s. Only taps count as activity,
  not the dashboard's automatic refreshes.

### What the 004, 003 and 005 flows do on the real backend

The real seed is small (g01, g02, glocked, supervisor, two plates), so the flows adapt with `-e API=real`
(the default is `API=mock`):

- `admin`: creates a guard with a random identifier (the backend keeps it: after 7 runs the 10-guard
  limit is reached, so re-seed or deactivate them) and skips the limit check. Contacts and the
  wrong-current-password check run as on the mock.
- `monitoring`: searches `1234567`, deletes its most recent visit (run `npm run db:seed -w backend`
  before another run) and only opens « À vérifier ».
- `quarantine`: mock only. The real backend has an item to open once a guard phone syncs an offline
  item that breaks a rule (005:T027, T029).

