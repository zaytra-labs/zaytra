"use client";

import {
  createContext,
  useContext,
  useId,
  useState,
  type HTMLAttributes,
  type ReactNode,
} from "react";
import { LuChevronDown } from "react-icons/lu";
import { useIntl } from "react-intl";

import { cn, Button, Text } from "../shadcn";
import { SkeletonParagraph } from "../controls";

export type SectionTone = "default" | "warning" | "danger";

/**
 * `card` is a bordered container: forms, modals and standalone blocks. `plain` is a heading over
 * the content of a page: record fields, tables and lists of one screen. `group` is a small caption
 * over a group of fields inside a card.
 */
export type SectionVariant = "card" | "plain" | "group";

const SectionVariantContext = createContext<SectionVariant>("card");

/** Default variant of the sections inside a container: a modal is one card, its sections are groups. */
export const SectionVariantProvider = SectionVariantContext.Provider;

const styles = {
  root: "w-full box-border",
  card: "rounded-xl border border-border bg-card shadow-xs",
  warning: "border-warning/40 shadow-none",
  danger: "border-destructive/30 shadow-none",
  header: "flex items-start justify-between gap-3",
  headerCard: "px-6 pt-5",
  headerCardHidden: "pb-5",
  headerCardFlush: "border-b border-b-border px-4 py-3",
  headerWarning: "border-b-warning/40",
  headerDanger: "border-b-destructive/30",
  headerPlain: "pb-3",
  titleBlock: "flex min-h-8 min-w-0 flex-1 items-center gap-2",
  titleContent: "flex min-w-0 flex-initial flex-col gap-1",
  title: "m-0 text-base leading-6 font-medium",
  titlePlain: "text-lg leading-7 font-semibold",
  titleGroup: "text-xs leading-4 tracking-wide text-muted-foreground uppercase",
  titleDanger: "text-destructive-emphasis",
  description: "text-sm",
  bodyCard: "px-6 pt-4 pb-6",
  bodyCardOnly: "p-6",
  bodyFlush: "overflow-hidden rounded-b-xl p-0",
  bodyFlushOnly: "overflow-hidden rounded-xl p-0",
  // The rows of a plain section share one frame, like a table.
  bodyPlainFlush: "overflow-hidden rounded-md border border-border bg-card",
  chevron: "transition-transform duration-200",
  chevronCollapsed: "[transform:rotate(-90deg)]",
};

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
  /** Defaults to the variant of the container, `card` on a page */
  variant?: SectionVariant;
  /** `warning` and `danger` recolor the border; `danger` also recolors the title */
  tone?: SectionTone;
  /** Shows a skeleton instead of the content */
  loading?: boolean;
  /** Rows and tables reach the edges of the card; in a `plain` section they get one frame */
  flush?: boolean;
  /** Hides the divider between the header and the rows of a `flush` card */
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
  variant: variantProp,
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
  const intl = useIntl();
  const defaultVariant = useContext(SectionVariantContext);
  const variant = variantProp ?? defaultVariant;
  const titleId = useId();
  const bodyId = useId();
  const [collapsed, setCollapsed] = useState(collapsible && defaultCollapsed);
  const hidden = collapsible && collapsed;
  const hasHeader = Boolean(title || description || icon || actions || extra);
  const card = variant === "card";

  return (
    <section
      {...rest}
      aria-labelledby={title ? titleId : undefined}
      data-testid={testId ?? (rest as { "data-testid"?: string })["data-testid"]}
      className={cn(
        styles.root,
        card && styles.card,
        card && tone === "warning" && styles.warning,
        card && tone === "danger" && styles.danger,
        className,
      )}
    >
      {hasHeader ? (
        <div
          className={cn(
            styles.header,
            card ? styles.headerCard : styles.headerPlain,
            card && flush && styles.headerCardFlush,
            card && flush && tone === "warning" && styles.headerWarning,
            card && flush && tone === "danger" && styles.headerDanger,
            card && flush && (hidden || headerBorderless) && "border-b-0",
            card && !flush && hidden && styles.headerCardHidden,
          )}
        >
          <div className={cn(styles.titleBlock, variant === "group" && "min-h-0")}>
            {collapsible ? (
              <Button
                variant="ghost"
                size="icon-sm"
                type="button"
                aria-expanded={!hidden}
                aria-controls={bodyId}
                aria-describedby={title ? titleId : undefined}
                aria-label={intl.formatMessage({
                  id: hidden ? "admin.core.section.expand" : "admin.core.section.collapse",
                })}
                onClick={() => setCollapsed((value) => !value)}
              >
                <LuChevronDown className={cn(styles.chevron, hidden && styles.chevronCollapsed)} />
              </Button>
            ) : null}
            {icon}
            <div className={styles.titleContent}>
              {title ? (
                <Text
                  strong
                  role="heading"
                  aria-level={headingLevel}
                  id={titleId}
                  className={cn(
                    styles.title,
                    variant === "plain" && styles.titlePlain,
                    variant === "group" && styles.titleGroup,
                    tone === "danger" && styles.titleDanger,
                  )}
                >
                  {title}
                </Text>
              ) : null}
              {description ? (
                <Text tone="secondary" className={styles.description}>
                  {description}
                </Text>
              ) : null}
            </div>
            {extra}
          </div>
          {actions ? <div className="flex flex-none items-center gap-2">{actions}</div> : null}
        </div>
      ) : null}
      {/* The body is not unmounted when collapsed: the children's local state is preserved. */}
      <div
        id={bodyId}
        hidden={hidden}
        className={cn(
          card && !flush && (hasHeader ? styles.bodyCard : styles.bodyCardOnly),
          card && flush && (hasHeader ? styles.bodyFlush : styles.bodyFlushOnly),
          !card && flush && styles.bodyPlainFlush,
          flush && loading && "p-4",
          bodyClassName,
        )}
      >
        {loading ? (
          <SkeletonParagraph
            rows={3}
            data-testid={testId ? `${testId}-loading` : "section-loading"}
          />
        ) : (
          children
        )}
      </div>
    </section>
  );
}
