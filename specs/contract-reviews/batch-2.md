# Batch 2 contract review — 003 + 004 + 005 (written)

**Purpose**: agree on the API of features 003, 004 and 005 before anyone builds against it
(constitution v1.1.2, Team Ownership [REC]: batch 2 freeze). This review replaces the meeting.

**How to review**: read the three drafts, then comment on this PR — or approve it. Write
"OK" or your answer next to each question (§2). When all three have approved, Elhassane writes the
Zod schemas in `packages/contract` (003:T001, 004:T001, 005:T001) in one PR, approved by all three:
merging that PR is the freeze. The contract becomes **1.1.0** (versions in merge order).

**Drafts to read**

| Feature | Files | Endpoints |
|---|---|---|
| 003 Monitoring, search, history | `specs/003-monitoring-search-history/contracts/monitoring.openapi.yaml`, `changes.md` | 9 |
| 004 Administration, contacts | `specs/004-account-admin-contacts/contracts/admin.openapi.yaml`, `changes.md` | 8 |
| 005 Offline sync | `specs/005-offline-sync/contracts/sync.md` | 1 (002's endpoints reused unchanged) |

---

## 1. Already decided — for information, no answer needed

- Everything stays **additive**: no 001/002 field, status or schema changes (002 stays exactly as
  frozen; 005 replays it unchanged).
- Response enums are **open** (`ReviewItem.type`, `Problem.code`, export status…): apps show a
  generic message for values they do not know.
- 003: dashboard refreshed by polling every 1 s with ETag/304; refreshes never send
  `X-User-Interaction` (001 R-3). Photos through 10-minute signed URLs, thumbnails on first view.
  Deletion: one photo, one visit, or a vehicle's whole history; the audit keeps no plate.
- 004: password ≥ 8 characters with a letter and a digit; new guard must change the initial
  password; Responsable reset only on the server (CLI); 10 **active** guards maximum; identifiers
  1–32 of letters, digits, `.`, `_`, `-`.
- 005: offline time = phone clock at capture, flagged; wrong clock flagged when the phone clock at
  send time is more than 5 min off; offline sign-in only for a guard already signed in on that
  phone, refused after 7 days without an online sign-in; attribution needs an online session on the
  same phone within 30 days.

## 2. Questions — please answer each (recommendation in bold)

**Q1 (003, Samer). Plate search input is normalized by the server.** Plates are stored normalized
(`AB.123.CD`). **Recommended: the server runs `normalizePlate` on `plateContains` before searching**,
so typing `AB 123` or `123 16` finds `AB.123.CD` / `….123.16`. The minimum of 2 characters applies
after normalization. The supervisor app may also normalize as you type — same function.

**Q2 (003, Samer). History of a vehicle that only has a « sortie sans entrée ».** The guard lookup
answers 404 for such a vehicle (002 decision of 2026-12-03). **Recommended: the supervisor history
`GET /vehicles/{id}` answers 200 with `visits: []`, the event in `exitsWithoutEntry`, and
`status: "exited"`**, so the Responsable can see and delete it.

**Q3 (003, Samer). Shapes left as "object" in the draft.** **Recommended:**
- `VisitWithPhotos` = 002's `Visit`, where each `Movement` gains optional `photo`
  (`{ thumbUrl, fullUrl, expiresAt }`) and `photoDeleted: boolean`;
- `exitsWithoutEntry[]` = 002's `ExitWithoutEntryEvent` + optional `photo` links;
- `calls[]` = `{ id, at, guard, bloc, reason }`.

**Q4 (004, Aymene + Samer). Restricted session.** While `mustChangePassword` is true, every route
except `GET /auth/session`, `POST /auth/logout` and `POST /auth/password` answers
**`403 PASSWORD_CHANGE_REQUIRED`**; a guard without `mustChangePassword` calling
`POST /auth/password` gets `403 FORBIDDEN_ROLE` (the CDC gives guards no self-service change).
**Recommended: as drafted.** Both apps must route to the password screen on that code.

**Q5 (004, Samer). Guard password reset by the Responsable.** **Recommended: the reset sets
`mustChangePassword = true`**, revokes the guard's sessions and clears the lockout (spec 004 edge
case [REC]).

**Q6 (005, Aymene + Samer). Separate reason for an inactive author.** Today the 002 backend
quarantines an offline item whose author is unknown or inactive as `ATTRIBUTION_REJECTED`.
**Recommended: batch 2 adds the reason `GUARD_INACTIVE`** for "author exists but is deactivated",
keeping `ATTRIBUTION_REJECTED` for "no online session on that phone in 30 days / unknown author".
Samer's quarantine screen shows a different French message for each.

**Q7 (all). Contract code additions needed by batch 2** (additive TypeScript changes in
`packages/contract/src/routes.ts`): **recommended:**
- `RouteDef.method` gains `"PUT" | "PATCH" | "DELETE"` (004 uses PUT and PATCH, 003 DELETE);
- a `"signed-url"` route role for the photo route (and 006's file downloads later): no bearer token,
  signature required; guard tokens never receive photo links;
- `RouteDef.allowedWhenRestricted?: boolean` for Q4.

## 3. After the freeze — who does what

| Who | Tasks |
|---|---|
| Elhassane | Zod schemas for 003/004/005 (003:T001, 004:T001, 005:T001), then the 003, 004, 005 backends |
| Samer | 003 + 004 contract tests (`packages/contract/tests/contract/monitoring.contract.test.ts`, `admin.contract.test.ts`) and mocks (`mock/monitoring.ts`, `mock/admin.ts`, registered in `mock/server.ts`); review: Elhassane (+ all three) |
| Aymene | 005 contract tests (`tests/contract/sync.contract.test.ts`) and mock (`mock/sync.ts`) |

**New error codes for the French messages in `mobile-core`** (Samer, review Aymene):
- 003: `VISIT_NOT_FOUND`, `PHOTO_NOT_FOUND`, `REVIEW_ITEM_NOT_FOUND`, `SIGNATURE_INVALID`,
  `SEARCH_INVALID`;
- 004: `PASSWORD_CHANGE_REQUIRED`, `PASSWORD_POLICY`, `CURRENT_PASSWORD_WRONG`,
  `PASSWORD_UNCHANGED`, `IDENTIFIER_TAKEN`, `ACTIVE_GUARD_LIMIT`, `GUARD_NOT_FOUND`, `PHONE_INVALID`;
- 005: `GUARD_INACTIVE` (if Q6 is accepted), `QUARANTINED_ITEM_NOT_FOUND`.

## 4. Approvals

| Developer | Answers / approval |
|---|---|
| Elhassane | Approved, with all recommendations (2026-12-04) |
| Aymene | Approved, with all recommendations (2026-12-04) |
| Samer | Approved, with all recommendations (2026-12-04) |
