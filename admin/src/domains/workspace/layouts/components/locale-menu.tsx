/**
 * @e2eScope Appearance
 * @e2e UI-lang — Switch the interface language and keep it in the profile
 */
"use client";

import { LuCheck } from "react-icons/lu";
import { useIntl } from "react-intl";
import { ActionMenu, Button, useToast } from "zaytra/admin";
import { useUpdateProfile } from "@/domains/profile/hooks/use-update-profile";
import { LocaleCode } from "@/graphql/types";
import { localeMetadata } from "@/localization/generated/catalog-loaders";
import { resolveLocale } from "@/localization/locale-resolution";

/** Languages with a complete Admin catalog; the profile stores the choice of the user. */
const options = Object.values(localeMetadata).flatMap(({ locale, name }) => {
  const code = Object.values(LocaleCode).find(
    (candidate) => candidate.toLowerCase() === locale.toLowerCase(),
  );
  return code ? [{ code, locale, name }] : [];
});

export function LocaleMenu() {
  const intl = useIntl();
  const toast = useToast();
  const { updateProfile, loading } = useUpdateProfile();
  const current = resolveLocale(intl.locale).locale;

  if (options.length < 2) {
    return null;
  }

  const select = async (locale: LocaleCode) => {
    try {
      const { userErrors } = await updateProfile({ locale });
      toast.userErrors(userErrors);
    } catch (error) {
      console.error("[LocaleMenu] locale update failed", error);
      toast.error("admin.core.common.unexpectedError");
    }
  };

  return (
    <ActionMenu
      align="end"
      items={options.map((option) => ({
        key: option.locale,
        label: option.name,
        extra: option.locale === current ? <LuCheck className="size-4" /> : undefined,
        onClick: () => {
          if (option.locale !== current) {
            void select(option.code);
          }
        },
      }))}
    >
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={loading}
        aria-label={intl.formatMessage({ id: "admin.core.shell.language" })}
        data-testid="shell-locale-menu"
      >
        {current.toUpperCase()}
      </Button>
    </ActionMenu>
  );
}
