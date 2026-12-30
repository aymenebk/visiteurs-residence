import { useTheme } from "@visiteurs/mobile-core";
import { Text } from "react-native";

import { useT } from "../i18n";
import { formatDateTime } from "../vehicles/format";

/**
 * « Hors ligne : données du … » (005 FR-011): what the phone shows offline may be out of date.
 * `undefined` = the answer comes from the server, nothing to say; `null` = no server data at all.
 */
export function DataFromNote({ at }: { at: number | null | undefined }) {
  const theme = useTheme();
  const t = useT();
  if (at === undefined) return null;
  return (
    <Text
      testID="data-from"
      style={{ color: theme.colors.textMuted, fontSize: theme.fontSizes.label }}
    >
      {at === null
        ? t("guard.offline.dataUnknown")
        : t("guard.offline.dataFrom", { at: formatDateTime(new Date(at).toISOString()) })}
    </Text>
  );
}
