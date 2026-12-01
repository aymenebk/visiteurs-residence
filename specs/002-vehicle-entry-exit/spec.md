# Feature Specification: Vehicle Entry & Exit Registration (online)

**Feature Branch**: `002-vehicle-entry-exit`

**Created**: 2026-12-01

**Status**: Draft

**Input**: User description: "Vehicle entry and exit registration by the Gardien in Suivi
Visiteurs (online mode): plate capture, OCR verified/corrected by the Gardien, plate format,
destination Bloc 01–11 / Apartment 01–42, entry and exit photos, exit registration, known-vehicle
recognition, duplicate open visit prevention, macaron exclusion, data per passage, present
vehicles, Bloc contact access. Out of scope: offline (005), supervisor screens (003), contact
management (004), exports (006)."

**Sources**: CDC §1.1, §1.2, §1.4, §3.2–§3.7, §6, §7, §9, §10; Constitution v1.1.0 (Principles
I, II, IV, VII, VIII). Login, roles and sessions: spec 001 (not redefined here).

**Tags**: **[CDC]** mandatory · **[CDC-OPT]** optional in the CDC · **[REC]** team
recommendation · **[DECISION]** fixed team decision.

## Clarifications

### Session 2026-12-01

The CDC is silent on these points; answers are team decisions, recorded as [DECISION].

- Q1: Can an entry or exit be recorded when no photo can be taken? → A: Yes. The plate is typed
  manually, the passage is flagged "sans photo", and the event is logged. [DECISION]
- Q2: After the "no open entry" warning on exit, what happens? → A: The guard can record a
  "sortie sans entrée" event, flagged for the Responsable's attention. No visit is opened or
  closed by it. [DECISION]
- Q3: Are plates that do not match `XXXXXXX.XXX.XX` accepted? → A: Yes, only after the guard
  explicitly confirms the non-standard plate; the visit is flagged. Constitution Principle II
  amended accordingly (v1.1.1). [DECISION]
- Related, from spec 005 Q1: for offline operation, every entry and exit MUST be able to carry
  the time it was captured on the device, so the contract for this feature is frozen with that
  information from the start. [DECISION]
- Plate characters (analysis follow-up, 2026-12-01): in `XXXXXXX.XXX.XX`, every `X` is a digit
  (7 digits, 3 digits, 2 digits). Anything else is a non-standard plate and keeps the explicit
  confirmation rule of Q3. [DECISION]
- Plate normalization (plate test cases review, 2026-12-01): spaces between characters, `-`, `_`,
  `/`, `,` and `·` all count as group separators, so `1234567 123 16` is the standard plate and
  `AB 123 CD` and `AB-123-CD` are the same vehicle. Letters are never changed into digits
  automatically: the app may suggest a correction, and the guard decides. Repeated or edge dots are
  tidied, and an all-digit plate whose groups already add up to 7+3+2 (e.g. `123456712316`) gets
  its missing dots; dots in the wrong place are never moved. Arabic characters are kept as typed
  (non-standard). An empty plate is refused. [DECISION]

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Register the entry of a visitor vehicle (Priority: P1)

At the gate, the guard taps **Entrée**, photographs the plate inside a framing guide, checks the
number the app has read, corrects it if needed, confirms it, and enters (or confirms) the Bloc and
Apartment visited. The entry is recorded with the guard's identity and the server's time.

**Why this priority**: First objective of the project (CDC §1.2) and first acceptance criterion
(CDC §9).

**Independent Test**: With a signed-in guard and an empty database, register a new vehicle and
confirm the stored visit contains plate, Bloc, Apartment, guard, entry date/time and entry photo.

**Acceptance Scenarios**:

1. **Given** a signed-in guard on the home screen, **When** they tap Entrée, **Then** the in-app
   camera opens with a plate framing guide. [CDC §3.2, §3.3]
2. **Given** a plate photo, **When** it is processed, **Then** the read plate number is shown,
   editable, and nothing is recorded until the guard validates it. [CDC §3.3, §6]
3. **Given** a validated plate never seen before, **When** the lookup completes, **Then** the
   guard must enter a Bloc and an Apartment; both are required. [CDC §3.3]
4. **Given** plate, Bloc and Apartment are confirmed, **When** the guard saves, **Then** a visit
   is recorded with plate, Bloc, Apartment, guard identifier, entry date/time set by the server,
   and the entry photo. [CDC §3.3, §6, §9 criterion 1]
5. **Given** the visit is saved, **When** anyone looks the vehicle up, **Then** its status is
   "présent". [CDC §3.5, §3.7]

---

### User Story 2 - Register the exit of a vehicle inside (Priority: P1)

The guard taps **Sortie**, photographs the plate, checks the number, sees the vehicle's visit
(Bloc, Apartment, entry time, history), and ticks **Sortie du véhicule**. The exit is recorded with
the current time, the guard's identity and the exit photo; the vehicle is no longer present.

**Why this priority**: Without exits, the "present vehicles" count is wrong; CDC §9 criterion 3.

**Independent Test**: With one open visit, register its exit and confirm exit time, exit guard and
exit photo are stored and the vehicle no longer appears as present.

**Acceptance Scenarios**:

1. **Given** a vehicle with an open visit, **When** the guard validates its plate in the Sortie
   flow, **Then** plate, Bloc, Apartment, entry date/time and history are displayed. [CDC §3.4]
2. **Given** the open visit is displayed, **When** the guard ticks "Sortie du véhicule", **Then**
   the exit date/time (current time, set by the server), the guard identifier and the exit photo
   are recorded and the visit is closed. [CDC §3.4, §3.3, §6]
3. **Given** the exit is recorded, **When** the list of present vehicles is shown, **Then** the
   vehicle is not in it. [CDC §9 criterion 3]
4. **Given** a validated plate with no open visit, **When** the Sortie flow reaches the lookup,
   **Then** the guard is warned that no open entry exists. [CDC §3.4]
5. **Given** that warning, **When** the guard chooses to record it anyway, **Then** a "sortie sans
   entrée" event is recorded with plate, guard, server time and exit photo, flagged for the
   Responsable; no visit is opened or closed. [DECISION, Q2]

---

### User Story 3 - Recognise a known vehicle (Priority: P1)

When a plate already exists, the guard immediately sees the Bloc and Apartment from previous
visits and the history of entries/exits, and only confirms or changes the destination.

**Why this priority**: Speeds up the most frequent case (returning visitors) and is CDC §9
criterion 2.

**Independent Test**: With a vehicle that has past visits, start an entry from its plate photo and
confirm its previous destination and history are shown and pre-filled.

**Acceptance Scenarios**:

1. **Given** a known plate with no open visit, **When** the guard validates it in the Entrée flow,
   **Then** previous Bloc/Apartment and the full history (entry/exit times, guards) are shown, and
   the last Bloc/Apartment is offered for confirmation or change. [CDC §3.3, §9 criterion 2]
2. **Given** the guard changes Bloc or Apartment, **When** they save, **Then** the new visit uses
   the new destination and earlier visits keep theirs. [CDC §3.7]
3. **Given** a plate already in the database, **When** a new visit is saved, **Then** no second
   vehicle record is created for that plate. [CDC §3.7 "matricule unique"]

---

### User Story 4 - Prevent two open visits for the same vehicle (Priority: P2)

If the guard starts an entry for a vehicle already marked present (its exit was never recorded),
the app says so and offers to close the old visit before creating the new one.

**Why this priority**: Protects the accuracy of the present count and the history (CDC §3.3
step 5); less frequent than the main flows.

**Independent Test**: With an open visit for plate P, start an entry for P and confirm the
warning, then accept and confirm one closed and one new open visit exist.

**Acceptance Scenarios**:

1. **Given** plate P has an open visit, **When** the guard validates P in the Entrée flow,
   **Then** the app signals that P is already present and offers to close the old visit first.
   [CDC §3.3 step 5]
2. **Given** the guard accepts, **When** the new entry is saved, **Then** the old visit is closed
   and a new open visit exists; at no time does P have two open visits. [CDC §3.3, §3.7]
3. **Given** the guard declines, **When** they leave the flow, **Then** nothing is recorded.
   [REC]
4. **Given** the old visit is closed this way, **Then** it records the current time and the
   current guard as exit, with no exit photo, and is marked as closed on re-entry rather than by a
   normal exit. [REC — the CDC does not say how the old visit is closed]

---

### User Story 5 - Look up a vehicle and see who is inside (Priority: P2)

The guard can open any vehicle's record by photographing its plate or typing it, and can open the
list of vehicles currently inside the residence.

**Why this priority**: Needed to handle incidents and to call a representative (US6); CDC §3.2,
§3.5.

**Independent Test**: Look up a vehicle by photo and by typed plate; open the present list and
compare it with the open visits.

**Acceptance Scenarios**:

1. **Given** a known plate, **When** the guard looks it up by photo or by typing it, **Then** the
   record shows plate, last Bloc/Apartment, status (présent / sorti) and the full history with the
   guard for each movement. [CDC §3.5]
2. **Given** an unknown plate, **When** the guard looks it up, **Then** the app says the vehicle is
   not registered. [REC]
3. **Given** open visits exist, **When** the guard opens "Véhicules présents", **Then** exactly the
   vehicles with an open visit are listed. [CDC §3.2]

---

### User Story 6 - Call the representative of a Bloc (Priority: P2)

From a vehicle's record, the guard taps **Appeler le représentant du bloc** and the phone calls the
representative of the visited Bloc (e.g. car badly parked, windows open, lights on). The guard can
also pick any Bloc from a list and call its representative.

**Why this priority**: CDC objective (§1.2) and acceptance criterion (§9 criterion 4).

**Independent Test**: From a vehicle record, start the call and confirm the dialled number is the
current representative number of the visited Bloc.

**Acceptance Scenarios**:

1. **Given** a vehicle record, **When** the guard taps the call button, **Then** a phone call to
   the representative of the Bloc visited is started. [CDC §3.6, §9 criterion 4]
2. **Given** the Bloc list, **When** the guard picks a Bloc, **Then** a call to that Bloc's
   representative is started. [CDC §3.6]
3. **Given** the Responsable has just changed a representative's number, **When** the guard calls,
   **Then** the new number is used. [CDC §4.6, §9 criterion 6]
4. **Given** a call is started, **When** the guard records a reason (free text or predefined
   list), **Then** it is stored in the vehicle's history. [CDC-OPT §3.6]

---

### Edge Cases

- **Unreadable plate** (OCR returns nothing or partial text): the guard types or completes the
  plate manually; the photo is still kept with the visit. [CDC §6 "correction manuelle
  systématiquement possible"]
- **Wrong OCR result**: the guard corrects it before validating; nothing is looked up or recorded
  until validation. [CDC §3.3]
- **Plate not matching the format `XXXXXXX.XXX.XX`** (e.g. foreign or older plate): the app
  says the plate is non-standard; it is accepted only if the guard explicitly confirms it, and the
  visit is flagged. [DECISION, Q3; constitution v1.1.1]
- **Vehicle already inside** at entry: US4. [CDC §3.3 step 5]
- **Exit for a vehicle with no open visit**: warning, then optional "sortie sans entrée" event
  flagged for the Responsable (US2 scenarios 4–5). [DECISION, Q2]
- **Photo capture fails** (camera unavailable, guard cannot take the photo): the guard types the
  plate; the passage is recorded flagged "sans photo" and the event is logged. [DECISION, Q1]
- **Invalid destination**: Bloc outside 01–11 or Apartment outside 01–42 is refused with a message;
  nothing is recorded. [CDC §10]
- **Resident vehicle with a macaron**: the guard does not start the workflow; resident vehicles are
  never recorded. The app cannot detect a macaron, so this relies on the guard. A resident vehicle
  recorded by mistake can only be removed by the Responsable (spec 003). [CDC §1.1, §3.7]
- **Two guards register the same plate at the same time**: only one open visit may result; the
  second save is treated as "already present" (US4). [CDC §3.7]
- **Session expires mid-flow**: handled by spec 001; nothing is recorded under an expired session.
- **Bloc with no representative number**: the call button tells the guard no number is available.
  [REC; contact management in spec 004]
- **Network lost during an online flow**: out of scope here; offline behaviour is spec 005. Entry
  and exit times in that case depend on TODO(OFFLINE_TIMESTAMP) (constitution), to be settled in
  005's clarification.

## Requirements *(mandatory)*

### Functional Requirements

**Plate capture and reading**

- **FR-001** [CDC §3.3]: Entry and exit MUST start with a photo of the plate taken with the app's
  own camera, showing a framing guide.
- **FR-002** [CDC §3.3, §6]: The app MUST read the plate number from the photo and show it in an
  editable field; manual correction MUST always be possible, including typing the whole number.
- **FR-003** [CDC §3.3]: No lookup or record MUST happen until the guard validates the plate
  number.
- **FR-004** [CDC §6, §10]: Plate reading MUST target the format `XXXXXXX.XXX.XX`, where every `X`
  is a digit [DECISION 2026-12-01]. A plate that
  does not match MUST be accepted only after the guard explicitly confirms it, and the visit MUST
  be flagged as non-standard plate. [DECISION, Q3]
- **FR-005** [CDC §7] [DECISION]: Plate reading and display of the vehicle's information MUST take
  no more than 2 seconds after the photo is taken (CDC: "en quelques secondes").

**Entry**

- **FR-006** [CDC §3.3]: For a known plate, the app MUST show previous Bloc/Apartment and the full
  history, and let the guard confirm or change the destination.
- **FR-007** [CDC §3.3]: For a first visit, Bloc and Apartment MUST be entered; both are required.
- **FR-008** [CDC §10]: Bloc MUST be between 01 and 11 and Apartment between 01 and 42; any other
  value MUST be refused.
- **FR-009** [CDC §3.3, §6]: An entry MUST record plate, Bloc, Apartment, guard identifier, entry
  date/time and entry photo. In online mode the entry date/time MUST be set by the server, never
  typed by the guard. [CDC §3.3, §3.7]
- **FR-010** [CDC §3.3 step 5, §3.7]: A plate MUST never have more than one open visit. If an entry
  is started for a plate with an open visit, the app MUST warn and offer to close the old visit
  before creating the new one.
- **FR-011** [CDC §3.7]: Each plate MUST exist only once; a vehicle may have many visits, each with
  its own Bloc/Apartment.
- **FR-012** [CDC §6] [DECISION, Q1]: When no photo can be taken, the guard MUST be able to type
  the plate and record the entry or exit; the passage MUST be flagged "sans photo" and the event
  logged. A photo remains the normal case.

**Exit**

- **FR-013** [CDC §3.4]: The exit flow MUST show plate, Bloc, Apartment, entry date/time and
  history before the guard confirms the exit.
- **FR-014** [CDC §3.4, §3.7]: Confirming the exit MUST record exit date/time (current time, set
  by the server in online mode, not typed by the guard), guard identifier and exit photo, and
  close the visit.
- **FR-015** [CDC §3.4]: If the plate has no open visit, the app MUST warn the guard. [DECISION,
  Q2] The guard MAY then record a "sortie sans entrée" event (plate, guard, server time, exit
  photo), flagged for the Responsable; it MUST NOT open or close any visit.

**Consultation and calls**

- **FR-016** [CDC §3.5]: The guard MUST be able to open a vehicle's record by plate photo or typed
  plate, showing plate, last Bloc/Apartment, status (présent / sorti) and the full history (entry
  and exit date/time, guard for each movement).
- **FR-017** [CDC §3.2]: The guard MUST be able to see the list of vehicles currently inside.
- **FR-018** [CDC §3.6]: From a vehicle's record, the guard MUST be able to call the
  representative of the visited Bloc, and from a Bloc list, the representative of any Bloc, always
  using the current number. [CDC §4.6]
- **FR-019** [CDC-OPT §3.6]: The guard MAY record a reason for a call (free text or predefined
  list) in the vehicle's history, with guard, Bloc called and date/time. [CDC §5]

**General**

- **FR-020** [CDC §1.1, §3.7]: Only visitor vehicles are registered; the workflow offers no way to
  register a resident vehicle as such.
- **FR-021** [CDC §6]: Every action (entry, exit, closing an old visit, call, lookup) MUST be logged
  with who, what and when.
- **FR-022** [CDC §6]: Entries and exits recorded by a guard MUST be visible immediately to other
  guards and to Gestion Visiteurs.
- **FR-024** [DECISION, spec 005 Q1]: Every entry and exit MUST be able to carry the time it was
  captured on the device. Online, the server time remains the recorded entry/exit time (FR-009,
  FR-014); the capture time is used only for items recorded offline (spec 005).
- **FR-023** [CDC §3.2, §7]: The home screen MUST show two large buttons, Entrée and Sortie, with
  secondary access to vehicle search and present vehicles; all screens usable with one hand, by day
  and night (dark mode), in French.

### Key Entities

- **Vehicle (visitor)**: a plate number, unique. [CDC §5, §3.7]
- **Visit (passage)**: one vehicle's stay: Bloc and Apartment visited, entry guard, entry date/time,
  entry photo, exited yes/no, exit guard, exit date/time, exit photo. Open while exit is empty.
  [CDC §5, §3.7]
- **Bloc**: number 01–11, representative name and phone (managed in 004). [CDC §5, §10]
- **Call** [CDC-OPT]: vehicle, guard, Bloc called, date/time, reason. [CDC §5]
- **Flags on a passage** [DECISION]: "sans photo" (Q1), non-standard plate (Q3).
- **Exit without entry event** [DECISION, Q2]: plate, guard, server time, exit photo, flagged
  for the Responsable.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A guard registers the entry of a known vehicle in under 30 seconds and of a new
  vehicle in under 45 seconds, from tapping Entrée, in 90% of field trials.
- **SC-002**: Plate reading plus display of the vehicle's information takes no more than 2 seconds
  in 95% of attempts. [DECISION; CDC §7 "en quelques secondes"]
- **SC-003**: On a test set of plate photos taken by day and by night, the plate is read correctly
  without correction in at least 80% of cases, and 100% can be completed by manual correction.
  [REC: target to be confirmed in the plan's OCR spike]
- **SC-004**: In acceptance testing, all 4 relevant CDC §9 criteria (1 new entry, 2 known vehicle,
  3 exit, 4 call) pass.
- **SC-005**: 0 vehicles ever have two open visits, and the present list matches the open visits
  exactly, in 100% of tests including concurrent entries by two guards.
- **SC-006**: 100% of recorded visits carry plate, Bloc, Apartment, guard and server time for
  entry, and the same for exit when closed.

## Assumptions

- Login, roles, sessions and logout follow spec 001.
- Bloc representative numbers are maintained in spec 004; this spec only uses them.
- Photos are kept indefinitely unless the Responsable deletes them (CDC §10, spec 003).
- **Offline**: out of scope (spec 005). The rule that the server sets entry and exit times
  (CDC §3.3) applies to online mode. Offline, the device capture time is used, flagged "hors
  ligne" (spec 005 Q1); FR-024 makes sure this feature's contract carries it from the start.
- Flagged passages ("sans photo", non-standard plate, "sortie sans entrée") are reviewed by the
  Responsable through the search of spec 003.
- Correction of entry/exit times is the Responsable's (CDC §3.7) and is not part of this spec
  (TODO(TIME_CORRECTION), see 003).
- Android only, French interface; technology per the constitution.
