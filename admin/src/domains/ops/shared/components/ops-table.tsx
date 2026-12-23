"use client";

import type { ReactNode } from "react";
import { cn, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "zaytra/admin";

export interface OpsTableColumn {
  key: string;
  label: ReactNode;
  className?: string;
  /** Numbers and row actions align to the right; their cells use `text-right`. */
  align?: "right";
  /** Visually hidden header, for action columns. */
  hidden?: boolean;
}

/** A read-only table of API rows inside a `Section` or `DataLayout`. */
export function OpsTable({
  columns,
  children,
  empty,
}: {
  columns: readonly OpsTableColumn[];
  children: ReactNode;
  empty?: ReactNode;
}) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          {columns.map((column) => (
            <TableHead
              key={column.key}
              scope="col"
              className={cn(column.align === "right" && "text-right", column.className)}
            >
              {column.hidden ? <span className="sr-only">{column.label}</span> : column.label}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {children}
        {empty && (
          <TableRow>
            <TableCell colSpan={columns.length} className="py-6 text-center text-muted-foreground">
              {empty}
            </TableCell>
          </TableRow>
        )}
      </TableBody>
    </Table>
  );
}

/** A value with a muted second line; `mono` for keys and identifiers. */
export function CellText({
  title,
  sub,
  mono,
  subMono,
}: {
  title: ReactNode;
  sub?: ReactNode;
  mono?: boolean;
  subMono?: boolean;
}) {
  return (
    <div className="flex min-w-0 flex-col">
      <span className={cn("truncate", mono && "font-mono text-xs leading-5")}>{title}</span>
      {sub && (
        <span className={cn("truncate text-xs text-muted-foreground", subMono && "font-mono")}>
          {sub}
        </span>
      )}
    </div>
  );
}
