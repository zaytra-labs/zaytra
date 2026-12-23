"use client";

import { useMemo } from "react";
import { themeQuartz, colorSchemeDark, colorSchemeLight } from "ag-grid-community";
import { useThemeContext } from "@/ui-kit/theme";

/** Grid in the look of `DataTable`: the colors, radius and font of the Admin theme. */
export const useAgGridTheme = () => {
  const { isDark } = useThemeContext();

  const theme = useMemo(() => {
    return themeQuartz.withPart(isDark ? colorSchemeDark : colorSchemeLight).withParams({
      accentColor: "var(--primary)",
      backgroundColor: "var(--card)",
      borderColor: "var(--border)",
      cellHorizontalPadding: 12,
      checkboxCheckedShapeColor: "var(--primary-foreground)",
      checkboxUncheckedBorderColor: "var(--ring)",
      fontFamily: "inherit",
      fontSize: 14,
      foregroundColor: "var(--foreground)",
      headerBackgroundColor: "var(--card)",
      headerColumnResizeHandleColor: "transparent",
      headerFontWeight: 500,
      headerHeight: 40,
      headerTextColor: "var(--foreground)",
      oddRowBackgroundColor: "var(--card)",
      pinnedColumnBorder: false,
      rowHoverColor: "color-mix(in oklab, var(--muted) 50%, transparent)",
      selectedRowBackgroundColor: "var(--muted)",
      wrapperBorderRadius: "calc(var(--radius) - 2px)",
    });
  }, [isDark]);

  return theme;
};
