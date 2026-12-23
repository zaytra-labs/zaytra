"use client";

import { useIntl } from "react-intl";
import { RecordFields, Text } from "zaytra/admin";
import type { AuditTimelineEntry, AuditTimelineValue } from "../graphql";
import { humanize } from "./use-audit-event";

const styles = {
  root: "max-h-120 overflow-auto wrap-anywhere whitespace-normal",
  code: "font-mono text-xs",
  operations: "flex flex-col gap-3",
  changes: "m-0 flex list-none flex-col gap-1 p-0",
};

/** Everything recorded about one event: the command, its source, the changes and the times. */
export function AuditEventDetails({ entry }: { entry: AuditTimelineEntry }) {
  const intl = useIntl();
  const label = (id: string) => intl.formatMessage({ id: `admin.system.audit.${id}` });
  const value = (item?: AuditTimelineValue | null) => {
    if (!item) {
      return "—";
    }
    if (item.state === "VISIBLE") {
      return JSON.stringify(item.value);
    }
    return label(item.state === "MASKED" ? "masked" : "omitted");
  };

  return (
    <div className={styles.root} data-testid="audit-changes">
      <RecordFields
        items={[
          {
            label: label("commands"),
            value: (
              <span className={styles.code}>
                {entry.command} · {entry.commandId} / {entry.groupId}
              </span>
            ),
          },
          {
            label: label("targetId"),
            value: <span className={styles.code}>{entry.aggregate.id}</span>,
          },
          {
            label: label("actorId"),
            value: <span className={styles.code}>{entry.actor.id ?? entry.actor.type}</span>,
          },
          {
            label: label("sourceService"),
            value: `${entry.source.service} · ${entry.eventType}`,
          },
          {
            label: label("correlationId"),
            value: <span className={styles.code}>{entry.source.correlationId ?? "—"}</span>,
          },
          {
            label: label("changes"),
            value: entry.operations.length ? (
              <div className={styles.operations}>
                {entry.operations.map((operation) => (
                  <section key={operation.position}>
                    <Text strong>
                      #{operation.position} {humanize(operation.type)} {operation.target?.id}
                    </Text>
                    <ul className={styles.changes}>
                      {operation.changes.map((change, index) => (
                        <li key={index}>
                          <code className={styles.code}>{change.path}</code> · {change.kind}{" "}
                          {change.before || change.after ? (
                            <span>
                              {value(change.before)} → {value(change.after)}
                            </span>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
            ) : (
              "—"
            ),
          },
          {
            label: label("timesLabel"),
            value: intl.formatMessage(
              { id: "admin.system.audit.times" },
              {
                applied: entry.applications[0]?.appliedAt ?? "—",
                published: entry.occurredAt,
                recorded: entry.recordedAt,
              },
            ),
          },
        ]}
      />
    </div>
  );
}
