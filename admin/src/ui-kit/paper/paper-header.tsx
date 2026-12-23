import { ReactNode } from "react";

import { cn, Text } from "zaytra/admin";

const styles = {
  title: "text-base",
  header: "mb-4 pb-3 border-b border-b-border",
  contained: "min-h-12.5 mb-0 py-0 px-4",
  extra: "flex-1",
};

interface IPaperHeaderProps {
  /** Title for the header (string or ReactNode) */
  title?: ReactNode;
  /** Additional content to display after the title */
  extra?: ReactNode;
  /** Custom actions on the right side (dropdown, buttons, etc.) */
  actions?: ReactNode;
  /** Whether to show bottom border (default: true) */
  bordered?: boolean;
  /** Header placed inside a Paper without its own padding */
  contained?: boolean;
  /** Custom class name */
  className?: string;
  /** Optional icon shown before string titles */
  icon?: ReactNode;
}

export const PaperHeader = ({
  icon,
  title,
  extra,
  actions,
  bordered = true,
  contained = false,
  className,
}: IPaperHeaderProps) => {
  const renderTitle = () => {
    if (!title) {
      return null;
    }
    if (typeof title === "string") {
      return (
        <>
          {icon}
          <Text strong className={styles.title}>
            {title}
          </Text>
        </>
      );
    }
    return title;
  };

  return (
    <div
      className={cn(
        "flex items-center justify-between",
        bordered && styles.header,
        contained && styles.contained,
        className,
      )}
    >
      <div className="flex gap-3 items-center" style={{ flex: 1 }}>
        {renderTitle()}
        {extra && <div className={styles.extra}>{extra}</div>}
      </div>
      {actions}
    </div>
  );
};

export type { IPaperHeaderProps };
