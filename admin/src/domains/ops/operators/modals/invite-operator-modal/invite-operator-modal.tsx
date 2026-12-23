"use client";

import { useMemo } from "react";
import { useIntl } from "react-intl";
import { Input, SelectField } from "zaytra/admin";
import { ModalDialog, useModalForm } from "@/layouts/modals";
import { RhfField } from "@/ui-kit/rhf-field";
import { useOperatorSession } from "../../../shared/session/operator-session";
import { useOperatorCommands } from "../../hooks";
import { BUILT_IN_ROLE_NAMES } from "../../lib";
import {
  PERMANENT,
  inviteOperatorSchema,
  type AccessPeriod,
  type InviteOperatorFormValues,
} from "./schema";

const messages = {
  title: { id: "admin.ops.inviteOperator.title", defaultMessage: "Invite an operator" },
  text: {
    id: "admin.ops.inviteOperator.text",
    defaultMessage:
      "The invitation is bound to the user's verified email and expires if not accepted. They accept it in Admin.",
  },
  userId: { id: "admin.ops.inviteOperator.userId", defaultMessage: "User ID" },
  userIdHint: {
    id: "admin.ops.inviteOperator.userIdHint",
    defaultMessage: "Platform user ID of the person.",
  },
  userRequired: { id: "admin.ops.inviteOperator.userRequired", defaultMessage: "Enter a user ID" },
  notSelf: { id: "admin.ops.inviteOperator.notSelf", defaultMessage: "You cannot invite yourself" },
  role: { id: "admin.ops.inviteOperator.role", defaultMessage: "Role" },
  roleRequired: { id: "admin.ops.inviteOperator.roleRequired", defaultMessage: "Choose a role" },
  purpose: { id: "admin.ops.inviteOperator.purpose", defaultMessage: "Purpose" },
  purposeHint: {
    id: "admin.ops.inviteOperator.purposeHint",
    defaultMessage:
      "Why this person needs access, for example a ticket number. Recorded in the audit log.",
  },
  purposeRequired: {
    id: "admin.ops.inviteOperator.purposeRequired",
    defaultMessage: "Enter a purpose",
  },
  purposeTooLong: {
    id: "admin.ops.inviteOperator.purposeTooLong",
    defaultMessage: "Use at most 240 characters",
  },
  purposeInvalid: {
    id: "admin.ops.inviteOperator.purposeInvalid",
    defaultMessage: "Use one line without email addresses",
  },
  period: { id: "admin.ops.inviteOperator.period", defaultMessage: "Access period" },
  periodHint: {
    id: "admin.ops.inviteOperator.periodHint",
    defaultMessage: "Starts when the invitation is accepted. Access ends by itself.",
  },
  permanentOwner: {
    id: "admin.ops.inviteOperator.permanentOwner",
    defaultMessage: "Only an Owner can have permanent access",
  },
  period8: { id: "admin.ops.inviteOperator.period8", defaultMessage: "8 hours" },
  period24: { id: "admin.ops.inviteOperator.period24", defaultMessage: "24 hours" },
  period720: { id: "admin.ops.inviteOperator.period720", defaultMessage: "30 days" },
  period2160: { id: "admin.ops.inviteOperator.period2160", defaultMessage: "90 days" },
  period8760: { id: "admin.ops.inviteOperator.period8760", defaultMessage: "1 year" },
  periodPermanent: {
    id: "admin.ops.inviteOperator.periodPermanent",
    defaultMessage: "Permanent (Owner only)",
  },
  send: { id: "admin.ops.inviteOperator.send", defaultMessage: "Send invitation" },
  sent: { id: "admin.ops.inviteOperator.sent", defaultMessage: "Invitation sent" },
};

const periods: { value: AccessPeriod; label: { id: string; defaultMessage: string } }[] = [
  { value: "8", label: messages.period8 },
  { value: "24", label: messages.period24 },
  { value: "720", label: messages.period720 },
  { value: "2160", label: messages.period2160 },
  { value: "8760", label: messages.period8760 },
  { value: PERMANENT, label: messages.periodPermanent },
];

export const InviteOperatorModal = () => {
  const intl = useIntl();
  const { operator } = useOperatorSession();
  const { inviteOperator } = useOperatorCommands();
  const schema = useMemo(() => inviteOperatorSchema(operator?.userId), [operator?.userId]);
  const { form, errors, submit } = useModalForm<InviteOperatorFormValues>({
    schema,
    defaultValues: { userId: "", role: "Support", purpose: "", period: "2160" },
    onSubmit: ({ userId, role, purpose, period }) =>
      inviteOperator({
        userId,
        role,
        purpose,
        expiresInHours: period === PERMANENT ? null : Number(period),
      }),
    successMessage: messages.sent.id,
  });
  return (
    <ModalDialog
      title={intl.formatMessage(messages.title)}
      description={intl.formatMessage(messages.text)}
      submit={{ label: intl.formatMessage(messages.send), onClick: submit }}
      errors={errors}
    >
      <RhfField
        control={form.control}
        name="userId"
        required
        label={intl.formatMessage(messages.userId)}
        help={intl.formatMessage(messages.userIdHint)}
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
      <RhfField
        control={form.control}
        name="role"
        required
        label={intl.formatMessage(messages.role)}
      >
        {({ field }) => (
          <SelectField
            value={field.value}
            onChange={field.onChange}
            options={BUILT_IN_ROLE_NAMES.map((role) => ({ value: role, label: role }))}
          />
        )}
      </RhfField>
      <RhfField
        control={form.control}
        name="purpose"
        required
        label={intl.formatMessage(messages.purpose)}
        help={intl.formatMessage(messages.purposeHint)}
      >
        {({ field, status }) => (
          <Input {...field} maxLength={240} aria-invalid={status === "error" || undefined} />
        )}
      </RhfField>
      <RhfField
        control={form.control}
        name="period"
        required
        label={intl.formatMessage(messages.period)}
        help={intl.formatMessage(messages.periodHint)}
      >
        {({ field }) => (
          <SelectField
            value={field.value}
            onChange={field.onChange}
            options={periods.map(({ value, label }) => ({
              value,
              label: intl.formatMessage(label),
            }))}
          />
        )}
      </RhfField>
    </ModalDialog>
  );
};
