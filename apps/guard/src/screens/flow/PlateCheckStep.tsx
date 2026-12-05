import type { PhotoUpload } from "@visiteurs/contract";
import { Button, FlagBadge, PlateField, useTheme } from "@visiteurs/mobile-core";
import { Image, ScrollView, Text, View } from "react-native";

import type { PlateCheck } from "../../entry/plate";
import { useT } from "../../i18n";

export interface PlateCheckStepProps extends PlateCheck {
  photo: PhotoUpload | null;
  withoutPhoto: boolean;
  plateText: string;
  confirmed: boolean;
  onPlateText: (text: string) => void;
  onConfirmed: (confirmed: boolean) => void;
  onRetake: () => void;
  onValidate: () => void;
  /** Test ID prefix: `entry` or `exit`. */
  prefix: string;
  /** Replaces the default « Vérifiez la plaque… » line, e.g. with the OCR outcome (T020). */
  hint?: string;
}

/**
 * Plate check of the entry and exit flows (002:T020, T022; FR-002–FR-004): the plate is shown in
 * an editable field and nothing is looked up until the guard validates it; a non-standard plate
 * needs an explicit confirmation.
 */
export function PlateCheckStep(props: PlateCheckStepProps) {
  const theme = useTheme();
  const t = useT();
  const { prefix } = props;
  const photoUri = props.photo && "uri" in props.photo ? props.photo.uri : null;

  return (
    <ScrollView
      testID={`${prefix}-plate-step`}
      keyboardShouldPersistTaps="handled"
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={{ padding: theme.spacing.lg, gap: theme.spacing.md }}
    >
      {props.withoutPhoto ? (
        <View style={{ flexDirection: "row" }}>
          <FlagBadge kind="noPhoto" testID={`${prefix}-flag-nophoto`} />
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
            onPress={props.onRetake}
            testID={`${prefix}-retake`}
          />
        </View>
      )}
      <Text
        testID={`${prefix}-plate-hint`}
        style={{ color: theme.colors.textMuted, fontSize: theme.fontSizes.label }}
      >
        {props.hint ?? t("guard.entry.plateToCheck")}
      </Text>
      <PlateField
        value={props.plateText}
        onChangeText={props.onPlateText}
        standard={props.standard || props.normalized === ""}
        confirmed={props.confirmed}
        onConfirmedChange={props.onConfirmed}
        testID={`${prefix}-plate`}
      />
      <Button
        label={t("guard.entry.validatePlate")}
        onPress={props.onValidate}
        disabled={!props.canValidate}
        testID={`${prefix}-validate`}
      />
    </ScrollView>
  );
}
