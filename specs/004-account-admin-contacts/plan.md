# Implementation Plan: Account Administration & Bloc Contacts

**Branch**: `004-account-admin-contacts` | **Date**: 2026-12-01 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/004-account-admin-contacts/spec.md`

## Summary

The Responsable manages guard accounts (list, create, reset password, deactivate, reactivate,
unlock) and Bloc representative contacts in Gestion Visiteurs; changes take effect immediately.
`mustChangePassword`, present in the 001 contract since the start, is activated: new or reset guards
get a restricted session until they choose a new password. The limit of 10 active guards is enforced
by a database trigger serialized with an advisory lock. One password rule (≥ 8 characters, a letter
and a digit) lives in `packages/contract`. The Responsable's forgotten password is reset only on the
server with a documented CLI command. Every administrative action is audited, never with passwords.

## Technical Context

**Language/Version**: unchanged.

**Primary Dependencies**: PWD-1…PWD-6 and 001 R-1…R-9 reused. No new dependency.

**Storage**: PostgreSQL — columns `guards.deactivated_at`, `sessions.restricted`, CHECKs on
identifiers and phones, trigger `guards_active_limit`.

**Testing**: as before; plus a concurrency test for the limit and a route × restricted-session
matrix test.

**Target Platform / Project Type**: unchanged; plus a CLI command run in the API container.

**Performance Goals**: admin actions ≤ 1 s; a change visible to guards at their next request.

**Constraints**: passwords never displayed, logged or returned; additive contract; guards cannot
reach any route of this feature (CDC §9-7).

**Scale/Scope**: ≤ 10 active guards, 11 Blocs, 8 endpoints, 1 CLI command.

No NEEDS CLARIFICATION remain.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle / rule | Status | How |
|---|---|---|
| II. ≤ 10 active guards (v1.1.1), rejected server-side | ✅ | DB trigger + advisory lock (D-1) |
| II. New representative number used immediately | ✅ | 002 `GET /blocs` no-store (D-6) |
| III. Guard password change by the Responsable effective immediately; revoke sessions [REC] | ✅ | D-8, 001 revocation |
| III. Responsable can change own password; hashed passwords | ✅ | `POST /auth/password`; Argon2id |
| III. Strict separation; UI hiding is not a control | ✅ | permission rows; restricted session enforced server-side (D-2) |
| IV. Every action logged; no secrets in logs | ✅ | audit actions in data-model.md |
| VI. Additive contract, stable codes, contract tests | ✅ | additive contract; changes.md |
| VII. French, large controls, dark mode | ✅ | admin screens on `mobile-core` |
| VIII. §9 criteria 6 and 7 | ✅ | quickstart 1, 2, 8 |
| Open decisions compared (≥ 2 options) | ✅ | D-1 limit, D-2 enforcement, D-3 rules, D-4 reset, D-5 phone |
| Deployment procedure (CDC §8) | ✅ | reset/first-password CLI documented |

**Post-design re-check**: ✅ no violation.

## Project Structure

### Documentation

```text
specs/004-account-admin-contacts/
├── plan.md  research.md  data-model.md  quickstart.md
└── contracts/  admin.openapi.yaml  changes.md
```

### Source Code (changes only)

```text
packages/contract/src/   admin.ts  password.ts (passwordPolicy)  permissions.ts (+allowedWhenRestricted)
packages/contract/mock/  guards g01–g09, gnew, 10-active limit, restricted sessions
backend/src/
├── db/                  # migration: columns, CHECKs, trigger guards_active_limit
├── admin/               # guards and blocs routes
├── auth/                # restricted session, POST /auth/password
└── cli/                 # admin:reset-supervisor-password
docs/operations/reset-responsable-password.md   # (Elhassane) deployment procedure

packages/mobile-core/src/ui/   # (Samer) PasswordRulesHint, PasswordChangeForm (used by both apps)
apps/supervisor/app/admin/     # (Samer) guards list/detail, create, reset, (de)activate, unlock,
                               #   contacts list/edit, own password
apps/guard/app/first-login/    # (Aymene) mandatory password change; PASSWORD_CHANGE_REQUIRED handling
```

**Structure Decision**: unchanged monorepo. The password change form is shared in `mobile-core`
because both apps need it.

## Parallel Development

### Before the freeze

| Elhassane | Aymene | Samer |
|---|---|---|
| Migration: columns, CHECKs, trigger + concurrency test | Guard first-login screen layout using the shared form (fake API) | `mobile-core`: PasswordChangeForm, PasswordRulesHint (local rule copy until the contract lands) |
| CLI command + operations doc | Handling of `403 PASSWORD_CHANGE_REQUIRED` → route to first-login screen | Admin screens with fake data: guards list, actions, contacts |

### Step 1 — Contract freeze

**Batch 2 (003 + 004 + 005)** — frozen with 003 and 005 (constitution v1.1.2 [REC]). Review
`admin.openapi.yaml` and `changes.md`; Elhassane writes Zod schemas, `passwordPolicy` and the
permission column; PR approved by all three; version number assigned in merge order. **Samer**
then writes 004's contract tests and mock extension (reviewed by Elhassane) and replaces his local
rule copy by `passwordPolicy` from the contract.

### After the freeze

| Elhassane | Aymene | Samer |
|---|---|---|
| Routes, restricted session, reset/deactivate transactions with revocation | First-login flow on the mock (`gnew`), Maestro flow | Admin screens wired to the mock; own password change |
| Contract suite `--target=real`; restricted-session matrix test | Check the call screen after a number change (002) on the mock | Jest + Maestro admin flows |

### Integration checkpoints

| Checkpoint | Condition | Then |
|---|---|---|
| **CP1** | contract merged; suite green on mock | both apps build on the mock |
| **CP2** | suite green on real; limit concurrency test green | apps switch to real |
| **CP3** | quickstart steps 1–8 pass on real phones; CLI procedure run once on the server | merge to `main`, tag the contract version (merge order) |

## Complexity Tracking

No constitution violations. Nothing to justify.
