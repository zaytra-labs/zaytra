/**
 * @e2eScope Ops workflows
 * @e2e UI-odsc — Disclose the redacted payload of a run after a reason is given
 * @e2e UI-orpl — Hide a disclosed payload after the page is left
 */
"use client";

import { useIntl } from "react-intl";
import { Input } from "zaytra/admin";
import { ModalDialog, useModalForm, useModalStackContext } from "@/layouts/modals";
import { RhfField } from "@/ui-kit/rhf-field";
import type { OpsDisclosePayloadModalPayload } from "../../../modals";
import { useAuditedPayload } from "../../hooks";
import { disclosePayloadSchema, type DisclosePayloadFormValues } from "./schema";

const messages = {
  title: {
    id: "admin.ops.disclosePayload.title",
    defaultMessage: "Disclose the payload of this run?",
  },
  text: {
    id: "admin.ops.disclosePayload.text",
    defaultMessage:
      "The payload is shown with sensitive fields redacted. Your reason is written to the platform audit.",
  },
  reason: { id: "admin.ops.disclosePayload.reason", defaultMessage: "Reason" },
  reasonHint: {
    id: "admin.ops.disclosePayload.reasonHint",
    defaultMessage: "Saved with the disclosure.",
  },
  reasonRequired: {
    id: "admin.ops.disclosePayload.reasonRequired",
    defaultMessage: "Enter a reason",
  },
  reasonTooLong: {
    id: "admin.ops.disclosePayload.reasonTooLong",
    defaultMessage: "Use at most 512 characters",
  },
  reasonInvalid: {
    id: "admin.ops.disclosePayload.reasonInvalid",
    defaultMessage: "Use one line",
  },
  disclose: { id: "admin.ops.disclosePayload.disclose", defaultMessage: "Disclose" },
};

/** Asks for an audit reason and hands the redacted payload to the run page. */
export const DisclosePayloadModal = () => {
  const intl = useIntl();
  const { runId, onDisclosed } = useModalStackContext().payload as OpsDisclosePayloadModalPayload;
  const { disclose } = useAuditedPayload();
  const { form, errors, submit } = useModalForm<DisclosePayloadFormValues>({
    schema: disclosePayloadSchema,
    defaultValues: { reason: "" },
    trackDirty: false,
    onSubmit: async ({ reason }) => {
      const payload = await disclose(runId, reason);
      onDisclosed({ payload, reason, at: new Date().toISOString() });
    },
  });
  return (
    <ModalDialog
      title={intl.formatMessage(messages.title)}
      description={intl.formatMessage(messages.text)}
      submit={{ label: intl.formatMessage(messages.disclose), onClick: submit }}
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
            maxLength={512}
            aria-invalid={status === "error" || undefined}
          />
        )}
      </RhfField>
    </ModalDialog>
  );
};
