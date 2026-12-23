"use client";
import type { ApiOrganization } from "@/graphql/types";
import type { IEntityInfoHeaderMetric } from "@/shared/components/entity-info-header";
import { EntityInfoHeader } from "@/shared/components/entity-info-header";
import { getInitials } from "@/shared/utils/get-initials";
import { useIntl } from "react-intl";
export interface IOrganizationInfoHeaderProps {
  organization: ApiOrganization;
  onEdit?: () => void;
  metrics?: IEntityInfoHeaderMetric[];
}
export const OrganizationInfoHeader = ({
  organization,
  onEdit,
  metrics,
}: IOrganizationInfoHeaderProps) => {
  const adminIntl = useIntl();

  return (
    <EntityInfoHeader
      title={organization.displayName}
      avatar={{
        src: organization.logo?.url,
        fallback: getInitials(organization.displayName),
        icon: "landmark",
        shape: "square",
        onClick: onEdit,
      }}
      metadata={[
        adminIntl.formatMessage(
          { id: "admin.workspace.organization.page.organizationInfoHeader.created" },
          { date: adminIntl.formatDate(organization.createdAt, { dateStyle: "medium" }) },
        ),
      ]}
      identifiers={[
        {
          key: "handle",
          label: adminIntl.formatMessage({
            id: "admin.workspace.organization.page.organizationInfoHeader.slug",
          }),
          value: organization.name,
          displayValue: organization.name,
          mono: true,
        },
      ]}
      quickActions={[
        {
          key: "copy",
          label: adminIntl.formatMessage({
            id: "admin.workspace.organization.page.organizationInfoHeader.copyCurrentAdminUrl",
          }),
          icon: "copy",
          kind: "copy-admin-url",
        },
      ]}
      actions={
        onEdit
          ? [
              {
                key: "edit",
                label: adminIntl.formatMessage({
                  id: "admin.workspace.organization.page.organizationInfoHeader.editOrganization",
                }),
                icon: "edit",
                onSelect: onEdit,
              },
            ]
          : []
      }
      metrics={metrics}
    />
  );
};
