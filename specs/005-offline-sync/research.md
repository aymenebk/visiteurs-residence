# Research: 005 Offline Mode & Synchronization

**Date**: 2026-12-01 · **Plan**: [plan.md](plan.md) · **Spec**: [spec.md](spec.md)

Reused, not reopened: **PWD-1…PWD-6** ([001 research](../001-auth-rbac/research.md)); 001 R-2
(sessions), R-4 (lockout values), R-10 (`expo-secure-store`, `deviceId`); **002's contract
unchanged**: D-6 idempotency key, D-7 `capturedAt` / `capturedOffline` / `sentAt` / `madeByGuardId`
/ `202 Quarantined`; 003 D-5 review types `offline_clock_drift` and `sync_quarantined`.

Criteria C1–C7 (constitution). Ratings ++ / + / 0 / −.

## D-1 Local storage on the phone → **expo-sqlite**; photos as files in the app's document directory

| Criterion | expo-sqlite | react-native-mmkv | WatermelonDB |
|---|---|---|---|
| C1 transactions (item + photo reference written together; status changes atomic) | ++ SQL transactions, WAL | − key-value, no multi-key transaction | ++ (SQLite underneath) |
| Survives restarts/reboots | ++ | ++ | ++ |
| Queries (pending by order, by plate for "already present") | ++ | − manual indexes | + |
| Android compatibility / maintenance | ++ maintained by Expo, same SDK | + active (Margelo) | 0 heavier, sync model we do not use |
| C6 / C7 | + SQL already known | ++ | − framework to learn |

**Decision**: expo-sqlite. **Photos**: JPEG files (already compressed by 002) in the app's
**document directory** (`expo-file-system`), never the cache directory (Android may clear it).
A photo file is deleted only after the server answers `2xx` or `202` for its item.

## D-2 When sync runs → **foreground engine + best-effort background task**

| | Foreground only | Background only (`expo-background-task`, Android WorkManager) | Both |
|---|---|---|---|
| Starts as soon as the network returns (spec FR-004) | ++ NetInfo event while the app is open | − Android runs it at most every ~15 min, when it decides | ++ |
| Works when the guard switched apps / screen off | − | + | + |
| Complexity | ++ | 0 | 0 one engine, two triggers |

**Decision**: one sync engine (single-flight, FIFO by capture) triggered by: network regained
(`@react-native-community/netinfo`), app back to foreground, a 30 s timer while the app is open,
and `expo-background-task` as a best-effort fallback. Guards usually keep the app open at the gate,
so the foreground path carries SC-003 (all pending items synced within 1 minute).

## D-3 Clock drift threshold → **5 minutes, measured as device clock offset at send time**

**Problem found in the spec wording**: spec 005 FR-007 says the server flags items whose *capture
time* and *receipt time* differ by more than a threshold. After a 3-hour outage every item would
differ by up to 3 hours and be flagged, although the clock is right. What reveals a wrong clock is the
difference between the device's clock **when it sends** (`sentAt`, already in 002's contract) and the
server's clock on receipt: network delay is seconds, so a large offset means a wrong clock.

Plan: flag `offline_clock_drift` when `|serverReceivedAt − sentAt| > 5 min`, or when `capturedAt`
is in the future by more than 5 min. Threshold compared: 2 min (false alarms with slow mobile
networks and minor clock skew), **5 min** (catches wrong time zone or manually set clocks, rare false
alarms), 10 min (misses wrong clocks that still matter for "who was inside at 22:00"). The time is
never corrected automatically (spec). The spec was amended accordingly (FR-007, edge case
« Device clock wrong »), **[DECISION 2026-12-01]**.

The guard app also warns locally when, while online, its clock differs from the server's `Date`
header by > 5 min [REC].

## D-4 Offline sign-in (spec Q2) → **device-local scrypt verifier in secure storage**

| | Device-local verifier (scrypt via `react-native-quick-crypto`) | Copy of the server's Argon2id hash | Fast hash (SHA-256 via `expo-crypto`) |
|---|---|---|---|
| Security | ++ unique salt per device; server hash never leaves the server | − server hash exposed on every phone; needs a new endpoint | − brute-forceable in seconds |
| Cost on the phone | + tuned to ~300 ms | − server Argon2 parameters too heavy for low-end phones | ++ |
| Android compatibility / maintenance | + actively maintained native module; checked in the spike | — | ++ |

**Decision**: at each successful **online** guard login the app derives a scrypt verifier from the
password (random salt) and stores `{guardId, identifier, salt, verifier, params}` in
`expo-secure-store`. Offline login checks against it; the readable password is never stored.
**Lockout offline**: per-identifier counter in secure storage, 5 failures → 15 min (001 values).
The verifier is deleted when the server later reports the guard's password changed or account
deactivated. **[DECISION 2026-12-01]** Offline sign-in refused if the guard's last online login on
this phone is older than **7 days** (limits use of a deactivated account on a phone that stays
offline; spec FR-012).

**[DECISION 2026-12-31] Sign-off of the 5 modules (T012)**: `expo-sqlite`, `expo-file-system`,
NetInfo, `expo-background-task` and `react-native-quick-crypto` are kept, none replaced.

- scrypt `N = 65536` (192 ms, 64 MB on a Redmi Note 10S; slower on a weaker phone). Parameters are
  stored with each verifier: phones move to it at the next online sign-in.
- NetInfo keeps its default reachability check: the server will be hosted on the internet. A server
  reachable only on a local network would need `reachabilityUrl` to point at it.
- Background sync stays best effort (D-2). Checked on the phone on 2026-12-31, see acceptance.md:
  Android decides when it runs (at most every ~15 min).

## D-5 Attribution at sync (`madeByGuardId`, defined in 002)

Sync needs a **server** session. If the guard went offline during an online session, its token is
reused. If the guard signed in offline, the app asks for the password once online ("Connexion
rétablie — confirmez votre mot de passe pour envoyer N éléments") and logs in normally; nothing is
kept in memory meanwhile. Items carry `madeByGuardId`; the server accepts it when that guard is
active and had an online session on the same `deviceId` in the last 30 days (**[DECISION
2026-12-01]**, spec FR-014). Otherwise the item is
**quarantined** with reason `ATTRIBUTION_REJECTED` or `GUARD_INACTIVE` (same `202` as 002, never a
silent loss).

## D-6 Offline vehicle knowledge (spec US5)

Cached in SQLite: the present list (`GET /visits/present`), vehicles looked up recently, Bloc
contacts (`GET /blocs`, so the guard can still phone a representative), plus the effect of the
device's own queued items. Refreshed at each reconnection and every 5 min while online; each
refresh **replaces** the snapshots (vehicles not returned by the server are dropped), so items
deleted by the Responsable disappear within 5 min online or at reconnection (spec 003 decision of
2026-12-01). Shown with « données du HH:MM » when offline.

## D-7 Storage limits

Before each capture: free space < 200 MB → warning; < 50 MB → capture refused with a message
(nothing pretends to be recorded). Pending count and age of the oldest item always visible.

## D-8 Refused (quarantined) items — who builds what

- Guard app (**Aymene**): on `202`, the item moves to a local « Refusés » list with its reason; the
  guard acknowledges it; the local copy is then deleted (the server keeps the data).
- Server (**Elhassane**): `quarantined_items` (002) + review item `sync_quarantined` (003) + new
  `GET /v1/quarantined-items/{id}` with photo links.
- Gestion Visiteurs (**Samer**): the resolution screen — opened from 003's « À vérifier » list,
  shows original data, photo, reason, who made and who sent it; resolved with 003's
  `POST /review-items/{id}/resolve`.
