"use client";

import type { ButtonProps } from "zaytra/admin";
import { useEffect, type ReactNode } from "react";
import { FormattedMessage } from "react-intl";

import { useModalStackContext } from "../hooks/use-modal-context";
import { ModalHeader } from "./modal-header";
import { ModalLayout, type ModalFrameSize } from "./modal-layout";
import { ModalStateAlerts, type ModalFrameStatus } from "./modal-state-alerts";
import { SUBMIT_KINDS, type SubmitKind } from "./submit-kind";

export type { ModalFrameSize } from "./modal-layout";
export type { ModalFrameStatus } from "./modal-state-alerts";

export interface IModalFrameSubmit {
  /** Label kind; defaults to `save` */
  kind?: SubmitKind;
  /** Action-specific label instead of `kind` (lifecycle operations: "Block user") */
  label?: ReactNode;
  onClick?: ButtonProps["onClick"];
  /** `submit` for a button inside `<form>`; `form` links the header button to the form in the body */
  type?: ButtonProps["type"];
  form?: string;
  disabled?: boolean;
  /** Dangerous action (deletion): red button */
  danger?: boolean;
}

export interface IModalFrameProps {
  title: ReactNode;
  /** If passed, determines the testid. Defaults to the modal `type` from the registry. */
  name?: string;
  size?: ModalFrameSize;
  /** Body without padding: grids, editors filling the whole area */
  bleed?: boolean;
  /**
   * Submit button in the header. `null` hides the button (view mode).
   * While `saving`, the button shows loading and closing is blocked.
   */
  submit?: IModalFrameSubmit | null;
  /** Synchronized with the stack's dirty flag: enables close confirmation */
  dirty?: boolean;
  /**
   * Saving is in progress: closing, ESC and mask clicks are blocked. If not passed,
   * taken from the stack (set by `useModalForm`).
   */
  saving?: boolean;
  /** Data loading state; defaults to `ready` */
  status?: ModalFrameStatus;
  /** Error: text for `status="error"` or a banner above the content */
  error?: ReactNode;
  onRetry?: () => void | Promise<unknown>;
  onReloadLatest?: () => void | Promise<unknown>;
  /** Right-hand header slot, before the submit button (toolbar, status) */
  headerExtra?: ReactNode;
  /** Footer slot: secondary actions, wizard steps */
  footer?: ReactNode;
  /** Badges right after the title */
  titleExtra?: ReactNode;
  onClose?: () => void;
  bodyClassName?: string;
  children?: ReactNode;
}

/**
 * The single ModalStack modal frame: header (close, title, submit), body with states,
 * optional footer. Takes `type`, `pop`, dirty and saving from the stack context.
 */
export const ModalFrame = ({
  title,
  name,
  size = "md",
  bleed = false,
  submit,
  dirty,
  saving,
  status = "ready",
  error,
  onRetry,
  onReloadLatest,
  headerExtra,
  footer,
  titleExtra,
  onClose,
  bodyClassName,
  children,
}: IModalFrameProps) => {
  const { type, pop, setDirty, setSaving, isDirty, isSaving } = useModalStackContext();
  const savingNow = saving ?? isSaving;
  const resolvedName = name ?? type;

  useEffect(() => {
    if (dirty !== undefined) {
      setDirty(dirty);
    }
  }, [dirty, setDirty]);

  useEffect(() => {
    if (saving === undefined) {
      return;
    }
    setSaving(saving);
    return () => setSaving(false);
  }, [saving, setSaving]);

  const submitInert = status === "loading" || status === "error" || status === "notFound";
  const showContent = status === "ready" || status === "conflict";

  const header = (
    <ModalHeader
      name={resolvedName}
      title={title}
      titleExtra={titleExtra}
      onClose={onClose ?? pop}
      closeDisabled={savingNow}
      extra={headerExtra}
      submitButtonProps={
        submit === null
          ? null
          : {
              children: submit?.label ?? (
                <FormattedMessage id={SUBMIT_KINDS[submit?.kind ?? "save"]} />
              ),
              onClick: submit?.onClick,
              type: submit?.type ?? "button",
              form: submit?.form,
              variant: (submit?.danger ?? submit?.kind === "delete") ? "destructive" : "default",
              loading: savingNow,
              disabled: (submit?.disabled ?? false) || submitInert || status === "conflict",
            }
      }
    />
  );

  return (
    <ModalLayout
      name={resolvedName}
      size={size}
      bleed={bleed}
      header={header}
      footer={footer}
      bodyClassName={bodyClassName}
    >
      {status !== "ready" && (
        <ModalStateAlerts
          status={status}
          error={error}
          onRetry={onRetry}
          onReloadLatest={onReloadLatest}
          dirty={dirty ?? isDirty}
        />
      )}
      {status === "ready" && error ? (
        <ModalStateAlerts status="error" error={error} onRetry={onRetry} />
      ) : null}
      {showContent ? children : null}
    </ModalLayout>
  );
};
