import { Button, FlagBadge, PlateField, useTheme } from "@visiteurs/mobile-core";
import { Image, ScrollView, Text, View } from "react-native";

import type { EntryFlow } from "../../entry/useEntryFlow";
import { useT } from "../../i18n";

/**
 * Plate check (002:T020, FR-002–FR-004): the plate is shown in an editable field and nothing is
 * looked up until the guard validates it; a non-standard plate needs an explicit confirmation.
 */
export function EntryPlateStep({ flow }: { flow: EntryFlow }) {
  const theme = useTheme();
  const t = useT();
  const { state } = flow;
  const photoUri =
    state.photo && "uri" in state.photo ? (state.photo as { uri: string }).uri : null;

  return (
    <ScrollView
      testID="entry-plate-step"
      keyboardShouldPersistTaps="handled"
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={{ padding: theme.spacing.lg, gap: theme.spacing.md }}
    >
      {state.withoutPhoto ? (
        <View style={{ flexDirection: "row" }}>
          <FlagBadge kind="noPhoto" testID="entry-flag-nophoto" />
        </View>
      ) : (
        <View style={{ gap: theme.spacing.sm }}>
          {photoUri ? (
            <Image
              source={{ uri: photoUri }}
              resizeMode="contain"
              style={{ width: "100%", height: 120, borderRadius: theme.radii.md }}
              accessibilityLabel={t("guard.entry.photoTaken")}
            />
          ) : null}
          <Button
            label={t("guard.entry.retake")}
            variant="secondary"
            onPress={flow.retakePhoto}
            testID="entry-retake"
          />
        </View>
      )}
      <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSizes.label }}>
        {t("guard.entry.plateToCheck")}
      </Text>
      <PlateField
        value={state.plateText}
        onChangeText={flow.setPlateText}
        standard={flow.standard || flow.normalized === ""}
        confirmed={state.confirmed}
        onConfirmedChange={flow.setConfirmed}
        testID="entry-plate"
      />
      <Button
        label={t("guard.entry.validatePlate")}
        onPress={flow.validatePlate}
        disabled={!flow.canValidate}
        testID="entry-validate"
      />
    </ScrollView>
  );
}
