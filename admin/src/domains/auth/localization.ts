import {
  defaultLocalization,
  type Localization,
  type LocalizationOverrides,
} from "@zaytra/auth/react";

/** Catalog prefix of the `@zaytra/auth` strings in the Admin `auth` scope. */
export const AUTH_UI_PREFIX = "admin.auth.ui.";

type TextKey = Exclude<keyof Localization, "errors">;

/**
 * The `@zaytra/auth` strings in the active Admin locale. The catalogs hold the same
 * `{placeholder}` templates as the library, keyed `admin.auth.ui.<key>` and
 * `admin.auth.ui.errors.<CODE>`; a missing entry keeps the library default.
 */
export function authLocalization(
  messages: Readonly<Record<string, unknown>>,
): LocalizationOverrides {
  const text = (key: string) => {
    const value = messages[AUTH_UI_PREFIX + key];
    return typeof value === "string" ? value : undefined;
  };
  const overrides: Partial<Record<TextKey, string>> = {};
  for (const key of Object.keys(defaultLocalization) as (keyof Localization)[]) {
    if (key !== "errors") {
      const value = text(key);
      if (value !== undefined) {
        overrides[key] = value;
      }
    }
  }
  const errors: Partial<Localization["errors"]> = {};
  for (const code of Object.keys(defaultLocalization.errors) as (keyof Localization["errors"])[]) {
    const value = text("errors." + code);
    if (value !== undefined) {
      errors[code] = value;
    }
  }
  return { ...overrides, errors };
}
