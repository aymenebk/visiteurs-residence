import { isStandardPlate, normalizePlate } from "@visiteurs/contract";
import { Button, TextField, useTheme } from "@visiteurs/mobile-core";
import { useState } from "react";
import { ScrollView, Text } from "react-native";

import { useT } from "../i18n";

export interface LookupScreenProps {
  /** Called with the normalized plate once the guard validates it (FR-003). */
  onSubmit?: (plate: string) => void;
}

/**
 * Look up a vehicle by typing its plate (002:T023, FR-016). The plate is normalized with the
 * contract's `normalizePlate` and shown before the search, so the guard sees what is searched.
 * Lookup by photo is added with the OCR wrapper (T019).
 */
export function LookupScreen({ onSubmit }: LookupScreenProps) {
  const theme = useTheme();
  const t = useT();
  const [text, setText] = useState("");
  const plate = normalizePlate(text);
  const submit = () => {
    if (plate) onSubmit?.(plate);
  };

  return (
    <ScrollView
      testID="lookup-screen"
      keyboardShouldPersistTaps="handled"
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={{ padding: theme.spacing.lg, gap: theme.spacing.md }}
    >
      <TextField
        label={t("guard.lookup.plate")}
        value={text}
        onChangeText={setText}
        autoCapitalize="characters"
        autoFocus
        returnKeyType="search"
        onSubmitEditing={submit}
        placeholder="1234567.123.16"
        testID="lookup-plate"
      />
      {plate ? (
        <Text
          testID="lookup-normalized"
          style={{ color: theme.colors.textMuted, fontSize: theme.fontSizes.label }}
        >
          {t("guard.lookup.normalized", { plate })}
          {isStandardPlate(plate) ? "" : `\n${t("guard.lookup.nonStandard")}`}
        </Text>
      ) : null}
      <Button
        label={t("guard.lookup.submit")}
        onPress={submit}
        disabled={!plate}
        testID="lookup-submit"
      />
    </ScrollView>
  );
}
