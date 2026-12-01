# Contract notes: 005 (additive; version number assigned in merge order; 002 unchanged)

## 002 endpoints reused exactly as frozen

Offline items are replayed to `POST /v1/visits/entries`, `POST /v1/visits/exits` and
`POST /v1/calls` with `capturedOffline: true`, the original `capturedAt`, a fresh `sentAt`,
`madeByGuardId`, and the **same** `idempotencyKey` on every retry. Expected responses: `201`/`200`
(applied or replay), `202 Quarantined`. No field, status or schema of 002 changes.

Server-side behaviour made precise (no schema change): for `capturedOffline=true`, attribution
failures are answered with `202 Quarantined` (reasons `ATTRIBUTION_REJECTED`, `GUARD_INACTIVE`),
consistent with 002's rule that offline rule violations are quarantined, never refused.

## Endpoint added

```yaml
/quarantined-items/{id}:
  get:
    summary: Detail of an item quarantined at sync (resolution screen, Gestion Visiteurs)
    x-roles: [supervisor]
    parameters:
      - { in: path, name: id, required: true, schema: { type: string, format: uuid } }
    responses:
      '200':
        content:
          application/json:
            schema:
              type: object
              required: [id, kind, reason, payload, madeBy, submittedBy, capturedAt, receivedAt, photo, reviewItemId]
              properties:
                id: { type: string, format: uuid }
                kind: { type: string, enum: [entry, exit] }
                reason: { type: string, description: Open enum of error codes }
                payload: { description: 'The original EntryRequest or ExitRequest (002)' }
                madeBy: { $ref: GuardRef }
                submittedBy: { $ref: GuardRef }
                capturedAt: { type: string, format: date-time }
                receivedAt: { type: string, format: date-time }
                clockOffsetSeconds: { type: integer }
                photo: { oneOf: [ { $ref: PhotoLinks }, { type: 'null' } ] }
                reviewItemId: { type: string, format: uuid }
      '404': { description: QUARANTINED_ITEM_NOT_FOUND }
```

Resolution uses 003's `POST /v1/review-items/{id}/resolve` (unchanged). Review types
`sync_quarantined` and `offline_clock_drift` were already defined in 003.

## New error / reason codes

`ATTRIBUTION_REJECTED`, `GUARD_INACTIVE` (quarantine reasons), `QUARANTINED_ITEM_NOT_FOUND` (404).

## Permission table

`GET /v1/quarantined-items/{id}` → supervisor.

## Mock extension

The mock gains a switch `POST /v1/__mock/network?down=true` (requests then fail at the socket level)
to exercise the queue on the mock, deterministic quarantine for plate `0000000.000.00`, and a
`sentAt` check producing `offline_clock_drift` when the device sends a time 10 min off.
