"use client";

import { IntlScopeBoundary } from "@/localization/scope-boundary";
import { Layout } from "antd";
import { Sidebar } from "@/layouts/app/components/sidebar/sidebar";
import { createStyles, ThemeProvider } from "antd-style";
import { ReactNode } from "react";
import { AuthGuard, ProfileCompletionGuard } from "@/domains/auth";
import { useThemeContext } from "@/ui-kit/theme/theme-context";
import { ProjectProvider } from "./project-provider";

const CONTENT_BACKGROUND_LIGHT = "#f8f8f8";
const CONTENT_BACKGROUND_DARK = "#101010";

const useStyles = createStyles(({ token }) => ({
  layout: {
    minHeight: "100vh",
    background: token.colorBgContainer,
    "& .ant-layout-sider-trigger": {
      display: "none",
    },

    "& .ant-menu-submenu": {
      "--ant-menu-item-margin-block": "0px",
    },
  },
  content: {
    position: "relative",
    boxSizing: "border-box",
    minWidth: 0,
    minHeight: "100vh",
  },
}));

interface AppLayoutProps {
  children?: ReactNode;
}

interface AppContentProps {
  children?: ReactNode;
  background: string;
}

const AppContent = ({ children, background }: AppContentProps) => {
  const { styles, cx } = useStyles();

  return (
    <ThemeProvider theme={{ token: { colorBgLayout: background } }}>
      <Layout className={cx(styles.content)} style={{ background }}>
        {children}
      </Layout>
    </ThemeProvider>
  );
};

export const AppLayout = ({ children }: AppLayoutProps) => {
  const { styles, cx } = useStyles();
  const { isDark } = useThemeContext();
  const contentBackground = isDark ? CONTENT_BACKGROUND_DARK : CONTENT_BACKGROUND_LIGHT;

  return (
    <IntlScopeBoundary scopes={["workspace", "auth", "apps"]}>
      <AuthGuard>
        <ProfileCompletionGuard>
          <ProjectProvider>
            <Layout className={cx(styles.layout)} hasSider>
              <Sidebar />
              <AppContent background={contentBackground}>{children}</AppContent>
            </Layout>
          </ProjectProvider>
        </ProfileCompletionGuard>
      </AuthGuard>
    </IntlScopeBoundary>
  );
};
