"use client";

import type { ReactNode } from "react";
import { CopyableChip } from "@/ui-kit/copyable-chip";
import { Section, Text, cn } from "zaytra/admin";

export interface ITechnicalMetadataItem {
  key: string;
  label: ReactNode;
  /** Identifier: rendered as a copyable mono badge. An empty value is replaced with `empty`. */
  id?: string | null;
  /** An arbitrary value, if it is not an identifier */
  value?: ReactNode;
  /** Text when there is no value ("—" by default) */
  empty?: ReactNode;
}

export interface ITechnicalMetadataSection {
  key: string;
  title: ReactNode;
  items: ITechnicalMetadataItem[];
  /** Raw JSON below the table (source metadata) */
  json?: { label: ReactNode; value: unknown } | null;
}

export interface ITechnicalMetadataProps {
  sections: ITechnicalMetadataSection[];
}

const styles = {
  list: "m-0 flex flex-col gap-4",
  row: "flex items-baseline text-sm leading-[1.5715]",
  label: "shrink-0 text-muted-foreground after:ms-0.5 after:me-2 after:content-[':']",
  value: "m-0 min-w-0 flex-1 wrap-break-word",
  json: "mt-4",
  pre: "m-0 max-h-80 overflow-auto p-2 rounded-md bg-muted/60 font-mono text-xs whitespace-pre-wrap wrap-break-word",
};

function hasJson(value: unknown) {
  return Boolean(value && typeof value === "object" && Object.keys(value as object).length);
}

/** Serialization that does not fail on BigInt and circular references */
function stringifyJson(value: unknown) {
  const seen = new WeakSet<object>();
  return JSON.stringify(
    value,
    (_key, item: unknown) => {
      if (typeof item === "bigint") {
        return item.toString();
      }
      if (item && typeof item === "object") {
        if (seen.has(item)) {
          return "[Circular]";
        }
        seen.add(item);
      }
      return item;
    },
    2,
  );
}

/**
 * Technical entity data (I8): identifiers, source, revisions, raw metadata.
 * A single look for all "Technical metadata" modals.
 */
export function TechnicalMetadata({ sections }: ITechnicalMetadataProps) {
  return (
    <>
      {sections.map((section) => (
        <Section
          key={section.key}
          title={section.title}
          testId={`technical-metadata-${section.key}`}
        >
          <dl className={styles.list}>
            {section.items.map((item) => (
              <div key={item.key} className={styles.row}>
                <dt className={styles.label}>{item.label}</dt>
                <dd className={styles.value}>
                  {item.id ? (
                    <CopyableChip value={item.id} mono />
                  ) : item.value !== undefined && item.value !== null ? (
                    item.value
                  ) : (
                    <Text tone="secondary">{item.empty ?? "—"}</Text>
                  )}
                </dd>
              </div>
            ))}
          </dl>
          {section.json && hasJson(section.json.value) ? (
            <div className={cn("flex flex-col gap-2", styles.json)}>
              <Text strong>{section.json.label}</Text>
              <pre className={styles.pre} tabIndex={0}>
                {stringifyJson(section.json.value)}
              </pre>
            </div>
          ) : null}
        </Section>
      ))}
    </>
  );
}
