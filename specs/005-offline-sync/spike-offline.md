# Spike report: offline modules on a low-end phone (005:T002)

**Owner**: Aymene · **Tasks**: 005:T002 (spike) · **Sign-off**: 005:T012 (all three; the decision goes
into [research.md](research.md), not here)

**Status (2026-12-08)**: harness written and pushed (branch `005-aymene-spike-offline`, route
`/spike/offline`). The development APK with the new native modules is built in the EAS cloud; **no
measurement has been taken yet**. Every cell marked `—` below is filled from a run on the phone
(Redmi Note 10S, Android 13), never estimated.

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
| EAS build id | `cd0013aa-04ea-4497-972f-90ef2443e5d1` |
| Build result | — |
| APK size vs previous dev APK | — |
| App starts with the five modules | — |

### 3.2 expo-sqlite + queue

| Check | Result |
|---|---|
| Migrations applied (version, ms) | — |
| FIFO order, 3 items | — |
| Duplicate idempotency key ignored | — |
| Add one item (ms, mean of 3) | — |
| 1000 rows in one transaction (ms) | — |
| Read 1000 rows (ms) | — |
| Counter survives force-stop (launch count before / after) | — |

### 3.3 expo-file-system

| Check | Result |
|---|---|
| Document directory path | — |
| Write 300 KB (ms) / read back (ms) | — |
| Content identical / file deleted | — |

### 3.4 NetInfo

| Action | Reported (type, connected, internet reachable) | Delay |
|---|---|---|
| Wi-Fi off | — | — |
| Wi-Fi on | — | — |
| Airplane mode on / off | — | — |

### 3.5 expo-background-task

| Check | Result |
|---|---|
| Status code (1 restricted, 2 available) | — |
| Task registered (minimum interval 15 min) | — |
| Test trigger writes a row | — |
| Real wake-up, app in background ≥ 30 min: rows written | — |
| Xiaomi battery restrictions (MIUI) change the result | — |

### 3.6 scrypt (`react-native-quick-crypto`), r = 8, p = 1, 32-byte key, 5 runs each

| N | Median (ms) | Min | Max |
|---|---|---|---|
| 8192 | — | — | — |
| 16384 | — | — | — |
| 32768 | — | — | — |
| 65536 | — | — | — |

**Chosen parameters** for `DEFAULT_SCRYPT_PARAMS` (`apps/guard/src/offline/auth/kdf.ts`, currently
`N=16384`): — (the largest `N` whose median stays near 300 ms, D-4).

## 4. Findings and decision proposal

— filled after the runs: what worked, what did not, the replacement (if any) to record in `research.md`
at T012.
