"use client";
import type { ApiOrganization } from "@/graphql/types";
import type { IEntityInfoHeaderMetric } from "@/shared/components/entity-info-header";
import { EntityInfoHeader } from "@/shared/components/entity-info-header";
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
        fallback: organization.displayName
          .split(" ")
          .map((word) => word[0])
          .join("")
          .toUpperCase()
          .slice(0, 2),
        icon: "landmark",
        onClick: onEdit,
      }}
      statuses={[
        {
          key: "active",
          label: adminIntl.formatMessage({
            id: "admin.workspace.organization.page.organizationInfoHeader.active",
          }),
          color: "success",
          icon: "circle-check",
        },
      ]}
      metadata={[
        `Created ${new Date(organization.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}`,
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
          icon: "link",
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
                onSelect: onEdit,
              },
            ]
          : []
      }
      metrics={metrics}
    />
  );
};
