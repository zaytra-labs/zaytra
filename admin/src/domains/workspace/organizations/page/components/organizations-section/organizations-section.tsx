"use client";

import { Button } from "antd";
import { LuBuilding2 as BuildingOutlined, LuPlus as PlusOutlined } from "react-icons/lu";
import { Section } from "zaytra/admin";
import { useStyles } from "../../organizations-page.styles";
import type { OrganizationsSectionProps } from "../../types";
import type { ApiOrganization } from "@/graphql/types";
import { OrganizationItem } from "../organization-item";
import { useIntl, FormattedMessage } from "react-intl";
import { EmptyState } from "zaytra/admin";

export function OrganizationsSection({
  organizations,
  loading = false,
  onOrganizationClick,
  onCreateOrganization,
}: OrganizationsSectionProps) {
  const adminIntl = useIntl();
  const { styles } = useStyles();
  const renderOrganizationList = (orgList: ApiOrganization[]) => {
    if (!orgList.length) {
      return (
        <EmptyState
          icon={<BuildingOutlined />}
          onClick={onCreateOrganization}
          title={
            <FormattedMessage id="admin.workspace.organizations.page.organizationsSection.noOrganizationsFound" />
          }
        />
      );
    }

    return (
      <div className={styles.organizationList}>
        {orgList.map((organization) => (
          <OrganizationItem
            key={organization.id}
            organization={organization}
            onClick={() => onOrganizationClick(organization)}
          />
        ))}
      </div>
    );
  };

  return (
    <Section
      loading={loading}
      title={adminIntl.formatMessage({
        id: "admin.workspace.organizations.page.organizationsSection.organizations",
      })}
      actions={
        <Button
          size="small"
          icon={<PlusOutlined />}
          onClick={onCreateOrganization}
          loading={loading}
        >
          <FormattedMessage id="admin.workspace.organizations.page.organizationsSection.create" />
        </Button>
      }
    >
      {renderOrganizationList(organizations)}
    </Section>
  );
}
