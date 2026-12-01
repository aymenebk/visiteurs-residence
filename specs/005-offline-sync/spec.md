# Feature Specification: Offline Operation & Synchronization (Suivi Visiteurs)

**Feature Branch**: `005-offline-sync`

**Created**: 2026-12-01

**Status**: Draft

**Input**: User description: "Offline operation and synchronization for Suivi Visiteurs
(CDC-OPT): keep registering entries/exits without network, keep transactions and photos on the
device until synced (across restarts and reboots), offline status and pending items indicator,
automatic sync with no duplicates, recovery from failed/partial sync, preserve guard and original
capture time, server-side validation and rejection handling, offline known-vehicle recognition and
duplicate-open-visit prevention. Out of scope: supervisor screens, administration, exports."

**Sources**: CDC §3.3, §3.4, §3.7, §6 ("Mode hors connexion (recommandé)", "Synchronisation"),
§7; Constitution v1.1.0 (Principle V, TODO(OFFLINE_TIMESTAMP)). Entry/exit workflow: spec 002.
Auth and sessions: spec 001.

**Tags**: **[CDC]** mandatory · **[CDC-OPT]** optional in the CDC · **[REC]** team
recommendation · **[DECISION]** fixed team decision. The whole feature is **[CDC-OPT]** (CDC §6
"recommandé"); requirements below are mandatory *if the feature is delivered*.

## Clarifications

### Session 2026-12-01

- Q1 (TODO(OFFLINE_TIMESTAMP)): Where does the time of an offline entry/exit come from? → A: The
  device clock at the moment of capture, recorded as the entry/exit time and flagged "hors
  ligne". The server also records when it received the item. Applies back to spec 002 (FR-024);
  constitution v1.1.1 points here. [DECISION] *Amended 2026-12-01 (analysis follow-up)*: a wrong
  device clock is detected by comparing the device clock **at send time** with the server clock
  (difference > 5 min), not capture time with receipt time, which differ normally after an
  outage. [DECISION]
- Q2: Can a guard sign in while offline, and what if the session expires offline? → A: Only a
  guard who has already signed in on this device can sign in offline. The password is checked
  only against a protected, non-reversible form stored on the device; the readable password is
  never stored. The 5-attempt lockout of spec 001 also applies offline. An expired session
  requires this offline sign-in. [DECISION]
- Q3: Who resolves an item refused at sync? → A: The Responsable, in Gestion Visiteurs; the guard
  who made it is informed. A refused item is never silently dropped: it is kept with its original
  data, photos and refusal reason until the Responsable resolves it. [DECISION]
- Offline limits (analysis follow-up, 2026-12-01): offline sign-in is refused when the guard's last
  online sign-in on this device is older than **7 days**; an offline item is attributed to the
  guard who made it only if that guard is active and had an online session on the same device
  within the last **30 days**, otherwise it is quarantined. [DECISION]

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Keep registering entries and exits without network (Priority: P1)

The network drops at the gate. The guard sees that the app is offline and keeps registering
entries and exits exactly as in spec 002: photo, plate check, destination, confirmation.

**Why this priority**: The purpose of the feature (CDC §6): the gate must not stop when the
network does.

**Independent Test**: Cut the network, register several entries and exits, and confirm each is
accepted on the device and shown as pending.

**Acceptance Scenarios**:

1. **Given** no network, **When** the guard registers an entry or exit, **Then** it is accepted on
   the device with plate, Bloc, Apartment, guard identifier and photo, and marked pending.
   [CDC §6]
2. **Given** no network, **Then** the app shows clearly that it is offline and how many items are
   pending. [REC]
3. **Given** no network, **When** an entry or exit is captured, **Then** its time is the device
   clock at capture, flagged "hors ligne"; at sync the server also records its receipt time.
   [DECISION, Q1]
4. **Given** a guard who has already signed in on this device and whose session has expired,
   **When** they sign in offline with the correct password, **Then** they can keep recording;
   after 5 consecutive failures the account is locked on the device as in spec 001.
   [DECISION, Q2]
5. **Given** a guard who has never signed in on this device, **When** they try to sign in
   offline, **Then** access is refused until the network returns. [DECISION, Q2]

---

### User Story 2 - Automatic synchronization with nothing lost or duplicated (Priority: P1)

When the network comes back, pending entries, exits and photos are sent automatically. Each one
is recorded once on the server, with the guard who made it and when it happened, and becomes
visible to the Responsable.

**Why this priority**: Without reliable sync, offline records are useless or harmful (CDC §6).

**Independent Test**: Create pending items offline, restore the network, interrupt it mid-sync,
restore again; confirm every item and photo is on the server exactly once.

**Acceptance Scenarios**:

1. **Given** pending items, **When** the network returns, **Then** they are sent without any guard
   action, in the order they were made. [CDC §6 "dès le retour de la connexion"]
2. **Given** a sync interrupted halfway, **When** it resumes, **Then** no item is recorded twice
   and none is lost. [REC]
3. **Given** a synced item, **Then** it keeps the identifier of the guard who made it, even if
   another guard is signed in at sync time. [CDC §3.7]
4. **Given** all items synced, **Then** the pending count is 0 and the items appear in Gestion
   Visiteurs. [CDC §6]

---

### User Story 3 - Pending data survives restarts (Priority: P1)

If the app is closed, crashes, or the phone reboots or runs out of battery while items are
pending, they are still there afterwards and sync later.

**Why this priority**: "No transaction or photo lost" is the core promise of the feature.

**Independent Test**: Create pending items, force-close the app and reboot the phone, then
restore the network; all items sync.

**Acceptance Scenarios**:

1. **Given** pending items and photos, **When** the app restarts or the device reboots, **Then**
   all are still pending. [REC]
2. **Given** pending items, **When** the guard signs out, **Then** the items are kept and still
   sync later under the guard who made them. [REC]

---

### User Story 4 - Rejected items are reported, never silently lost (Priority: P2)

When the server checks a synced item and refuses it — for example an exit for a vehicle another
guard already let out, or an entry for a vehicle that is already inside — the guard is told, and
the case is kept for review instead of disappearing.

**Why this priority**: Conflicts are expected with several guard devices; integrity rules of spec
002 still apply.

**Independent Test**: Make guard A record an exit offline while guard B records the same exit
online; sync A and confirm the conflict is reported and logged, and the visit is closed once.

**Acceptance Scenarios**:

1. **Given** a synced item that breaks a rule of spec 002 (second open visit, exit with no open
   visit, invalid Bloc/Apartment), **Then** the server refuses to apply it as is, and the item
   and its photo are kept. [Constitution Principle V]
2. **Given** a refused item, **Then** the guard who made it is informed and the event is logged.
   [CDC §6]
3. **Given** a refused item, **Then** it appears in Gestion Visiteurs for the Responsable with its
   original data, photos and refusal reason, and stays there until the Responsable marks it
   resolved. [DECISION, Q3]

---

### User Story 5 - Recognise vehicles while offline (Priority: P2)

Offline, the guard still sees what the device knows about a plate (previous destination, history,
presence) so known vehicles are handled quickly, and is warned when the device believes the vehicle
is already inside.

**Why this priority**: Keeps the offline flow close to the online one (spec 002 US3, US4).

**Independent Test**: With a device that was online before, cut the network and register a known
vehicle; its last destination is offered. Register an entry for a vehicle the device knows is
inside; the "already present" warning appears.

**Acceptance Scenarios**:

1. **Given** a plate known to the device, **When** registering offline, **Then** its last known
   destination and history are shown, marked as possibly out of date. [REC]
2. **Given** the device knows the vehicle is inside, **When** an entry is attempted offline,
   **Then** the "already present" warning of spec 002 appears. [CDC §3.3 step 5]
3. **Given** a plate unknown to the device, **Then** it is handled as a first visit (Bloc and
   Apartment required); the server checks it again at sync. [CDC §3.3]

---

### Edge Cases

- **Long outage** (hours or days): items keep accumulating; the guard sees the pending count and
  the age of the oldest pending item. [REC]
- **Device storage full**: the guard is warned before storage runs out; if an item cannot be saved
  with its photo, the app says so and does not pretend it was recorded. [REC]
- **Session expiring while offline**: the guard signs in again offline (only if they already
  signed in on this device); the lockout after 5 failures applies. [DECISION, Q2]
- **Guard password changed or account deactivated while a device is offline**: the device only
  learns it when the network returns. [REC] Items recorded offline in the meantime are still sent
  and checked by the server; the device updates its stored credentials at the next connection.
- **Conflicting items from two guard devices** (same plate, both offline): resolved at sync by the
  server rules; the second conflicting item is refused and reported (US4).
- **Device clock wrong**: offline times come from the device (Q1), so a wrong clock gives a
  wrong time. The server compares the device clock at send time with its own clock; a difference
  over 5 minutes flags the item for the Responsable; the time is not changed automatically.
  [DECISION 2026-12-01] A long outage alone does not flag anything.
- **App uninstalled or data cleared with pending items**: items are lost; the app warns that items
  are pending when the guard signs out. [REC]
- **Network flapping**: sync resumes where it stopped without duplicates (US2).

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001** [CDC-OPT §6]: Suivi Visiteurs MUST let the guard register entries and exits with no
  network, following spec 002.
- **FR-002** [REC]: The app MUST show when it is offline and how many items are pending sync.
- **FR-003** [CDC-OPT §6]: Pending items and their photos MUST be kept on the device until the
  server confirms them, including across app restarts, sign-outs and device reboots.
- **FR-004** [CDC-OPT §6]: Synchronization MUST start automatically when the network returns.
- **FR-005** [REC]: Each item MUST be recorded on the server exactly once, however many times it is
  sent.
- **FR-006** [CDC §3.7]: Each synced item MUST keep the identifier of the guard who made it.
- **FR-007** [DECISION, Q1]: The entry/exit time of an offline item MUST be the device clock at
  capture, never typed by the guard (CDC §3.7), and MUST be flagged "hors ligne". The server MUST
  also record its receipt time. [DECISION 2026-12-01] The server MUST flag an item for the
  Responsable when the device clock at send time differs from the server clock by more than
  5 minutes, or when the capture time is more than 5 minutes in the future; the time is never
  corrected automatically.
- **FR-008** [Constitution Principle II, V]: The server MUST apply all rules of spec 002 (single
  plate, single open visit, Bloc 01–11, Apartment 01–42) to synced items.
  [DECISION 2026-12-01, plate-cases OPEN-10] Exception: an item with an empty plate is an invalid
  request, not a rule violation; the app never queues one, and the server answers 400 instead of
  quarantining it.
- **FR-009** [REC]: An item refused at sync MUST NOT be deleted silently; it MUST be kept with its
  photo, reported to its guard and logged. [DECISION, Q3] It MUST be presented to the
  Responsable in Gestion Visiteurs with its original data, photos and refusal reason, and kept
  until the Responsable resolves it; the resolution is logged.
- **FR-010** [CDC §6]: Every sync, acceptance and refusal MUST be logged with who, what and when.
- **FR-011** [REC]: Offline, the app MUST use the vehicle information it already holds for
  recognition and the "already present" warning, and MUST show that it may be out of date.
- **FR-012** [DECISION, Q2]: Offline sign-in MUST be possible only for a guard who has already
  signed in on this device. The password MUST be checked against a protected, non-reversible form
  kept on the device; the readable password MUST NOT be stored. The 5-attempt lockout of spec 001
  MUST also apply offline. Offline sign-in MUST be refused when the guard's last online sign-in on
  this device is older than 7 days. [DECISION 2026-12-01]
- **FR-014** [DECISION 2026-12-01]: A synced item MUST be attributed to the guard who made it only
  if that guard is active and had an online session on the same device within the last 30 days;
  otherwise it MUST be quarantined (FR-009), never attributed to another guard.
- **FR-013** [CDC §6]: Once synced, items MUST appear in Gestion Visiteurs like any online item.

### Key Entities

- **Pending item**: an entry or exit made offline: plate, Bloc, Apartment, guard, photo, capture
  time (per Q1), sync status (pending / synced / refused / resolved) and refusal reason.
- **Local vehicle information**: what the device knows about plates and open visits, with the time
  it was last updated.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 0 transactions and 0 photos lost across a test of 100 offline items including app
  kills, a device reboot and an interrupted sync.
- **SC-002**: 0 duplicates on the server after the same test.
- **SC-003**: All pending items are synced within 1 minute of the network returning, for up to 100
  pending items. [REC]
- **SC-004**: An offline entry takes no longer for the guard than the same entry online (spec 002
  SC-001).
- **SC-005**: 100% of refused items are reported to the guard and logged; 0 are discarded
  silently.
- **SC-006**: 100% of synced items carry the guard who made them.

## Assumptions

- Only Suivi Visiteurs works offline; Gestion Visiteurs is online only. [Constitution Principle V,
  REC]
- The guard was signed in and online at least once on the device before going offline.
- The answer to Q1 also applies to spec 002 (FR-024): the contract carries a capture time from
  the start.
- If this optional feature is not delivered, spec 002 applies and entries/exits need the network.
