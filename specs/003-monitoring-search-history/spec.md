# Feature Specification: Monitoring, Search & Visit History

**Feature Branch**: `003-monitoring-search-history`

**Created**: 2026-12-01

**Status**: Draft

**Input**: User description: "Supervisor monitoring, search and visit history in Gestion
Visiteurs: real-time view of vehicles inside, search by plate, Bloc/Apartment, date range and
Gardien, visit history with photos, deletion of photos and visits by the Responsable with
confirmation and audit trail, indefinite retention unless deleted. Out of scope: administration
and contacts (004), exports (006), offline sync (005)."

**Sources**: CDC §1.2, §2, §3.7, §4.2–§4.5, §6, §7, §9, §10; Constitution v1.1.0 (Principles
III, IV, VII, VIII). Auth and roles: spec 001. Visit data and lifecycle: spec 002.

**Tags**: **[CDC]** mandatory · **[CDC-OPT]** optional in the CDC · **[REC]** team
recommendation · **[DECISION]** fixed team decision.

## Clarifications

### Session 2026-12-01

- Q1: What can the Responsable delete? → A: A single photo, a single visit (with its photos), or
  a vehicle's whole history (all its visits and photos). [DECISION]
- Q2: Is correction of entry/exit times (CDC §3.7) part of this feature? → A: **Provisionally
  out of scope**, pending the instructor's answer. TODO(TIME_CORRECTION) stays open in the
  constitution. [DECISION, provisional]
- Q3: What does the activity log keep about a deleted item? → A: Its type, its internal
  reference, who deleted it and when — but not the plate. [DECISION]
- Deletion and guard devices (analysis follow-up, 2026-12-01): deleted items are removed from all
  views. On guard devices they disappear at the next cache refresh: within 5 minutes at most while
  the device is online; a device that is offline applies it as soon as it reconnects. [DECISION]

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Dashboard and vehicles currently inside (Priority: P1)

The Responsable opens Gestion Visiteurs and sees how many visitor vehicles are inside now and how
many entries there were today. They open the detailed list of present vehicles: plate, Bloc,
Apartment, entry time, time inside, guard who recorded the entry. The figures follow the guards'
entries and exits without the Responsable having to do anything.

**Why this priority**: The supervisor's main need (CDC §1.2) and CDC §9 criterion 5 ("nombre exact
de véhicules présents").

**Independent Test**: Record entries and exits from a guard device and confirm the dashboard count
and the present list match the open visits within 2 seconds.

**Acceptance Scenarios**:

1. **Given** open visits exist, **When** the Responsable opens the dashboard, **Then** it shows the
   exact number of vehicles inside and the number of entries today, with quick access to search
   and administration. [CDC §4.2, §9 criterion 5]
2. **Given** the dashboard is open, **When** a guard records an entry or exit, **Then** the count
   and the present list reflect it within 2 seconds. [CDC §6 "visible immédiatement"] [DECISION:
   2 s; CDC §7 "en quelques secondes"]
3. **Given** the present list is open, **Then** each line shows plate, Bloc, Apartment, entry time,
   duration of presence and entry guard. [CDC §4.5]

---

### User Story 2 - Search visits with combinable filters (Priority: P1)

The Responsable finds visits by any combination of: date or period (entry and/or exit), full or
partial plate, Bloc and/or Apartment, guard, status (present / exited), duration of presence (e.g.
inside for more than N hours).

**Why this priority**: CDC §9 criterion 5 ("retrouve un véhicule par date et par matricule").

**Independent Test**: With a known data set, run each filter alone and combined and compare
results to the expected visits.

**Acceptance Scenarios**:

1. **Given** visits on several dates, **When** the Responsable searches by a date or period of
   entry and/or exit, **Then** exactly the matching visits are listed. [CDC §4.4]
2. **Given** a partial plate, **When** searching, **Then** all visits whose plate contains it are
   listed. [CDC §4.4]
3. **Given** filters on Bloc, Apartment, guard and status together, **When** searching, **Then**
   only visits matching all of them are listed. [CDC §4.4 "combinables"]
4. **Given** a duration N hours, **When** searching for vehicles present for more than N hours,
   **Then** exactly the open visits older than N hours are listed. [CDC §4.4]
5. **Given** any search, **Then** each result shows plate, Bloc, Apartment, entry date/time, exit
   date/time, guard and status. [CDC §4.3]

---

### User Story 3 - Vehicle record with full history and photos (Priority: P2)

From the list or a search result, the Responsable opens a vehicle's record: its complete history
of visits and, for each passage, the plate photos taken at entry and exit.

**Why this priority**: Photos are the evidence in case of dispute (CDC §6); needed after the
monitoring and search basics.

**Independent Test**: Open a vehicle with several visits and confirm every visit and its entry/exit
photos are shown.

**Acceptance Scenarios**:

1. **Given** a vehicle with several visits, **When** its record is opened, **Then** all visits are
   listed with Bloc, Apartment, entry/exit date/time and guards. [CDC §4.3]
2. **Given** a visit with entry and exit photos, **When** it is opened, **Then** both photos can be
   viewed. [CDC §4.3, §6]
3. **Given** a visit with no exit photo (still present, or closed without one per spec 002),
   **Then** the absence is shown clearly. [CDC §4.3 "le cas échéant"]

---

### User Story 4 - Delete photos and history (Priority: P3)

Only the Responsable can delete photos and visit history. Each deletion asks for confirmation and
is recorded in the activity log. Nothing is deleted automatically.

**Why this priority**: Required by CDC §10, but rare compared with consultation.

**Independent Test**: Delete an item as the Responsable after confirmation, check it is gone and
logged; attempt the same as a guard and check it is refused (spec 001).

**Acceptance Scenarios**:

1. **Given** a visit or photo, **When** the Responsable chooses delete, **Then** a confirmation is
   requested before anything is removed. [REC]
2. **Given** the Responsable confirms, **Then** the item is removed from all views and searches in
   both apps — on guard devices at the next cache refresh, within 5 minutes while online, at
   reconnection when offline [DECISION 2026-12-01] — and the deletion is logged with who, what and
   when. [CDC §10, §6]
3. **Given** a Gardien session, **When** a deletion is requested, **Then** it is refused (spec 001
   FR-014). [CDC §2, §9 criterion 7]
4. **Given** no deletion is made, **Then** photos and history are kept indefinitely. [CDC §10]
5. **Given** a vehicle record, **Then** the Responsable can delete one photo, one visit with its
   photos, or the vehicle's whole history; deleting a whole history also removes the vehicle from
   searches. [DECISION, Q1]

---

### Edge Cases

- **No results**: an explicit "aucun résultat" message, with the active filters shown.
- **Very large result sets** (years of retained history, CDC §10): results are delivered in pages;
  the total count is shown; the first page appears within 2 seconds. [REC] [DECISION: 2 s]
- **Visit deleted while being viewed**: the next action on it tells the Responsable it no longer
  exists, and the view returns to the list. [REC]
- **Vehicle inside for an abnormally long time**: found with the "present for more than N hours"
  filter (CDC §4.4). The CDC defines no automatic alert; none is specified. [CDC §4.4]
- **Visit closed on re-entry** (spec 002 US4): shown as closed, with no exit photo.
- **Time correction**: CDC §3.7 says corrections of entry/exit times are the Responsable's, but
  CDC §4 has no screen for it. Provisionally out of scope (Q2); TODO(TIME_CORRECTION) open.
- **Deleted data and the activity log**: the log keeps type, internal reference, who and when,
  never the plate, so a deletion really removes the personal data. [DECISION, Q3]
- **Deleting an open visit** (vehicle still inside): it disappears from the present list and the
  count. [REC]
- **Flagged passages from spec 002** ("sans photo", non-standard plate, "sortie sans entrée"):
  the flags are shown in results and can be used as a search filter. [REC]

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001** [CDC §4.2]: The dashboard MUST show the number of visitor vehicles inside now and the
  number of entries today, with quick access to search and administration.
- **FR-002** [CDC §4.5]: The present-vehicles view MUST show the count and, for each vehicle,
  plate, Bloc, Apartment, entry time, duration of presence and entry guard.
- **FR-003** [CDC §6] [DECISION]: Entries and exits recorded by guards MUST appear on the dashboard
  and the present list within 2 seconds, without manual refresh (CDC: "immédiatement").
- **FR-004** [CDC §4.3]: The Responsable MUST be able to list all passages with plate, Bloc,
  Apartment, entry date/time, exit date/time, guard and status.
- **FR-005** [CDC §4.4]: Search MUST support, in any combination: date or period of entry and/or
  exit; full or partial plate; Bloc and/or Apartment; guard; status (present / exited); duration
  of presence above N hours.
- **FR-006** [CDC §7] [DECISION]: A search MUST return its first results within 2 seconds.
- **FR-007** [CDC §4.3, §6]: The vehicle record MUST show its complete history and, where they
  exist, the entry and exit plate photos of every passage.
- **FR-008** [CDC §10]: Photos and history MUST be kept indefinitely; they MUST only be removed by
  an explicit deletion by the Responsable, of one photo, one visit (with its photos) or a
  vehicle's whole history. [DECISION, Q1]
- **FR-009** [REC]: Every deletion MUST require an explicit confirmation.
- **FR-010** [CDC §6]: Every deletion MUST be logged with who, what and when. [DECISION, Q3] The
  log entry MUST keep the item's type and internal reference and MUST NOT keep its plate.
- **FR-011** [CDC §2, §7]: All functions of this spec MUST be available to the Responsable only
  (spec 001).
- **FR-012** [CDC §7]: Screens MUST be usable with one hand, by day and night (dark mode), in
  French.
- **FR-013** [CDC §3.7]: Correction of entry/exit times is NOT part of this feature (provisional
  decision, Q2), pending the instructor; TODO(TIME_CORRECTION) remains open.

### Key Entities

Uses Vehicle, Visit, Bloc and guard from specs 001 and 002. Adds:

- **Deletion record**: who deleted, item type (photo / visit / vehicle history), internal
  reference, when; no plate. [CDC §6] [DECISION, Q3]

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: The present-vehicle count equals the number of open visits in 100% of acceptance
  checks (CDC §9 criterion 5).
- **SC-002**: A guard's entry or exit appears on the Responsable's dashboard within 2 seconds in
  95% of tests. [DECISION]
- **SC-003**: The Responsable finds a given vehicle by date and by plate in under 30 seconds in 90%
  of trials (CDC §9 criterion 5).
- **SC-004**: Search returns its first results within 2 seconds in 95% of tests on a data set
  equivalent to 12 months of activity. [DECISION; data volume REC]
- **SC-005**: 100% of filter combinations in the test matrix return exactly the expected visits.
- **SC-006**: 100% of deletions are confirmed beforehand and appear in the activity log; 0
  deletions are possible from a guard session.

## Assumptions

- Visits, photos and their lifecycle are defined in spec 002.
- "Statistiques de présence" (CDC §2) are covered by the dashboard figures and the present list;
  the CDC names no other statistic.
- Exports of search results are spec 006.
- The 12-month data volume in SC-004 is a test-sizing assumption, not a retention rule (CDC §10:
  no automatic purge).
- Visits recorded offline (spec 005) appear here once synchronized.
