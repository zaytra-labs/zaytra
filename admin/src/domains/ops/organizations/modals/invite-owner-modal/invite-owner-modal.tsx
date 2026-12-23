/**
 * @e2eScope Ops organizations
 * @e2e UI-oinv — Invite an owner, who accepts the organization in the Admin
 * @e2e UI-ooiv — Validate an invitation and list it until it expires
 */
"use client";

import { useIntl } from "react-intl";
import { Input, SelectField } from "zaytra/admin";
import { ModalDialog, useModalForm } from "@/layouts/modals";
import { RhfField } from "@/ui-kit/rhf-field";
import { useEntitlementProfiles } from "../../../profiles/hooks";
import { useInviteOwner } from "../../hooks";
import { inviteOwnerSchema, type InviteOwnerFormValues } from "./schema";

const messages = {
  title: { id: "admin.ops.inviteOwner.title", defaultMessage: "Invite an organization owner" },
  description: {
    id: "admin.ops.inviteOwner.description",
    defaultMessage:
      "The organization is created when the invitee accepts with this verified email.",
  },
  email: { id: "admin.ops.inviteOwner.email", defaultMessage: "Email" },
  handle: { id: "admin.ops.inviteOwner.handle", defaultMessage: "Handle" },
  displayName: { id: "admin.ops.inviteOwner.displayName", defaultMessage: "Display name" },
  profile: { id: "admin.ops.inviteOwner.profile", defaultMessage: "Technical profile" },
  profileOption: {
    id: "admin.ops.inviteOwner.profileOption",
    defaultMessage: "{code} · v{version}",
  },
  send: { id: "admin.ops.inviteOwner.send", defaultMessage: "Send invitation" },
  sent: {
    id: "admin.ops.inviteOwner.sent",
    defaultMessage: "Invitation created. {email} accepts it in the Admin.",
  },
  emailInvalid: { id: "admin.ops.inviteOwner.emailInvalid", defaultMessage: "Enter a valid email" },
  handleInvalid: {
    id: "admin.ops.inviteOwner.handleInvalid",
    defaultMessage: "3 to 64 lowercase letters, digits and hyphens, not at either end",
  },
  displayNameRequired: {
    id: "admin.ops.inviteOwner.displayNameRequired",
    defaultMessage: "Enter a display name",
  },
  profileRequired: {
    id: "admin.ops.inviteOwner.profileRequired",
    defaultMessage: "Choose a profile",
  },
};

export const InviteOwnerModal = () => {
  const intl = useIntl();
  const { published, loading } = useEntitlementProfiles();
  const { inviteOwner } = useInviteOwner();
  const { form, errors, submit } = useModalForm<InviteOwnerFormValues>({
    schema: inviteOwnerSchema,
    defaultValues: { email: "", handle: "", displayName: "", profileCode: "" },
    onSubmit: (values) => inviteOwner(values),
    successMessage: { id: messages.sent.id, values: (values) => ({ email: values.email }) },
  });
  return (
    <ModalDialog
      title={intl.formatMessage(messages.title)}
      description={intl.formatMessage(messages.description)}
      submit={{ label: intl.formatMessage(messages.send), onClick: submit }}
      errors={errors}
    >
      <RhfField
        control={form.control}
        name="email"
        required
        label={intl.formatMessage(messages.email)}
      >
        {({ field, status }) => (
          <Input {...field} type="email" autoFocus aria-invalid={status === "error" || undefined} />
        )}
      </RhfField>
      <RhfField
        control={form.control}
        name="handle"
        required
        label={intl.formatMessage(messages.handle)}
      >
        {({ field, status }) => (
          <Input
            {...field}
            className="font-mono"
            aria-invalid={status === "error" || undefined}
            onChange={(event) => field.onChange(event.target.value.toLowerCase())}
          />
        )}
      </RhfField>
      <RhfField
        control={form.control}
        name="displayName"
        required
        label={intl.formatMessage(messages.displayName)}
      >
        {({ field, status }) => <Input {...field} aria-invalid={status === "error" || undefined} />}
      </RhfField>
      <RhfField
        control={form.control}
        name="profileCode"
        required
        label={intl.formatMessage(messages.profile)}
      >
        {({ field, status }) => (
          <SelectField
            value={field.value || undefined}
            onChange={field.onChange}
            invalid={status === "error"}
            loading={loading}
            options={published.map((profile) => ({
              value: profile.code,
              label: intl.formatMessage(messages.profileOption, {
                code: profile.code,
                version: profile.published,
              }),
            }))}
          />
        )}
      </RhfField>
    </ModalDialog>
  );
};
