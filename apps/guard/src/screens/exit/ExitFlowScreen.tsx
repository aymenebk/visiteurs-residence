import type { PhotoUpload } from "@visiteurs/contract";
import type { ReactNode } from "react";

import { useExitFlow } from "../../exit/useExitFlow";
import { PlateCheckStep } from "../flow/PlateCheckStep";
import { ExitDetailsStep } from "./ExitDetailsStep";
import { ExitDoneStep } from "./ExitDoneStep";

export interface ExitFlowScreenProps {
  /** Camera step (the route passes the capture screen; tests pass a stub). */
  renderCapture: (handlers: {
    onPhoto: (photo: PhotoUpload) => void;
    onNoPhoto: () => void;
  }) => ReactNode;
  onHome: () => void;
  /** Idempotency key generator, for tests. */
  newKey?: () => string;
}

/** Exit flow (002:T022): capture → plate → open visit or « aucune entrée » → recorded. */
export function ExitFlowScreen({ renderCapture, onHome, newKey }: ExitFlowScreenProps) {
  const flow = useExitFlow(newKey);
  const { state } = flow;
  switch (state.step) {
    case "capture":
      return renderCapture({ onPhoto: flow.photoTaken, onNoPhoto: flow.noPhoto });
    case "plate":
      return (
        <PlateCheckStep
          prefix="exit"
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
    case "details":
      return <ExitDetailsStep flow={flow} onCancel={onHome} />;
    case "done":
      return <ExitDoneStep flow={flow} onHome={onHome} />;
  }
}
