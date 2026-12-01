# Contract: Role Permissions and Error Catalogue (feature 001)

Part of the contract frozen in task 1. Implemented in `packages/contract` as `permissions.ts` and
`errors.ts`; the backend and both apps import them.

## Roles

| Role | Signs in through | App |
|---|---|---|
| `anonymous` | — | both (login screens only) |
| `guard` | `POST /v1/auth/guard/login` | Suivi Visiteurs |
| `supervisor` | `POST /v1/auth/supervisor/login` | Gestion Visiteurs |

## Permission table (deny by default)

Every route MUST have a row. A route without a row makes the backend refuse to start (research R-8).
Later features add rows; the generated RBAC test then covers them.

| Route | anonymous | guard | supervisor | Feature |
|---|:-:|:-:|:-:|---|
| `POST /v1/auth/guard/login` | ✔ | ✔ | ✔ | 001 |
| `POST /v1/auth/supervisor/login` | ✔ | ✔ | ✔ | 001 |
| `GET /v1/auth/session` | | ✔ | ✔ | 001 |
| `POST /v1/auth/logout` | | ✔ | ✔ | 001 |
| *vehicle entry/exit, lookup, present list, call* | | ✔ | per 003 | 002 |
| *monitoring, search, history, deletion* | | | ✔ | 003 |
| *administration, contacts write, unlock* | | | ✔ | 004 |
| *contacts read* | | ✔ | ✔ | 004 |
| *exports* | | | ✔ | 006 |

Rows in italics are placeholders for later contracts, shown so that the CDC §9 criterion 7 rule
(a guard cannot reach administration) is visible from the first contract.

## Error catalogue

Format: RFC 9457 `application/problem+json` with a stable `code`. Apps display their own French
text from `code` (mapping in `packages/mobile-core`), never the server's `title`/`detail`.

| code | HTTP | When | French message shown (proposal) |
|---|---|---|---|
| `VALIDATION_FAILED` | 400 | Body does not match the schema; `fields` lists problems | « Données invalides. » |
| `INVALID_CREDENTIALS` | 401 | Wrong identifier, wrong password, unknown identifier — identical (FR-002) | « Identifiant ou mot de passe incorrect. » |
| `ACCOUNT_TEMPORARILY_LOCKED` | 423 | Guard identifier reached 5 failures; `retryAfterSeconds` (FR-005) | « Accès temporairement bloqué. Réessayez plus tard ou contactez le responsable. » |
| `LOGIN_THROTTLED` | 429 | Responsable attempt before the delay is over; `Retry-After` (FR-010) | « Trop de tentatives. Réessayez dans N secondes. » |
| `UNAUTHENTICATED` | 401 | No token or unknown token | back to login |
| `SESSION_EXPIRED` | 401 | Absolute lifetime or inactivity exceeded (FR-008, FR-016) | « Session expirée. Veuillez vous reconnecter. » |
| `SESSION_REVOKED` | 401 | Ended by password change or deactivation (FR-017) | « Session terminée. Veuillez vous reconnecter. » |
| `FORBIDDEN_ROLE` | 403 | Role not allowed for the route (FR-014) | « Accès refusé. » |
| `INTERNAL_ERROR` | 500 | Unexpected failure | « Erreur du serveur. Réessayez. » |
| *(no response)* | — | Network unreachable (spec edge case) | « Serveur injoignable. Vérifiez la connexion. » |

## Audit events written by 001 (FR-015)

`auth.login` (success/failure), `auth.lockout`, `auth.throttled`, `auth.logout`,
`auth.session_end` (with `end_reason`), `access.denied` (role, route).
