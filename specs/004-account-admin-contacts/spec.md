# Feature Specification: Account Administration & Bloc Contacts

**Feature Branch**: `004-account-admin-contacts`

**Created**: 2026-12-01

**Status**: Draft

**Input**: User description: "Account administration and Bloc contact management in Gestion
Visiteurs: create and deactivate Gardien accounts (CDC-OPT), initial credentials and first-login
change, password policy, early unlock of a locked Gardien, Bloc representative contacts (Blocs
01–11), Gardien read-only access to contacts, audit trail. Out of scope: vehicle workflows (002),
monitoring/search (003), exports (006)."

**Sources**: CDC §2, §3.6, §4.1, §4.6, §5, §6, §7, §9, §10; Constitution v1.1.0 (Principles III,
IV). Auth, lockout and sessions: spec 001 (Clarifications Q1–Q3).

**Tags**: **[CDC]** mandatory · **[CDC-OPT]** optional in the CDC · **[REC]** team
recommendation · **[DECISION]** fixed team decision.

## Clarifications

### Session 2026-12-01

The CDC is silent on these points; answers are team decisions, recorded as [DECISION].

- Q1: Password policy for both roles? → A: At least 8 characters, containing at least one
  letter and one digit. [DECISION]
- Q2: Must a new guard change the initial password at first login? → A: Yes; no function is
  available until it is changed. [DECISION]
- Q3: How does a Responsable who forgot the password get back in? → A: No recovery inside the
  apps. A server administrator resets it, following the documented deployment procedure
  (CDC §8). [DECISION]
- Correction (same session): the 10-guard limit counts **active** accounts only; deactivated
  accounts do not count. [DECISION]
- Guard identifier format (analysis follow-up, 2026-12-01): 1 to 32 characters among letters,
  digits, `.`, `_` and `-`; stored in lower case; unique; never changed. [DECISION]

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Change a guard's password (Priority: P1)

The Responsable sees the list of guard identifiers and sets a new password for any of them. The
change applies immediately: the old password stops working.

**Why this priority**: Mandatory in the CDC (§4.6) and acceptance criterion 6 (§9).

**Independent Test**: Change a guard's password and confirm the old one is refused and the new one
accepted at the next login.

**Acceptance Scenarios**:

1. **Given** guard accounts exist, **When** the Responsable opens guard management, **Then** the
   list of guard identifiers is shown. [CDC §4.6]
2. **Given** a guard, **When** the Responsable sets a new password that meets the policy, **Then**
   the old password is refused and the new one accepted immediately. [CDC §4.6, §9 criterion 6]
   Session effect: spec 001 FR-017.
3. **Given** a new password shorter than 8 characters, or without at least one letter and one
   digit, **Then** it is refused with the reason. [DECISION, Q1]

---

### User Story 2 - Manage Bloc representative numbers (Priority: P1)

The Responsable sees the list of Blocs 01–11 and updates the phone number of each Bloc's
representative. The new number is used at once by the guards' call button.

**Why this priority**: Mandatory (CDC §4.6) and acceptance criterion 6 (§9); the guard call feature
(spec 002) depends on it.

**Independent Test**: Change Bloc 05's number and immediately start a call from a guard device for
a vehicle visiting Bloc 05; the new number is dialled.

**Acceptance Scenarios**:

1. **Given** the Bloc list, **When** the Responsable opens it, **Then** Blocs 01–11 are shown with
   their representative's name and phone number. [CDC §4.6, §5, §10]
2. **Given** a Bloc, **When** the Responsable saves a new phone number, **Then** Suivi Visiteurs
   uses it for the next call. [CDC §4.6, §9 criterion 6]
3. **Given** an entry that is not a callable phone number, **When** saved, **Then** it is refused.
   [REC]

---

### User Story 3 - Unlock a locked guard account early (Priority: P2)

A guard is locked out after 5 failed attempts (spec 001). The Responsable sees that the account is
locked and can unlock it at once instead of waiting 15 minutes.

**Why this priority**: Team decision from spec 001 Q1; avoids blocking the gate.

**Independent Test**: Lock a guard account with 5 failures; unlock it as Responsable; the guard
signs in immediately with the correct password.

**Acceptance Scenarios**:

1. **Given** a locked guard account, **When** the Responsable views the guard list, **Then** the
   account is shown as locked with the time the lock ends. [DECISION, spec 001 Q1]
2. **Given** a locked account, **When** the Responsable unlocks it, **Then** the guard can sign in
   immediately and the failed-attempt count is reset. [DECISION, spec 001 Q1]

---

### User Story 4 - Change the Responsable's own password (Priority: P2)

The Responsable changes their own password by giving the current password and the new one.

**Why this priority**: Mandatory (CDC §4.1), deferred here from spec 001.

**Independent Test**: Change the password, sign out, sign in with the new password; the old one is
refused.

**Acceptance Scenarios**:

1. **Given** a signed-in Responsable, **When** they enter the correct current password and a valid
   new one, **Then** the new password is required from the next login. [CDC §4.1]
2. **Given** a wrong current password, **Then** the change is refused. [REC]

---

### User Story 5 - Create and deactivate guard accounts (Priority: P3, optional)

The Responsable creates a guard account (identifier + initial password) and can deactivate or
reactivate it. A deactivated guard cannot sign in; their past operations stay attributed to them.

**Why this priority**: [CDC-OPT §4.6] "Option recommandée".

**Independent Test**: Create a guard, sign in with it; deactivate it, check login is refused and
history still shows the guard.

**Acceptance Scenarios**:

1. **Given** fewer than 10 active guard accounts, **When** the Responsable creates one with a new
   identifier and an initial password, **Then** the guard can sign in and must immediately set a
   new password before using any function. [CDC-OPT §4.6, §10] [DECISION, Q2]
2. **Given** 10 active guard accounts exist, **When** a creation or a reactivation is attempted,
   **Then** it is refused. [CDC §10 "nombre max de gardiens : 10"] [DECISION: active only]
3. **Given** an identifier already used, **When** a creation is attempted, **Then** it is refused.
   [CDC §3.1 — the identifier identifies the guard]
4. **Given** an active guard, **When** the Responsable deactivates it, **Then** login is refused
   with the generic error of spec 001, and past visits keep showing that guard. [CDC-OPT §4.6,
   §5 "actif"]
5. **Given** a deactivated guard, **When** reactivated, **Then** they can sign in again.
   [CDC-OPT §4.6]

---

### Edge Cases

- **Deactivating a guard who is signed in**: their session ends at its next action and nothing is
  recorded under it. [REC, consistent with spec 001 FR-017]
- **Deactivating the last active guard**: allowed; the Responsable is warned that no guard will be
  able to sign in. [REC] Guards never administer the system, so access to administration is not
  affected.
- **Duplicate identifier**: refused (US5 scenario 3).
- **Bloc with no representative or no number**: shown as missing in the list; the guard's call
  button reports that no number is available (spec 002). [REC]
- **Responsable forgets their password**: no recovery inside the apps; a server administrator
  resets it following the deployment procedure, and the reset is logged. [DECISION, Q3]
- **Guard password reset by the Responsable** (US1): [REC] treated like an initial password, so
  the guard must change it at next login, consistent with Q2.
- **Number changed while a guard is calling**: the call in progress is unaffected; the next call
  uses the new number. [REC]
- **10-guard limit and deactivated accounts**: only active accounts count; a deactivated account
  keeps its identifier and history but frees a place. Reactivating it is refused while 10 accounts
  are active. [DECISION — CDC §10 does not specify]

## Requirements *(mandatory)*

### Functional Requirements

**Guards**

- **FR-001** [CDC §4.6]: The Responsable MUST see the list of guard identifiers, with active and
  locked status.
- **FR-002** [CDC §4.6, §9]: The Responsable MUST be able to set a new password for any guard;
  it MUST take effect immediately.
- **FR-003** [DECISION, spec 001 Q1]: The Responsable MUST be able to unlock a locked guard account
  before the 15-minute lock ends; unlocking resets the failed-attempt count.
- **FR-004** [CDC-OPT §4.6]: The Responsable MAY create guard accounts (identifier + initial
  password) and deactivate/reactivate them. Identifiers MUST be unique and MUST NOT be changed
  after creation. [REC: not changed, so history stays attributable] Identifiers MUST have 1 to 32
  characters among letters, digits, `.`, `_`, `-`, compared without case. [DECISION 2026-12-01]
- **FR-005** [CDC §10] [DECISION]: No more than 10 guard accounts MUST be active at the same time;
  deactivated accounts do not count. Creation and reactivation beyond the limit MUST be refused.
- **FR-006** [DECISION, Q2]: A guard signing in with an initial password MUST set a new password
  before any other function is available.
- **FR-007** [CDC §5, §3.7]: A deactivated guard MUST NOT be able to sign in; their recorded
  operations MUST remain attributed to them.

**Passwords**

- **FR-008** [CDC §4.1]: The Responsable MUST be able to change their own password, giving the
  current one.
- **FR-009** [DECISION, Q1]: Every password set for either role MUST have at least 8 characters,
  including at least one letter and one digit.
- **FR-009b** [DECISION, Q3]: There MUST be no password recovery inside the apps; the Responsable
  password is reset by a server administrator following the documented deployment procedure
  (CDC §8), and the reset MUST be logged.
- **FR-010** [CDC §7]: Passwords MUST never be displayed or stored in readable form, including to
  the Responsable.

**Bloc contacts**

- **FR-011** [CDC §4.6, §10]: The Responsable MUST see Blocs 01–11 with the representative's name
  and phone number, and MUST be able to change the phone number.
- **FR-012** [CDC §4.6, §9]: A changed number MUST be used by Suivi Visiteurs immediately.
- **FR-013** [CDC §3.6]: Guards MUST be able to call the representative of any Bloc; they MUST
  NOT be able to change any contact. [CDC §2]
- **FR-014** [REC]: The representative's name MUST be editable together with the number (CDC §5
  lists the name; §4.6 only mentions the number).

**Audit and access**

- **FR-015** [CDC §6]: Every administrative action (password change, unlock, creation,
  deactivation, reactivation, contact change) MUST be logged with who, what and when — never with
  the password itself.
- **FR-016** [CDC §2, §7, §9 criterion 7]: All functions in this spec except FR-013 MUST be
  available to the Responsable only.

### Key Entities

- **Gardien account**: identifier (unique, fixed), password (never readable), active flag, lock
  state, "must change password" state. [CDC §5, spec 001] [DECISION, Q2]
- **Responsable credential**: single password. [CDC §5]
- **Bloc**: number 01–11, representative name, representative phone. [CDC §5, §10]
- **Administrative log entry**: who, what, when. [CDC §6]

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: After a guard password change, the old password is refused at the very next attempt
  in 100% of tests (CDC §9 criterion 6).
- **SC-002**: After a representative number change, the next call from a guard device uses the new
  number in 100% of tests (CDC §9 criterion 6).
- **SC-003**: A guard unlocked by the Responsable signs in successfully at the next attempt in 100%
  of tests.
- **SC-004**: The Responsable completes a guard password change or a contact change in under 1
  minute in 90% of trials.
- **SC-005**: 100% of administrative actions appear in the log; 0 log entries contain a password.
- **SC-006**: 0 administrative functions are reachable from a guard session (CDC §9 criterion 7).

## Assumptions

- The list of Blocs (01–11) is fixed; Blocs are not created or removed. [CDC §4.6, §10]
- Lockout rules and session effects are defined in spec 001.
- How the very first Responsable password and initial guard accounts are set up at installation
  belongs to the deployment procedure (CDC §8).
- If guard creation (CDC-OPT) is not delivered, guard accounts are provisioned at deployment.
