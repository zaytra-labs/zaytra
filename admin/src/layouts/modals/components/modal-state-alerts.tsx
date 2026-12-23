"use client";

import type { ReactNode } from "react";
import { useIntl, FormattedMessage } from "react-intl";
import {
  useConfirm,
  Button,
  Alert,
  AlertTitle,
  AlertDescription,
  AlertAction,
  SkeletonParagraph,
} from "zaytra/admin";
import { LuCircleX, LuTriangleAlert } from "react-icons/lu";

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
      return <SkeletonParagraph rows={skeletonRows} data-testid="modal-state-loading" />;
    case "error":
      return (
        <Alert variant="destructive" data-testid="modal-state-error">
          <LuCircleX />
          <AlertTitle>
            {error ?? <FormattedMessage id="admin.core.modalFrame.error.title" />}
          </AlertTitle>
          <AlertAction>
            {onRetry ? (
              <Button
                variant="outline"
                size="sm"
                type="button"
                onClick={retry}
                data-testid="modal-state-retry"
              >
                <FormattedMessage id="admin.core.modalFrame.error.retry" />
              </Button>
            ) : undefined}
          </AlertAction>
        </Alert>
      );
    case "notFound":
      return (
        <Alert variant="destructive" data-testid="modal-state-not-found">
          <LuCircleX />
          <AlertTitle>
            <FormattedMessage id="admin.core.modalFrame.notFound.title" />
          </AlertTitle>
          <AlertDescription>
            <FormattedMessage id="admin.core.modalFrame.notFound.description" />
          </AlertDescription>
        </Alert>
      );
    case "conflict":
      return (
        <Alert variant="warning" data-testid="modal-state-conflict">
          <LuTriangleAlert />
          <AlertTitle>
            <FormattedMessage id="admin.core.modalFrame.conflict.title" />
          </AlertTitle>
          {error ? <AlertDescription>{error}</AlertDescription> : null}
          <AlertAction>
            {onReloadLatest ? (
              <Button
                variant="outline"
                size="sm"
                type="button"
                onClick={reload}
                data-testid="modal-state-reload-latest"
              >
                <FormattedMessage id="admin.core.modalFrame.conflict.reload" />
              </Button>
            ) : undefined}
          </AlertAction>
        </Alert>
      );
    default:
      return null;
  }
};
