"use client";

import type { ReactNode } from "react";
import { LuSave, LuX } from "react-icons/lu";
import { useIntl } from "react-intl";
import { Button } from "zaytra/admin";
import type { IServerFormErrors } from "@/ui-kit/server-form";
import { FormErrorBanner } from "@/ui-kit/form-error-banner";

const messages = {
  discard: { id: "admin.ops.settings.discard", defaultMessage: "Discard" },
};

/** A settings form on the page: its errors and one submission for all of its cards. */
export function SettingsForm({
  errors,
  onSubmit,
  className,
  children,
}: {
  errors: IServerFormErrors;
  onSubmit: () => Promise<void>;
  className?: string;
  children: ReactNode;
}) {
  return (
    <form
      noValidate
      className={className}
      onSubmit={(event) => {
        event.preventDefault();
        void onSubmit();
      }}
    >
      <FormErrorBanner transport={errors.transport} global={errors.global} />
      {children}
    </form>
  );
}

/** Buttons at the end of a settings card. */
export function SettingsActions({
  label,
  icon = <LuSave aria-hidden />,
  saving,
  disabled,
  onSave,
  onDiscard,
}: {
  label: string;
  icon?: ReactNode;
  saving: boolean;
  disabled?: boolean;
  /** Without it the button submits the form around it. */
  onSave?: () => void;
  onDiscard?: () => void;
}) {
  const intl = useIntl();
  return (
    <div className="flex justify-end gap-2 pt-2">
      {onDiscard && (
        <Button type="button" variant="ghost" disabled={saving} onClick={onDiscard}>
          <LuX aria-hidden />
          {intl.formatMessage(messages.discard)}
        </Button>
      )}
      <Button
        type={onSave ? "button" : "submit"}
        loading={saving}
        disabled={disabled}
        onClick={onSave}
      >
        {saving ? null : icon}
        {label}
      </Button>
    </div>
  );
}
