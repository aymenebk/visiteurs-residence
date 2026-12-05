import type { EntryFlow, EntryOcr } from "../../entry/useEntryFlow";
import { useT, type GuardMessageKey } from "../../i18n";
import { PlateCheckStep } from "../flow/PlateCheckStep";

const OCR_HINT: Partial<Record<EntryOcr, GuardMessageKey>> = {
  reading: "guard.entry.ocrReading",
  read: "guard.entry.plateToCheck",
  suggested: "guard.entry.ocrSuggested",
  partial: "guard.entry.ocrPartial",
  unread: "guard.entry.ocrUnread",
};

/** Plate check of the entry flow (002:T020): the plate read on the photo, for the guard to check. */
export function EntryPlateStep({ flow }: { flow: EntryFlow }) {
  const { state } = flow;
  const t = useT();
  const hintKey = OCR_HINT[state.ocr];
  return (
    <PlateCheckStep
      prefix="entry"
      {...(hintKey && { hint: t(hintKey) })}
      photo={state.photo}
      withoutPhoto={state.withoutPhoto}
      plateText={state.plateText}
      confirmed={state.confirmed}
      normalized={flow.normalized}
      standard={flow.standard}
      canValidate={flow.canValidate}
      onPlateText={flow.setPlateText}
      onConfirmed={flow.setConfirmed}
      onRetake={flow.retakePhoto}
      onValidate={flow.validatePlate}
    />
  );
}
