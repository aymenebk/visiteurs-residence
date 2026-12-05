# Research: 002 Vehicle Entry & Exit

**Date**: 2026-12-01 · **Plan**: [plan.md](plan.md) · **Spec**: [spec.md](spec.md)

Reused, not reopened: **PWD-1** Fastify 5 + Zod · **PWD-2** PostgreSQL 17 + Drizzle · **PWD-3**
Zod contract package, OpenAPI generated · **PWD-4** monorepo and ownership · **PWD-5** Expo
development builds · **PWD-6** Vitest / Jest / Maestro, stateful mock, contract suite on mock and
real (all in [001 research](../001-auth-rbac/research.md)). Also reused: R-2 sessions, R-7 errors,
R-8 permission table, R-9 audit log.

Criteria C1–C7 as defined in the constitution (C4 = 2 s target [DECISION]). Ratings: ++ / + / 0 / −.

D-1 and D-2 were decided from research, then checked by Aymene's camera/OCR spike
([spike-ocr.md](spike-ocr.md), T005) against SC-002 and SC-003.

**Spike sign-off (T011), 2026-12-05, option (a) [DECISION, Aymene; for the team's review]**: D-1 and
D-2 are **kept**. On a Redmi Note 10S (50 attempts, 21 plates) ML Kit met SC-002 (total p95 1.5 s by
day, 1.8 s at night with the torch) but read 70 % by day and 69 % at night without correction, below
SC-003's 80 %. Almost every miss was a digit read as a letter or a lost space. So:

- The guard app **suggests** a standard plate built from the OCR text (usual letter/digit confusions
  mapped to digits inside an all-digit plate, digit groups restored), as D-9 already allows; the guard
  validates or corrects it before any lookup (FR-003). Nothing is corrected silently, and the server
  keeps `normalizePlate` unchanged (no letter/digit correction). On the spike's photos the suggestion
  gives 84–88 % (offline re-scoring).
- SC-003 is measured as « plate accepted by the guard without typing » (OCR read or suggestion), by
  the OCR benchmark (T019 `ocr:bench`, T026) and in acceptance (T029). The spec's wording is left to
  the team.
- Not reopened: `react-native-vision-camera` + another plugin (option b) is kept as the fallback if
  T026 or T029 stay under 80 % with the suggestion.

## D-1 OCR placement → **on-device (Google ML Kit text recognition), no server OCR**

| Criterion | On-device ML Kit | Server-side (Tesseract in the API) | On-device + server fallback |
|---|---|---|---|
| C4 2 s | ++ ~100–400 ms, no upload before the guard validates | − upload + recognition; Tesseract slow and weak on plates | + but fallback path adds an upload round trip |
| Offline (spec 005) | ++ works without network | − impossible | + device part works |
| C3 photos | + photo uploaded once, with the visit | 0 upload twice (OCR, then visit) or keep orphans | 0 |
| C5 TS / C6 / C7 | + one RN module; nothing on the server | − native Tesseract + language data in the API image | − both |
| Accuracy | + good on printed Latin digits | − needs heavy preprocessing | + |

**Decision**: on-device. Read the still photo (not live frames) with ML Kit's bundled Latin model,
then normalize and match the plate format with a function in `packages/contract` (shared with the
backend, which re-validates). No server fallback: CDC §6 already guarantees manual correction, which
is the fallback. **Module**: `@react-native-ml-kit/text-recognition` (bundled model, no Google Play
download at runtime). Its Android compatibility and maintenance are checked in the spike; the
alternative if it fails the check is `react-native-vision-camera` + a maintained text-recognition
frame-processor plugin.

## D-2 Camera module → **expo-camera**

| | expo-camera | react-native-vision-camera |
|---|---|---|
| Android compatibility / maintenance | ++ maintained by Expo, same SDK cycle | + very active, but separate release cycle |
| Features needed: still photo, torch at night, overlay guide | ++ all | ++ all, plus frame processors (not needed with D-1) |
| C6 / C7 | ++ simple API, config plugin | 0 more setup |

**Decision**: expo-camera. The framing guide is a React Native overlay on the preview.

## D-3 Photo storage on the server → **local disk volume behind a `PhotoStore` interface**

| Criterion | Local disk (Docker volume) | S3-compatible (MinIO container) |
|---|---|---|
| C1 consistency with records | + same host; write-then-commit + orphan sweeper | + same pattern needed |
| C3 photos | + streaming read/write, simple paths | ++ object API, presigned URLs |
| C4 | ++ | + |
| C7 deployment | ++ nothing to add; backup = volume archive with the DB dump | − one more service, credentials, its own backup |
| Volume (estimate) | 200 passages/day × 2 photos × ~200 KB ≈ 30 GB/year: fine on one disk | same |

**Decision**: local disk, accessed only through a `PhotoStore` interface (`put`, `get`, `delete`)
so that MinIO can replace it without touching routes. Files named by random UUID (no plate in the
path), sharded `ab/cd/<uuid>.jpg`.

**Size and compression** (on the phone, before upload): resize to max **1600 px** on the long edge,
JPEG quality **0.7**, metadata (EXIF, location) removed — `expo-image-manipulator`. Target
150–300 KB. Server rejects photos > **2 MB** or not JPEG. Thumbnails are generated by feature 003.

## D-4 Upload shape → **one multipart request per entry/exit (JSON part + optional photo part)**

Compared with "upload photo first, then reference it": two requests means orphan photos and two
idempotency problems, and for 005 two queued operations per item. One request = one transaction =
one idempotency key. The lookup (`POST /v1/vehicles/lookup`) stays a light JSON call before the
photo is sent, so the guard sees the vehicle within 2 s.

## D-5 Plates out of URLs and logs → **lookup by POST body**

Plates are personal data (CDC §7). `GET /vehicles/{plate}` would put them in proxy access logs.
Lookup is `POST /v1/vehicles/lookup { plate }`. Audit entries reference `visit_id`/`vehicle_id`,
**never the plate**, so that a deletion in 003 really removes the plate (003 Q3).

## D-6 Idempotency → **client UUID per entry/exit, stored with the response**

`idempotencyKey` (UUID v4, generated when the guard confirms) in every entry/exit/call; calls also
carry the D-7 timing fields (`ItemTiming`), so a call made offline keeps its real time. Table
`idempotency_records(key, guard_id, route, request_hash, status, response)` written **in the same
transaction** as the visit. Same key + same request → the stored response is returned; same key +
different request → `422 IDEMPOTENCY_KEY_REUSED`. Kept 30 days. Used unchanged by 005's sync.

## D-7 Fields added now so that 005 does not change this contract

| Field | Online (002) | Offline replay (005) |
|---|---|---|
| `capturedAt` (device time at capture) — FR-024 | stored, informative; server time is the official time | becomes the official entry/exit time |
| `capturedOffline` (boolean) | `false` | `true` → visit flagged « hors ligne » |
| `sentAt` (device time when the request is sent) | stored | server compares with its clock: device clock offset → drift flag (005) |
| `madeByGuardId` (optional) | must be absent or equal to the session guard | guard who made the item offline; accepted only under 005's device–guard rules |
| `202 Quarantined` response | never returned when `capturedOffline=false` | rule violation → item kept for the Responsable instead of `409` |

## D-8 Contract conventions introduced with the first extension

- **Open response enums**: clients MUST accept unknown values of response enums (including
  `Problem.code`) and treat them as a generic case. In `packages/contract`, response enums are parsed
  with a fallback; this loosens 001's `Problem.code` (non-breaking) and lets later features add codes.
- **Additive only**: new endpoints, new optional request fields, new response fields. Removing or
  renaming anything requires a new API version (constitution Principle VI).
- Contract package version: 001 = `1.0.0`; later versions are numbered in merge order (constitution v1.1.2, [REC]) — the `-draft` numbers in the OpenAPI files are provisional.

## D-9 Plate format normalization

`normalizePlate(raw)` **[DECISION 2026-12-01, plate-cases OPEN-1 to OPEN-10]**: uppercase; trim
edges; a run of whitespace between two non-separator characters → `.`, whitespace next to a
separator removed; `-`, `_`, `/`, `,`, `·` → `.`; runs of `.` collapsed, edge dots trimmed; digit
groups of 12, 7+5 or 10+2 reformatted as 7.3.2 (no other regrouping); no letter/digit correction
(the app may suggest one, the guard decides); non-Latin characters kept. Raw `plate` ≤ 32
characters; empty after normalization → 400, online and offline. Test cases:
[contracts/plate-cases.md](contracts/plate-cases.md).
Standard pattern: `^[0-9]{7}\.[0-9]{3}\.[0-9]{2}$` — the CDC's `x` is a digit (CDC §10
`xxxxxxx.xxx.xx`), **[DECISION 2026-12-01]**. Anything else is non-standard and
needs `plateNonStandardConfirmed: true` (spec Q3).
