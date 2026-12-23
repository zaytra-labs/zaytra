import { expect, it } from "vitest";
import { adminRoot, resolveLocalePackages } from "./packages.mjs";
import { validateLocales } from "./validate.mjs";

/** Validates the real packages after a change to their catalogs, as `localization:generate` does. */
function validate(change: (messages: (locale: string, scope: string) => Messages) => void) {
  const locales = resolveLocalePackages();
  change((locale, scope) => locales.get(locale).catalogs.get(scope).messages);
  return () => validateLocales(locales, adminRoot);
}
type Messages = Record<string, string>;

it("SC-lc13: a message with two owners or another parameter type stops the build", () => {
  const id = "admin.media.e2e.amount";
  expect(
    validate((messages) => {
      messages("en", "media")[id] = "Amount";
      messages("en", "core")[id] = "Amount";
    }),
  ).toThrow(id);
  expect(
    validate((messages) => {
      messages("en", "media")[id] = "{value, number}";
      messages("de", "media")[id] = "{value, date}";
    }),
  ).toThrow(`ICU signature mismatch de/${id}`);
  // The German package has no `ops` area, and that alone is not an error.
  expect(resolveLocalePackages().get("de").catalogs.has("ops")).toBe(false);
  expect(
    validate((messages) => {
      messages("en", "media")[id] = "{value, number}";
      messages("de", "media")[id] = "{value, number}";
    }),
  ).not.toThrow();
}, 60_000);
