/**
 * @e2eScope Ops organizations
 * @e2e UI-oown — Propose an administrator as the new owner
 */
"use client";

import { useIntl } from "react-intl";
import { Input } from "zaytra/admin";
import { ModalDialog, useModalForm, useModalStackContext } from "@/layouts/modals";
import { RhfField } from "@/ui-kit/rhf-field";
import type { OpsProposeOwnerModalPayload } from "../../../modals";
import { useProposeOwner } from "../../hooks";
import { proposeOwnerSchema, type ProposeOwnerFormValues } from "./schema";

const messages = {
  title: { id: "admin.ops.proposeOwner.title", defaultMessage: "Propose a new owner" },
  text: {
    id: "admin.ops.proposeOwner.text",
    defaultMessage:
      "The recipient must be an active administrator of {name}. Ownership moves only when they accept.",
  },
  recipient: { id: "admin.ops.proposeOwner.recipient", defaultMessage: "Recipient user ID" },
  recipientRequired: {
    id: "admin.ops.proposeOwner.recipientRequired",
    defaultMessage: "Enter the user ID of an active admin",
  },
  propose: { id: "admin.ops.proposeOwner.propose", defaultMessage: "Send proposal" },
  done: { id: "admin.ops.proposeOwner.done", defaultMessage: "Ownership proposal sent" },
};

export const ProposeOwnerModal = () => {
  const intl = useIntl();
  const payload = useModalStackContext().payload as OpsProposeOwnerModalPayload;
  const { proposeOwner } = useProposeOwner();
  const { form, errors, submit } = useModalForm<ProposeOwnerFormValues>({
    schema: proposeOwnerSchema,
    defaultValues: { recipientId: "" },
    onSubmit: ({ recipientId }) => proposeOwner(payload.organizationId, recipientId),
    successMessage: messages.done.id,
  });
  return (
    <ModalDialog
      title={intl.formatMessage(messages.title)}
      description={intl.formatMessage(messages.text, { name: payload.name })}
      submit={{ label: intl.formatMessage(messages.propose), onClick: submit }}
      errors={errors}
    >
      <RhfField
        control={form.control}
        name="recipientId"
        required
        label={intl.formatMessage(messages.recipient)}
      >
        {({ field, status }) => (
          <Input
            {...field}
            autoFocus
            className="font-mono"
            aria-invalid={status === "error" || undefined}
          />
        )}
      </RhfField>
    </ModalDialog>
  );
};
