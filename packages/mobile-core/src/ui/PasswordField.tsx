import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { t } from "../i18n";
import { useTheme } from "../theme";
import { Button } from "./Button";
import { TextField, type TextFieldProps } from "./TextField";

export type PasswordFieldProps = Omit<TextFieldProps, "secureTextEntry">;

/** Password input hidden by default, with a toggle to reveal it. */
export function PasswordField(props: PasswordFieldProps) {
  const theme = useTheme();
  const [visible, setVisible] = useState(false);
  return (
    <View style={{ gap: theme.spacing.sm }}>
      <TextField {...props} secureTextEntry={!visible} />
      <Button
        variant="secondary"
        style={styles.toggle}
        label={visible ? t("auth.hidePassword") : t("auth.showPassword")}
        onPress={() => setVisible((v) => !v)}
        testID={props.testID ? `${props.testID}-toggle` : undefined}
      />
    </View>
  );
}

const styles = StyleSheet.create({ toggle: { alignSelf: "flex-start" } });
