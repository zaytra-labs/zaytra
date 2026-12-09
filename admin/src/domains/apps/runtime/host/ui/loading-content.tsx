"use client";

import { Flex, Skeleton, Spin } from "antd";
import { createStyles } from "antd-style";
import { Section } from "zaytra/admin";
import { useIntl } from "react-intl";

const useStyles = createStyles(({ token }) => ({
  loading: {
    flex: 1,
    minHeight: 360,
    position: "relative",
  },
  skeletons: {
    display: "flex",
    flexDirection: "column",
    gap: token.padding,
  },
  indicator: {
    inset: 0,
    pointerEvents: "none",
    position: "absolute",
  },
}));

export function ExtensionLoadingContent() {
  const adminIntl = useIntl();
  const { styles } = useStyles();

  return (
    <div className={styles.loading}>
      <div aria-hidden className={styles.skeletons}>
        <Section>
          <Skeleton active paragraph={{ rows: 2 }} />
        </Section>
        <Section>
          <Skeleton active paragraph={{ rows: 4 }} />
        </Section>
        <Section>
          <Skeleton active paragraph={{ rows: 3 }} />
        </Section>
      </div>
      <Flex
        align="center"
        aria-label={adminIntl.formatMessage({
          id: "admin.apps.sdk.ui.adminAppLoadingContent.loadingAppPage",
        })}
        className={styles.indicator}
        justify="center"
        role="status"
      >
        <Spin size="small" />
      </Flex>
    </div>
  );
}
