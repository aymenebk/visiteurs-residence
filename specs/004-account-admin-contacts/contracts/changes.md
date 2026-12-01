# Contract notes: 004 (additive; version number assigned in merge order)

## Endpoints added

| Endpoint | Roles |
|---|---|
| `POST /v1/auth/password` | guard (only while `mustChangePassword`), supervisor |
| `GET /v1/guards` | supervisor |
| `POST /v1/guards` | supervisor |
| `PUT /v1/guards/{guardId}/password` | supervisor |
| `POST /v1/guards/{guardId}/deactivate` · `/reactivate` · `/unlock` | supervisor |
| `PATCH /v1/blocs/{number}` | supervisor |

## Behaviour activated without schema change

- `SessionInfo.mustChangePassword` (1.0.0) is now `true` for new guards and after a reset.
- **Restricted session**: while it is true, all routes except `GET /auth/session`,
  `POST /auth/logout`, `POST /auth/password` answer `403 PASSWORD_CHANGE_REQUIRED`. The permission
  table gains a column `allowedWhenRestricted`; the RBAC test checks every route against it.
- Deactivated guard at login: `INVALID_CREDENTIALS` (spec: same generic error).

## Schemas added

`NewPassword` (shared Zod rule `passwordPolicy`), `GuardAccount`, guards list, bloc update body.

## New error codes

| code | HTTP | When |
|---|---|---|
| `PASSWORD_CHANGE_REQUIRED` | 403 | restricted session calls another route |
| `PASSWORD_POLICY` | 400 | < 8 characters or missing letter/digit; `fields` says which rule |
| `CURRENT_PASSWORD_WRONG` | 400 | own change with a wrong current password (400, not 401, so the app does not log out) |
| `PASSWORD_UNCHANGED` | 400 | new password equal to the current one |
| `IDENTIFIER_TAKEN` | 409 | duplicate guard identifier (case-insensitive) |
| `ACTIVE_GUARD_LIMIT` | 409 | creation or reactivation would exceed 10 active guards |
| `GUARD_NOT_FOUND` | 404 | |
| `PHONE_INVALID` | 400 | phone does not match the pattern after normalization |

## Mock extension

Guards `g01`–`g08` active, `g09` inactive, `gnew` with `mustChangePassword` (initial password
`Initial01`), `g02` lockable as in 001; Blocs 01–11 with Bloc 07 without representative; the mock
applies the 10-active limit and the restricted session.
