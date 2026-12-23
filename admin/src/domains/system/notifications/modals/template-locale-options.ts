import { LocaleCode } from "@/graphql/types";

export function templateLocaleOptions(locale: string) {
  const languages = new Intl.DisplayNames(locale, { type: "language", fallback: "none" });
  const collator = new Intl.Collator(locale);
  return Object.values(LocaleCode)
    .map((value) => {
      const name = languages.of(value.replaceAll("_", "-"));
      return { value, label: name ? `${name} (${value})` : value };
    })
    .toSorted((left, right) => collator.compare(left.label, right.label));
}
