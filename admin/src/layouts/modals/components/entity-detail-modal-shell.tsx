"use client";

import type { ReactNode } from "react";
import { FormErrorBanner, type IFormErrorBannerProps } from "@/ui-kit/form-error-banner";
import { ModalFrame, type ModalFrameSize } from "./modal-frame";
import { resolveEntityModalStatus } from "./resolve-entity-modal-status";

export interface IEntityDetailModalShellProps<TEntity> {
  title: ReactNode;
  /** The loaded entity; `null` or `undefined` after loading means "not found" */
  entity: TEntity | null | undefined;
  loading: boolean;
  error?: { message: string } | null;
  /** Retry loading (button in the error state) */
  onRetry?: () => void | Promise<unknown>;
  size?: ModalFrameSize;
  /** Right-hand header slot: toolbar, status */
  headerExtra?: ReactNode;
  /** Body without padding: grids and editors filling the whole area */
  bleed?: boolean;
  /** Modal body class (for example, background) */
  bodyClassName?: string;
  /** Error of an action inside the modal (deletion, status change): a banner above the content */
  actionError?: Pick<IFormErrorBannerProps, "transport" | "global">;
  /** Footer: the primary action outside the header, secondary buttons */
  footer?: ReactNode;
  /** Change history after the content; the slot receives the entity and decides what to render */
  audit?: (entity: TEntity) => ReactNode;
  /** Content for the loaded entity */
  children: (entity: TEntity) => ReactNode;
}

/**
 * Shell of an entity view modal (F5): header without submit, loading / error /
 * notFound states and retry. Closing and ESC are handled by the core; no local handlers are needed.
 */
export function EntityDetailModalShell<TEntity>({
  title,
  entity,
  loading,
  error,
  onRetry,
  size,
  headerExtra,
  bleed,
  bodyClassName,
  actionError,
  footer,
  audit,
  children,
}: IEntityDetailModalShellProps<TEntity>) {
  const status = resolveEntityModalStatus({ entity, loading, error });

  return (
    <ModalFrame
      title={title}
      size={size}
      bleed={bleed}
      bodyClassName={bodyClassName}
      submit={null}
      status={status}
      // A reload error while data is already shown is displayed as a banner with a retry button
      error={error?.message}
      onRetry={onRetry}
      headerExtra={headerExtra}
      footer={footer}
    >
      {entity ? (
        <>
          {actionError ? <FormErrorBanner {...actionError} testId="entity-action-error" /> : null}
          {children(entity)}
          {audit?.(entity)}
        </>
      ) : null}
    </ModalFrame>
  );
}
