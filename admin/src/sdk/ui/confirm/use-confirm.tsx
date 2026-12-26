"use client";

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { RawIntlProvider, useIntl } from "react-intl";
import { LuCircleAlert, LuCircleCheck, LuX } from "react-icons/lu";

import { Alert, AlertTitle } from "../shadcn/alert";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../shadcn/alert-dialog";
import { Button } from "../shadcn/button";
import { Input } from "../shadcn/input";
import { Text } from "../shadcn/typography";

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

interface ConfirmRequest {
  id: number;
  options: ConfirmOptions;
  resolve: (confirmed: boolean) => void;
}

const ConfirmContext = createContext<ConfirmFn | null>(null);

/** Unmount delay after closing: the exit animation of the dialog. */
const CLOSE_ANIMATION_MS = 300;

function ConfirmDialog({ request, onDone }: { request: ConfirmRequest; onDone: () => void }) {
  const intl = useIntl();
  const { options, resolve } = request;
  const { kind = "default", title, content, okText, cancelText, onConfirm, testId } = options;
  const expected = kind === "typeToConfirm" ? options.confirmText : undefined;
  const danger = kind !== "default";
  const [open, setOpen] = useState(true);
  const [value, setValue] = useState("");
  const [touched, setTouched] = useState(false);
  const [pending, setPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string>();
  const settled = useRef(false);

  const matches = expected === undefined || normalize(value) === normalize(expected);
  const mismatch = expected !== undefined && touched && value !== "" && !matches;

  const settle = (confirmed: boolean) => {
    if (settled.current) {
      return;
    }
    settled.current = true;
    resolve(confirmed);
    setOpen(false);
    window.setTimeout(onDone, CLOSE_ANIMATION_MS);
  };

  const handleConfirm = async () => {
    setErrorMessage(undefined);
    setPending(true);
    try {
      await onConfirm?.();
    } catch (error) {
      // The dialog stays open: the user can retry or cancel.
      console.error("[useConfirm] onConfirm failed", error);
      setErrorMessage(
        error instanceof ConfirmError
          ? error.message
          : intl.formatMessage({ id: "admin.core.confirm.failed" }),
      );
      setPending(false);
      return;
    }
    setPending(false);
    settle(true);
  };

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !pending) {
          settle(false);
        }
      }}
    >
      <AlertDialogContent
        className="rounded-xl sm:max-w-md"
        data-testid={testId}
        onEscapeKeyDown={(event) => {
          if (pending) {
            event.preventDefault();
          }
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle className="pr-8 text-base font-medium">{title}</AlertDialogTitle>
          {content ? (
            <AlertDialogDescription asChild>
              <div>{content}</div>
            </AlertDialogDescription>
          ) : null}
        </AlertDialogHeader>
        {expected !== undefined ? (
          <div className="flex flex-col gap-2">
            <p className="text-sm font-medium">
              {intl.formatMessage(
                { id: "admin.core.confirm.typeToConfirm.prompt" },
                { value: <Text code>{expected}</Text> },
              )}
            </p>
            <Input
              autoFocus
              autoComplete="off"
              aria-label={intl.formatMessage({ id: "admin.core.confirm.typeToConfirm.label" })}
              value={value}
              aria-invalid={mismatch || undefined}
              data-testid={testId ? `${testId}-input` : undefined}
              onBlur={() => setTouched(true)}
              onChange={(event) => {
                setValue(event.target.value);
                setErrorMessage(undefined);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" && matches && !pending) {
                  event.preventDefault();
                  void handleConfirm();
                }
              }}
            />
          </div>
        ) : null}
        {errorMessage ? (
          <Alert variant="destructive" data-testid={testId ? `${testId}-error` : undefined}>
            <LuCircleAlert />
            <AlertTitle>{errorMessage}</AlertTitle>
          </Alert>
        ) : null}
        <AlertDialogFooter>
          <Button
            variant="ghost"
            disabled={pending}
            data-testid={testId ? `${testId}-cancel` : undefined}
            onClick={() => settle(false)}
          >
            <LuCircleAlert aria-hidden />
            {cancelText ?? intl.formatMessage({ id: "admin.core.confirm.cancel" })}
          </Button>
          <Button
            variant={danger ? "destructive" : "default"}
            autoFocus={expected === undefined}
            disabled={!matches}
            loading={pending}
            data-testid={testId ? `${testId}-ok` : undefined}
            onClick={() => void handleConfirm()}
          >
            {pending ? null : <LuCircleCheck aria-hidden />}
            {okText ??
              intl.formatMessage({
                id: danger ? "admin.core.confirm.delete" : "admin.core.confirm.ok",
              })}
          </Button>
        </AlertDialogFooter>
        <Button
          variant="ghost"
          size="icon-sm"
          className="absolute top-3 right-3"
          disabled={pending}
          aria-label={intl.formatMessage({ id: "admin.core.confirm.close" })}
          onClick={() => settle(false)}
        >
          <LuX aria-hidden />
        </Button>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Mounts the confirmation dialogs opened by `useConfirm`. The shell renders it once at the root. */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [requests, setRequests] = useState<ConfirmRequest[]>([]);
  const nextId = useRef(0);

  const confirm = useCallback<ConfirmFn>(
    (options) =>
      new Promise<boolean>((resolve, reject) => {
        if (options.kind === "typeToConfirm" && !normalize(options.confirmText ?? "")) {
          reject(new Error('useConfirm: kind "typeToConfirm" requires non-empty confirmText'));
          return;
        }
        nextId.current += 1;
        setRequests((current) => [...current, { id: nextId.current, options, resolve }]);
      }),
    [],
  );

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {requests.map((request) => (
        <ConfirmDialog
          key={request.id}
          request={request}
          onDone={() => setRequests((current) => current.filter((item) => item !== request))}
        />
      ))}
    </ConfirmContext.Provider>
  );
}

/**
 * The single confirmation dialog:
 *
 * ```ts
 * const confirm = useConfirm();
 * if (!(await confirm({ kind: "destructive", title, content }))) return;
 * ```
 *
 * `confirm` returns `false` on cancel and on close via Escape or the overlay. The `onConfirm` error text is
 * shown in the dialog only for `ConfirmError`; other exceptions are replaced with a generic message. For
 * `typeToConfirm` without `confirmText` the dialog does not open and the promise is rejected: the safeguard
 * must not be disabled silently.
 */
export function useConfirm(): ConfirmFn {
  const intl = useIntl();
  const confirm = useContext(ConfirmContext);
  const localized = useCallback<ConfirmFn>(
    (options) => {
      // The host mounts the dialog outside the module. Preserve the caller's catalog for its nodes.
      const wrap = (node: ReactNode) =>
        node == null || typeof node === "boolean" ? (
          node
        ) : (
          <RawIntlProvider value={intl}>{node}</RawIntlProvider>
        );
      return confirm!({
        ...options,
        title: wrap(options.title),
        content: wrap(options.content),
        okText: wrap(options.okText),
        cancelText: wrap(options.cancelText),
      });
    },
    [confirm, intl],
  );
  if (!confirm) {
    throw new Error("useConfirm() must be used within ConfirmProvider");
  }
  return localized;
}
