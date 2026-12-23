"use client";

import type { ComponentProps, KeyboardEvent, MouseEvent, ReactNode } from "react";

import { EmptyState } from "../empty-state";
import {
  cn,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../shadcn";

const styles = {
  frame: "overflow-hidden rounded-md border border-border bg-card",
  interactive:
    "cursor-pointer outline-none focus-visible:bg-muted/50 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset",
  empty: "py-8 text-center whitespace-normal text-muted-foreground",
};

/** Border around a table that stands on the page on its own. */
export function DataTableFrame({ className, ...props }: ComponentProps<"div">) {
  return <div {...props} className={cn(styles.frame, className)} />;
}

export interface DataTableColumn<Row> {
  key: string;
  label: ReactNode;
  /** Cell content of a row */
  render: (row: Row) => ReactNode;
  /** Class of the header and the cells: width, wrapping */
  className?: string;
  align?: "start" | "end";
  /** Visually hidden header, for action columns */
  hideLabel?: boolean;
}

export interface DataTableProps<Row> {
  columns: readonly DataTableColumn<Row>[];
  rows: readonly Row[];
  rowKey: (row: Row) => string;
  /** Accessible name of the table */
  label?: string;
  /** Opens the row. Interactive elements inside cells keep their own clicks */
  onRowClick?: (row: Row) => void;
  rowTestId?: (row: Row) => string | undefined;
  /** Shown instead of rows when there are none */
  empty?: ReactNode;
  /** Shows placeholder rows until the first page is loaded */
  loading?: boolean;
  /** `false` inside a `Section flush`, which has its own border */
  framed?: boolean;
  className?: string;
  "data-testid"?: string;
}

/** A nested button, link or menu handles its own click and does not open the row. */
function isNestedControl(target: EventTarget, row: HTMLElement): boolean {
  if (!(target instanceof Element) || !row.contains(target)) {
    // Menus and dialogs render in a portal, but React bubbles their events through the row.
    return true;
  }
  const control = target.closest("a, button, input, label, [role='button'], [role='menuitem']");
  return !!control && control !== row;
}

/** Table of records described by columns, with a frame, placeholder rows and an empty state. */
export function DataTable<Row>({
  columns,
  rows,
  rowKey,
  label,
  onRowClick,
  rowTestId,
  empty,
  loading = false,
  framed = true,
  className,
  "data-testid": testId,
}: DataTableProps<Row>) {
  if (framed && empty && !loading && rows.length === 0) {
    return <EmptyState title={empty} className={className} testId={testId} />;
  }

  const cellClass = (column: DataTableColumn<Row>) =>
    cn(column.align === "end" && "text-right", column.className);

  const table = (
    <Table
      aria-label={label}
      aria-busy={loading || undefined}
      data-testid={framed ? undefined : testId}
    >
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          {columns.map((column) => (
            <TableHead key={column.key} scope="col" className={cellClass(column)}>
              {column.hideLabel ? <span className="sr-only">{column.label}</span> : column.label}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {loading && rows.length === 0
          ? [0, 1, 2].map((row) => (
              <TableRow key={row} aria-hidden>
                {columns.map((column) => (
                  <TableCell key={column.key} className={cellClass(column)}>
                    <Skeleton className="h-5 w-full max-w-40" />
                  </TableCell>
                ))}
              </TableRow>
            ))
          : null}
        {rows.map((row) => (
          <TableRow
            key={rowKey(row)}
            data-testid={rowTestId?.(row)}
            className={cn(onRowClick && styles.interactive)}
            {...(onRowClick
              ? {
                  tabIndex: 0,
                  onClick: (event: MouseEvent<HTMLTableRowElement>) => {
                    if (!isNestedControl(event.target, event.currentTarget)) {
                      onRowClick(row);
                    }
                  },
                  onKeyDown: (event: KeyboardEvent<HTMLTableRowElement>) => {
                    if (event.key === "Enter" && event.target === event.currentTarget) {
                      event.preventDefault();
                      onRowClick(row);
                    }
                  },
                }
              : {})}
          >
            {columns.map((column) => (
              <TableCell key={column.key} className={cellClass(column)}>
                {column.render(row)}
              </TableCell>
            ))}
          </TableRow>
        ))}
        {!loading && rows.length === 0 && empty ? (
          <TableRow className="hover:bg-transparent">
            <TableCell colSpan={columns.length} className={styles.empty}>
              {empty}
            </TableCell>
          </TableRow>
        ) : null}
      </TableBody>
    </Table>
  );

  return framed ? (
    <DataTableFrame className={className} data-testid={testId}>
      {table}
    </DataTableFrame>
  ) : (
    table
  );
}
