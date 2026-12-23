import type { Locale } from "react-day-picker";
import { de, enUS } from "react-day-picker/locale";
import "dayjs/locale/de";

const locales: Record<string, Locale> = {
  de,
  en: enUS,
};

/** Calendar locale of the date pickers for an admin locale (`de-AT` falls back to `de`). */
export function getDatePickerLocale(locale: string): Locale {
  return locales[locale] ?? locales[locale.split("-")[0]] ?? enUS;
}
