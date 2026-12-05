import { useRouter } from "expo-router";

import { CaptureScreen } from "../../../src/capture/CaptureScreen";
import { photoUpload } from "../../../src/capture/upload";
import { useT } from "../../../src/i18n";
import { EntryFlowScreen } from "../../../src/screens/entry/EntryFlowScreen";

// Entry route (002:T020). The compressed JPEG (≤ 1600 px, q 0.7, no EXIF) is the photo sent.
export default function EntryRoute() {
  const router = useRouter();
  const t = useT();
  return (
    <EntryFlowScreen
      onHome={() => router.back()}
      renderCapture={({ onPhoto, onNoPhoto }) => (
        <CaptureScreen
          hint={t("guard.entry.captureHint")}
          onCaptured={(shot) => onPhoto(photoUpload(shot.photo.uri))}
          onManualEntry={onNoPhoto}
        />
      )}
    />
  );
}
