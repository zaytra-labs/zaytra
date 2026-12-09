"use client";

import { useCallback } from "react";
import { useRouter } from "next/navigation";
import { Typography } from "antd";
import { useToast } from "zaytra/admin";
import { SettingsLayout } from "../../layout";
import { OrganizationsSection } from "./components";
import { useOrganizations, useCreateOrganization } from "../../hooks";
import { useCreateOrganizationModal } from "../../modals";
import type { ApiOrganization } from "@/graphql/types";
import { useStyles } from "./organizations-page.styles";
import { FormattedMessage } from "react-intl";

export default function OrganizationsPage() {
  const router = useRouter();
  const { styles } = useStyles();
  const toast = useToast();

  const { organizations, loading, refetch } = useOrganizations();
  const { createOrganization, loading: creating } = useCreateOrganization();
  const { push: openCreateModal } = useCreateOrganizationModal();

  const handleOrganizationClick = useCallback(
    (organization: ApiOrganization) => {
      router.push(`/workspace/${organization.name}`);
    },
    [router],
  );

  const handleCreateOrganization = useCallback(() => {
    openCreateModal({
      onCreate: async ({ name, displayName }: { name: string; displayName: string }) => {
        const { organization, userErrors } = await createOrganization({
          name,
          displayName,
        });

        if (userErrors.length > 0) {
          return { userErrors };
        }

        if (organization) {
          toast.success(
            "admin.workspace.organizations.page.organizationsPage.organizationCreatedSuccessfully",
          );
          refetch();
          router.push(`/workspace/${organization.name}`);
        }
      },
    });
  }, [openCreateModal, createOrganization, refetch, router, toast]);

  return (
    <SettingsLayout name="organizations">
      <div className={styles.pageHeader}>
        <Typography.Title level={2} className={styles.pageTitle}>
          <FormattedMessage id="admin.workspace.organizations.page.organizationsPage.workspace" />
        </Typography.Title>
        <Typography.Text className={styles.pageDescription}>
          <FormattedMessage id="admin.workspace.organizations.page.organizationsPage.manageYourOrganizationsAndTeams" />
        </Typography.Text>
      </div>

      <OrganizationsSection
        organizations={organizations}
        loading={loading || creating}
        onOrganizationClick={handleOrganizationClick}
        onCreateOrganization={handleCreateOrganization}
      />
    </SettingsLayout>
  );
}
