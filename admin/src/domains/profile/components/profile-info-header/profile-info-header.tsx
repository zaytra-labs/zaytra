"use client";
import type { ApiUser } from "@/graphql/types";
import { EntityInfoHeader } from "@/shared/components/entity-info-header";
import { useIntl } from "react-intl";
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
  return (
    <EntityInfoHeader
      data-testid="profile-info-header"
      title={name}
      titleTestId="profile-name"
      subtitle={`${String(user.email)}${organizationName ? adminIntl.formatMessage({ id: "admin.profile.profileInfoHeader.value0" }, { value0: organizationName }) : ""}`}
      avatar={{
        src: user.avatar?.url,
        fallback: name
          .split(" ")
          .map((word) => word[0])
          .join("")
          .toUpperCase()
          .slice(0, 2),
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
          color: user.emailVerified ? "success" : "warning",
          icon: user.emailVerified ? "circle-check" : undefined,
        },
        ...(user.isAdmin
          ? [
              {
                key: "admin",
                label: adminIntl.formatMessage({
                  id: "admin.profile.profileInfoHeader.admin",
                }),
                color: "blue",
              },
            ]
          : []),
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
                onSelect: onEdit,
              },
            ]
          : []
      }
      actionsTestId="profile-actions-button"
    />
  );
};
