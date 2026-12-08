# Spike report: offline modules on a low-end phone (005:T002)

**Owner**: Aymene · **Tasks**: 005:T002 (spike) · **Sign-off**: 005:T012 (all three; the decision goes
into [research.md](research.md), not here)

**Status (2026-12-09)**: measured on a Redmi Note 10S (Android 13), development APK built in the EAS
cloud, run over USB against Metro. All five modules load, run and give usable numbers; one
behaviour of NetInfo needed a fix in our code (§3.4); one real-world check is still open (§3.5, a
30-minute wake-up with the screen off). Every number below comes from a run on the phone, never
estimated. Measured on a **development** build (JavaScript not optimised): a release build is
usually faster.

## 0. What the spike must confirm

| Decision (research) | Confirmed when | Source |
|---|---|---|
| D-1 `expo-sqlite` | opens, migrates, queue keeps FIFO order and drops a duplicate key; data survives a force-stop; 1000 rows write/read fast enough | C1, spec FR-001 |
| D-1 photo files | a photo-sized file written to the document directory is read back identically and deletable | D-1, D-7 |
| D-2 NetInfo | reports Wi-Fi off / on within a few seconds, `isInternetReachable` matches reality | FR-004 |
| D-2 `expo-background-task` | task registers; a real wake-up (app in background, ≥ 15 min) writes a row | D-2 (best effort) |
| D-4 scrypt (`react-native-quick-crypto`) | builds and runs on our Expo SDK 58 / RN 0.88 development build; some `N` lands near 300 ms | D-4 |
| Module health | all five load in the same build; maintenance acceptable | constitution (native modules) |

If a module fails, the alternative is recorded in `research.md` (T012): for the verifier, the fallback
is `expo-crypto` PBKDF2 with a documented iteration count; for the queue there is no fallback worth
having (D-1 comparison).

## 1. What was built (branch `005-aymene-spike-offline`)

| Path | What |
|---|---|
| `apps/guard/spikes/offline/OfflineSpikeScreen.tsx` | the harness (route `/spike/offline`, development builds): SQLite + the real `OfflineQueue` through `createExpoSqliteDriver`, files, NetInfo live log, background task, scrypt timings; each result also goes to `console.log` (`[spike-offline] …`, readable with `adb logcat`) |
| `apps/guard/spikes/offline/backgroundTask.ts` | `defineTask` at app start (imported by `app/_layout.tsx`) writing a `background` row in `spike-offline.db` |
| `apps/guard/app.config.ts` | plugins `expo-sqlite`, `expo-background-task`, `react-native-quick-crypto` |
| `apps/guard/package.json` | `expo-sqlite`, `@react-native-community/netinfo`, `expo-background-task`, `expo-task-manager`, `react-native-quick-crypto` (+ `react-native-nitro-modules`, `react-native-quick-base64`) |

Checked off the phone: `tsc`, ESLint, Prettier and the 183 existing Jest tests pass.

## 2. Facts read from sources (not device results)

| Module | Version installed | Peer / notes |
|---|---|---|
| `expo-sqlite` | `~58.0.18` | Expo SDK 58 line |
| `@react-native-community/netinfo` | `12.0.1` | — |
| `expo-background-task` | `~58.0.14` | needs `expo-task-manager`; minimum interval 15 min; Android WorkManager |
| `react-native-quick-crypto` | `1.1.10` | peers: `react-native-nitro-modules >= 0.31.2`, `react-native-quick-base64 >= 3`; `scryptSync` takes `{N, r, p, maxmem}` |

Maintenance (last release date, open issues) is read from the npm registry and filled at the sign-off.

## 3. Results on the phone

### 3.1 Build

| Item | Value |
|---|---|
| EAS build id | `cd0013aa-04ea-4497-972f-90ef2443e5d1` (queued about 2 h on the free tier, then built) |
| Build result | finished, APK installed over the previous development build (same package) |
| APK size vs previous dev APK | not compared (both ≈ 300 MB development builds) |
| App starts with the five modules | yes, no crash, the spike screen shows every block |

### 3.2 expo-sqlite + queue

| Check | Result |
|---|---|
| Migrations applied (version, ms) | version 2 in 28 ms |
| FIFO order, 3 items | OK (through `createExpoSqliteDriver` + `OfflineQueue`, the real code) |
| Duplicate idempotency key ignored | OK |
| Add one item (ms, mean of 3) | 60 ms |
| 1000 rows in one transaction (ms) | **6 111 ms** (≈ 6 ms per statement: every statement crosses the native bridge) |
| Read 1000 rows (ms) | 169 ms |
| Counter survives force-stop (launch count before / after) | 3 before, `am force-stop` then reopen → 4: the database survives a restart |

Reading: the queue (a few items) is fast enough. Writing a snapshot row by row (T020 caches) would cost
≈ 6 ms per row; batching the inserts is the thing to do when the caches are wired (T012/T020).

### 3.3 expo-file-system

| Check | Result |
|---|---|
| Document directory path | `/data/user/0/com.visiteursresidence.guard/files/` (app-private, not the cache) |
| Write 300 KB (ms) / read back (ms) | 39 ms / 4 ms |
| Content identical / file deleted | yes / yes |

### 3.4 NetInfo

| Action | Reported (type, connected, internet reachable) | Delay |
|---|---|---|
| At start / screen opened | wifi, connected, **internet = false** (for a moment) | — |
| Wi-Fi off | none | immediate (same second) |
| Wi-Fi on | wifi, connected, **internet = false**, then **true** | internet = true about 1 s later |
| Airplane mode on / off | not tested | — |

**Finding**: after start and after every reconnection NetInfo reports `isInternetReachable = false` for
about one second while it checks. The first version of `OfflineRuntime` counted that as offline, so an
entry made in that second would have been queued instead of sent (nothing lost, but not intended).
**Fixed** (`OfflineRuntime.tsx`): offline = `isConnected = false` at once, or `isInternetReachable = false`
for 3 s in a row. A send that fails on the network is queued anyway (`NetworkError`, T016).
**Open question for the team (T012)**: NetInfo checks internet reachability against a Google URL by
default. If the residence server is only reachable on a local network, `reachabilityUrl` must point at
the server, or the 3 s rule above is the only protection.

### 3.5 expo-background-task

| Check | Result |
|---|---|
| Status code (1 restricted, 2 available) | 2 (available) |
| Task registered (minimum interval 15 min) | yes; WorkManager job created, next run planned in 15 min |
| Test trigger writes a row | **no while the app is in the foreground**: the log says « App is in the foreground » and the task is only rescheduled. This is the module's behaviour, not a failure |
| Wake-up with the app in the background | **yes**: with the app in the background the WorkManager job was run from the PC (`cmd jobscheduler run -f`): « Executing task », « Task successfully finished », one row written, visible in the app afterwards and after a force-stop |
| Real wake-up, screen off, ≥ 30 min, on its own | **not measured** (decided 2026-12-09: spike closed with this reserve; recheck at the T012 sign-off) |
| Xiaomi battery restrictions (MIUI) change the result | not tested (needs the 30-min run above) |

Reading: the module works and shares the same database as the app. Whether MIUI wakes it by itself,
and how often, is the open point; the design (D-2) already treats it as best effort and the foreground
engine carries SC-003.

### 3.6 scrypt (`react-native-quick-crypto`), r = 8, p = 1, 32-byte key, 5 runs each

| N | Median (ms) | Min | Max | Memory (128·N·r) |
|---|---|---|---|---|
| 8192 | 23.8 | 23.1 | 33.0 | 8 MB |
| 16384 | 47.2 | 46.5 | 52.5 | 16 MB |
| 32768 | 94.8 | 94.5 | 106.5 | 32 MB |
| 65536 | 192.1 | 190.7 | 220.5 | 64 MB |

Repeated runs on the same phone gave the same medians (± 2 ms). `react-native-quick-crypto` `scryptSync`
runs natively, so it is far below the 300 ms target even at N = 65536.

**Proposal for `DEFAULT_SCRYPT_PARAMS`** (`apps/guard/src/offline/auth/kdf.ts`, currently `N=16384`),
to settle at the sign-off: **N = 65536** (192 ms, strongest that stays under 300 ms here) **or
N = 32768** (95 ms, half the memory) if the team worries about phones with less memory than this one.
The Redmi Note 10S is mid-range, not the lowest-end phone: a weaker phone will be slower.

## 4. Findings and decision proposal

| Module | Verdict | Maintenance (npm, 2026-12-09) |
|---|---|---|
| `expo-sqlite` | works; queue and adapter confirmed on the phone | 58.0.18, published 2026-11-17, latest |
| `expo-file-system` (document directory) | works | part of SDK 58 |
| `@react-native-community/netinfo` | works; one-second « no internet » at each reconnection handled in our code | 12.0.1, published 2026-02-14, latest |
| `expo-background-task` | works with the app in the background; real unattended wake-up still to measure | 58.0.14, published 2026-12-02, latest |
| `react-native-quick-crypto` | builds and runs on SDK 58 / RN 0.88; scrypt well under 300 ms | 1.1.10, published 2026-11-17, latest |

No module needs replacing (no change to `research.md` D-1, D-2, D-4). Three points go to the sign-off
(T012): the scrypt `N`, the NetInfo reachability URL if the server is on a local network, and the
30-minute background wake-up test.
