import { useTranslator, type CoreMessageKey } from "../i18n";
import { NumberPicker } from "./NumberPicker";

export interface BlocPickerProps {
  value: number | null;
  onChange: (bloc: number) => void;
  testID?: string;
}

/** Bloc 01–11 (CDC §10, FR-008). Options are `<testID>-<n>`. */
export function BlocPicker({ value, onChange, testID = "bloc-picker" }: BlocPickerProps) {
  const t = useTranslator<CoreMessageKey>();
  return (
    <NumberPicker
      label={t("bloc.label")}
      min={1}
      max={11}
      value={value}
      onChange={onChange}
      testID={testID}
    />
  );
}
