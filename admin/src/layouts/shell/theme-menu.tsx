/**
 * @e2eScope Appearance
 * @e2e UI-thme — Keep the chosen theme of this browser after a reload
 */
"use client";

import { LuCheck, LuMoon, LuSun, LuSunMoon } from "react-icons/lu";
import { useIntl } from "react-intl";
import { ActionMenu, Button, type ActionMenuItem } from "zaytra/admin";
import { useThemeContext } from "@/ui-kit/theme";

const options = [
  { key: "light", labelId: "admin.core.app.projectMenu.light", icon: <LuSun /> },
  { key: "dark", labelId: "admin.core.app.projectMenu.dark", icon: <LuMoon /> },
  { key: "auto", labelId: "admin.core.app.projectMenu.auto", icon: <LuSunMoon /> },
] as const;

/** Menu items that choose the theme of this browser: light, dark or the system one. */
export function useThemeItems(): ActionMenuItem[] {
  const intl = useIntl();
  const { themePreference, setThemePreference } = useThemeContext();
  return options.map((option) => ({
    key: `theme-${option.key}`,
    icon: option.icon,
    label: intl.formatMessage({ id: option.labelId }),
    extra: themePreference === option.key ? <LuCheck className="size-4" /> : undefined,
    onClick: () => setThemePreference(option.key),
  }));
}

export function ThemeMenu() {
  const intl = useIntl();
  const { isDark } = useThemeContext();

  return (
    <ActionMenu align="end" items={useThemeItems()}>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={intl.formatMessage({ id: "admin.core.app.projectMenu.theme" })}
        data-testid="shell-theme-menu"
      >
        {isDark ? <LuMoon /> : <LuSun />}
      </Button>
    </ActionMenu>
  );
}
