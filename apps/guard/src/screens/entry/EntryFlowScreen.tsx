import type { PhotoUpload } from "@visiteurs/contract";
import type { ReactNode } from "react";

import type { PlateReading } from "../../ocr/readPlate";

import { useEntryFlow } from "../../entry/useEntryFlow";
import { EntryDetailsStep } from "./EntryDetailsStep";
import { EntryDoneStep } from "./EntryDoneStep";
import { EntryPlateStep } from "./EntryPlateStep";

export interface EntryFlowScreenProps {
  /** Camera step (the route passes the capture screen; tests pass a stub). */
  renderCapture: (handlers: {
    /** `reading`: the OCR of this photo (T019), when it runs. */
    onPhoto: (photo: PhotoUpload, reading?: Promise<PlateReading | null>) => void;
    onNoPhoto: () => void;
  }) => ReactNode;
  onHome: () => void;
  /** Idempotency key generator, for tests. */
  newKey?: () => string;
}

/** Entry flow (002:T020, T021): capture → plate → destination (or « Déjà présent ») → recorded. */
export function EntryFlowScreen({ renderCapture, onHome, newKey }: EntryFlowScreenProps) {
  const flow = useEntryFlow(newKey);
  switch (flow.state.step) {
    case "capture":
      return renderCapture({ onPhoto: flow.photoTaken, onNoPhoto: flow.noPhoto });
    case "plate":
      return <EntryPlateStep flow={flow} />;
    case "details":
      return <EntryDetailsStep flow={flow} onCancel={onHome} />;
    case "done":
      return <EntryDoneStep flow={flow} onHome={onHome} />;
  }
}
