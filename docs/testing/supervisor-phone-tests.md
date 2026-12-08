# Running the supervisor app's phone tests (Maestro)

Written 2026-12-08 for Elhassane, after Samer handed these tests over. They check that the
**Gestion Visiteurs** (supervisor) app works end to end on a real Android screen. The Jest tests
already pass; the Maestro flows had never been run on a device.

| Task | Flow | Run on |
|---|---|---|
| 004:T023 | `admin.yaml` | the mock |
| 003:T022 | `monitoring.yaml` | the mock |
| 005:T025 | `quarantine.yaml` | the mock (mock only: the 005 backend does not exist yet) |
| 004:T025 | `admin.yaml -e API=real` | your backend |
| 003:T023 | `monitoring.yaml -e API=real` | your backend |

Flow details and the differences between mock and real are in
[`apps/supervisor/e2e/README.md`](../../apps/supervisor/e2e/README.md). **Samer wrote the flows
without being able to run them**, so a few `tapOn` texts, `testID`s or `when:` conditions may be
wrong: a failing step is information, not necessarily a bug in the app.

## 0. Before you start

### Already done on this PC (2026-12-08)

- Java 17 (`C:\Program Files\Microsoft\jdk-17.0.21.103-hotspot`), `JAVA_HOME` and `PATH` set for your user.
- Maestro 2.13.0 in `C:\Users\hassa\tools\maestro\bin`, on `PATH`.
- `adb` in `D:\Android\Sdk\platform-tools`.
- `main` up to date with PR #52 (flows that work with `-e API=real`); `npm install` done.

Open a **new** PowerShell window (so it sees the new `PATH`) and check:

```powershell
adb version
java -version          # openjdk 17
maestro --version      # 2.13.0
node --version
docker version         # Docker Desktop must be running (Part 2)
```

Maestro prints an analytics notice. To opt out for this window:
`$env:MAESTRO_CLI_NO_ANALYTICS = "1"`.

### Things only you can do

1. **The phone.** Settings → About phone → tap *Build number* 7 times; then Settings → Developer
   options → turn on **USB debugging**. Plug the phone in and accept *Allow USB debugging?* on the
   phone. Then:

   ```powershell
   adb devices
   ```

   must show your phone with the status **`device`** (not `unauthorized`, not empty).
2. **Same Wi-Fi.** The phone and the PC must be on the same network. Find the PC's address:

   ```powershell
   ipconfig
   ```

   Use the **Wi-Fi** adapter's IPv4 address. On 2026-12-08 it was `192.168.108.215`; it can change,
   so check it each session. Below it is written `<PC IP>`.
3. **Windows Firewall.** Allow Node on **private** networks, or add inbound rules (administrator
   PowerShell, once):

   ```powershell
   New-NetFirewallRule -DisplayName "Visiteurs mock"    -Direction Inbound -Protocol TCP -LocalPort 4010 -Profile Private -Action Allow
   New-NetFirewallRule -DisplayName "Visiteurs backend" -Direction Inbound -Protocol TCP -LocalPort 3000 -Profile Private -Action Allow
   New-NetFirewallRule -DisplayName "Visiteurs Metro"   -Direction Inbound -Protocol TCP -LocalPort 8081 -Profile Private -Action Allow
   ```

   The Wi-Fi must be a *Private* network (Settings → Network → Wi-Fi → network properties).

### Check the phone can reach the PC

Start something on the PC (Part 1, step 1), then open `http://<PC IP>:4010/v1/auth/session` in the
**phone's browser**. A JSON answer (`401 UNAUTHENTICATED`) means the network and firewall are fine.
A timeout means the firewall or the Wi-Fi: fix that before anything else.

---

## Part 1 — the flows on the mock (no backend)

The `monitoring` and `quarantine` flows need the **rich** mock (60 days of history, flagged items);
use it for all three.

**Terminal 1** — the mock:

```powershell
cd D:\MyDesktop\visiteurs-residence
npm run mock:rich
```

Leave it running (port 4010).

**Terminal 2** — build and start the app on the phone (replace `<PC IP>`):

```powershell
cd D:\MyDesktop\visiteurs-residence
$env:EXPO_PUBLIC_MOCK_URL = "http://<PC IP>:4010"
npm run android -w @visiteurs/supervisor -- --api=mock
```

The **first build is slow** (several minutes: Gradle). Wait until the **login screen** shows on the
phone. Keep the phone **unlocked** and the screen on while the flows run.

**Terminal 3** — the flows:

```powershell
cd D:\MyDesktop\visiteurs-residence
maestro test apps/supervisor/e2e/admin.yaml
maestro test apps/supervisor/e2e/monitoring.yaml
maestro test apps/supervisor/e2e/quarantine.yaml
```

Each flow resets the mock first, so the order does not matter and you can re-run any of them.
If Maestro cannot reach the mock to reset it, add `-e MOCK_URL=http://<PC IP>:4010`.

---

## Part 2 — the flows on your backend

Your PC already runs **Odoo's PostgreSQL on port 5432**, so `npm run db:up -w backend` (which also
wants 5432) would clash. Use a separate container on port **5440** and tell the backend about it
with environment variables (they take priority over `backend\.env`, which is left untouched).

### 2.1 Database

```powershell
docker run -d --name visiteurs-phone-pg -e POSTGRES_USER=visiteurs -e POSTGRES_PASSWORD=visiteurs -e POSTGRES_DB=visiteurs -p 5440:5432 postgres:17-alpine
```

### 2.2 Backend (new terminal, keep it open)

```powershell
cd D:\MyDesktop\visiteurs-residence
$env:DATABASE_URL = "postgres://visiteurs:visiteurs@localhost:5440/visiteurs"
$env:RESIDENCE_TIMEZONE = "Africa/Algiers"
npm run db:migrate -w backend
npm run db:seed -w backend
npm run dev -w backend
```

The backend listens on `0.0.0.0:3000`. Check it from the PC: `curl.exe -i http://localhost:3000/v1/auth/session`
(expect 401; use `curl.exe`, because PowerShell's `curl` alias raises an error on a 401), and from the phone's browser: `http://<PC IP>:3000/v1/auth/session`.

`RESIDENCE_TIMEZONE` is required (the server refuses to start without it). Optional:
`PHOTO_SIGNING_SECRET` (32+ characters), otherwise a random key is used and photo links stop working
when the backend restarts.

### 2.3 Point the app at the backend

Stop Terminal 1 (the mock) and Terminal 2 (Metro), then, in Terminal 2 (the URL has **no** `/v1`):

```powershell
cd D:\MyDesktop\visiteurs-residence
$env:EXPO_PUBLIC_API_URL = "http://<PC IP>:3000"
npm start -w @visiteurs/supervisor -- --api=real -c
```

`-c` clears Metro's cache (needed after changing the URL). Open the app on the phone and wait for the
login screen. The app is already installed from Part 1.

### 2.4 The flows

```powershell
maestro test apps/supervisor/e2e/admin.yaml -e API=real
maestro test apps/supervisor/e2e/monitoring.yaml -e API=real
```

Things to know about the real backend:

- The real seed is small (`g01`, `g02`, `glocked`, two plates), so the flows adapt with `API=real`.
- **`monitoring` deletes the most recent visit of `1234567.123.16`.** Before running it again, re-seed:
  `npm run db:seed -w backend` (same environment variables as 2.2).
- **`admin` keeps the guard it creates.** After about 7 runs the limit of 10 active guards is reached
  (the 3 seed guards + 7). Re-seed does not remove them: either deactivate them in the app, or reset
  the database (below).
- There is no reset between flows on the real backend. The Responsable's password stays
  `Responsable01` unless a flow changes it and puts it back.
- `quarantine` is **mock only**: the real backend has nothing to show until the 005 sync exists.

### Reset the real database completely

```powershell
docker exec visiteurs-phone-pg psql -U visiteurs -d postgres -c "DROP DATABASE visiteurs" -c "CREATE DATABASE visiteurs"
```

Stop the backend first, then redo `db:migrate` and `db:seed`.

---

## What to send back to Samer

For each flow, **pass or fail** and where it ran. For a failure:

- the **failing step** and the **message Maestro prints** (Maestro also saves a screenshot: its
  path is printed at the end; Windows keeps them under `%USERPROFILE%\.maestro\tests\`);
- whether it ran on the **mock** or on **your backend**.

Template:

```text
004:T023  admin       mock   PASS / FAIL (step: …; message: …)
003:T022  monitoring  mock   PASS / FAIL
005:T025  quarantine  mock   PASS / FAIL
004:T025  admin       real   PASS / FAIL
003:T023  monitoring  real   PASS / FAIL
```

When they pass, Samer checks off 004:T023, 003:T022, 005:T025, 004:T025 and 003:T023 in `tasks.md`.

## Troubleshooting

| Symptom | Likely cause and fix |
|---|---|
| `adb devices` empty | Cable is charge-only, or USB debugging is off. Try another cable/port; set USB mode to *File transfer*. |
| `adb devices` says `unauthorized` | Unlock the phone and accept the prompt; or `adb kill-server`, unplug, replug. |
| `maestro` not found | Open a **new** terminal (PATH is read at start). Or add `C:\Users\hassa\tools\maestro\bin` to `PATH`. |
| `JAVA_HOME` errors | `$env:JAVA_HOME = "C:\Program Files\Microsoft\jdk-17.0.21.103-hotspot"` |
| Phone browser cannot open `http://<PC IP>:4010/…` | Firewall rule missing, network is *Public* not *Private*, or the PC's IP changed (`ipconfig`). |
| App shows a network error on the login screen | The URL: mock is `EXPO_PUBLIC_MOCK_URL=http://<PC IP>:4010`, real is `EXPO_PUBLIC_API_URL=http://<PC IP>:3000` (no `/v1`). Restart Metro with `-c` after changing it. |
| Backend exits at start with `RESIDENCE_TIMEZONE` | Set `$env:RESIDENCE_TIMEZONE = "Africa/Algiers"` in the backend terminal. |
| Backend cannot connect to the database | `docker ps` should show `visiteurs-phone-pg` on `5440`; check `DATABASE_URL` uses port **5440** in that terminal. |
| Flow fails at the first step | The app is not on the login screen: open it, log out if a session is open, and keep the phone unlocked. |
| `monitoring` real run fails on a search that finds nothing | The seed visit was already deleted: re-seed (see Part 2.4). |
| `Gradle` / build errors the first time | Run `npm run android -w @visiteurs/supervisor` once with the phone plugged in and look at the first error; common causes are a missing JDK (`java -version`) or the Android SDK path (`ANDROID_HOME=D:\Android\Sdk`). |

## When you are done

```powershell
docker rm -f visiteurs-phone-pg          # the test database
```

Stop the mock, Metro and the backend (Ctrl+C in their terminals). The firewall rules and the
installed tools can stay.
