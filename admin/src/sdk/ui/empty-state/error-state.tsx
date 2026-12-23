"use client";

import type { ReactNode } from "react";
import { LuRefreshCw, LuTriangleAlert } from "react-icons/lu";
import { FormattedMessage } from "react-intl";
import { Alert, AlertAction, AlertDescription, AlertTitle, Button } from "../shadcn";

export interface ErrorStateProps {
  /** Defaults to "Failed to load data" */
  title?: ReactNode;
  /** Server error text or an explanation */
  description?: ReactNode;
  /** Shows the "Retry" button */
  onRetry?: () => void;
  /** A custom action instead of the retry button */
  action?: ReactNode;
  className?: string;
  testId?: string;
}

/** Load error of a list or section; modals use the `ModalFrame` state frame. */
export function ErrorState({
  title,
  description,
  onRetry,
  action,
  className,
  testId = "error-state",
}: ErrorStateProps) {
  const actions =
    action ??
    (onRetry ? (
      <Button
        variant="outline"
        size="sm"
        type="button"
        className="text-foreground"
        onClick={onRetry}
        data-testid={`${testId}-retry`}
      >
        <LuRefreshCw aria-hidden />
        <FormattedMessage id="admin.core.errorState.retry" />
      </Button>
    ) : null);

  return (
    <Alert variant="destructive" className={className} data-testid={testId}>
      <LuTriangleAlert aria-hidden />
      <AlertTitle>{title ?? <FormattedMessage id="admin.core.errorState.title" />}</AlertTitle>
      {description ? <AlertDescription>{description}</AlertDescription> : null}
      {actions ? <AlertAction>{actions}</AlertAction> : null}
    </Alert>
  );
}
