import { useEffect, useState } from "react";
import { KeyboardAvoidingView, ScrollView, Text } from "react-native";
import { Button, ErrorBanner, TextField, useTheme } from "@visiteurs/mobile-core";
import { useAdminSource } from "../../fake/AdminSourceContext";
import { NAME_MAX, normalizePhone } from "../../fake/admin";
import { useT, type AppMessageKey } from "../../i18n";
import { adminErrorKey } from "../errors";

export interface BlocEditScreenProps {
  number: number;
}

/**
 * Edit one Bloc's representative name and phone. The number is checked here for a quick message
 * (spaces, dots and dashes are removed, then 8–15 digits with an optional +); the server decides.
 * An empty phone field clears the number; the guard's call button then says none is available.
 */
export function BlocEditScreen({ number }: BlocEditScreenProps) {
  const theme = useTheme();
  const t = useT();
  const source = useAdminSource();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<AppMessageKey | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void source.listBlocs().then((list) => {
      const bloc = list.find((b) => b.number === number);
      if (cancelled || !bloc) return;
      setName(bloc.representativeName ?? "");
      setPhone(bloc.representativePhone ?? "");
      setLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, [source, number]);

  const phoneInvalid = phone.trim() !== "" && normalizePhone(phone) === null;

  const save = () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    source
      .updateBloc(number, {
        representativeName: name.trim() === "" ? null : name.trim(),
        representativePhone: phone.trim() === "" ? null : phone,
      })
      .then((bloc) => {
        setName(bloc.representativeName ?? "");
        setPhone(bloc.representativePhone ?? "");
        setNotice(t("admin.blocs.saved"));
      })
      .catch((e: unknown) => setError(adminErrorKey(e)))
      .finally(() => setBusy(false));
  };

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <ScrollView
        testID="bloc-edit"
        keyboardShouldPersistTaps="handled"
        style={{ backgroundColor: theme.colors.background }}
        contentContainerStyle={{ padding: theme.spacing.lg, gap: theme.spacing.lg }}
      >
        <Text
          accessibilityRole="header"
          style={{ color: theme.colors.text, fontSize: theme.fontSizes.title, fontWeight: "700" }}
        >
          {t("admin.blocs.editTitle", { number: String(number).padStart(2, "0") })}
        </Text>
        <ErrorBanner message={error ? t(error) : null} testID="bloc-error" />
        {notice ? (
          <Text
            testID="bloc-notice"
            accessibilityLiveRegion="polite"
            style={{ color: theme.colors.text, fontSize: theme.fontSizes.body, fontWeight: "600" }}
          >
            {notice}
          </Text>
        ) : null}
        <TextField
          label={t("admin.blocs.name")}
          value={name}
          onChangeText={(text) => {
            setName(text);
            setNotice(null);
          }}
          maxLength={NAME_MAX}
          autoCapitalize="words"
          editable={loaded}
          testID="bloc-name"
        />
        <TextField
          label={t("admin.blocs.phone")}
          value={phone}
          onChangeText={(text) => {
            setPhone(text);
            setNotice(null);
          }}
          keyboardType="phone-pad"
          editable={loaded}
          testID="bloc-phone"
        />
        <ErrorBanner
          message={phoneInvalid ? t("admin.error.PHONE_INVALID") : null}
          testID="bloc-phone-error"
        />
        <Button
          label={t("admin.blocs.save")}
          disabled={!loaded || busy || phoneInvalid}
          onPress={save}
          testID="bloc-save"
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
