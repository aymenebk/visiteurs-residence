import { useRouter } from "expo-router";

import { CaptureScreen } from "../../../src/capture/CaptureScreen";
import { photoUpload } from "../../../src/capture/upload";
import { useT } from "../../../src/i18n";
import { ExitFlowScreen } from "../../../src/screens/exit/ExitFlowScreen";

// Exit route (002:T022). The compressed JPEG (≤ 1600 px, q 0.7, no EXIF) is the exit photo.
export default function ExitRoute() {
  const router = useRouter();
  const t = useT();
  return (
    <ExitFlowScreen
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
