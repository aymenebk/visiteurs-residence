# Quickstart & Validation: 002 Vehicle Entry & Exit

Setup as in [001 quickstart](../001-auth-rbac/quickstart.md) (mock or real backend, seeded
accounts). Contract: [contracts/](contracts/) · Data model: [data-model.md](data-model.md).

## Automated checks

| Command | Proves |
|---|---|
| `npm run test:contract -- --target=mock` / `--target=real` | mock and backend match this feature's contract |
| `npm test -w backend -- visits` | rules of [rules-and-errors.md](contracts/rules-and-errors.md); concurrent entries → one open visit (SC-005); idempotent replay; no plate in `audit_log` |
| `npm test -w packages/contract -- plate` | `normalizePlate` / `isStandardPlate` cases |
| `npm run ocr:bench -w apps/guard` | read rate on the plate photo set, day and night (SC-003 ≥ 80 %) |
| `npm run e2e -w apps/guard` (Maestro) | entry, exit, known vehicle, already present, call flows |

## Manual validation (CDC §9 criteria 1–4, spec SCs)

1. **New vehicle (§9-1)**: Entrée → photo → correct OCR if needed → validate → Bloc 05 / Apt 12 →
   saved; lookup shows « présent ».
2. **Known vehicle (§9-2)**: Entrée on `1234567.123.16` → last destination and 3-visit history shown
   in ≤ 2 s after the photo (SC-002).
3. **Exit (§9-3)**: Sortie on the vehicle of step 1 → closed; « Véhicules présents » no longer
   lists it.
4. **Call (§9-4)**: from a vehicle record, « Appeler le représentant » dials Bloc 05's number.
5. **Already present**: Entrée on `7654321.456.16` → warning; accept → old visit closed on
   re-entry, new one open.
6. **Exit without entry**: Sortie on an unknown plate → warning → record → event saved and flagged.
7. **Without photo**: deny camera permission → type the plate → saved, flagged « sans photo ».
8. **Non-standard plate**: type `AB-123-CD` → confirmation required → saved, flagged.
9. **Invalid destination**: Bloc 12 or Apt 43 cannot be entered or is refused.
10. **Timing (SC-001)**: known vehicle entry < 30 s, new vehicle < 45 s, from tapping Entrée.
