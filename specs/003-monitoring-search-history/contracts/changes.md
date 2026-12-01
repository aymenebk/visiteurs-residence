# Contract notes: 003 (additive; version number assigned in merge order)

## Endpoints added

| Endpoint | Roles |
|---|---|
| `GET /v1/monitoring/summary` (ETag / 304) | supervisor |
| `POST /v1/visits/search` | supervisor |
| `GET /v1/vehicles/{vehicleId}` | supervisor |
| `DELETE /v1/vehicles/{vehicleId}` | supervisor |
| `DELETE /v1/visits/{visitId}` | supervisor |
| `GET /v1/photos/{photoId}` | signed URL (no bearer) |
| `DELETE /v1/photos/{photoId}` | supervisor |
| `GET /v1/review-items` | supervisor |
| `POST /v1/review-items/{id}/resolve` | supervisor |

`GET /v1/visits/present` (002) is reused unchanged; the supervisor computes durations from
`entry.at`.

## Schemas added or changed

- Added: `VisitSearch`, `PhotoLinks`, `ReviewItem`, summary response.
- Changed (additive): 002's `Movement` gains optional `photo` (`PhotoLinks`) and `photoDeleted`.
  Guards never receive `photo`.
- Permission table: new role marker `signed-url` for the photo route; the RBAC test treats it as
  "no bearer accepted, signature required" and checks that a guard token cannot obtain photo links.

## New error codes

`VISIT_NOT_FOUND` (404), `PHOTO_NOT_FOUND` (404), `REVIEW_ITEM_NOT_FOUND` (404),
`SIGNATURE_INVALID` (403), `SEARCH_INVALID` (400, e.g. `plateContains` of 1 character or `to`
before `from`).

## Mock extension

Seeded history of ~200 visits over 60 days across all Blocs and 3 guards, some flagged items in each
review type (including `sync_quarantined` and `offline_clock_drift` so Samer can build the screen
before 005), a vehicle present for 30 h, and photo URLs pointing to sample images. `version`
advances when the mock's guard endpoints are called, so the dashboard can be tested end to end on the
mock.
