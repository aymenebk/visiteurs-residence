# Maestro flows — Suivi Visiteurs (001:T035)

Flows on the contract mock: `login`, `lockout` (g02), `logout-everywhere`, `revoked-session`.
`subflows/` and `scripts/` are helpers, not run on their own.

## Run them

1. Mock on the computer: `npm run mock` (port 4010).
2. Android emulator running, development build installed and connected to Metro:
   `npm run android -w @visiteurs/guard -- --api=mock` (the app reaches the mock at `10.0.2.2:4010`).
3. Install Maestro (https://maestro.mobile.dev), then from the repository root:
   `maestro test apps/guard/e2e`

Each flow resets the mock first (`POST /v1/__mock/reset`, from the computer at `localhost:4010`;
override with `-e MOCK_URL=http://<host>:4010`). Flows do not use `clearState`, which on a
development build would also forget the Metro server: they log out first if a session is open.

On a physical phone, start the app with `EXPO_PUBLIC_MOCK_URL=http://<PC LAN IP>:4010`.

T041 reruns the same flows with `--api=real` against the backend (`npm run db:migrate && npm run
db:seed`, same accounts): the mock-only steps (`reset`, `revoke`) are then replaced by a fresh seed
and a password change in the database.
