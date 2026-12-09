"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Alert, App, Input, Typography, type ButtonProps } from "antd";
import { useIntl } from "react-intl";

export type ConfirmKind = "default" | "destructive" | "typeToConfirm";

interface ConfirmBaseOptions {
  title: ReactNode;
  content?: ReactNode;
  /** Confirm button label; defaults to "Delete" for destructive and "Confirm" for the rest */
  okText?: ReactNode;
  cancelText?: ReactNode;
  /**
   * Runs when confirm is pressed, while the button shows loading. On success the dialog
   * closes and `confirm` returns `true`. If the callback throws, the dialog stays
   * open, the error message is shown in it, and the user can retry or cancel.
   */
  onConfirm?: () => void | Promise<unknown>;
  testId?: string;
}

/**
 * `destructive` renders the confirm button as dangerous; `typeToConfirm` additionally requires typing
 * `confirmText` (the entity name, the word DELETE), so it does not compile without it.
 */
export type ConfirmOptions = ConfirmBaseOptions &
  (
    | { kind?: "default" | "destructive"; confirmText?: undefined }
    | { kind: "typeToConfirm"; confirmText: string }
  );

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** Dialog parameters without the action; the title may be omitted if it comes from the context. */
export type ConfirmPreset = DistributiveOmit<ConfirmOptions, "onConfirm" | "title"> & {
  title?: ReactNode;
};

export type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;

const normalize = (value: string) => value.trim();

/**
 * An error whose text is safe to show to the user in the dialog. Any other exception
 * from `onConfirm` is shown as a generic message, and the details go to the console.
 */
export class ConfirmError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfirmError";
  }
}

/** Links the dialog body to the hook: the error and the match flag live outside the recreated content. */
interface ConfirmController {
  setError?: (message: string | undefined) => void;
}

type ConfirmButtonProps = ButtonProps & { "data-testid"?: string };

function ConfirmBody({
  content,
  expected,
  controller,
  onMatchChange,
  testId,
}: {
  content?: ReactNode;
  expected?: string;
  controller: ConfirmController;
  onMatchChange: (matches: boolean) => void;
  testId?: string;
}) {
  const intl = useIntl();
  const [value, setValue] = useState("");
  const [touched, setTouched] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string>();
  const mismatch =
    expected !== undefined && touched && value !== "" && normalize(value) !== normalize(expected);

  useEffect(() => {
    controller.setError = setErrorMessage;
    return () => {
      controller.setError = undefined;
    };
  }, [controller]);

  return (
    <div>
      {content ? <Typography.Paragraph>{content}</Typography.Paragraph> : null}
      {expected !== undefined ? (
        <>
          <Typography.Paragraph type="secondary">
            {intl.formatMessage(
              { id: "admin.core.confirm.typeToConfirm.prompt" },
              { value: expected },
            )}
          </Typography.Paragraph>
          <Input
            autoFocus
            autoComplete="off"
            aria-label={intl.formatMessage({ id: "admin.core.confirm.typeToConfirm.label" })}
            value={value}
            status={mismatch ? "error" : undefined}
            data-testid={testId ? `${testId}-input` : undefined}
            onBlur={() => setTouched(true)}
            onChange={(event) => {
              setValue(event.target.value);
              setErrorMessage(undefined);
              onMatchChange(normalize(event.target.value) === normalize(expected));
            }}
          />
        </>
      ) : null}
      {errorMessage ? (
        <Alert
          showIcon
          type="error"
          title={errorMessage}
          style={{ marginTop: 12 }}
          data-testid={testId ? `${testId}-error` : undefined}
        />
      ) : null}
    </div>
  );
}

/**
 * The single confirmation dialog. Instead of `modal.confirm` and `Popconfirm`:
 *
 * ```ts
 * const confirm = useConfirm();
 * if (!(await confirm({ kind: "destructive", title, content }))) return;
 * ```
 *
 * `confirm` returns `false` on cancel, close via the cross / Escape, and forced close
 * (route navigation). The `onConfirm` error text is shown in the dialog only for `ConfirmError`; other
 * exceptions are replaced with a generic message. For `typeToConfirm` without `confirmText` the dialog does not open and the promise
 * is rejected: the safeguard must not be disabled silently.
 */
export function useConfirm(): ConfirmFn {
  const { modal } = App.useApp();
  const intl = useIntl();

  return useCallback(
    (options) =>
      new Promise<boolean>((resolve, reject) => {
        const { kind = "default", title, content, okText, cancelText, onConfirm, testId } = options;
        const confirmText = options.confirmText;
        if (kind === "typeToConfirm" && !normalize(confirmText ?? "")) {
          reject(new Error('useConfirm: kind "typeToConfirm" requires non-empty confirmText'));
          return;
        }
        const danger = kind !== "default";
        const needsText = kind === "typeToConfirm";
        const controller: ConfirmController = {};
        const okButtonProps: ConfirmButtonProps = {
          danger,
          disabled: needsText,
          ...(testId ? { "data-testid": `${testId}-ok` } : {}),
        };
        const cancelButtonProps: ConfirmButtonProps | undefined = testId
          ? { "data-testid": `${testId}-cancel` }
          : undefined;
        // `instance` is read in callbacks that are called only after the dialog is opened.
        const instance = modal.confirm({
          icon: null,
          centered: true,
          title,
          content: (
            <ConfirmBody
              content={content}
              expected={needsText ? confirmText : undefined}
              controller={controller}
              testId={testId}
              onMatchChange={(matches) =>
                instance.update((prev) => ({
                  ...prev,
                  okButtonProps: { ...prev.okButtonProps, disabled: !matches },
                }))
              }
            />
          ),
          okText:
            okText ??
            intl.formatMessage({
              id: danger ? "admin.core.confirm.delete" : "admin.core.confirm.ok",
            }),
          cancelText: cancelText ?? intl.formatMessage({ id: "admin.core.confirm.cancel" }),
          okButtonProps,
          cancelButtonProps,
          onOk: async () => {
            controller.setError?.(undefined);
            try {
              await onConfirm?.();
            } catch (error) {
              // The dialog stays open: antd does not close the window on a rejected promise.
              console.error("[useConfirm] onConfirm failed", error);
              controller.setError?.(
                error instanceof ConfirmError
                  ? error.message
                  : intl.formatMessage({ id: "admin.core.confirm.failed" }),
              );
              throw error;
            }
            resolve(true);
          },
          onCancel: () => resolve(false),
          afterClose: () => resolve(false),
        });
      }),
    [modal, intl],
  );
}
