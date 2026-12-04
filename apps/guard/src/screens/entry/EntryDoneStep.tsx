import { BigActionButton, Button, FlagBadge, useTheme } from "@visiteurs/mobile-core";
import { Text, View } from "react-native";

import type { EntryFlow } from "../../entry/useEntryFlow";
import { useT } from "../../i18n";
import { formatDateTime, twoDigits } from "../../vehicles/format";

/** Entry recorded (002:T020, US1-4): what the server stored, with its time and guard. */
export function EntryDoneStep({ flow, onHome }: { flow: EntryFlow; onHome: () => void }) {
  const theme = useTheme();
  const t = useT();
  const visit = flow.state.visit;
  if (!visit) return null;
  const text = { color: theme.colors.text, fontSize: theme.fontSizes.body };

  return (
    <View
      testID="entry-done-step"
      style={{
        flex: 1,
        backgroundColor: theme.colors.background,
        padding: theme.spacing.lg,
        gap: theme.spacing.md,
        justifyContent: "center",
      }}
    >
      <Text style={[text, { fontSize: theme.fontSizes.title, fontWeight: "700" }]}>
        {t("guard.entry.done")}
      </Text>
      <Text testID="entry-done-detail" style={text}>
        {t("guard.entry.doneDetail", {
          plate: visit.plate,
          bloc: twoDigits(visit.bloc),
          apartment: twoDigits(visit.apartment),
        })}
      </Text>
      <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSizes.label }}>
        {t("guard.entry.doneAt", {
          at: formatDateTime(visit.entry.at),
          guard: visit.entry.guard.identifier,
        })}
      </Text>
      <View style={{ flexDirection: "row", gap: theme.spacing.sm, flexWrap: "wrap" }}>
        {visit.entry.withoutPhoto ? <FlagBadge kind="noPhoto" /> : null}
        {visit.plateNonStandard ? <FlagBadge kind="nonStandardPlate" /> : null}
      </View>
      <BigActionButton
        label={t("guard.entry.another")}
        onPress={flow.restart}
        testID="entry-another"
      />
      <Button
        label={t("guard.entry.home")}
        variant="secondary"
        onPress={onHome}
        testID="entry-home"
      />
    </View>
  );
}
