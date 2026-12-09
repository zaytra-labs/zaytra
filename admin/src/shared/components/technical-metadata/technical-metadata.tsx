"use client";

import type { ReactNode } from "react";
import { Descriptions, Flex, Typography } from "antd";
import { createStyles } from "antd-style";
import { CopyableChip } from "@/ui-kit/copyable-chip";
import { Section } from "zaytra/admin";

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

const useStyles = createStyles(({ token }) => ({
  json: {
    marginTop: token.margin,
  },
  pre: {
    margin: 0,
    maxHeight: 320,
    overflow: "auto",
    padding: token.paddingXS,
    borderRadius: token.borderRadius,
    background: token.colorFillQuaternary,
    fontFamily: token.fontFamilyCode,
    fontSize: token.fontSizeSM,
    whiteSpace: "pre-wrap",
    wordBreak: "break-word",
  },
}));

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
  const { styles } = useStyles();
  return (
    <>
      {sections.map((section) => (
        <Section
          key={section.key}
          title={section.title}
          testId={`technical-metadata-${section.key}`}
        >
          <Descriptions
            column={1}
            items={section.items.map((item) => ({
              key: item.key,
              label: item.label,
              children: item.id ? (
                <CopyableChip value={item.id} mono />
              ) : item.value !== undefined && item.value !== null ? (
                item.value
              ) : (
                <Typography.Text type="secondary">{item.empty ?? "—"}</Typography.Text>
              ),
            }))}
          />
          {section.json && hasJson(section.json.value) ? (
            <Flex vertical gap={8} className={styles.json}>
              <Typography.Text strong>{section.json.label}</Typography.Text>
              <pre className={styles.pre} tabIndex={0}>
                {stringifyJson(section.json.value)}
              </pre>
            </Flex>
          ) : null}
        </Section>
      ))}
    </>
  );
}
