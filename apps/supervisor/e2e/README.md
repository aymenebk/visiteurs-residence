# Maestro flows — Gestion Visiteurs (001:T040)

Flows on the contract mock: `login`, `throttle`, `manual-logout`, `idle-logout` (60 s on the mock).
`subflows/` and `scripts/` are helpers, not run on their own.

## Run them

1. Mock on the computer: `npm run mock` (port 4010).
2. Android emulator running, development build installed and connected to Metro:
   `npm run android -w @visiteurs/supervisor -- --api=mock` (the app reaches the mock at `10.0.2.2:4010`).
3. Install Maestro (https://maestro.mobile.dev), then from the repository root:
   `maestro test apps/supervisor/e2e`

Each flow resets the mock first (`POST /v1/__mock/reset`; override with `-e MOCK_URL=http://<host>:4010`).
Flows do not use `clearState` (it would forget the Metro server): they log out first if a session is open.
`idle-logout` really waits about 60 s: the idle timer runs in the app, not on the mock clock.

On a physical phone, start the app with `EXPO_PUBLIC_MOCK_URL=http://<PC LAN IP>:4010`.

T042 reruns the same flows with `--api=real` against the backend (`npm run db:migrate && npm run
db:seed`); the mock-only `reset` step is then replaced by a fresh seed.
