import { useState } from "react";
import { View } from "react-native";
import { useTranslator, type CoreMessageKey } from "../i18n";
import { useTheme } from "../theme";
import { ErrorBanner } from "./ErrorBanner";
import { TextField } from "./TextField";

export interface DateRange {
  /** Start of the first day (local time), or null when empty or invalid. */
  from: Date | null;
  /** End of the last day (23:59:59.999, local time), so the day itself is included. */
  to: Date | null;
}

export interface DateRangePickerProps {
  /** Called on every edit; an empty or invalid field gives `null`. */
  onChange: (range: DateRange) => void;
  testID?: string;
}

/** Parses `JJ/MM/AAAA` (also `JJ-MM-AAAA`, `JJ.MM.AAAA`); null if empty or not a real date. */
export function parseDate(text: string): Date | null {
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(text.trim());
  if (!m) return null;
  const day = Number(m[1]);
  const month = Number(m[2]);
  const year = Number(m[3]);
  const date = new Date(year, month - 1, day);
  const real =
    date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
  return real ? date : null;
}

/**
 * Period filter as two typed dates, so no native date-picker module is needed. Shows an error for
 * a malformed date or an end before the start, and reports `null` for such fields.
 */
export function DateRangePicker({ onChange, testID = "date-range" }: DateRangePickerProps) {
  const theme = useTheme();
  const t = useTranslator<CoreMessageKey>();
  const [fromText, setFromText] = useState("");
  const [toText, setToText] = useState("");

  const from = parseDate(fromText);
  const to = parseDate(toText);
  const malformed = (fromText.trim() !== "" && !from) || (toText.trim() !== "" && !to);
  const inverted = from !== null && to !== null && to < from;
  const error = malformed ? t("date.invalid") : inverted ? t("date.inverted") : null;

  const emit = (nextFrom: string, nextTo: string) => {
    const f = parseDate(nextFrom);
    const e = parseDate(nextTo);
    const endOfDay = e
      ? new Date(e.getFullYear(), e.getMonth(), e.getDate(), 23, 59, 59, 999)
      : null;
    const ordered = f && endOfDay && endOfDay < f;
    onChange({ from: ordered ? null : f, to: ordered ? null : endOfDay });
  };

  return (
    <View style={{ gap: theme.spacing.md }} testID={testID}>
      <ErrorBanner message={error} testID={`${testID}-error`} />
      <TextField
        label={t("date.from")}
        placeholder={t("date.format")}
        keyboardType="numbers-and-punctuation"
        value={fromText}
        onChangeText={(text) => {
          setFromText(text);
          emit(text, toText);
        }}
        testID={`${testID}-from`}
      />
      <TextField
        label={t("date.to")}
        placeholder={t("date.format")}
        keyboardType="numbers-and-punctuation"
        value={toText}
        onChangeText={(text) => {
          setToText(text);
          emit(fromText, text);
        }}
        testID={`${testID}-to`}
      />
    </View>
  );
}
