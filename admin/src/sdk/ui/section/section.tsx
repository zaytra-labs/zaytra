"use client";

import { useId, useState, type HTMLAttributes, type ReactNode } from "react";
import { Button, Flex, Skeleton, Typography } from "antd";
import { createStyles } from "antd-style";
import { LuChevronDown } from "react-icons/lu";
import { useIntl } from "react-intl";

export type SectionTone = "default" | "warning" | "danger";

const useStyles = createStyles(({ token }) => ({
  root: {
    width: "100%",
    boxSizing: "border-box",
    borderRadius: token.borderRadiusLG,
    backgroundColor: token.colorBgContainer,
    boxShadow: token.boxShadowTertiary,
    border: `1px solid ${token.colorBorderSecondary}`,
  },
  warning: {
    borderColor: token.colorWarningBorder,
    boxShadow: "none",
  },
  danger: {
    borderColor: token.colorErrorBorder,
    boxShadow: "none",
  },
  header: {
    minHeight: 50,
    paddingBlock: 0,
    paddingInline: token.padding,
    borderBottom: `1px solid ${token.colorBorderSecondary}`,
  },
  headerWithDescription: {
    paddingBlock: token.paddingSM,
  },
  headerCollapsed: {
    borderBottom: "none",
  },
  headerWarning: {
    borderBottomColor: token.colorWarningBorder,
  },
  headerDanger: {
    borderBottomColor: token.colorErrorBorder,
  },
  titleBlock: {
    flex: 1,
    minWidth: 0,
  },
  titleContent: {
    flex: "0 1 auto",
    minWidth: 0,
  },
  title: {
    margin: 0,
    fontSize: token.fontSizeLG,
    lineHeight: token.lineHeightLG,
  },
  titleDanger: {
    color: token.colorError,
  },
  description: {
    fontSize: token.fontSizeSM,
  },
  body: {
    padding: token.padding,
  },
  bodyFlush: {
    padding: 0,
  },
  chevron: {
    transition: `transform ${token.motionDurationMid}`,
  },
  chevronCollapsed: {
    transform: "rotate(-90deg)",
  },
}));

export interface SectionProps extends Omit<HTMLAttributes<HTMLElement>, "title"> {
  /** Section title; without a title the header is not rendered */
  title?: ReactNode;
  /** Explanation below the title */
  description?: ReactNode;
  /** Icon before the title */
  icon?: ReactNode;
  /** Additional content in the header right after the title (tags, counters) */
  extra?: ReactNode;
  /** Actions on the right of the header: buttons, menus */
  actions?: ReactNode;
  /** The section can be collapsed by clicking the header */
  collapsible?: boolean;
  /** Initial state for `collapsible` */
  defaultCollapsed?: boolean;
  /** `warning` and `danger` recolor the border; `danger` also recolors the title */
  tone?: SectionTone;
  /** Shows a skeleton instead of the content */
  loading?: boolean;
  /** Removes body padding (grids, lists with their own rows) */
  flush?: boolean;
  /** Hides the divider between the header and the body */
  headerBorderless?: boolean;
  /** Level of the accessible heading, 5 by default */
  headingLevel?: 1 | 2 | 3 | 4 | 5;
  /** Class for the section body */
  bodyClassName?: string;
  testId?: string;
}

/**
 * Container section with a title and actions. Replaces the `Paper` + `PaperHeader` pair:
 * renders a `<section>` with a title that becomes the accessible name of the region.
 */
export function Section({
  title,
  description,
  icon,
  extra,
  actions,
  collapsible = false,
  defaultCollapsed = false,
  tone = "default",
  loading = false,
  flush = false,
  headerBorderless = false,
  headingLevel = 5,
  className,
  bodyClassName,
  testId,
  children,
  ...rest
}: SectionProps) {
  const { styles, cx } = useStyles();
  const intl = useIntl();
  const titleId = useId();
  const bodyId = useId();
  const [collapsed, setCollapsed] = useState(collapsible && defaultCollapsed);
  const hidden = collapsible && collapsed;
  const hasHeader = Boolean(title || description || icon || actions || extra);

  return (
    <section
      {...rest}
      aria-labelledby={title ? titleId : undefined}
      data-testid={testId ?? (rest as { "data-testid"?: string })["data-testid"]}
      className={cx(
        styles.root,
        tone === "warning" && styles.warning,
        tone === "danger" && styles.danger,
        className,
      )}
    >
      {hasHeader ? (
        <Flex
          align="center"
          justify="space-between"
          gap={12}
          className={cx(
            styles.header,
            Boolean(description) && styles.headerWithDescription,
            (hidden || headerBorderless) && styles.headerCollapsed,
            tone === "warning" && styles.headerWarning,
            tone === "danger" && styles.headerDanger,
          )}
        >
          <Flex align="center" gap={8} className={styles.titleBlock}>
            {collapsible ? (
              <Button
                type="text"
                size="small"
                aria-expanded={!hidden}
                aria-controls={bodyId}
                aria-describedby={title ? titleId : undefined}
                aria-label={intl.formatMessage({
                  id: hidden ? "admin.core.section.expand" : "admin.core.section.collapse",
                })}
                onClick={() => setCollapsed((value) => !value)}
                icon={
                  <LuChevronDown
                    className={cx(styles.chevron, hidden && styles.chevronCollapsed)}
                  />
                }
              />
            ) : null}
            {icon}
            <Flex vertical className={styles.titleContent}>
              {title ? (
                <Typography.Text
                  strong
                  role="heading"
                  aria-level={headingLevel}
                  id={titleId}
                  className={cx(styles.title, tone === "danger" && styles.titleDanger)}
                >
                  {title}
                </Typography.Text>
              ) : null}
              {description ? (
                <Typography.Text type="secondary" className={styles.description}>
                  {description}
                </Typography.Text>
              ) : null}
            </Flex>
            {extra}
          </Flex>
          {actions}
        </Flex>
      ) : null}
      {/* The body is not unmounted when collapsed: the children's local state is preserved. */}
      <div
        id={bodyId}
        hidden={hidden}
        className={cx(styles.body, flush && styles.bodyFlush, bodyClassName)}
      >
        {loading ? (
          <Skeleton
            active
            paragraph={{ rows: 3 }}
            data-testid={testId ? `${testId}-loading` : "section-loading"}
          />
        ) : (
          children
        )}
      </div>
    </section>
  );
}
