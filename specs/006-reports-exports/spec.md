# Feature Specification: Exports of Search Results

**Feature Branch**: `006-reports-exports`

**Created**: 2026-12-01

**Status**: Draft

**Input**: User description: "Reports and exports in Gestion Visiteurs (CDC-OPT): only the
reports and exports the CDC describes (content, filters, formats, who can produce them); mark
formats or contents the CDC does not name as NEEDS CLARIFICATION. Consider personal data in
exports with respect to TODO(LEGAL_BASIS)."

**Sources**: CDC §4.4, §4.7 ("Exports (optionnel) : Export des résultats de recherche au format
PDF ou Excel/CSV"), §2, §6, §7; Constitution v1.1.0 (Principles III, IV, TODO(LEGAL_BASIS)).
Roles: spec 001. Search filters and visit data: spec 003.

**Tags**: **[CDC]** mandatory · **[CDC-OPT]** optional in the CDC · **[REC]** team
recommendation · **[DECISION]** fixed team decision. The whole feature is **[CDC-OPT]** (CDC §4.7
"optionnel").

## Clarifications

### Session 2026-12-01

- Q1: Which export formats? → A: PDF and CSV. The CSV MUST open correctly in Excel, with French
  accents and Arabic text displayed correctly; encoding details are decided in the plan.
  [DECISION]
- Q2: Do plate photos go into exports? → A: No, exports contain data only. [DECISION]
- CSV layout (analysis follow-up, 2026-12-01): `;` as separator, UTF-8 with BOM, targeting Excel
  with French regional settings; no `sep=` line. [DECISION]
- Export file retention (analysis follow-up, 2026-12-01): export files are deleted from the server
  one hour after they are produced. [REC] To revisit when TODO(LEGAL_BASIS) is resolved.

**Scope note**: the CDC describes **one** export: the results of a search. It describes no other
report (no periodic, statistical or per-guard report), so none is specified here.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Export the results of a search (Priority: P1)

After running a search in Gestion Visiteurs (spec 003), the Responsable exports exactly the listed
results to a file they can keep or send, for example for a dispute or a residence meeting.

**Why this priority**: The only export the CDC describes (§4.7).

**Independent Test**: Run a search with known results, export it, and compare the file's lines
with the on-screen results.

**Acceptance Scenarios**:

1. **Given** a search with results, **When** the Responsable chooses export and a format, **Then**
   a file is produced containing exactly those results, with the same columns as the result list:
   plate, Bloc, Apartment, entry date/time, exit date/time, guard, status. [CDC §4.3, §4.7]
2. **Given** the export, **Then** it states the filters used and when it was produced. [REC]
3. **Given** an export, **When** the Responsable chooses the format, **Then** PDF and CSV are
   offered. [DECISION, Q1; CDC §4.7 "PDF ou Excel/CSV"]
4. **Given** a CSV export containing French accents and Arabic text, **When** it is opened in
   Excel, **Then** every character is displayed correctly and each value is in its own column.
   [DECISION, Q1]
5. **Given** the export is produced, **Then** it is logged with who, when and which filters.
   [CDC §6]

---

### User Story 2 - Only the Responsable can export (Priority: P1)

Exports contain personal data (plates, possibly photos), so only the Responsable can produce them.

**Why this priority**: Personal data must stay limited to authorized users (CDC §7).

**Independent Test**: Attempt an export with a guard session; it is refused.

**Acceptance Scenarios**:

1. **Given** a guard session, **When** an export is requested, **Then** it is refused (spec 001
   FR-014). [CDC §2, §7]

---

### Edge Cases

- **Empty result / empty period**: export is not offered, or produces a file stating that there are
  no results for the filters. [REC]
- **Very large export** (years of history kept, CDC §10): the export contains all results, not only
  the page on screen; the Responsable sees progress and can cancel. [REC]
- **Deleted visits**: a visit deleted by the Responsable (spec 003) is gone and never appears in an
  export. [CDC §10]
- **Photos in exports**: never included; the photos stay inside Gestion Visiteurs.
  [DECISION, Q2]
- **Personal data leaving the system**: once exported, the file is outside the app's access
  control. Lawful handling depends on TODO(LEGAL_BASIS) (constitution). [CDC §7]

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001** [CDC-OPT §4.7]: The Responsable MAY export the results of any search defined in spec
  003, with the same filters.
- **FR-002** [CDC-OPT §4.7]: The export MUST contain exactly the visits matched by the search,
  all of them, not only the page displayed.
- **FR-003** [CDC §4.3]: Each exported line MUST show plate, Bloc, Apartment, entry date/time,
  exit date/time, guard and status.
- **FR-004** [DECISION, Q1]: Exports MUST be available as PDF and as CSV.
- **FR-010** [DECISION, Q1]: A CSV export MUST open correctly in Excel: French accents and Arabic
  text displayed without corruption, each value in its own column. [DECISION 2026-12-01] The CSV
  uses `;` as separator and UTF-8 with BOM, assuming Excel with French regional settings, and has
  no `sep=` line.
- **FR-011** [REC 2026-12-01]: Export files MUST be deleted from the server one hour after they are
  produced; to revisit when TODO(LEGAL_BASIS) is resolved.
- **FR-005** [DECISION, Q2]: Exports MUST NOT contain plate photos.
- **FR-006** [CDC §2, §7]: Only the Responsable MUST be able to export.
- **FR-007** [CDC §6]: Each export MUST be logged with who, when and which filters.
- **FR-008** [REC]: The export MUST state the filters used and the date and time it was produced.
- **FR-009** [CDC §7]: Exported text MUST be in French.

### Key Entities

- **Export**: the search filters used, who produced it, when, the format, the number of lines.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In 100% of tests, the exported lines match the on-screen search results exactly
  (same visits, same values).
- **SC-002**: An export of up to 1,000 visits is ready in under 10 seconds in 95% of tests. [REC]
- **SC-003**: 0 exports possible from a guard session; 100% of exports logged.
- **SC-004**: The Responsable produces an export from an existing search in under 30 seconds in
  90% of trials.
- **SC-005**: 100% of CSV exports in the test set (French accents, Arabic text) open in Excel
  with no corrupted characters and correct columns.

## Assumptions

- Search and its filters are defined in spec 003; this spec only adds the export of its results.
- Opening, saving or sharing the file uses the phone's normal file handling.
- Personal-data compliance of exported files remains open under TODO(LEGAL_BASIS).
