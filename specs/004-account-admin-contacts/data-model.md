# Data Model: 004 Account Administration & Bloc Contacts

Changes to tables from 001 and 002. No new table.

## guards (001) — changes

| Field | Change |
|---|---|
| identifier | CHECK `identifier ~ '^[a-z0-9._-]{1,32}$'` (research D-7) |
| must_change_password | now used: true at creation and after a reset by the Responsable |
| deactivated_at | **new**, timestamptz NULL; set when `active` becomes false |

Trigger `guards_active_limit` (research D-1): on INSERT, or UPDATE making `active` true, takes an
advisory transaction lock and refuses a 11th active guard.

**Guard account states**

```text
 created (active, must_change) ──first login + new password──► active
 active ──Responsable resets password──► active, must_change (sessions revoked)
 active ──deactivate──► inactive (sessions ended, reason deactivated)
 inactive ──reactivate (if < 10 active)──► active
 any ──5 failures──► locked (001) ──15 min or Responsable unlock──► unlocked
```

## sessions (001) — change

| Field | Change |
|---|---|
| restricted | **new**, boolean NOT NULL default false; true when created for a guard with `must_change_password` (research D-2) |

## blocs (002) — rules

`representative_phone` CHECK `representative_phone ~ '^\+?[0-9]{8,15}$'` (normalized, D-5);
`representative_name` max 80 characters. Both may be NULL (Bloc without representative).

## supervisor (001) — unchanged

Password changed by the Responsable in the app or by the CLI (D-4).

## Audit actions (no passwords, ever)

`admin.guard_created`, `admin.guard_password_reset`, `admin.guard_deactivated`,
`admin.guard_reactivated`, `admin.guard_unlocked`, `admin.bloc_contact_updated`
(details: bloc number, which fields changed — not the old/new phone), `auth.password_changed`
(guard first login or Responsable own change), `system.supervisor_password_reset` (CLI).
