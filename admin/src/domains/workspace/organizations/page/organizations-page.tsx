/**
 * @e2eScope Organizations
 * @e2e UI-orgl — Show an empty organization list and load it again after a failure
 * @e2e UI-orgr — Let the installation decide who may create an organization
 * @e2e UI-orgq — Refuse a new organization above the limit of the user
 */
"use client";

import { useCallback } from "react";
import { useRouter } from "next/navigation";
import { FormattedMessage, useIntl } from "react-intl";
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
  DataTable,
  ErrorState,
  Text,
  useToast,
} from "zaytra/admin";
import { DataLayout } from "@/layouts/data";
import { useTenantInstance } from "@/localization/tenant-instance";
import { getInitials } from "@/shared/utils/get-initials";
import type { ApiOrganization } from "@/graphql/types";
import { useCreateOrganization, useOrganizations } from "../../hooks";
import { useCreateOrganizationModal } from "../../modals";
import { OwnershipOffers } from "../../offers";
import { OwnerRecovery } from "../../owner-recovery";

const styles = {
  content: "flex flex-col gap-4",
  name: "flex min-w-0 items-center gap-3",
  avatar: "size-8 flex-none border",
};

export default function OrganizationsPage() {
  const intl = useIntl();
  const router = useRouter();
  const toast = useToast();
  const instance = useTenantInstance();
  const registration = instance?.maintenance ? "CLOSED" : instance?.registration;

  const { organizations, loading, error, refetch } = useOrganizations();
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

  const registrationNotice =
    registration === "CLOSED"
      ? "admin.workspace.registration.closed"
      : registration === "INVITE_ONLY"
        ? "admin.workspace.registration.invitationRequired"
        : null;

  return (
    <DataLayout
      name="organizations"
      fullWidth
      overline={instance?.name}
      title={
        <FormattedMessage id="admin.workspace.organizations.page.organizationsPage.workspace" />
      }
      description={
        <FormattedMessage id="admin.workspace.organizations.page.organizationsPage.manageYourOrganizationsAndTeams" />
      }
      onCreate={registration === "OPEN" && !creating ? handleCreateOrganization : null}
    >
      <div className={styles.content}>
        {registrationNotice ? (
          <p className="m-0 text-sm">{intl.formatMessage({ id: registrationNotice })}</p>
        ) : null}
        {registration && registration !== "CLOSED" ? <OwnershipOffers /> : null}
        <OwnerRecovery />
        {error && !organizations.length ? (
          <ErrorState description={error.message} onRetry={refetch} testId="organizations-error" />
        ) : (
          <DataTable
            label={intl.formatMessage({
              id: "admin.workspace.organizations.page.organizationsSection.organizations",
            })}
            rows={organizations}
            rowKey={(organization) => organization.id}
            loading={loading && !organizations.length}
            onRowClick={handleOrganizationClick}
            empty={
              <FormattedMessage id="admin.workspace.organizations.page.organizationsSection.noOrganizationsFound" />
            }
            columns={[
              {
                key: "organization",
                label: (
                  <FormattedMessage id="admin.workspace.organizations.page.organizationsSection.organization" />
                ),
                className: "w-3/4",
                render: (organization) => (
                  <span className={styles.name}>
                    <Avatar className={styles.avatar}>
                      <AvatarImage src={organization.logo?.url ?? undefined} alt="" />
                      <AvatarFallback className="text-xs text-muted-foreground">
                        {getInitials(organization.displayName)}
                      </AvatarFallback>
                    </Avatar>
                    <span className="flex min-w-0 flex-col">
                      <Text strong truncate>
                        {organization.displayName}
                      </Text>
                      <Text tone="secondary" truncate className="text-xs">
                        {organization.name}
                      </Text>
                    </span>
                  </span>
                ),
              },
              {
                key: "created",
                label: (
                  <FormattedMessage id="admin.workspace.organizations.page.organizationsSection.created" />
                ),
                render: (organization) =>
                  intl.formatDate(organization.createdAt, { dateStyle: "medium" }),
              },
            ]}
          />
        )}
      </div>
    </DataLayout>
  );
}
