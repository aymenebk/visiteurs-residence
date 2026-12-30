# Maestro flows — Suivi Visiteurs (001:T035, 002:T025)

Flows on the contract mock:

| Flow | Feature | What it proves |
|---|---|---|
| `login`, `lockout` (g02), `logout-everywhere`, `revoked-session` | 001 | sign-in, lockout, logout, revoked session |
| `first-login` (gnew) | 004 US5 | a new guard must choose a password before Home; the old one is refused afterwards |
| `entry-first-visit` | 002 US1 | « sans photo » entry of a new plate, Bloc + Apartment required, then in the present list |
| `entry-known-with-photo` | 002 US1, US3 | real camera photo uploaded; last destination prefilled (`1234567.123.16`) |
| `entry-already-present` | 002 US4 | « Déjà présent » for `7654321.456.16`, new entry closes the previous visit |
| `exit` | 002 US2 | open visit shown and closed; vehicle leaves the present list |
| `exit-without-entry` | 002 US2-4 | no open visit → « sortie sans entrée » recorded |
| `call-number-change` | 004 US2 | the Responsable changes Bloc 05's number (script); the call screen then shows and dials the new one |
| `call` | 002 US6 | Bloc 05 called with a reason (the dialer opens, no call is placed), call recorded; Bloc 03 has no number |

| `offline/capture-and-sync` | 005 US1, US2, US3, US5 | airplane mode: vehicle recognised from the cache, exit and entry kept through an app kill and an offline sign-in, sent on reconnection |
| `offline/refused` (mock only) | 005 US4 | a refused item in « Refusés » with its reason, then acknowledged |
| `offline/logout-pending` | 005 US3 | warning at sign-out with an item waiting; it is sent after the next sign-in |

The `offline/` flows switch airplane mode, so the phone must reach the computer by USB, not Wi-Fi:
`adb reverse tcp:8081 tcp:8081` and `adb reverse tcp:4010 tcp:4010` (3000 for the real backend),
Metro started with `EXPO_PUBLIC_MOCK_URL=http://localhost:4010`, and `-e METRO_URL=http://localhost:8081`.
The phone also needs Internet access (Wi-Fi or mobile data) outside airplane mode: without it the app
counts as offline. They are not run by `maestro test apps/guard/e2e`: name the folder,
`maestro test -e METRO_URL=http://localhost:8081 apps/guard/e2e/offline`; on the real backend add
`--exclude-tags mock-only`.

Offline soak test (005:T024), no phone: `npm run soak:offline -w @visiteurs/guard` against a
backend started with `TEST_SUPPORT=true` (see the header of `scripts/soak-offline.ts`).

Last run of the `offline/` flows (2026-12-30, Redmi Note 10S over USB): 3/3 on the mock, 2/2 on the real
backend. Played over adb by a local runner reading the same YAML, not by Maestro, and with the server
cut instead of airplane mode: the phone was the computer's Internet access.

`subflows/` and `scripts/` are helpers, not run on their own. Every flow starts from a reset mock.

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

If the development launcher opens on its server list instead of the app (seen on a Redmi Note 10S),
add `-e METRO_URL=http://<PC LAN IP>:8081`: the flows then open the app through the
development-client link to that Metro server. On Xiaomi phones also turn on **Install via USB** and
**USB debugging (Security settings)** in the developer options (Maestro installs its driver app),
and if the phone keeps going `offline`, restart adb without mDNS discovery
(`adb kill-server`, then `ADB_MDNS=0 adb start-server`, then `adb connect <ip:port>`).

## Against the real backend (001:T041)

The same flows, unchanged. `scripts/real-control.mjs` serves the mock's two controls on the real
database (development only): `reset` clears login attempts and reseeds (`db:seed` accounts), `revoke`
ends g01's open sessions as a password change does. For the 002 flows, `reset` also empties the
vehicles, visits, photo rows, calls and idempotency records before reseeding, and gives Bloc 05 the
mock's representative (the other Blocs have none).

1. Database and backend: `npm run db:up -w backend && npm run db:migrate -w backend`, then
   `npm run start -w backend` (port 3000).
2. Controls: `npx tsx --env-file=backend/.env apps/guard/e2e/scripts/real-control.mjs` (port 4011).
3. Metro: `EXPO_PUBLIC_API_URL=http://<PC LAN IP>:3000 npm run start -w @visiteurs/guard -- --api=real`.
4. `maestro test -e MOCK_URL=http://localhost:4011 -e API_URL=http://localhost:3000 apps/guard/e2e`
   (`API_URL` is used by `call-number-change`, where a script plays the Responsable on the backend.)

The flows set no `MOCK_URL` of their own: a value in a flow's `env:` would win over `-e`, and the
controls would silently go to a mock left running on 4010.

Last run (2026-12-04, same phone, backend on PostgreSQL 17 in Docker): 4/4 flows pass.

002:T028 (2026-12-05, Redmi Note 10S, `-e METRO_URL=...`): the six 002 flows pass against the real
backend; the photo of `entry-known-with-photo` is stored (photo row + file under `PHOTO_DIR`).
