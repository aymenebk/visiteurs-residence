import { StyleSheet, Text, TextInput, View, type TextInputProps } from "react-native";
import { useTheme } from "../theme";

export interface TextFieldProps extends Pick<
  TextInputProps,
  "value" | "onChangeText" | "autoCapitalize" | "autoCorrect" | "returnKeyType" | "onSubmitEditing"
> {
  label: string;
  editable?: boolean;
  secureTextEntry?: boolean;
  testID?: string;
}

/** Labelled input, at least 48 dp high. */
export function TextField({
  label,
  editable = true,
  secureTextEntry = false,
  testID,
  autoCapitalize = "none",
  autoCorrect = false,
  ...input
}: TextFieldProps) {
  const theme = useTheme();
  return (
    <View style={{ gap: theme.spacing.xs }}>
      <Text style={{ color: theme.colors.text, fontSize: theme.fontSizes.label }}>{label}</Text>
      <TextInput
        {...input}
        accessibilityLabel={label}
        autoCapitalize={autoCapitalize}
        autoCorrect={autoCorrect}
        editable={editable}
        secureTextEntry={secureTextEntry}
        testID={testID}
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
