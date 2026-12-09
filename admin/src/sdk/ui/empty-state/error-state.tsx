"use client";

import type { ReactNode } from "react";
import { Button } from "antd";
import { LuTriangleAlert } from "react-icons/lu";
import { FormattedMessage } from "react-intl";
import { EmptyState, type EmptyStateProps } from "./empty-state";

export interface ErrorStateProps extends Omit<
  EmptyStateProps,
  "title" | "tone" | "action" | "description"
> {
  /** Defaults to "Failed to load data" */
  title?: ReactNode;
  /** Server error text or an explanation */
  description?: ReactNode;
  /** Shows the "Retry" button */
  onRetry?: () => void;
  /** A custom action instead of the retry button */
  action?: ReactNode;
}

/** Load error state of a list or section; modals use the `ModalFrame` state frame. */
export function ErrorState({
  title,
  description,
  onRetry,
  action,
  icon,
  testId = "error-state",
  ...rest
}: ErrorStateProps) {
  return (
    <EmptyState
      {...rest}
      tone="error"
      testId={testId}
      icon={icon ?? <LuTriangleAlert />}
      title={title ?? <FormattedMessage id="admin.core.errorState.title" />}
      description={description}
      action={
        action ??
        (onRetry ? (
          <Button size="small" onClick={onRetry} data-testid={`${testId}-retry`}>
            <FormattedMessage id="admin.core.errorState.retry" />
          </Button>
        ) : undefined)
      }
    />
  );
}
