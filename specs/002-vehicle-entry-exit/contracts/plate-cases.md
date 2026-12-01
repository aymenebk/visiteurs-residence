# Plate test cases: `normalizePlate` / `isStandardPlate`

**Task**: 002:T007 (@Aymene) · **Feeds**: 002:T001 contract freeze (@Elhassane), the
`packages/contract` plate tests (`npm test -w packages/contract -- plate`), the mock (T010) and the
guard app (T019–T023).

**Sources**: spec FR-003, FR-004, Q3 and the 2026-12-01 plate decision; research D-9;
rules-and-errors.md step 3; `visits.openapi.yaml` (`plate` maxLength 32; lookup minLength 1).

## Rules these cases test (D-9, with the 2026-12-01 decisions on OPEN-1, OPEN-3, OPEN-4)

1. `normalizePlate(raw)`: uppercase; trim leading and trailing whitespace; map every run of
   whitespace (spaces, tabs, newlines) **between two non-separator characters** to `.`, and remove
   whitespace next to a separator (OPEN-1); map `-`, `_`, `/`, `,` and `·` (U+00B7) to `.`
   (OPEN-4). No letter/digit correction (OPEN-3).
2. `isStandardPlate(p)`: `p` matches `^[0-9]{7}\.[0-9]{3}\.[0-9]{2}$`. Every `X` in
   `XXXXXXX.XXX.XX` is a digit.
3. A plate that is not standard is still accepted, but only with
   `plateNonStandardConfirmed: true`. Without it the server returns `422
   PLATE_NONSTANDARD_UNCONFIRMED`. With it, the visit is flagged (`plate_nonstandard = true`).
4. The guard checks and corrects the OCR result before validation (FR-003). `normalizePlate`
   does **not** fix OCR letter/digit confusions. It only tidies up separators and case.

## How to read the tables

- **Normalized**: expected `normalizePlate(raw)`. Quotes show leading and trailing spaces.
- **Std**: expected `isStandardPlate(normalized)`.
- **Result**:
  - `OK`: standard, accepted with no confirmation.
  - `CONFIRM`: non-standard. 422 `PLATE_NONSTANDARD_UNCONFIRMED` without
    confirmation. Accepted and flagged with confirmation.
  - `REJECT`: invalid request (400), even with confirmation.
- **OPEN-n**: D-9 does not settle this case. Both readings are shown. See
  [Open questions](#open-questions-to-settle-before-the-freeze). Elhassane picks one at the freeze,
  and this file is updated so every row has a single expected value.

---

## A. Valid standard plates

| # | Raw input | Normalized | Std | Result | Note |
|---|---|---|---|---|---|
| A1 | `1234567.123.16` | `1234567.123.16` | ✅ | OK | Mock seed, known vehicle (T010) |
| A2 | `7654321.456.16` | `7654321.456.16` | ✅ | OK | Mock seed, present vehicle (T010) |
| A3 | `0000001.001.01` | `0000001.001.01` | ✅ | OK | Leading zeros kept (string, not a number) |
| A4 | `9999999.999.99` | `9999999.999.99` | ✅ | OK | Upper bound of every group |
| A5 | `0012345.115.31` | `0012345.115.31` | ✅ | OK | Leading zeros in first group |
| A6 | `1234567.123.00` | `1234567.123.00` | ✅ | OK | Format only: last group is **not** checked against a code list (see OPEN-6) |

## B. Standard after normalization (separators and case)

| # | Raw input | Normalized | Std | Result | Note |
|---|---|---|---|---|---|
| B1 | `1234567-123-16` | `1234567.123.16` | ✅ | OK | Dashes → dots |
| B2 | `1234567_123_16` | `1234567.123.16` | ✅ | OK | Underscores → dots |
| B3 | `1234567/123/16` | `1234567.123.16` | ✅ | OK | Slashes → dots |
| B4 | `1234567-123.16` | `1234567.123.16` | ✅ | OK | Mixed separators |
| B5 | `" 1234567.123.16 "` | `1234567.123.16` | ✅ | OK | Leading/trailing spaces removed |
| B6 | `1234567 123 16` | `1234567.123.16` | ✅ | OK | Common OCR output for a plate with spaces (OPEN-1 decided) |
| B7 | `1234567 . 123 . 16` | `1234567.123.16` | ✅ | OK | Spaces next to a separator are removed (OPEN-1 decided) |
| B8 | `1234567 - 123 - 16` | `1234567.123.16` | ✅ | OK | Spaces next to `-` removed, then `-` → `.` (OPEN-1 decided; no longer depends on OPEN-2) |
| B9 | `1234567..123.16` | **OPEN-2**: `1234567.123.16` / `1234567..123.16` | ✅ / ❌ | OK / CONFIRM | Double dot from OCR |
| B10 | `1234567.123.16.` | **OPEN-2**: `1234567.123.16` (trim edge separators) / `1234567.123.16.` | ✅ / ❌ | OK / CONFIRM | Trailing dot, e.g. a screw read as a dot |
| B11 | `-1234567.123.16` | **OPEN-2**: `1234567.123.16` / `.1234567.123.16` | ✅ / ❌ | OK / CONFIRM | Leading noise separator |
| B12 | `1234567\t123\n16` | `1234567.123.16` | ✅ | OK | Tabs and newlines count as whitespace (OPEN-1 decided) |

## C. OCR-style mistakes (letter/digit confusions)

`normalizePlate` keeps letters (uppercased). So these plates are **not standard**. The app shows
them as non-standard, and the guard corrects the character before validating (FR-003). If the guard
validates without correcting, the plate needs explicit confirmation, like any non-standard plate.
There is no auto-correction (OPEN-3 decided): the app may **suggest** the corrected plate (e.g. `O`→`0`), and the guard decides.

| # | Raw input | Normalized | Std | Result | Intended plate (after guard correction) |
|---|---|---|---|---|---|
| C1 | `1234567.12O.16` (letter O) | `1234567.12O.16` | ❌ | CONFIRM | `1234567.120.16` |
| C2 | `1234567.12o.16` (lowercase o) | `1234567.12O.16` | ❌ | CONFIRM | `1234567.120.16` |
| C3 | `O012345.115.31` | `O012345.115.31` | ❌ | CONFIRM | `0012345.115.31` |
| C4 | `I234567.123.16` (letter I) | `I234567.123.16` | ❌ | CONFIRM | `1234567.123.16` |
| C5 | `l234567.123.16` (lowercase L) | `L234567.123.16` | ❌ | CONFIRM | `1234567.123.16` |
| C6 | `1234567.123.I6` | `1234567.123.I6` | ❌ | CONFIRM | `1234567.123.16` |
| C7 | `\|234567.123.16` (pipe) | `\|234567.123.16` | ❌ | CONFIRM | `1234567.123.16` |
| C8 | `1234S67.123.16` (S for 5) | `1234S67.123.16` | ❌ | CONFIRM | `1234567.123.16` |
| C9 | `12345B7.123.16` (B for 8) | `12345B7.123.16` | ❌ | CONFIRM | `1234587.123.16` |
| C10 | `1234567.123.Z6` (Z for 2) | `1234567.123.Z6` | ❌ | CONFIRM | `1234567.123.26` |
| C11 | `1234567.123.1G` (G for 6) | `1234567.123.1G` | ❌ | CONFIRM | `1234567.123.16` |
| C12 | `1234567.1D3.16` (D for 0) | `1234567.1D3.16` | ❌ | CONFIRM | `1234567.103.16` |
| C13 | `1234567,123,16` (commas) | `1234567.123.16` | ✅ | OK | OCR often reads dots as commas (OPEN-4 decided) |
| C14 | `1234567·123·16` (middle dot U+00B7) | `1234567.123.16` | ✅ | OK | OPEN-4 decided |

### C-bis. Missing or misplaced dots

| # | Raw input | Normalized | Std | Result | Note |
|---|---|---|---|---|---|
| C15 | `123456712316` (12 digits, no dots) | **OPEN-5**: `123456712316` / `1234567.123.16` (insert dots when exactly 12 digits) | ❌ / ✅ | CONFIRM / OK | Typed quickly, or OCR lost the dots |
| C16 | `1234567.12316` (one dot missing) | **OPEN-5**: `1234567.12316` / `1234567.123.16` | ❌ / ✅ | CONFIRM / OK | |
| C17 | `1234567123.16` (one dot missing) | **OPEN-5**: `1234567123.16` / `1234567.123.16` | ❌ / ✅ | CONFIRM / OK | |
| C18 | `123456.7123.16` (dot in wrong place) | `123456.7123.16` | ❌ | CONFIRM | Never moved: groups are 6/4/2 |
| C19 | `12345671.23.16` | `12345671.23.16` | ❌ | CONFIRM | Groups 8/2/2 |

### C-ter. Wrong number of digits (OCR dropped or added a character)

| # | Raw input | Normalized | Std | Result | Note |
|---|---|---|---|---|---|
| C20 | `123456.123.16` | `123456.123.16` | ❌ | CONFIRM | 6 digits in first group |
| C21 | `12345678.123.16` | `12345678.123.16` | ❌ | CONFIRM | 8 digits in first group |
| C22 | `1234567.12.16` | `1234567.12.16` | ❌ | CONFIRM | 2 digits in middle group |
| C23 | `1234567.123.1` | `1234567.123.1` | ❌ | CONFIRM | 1 digit in last group |
| C24 | `1234567.123.161` | `1234567.123.161` | ❌ | CONFIRM | 3 digits in last group |
| C25 | `1234567.123` | `1234567.123` | ❌ | CONFIRM | Last group cut off (partial OCR) |
| C26 | `1234567` | `1234567` | ❌ | CONFIRM | Partial OCR. The UI must not offer validation as if complete. See spec "Unreadable plate" |

## D. Foreign and other non-standard plates (explicit guard confirmation)

These are real-world non-standard plates. They are always `CONFIRM`: accepted only with
`plateNonStandardConfirmed: true`, stored normalized, and flagged.

| # | Raw input (as typed/read) | Normalized | Std | Result | Origin (example layout) |
|---|---|---|---|---|---|
| D1 | `AB-123-CD` | `AB.123.CD` | ❌ | CONFIRM | France (SIV) |
| D2 | `ab-123-cd` | `AB.123.CD` | ❌ | CONFIRM | France, lowercase input → same vehicle as D1 |
| D3 | `AB 123 CD` | `AB.123.CD` | ❌ | CONFIRM | France typed with spaces. Must match D1 for uniqueness (FR-011) |
| D4 | `1234 BCD` | `1234.BCD` | ❌ | CONFIRM | Spain |
| D5 | `B-MW 1234` | `B.MW.1234` | ❌ | CONFIRM | Germany |
| D6 | `1-ABC-234` | `1.ABC.234` | ❌ | CONFIRM | Belgium |
| D7 | `AB 123 CD` (Italy) | as D3 | ❌ | CONFIRM | Italy: same text as a French plate is the same vehicle record |
| D8 | `123 TU 4567` | `123.TU.4567` | ❌ | CONFIRM | Tunisia, Latin transcription of the Arabic "تونس" |
| D9 | `123 تونس 4567` | **OPEN-7** | ❌ | CONFIRM | Tunisia read with the Arabic word |
| D10 | `12345-A-6` | `12345.A.6` | ❌ | CONFIRM | Morocco, Latin transcription of the Arabic letter |
| D11 | `12345 \| أ \| 6` | **OPEN-7** | ❌ | CONFIRM | Morocco read with the Arabic letter and bars |
| D12 | `12345.116.16` | `12345.116.16` | ❌ | CONFIRM | Older or shorter local layout (5 digits) |
| D13 | `CD 123 456` | `CD.123.456` | ❌ | CONFIRM | Diplomatic-style plate |
| D14 | `W 1234 AB` | `W.1234.AB` | ❌ | CONFIRM | Temporary/transit-style plate |

**Same-vehicle rule check**: D1, D2 and D3 (and D7) must normalize to the **same** string.
Otherwise one vehicle gets several records, which breaks FR-011 (unique plate). This is why OPEN-1
matters for foreign plates as well as standard ones.

## E. Invalid input (rejected whatever the confirmation)

| # | Raw input | Normalized | Result | Note |
|---|---|---|---|---|
| E1 | `` (empty) | `` | REJECT | Lookup: `minLength: 1`. Entry/exit `plate` has no `minLength` (OPEN-8) |
| E2 | `"   "` (spaces only) | `` | REJECT | Empty after normalization, so it must be checked **after** `normalizePlate` |
| E3 | `---` / `...` | **OPEN-2**: `` / `...` | REJECT | Separators only |
| E4 | 33-character string, e.g. `123456712345671234567123456712345` | — | REJECT | Over `maxLength: 32` (OPEN-9: before or after normalization?) |
| E5 | `1234567.123.16` + 20 trailing spaces (34 chars raw) | `1234567.123.16` | **OPEN-9**: REJECT if maxLength applies to raw / OK if to normalized | |

## F. Equivalence (one vehicle, one record: FR-011)

Each line below must give the **same** normalized value, so the server upserts one vehicle:

- `1234567.123.16` = `1234567-123-16` = `1234567/123/16` = `1234567_123_16` = `" 1234567.123.16 "`
  = `1234567 123 16` = `1234567,123,16` = `1234567·123·16` (OPEN-1, OPEN-4 decided).
- `AB-123-CD` = `ab-123-cd` = `Ab-123-cD` = `AB 123 CD` (OPEN-1 decided).
- **Never equivalent**: `1234567.12O.16` ≠ `1234567.120.16` (no silent OCR correction: OPEN-3 decided).

Property to test as well: `normalizePlate(normalizePlate(x)) === normalizePlate(x)` (idempotent)
for every raw input above.

## Server rule matrix (rules-and-errors.md step 3)

| Plate | `plateNonStandardConfirmed` | Online result | Offline (`capturedOffline=true`) |
|---|---|---|---|
| Standard (A, B) | `false` | accepted, `plateNonStandard=false` | accepted |
| Standard (A, B) | `true` | accepted, `plateNonStandard=false` (confirmation ignored, no flag) | accepted |
| Non-standard (C, D) | `false` | 422 `PLATE_NONSTANDARD_UNCONFIRMED` | 202 `Quarantined` |
| Non-standard (C, D) | `true` | accepted, `plateNonStandard=true`, visit flagged | accepted, flagged |
| Invalid (E) | any | 400 validation error | 400 (OPEN-10: or 202?) |

The "standard + confirmed = no flag" row follows data-model.md (`plate_nonstandard` = "does not
match the standard pattern"). It is recorded here so the mock and backend behave the same.

---

## Open questions to settle before the freeze

Recommendations are Aymene's, to be confirmed by Elhassane (contract owner) at T001.

| ID | Question | Recommendation |
|---|---|---|
| OPEN-1 | D-9 says both "remove spaces" and "map spaces between groups to `.`". Which applies to `1234567 123 16` and to `1234 567.123.16`? | Map any run of whitespace **between two non-separator characters** to `.`. Trim edges. `1234 567.123.16` then becomes non-standard (`1234.567.123.16`), which is safer than silently merging groups. **Decided 2026-12-01 [DECISION]: as recommended, for every plate.** `1234567 123 16` → `1234567.123.16` (standard); `AB 123 CD` and `AB-123-CD` → `AB.123.CD` (one vehicle record, still needs confirmation). |
| OPEN-2 | Collapse runs of separators (`..`, ` - `) into one dot, and trim edge separators? | Yes: separator run → one `.`, then trim leading/trailing `.`. |
| OPEN-3 | Should `normalizePlate` fix `O→0`, `I/L/|→1`, etc.? | **No.** Letters are legitimate on foreign plates (D1–D14), and the spec requires the guard to check and correct (FR-003). The app may *highlight* likely confusions in the PlateField. That is a UI hint, not a normalization rule. **Decided 2026-12-01 [DECISION]: no auto-correction. The app may suggest the corrected plate; the guard decides.** |
| OPEN-4 | Map `,` and `·` to `.`? | Yes. Same family as `-`, `_`, `/`, and very common in OCR. **Decided 2026-12-01 [DECISION]: yes, they are never meaningful on a plate.** |
| OPEN-5 | Insert dots when the input is exactly 12 digits (or has 7+3+2 digits with a dot missing)? | Yes for exactly 12 digits with no other characters (C15). It is unambiguous and speeds up manual typing. C16/C17 then follow from "strip separators, if 12 digits → reformat". |
| OPEN-6 | Should the last group be checked against a list of region codes? | No for 002 (format only, as decided). Note for later if the Responsable wants it. |
| OPEN-7 | Non-Latin characters (Arabic) in a plate: keep, transliterate, or reject? | Keep them as-is (uppercase has no effect). Non-standard → CONFIRM. Guards will mostly type a Latin transcription anyway. ML Kit Latin recognizer will not return them. |
| OPEN-8 | Add `minLength: 1` (after normalization) to `EntryRequest.plate` and `ExitRequest.plate`? | Yes, with a 400 error. Check the normalized value (E2). |
| OPEN-9 | Does `maxLength: 32` apply to the raw or the normalized plate? | Raw, at schema validation (simple and predictable). The app trims before sending, so E5 does not happen in practice. |
| OPEN-10 | Offline item with an invalid (empty) plate: 400 or 202 quarantine? | 400. The app must never queue an empty plate. 005 to confirm. |
