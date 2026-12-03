import { useTranslator, type CoreMessageKey } from "../i18n";
import { NumberPicker } from "./NumberPicker";

export interface ApartmentPickerProps {
  value: number | null;
  onChange: (apartment: number) => void;
  testID?: string;
}

/** Apartment 01–42 (CDC §10, FR-008). Options are `<testID>-<n>`. */
export function ApartmentPicker({
  value,
  onChange,
  testID = "apartment-picker",
}: ApartmentPickerProps) {
  const t = useTranslator<CoreMessageKey>();
  return (
    <NumberPicker
      label={t("apartment.label")}
      min={1}
      max={42}
      value={value}
      onChange={onChange}
      testID={testID}
    />
  );
}
