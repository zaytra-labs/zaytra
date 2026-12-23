"use client";

import type { ReactNode } from "react";
import { LuCircleAlert, LuCircleCheck, LuX } from "react-icons/lu";
import { useIntl } from "react-intl";

import { Button } from "zaytra/admin";
import { FormErrorBanner } from "@/ui-kit/form-error-banner";
import { FormStack } from "@/ui-kit/form-stack";
import type { IServerFormErrors } from "@/ui-kit/server-form";
import { useModalStackContext } from "../hooks/use-modal-context";
import { useDialogTitle } from "./use-dialog-title";

export interface IModalDialogProps {
  title: ReactNode;
  /** What the action does, below the title */
  description?: ReactNode;
  submit: { label: ReactNode; onClick: () => void; danger?: boolean; disabled?: boolean };
  errors?: IServerFormErrors;
  children?: ReactNode;
}

/**
 * A short form in the compact presentation of the modal stack: the title, one explanation, a few
 * fields and the action next to Cancel. Register its modal with `presentation: "dialog"`; larger
 * forms use `ModalFrame`.
 */
export const ModalDialog = ({
  title,
  description,
  submit,
  errors,
  children,
}: IModalDialogProps) => {
  const intl = useIntl();
  const { type, pop, isSaving } = useModalStackContext();
  const { rootRef, titleId } = useDialogTitle();

  return (
    <div ref={rootRef} data-testid={`${type}-modal`}>
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          submit.onClick();
        }}
      >
        <div className="flex flex-col gap-2">
          <h2 id={titleId} className="m-0 pr-8 text-base font-medium">
            {title}
          </h2>
          {description ? <div className="text-sm text-muted-foreground">{description}</div> : null}
        </div>
        <FormErrorBanner transport={errors?.transport} global={errors?.global} />
        {children ? <FormStack>{children}</FormStack> : null}
        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="ghost"
            disabled={isSaving}
            data-testid={`${type}-cancel-button`}
            onClick={pop}
          >
            <LuCircleAlert aria-hidden />
            {intl.formatMessage({ id: "admin.core.confirm.cancel" })}
          </Button>
          <Button
            type="submit"
            variant={submit.danger ? "destructive" : "default"}
            loading={isSaving}
            disabled={submit.disabled}
            data-testid={`${type}-submit-button`}
          >
            {isSaving ? null : <LuCircleCheck aria-hidden />}
            {submit.label}
          </Button>
        </div>
      </form>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className="absolute top-3 right-3"
        disabled={isSaving}
        aria-label={intl.formatMessage({ id: "admin.core.confirm.close" })}
        onClick={pop}
      >
        <LuX aria-hidden />
      </Button>
    </div>
  );
};
