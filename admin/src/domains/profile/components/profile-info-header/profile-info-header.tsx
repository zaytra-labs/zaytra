/**
 * @e2eScope Ops operators
 * @e2e SC-op62
 * @e2e UI-oacc — Accept an operator invitation with the code from the email
 */
"use client";
import { AuthError } from "@/domains/auth/protocol";
import { pageSession } from "@/domains/auth/client";
import type { ApiUser } from "@/graphql/types";
import { EntityInfoHeader } from "@/shared/components/entity-info-header";
import { getInitials } from "@/shared/utils/get-initials";
import { useIntl } from "react-intl";
import { Input, ConfirmError, useConfirm, useToast } from "zaytra/admin";
export interface IProfileInfoHeaderProps {
  user: ApiUser;
  organizationName?: string;
  onEdit?: () => void;
}
const getName = (user: ApiUser) =>
  [user.firstName, user.lastName].filter(Boolean).join(" ") || String(user.email).split("@")[0];
export const ProfileInfoHeader = ({ user, organizationName, onEdit }: IProfileInfoHeaderProps) => {
  const adminIntl = useIntl();
  const name = getName(user);
  const confirm = useConfirm();
  const toast = useToast();
  const acceptInvitation = () => {
    let invitationId = "";
    void confirm({
      title: adminIntl.formatMessage({ id: "admin.profile.operator.accept" }),
      content: (
        <Input
          placeholder={adminIntl.formatMessage({ id: "admin.profile.operator.code" })}
          onChange={(event) => {
            invitationId = event.target.value.trim();
          }}
        />
      ),
      async onConfirm() {
        const signal = pageSession.signal;
        try {
          await pageSession.acceptInvitation(invitationId);
          if (!signal.aborted) {
            toast.success("admin.profile.operator.accepted");
          }
        } catch (error) {
          if (signal.aborted) {
            return;
          }
          const id =
            error instanceof AuthError && error.status >= 500
              ? "admin.profile.operator.unavailable"
              : "admin.profile.operator.denied";
          // The dialog stays open with the reason; the user can retry or cancel.
          throw new ConfirmError(adminIntl.formatMessage({ id }));
        }
      },
    });
  };
  return (
    <EntityInfoHeader
      data-testid="profile-info-header"
      title={name}
      titleTestId="profile-name"
      subtitle={`${String(user.email)}${organizationName ? adminIntl.formatMessage({ id: "admin.profile.profileInfoHeader.value0" }, { value0: organizationName }) : ""}`}
      avatar={{
        src: user.avatar?.url,
        fallback: getInitials(name),
        icon: "user",
        onClick: onEdit,
        testId: "profile-avatar",
      }}
      statuses={[
        {
          key: "verified",
          label: user.emailVerified
            ? adminIntl.formatMessage({ id: "admin.profile.profileInfoHeader.verified" })
            : adminIntl.formatMessage({ id: "admin.profile.profileInfoHeader.unverified" }),
          variant: user.emailVerified ? "success" : "warning",
          icon: user.emailVerified ? "circle-check" : undefined,
        },
      ]}
      identifiers={[
        {
          key: "id",
          label: adminIntl.formatMessage({
            id: "admin.profile.profileInfoHeader.id",
          }),
          value: user.id,
          displayValue: user.id.slice(0, 8),
          mono: true,
        },
      ]}
      actions={
        onEdit
          ? [
              {
                key: "edit",
                label: adminIntl.formatMessage({
                  id: "admin.profile.profileInfoHeader.editProfile",
                }),
                icon: "edit",
                onSelect: onEdit,
              },
              ...(user.emailVerified
                ? [
                    {
                      key: "accept-operator-invitation",
                      label: adminIntl.formatMessage({ id: "admin.profile.operator.accept" }),
                      onSelect: acceptInvitation,
                    },
                  ]
                : []),
            ]
          : []
      }
      actionsTestId="profile-actions-button"
    />
  );
};
