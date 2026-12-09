"use client";

import { createStyles } from "antd-style";
import type { ReactNode } from "react";

export type FormRowColumns = 1 | 2 | 3;

const useStyles = createStyles(({ css, token }, columns: FormRowColumns) => ({
  row: css`
    display: grid;
    grid-template-columns: repeat(${columns}, minmax(0, 1fr));
    gap: ${token.margin}px;
    align-items: start;

    .ant-form-item {
      margin-bottom: 0;
    }

    @media (max-width: 720px) {
      grid-template-columns: minmax(0, 1fr);
    }
  `,
}));

export interface IFormRowProps {
  /** Number of columns on a wide screen; always one on a narrow one */
  columns?: FormRowColumns;
  children: ReactNode;
  className?: string;
}

/** Lays out form fields in 1, 2 or 3 columns. */
export function FormRow({ columns = 2, children, className }: IFormRowProps) {
  const { styles, cx } = useStyles(columns);
  return <div className={cx(styles.row, className)}>{children}</div>;
}
