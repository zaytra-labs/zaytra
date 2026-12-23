"use client";

import { useEffect } from "react";
import { useIntl } from "react-intl";
import { ConfirmProvider, Toaster, TooltipProvider } from "zaytra/admin";
import { resolveLocale } from "@/localization/locale-resolution";
import { useAdminRuntimeConfig } from "@/runtime-config/provider";
import { ThemeContextProvider, useThemeContext } from "./theme-context";

type BrandTheme = ReturnType<typeof useAdminRuntimeConfig>["branding"]["theme"];

/**
 * Client brand tokens from `admin.branding.theme` on top of the shadcn/ui "neutral" theme. The
 * `border_radius` value is the radius of regular controls (`rounded-md`); the theme `--radius` is the
 * large one, so it is 2px bigger.
 */
function brandVariables(brand: BrandTheme): string {
  const variables: string[] = [];
  if (brand.colorPrimary) {
    variables.push(
      `--primary: ${brand.colorPrimary}`,
      "--primary-foreground: oklch(0.985 0 0)",
      `--sidebar-primary: ${brand.colorPrimary}`,
      "--sidebar-primary-foreground: oklch(0.985 0 0)",
    );
  }
  if (brand.borderRadius !== undefined) {
    variables.push(`--radius: ${brand.borderRadius + 2}px`);
  }
  if (brand.fontFamily) {
    variables.push(`--font-family-base: ${brand.fontFamily}`);
  }
  return variables.length ? `:root, .dark { ${variables.join("; ")}; }` : "";
}

const ThemeInner = ({ children }: { children: React.ReactNode }) => {
  const { isDark } = useThemeContext();
  const { locale } = useIntl();
  const { direction } = resolveLocale(locale);
  const brand = useAdminRuntimeConfig().branding.theme;
  const brandCss = brandVariables(brand);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("dark", isDark);
    root.style.colorScheme = isDark ? "dark" : "light";
    root.dir = direction;
  }, [isDark, direction]);

  return (
    <>
      {brandCss ? <style data-zaytra-brand>{brandCss}</style> : null}
      <TooltipProvider delayDuration={300}>
        <ConfirmProvider>{children}</ConfirmProvider>
        <Toaster theme={isDark ? "dark" : "light"} dir={direction} />
      </TooltipProvider>
    </>
  );
};

export const Theme = ({ children }: { children: React.ReactNode }) => {
  return (
    <ThemeContextProvider>
      <ThemeInner>{children}</ThemeInner>
    </ThemeContextProvider>
  );
};
