import type { Locale } from "antd/es/locale";
import deDE from "antd/locale/de_DE";
import enUS from "antd/locale/en_US";
import "dayjs/locale/de";

const locales: Record<string, Locale> = {
  de: deDE,
  en: enUS,
};

export function getAntdLocale(locale: string): Locale {
  return locales[locale] ?? locales[locale.split("-")[0]] ?? enUS;
}
