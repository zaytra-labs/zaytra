"use client";

import type { CSSProperties, ReactNode } from "react";

import { cn } from "../shadcn";

const styles = {
  root: "[&&]:inline [&&]:text-foreground [&&]:text-sm [&&]:font-medium [&&]:leading-[1.5714285714285714]",
  standalone: "[&&]:block",
  requiredMark: "ms-1",
};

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
  return (
    <span className={cn(styles.root, className)} style={style}>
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
  const { children, className, required, style } = props;

  return (
    <label
      className={cn(styles.root, styles.standalone, className)}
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
