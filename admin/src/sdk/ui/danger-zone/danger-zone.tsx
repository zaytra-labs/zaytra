"use client";

import { useState, type ReactNode } from "react";
import { Button, Flex, Typography } from "antd";
import { createStyles } from "antd-style";
import { useIntl } from "react-intl";
import { useConfirm, type ConfirmPreset } from "../confirm";
import { Section } from "../section";
import { useToast } from "../toast";

const useStyles = createStyles(({ token }) => ({
  row: {
    minHeight: 72,
    paddingBlock: token.paddingSM,
    paddingInline: token.padding,
    "&:not(:last-child)": {
      borderBottom: `1px solid ${token.colorBorderSecondary}`,
    },
  },
  copy: {
    flex: 1,
    minWidth: 0,
  },
}));

export interface DangerZoneRow {
  key: string;
  title: ReactNode;
  description?: ReactNode;
  /** Label of the button on the right */
  actionLabel: ReactNode;
  /**
   * The action. Without `confirmDisabled` it is called only after confirmation and is started by the button
   * in the dialog; an exception stays in the dialog as an error. With `confirmDisabled` the exception
   * is shown as a toast.
   */
  onAction: () => void | Promise<unknown>;
  /** Confirmation dialog; defaults to `kind: "destructive"` with the row title */
  confirm?: ConfirmPreset;
  /**
   * A row without its own confirmation: the action is reversible or itself opens the next dialog
   * or a modal with confirmation
   */
  confirmDisabled?: boolean;
  loading?: boolean;
  disabled?: boolean;
  testId?: string;
}

export interface DangerZoneProps {
  rows: readonly DangerZoneRow[];
  /** Defaults to "Danger zone" */
  title?: ReactNode;
  className?: string;
  testId?: string;
}

/** Block of irreversible actions: "description + button" rows, each confirmed via `useConfirm`. */
export function DangerZone({ rows, title, className, testId = "danger-zone" }: DangerZoneProps) {
  const intl = useIntl();
  const { styles } = useStyles();
  const confirm = useConfirm();
  const toast = useToast();
  // Key of the row with an open dialog or a running action: a repeated click is ignored.
  const [busyKey, setBusyKey] = useState<string>();

  const showFailure = (error: unknown) =>
    toast.userErrors(
      [{ message: error instanceof Error ? error.message : "" }],
      "admin.core.confirm.failed",
    );

  const run = async (row: DangerZoneRow) => {
    if (busyKey) {
      return;
    }
    setBusyKey(row.key);
    try {
      if (row.confirmDisabled) {
        await row.onAction();
        return;
      }
      await confirm({
        kind: "destructive",
        title: row.title,
        okText: row.actionLabel,
        ...row.confirm,
        testId: row.confirm?.testId ?? row.testId,
        onConfirm: row.onAction,
      });
    } catch (error) {
      // This catches failures of rows without confirmation and invalid dialog parameters (`typeToConfirm`
      // without `confirmText`); errors of confirmed actions stay in the dialog itself.
      console.error("[DangerZone] action failed", error);
      showFailure(error);
    } finally {
      setBusyKey(undefined);
    }
  };

  return (
    <Section
      tone="danger"
      flush
      className={className}
      testId={testId}
      title={title ?? intl.formatMessage({ id: "admin.core.dangerZone.title" })}
    >
      {rows.map((row) => (
        <Flex key={row.key} align="center" justify="space-between" gap={24} className={styles.row}>
          <Flex vertical gap={2} className={styles.copy}>
            <Typography.Text strong>{row.title}</Typography.Text>
            {row.description ? (
              <Typography.Text type="secondary">{row.description}</Typography.Text>
            ) : null}
          </Flex>
          <Button
            danger
            size="small"
            loading={row.loading || busyKey === row.key}
            disabled={row.disabled || (busyKey !== undefined && busyKey !== row.key)}
            data-testid={row.testId}
            onClick={() => void run(row)}
          >
            {row.actionLabel}
          </Button>
        </Flex>
      ))}
    </Section>
  );
}
