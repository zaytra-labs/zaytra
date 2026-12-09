import { localeMetadata } from "./generated/catalog-loaders";

export interface LocaleMetadata {
  locale: string;
  name: string;
  direction: "ltr" | "rtl";
  scopes: readonly string[];
}

export function resolveLocale(locale: string): LocaleMetadata {
  const available: Record<string, LocaleMetadata> = localeMetadata;
  let canonical: string;
  try {
    canonical = Intl.getCanonicalLocales(locale)[0] ?? "en";
  } catch {
    return available.en;
  }
  while (canonical) {
    if (available[canonical]) {
      return available[canonical];
    }
    canonical = canonical.includes("-") ? canonical.slice(0, canonical.lastIndexOf("-")) : "";
  }
  return available.en;
}
