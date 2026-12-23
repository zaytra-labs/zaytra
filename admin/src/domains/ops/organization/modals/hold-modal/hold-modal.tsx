/**
 * @e2eScope Ops organizations
 * @e2e UI-ohld — Set and clear an operator hold with a reason
 */
"use client";

import { useIntl } from "react-intl";
import { Input } from "zaytra/admin";
import { ModalDialog, useModalForm, useModalStackContext } from "@/layouts/modals";
import { RhfField } from "@/ui-kit/rhf-field";
import type { OpsHoldModalPayload } from "../../../modals";
import { useTenantHold } from "../../hooks";
import { holdSchema, type HoldFormValues } from "./schema";

const messages = {
  setTitle: { id: "admin.ops.hold.setTitle", defaultMessage: "Set hold on {name}?" },
  clearTitle: { id: "admin.ops.hold.clearTitle", defaultMessage: "Clear the operator hold?" },
  setText: {
    id: "admin.ops.hold.setText",
    defaultMessage:
      "The organization and its projects are suspended. A billing hold, if any, stays separate.",
  },
  setProjectText: {
    id: "admin.ops.hold.setProjectText",
    defaultMessage:
      "Only this project is suspended. The organization and its other projects keep working.",
  },
  clearText: {
    id: "admin.ops.hold.clearText",
    defaultMessage: "{name} becomes active again unless another hold is still set.",
  },
  reason: { id: "admin.ops.hold.reason", defaultMessage: "Reason" },
  reasonHint: {
    id: "admin.ops.hold.reasonHint",
    defaultMessage: "Saved with the change.",
  },
  reasonRequired: { id: "admin.ops.hold.reasonRequired", defaultMessage: "Enter a reason" },
  reasonTooLong: {
    id: "admin.ops.hold.reasonTooLong",
    defaultMessage: "Use at most 240 characters",
  },
  reasonInvalid: {
    id: "admin.ops.hold.reasonInvalid",
    defaultMessage: "Use one line without email addresses",
  },
  set: { id: "admin.ops.hold.set", defaultMessage: "Set hold" },
  clear: { id: "admin.ops.hold.clear", defaultMessage: "Clear hold" },
  setDone: { id: "admin.ops.hold.setDone", defaultMessage: "Hold set" },
  clearDone: { id: "admin.ops.hold.clearDone", defaultMessage: "Hold cleared" },
};

export const HoldModal = () => {
  const intl = useIntl();
  const payload = useModalStackContext().payload as OpsHoldModalPayload;
  const { changeHold } = useTenantHold();
  const { form, errors, submit } = useModalForm<HoldFormValues>({
    schema: holdSchema,
    defaultValues: { reason: "" },
    onSubmit: ({ reason }) =>
      changeHold({
        organizationId: payload.organizationId,
        projectId: payload.projectId,
        reason,
        clear: payload.clear,
      }),
    successMessage: payload.clear ? messages.clearDone.id : messages.setDone.id,
  });
  const copy = payload.clear
    ? { title: messages.clearTitle, text: messages.clearText }
    : {
        title: messages.setTitle,
        text: payload.projectId ? messages.setProjectText : messages.setText,
      };
  return (
    <ModalDialog
      title={intl.formatMessage(copy.title, { name: payload.name })}
      description={intl.formatMessage(copy.text, { name: payload.name })}
      submit={{
        label: intl.formatMessage(payload.clear ? messages.clear : messages.set),
        onClick: submit,
        danger: !payload.clear,
      }}
      errors={errors}
    >
      <RhfField
        control={form.control}
        name="reason"
        required
        label={intl.formatMessage(messages.reason)}
        help={intl.formatMessage(messages.reasonHint)}
      >
        {({ field, status }) => (
          <Input
            {...field}
            autoFocus
            maxLength={240}
            aria-invalid={status === "error" || undefined}
          />
        )}
      </RhfField>
    </ModalDialog>
  );
};
