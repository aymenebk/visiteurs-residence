# OCR benchmark set (002:T026)

`ocr-texts.json`: 29 ML Kit texts with **invented plates**, never real ones (real plates are
confidential and stay on the phone that took them, spike T005). Each text copies a pattern seen on
the spike's 50 real attempts (Redmi Note 10S, day and night): extra lines (`DZ`, stickers), the
frame read as `|` or `:`, a plate over several lines, letter/digit confusions (`O`, `I`, `Z`, `S`),
a lost space between groups, and texts with no plate at all.

CI runs `npm run ocr:bench -w @visiteurs/guard -- tests/ocr/fixtures/ocr-texts.json`, which fails
under 80 % of plates accepted without typing (SC-003 as read at the sign-off T011). It guards the
plate reading and suggestion code (`src/ocr/readPlate.ts`) against regressions; it does not measure
ML Kit itself, which only runs on a phone (`spike-ocr.md`).
