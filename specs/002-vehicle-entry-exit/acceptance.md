# Acceptance: 002 Vehicle entry & exit

Manual validation steps 1–10 from [quickstart.md](quickstart.md#manual-validation-cdc-9-criteria-14-spec-scs)
(CDC §9 criteria 1–4, SC-001, SC-002), on a real phone against the real backend (task T029).

## T029: first pass, without OCR (@Aymene)

**Status: first pass; completed by the OCR pass below.** The entry flow does not run OCR yet (T019, then T020, wait for the spike
sign-off T011): in steps 1 and 2 the plate was typed by hand after the photo. Steps 1 and 2 are to
be run again once OCR is in the flow; T029 is ticked only then.

| | |
|---|---|
| Date | 2026-12-05 |
| Phone | Xiaomi Redmi Note 10S (`M2101K7BNY`), Android 13 (API 33), Wi-Fi |
| App | development build (EAS), loaded from Metro, `--api=real`, commit `7a5ae45` (branch `002-aymene-flow-tests`) |
| Backend | `npm run start -w backend` on the developer PC, PostgreSQL 17 in Docker, `db:seed` data; Bloc 05 given a representative (`0550000005`) by `apps/guard/e2e/scripts/real-control.mjs` reset, as in the mock |
| Automated counterpart | the six 002 Maestro flows pass on the same phone against the mock (T025) and the real backend (T028) |

| Step | Criterion | What was done | Result |
|---|---|---|---|
| 1 | CDC §9-1, SC-001 | Entrée → photo → new plate typed → Bloc 05 / Apt 12 → saved; lookup | ✅ saved, lookup shows « présent »; **20 s** from Entrée (target < 45 s). OCR not tested |
| 2 | CDC §9-2, SC-002 | Entrée → photo → `1234567.123.16` → validate | ✅ Bloc 05 / Apt 12 prefilled, 3-visit history; **15 s** from Entrée (target < 30 s). ⚠️ history shown about **3 s** after « Valider » (hand stopwatch; target ≤ 2 s after the photo). Backend `POST /v1/vehicles/lookup` answered in 40–380 ms; the rest is the development build loaded from Metro over Wi-Fi. To measure again with OCR, on a release build |
| 3 | CDC §9-3 | Sortie on the vehicle of step 1 | ✅ open visit shown and closed; no longer in « Véhicules présents » |
| 4 | CDC §9-4 | Vehicle record of `1234567.123.16` → call the representative | ✅ dialer opened on Bloc 05's number (not called); « Appel enregistré. » |
| 5 | US4 | Entrée on `7654321.456.16` | ✅ « Déjà présent » with the open visit; accepted → old visit closed on re-entry, new one open |
| 6 | US2-4 | Sortie on a plate never seen → record | ✅ « Sortie sans entrée enregistrée », one row in `exit_without_entry_events` |
| 7 | Q1, FR (camera) | Camera permission refused → « Saisir la plaque sans photo » → saved | ✅ « Ouvrir les paramètres » and « Saisir la plaque sans photo » offered; visit saved with `entry_without_photo = true`, no photo |
| 8 | Q3, FR-004 | Non-standard plate typed | ✅ confirmation required before validating; saved, flagged (`plate_nonstandard = true`) |
| 9 | FR-008 | Bloc / Apartment pickers | ✅ Blocs 01–11 and Apartments 01–42 only, no free-text field: Bloc 12 / Apt 43 cannot be entered |
| 10 | SC-001 | Timings of steps 1 and 2 | ✅ new vehicle 20 s (< 45 s), known vehicle 15 s (< 30 s), without OCR |

## T029: steps 1 and 2 again, with OCR (@Aymene)

2026-12-05, same phone, development build on the contract mock, branch `002-aymene-ocr` (T019,
T020). Real plates by night; not recorded here.

| Step | What was done | Result |
|---|---|---|
| 1 | Entrée → photo of a real plate (new vehicle) | ✅ plate read correctly and prefilled, « Vérifiez la plaque… »; flagged non-standard (6-digit serial, contract 7.3.2), confirmed by the guard, validated, saved |
| 2 | Entrée → photo of the same plate (now known) | ✅ prefilled, history shown; **4 s** from Entrée to « Entrée enregistrée » (SC-001: < 30 s). SC-002 (≤ 2 s from photo to record) not timed apart: it is inside these 4 s, which also hold the guard's check, confirmation and taps. Spike: OCR ≈ 0.2 s, photo → plate shown p95 1.5 s |

With these, steps 1–10 pass; T029 is done. Left as a note: SC-002 timed alone on a release build.

### Found and fixed during T028/T029

Every entry or exit **with a photo** failed on a phone with « Serveur injoignable »: Expo SDK 58's
global `fetch` rejects React Native's `{ uri, name, type }` multipart part. Fixed in `2e5cac0`
(photo sent as an `expo-file-system` `File`); the photo reaches the real backend (photo row and file
stored).

### To do before ticking T029

- Steps 1 and 2 again with OCR in the entry flow (after T011, T019, T020): « correct OCR if
  needed », and SC-002 (history ≤ 2 s after the photo).
- SC-002 measured on a release (or preview) build, not the development build.

## T030: audit and photo files

2026-12-30/31, developer PC (Windows 11), branch `acceptance-final`: real backend (`src/server.ts`), PostgreSQL 17 in Docker, fresh migrated and seeded database, requests sent over HTTP by a script. **No phone and no app screen: this does not replace the phone run.**

| Step | What was done | Result |
|---|---|---|
| Audit without plates | Database of the 2026-12-30 phone run (005:T028, soak included): every plate of `vehicles` and any plate-shaped text searched in `audit_log`; same on the PC run | ✅ 1 242 rows and 97 rows, no plate |
| Photo files | Names of every file in the photo folder | ✅ 565 files of the phone runs and 5 of the PC run, all `<uuid>.jpg` / `<uuid>.thumb.jpg` |

Test plates and photos, not residents' data. Merged 2026-12-31 (pull request #73), contract tag `v1.0.0`.
