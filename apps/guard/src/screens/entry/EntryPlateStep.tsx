import type { EntryFlow } from "../../entry/useEntryFlow";
import { PlateCheckStep } from "../flow/PlateCheckStep";

/** Plate check of the entry flow (002:T020). */
export function EntryPlateStep({ flow }: { flow: EntryFlow }) {
  const { state } = flow;
  return (
    <PlateCheckStep
      prefix="entry"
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
