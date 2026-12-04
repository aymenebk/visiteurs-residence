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

On a physical phone, start Metro with `EXPO_PUBLIC_MOCK_URL=http://<PC LAN IP>:4010` and connect the
installed development build to `http://<PC LAN IP>:8081`. Without a cable, use Android wireless
debugging (`adb pair <ip:pairing-port> <code>`, then `adb connect <ip:port>`) and run
`maestro --device <ip:port> test apps/guard/e2e`. On Samsung phones turn off **Predictive text** in
the Samsung Keyboard settings: its suggestions mix into what Maestro types.

Last run (2026-12-04, Samsung Galaxy A15 `SM-A155F` over wireless adb, mock): 4/4 flows pass
(`login`, `logout-everywhere`, `revoked-session` before the `hideKeyboard` step was added to
`subflows/login.yaml`, `lockout` after it).
Over Wi-Fi each flow takes about 4 minutes (`launchApp` alone about 2).

## Against the real backend (001:T041)

The same flows, unchanged. `scripts/real-control.mjs` serves the mock's two controls on the real
database (development only): `reset` clears login attempts and reseeds (`db:seed` accounts), `revoke`
ends g01's open sessions as a password change does.

1. Database and backend: `npm run db:up -w backend && npm run db:migrate -w backend`, then
   `npm run start -w backend` (port 3000).
2. Controls: `npx tsx --env-file=backend/.env apps/guard/e2e/scripts/real-control.mjs` (port 4011).
3. Metro: `EXPO_PUBLIC_API_URL=http://<PC LAN IP>:3000 npm run start -w @visiteurs/guard -- --api=real`.
4. `maestro test -e MOCK_URL=http://localhost:4011 apps/guard/e2e`

The flows set no `MOCK_URL` of their own: a value in a flow's `env:` would win over `-e`, and the
controls would silently go to a mock left running on 4010.

Last run (2026-12-04, same phone, backend on PostgreSQL 17 in Docker): 4/4 flows pass.
