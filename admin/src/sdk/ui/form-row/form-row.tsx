"use client";

import type { ReactNode } from "react";

import { cn } from "../shadcn";

export type FormRowColumns = 1 | 2 | 3;

const columnClasses: Record<FormRowColumns, string> = {
  1: "min-[721px]:grid-cols-1",
  2: "min-[721px]:grid-cols-2",
  3: "min-[721px]:grid-cols-3",
};

export interface IFormRowProps {
  /** Number of columns on a wide screen; always one on a narrow one */
  columns?: FormRowColumns;
  children: ReactNode;
  className?: string;
}

/** Lays out form fields in 1, 2 or 3 columns. */
export function FormRow({ columns = 2, children, className }: IFormRowProps) {
  return (
    <div className={cn("grid grid-cols-1 items-start gap-4", columnClasses[columns], className)}>
      {children}
    </div>
  );
}
