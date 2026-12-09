"use client";

import type { CSSProperties, ReactNode } from "react";
import { createStyles, cx } from "antd-style";

const useStyles = createStyles(({ token }) => ({
  root: {
    "&&": {
      display: "inline",
      color: token.colorText,
      fontSize: token.fontSize,
      fontWeight: 500,
      lineHeight: token.lineHeight,
    },
  },
  standalone: {
    "&&": {
      display: "block",
    },
  },
  requiredMark: {
    marginInlineStart: 2,
    color: token.colorError,
  },
}));

export interface FieldLabelContentProps {
  children: ReactNode;
  className?: string;
  required?: boolean;
  style?: CSSProperties;
}

export function FieldLabelContent({
  children,
  className,
  required = false,
  style,
}: FieldLabelContentProps) {
  const { styles } = useStyles();
  return (
    <span className={cx(styles.root, className)} style={style}>
      <span>{children}</span>
      {required ? (
        <span aria-hidden="true" className={styles.requiredMark}>
          *
        </span>
      ) : null}
    </span>
  );
}

export interface FieldLabelProps extends FieldLabelContentProps {
  htmlFor: string;
}

export function FieldLabel({ htmlFor, ...props }: FieldLabelProps) {
  const { styles } = useStyles();
  const { children, className, required, style } = props;

  return (
    <label
      className={cx(styles.root, styles.standalone, className)}
      htmlFor={htmlFor}
      style={style}
    >
      <span>{children}</span>
      {required ? (
        <span aria-hidden="true" className={styles.requiredMark}>
          *
        </span>
      ) : null}
    </label>
  );
}
