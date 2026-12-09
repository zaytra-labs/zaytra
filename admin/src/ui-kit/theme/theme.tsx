"use client";

import { GlobalStyle } from "@/ui-kit/theme/global-style";
import { App, ConfigProvider, theme as antTheme } from "antd";
import { ThemeProvider } from "antd-style";
import { useIntl } from "react-intl";
import { IconContext } from "react-icons";
import { getAntdLocale } from "@/localization/antd-locale";
import { resolveLocale } from "@/localization/locale-resolution";
import { AntdRegistry } from "@/ui-kit/theme/antd-registry";
import { ThemeContextProvider, useThemeContext } from "./theme-context";
import { ratingStarColor } from "./rating";
import { useAdminRuntimeConfig } from "@/runtime-config/provider";

const DEFAULT_FONT_FAMILY =
  'var(--font-ubuntu), -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

const ThemeInner = ({ children }: { children: React.ReactNode }) => {
  const { isDark } = useThemeContext();
  const { locale } = useIntl();
  const { direction } = resolveLocale(locale);
  // Client brand tokens from `admin.branding.theme`; without them the theme stays standard.
  const brand = useAdminRuntimeConfig().branding.theme;

  return (
    <ThemeProvider
      appearance={isDark ? "dark" : "light"}
      theme={{
        cssVar: { prefix: "ant" },
        hashed: false,
        zeroRuntime: true,
        algorithm: isDark ? antTheme.darkAlgorithm : antTheme.defaultAlgorithm,
        token: {
          fontFamily: brand.fontFamily ?? DEFAULT_FONT_FAMILY,
          ...(brand.colorPrimary ? { colorPrimary: brand.colorPrimary } : {}),
          ...(brand.borderRadius !== undefined ? { borderRadius: brand.borderRadius } : {}),
        },
        components: {
          Switch: {
            // Small geometry by default, including the loading indicator.
            fontSize: 9,
            trackHeight: 16,
            trackMinWidth: 28,
            handleSize: 12,
            innerMinMargin: 6,
            innerMaxMargin: 18,
          },
          Rate: {
            marginXS: 4,
            starColor: ratingStarColor,
          },
          Button: {
            primaryShadow: "none",
          },
          Table: {
            padding: 8,
            headerBg: "var(--ant-color-bg-container)",
            rowHoverBg: "var(--ant-color-bg-layout)",
            rowSelectedBg: "var(--ant-color-fill-tertiary)",
            rowSelectedHoverBg: "var(--ant-color-fill-tertiary)",
          },
          Layout: {
            bodyBg: "transparent",
          },
          Menu: {
            itemColor: "var(--ant-color-text-secondary)",
            itemActiveBg: "var(--ant-color-fill-secondary)",
            itemHoverBg: "var(--ant-color-fill-tertiary)",
            itemSelectedBg: "var(--ant-color-fill-secondary)",
            itemSelectedColor: "var(--ant-color-text)",
            // @ts-expect-error custom value
            itemBorderRadius: "var(--ant-border-radius)",
          },
          Badge: {
            fontSize: 12,
            colorBgBase: "var(--ant-color-text)",
          },
          Select: {
            activeOutlineColor: "var(--ant-color-fill)",
            optionSelectedFontWeight: 400,
            optionActiveBg: "var(--ant-color-fill-tertiary)",
            optionSelectedBg: "var(--ant-color-fill-tertiary)",
            optionSelectedColor: "var(--ant-color-text)",
          },
          DatePicker: {
            cellActiveWithRangeBg: "var(--ant-color-fill-secondary)",
            colorPrimary: "var(--ant-color-text)",
            colorPrimaryBg: "var(--ant-color-fill-tertiary)",
          },
          Dropdown: {
            controlItemBgActive: "var(--ant-color-fill-tertiary)",
            controlItemBgActiveHover: "var(--ant-color-fill-secondary)",
          },
        },
      }}
    >
      <ConfigProvider
        locale={getAntdLocale(locale)}
        direction={direction}
        warning={{ strict: false }}
      >
        <IconContext.Provider value={{ className: "anticon" }}>
          <App>
            <GlobalStyle />
            {children}
          </App>
        </IconContext.Provider>
      </ConfigProvider>
    </ThemeProvider>
  );
};

export const Theme = ({ children }: { children: React.ReactNode }) => {
  return (
    <AntdRegistry>
      <ThemeContextProvider>
        <ThemeInner>{children}</ThemeInner>
      </ThemeContextProvider>
    </AntdRegistry>
  );
};
