import type { ComponentRef, Ref } from "react";
import { StyleSheet, Text, TextInput, View, type TextInputProps } from "react-native";
import { useIdleActivity } from "../idle";
import { useTheme } from "../theme";

/** Instance type of the underlying `TextInput` (`focus()`, `blur()`, `clear()`, …). */
export type TextFieldInstance = ComponentRef<typeof TextInput>;

export interface TextFieldProps extends Omit<TextInputProps, "style" | "accessibilityLabel"> {
  label: string;
  /** Ref to the underlying `TextInput` (focus chaining, e.g. identifier → password). */
  ref?: Ref<TextFieldInstance>;
}

/**
 * Labelled input, at least 48 dp high. Every `TextInput` prop is forwarded (keyboardType,
 * autoComplete, returnKeyType, onSubmitEditing, maxLength, …) except `style`. Typing counts as
 * user activity for an enclosing `IdleGuard`.
 */
export function TextField({
  label,
  ref,
  autoCapitalize = "none",
  autoCorrect = false,
  onChangeText,
  ...input
}: TextFieldProps) {
  const theme = useTheme();
  const recordActivity = useIdleActivity();
  return (
    <View style={{ gap: theme.spacing.xs }}>
      <Text style={{ color: theme.colors.text, fontSize: theme.fontSizes.label }}>{label}</Text>
      <TextInput
        {...input}
        ref={ref}
        accessibilityLabel={label}
        autoCapitalize={autoCapitalize}
        autoCorrect={autoCorrect}
        onChangeText={(text) => {
          recordActivity();
          onChangeText?.(text);
        }}
        placeholderTextColor={theme.colors.textMuted}
        style={[
          styles.input,
          {
            minHeight: theme.minTouchTarget,
            color: theme.colors.text,
            backgroundColor: theme.colors.surface,
            borderColor: theme.colors.border,
            borderRadius: theme.radii.md,
            fontSize: theme.fontSizes.body,
            paddingHorizontal: theme.spacing.md,
          },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({ input: { borderWidth: 2 } });
