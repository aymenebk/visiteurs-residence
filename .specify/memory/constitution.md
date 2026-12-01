<!--
Sync Impact Report — Amendment 1.1.2 (2026-12-01)
==================================================
Version change: 1.1.1 → 1.1.2 (PATCH)
Modified:
- Principle II: plate characters are digits only (`x` = digit) [DECISION, spec 002].
- Team Ownership & Collaboration [REC]: contract versions numbered in merge order; contracts
  frozen in batches (001+002, then 003+004+005, then 006), a batch's freeze not waiting for the
  previous batch's backend; per-feature contract tests and mock extensions owned by the app owners
  (Aymene 002, 005; Samer 003, 004, 006), reviewed by Elhassane; Elhassane keeps 001's.
Still open: TODO(TIME_CORRECTION), TODO(LEGAL_BASIS).

--- Previous report (1.1.1) ---
Sync Impact Report — Amendment 1.1.1 (2026-12-01)
==================================================
Version change: 1.1.0 → 1.1.1 (PATCH, as requested by the team)
Modified:
- Principle II, domain limits: a plate not matching `xxxxxxx.xxx.xx` is no longer always
  rejected; it is accepted only after explicit confirmation by the guard, and flagged
  (spec 002 Q3). The 10-guard limit counts active accounts only (spec 004 correction).
- Principle V: TODO(OFFLINE_TIMESTAMP) answered by spec 005 Q1 (device capture time, flagged
  "hors ligne", with server receipt time); the constitution now points to it.
Still open: TODO(TIME_CORRECTION) (out of scope provisionally, pending instructor),
TODO(LEGAL_BASIS).

--- Previous report (1.1.0) ---
Sync Impact Report — Amendment 1.1.0 (2026-12-01)
==================================================
Version change: 1.0.0 → 1.1.0 (MINOR: new section + new requirement level + resolved TODO)

Added:
- Requirement level [DECISION] (fixed team decisions, not from the CDC).
- Section "Technology Decisions": fixed decisions (React Native for both apps, Android only;
  TypeScript/Node.js backend; TypeScript strict mode; shared API contract types) and the list
  of open decisions owned by /speckit-plan, with mandatory evaluation criteria.
Modified:
- "Team Ownership & Collaboration": TODO(TASK_BREAKDOWN) resolved with named owners [REC];
  shared mobile code ownership deferred to /speckit-plan; API contract agreement gate added.
- Principle VII [REC]: "on-device OCR" turned from a recommendation into an input to the open
  OCR decision (no longer pre-decided).
Unchanged: Principles I–VIII, all CDC citations and CDC / CDC-OPT / REC tagging.
Still open: TODO(OFFLINE_TIMESTAMP), TODO(TIME_CORRECTION), TODO(LEGAL_BASIS).
Note: the 2-second performance target is a team target [DECISION]; the CDC (§7) only says
"en quelques secondes".

--- Previous report (1.0.0) ---
Version change: (template, unversioned) → 1.0.0 (initial ratification)
Note: an earlier unreviewed draft written in the same session (inferred from the folder name only)
was discarded entirely and never adopted; this is the first ratified version.

Primary source: "Cahier des charges – Applications mobiles « Suivi Visiteurs » et
« Gestion Visiteurs »" (7 pages) — referred to below as CDC, cited by section (CDC §x.y).

Principles (template placeholder → new title):
- [PRINCIPLE_1_NAME] → I. Product Architecture: Two Android Apps, One Central Backend
- [PRINCIPLE_2_NAME] → II. Business Rules & Domain Integrity
- [PRINCIPLE_3_NAME] → III. Roles, Authentication & RBAC
- [PRINCIPLE_4_NAME] → IV. Data Integrity, Traceability & Photo Retention
- [PRINCIPLE_5_NAME] → V. Offline Operation & Synchronization
- (added) VI. API Contracts & Integration Standards
- (added) VII. Mobile UX & Accessibility
- (added) VIII. Testing & Acceptance Criteria

Added sections: Requirement Levels & Source Precedence; Team Ownership & Collaboration
(was [SECTION_2_NAME]); Spec-Driven Development Workflow (was [SECTION_3_NAME]); Governance.
Removed sections: none.

CDC contradictions resolved (in favour of the most specific CDC statement):
- Platform: §7 "Android (iOS en option)" vs §10 "Android seulement" → Android only.
- Retention: §7 "durée à définir (par exemple 12 mois)" vs §10 "conservés … supprimés par le
  responsable" → no automatic purge; deletion only by the Responsable.
- Timestamps: §3.3 "générées par le serveur" vs §6 offline mode → server time when online;
  offline timestamp handling deferred to clarification (see TODO below).

Deferred items / TODOs:
- TODO(TASK_BREAKDOWN): the project task breakdown was not found on disk; the three-developer
  ownership map in "Team Ownership & Collaboration" is pending it.
- TODO(OFFLINE_TIMESTAMP): how entry/exit time is set for operations recorded offline (CDC §3.3
  requires server-generated time; CDC §6 requires offline capture). Resolve via /speckit-clarify.
- TODO(TIME_CORRECTION): CDC §3.7 says corrections of entry/exit time "relève du responsable",
  but CDC §4 defines no correction screen. Confirm scope before specifying.
- TODO(LEGAL_BASIS): CDC §7 requires compliance with "la réglementation nationale en vigueur";
  the applicable text is not named in the CDC.
-->

# Suivi Visiteurs & Gestion Visiteurs Constitution

## Core Principles

### Requirement Levels & Source Precedence

- **MANDATORY [CDC]** — required by the Cahier des Charges. Cannot be dropped or weakened
  without amending this constitution and obtaining client agreement.
- **OPTIONAL [CDC-OPT]** — listed by the CDC as "optionnel", "option" or "recommandé(e)". MAY be
  delivered; MUST NOT be presented as delivered scope unless specified.
- **RECOMMENDATION [REC]** — technical guidance from this constitution, not from the CDC.
  Deviations MUST be justified in the plan; they never override a [CDC] rule.
- **DECISION [DECISION]** — technology choice fixed by the team, not by the CDC. Binding on all
  specs and plans; changing one requires a constitution amendment. It never overrides a [CDC]
  rule.
- Precedence: CDC → this constitution → feature specs → plans → code. When two CDC statements
  conflict, the more specific one wins (e.g. CDC §10 "Informations utiles" over CDC §7 general
  wording). Specs MUST NOT add business rules absent from the CDC; anything new goes to
  `/speckit-clarify` and is recorded as a client decision.

### I. Product Architecture: Two Android Apps, One Central Backend

- [CDC §1.3] Two **distinct** mobile applications MUST be delivered:
  - **Suivi Visiteurs** — for Gardiens (guards).
  - **Gestion Visiteurs** — for the Responsable des gardiens (supervisor).
- [CDC §1.3, §6] Both apps MUST share one centralized database, accessed only through a server
  API. Neither app holds the authoritative data.
- [CDC §7, §10] Target platform: **Android only**. Technology (native or cross-platform) is the
  team's choice, recorded in the plan.
- [CDC §1.1, §3.7] Scope is **visitor vehicles only**. Resident vehicles (identified by the
  windshield macaron) MUST NOT be recorded.
- [CDC §8] Deliverables: source code of both apps and of the server/API; database scripts or
  datasheet; installable APKs; deployment procedure.
- [REC] The apps MAY share a common internal module (API client, models, OCR), provided they
  remain two separately installable APKs with separate permissions.

### II. Business Rules & Domain Integrity

- [CDC §3.7] A **matricule is unique**; one vehicle may have many visits, each with its own bloc
  and apartment.
- [CDC §3.7] Each visit has an entry date/time and an exit date/time; exit is empty while the
  vehicle is present. A vehicle is "present" iff it has an open visit.
- [CDC §10] Domain limits: plate format `xxxxxxx.xxx.xx`, where `x` is a digit [DECISION
  2026-12-01]; blocs **01–11**; apartments **01–42**;
  at most **10** active guards. Bloc, apartment and guard-count violations MUST be rejected
  server-side. [DECISION, spec 002 Q3] A plate that does not match the format is accepted only
  after an explicit confirmation by the guard, and the visit is flagged as non-standard plate.
- [CDC §3.3] Entry flow: photo of the plate → OCR → number shown, editable, and **validated by
  the guard** → lookup. Known vehicle: show previous bloc/apartment and history, guard confirms
  or changes them. First visit: bloc and apartment are **required**.
- [CDC §3.3] Entry record: matricule, bloc, apartment, guard id, entry date/time **generated by
  the server**.
- [CDC §3.3 step 5] If the vehicle already has an open visit, the app MUST warn and offer to
  close the old visit before creating a new one. Two simultaneous open visits per matricule are
  forbidden.
- [CDC §3.4] Exit: photo → OCR/correction → vehicle details shown → guard ticks "Sortie du
  véhicule"; exit time defaults to the current time, recorded with the guard id. If no open
  entry exists, the app MUST warn the guard.
- [CDC §3.7] Entry/exit date/time MUST NOT be freely entered by guards; corrections belong to the
  Responsable (scope: see TODO(TIME_CORRECTION)).
- [CDC §3.6] From a vehicle record, "Appeler le représentant du bloc" calls the representative of
  the visited bloc; any bloc's representative can also be called from a bloc list.
  [CDC-OPT] Recording a call reason (free text or predefined list) in the vehicle history.
- [CDC §4.6] A representative phone number updated in Gestion Visiteurs MUST be used
  **immediately** by Suivi Visiteurs.

### III. Roles, Authentication & RBAC

- [CDC §2] Exactly two roles: **Gardien** and **Responsable des gardiens**. Rights are
  **strictly separated** [CDC §7]; a guard MUST NOT access any administration function
  [CDC §9].
- Gardien [CDC §2, §3]: record entries/exits, look up a vehicle, view present vehicles, call a
  representative.
- Responsable [CDC §2, §4]: all consultation, multi-criteria search, presence statistics, guard
  password management, representative phone management, deletion of photos and histories
  [CDC §10].
- [CDC §3.1] Guard login = identifier + password. Error messages MUST NOT reveal which of the two
  is wrong. Temporary lockout after repeated failures (CDC example: 5). Logout reachable from
  every screen. The logged-in guard id is attached to every operation.
- [CDC §4.1] Responsable login = password. Automatic logout after inactivity. The Responsable can
  change their own password.
- [CDC §4.6] Guard password change by the Responsable takes effect **immediately** [CDC §9].
  [CDC-OPT] Create and activate/deactivate guard accounts.
- [CDC §7] Passwords stored hashed; HTTPS only; sessions expire.
- [REC] Authorization enforced on the server for every endpoint (role claims in the session
  token); client-side hiding is not a control. Use a slow adaptive hash (bcrypt/Argon2).
  Revoke existing guard sessions when the guard's password changes or the account is
  deactivated, so that "effective immediately" holds.

### IV. Data Integrity, Traceability & Photo Retention

- [CDC §5] Reference model (a proposal, adaptable without losing fields): Gardien (identifier,
  hashed password, active); Responsable (hashed password); Bloc (number/name, representative
  name, representative phone); Véhicule (matricule, unique); Visite (vehicle, bloc, apartment,
  entry guard, entry date/time, entry photo, exit yes/no, exit guard, exit date/time, exit photo);
  [CDC-OPT] Appel (vehicle, guard, bloc called, date/time, reason).
- [CDC §6] The plate photo MUST be kept for **every entry and every exit**, linked to its visit
  (evidence in case of dispute). [CDC §4.3] The Responsable can view these photos.
- [CDC §10] Photos and vehicle histories are **retained**; they are deleted only by the
  Responsable. No automatic purge.
- [CDC §7] Matricules and photos are personal data: access restricted to authorized users,
  handled in line with national regulation (TODO(LEGAL_BASIS)).
- [CDC §6] Every action is logged: who, what, when.
- [CDC §7] Regular database backups; continuous availability.
- [REC] Enforce integrity in the database itself: UNIQUE on matricule; a partial unique index
  allowing at most one open visit per vehicle; CHECK/foreign-key constraints for bloc,
  apartment and guard. Store timestamps in UTC, display in local time. Keep the audit log
  append-only. Back up photos together with the database. Deliver schema changes as versioned
  migrations.

### V. Offline Operation & Synchronization

- [CDC §6] Online: any change MUST be visible **immediately** in both apps.
- [CDC-OPT, "recommandé" in CDC §6] Offline mode for Suivi Visiteurs: when the network is down,
  guards can keep recording entries and exits; data syncs as soon as the connection returns.
- If offline mode is built, it MUST NOT break Principle II: uniqueness, a single open visit,
  guard attribution and non-editable timestamps still apply after sync. Offline capture time:
  [DECISION, spec 005 Q1] the device time at capture, flagged "hors ligne", plus the server's
  receipt time.
- [REC] Local queue with client-generated UUIDs and idempotent upload (no duplicates on retry);
  photos queued with their visit; a visible "pending sync" indicator; server-side conflict
  detection (e.g. an exit for a visit already closed) reported to the guard and logged, never
  silently overwritten. Gestion Visiteurs works online only.

### VI. API Contracts & Integration Standards

- [CDC §7] The API MUST be documented; code MUST be documented.
- [CDC §1.3, §6] Both apps go through the same API; no direct database access from devices.
- [CDC §7] All traffic over HTTPS.
- [REC] REST + JSON described by an OpenAPI document versioned in the repository; the contract
  is written before implementation and is the single source of truth for both apps. Consistent
  error format with stable error codes (e.g. `VISIT_ALREADY_OPEN`, `NO_OPEN_VISIT`,
  `ACCOUNT_LOCKED`). Pagination and combinable filters on list endpoints. Contract tests in CI.
  Breaking changes require a new API version.

### VII. Mobile UX & Accessibility

- [CDC §3.2] Suivi home screen: two large primary buttons, **Entrée** and **Sortie**; secondary
  access to vehicle search (manual matricule) and present vehicles.
- [CDC §3.3] In-app camera with a framing guide for the plate.
- [CDC §6] OCR with manual correction **always** possible, tuned to the plate format of CDC §10.
- [CDC §7] Simple interface, large buttons, usable **with one hand**, by day and by night (high
  contrast, **dark mode**), outdoors.
- [CDC §7] Plate reading and display of the vehicle record within **a few seconds**.
- [CDC §7] Interface in **French**. [CDC-OPT] Arabic.
- [CDC §4.2] Gestion dashboard: current count of present visitor vehicles, today's entry count,
  quick access to search and administration.
- [CDC §4.4] Combinable search: date/period (entry and/or exit), full or partial matricule,
  bloc and/or apartment, guard, status (present/exited), presence duration (> N hours).
- [CDC §4.5] Present vehicles: count + list (matricule, bloc, apartment, entry time, duration,
  entry guard).
- [CDC-OPT §4.7] Export of search results as PDF or Excel/CSV.
- [REC] Touch targets ≥ 48 dp, text sizes that remain legible in sunlight, keep user-facing
  text in resource files (eases optional Arabic, RTL). The OCR approach (on-device vs server) is
  an open decision (see Technology Decisions); plate reading while offline (Principle V) is one
  of its inputs.

### VIII. Testing & Acceptance Criteria

- [CDC §9] Acceptance (recette) requires **all** of the following, demonstrated on the delivered
  APKs:
  1. A new vehicle is recorded on entry with bloc, apartment, guard, date and time.
  2. A known vehicle shows its information and history from the photo.
  3. An exit is recorded with date and time and the vehicle no longer appears as present.
  4. Calling the representative works from the vehicle record.
  5. The Responsable gets the exact count of present vehicles and finds a vehicle by date and
     by matricule.
  6. Changing a guard password or a representative number takes effect immediately.
  7. A guard cannot access administration functions.
- Every feature spec MUST map its acceptance scenarios to the CDC §9 criteria it serves.
- [REC] Automated tests on the backend for every rule in Principle II and every RBAC rule in
  Principle III, written before the implementation; API contract tests; UI tests for the entry
  and exit flows; an OCR test set of real plate photos (day/night) with a measured read rate.
  A failing test blocks merge.

## Technology Decisions

### Fixed decisions

- [DECISION] Both mobile apps (Suivi Visiteurs, Gestion Visiteurs) MUST be built with
  **React Native**, targeting **Android only** (CDC §10).
- [DECISION] The backend MUST be written in **TypeScript** on the **Node.js** runtime.
- [DECISION] TypeScript **strict mode** MUST be enabled in both mobile apps and the backend.
- [DECISION] API contract types (DTOs, enums, error shapes) MUST be defined **once** and shared
  by the backend and both apps, either through a shared package or generated from a single
  OpenAPI contract. The mechanism is chosen in `/speckit-plan`.

### Open decisions (owned by `/speckit-plan`)

- The following MUST be decided in `/speckit-plan` and recorded there, not by an individual
  developer: backend framework; database engine; photo storage; OCR approach (on-device vs
  server); local offline storage on mobile; API contract tooling; shared-code repository
  structure.
- Each open decision MUST compare **at least two options** and justify the choice against:
  - relational integrity and transactional safety (Principles II, IV);
  - auth/RBAC maturity (Principle III);
  - photo handling (Principle IV, CDC §6);
  - performance: CDC §7 requires plate reading and record display "en quelques secondes";
    the team target is **2 s** [DECISION];
  - compatibility with the fixed TypeScript decision;
  - team familiarity;
  - deployment simplicity (CDC §8 deployment procedure).
- React Native native modules (camera, OCR, secure storage, local database) MUST be evaluated
  for Android compatibility and maintenance status before adoption.
- Dependencies MUST be justified in the plan and kept to a minimum.

## Team Ownership & Collaboration

- The project is built by **three developers**. Each work area MUST have one named owner who
  reviews and approves changes to it.
- [REC] Ownership:
  - **Elhassane** — backend, database, auth/RBAC, API contract and documentation, photo
    storage, synchronization (server side), deployment.
  - **Aymene** — Suivi Visiteurs app: guard authentication, camera/OCR, entry/exit workflows,
    offline queue.
  - **Samer** — Gestion Visiteurs app: supervisor authentication, dashboard, search/history,
    administration, reports/exports.
- Shared mobile code (contract types, API client, UI primitives) MUST have a single home and a
  single owner, both decided in `/speckit-plan`.
- The API contract (Principle VI) MUST be agreed by all three developers **before** mobile work
  that depends on it starts; later changes to it need the same agreement.
- [REC] Changes are merged through pull requests reviewed by a developer other than the author.
- [REC 2026-12-01] Contract versions are numbered in merge order (next minor version at each
  merge), not fixed in advance.
- [REC 2026-12-01] Contracts are frozen in batches: 001 + 002 first, then 003 + 004 + 005, then
  006. A batch's freeze does not wait for the previous batch's backend implementation.
- [REC 2026-12-01] Per-feature contract tests and mock extensions in `packages/contract` are
  written by the app owner of the feature — Aymene for 002 and 005, Samer for 003, 004 and 006 —
  and reviewed by Elhassane (plus the usual agreement of all three for `packages/contract`).
  Elhassane keeps 001's mock and contract tests and writes the Zod schemas of every freeze.

## Spec-Driven Development Workflow

- Every feature follows: `/speckit-specify` → `/speckit-clarify` (whenever the CDC is ambiguous)
  → `/speckit-plan` → `/speckit-tasks` → `/speckit-implement`.
- Each spec MUST cite the CDC sections it implements and mark items as [CDC], [CDC-OPT],
  [REC] or [DECISION].
- Each plan MUST settle the open technology decisions it touches (see Technology Decisions)
  before tasks are generated.
- The plan's Constitution Check MUST pass before implementation; any deviation from a [REC] is
  recorded in Complexity Tracking; a deviation from a [CDC] rule is not allowed.
- Answers to clarifications that change scope are recorded in the spec as client decisions with
  their date.

## Governance

- This constitution governs all specs, plans, tasks and code. The CDC prevails over it; on
  conflict, the constitution MUST be amended to match the CDC.
- Amendments go through `/speckit-constitution`, include a Sync Impact Report, and require the
  agreement of all three developers.
- Semantic versioning: MAJOR for removing or redefining a principle or a [CDC] rule; MINOR for
  a new principle or section, or a resolved TODO that adds rules; PATCH for clarifications.
- Compliance is checked at every plan's Constitution Check and at each pull-request review.
  CDC §9 criteria are re-verified before every APK delivery.

**Version**: 1.1.2 | **Ratified**: 2026-12-01 | **Last Amended**: 2026-12-01
