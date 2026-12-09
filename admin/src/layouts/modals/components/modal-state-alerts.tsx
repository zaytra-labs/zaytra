"use client";

import { Alert, Button, Skeleton } from "antd";
import type { ReactNode } from "react";
import { useIntl, FormattedMessage } from "react-intl";
import { useConfirm } from "zaytra/admin";

export type ModalFrameStatus = "ready" | "loading" | "error" | "notFound" | "conflict";

export interface IModalStateAlertsProps {
  status: ModalFrameStatus;
  /** Loading or saving error text; shown for `error` and on top of ready content */
  error?: ReactNode;
  /** Retry loading (button in the `error` state) */
  onRetry?: () => void | Promise<unknown>;
  /** Load the latest revision (button in the `conflict` state) */
  onReloadLatest?: () => void | Promise<unknown>;
  /** If the form is dirty, confirmation is requested before reloading */
  dirty?: boolean;
  /** Number of skeleton rows in the `loading` state */
  skeletonRows?: number;
}

/**
 * The single modal state frame: loading / error / notFound / conflict.
 * Returns `null` for `ready`; in that case the caller renders the content.
 */
export const ModalStateAlerts = ({
  status,
  error,
  onRetry,
  onReloadLatest,
  dirty = false,
  skeletonRows = 7,
}: IModalStateAlertsProps) => {
  const adminIntl = useIntl();
  const confirm = useConfirm();

  const retry = () => {
    if (onRetry) {
      // A retry error comes from the query again and is shown by this same banner
      void Promise.resolve(onRetry()).catch(() => undefined);
    }
  };

  const reload = async () => {
    if (!onReloadLatest) {
      return;
    }
    if (dirty) {
      const confirmed = await confirm({
        title: adminIntl.formatMessage({ id: "admin.core.modalFrame.reload.confirmTitle" }),
        content: adminIntl.formatMessage({ id: "admin.core.modalFrame.reload.confirmContent" }),
        okText: adminIntl.formatMessage({ id: "admin.core.modalFrame.reload.confirmOk" }),
      });
      if (!confirmed) {
        return;
      }
    }
    await onReloadLatest();
  };

  switch (status) {
    case "loading":
      return (
        <Skeleton active paragraph={{ rows: skeletonRows }} data-testid="modal-state-loading" />
      );
    case "error":
      return (
        <Alert
          type="error"
          showIcon
          data-testid="modal-state-error"
          message={error ?? <FormattedMessage id="admin.core.modalFrame.error.title" />}
          action={
            onRetry ? (
              <Button size="small" onClick={retry} data-testid="modal-state-retry">
                <FormattedMessage id="admin.core.modalFrame.error.retry" />
              </Button>
            ) : undefined
          }
        />
      );
    case "notFound":
      return (
        <Alert
          type="error"
          showIcon
          data-testid="modal-state-not-found"
          message={<FormattedMessage id="admin.core.modalFrame.notFound.title" />}
          description={<FormattedMessage id="admin.core.modalFrame.notFound.description" />}
        />
      );
    case "conflict":
      return (
        <Alert
          type="warning"
          showIcon
          data-testid="modal-state-conflict"
          message={<FormattedMessage id="admin.core.modalFrame.conflict.title" />}
          description={error}
          action={
            onReloadLatest ? (
              <Button size="small" onClick={reload} data-testid="modal-state-reload-latest">
                <FormattedMessage id="admin.core.modalFrame.conflict.reload" />
              </Button>
            ) : undefined
          }
        />
      );
    default:
      return null;
  }
};
