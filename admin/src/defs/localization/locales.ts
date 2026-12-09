import { LocaleCode } from "@/graphql/types";

const languageNames = new Intl.DisplayNames(["en"], { type: "language" });

export const allowedLocales = Object.values(LocaleCode);

export const shopLocales = allowedLocales.map((value) => ({
  value,
  name: languageNames.of(value.replace("_", "-")) ?? value,
}));

export const shopLocalesRecord = shopLocales.reduce(
  (acc, locale) => {
    acc[locale.value] = locale;
    return acc;
  },
  {} as Record<string, { value: LocaleCode; name: string }>,
);
