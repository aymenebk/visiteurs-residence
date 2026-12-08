import { BigActionButton, Button, FlagBadge, useTheme } from "@visiteurs/mobile-core";
import { Text, View } from "react-native";

import type { ExitFlow } from "../../exit/useExitFlow";
import { useT } from "../../i18n";
import { formatDateTime, twoDigits } from "../../vehicles/format";

/** Exit recorded (US2-2), or « sortie sans entrée » recorded and flagged (US2-5). */
export function ExitDoneStep({ flow, onHome }: { flow: ExitFlow; onHome: () => void }) {
  const theme = useTheme();
  const t = useT();
  const result = flow.state.result;
  if (!result) return null;
  const text = { color: theme.colors.text, fontSize: theme.fontSizes.body };
  const muted = { color: theme.colors.textMuted, fontSize: theme.fontSizes.label };
  const title = { fontSize: theme.fontSizes.title, fontWeight: "700" as const };

  return (
    <View
      testID="exit-done-step"
      style={{
        flex: 1,
        backgroundColor: theme.colors.background,
        padding: theme.spacing.lg,
        gap: theme.spacing.md,
        justifyContent: "center",
      }}
    >
      {result.kind === "queued" ? (
        <>
          <Text testID="exit-done-queued" style={[text, title]}>
            {t("guard.exit.doneOffline")}
          </Text>
          <Text testID="exit-done-detail" style={text}>
            {result.plate}
          </Text>
          <Text style={muted}>{t("guard.exit.doneOfflineHint")}</Text>
        </>
      ) : result.kind === "closed" ? (
        <>
          <Text style={[text, title]}>{t("guard.exit.done")}</Text>
          <Text testID="exit-done-detail" style={text}>
            {t("guard.entry.doneDetail", {
              plate: result.visit.plate,
              bloc: twoDigits(result.visit.bloc),
              apartment: twoDigits(result.visit.apartment),
            })}
          </Text>
          {result.visit.exit ? (
            <Text style={muted}>
              {t("guard.exit.doneAt", {
                at: formatDateTime(result.visit.exit.at),
                guard: result.visit.exit.guard.identifier,
              })}
            </Text>
          ) : null}
          {result.visit.exit?.withoutPhoto ? (
            <View style={{ flexDirection: "row" }}>
              <FlagBadge kind="noPhoto" />
            </View>
          ) : null}
        </>
      ) : (
        <>
          <Text testID="exit-done-without-entry" style={[text, title]}>
            {t("guard.exit.doneWithoutEntry")}
          </Text>
          <Text style={text}>{result.event.plate}</Text>
          <Text style={muted}>
            {t("guard.exit.doneAt", {
              at: formatDateTime(result.event.at),
              guard: result.event.guard.identifier,
            })}
          </Text>
          <Text style={muted}>{t("guard.exit.doneWithoutEntryHint")}</Text>
        </>
      )}
      <BigActionButton
        label={t("guard.exit.another")}
        onPress={flow.restart}
        testID="exit-another"
      />
      <Button
        label={t("guard.entry.home")}
        variant="secondary"
        onPress={onHome}
        testID="exit-home"
      />
    </View>
  );
}
