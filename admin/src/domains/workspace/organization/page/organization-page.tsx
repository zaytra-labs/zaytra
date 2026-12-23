/**
 * @e2eScope Organizations
 * @e2e UI-orgn — Show that an organization does not exist or is not available
 * @e2e UI-orgh — Show the numbers and the limits of the organization and copy its link
 * @e2e UI-owpr — Propose the transfer from a verified owner and refuse an unverified one
 */
"use client";
import { WorkspaceExtensions } from "@/domains/apps/runtime/workspace-extensions";
import { OwnershipOffers, Capacity } from "../../offers";
import { OrganizationHistory } from "@/domains/audit/components/organization-history";

import { useGrantMemberAccess } from "../../hooks/use-grant-member-access";
import { useOrganizationMembers } from "../../hooks/use-organization-members";
import { useCallback, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { LuSend, LuTrash2 } from "react-icons/lu";
import {
  useToast,
  DangerZone,
  EmptyState,
  ErrorState,
  useConfirm,
  SkeletonParagraph,
  SelectField,
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "zaytra/admin";
import { useCurrentUser } from "@/domains/auth/hooks";
import { useBreadcrumbs } from "@/layouts/shell";
import { SettingsLayout } from "../../layout";

import {
  useDeleteOrganizationModal,
  useEditOrganizationModal,
  useInviteMemberModal,
  useRoleModal,
  useCreateProjectModal,
  type ICreateProjectModalPayload,
} from "../../modals";
import {
  useOrganization,
  useProjects,
  useUpdateOrganization,
  useDeleteOrganization,
  useCreateProject,
  useRemoveMember,
  useRemoveMemberAccess,
  useTransferOwnership,
  useChangeMemberRole,
  useCreateRole,
  useUpdateRole,
  useDeleteRole,
} from "../../hooks";
import type { ApiRole, ApiProject, ApiRolePermissionInput } from "@/graphql/types";
import type { ModulePageProps } from "@/registry";
import {
  ProjectsSection,
  MembersSection,
  RolesSection,
  OrganizationInfoHeader,
} from "./components";
import { useIntl, FormattedMessage } from "react-intl";

export default function OrganizationPage({ pathParams }: ModulePageProps) {
  const adminIntl = useIntl();
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const orgName = pathParams.orgName as string;
  const { user } = useCurrentUser();
  const { push: pushDeleteModal } = useDeleteOrganizationModal();
  const { push: pushEditOrganizationModal } = useEditOrganizationModal();
  const { push: pushInviteModal } = useInviteMemberModal();
  const { push: pushRoleModal } = useRoleModal();
  const { push: pushCreateProjectModal } = useCreateProjectModal();

  const {
    organization,
    loading: orgLoading,
    error: orgError,
    refetch: refetchOrg,
  } = useOrganization(orgName);

  const {
    projects,
    loading: projectsLoading,
    error: projectsError,
    refetch: refetchProjects,
  } = useProjects({
    organizationId: organization?.id ?? "",
    skip: !organization?.id,
  });

  const { updateOrganization } = useUpdateOrganization();
  const { deleteOrganization } = useDeleteOrganization();
  const { createProject } = useCreateProject();
  const { removeMember } = useRemoveMember();
  const { removeMemberAccess } = useRemoveMemberAccess();
  const { transferOwnership, loading: transferring } = useTransferOwnership();
  const [transfer, setTransfer] = useState<{ organizationId: string; userId?: string }>();
  const { changeMemberRole } = useChangeMemberRole();
  const { createRole } = useCreateRole();
  const { updateRole } = useUpdateRole();
  const { deleteRole } = useDeleteRole();

  const { grantMemberAccess } = useGrantMemberAccess();
  const roster = useOrganizationMembers(organization?.id);
  const { members } = roster;
  const roles = useMemo(
    () => organization?.membership?.roles ?? [],
    [organization?.membership?.roles],
  );
  const availableResources = useMemo(
    () => organization?.membership?.availableResources ?? [],
    [organization?.membership?.availableResources],
  );

  const memberCount = roster.totalCount;
  const roleCount = roles.length;
  const projectsCount = projects.length;

  const loading = orgLoading || projectsLoading;
  useBreadcrumbs([{ label: organization?.displayName }]);

  const handleEditOrganization = useCallback(() => {
    if (!organization) {
      return;
    }
    pushEditOrganizationModal({
      organizationId: organization.id,
      displayName: organization.displayName,
      slug: organization.name,
      currentLogo: organization.logo?.url ?? null,
      currentLogoId: organization.logo?.id ?? null,
      onSave: async (values: { displayName: string; slug: string; logoId: string | null }) => {
        // Update organization info
        const { userErrors } = await updateOrganization(organization.id, {
          fields: {
            displayName: values.displayName,
            name: values.slug,
            logoId: values.logoId,
          },
        });

        if (userErrors.length > 0) {
          return { userErrors };
        }

        if (values.slug !== organization.name) {
          router.replace(`/workspace/${encodeURIComponent(values.slug)}`);
          return;
        }
        await refetchOrg();
      },
    });
  }, [organization, pushEditOrganizationModal, updateOrganization, refetchOrg, router]);

  const handleDeleteOrganization = useCallback(() => {
    if (!organization) {
      return;
    }
    pushDeleteModal({
      organizationName: organization.displayName,
      organizationSlug: organization.name,
      onDelete: async () => {
        const { userErrors } = await deleteOrganization(organization.id, organization.name);

        if (userErrors.length > 0) {
          return { userErrors };
        }

        router.push("/workspace");
      },
    });
  }, [organization, pushDeleteModal, deleteOrganization, router]);

  const eligible = members.filter((member) => !member.isOwner && member.role === "admin");
  const recipient = eligible.find((member) => member.user.id === transfer?.userId);
  const handleTransferOwnership = async () => {
    if (!organization || transfer?.organizationId !== organization.id || !recipient) {
      return;
    }
    try {
      const payload = await transferOwnership(organization.id, recipient.user.id);
      if (!payload) {
        return;
      }
      if (payload.userErrors.length) {
        toast.error(
          payload.userErrors[0]?.code === "FORBIDDEN"
            ? "admin.workspace.ownership.ownerRequired"
            : "admin.workspace.ownership.ineligible",
        );
        return;
      }
      setTransfer(undefined);
      toast.success("admin.workspace.ownership.proposed");
    } catch {
      toast.error("admin.workspace.ownership.unknownProposal");
    }
  };

  const handleRevokeRole = async (userId: string) => {
    if (!organization) {
      return;
    }
    const result = await removeMemberAccess(organization.id, userId, "org");
    if (toast.userErrors(result.userErrors) || !result.changed) {
      return;
    }
    toast.success("admin.workspace.organization.page.organizationPage.memberRoleUpdated");
  };

  const handleProjectClick = useCallback(
    (project: ApiProject) => {
      // The project's general settings are its home page: every project has them, whatever
      // service and App modules are installed.
      router.push(`/${organization?.name}/${project.name}/system/settings/general`);
    },
    [router, organization?.name],
  );

  const handleCreateProject = useCallback(() => {
    if (!organization) {
      return;
    }
    pushCreateProjectModal({
      onCreate: async (
        values: Parameters<NonNullable<ICreateProjectModalPayload["onCreate"]>>[0],
      ) => {
        const { project, userErrors } = await createProject({
          organizationId: organization.id,
          name: values.name,
          displayName: values.displayName,
        });

        if (userErrors.length > 0) {
          return { userErrors };
        }

        if (project) {
          toast.success(
            adminIntl.formatMessage(
              { id: "admin.workspace.organization.page.organizationPage.projectCreated" },
              { name: values.displayName },
            ),
          );
        }
      },
    });
  }, [organization, pushCreateProjectModal, createProject, toast, adminIntl]);

  const handleInviteMember = useCallback(() => {
    if (!organization) {
      return;
    }
    pushInviteModal({
      organizationId: organization.id,
      roles,
    });
  }, [organization, pushInviteModal, roles]);

  const handleChangeRole = useCallback(
    async (memberId: string, roleName: string) => {
      if (!organization) {
        return;
      }
      const member = members.find((m) => m.id === memberId);
      if (!member?.user?.id) {
        return;
      }

      const { userErrors, changed } = await (member.role ? changeMemberRole : grantMemberAccess)(
        organization.id,
        member.user.id,
        "org",
        roleName,
      );

      if (toast.userErrors(userErrors)) {
        return;
      }

      if (changed) {
        toast.success("admin.workspace.organization.page.organizationPage.memberRoleUpdated");
      }
      refetchOrg();
    },
    [organization, members, changeMemberRole, grantMemberAccess, refetchOrg, toast],
  );

  const handleRemoveMember = useCallback(
    async (memberId: string) => {
      if (!organization) {
        return;
      }
      const member = members.find((m) => m.id === memberId);
      if (!member?.user?.id) {
        return;
      }

      const { userErrors, changed } = await removeMember(organization.id, member.user.id);

      if (toast.userErrors(userErrors)) {
        return;
      }

      if (changed) {
        toast.success("admin.workspace.organization.page.organizationPage.memberRemoved");
      }
      refetchOrg();
    },
    [organization, members, removeMember, refetchOrg, toast],
  );

  const handleCreateRole = useCallback(() => {
    if (!organization) {
      return;
    }
    pushRoleModal({
      mode: "create",
      organizationId: organization.id,
      domain: "org",
      availableResources,
      onCreate: async (input: {
        name: string;
        displayName: string;
        description?: string;
        permissions: ApiRolePermissionInput[];
        organizationId: string;
        domain: string;
      }) => {
        const { userErrors } = await createRole({
          organizationId: input.organizationId,
          domain: input.domain,
          name: input.name,
          displayName: input.displayName,
          description: input.description,
          permissions: input.permissions,
        });

        if (userErrors.length > 0) {
          return { userErrors };
        }

        refetchOrg();
      },
    });
  }, [organization, pushRoleModal, createRole, refetchOrg, availableResources]);

  const handleEditRole = useCallback(
    (role: ApiRole) => {
      if (!organization) {
        return;
      }
      // Use view mode for system roles, edit mode for custom roles
      const mode = role.isSystem ? "view" : "edit";
      pushRoleModal({
        mode,
        organizationId: organization.id,
        domain: "org",
        role,
        availableResources,
        onUpdate: async (input: {
          displayName?: string;
          description?: string;
          permissions?: ApiRolePermissionInput[];
        }) => {
          const { userErrors } = await updateRole({
            id: role.id,
            organizationId: organization.id,
            displayName: input.displayName,
            description: input.description,
            permissions: input.permissions,
          });

          if (userErrors.length > 0) {
            return { userErrors };
          }

          refetchOrg();
        },
      });
    },
    [organization, pushRoleModal, updateRole, refetchOrg, availableResources],
  );

  const handleDeleteRole = useCallback(
    (roleId: string) => {
      if (!organization) {
        return;
      }
      const role = roles.find((r) => r.id === roleId);

      void confirm({
        kind: "destructive",
        title: adminIntl.formatMessage({
          id: "admin.workspace.organization.page.organizationPage.deleteRole",
        }),
        content: adminIntl.formatMessage(
          { id: "admin.workspace.organization.page.organizationPage.deleteRoleContent" },
          { name: role?.displayName },
        ),
        okText: adminIntl.formatMessage({
          id: "admin.workspace.organization.page.organizationPage.delete",
        }),
        onConfirm: async () => {
          const { userErrors } = await deleteRole(roleId, organization.id);

          if (toast.userErrors(userErrors)) {
            return;
          }

          toast.success("admin.workspace.organization.page.organizationPage.roleDeleted");
          refetchOrg();
        },
      });
    },
    [organization, roles, deleteRole, refetchOrg, confirm, toast, adminIntl],
  );

  if (loading && !organization) {
    return (
      <SettingsLayout name="organization">
        <SkeletonParagraph rows={4} />
      </SettingsLayout>
    );
  }

  if (!organization) {
    return (
      <SettingsLayout name="organization">
        {orgError ? (
          <ErrorState description={orgError.message} onRetry={refetchOrg} />
        ) : (
          <EmptyState
            heading
            title={
              <FormattedMessage id="admin.workspace.organization.page.organizationPage.organizationNotFound" />
            }
          />
        )}
      </SettingsLayout>
    );
  }

  return (
    <SettingsLayout name="organization">
      <OrganizationInfoHeader
        organization={organization}
        onEdit={handleEditOrganization}
        metrics={[
          {
            key: "projects",
            label: adminIntl.formatMessage({
              id: "admin.workspace.organization.page.organizationPage.projects",
            }),
            value: projectsCount,
            tooltip: adminIntl.formatMessage({
              id: "admin.workspace.organization.page.organizationPage.totalNumberOfProjectsInOrganization",
            }),
          },
          {
            key: "members",
            label: adminIntl.formatMessage({
              id: "admin.workspace.organization.page.organizationPage.members",
            }),
            value: memberCount,
            tooltip: adminIntl.formatMessage({
              id: "admin.workspace.organization.page.organizationPage.totalTeamMembers",
            }),
          },
          {
            key: "roles",
            label: adminIntl.formatMessage({
              id: "admin.workspace.organization.page.organizationPage.roles",
            }),
            value: roleCount,
            tooltip: adminIntl.formatMessage({
              id: "admin.workspace.organization.page.organizationPage.customRolesDefined",
            }),
          },
        ]}
      />

      <OwnershipOffers organization={{ id: organization.id, name: organization.name }} />

      <WorkspaceExtensions
        key={`extensions:${organization.id}`}
        organizationId={organization.id}
        orgName={organization.name}
        label={adminIntl.formatMessage({
          id: "admin.workspace.organization.page.organizationPage.organization",
        })}
      >
        <ProjectsSection
          projects={projects}
          loading={projectsLoading}
          error={projectsError}
          onRetry={refetchProjects}
          onProjectClick={handleProjectClick}
          onCreateProject={handleCreateProject}
        />

        <MembersSection
          {...roster}
          roles={roles}
          loading={orgLoading || roster.loading}
          onInviteMember={handleInviteMember}
          onChangeRole={handleChangeRole}
          onRevokeRole={handleRevokeRole}
          onRemoveMember={handleRemoveMember}
        />

        <RolesSection
          roles={roles}
          loading={orgLoading}
          onCreateRole={handleCreateRole}
          onEditRole={handleEditRole}
          onDeleteRole={handleDeleteRole}
        />

        <Dialog
          open={transfer?.organizationId === organization.id}
          onOpenChange={(open) => {
            if (!open && !transferring) {
              setTransfer(undefined);
            }
          }}
        >
          <DialogContent
            className="sm:max-w-[520px]"
            closeLabel={adminIntl.formatMessage({ id: "admin.core.modalHeader.closeModal" })}
          >
            <DialogHeader>
              <DialogTitle className="text-lg font-semibold">
                {adminIntl.formatMessage({
                  id: "admin.workspace.organization.page.organizationPage.transferOwnership",
                })}
              </DialogTitle>
            </DialogHeader>
            <div className="flex flex-col gap-2">
              <FormattedMessage id="admin.workspace.organization.page.organizationPage.selectAdminOnPage" />
              <SelectField
                value={recipient?.user.id}
                options={eligible.map(({ user }) => ({ value: user.id, label: user.email }))}
                onChange={(userId) => setTransfer({ organizationId: organization.id, userId })}
              />
            </div>
            <DialogFooter>
              <Button variant="outline" type="button" onClick={() => setTransfer(undefined)}>
                {adminIntl.formatMessage({ id: "admin.core.confirm.cancel" })}
              </Button>
              <Button
                variant="destructive"
                type="button"
                disabled={!recipient}
                loading={transferring}
                onClick={() => void handleTransferOwnership()}
              >
                {adminIntl.formatMessage({
                  id: "admin.workspace.organization.page.organizationPage.transfer",
                })}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Capacity />
        <OrganizationHistory organizationId={organization.id} key={organization.id} />
        {/* IAM accepts both commands only from the owner. */}
        {roster.viewerIsOwner && (
          <DangerZone
            rows={[
              {
                key: "transfer",
                confirmDisabled: true,
                title: adminIntl.formatMessage({
                  id: "admin.workspace.organization.page.organizationPage.transferOwnership",
                }),
                description: adminIntl.formatMessage({
                  id: "admin.workspace.organization.page.organizationPage.transferThisOrganizationToAnotherAdminMemb",
                }),
                actionLabel: adminIntl.formatMessage({
                  id: "admin.workspace.organization.page.organizationPage.transfer",
                }),
                icon: <LuSend />,
                onAction: () => setTransfer({ organizationId: organization.id }),
              },
              {
                key: "delete",
                confirmDisabled: true,
                // The deletion also needs a verified address.
                disabled: !user?.emailVerified,
                title: adminIntl.formatMessage({
                  id: "admin.workspace.organization.page.organizationPage.deleteOrganization",
                }),
                description: adminIntl.formatMessage({
                  id: user?.emailVerified
                    ? "admin.workspace.organization.page.organizationPage.organizationRecoveryWindow"
                    : "admin.workspace.organization.page.organizationPage.deleteNeedsVerifiedEmail",
                }),
                actionLabel: adminIntl.formatMessage({
                  id: "admin.workspace.organization.page.organizationPage.delete",
                }),
                icon: <LuTrash2 />,
                onAction: handleDeleteOrganization,
              },
            ]}
          />
        )}
      </WorkspaceExtensions>
    </SettingsLayout>
  );
}
