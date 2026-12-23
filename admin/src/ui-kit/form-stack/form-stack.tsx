"use client";

import type { HTMLAttributes } from "react";
import { cn } from "zaytra/admin";

const styles = {
  stack:
    "gap-4 [&>[data-slot=paragraph]]:my-0 [&>[data-slot=separator]]:my-0 [&>[data-slot=text]]:my-0 [&>p]:my-0",
};

export type FormStackProps = HTMLAttributes<HTMLDivElement>;

/** The container sets the form spacing, including field groups, hints and nested rows. */
export function FormStack({ className, ...props }: FormStackProps) {
  return <div className={cn("flex flex-col", styles.stack, className)} {...props} />;
}
