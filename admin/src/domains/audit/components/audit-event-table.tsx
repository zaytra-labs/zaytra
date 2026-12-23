"use client";

import { Fragment, useId, useState, type MouseEvent } from "react";
import { LuChevronRight } from "react-icons/lu";
import { FormattedMessage } from "react-intl";
import {
  Badge,
  cn,
  DataTableFrame,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "zaytra/admin";
import type { AuditTimelineEntry } from "../graphql";
import { AuditEventDetails } from "./audit-event-details";
import { AuditEventTime } from "./audit-event-time";
import { useAuditEvent } from "./use-audit-event";

const styles = {
  // Fixed widths keep the columns of consecutive days aligned.
  table: "min-w-180 table-fixed",
  toggle:
    "flex max-w-full cursor-pointer items-center gap-2 rounded-sm text-left font-medium outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
  chevron: "size-4 flex-none text-muted-foreground transition-transform duration-200",
  title: "inline-block truncate first-letter:uppercase",
  action: "inline-block first-letter:uppercase",
};

const columns = [
  { id: "admin.system.auditTable.event", className: "w-[34%]" },
  { id: "admin.system.auditTable.action", className: "w-[14%]" },
  { id: "admin.system.auditTable.actor", className: "w-[20%]" },
  { id: "admin.system.auditTable.entity", className: "w-[20%]" },
  { id: "admin.system.auditTable.time", className: "w-[12%]" },
];

/** Events of one day; a row opens the recorded details below itself. */
export function AuditEventTable({
  entries,
  labelledBy,
}: {
  entries: readonly AuditTimelineEntry[];
  labelledBy: string;
}) {
  return (
    <DataTableFrame>
      <Table className={styles.table} aria-labelledby={labelledBy}>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            {columns.map((column) => (
              <TableHead key={column.id} scope="col" className={column.className}>
                <FormattedMessage id={column.id} />
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {entries.map((entry) => (
            <AuditEventRow key={entry.id} entry={entry} />
          ))}
        </TableBody>
      </Table>
    </DataTableFrame>
  );
}

function AuditEventRow({ entry }: { entry: AuditTimelineEntry }) {
  const detailsId = useId();
  const [open, setOpen] = useState(false);
  const { summary, action, actor, entity, timestamp } = useAuditEvent()(entry);

  return (
    <Fragment>
      <TableRow
        className="cursor-pointer"
        data-audit-action={entry.action}
        data-audit-command={entry.command}
        data-audit-entity-id={entry.aggregate.id}
        data-audit-entity-type={entry.aggregate.type}
        data-testid="audit-event-card"
        onClick={(event: MouseEvent<HTMLTableRowElement>) => {
          // The button of the first cell handles its own click.
          if (!(event.target instanceof Element && event.target.closest("button"))) {
            setOpen((value) => !value);
          }
        }}
      >
        <TableCell>
          <button
            type="button"
            className={styles.toggle}
            aria-expanded={open}
            aria-controls={open ? detailsId : undefined}
            data-testid="audit-event-summary"
            onClick={() => setOpen((value) => !value)}
          >
            <LuChevronRight aria-hidden className={cn(styles.chevron, open && "rotate-90")} />
            <span className={styles.title} data-testid="audit-event-title">
              {summary}
            </span>
          </button>
        </TableCell>
        <TableCell>
          <Badge variant="outline">
            <span className={styles.action}>{action}</span>
          </Badge>
        </TableCell>
        <TableCell className="truncate" data-testid="audit-event-actor">
          {actor}
        </TableCell>
        <TableCell className="truncate">{entity}</TableCell>
        <TableCell>
          <AuditEventTime timestamp={timestamp} timeOnly />
        </TableCell>
      </TableRow>
      {open ? (
        <TableRow id={detailsId} className="hover:bg-transparent" data-testid="audit-event-details">
          <TableCell colSpan={columns.length} className="bg-muted/50 p-4 whitespace-normal">
            <AuditEventDetails entry={entry} />
          </TableCell>
        </TableRow>
      ) : null}
    </Fragment>
  );
}
