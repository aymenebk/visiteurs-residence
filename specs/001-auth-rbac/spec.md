# Feature Specification: Authentication & Role-Based Access

**Feature Branch**: `001-auth-rbac`

**Created**: 2026-12-01

**Status**: Draft

**Input**: User description: "Authentication and role-based access for the Suivi Visiteurs and
Gestion Visiteurs applications: Gardien login, Responsable login, role separation, lockout after
repeated failures, manual and inactivity logout, non-revealing login errors. Out of scope:
creating/deactivating guard accounts, vehicle workflows, offline behavior."

**Sources**: Cahier des Charges (CDC) §1.3, §2, §3.1, §3.7, §4.1, §4.6, §6, §7, §9, §10;
Constitution v1.1.0 (Principles III, IV, VII, VIII).

**Tags** (per constitution): **[CDC]** mandatory, from the CDC · **[CDC-OPT]** optional in the
CDC · **[REC]** team recommendation, not in the CDC · **[DECISION]** fixed team decision.

## Clarifications

### Session 2026-12-01

The CDC is silent on these points; answers are team decisions, recorded as [DECISION].

- Q1: How long does a guard lockout last, and can it end early? → A: 15 minutes, automatic
  unlock; the Responsable can also unlock the account early (the unlock action is specified in
  feature 004, administration). [DECISION]
- Q2: After how long without interaction is the Responsable signed out? → A: 15 minutes by
  default, configurable without changing the apps. [DECISION]
- Q3: Should repeated failed Responsable logins be blocked? → A: No full lock. A growing delay
  between attempts, tracked per account **and** per source (device), so attempts from one source
  never slow down the Responsable's login from another. Rationale: there is a single Responsable,
  so a full lock would let anyone deny access to administration. [DECISION]

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Gardien signs in to Suivi Visiteurs (Priority: P1)

A guard on duty opens Suivi Visiteurs, enters their identifier and password, and reaches the home
screen. From then on, everything they record is attributed to them. If they mistype, they are told
the login failed without being told which field was wrong.

**Why this priority**: Every guard operation must be attributed to the logged-in guard
(CDC §3.1, §3.7). Without this, no vehicle entry or exit can be recorded with a responsible guard,
which is the first objective of the project (CDC §1.2).

**Independent Test**: With one guard account provisioned, sign in with correct and incorrect
credentials and confirm access, the generic error, and that the session carries the guard's
identity.

**Acceptance Scenarios**:

1. **Given** an active guard account, **When** the guard enters the correct identifier and
   password, **Then** they reach the Suivi Visiteurs home screen and the session is associated
   with their identifier. [CDC §3.1]
2. **Given** an active guard account, **When** the guard enters a correct identifier and a wrong
   password, **Then** the login is refused with a message that does not say which field is
   wrong. [CDC §3.1]
3. **Given** no account with the entered identifier, **When** someone attempts to sign in,
   **Then** the login is refused with exactly the same message as in scenario 2. [CDC §3.1]
4. **Given** a guard is signed in, **When** they perform any operation, **Then** the operation is
   recorded with their identifier and a timestamp. [CDC §3.1, §3.7, §6]

---

### User Story 2 - Strict separation between Gardien and Responsable (Priority: P1)

A guard can only do guard work: record entries/exits, look up a vehicle, view present vehicles,
call a bloc representative. Administrative functions (guard passwords, representative phone
numbers, deletion of photos/histories, global consultation and statistics) belong to the
Responsable only. If a guard tries to reach an administrative function by any means, the request
is refused and nothing changes.

**Why this priority**: CDC §7 requires rights "strictement séparés", and CDC §9 makes "Un gardien
ne peut pas accéder aux fonctions d'administration" an acceptance criterion.

**Independent Test**: With a signed-in guard, attempt every administrative function (through the
guard app and by directly addressing the shared server with the guard's session) and confirm each
is refused and no data changes.

**Acceptance Scenarios**:

1. **Given** a signed-in guard, **When** they use Suivi Visiteurs, **Then** no administrative
   function is offered anywhere in the app. [CDC §2, §3]
2. **Given** a signed-in guard, **When** an administrative request is made with their session
   (e.g. change a guard password, change a representative number), **Then** it is refused with an
   "access denied" outcome and no data is modified. [CDC §7, §9]
3. **Given** a guard's identifier and password, **When** they are used on the Gestion Visiteurs
   login, **Then** access is refused (Gestion Visiteurs accepts only the Responsable password).
   [CDC §2, §4.1]
4. **Given** a refused administrative attempt by a guard, **When** the Responsable later reviews
   the activity log, **Then** the attempt appears with the guard's identifier, the action
   attempted and the time. [CDC §6] [REC: logging refused attempts]

---

### User Story 3 - Responsable signs in to Gestion Visiteurs (Priority: P2)

The guards' supervisor opens Gestion Visiteurs, enters the Responsable password and reaches the
dashboard, with access to all consultation, search, statistics and administration functions.

**Why this priority**: Required for every Gestion Visiteurs feature, but the guard workflow (P1)
delivers the core recording value first.

**Independent Test**: Sign in with the correct and an incorrect Responsable password; confirm
dashboard access and a generic error respectively.

**Acceptance Scenarios**:

1. **Given** the Responsable password is set, **When** the correct password is entered, **Then**
   the Responsable reaches the Gestion Visiteurs dashboard. [CDC §4.1, §4.2]
2. **Given** the Responsable password is set, **When** a wrong password is entered, **Then**
   access is refused with a generic failure message. [CDC §4.1] [REC: same generic wording as
   Suivi Visiteurs]
3. **Given** a signed-in Responsable, **When** they open any consultation, search or
   administration function, **Then** access is granted. [CDC §2]

---

### User Story 4 - Lockout after repeated failed attempts (Priority: P2)

After several consecutive failed login attempts on a guard identifier, the account is temporarily
locked: further attempts are refused, even with the correct password, until the lock ends.

**Why this priority**: Explicitly required by CDC §3.1; protects guard accounts against password
guessing. Lower than P1 because sign-in works without it, but required for acceptance.

**Independent Test**: Make consecutive failed attempts on one identifier up to the threshold,
then try the correct password and confirm refusal; after the lock ends, confirm access.

**Acceptance Scenarios**:

1. **Given** a guard account with no recent failures, **When** 5 consecutive failed attempts are
   made on its identifier, **Then** the account becomes temporarily locked. [CDC §3.1: "par
   exemple 5"]
2. **Given** a locked guard account, **When** the correct password is entered, **Then** access is
   refused and the user is told access is temporarily blocked. [CDC §3.1]
3. **Given** a guard account with some failed attempts below the threshold, **When** the guard
   signs in successfully, **Then** the failure count starts again from zero. [REC]
4. **Given** a guard account locked at time T, **When** the guard signs in with the correct
   password after T + 15 minutes, **Then** access is granted. [CDC §3.1 "temporaire"]
   [DECISION: 15 min]
5. **Given** a locked guard account, **When** the Responsable unlocks it before the 15 minutes
   are over, **Then** the guard can sign in immediately with the correct password.
   [DECISION; unlock action specified in feature 004]

---

### User Story 5 - Ending a session: manual logout and inactivity (Priority: P3)

A guard can sign out from any screen, e.g. at shift change, so the next guard does not record
operations under the wrong name. The Responsable's session closes automatically after a period of
inactivity, so an unattended device does not expose administration functions.

**Why this priority**: Required by CDC §3.1 and §4.1; important for correct attribution at shift
change but not needed to demonstrate sign-in.

**Independent Test**: Sign out from several different guard screens; leave the Responsable app
idle beyond the timeout; confirm both return to the login screen and the old session can no
longer be used.

**Acceptance Scenarios**:

1. **Given** a signed-in guard on any screen, **When** they choose logout, **Then** they return
   to the login screen and their session can no longer be used. [CDC §3.1]
2. **Given** a signed-in Responsable, **When** no interaction occurs for the inactivity period,
   **Then** they are signed out automatically and must enter the password again.
   [CDC §4.1] Inactivity period: 15 minutes by default, configurable. [DECISION]
3. **Given** a signed-in Responsable, **When** they choose logout, **Then** they return to the
   login screen. [REC: the CDC states only automatic logout for the Responsable]
4. **Given** any session, **When** it has expired, **Then** the next action is refused and the
   user is returned to the login screen without the action being recorded. [CDC §7 "sessions avec
   expiration"]
5. **Given** a signed-in guard, **When** the Responsable changes that guard's password,
   **Then** the old password no longer works and the guard's current session ends at its next
   action. [CDC §4.6, §9 "effectif immédiatement"] [REC: ending current sessions]

---

### Edge Cases

- **Locked account, correct password**: refused with the "temporarily blocked" message; no
  operation is possible until the lock ends (US4).
- **Failed attempts on an unknown identifier**: same generic error as a wrong password; the
  response MUST NOT reveal whether the identifier exists. [CDC §3.1] Unknown identifiers follow
  the same lockout rule (next edge case).
- **Lockout message vs. identifier secrecy**: a "temporarily blocked" message reveals that the
  identifier exists. [REC] Show the blocked message for any identifier that reaches the threshold,
  existing or not, so lockout does not reveal which identifiers exist.
- **Session expires in the middle of an operation**: the operation is refused, not recorded, and
  the user is sent back to login; nothing is recorded under an expired or anonymous identity.
  [CDC §3.7 "rattachée au gardien connecté"]
- **Guard password changed while the guard is signed in**: see US5 scenario 5. [CDC §4.6, §9]
- **Same guard signed in on two devices**: [REC] allowed; each operation is still attributed to
  the guard. The CDC does not restrict this.
- **Shift change without logout**: operations by the second guard would be attributed to the
  first. Mitigated by logout on every screen (CDC §3.1); guard inactivity logout is not required
  by the CDC (see Assumptions).
- **Repeated wrong Responsable passwords**: the CDC requires lockout only for guard accounts
  (§3.1). The Responsable is never locked; each further failure from the same source adds a
  growing wait before the next attempt is accepted. A stranger hammering the login from one
  device does not delay the real Responsable on another device. [DECISION, Q3]
- **Locked guard on a night shift with no Responsable available**: the lock ends by itself after
  15 minutes. [DECISION, Q1]
- **Deactivated guard account** [CDC-OPT §4.6]: if account deactivation is delivered (separate
  feature), a deactivated guard is refused with the same generic error and any current session
  ends.
- **No network at login**: out of scope (offline behavior); the user is told the server cannot be
  reached, distinct from the credential error.

## Requirements *(mandatory)*

### Functional Requirements

**Gardien authentication (Suivi Visiteurs)**

- **FR-001** [CDC §3.1]: Suivi Visiteurs MUST require a guard identifier and password before any
  function is available.
- **FR-002** [CDC §3.1]: A failed login MUST show one single error message, identical whether the
  identifier, the password, or both are wrong, or the identifier does not exist.
- **FR-003** [CDC §3.1, §3.7, §6]: The signed-in guard's identifier MUST be attached to every
  operation they perform, together with a timestamp.
- **FR-004** [CDC §3.1]: A logout action MUST be reachable from every screen of Suivi Visiteurs.
- **FR-005** [CDC §3.1]: After 5 consecutive failed attempts on a guard identifier, the account
  MUST be temporarily locked; while locked, every login attempt on it MUST be refused, including
  with the correct password. The lock MUST end automatically 15 minutes after it starts, or
  earlier if the Responsable unlocks the account. [DECISION, Q1]
- **FR-006** [REC]: A successful login MUST reset the failed-attempt count for that identifier.

**Responsable authentication (Gestion Visiteurs)**

- **FR-007** [CDC §2, §4.1]: Gestion Visiteurs MUST require the Responsable password before any
  function is available. Guard credentials MUST NOT grant access to Gestion Visiteurs.
- **FR-008** [CDC §4.1]: The Responsable session MUST end automatically after a period of
  inactivity. The period MUST default to 15 minutes and MUST be adjustable without releasing a
  new version of the apps. [DECISION, Q2]
- **FR-009** [REC]: Gestion Visiteurs MUST offer a manual logout.
- **FR-010** [DECISION, Q3]: The Responsable login MUST NOT be locked. After repeated failed
  attempts, each further attempt from the same source MUST wait an increasing delay before it is
  accepted. The delay MUST be tracked per account and per source together, so failures from one
  source do not delay attempts from another. A successful login resets the delay for that source.

**Role separation**

- **FR-011** [CDC §2, §7]: The system MUST recognise exactly two roles, Gardien and Responsable,
  with strictly separated rights.
- **FR-012** [CDC §2, §3]: A Gardien MUST be able to: record entries and exits, look up a vehicle,
  view present vehicles, call a bloc representative — and nothing else.
- **FR-013** [CDC §2, §4, §10]: Only the Responsable MUST be able to: consult all records, search
  and filter, see presence statistics, manage guard passwords, manage representative phone
  numbers, delete photos and histories.
- **FR-014** [CDC §7, §9]: Every administrative request made with a Gardien session MUST be
  refused with an "access denied" outcome and MUST NOT change any data, whichever app or channel
  it comes from.
- **FR-015** [CDC §6] [REC]: Every successful login, failed login, lockout, logout (manual or
  automatic) and refused access attempt MUST be logged with who (identifier when known), what and
  when.

**Sessions**

- **FR-016** [CDC §7]: Every session MUST have an expiration; an expired session MUST NOT be
  usable for any operation, and the user MUST be returned to the login screen.
- **FR-017** [CDC §4.6, §9]: When a guard's password is changed, the old password MUST stop
  working immediately. [REC] That guard's existing sessions MUST end as well.

**Security of credentials**

- **FR-018** [CDC §7]: Passwords MUST never be stored or displayed in readable form, and
  credentials MUST only travel over encrypted connections.
- **FR-019** [CDC §7]: Login screens MUST follow the field ergonomics of the apps: large
  controls, usable with one hand, readable by day and night (dark mode), interface in French.

### Key Entities

- **Gardien account**: identifier, password (never readable), active flag [CDC §5], count of
  consecutive failed attempts and lock state [CDC §3.1]. At most 10 active guards [CDC §10;
  constitution v1.1.1], enforced by feature 004.
- **Responsable credential**: a single password, changeable by the Responsable [CDC §4.1, §5].
- **Session**: who is signed in (role, guard identifier if Gardien), when it started, when it
  expires or ended and why (logout, inactivity, expiry, password change). [CDC §3.1, §4.1, §7]
- **Activity log entry**: who, what, when, outcome — for authentication and access events.
  [CDC §6]

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A guard with valid credentials reaches the Suivi Visiteurs home screen in under
  15 seconds from opening the app, including typing, in 95% of attempts during field testing.
- **SC-002**: In acceptance testing, 100% of administrative functions are refused for a Gardien
  session, with no data modified (CDC §9 criterion 7).
- **SC-003**: For every combination of wrong identifier / wrong password / unknown identifier,
  the failure message is identical in 100% of tests.
- **SC-004**: The account is locked on exactly the 5th consecutive failed attempt in 100% of
  tests, and a correct password is refused while locked.
- **SC-005**: After a guard's password is changed, 100% of login attempts with the old password
  fail and the guard's open session is refused on its next action (CDC §9 criterion 6).
- **SC-006**: The Responsable session ends after the configured inactivity period (15 minutes by
  default) in 100% of tests, and the next action requires the password again.
- **SC-009**: A locked guard can sign in with the correct password once 15 minutes have passed,
  or immediately after an early unlock by the Responsable, in 100% of tests.
- **SC-010**: After repeated failed Responsable logins from one device, the wait grows with each
  further failure on that device, while a correct login from a second device succeeds with no
  added wait, in 100% of tests.
- **SC-007**: 100% of operations recorded during a guard session carry that guard's identifier;
  0 operations are recorded without an identity.
- **SC-008**: Every authentication and refused-access event in the tests appears in the activity
  log with who, what and when.

## Assumptions

- **Out of scope**: creating, activating and deactivating guard accounts [CDC-OPT §4.6]; the
  administration screen where the Responsable changes guard passwords [CDC §4.6]; the
  Responsable changing their own password [CDC §4.1] — both belong to the administration feature,
  together with the password policy (minimum length, etc.), which the CDC does not define.
  This spec only covers the effect of a guard password change on login and sessions.
- **Out of scope**: vehicle workflows and offline behavior (including offline login).
- **Dependency on feature 004 (administration)**: the Responsable's "unlock guard account"
  action (Q1), the password policy, and how a guard first receives their credentials.
- Guard accounts and the initial Responsable password are provisioned before first use; how is
  decided with the administration feature or deployment procedure [CDC §8].
- Inactivity logout is required by the CDC for the Responsable only (§4.1). Guard sessions are
  covered by the general session expiration of CDC §7 and by manual logout; no guard inactivity
  logout is specified. Session lifetime for guards is set in `/speckit-plan` so that a full shift
  is not interrupted. [REC]
- The lockout threshold of 5 is the CDC's own example (§3.1); it is used as the value unless the
  client states otherwise.
- Android only, French interface [CDC §7, §10]; technology choices follow the constitution's
  Technology Decisions and are not part of this spec.
