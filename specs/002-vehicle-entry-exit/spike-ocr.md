# Spike report: camera + on-device OCR (002:T005)

**Owner**: Aymene · **Tasks**: 002:T005 (spike), 002:T006 (capture screen) · **Sign-off**: 002:T011
(all three; the decision goes into [research.md](research.md), not here)

**Status (2026-12-05)**: measured on a Redmi Note 10S: 30 attempts by day, 16 at night with the
torch, 4 at night without (21 distinct plates). The night sets are smaller than planned (30 and 10):
the tester stopped there. Not done: the original-photo comparison and P5 (release APK size).
**Spike closed by Aymene on 2026-12-05 with these 50 attempts**: real plates are confidential, so
no more photos will be taken; the team weighs the smaller samples at the sign-off (T011). Every cell marked `—` below is filled from real attempts on a phone, never estimated.
Section 2 lists only facts read from the package sources and the npm registry, not device results.

## 0. What the spike must confirm

| Decision (research) | Confirmed when | Source |
|---|---|---|
| D-1 on-device OCR, `@react-native-ml-kit/text-recognition` | ≥ 80 % of plates read without correction, by day **and** by night | SC-003 |
| D-1 speed | shutter press → plate shown ≤ 2 s at p95 | SC-002, plan C4 |
| D-1 module health | builds and runs on our Expo SDK 58 / RN 0.88 development build; maintenance acceptable | constitution (native modules) |
| D-2 `expo-camera` | still photo, torch at night, framing guide, permission flow work on the phone | research D-2 |
| Photo settings | compressed photo ≤ 1600 px, JPEG q 0.7, **no EXIF**, well under 2 MB | plan, T006 |

If the read rate or the 2 s target fails, D-1 is reopened before CP2 (research D-1): the alternative
named there is `react-native-vision-camera` + a maintained text-recognition plugin.

## 1. What was built (branch `002-aymene-ocr-spike`)

| Path | What |
|---|---|
| `apps/guard/src/capture/CaptureScreen.tsx` | T006 capture component: framing guide (wide 4.5:1 frame for the single-line 7.3.2 plate), torch button, shutter, « Sans photo » path, camera-permission request / denied → settings + manual entry, camera mount error |
| `apps/guard/src/capture/compress.ts` | resize to longest side 1600 px (never upscale), re-encode JPEG q 0.7 via `expo-image-manipulator` |
| `apps/guard/app/capture/index.tsx` | route `/capture`: try the screen, shows size (px, Ko) and timings of the compressed photo |
| `apps/guard/spikes/ocr/` | harness: `OcrSpikeScreen.tsx` (route `/spike/ocr`), `plate.ts` (plate candidate from the ML Kit result using the contract's `normalizePlate`/`isStandardPlate`), `metrics.ts` (read rate, median/p95, CSV/JSON), `store.ts` (attempts saved on the phone) |
| `apps/guard/app.config.ts` | `expo-camera` plugin: French permission text, microphone/RECORD_AUDIO off, barcode scanner off |

Not on a phone yet: `tsc`, ESLint, Prettier, Jest (26 tests: resize, plate extraction, metrics,
permission paths) and a Metro Android bundle (`expo export`) pass. The resolved Android permissions
are `CAMERA` (+ Expo defaults), no `RECORD_AUDIO`.

**Plate rule used by the spike (2026-12-04)**: a candidate counts as a plate when its serial
number has **5 to 7 digits** (`^[0-9]{5,7}\.[0-9]{3}\.[0-9]{2}$`), as on real Algerian plates
(`00229.109.31`), and it may be found inside a line with other text around it, bounded by a
separator (never by a letter). The contract's `isStandardPlate` still requires exactly 7 digits
(spec 002 Q3, CDC §10). All measured attempts use this rule; the first attempt taken with the
7-digit rule was cleared.

How the harness measures one attempt:

- `captureMs`: shutter press → camera file ready; `compressMs`: resize + re-encode;
  `ocrMs`: ML Kit `recognize()` only; `totalMs`: shutter press → candidate plate on screen
  (includes compression, as in the real flow).
- `correct`: the candidate equals `normalizePlate(expected)`: read **without correction**.
  An OCR error counts as not read.
- « OCR photo originale » runs ML Kit on the uncompressed camera file instead (comparison only; the
  compressed photo is still produced and timed).

## 2. Static checks (done 2026-12-02 from sources, not measured)

| Check | Finding | Follow-up on the phone |
|---|---|---|
| ML Kit module version, last publish | `2.0.0`, npm `time.modified` 2025-09-01 (≈ 15 months before this report) | weigh in the maintenance criterion at sign-off |
| Native interface | uses legacy `NativeModules.TextRecognition` (no TurboModule / codegen spec); RN 0.88 runs it only through the New Architecture interop layer | **P1**: does `recognize()` work at all in our build? |
| Native dependencies | `com.google.mlkit:text-recognition` **and** the Chinese, Devanagari, Japanese, Korean models (16.0.1), all bundled | **P5**: APK size increase |
| `expo-camera` / `expo-image-manipulator` | `58.0.14` / `58.0.16`, the versions bundled with Expo SDK 58 | — |

## 3. How to run it (Aymene, real Android phone)

1. `git switch 002-aymene-ocr-spike && npm install`
2. New native modules → regenerate and rebuild the development build, phone on USB with debugging:
   `npm run prebuild -w @visiteurs/guard`, then `npm run android -w @visiteurs/guard -- --api=mock`.
   (No mock or backend is needed for the spike.)
3. In the app (development build only): **Spike OCR**.
4. For each attempt: type the real plate (read it yourself on the car), choose **Jour** / **Nuit**,
   **Prendre la photo**, frame the plate in the white rectangle, shoot. The result screen shows
   ✓/✗, what was read and the timings → **Essai suivant**.
   - Use **Supprimer cet essai** only for tester mistakes (wrong car, finger on the lens, plate not in
     the frame at all) and count the deletions in section 5. A blurred or badly lit photo taken in
     normal conditions is a real attempt: keep it.
5. Sets to collect (at least): **30 attempts by day**, **30 at night with the torch**, **10 at night
   without the torch**, on as many different vehicles as possible (≥ 15 distinct plates), including a
   few non-standard or damaged plates as they come. Main set with « OCR photo compressée »; optionally
   10 attempts by day with « OCR photo originale » to compare `ocrMs`.
6. After each session: **Exporter JSON** (contains the device model and the summary table).
   **Do not commit the exports**: they contain real residents' plates (same rule as D-5, no plates in
   logs). Copy only the aggregated numbers into section 4.
7. Phone checks P1–P6 (section 4.3).

## 4. Results (to fill from the JSON export)

### 4.1 Device

| Brand / model | Android version (API) | RAM / class (low-end?) | Date(s) |
|---|---|---|---|
| Xiaomi Redmi Note 10S (`M2101K7BNY`) | Android 13 (API 33) | 6 GB, mid-range (not low-end) | 2026-12-05 |

### 4.2 OCR read rate and timings

Option tested: ML Kit on-device (D-1), `expo-camera` (D-2). One row per `summary` row of the export.

| Condition | Torch | OCR on | Attempts | Read without correction | Read rate | OCR median / p95 | Total median / p95 | SC-003 ≥ 80 % | SC-002 p95 ≤ 2 s |
|---|---|---|---|---|---|---|---|---|---|
| Day | no | compressed | 30 (12 distinct plates) | 21 | **70 %** | 206 / 271 ms | 1382 / 1508 ms | ❌ | ✅ |
| Night | yes | compressed | 16 (9 distinct plates; planned 30) | 11 | **69 %** | 198 / 537 ms | 1421 / 1824 ms | ❌ | ✅ |
| Night | no | compressed | 4 (2 distinct plates; planned 10) | 0 | **0 %** | 175 / 204 ms | 1460 / 1481 ms | ❌ (sample too small to weigh) | ✅ |
| Day | no | original | not done | — | — | — | — | — | — |

Attempts deleted as tester mistakes: 0. Compressed photo: 1200 × 1600 px, median 107 Ko, max 147 Ko
(original camera file about 2.6–3.6 Mo). Other timings (day): capture median 920 / p95 1001 ms,
compression median 229 / p95 321 ms: OCR is the smallest part of the total.

Excluded: 18 attempts on a Samsung Galaxy A15 (2026-12-04) photographed plates shown on a computer
screen (several plates per frame), not real vehicles; only their timings are indicative (total
0.65–1.15 s).

Failure patterns seen (day, 9 misses on 6 plates):

- **Letter/digit confusions, 7 misses** (4 plates; two plates missed on every attempt): a digit
  read as a letter in the middle or last group, sometimes with a stray `|` or `:` after the plate;
  once the first digit read as a letter, which also stops the plate being found inside the line.
- **Grouping, 1 miss**: `999999 999 99` read as `999999.99999` (last space lost); `normalizePlate`
  only re-inserts dots for 7+5, not 6+5.
- **Extra digit, 1 miss**: a 2-digit last group read with a third digit (a screw or the frame).

Night with the torch (5 misses on 4 plates): the **first digit read as a letter** in 4 of them (with a
second confusion or a lost space in 3); once two groups merged (`99999999.99`). Night without the
torch: nothing read at all on one plate (twice), confusions in the middle and last groups on the
other (twice).

Offline re-scoring of the saved OCR text (indicative; the re-run of the measured rule gives the same
32/50): re-grouping 5–7 + 5 digits gains 1 (day); also suggesting the usual confusions inside an
all-digit plate (`O`→`0`, `I`/`|`→`1`, `S`→`5`, `B`→`8`, `Z`→`2`…) gives day 26/30 (87 %), night with
torch 14/16 (88 %), night without 2/4; overall 42/50 (84 %). The spec forbids silent correction (the guard
decides), so this would be a **suggestion** shown to the guard, and it would not count as « read
without correction » for SC-003.

### 4.3 Phone checks

| # | Check | Result |
|---|---|---|
| P1 | ML Kit `recognize()` works in the development build (New Architecture interop) | ✅ Galaxy A15 (Android 16) and Redmi Note 10S (Android 13), EAS development build |
| P2 | Torch on/off works; preview and shutter usable at night | ✅ 16 night attempts with the torch, read rate as by day (69 % vs 70 %); without it, one plate gave no text at all |
| P3 | Compressed photo has **no EXIF**: copy it with `adb exec-out run-as com.visiteursresidence.guard cat cache/<path>.jpg > p.jpg` (path: `ls -R cache` via `adb shell run-as …`) and open it in an EXIF viewer (e.g. `exiftool p.jpg`) | ✅ no APP1/EXIF segment in 3 compressed photos (`cache/ImageManipulator/`), nor in the original camera file. Note: the 3 Mo originals stay in `cache/` (64 files after the session); the real flow should delete them once compressed |
| P4 | Permission refused → « Ouvrir les paramètres » + « Saisir la plaque sans photo »; refused once → asked again | ✅ Redmi Note 10S, 2026-12-05 (also 002 acceptance step 7): asked again after the first refusal; both actions offered; entry saved « sans photo » |
| P5 | Release APK size with vs without ML Kit (`assembleRelease` on `main` and on this branch) | not done (no local Android SDK; to do with two EAS builds) |
| P6 | No crash or slowdown over a full session (≥ 30 shots) on the low-end phone | ✅ on a mid-range phone (Redmi Note 10S, 6 GB): 30 shots in 11 min then 20 in 13 min, no error, timings stable. No low-end phone tested |

## 5. Conclusion proposed for the sign-off (002:T011)

Proposal by Aymene, for the three of us to decide (the agreed decision goes into `research.md`):

- **D-2 (`expo-camera`) confirmed**: still photo, torch, framing guide, compression (≈ 107 Ko, no
  EXIF) and the permission paths work on the phone (P2, P3, P4).
- **D-1 speed confirmed**: total p95 1.5 s by day, 1.8 s at night (SC-002 ≤ 2 s); OCR itself ≈ 0.2 s.
- **D-1 read rate not met as measured**: 70 % by day, 69 % at night with the torch (SC-003 ≥ 80 %).
  By the research rule, D-1 is reopened unless the team decides otherwise.
- **Why it misses**: almost every miss is a digit read as a letter (often the first digit) or a lost
  space, on plates that are digits only. Showing the guard a **suggestion** built from the digit-only
  format (usual confusions mapped back, groups restored) would reach about 84–88 % on the same photos,
  without changing the photo or the OCR engine. The guard already validates every plate before
  anything is looked up (FR-003), so nothing would be corrected silently; but it would not count as
  « read without correction » as SC-003 is written.
- **Options**: (a) keep ML Kit, add the suggestion (T019) and restate SC-003 as « plate accepted by the
  guard without typing »; (b) reopen D-1 and spike `react-native-vision-camera` + another
  text-recognition plugin on the same plates. Aymene's preference: (a), cheaper and measured here.
- **Limits of this spike**: one mid-range phone, 50 attempts, night samples smaller than planned, the
  5–7 digit plate rule (contract still 7, see above), no original-photo comparison, no P5.
