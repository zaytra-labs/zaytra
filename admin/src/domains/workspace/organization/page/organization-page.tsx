"use client";

import { useCallback, useMemo } from "react";
import { useRouter } from "next/navigation";
import { Skeleton } from "antd";
import { useToast } from "zaytra/admin";
import { SettingsLayout } from "../../layout";
import { DangerZone } from "zaytra/admin";
import { EmptyState } from "zaytra/admin";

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
import { useConfirm } from "zaytra/admin";

export default function OrganizationPage({ pathParams }: ModulePageProps) {
  const adminIntl = useIntl();
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const orgName = pathParams.orgName as string;
  const { push: pushDeleteModal } = useDeleteOrganizationModal();
  const { push: pushEditOrganizationModal } = useEditOrganizationModal();
  const { push: pushInviteModal } = useInviteMemberModal();
  const { push: pushRoleModal } = useRoleModal();
  const { push: pushCreateProjectModal } = useCreateProjectModal();

  const { organization, loading: orgLoading, refetch: refetchOrg } = useOrganization(orgName);

  const { projects, loading: projectsLoading } = useProjects({
    organizationId: organization?.id ?? "",
    skip: !organization?.id,
  });

  const { updateOrganization } = useUpdateOrganization();
  const { deleteOrganization } = useDeleteOrganization();
  const { createProject } = useCreateProject();
  const { removeMember } = useRemoveMember();
  const { changeMemberRole } = useChangeMemberRole();
  const { createRole } = useCreateRole();
  const { updateRole } = useUpdateRole();
  const { deleteRole } = useDeleteRole();

  const members = useMemo(
    () => organization?.membership?.members ?? [],
    [organization?.membership?.members],
  );
  const roles = useMemo(
    () => organization?.membership?.roles ?? [],
    [organization?.membership?.roles],
  );
  const availableResources = useMemo(
    () => organization?.membership?.availableResources ?? [],
    [organization?.membership?.availableResources],
  );

  const memberCount = members.length;
  const roleCount = roles.length;
  const projectsCount = projects.length;

  const loading = orgLoading || projectsLoading;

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

        // Logo is already uploaded via useAvatarUpload in the modal
        // Just refetch to get updated data
        refetchOrg();
      },
    });
  }, [organization, pushEditOrganizationModal, updateOrganization, refetchOrg]);

  const handleDeleteOrganization = useCallback(() => {
    if (!organization) {
      return;
    }
    pushDeleteModal({
      organizationName: organization.displayName,
      organizationSlug: organization.name,
      onDelete: async () => {
        const { userErrors } = await deleteOrganization(organization.id);

        if (userErrors.length > 0) {
          return { userErrors };
        }

        router.push("/workspace");
      },
    });
  }, [organization, pushDeleteModal, deleteOrganization, router]);

  const handleTransferOwnership = useCallback(() => {
    toast.info(
      "admin.workspace.organization.page.organizationPage.transferOwnershipModalWouldOpen",
    );
  }, [toast]);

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
          name: values.name.toLowerCase().replace(/\s+/g, "-"),
          displayName: values.name,
          locales: values.locales,
        });

        if (userErrors.length > 0) {
          // Server errors go to a shared banner: the field may be on another wizard step
          return { userErrors: userErrors.map((err) => ({ message: err.message })) };
        }

        if (project) {
          toast.success(
            adminIntl.formatMessage(
              { id: "admin.workspace.organization.page.organizationPage.projectCreated" },
              { name: values.name },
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

      const { userErrors } = await changeMemberRole(
        organization.id,
        member.user.id,
        "org",
        roleName,
      );

      if (toast.userErrors(userErrors)) {
        return;
      }

      toast.success("admin.workspace.organization.page.organizationPage.memberRoleUpdated");
      refetchOrg();
    },
    [organization, members, changeMemberRole, refetchOrg, toast],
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

      const { userErrors } = await removeMember(organization.id, member.user.id);

      if (toast.userErrors(userErrors)) {
        return;
      }

      toast.success("admin.workspace.organization.page.organizationPage.memberRemoved");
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
        <Skeleton active paragraph={{ rows: 4 }} />
      </SettingsLayout>
    );
  }

  if (!organization) {
    return (
      <SettingsLayout name="organization">
        <EmptyState
          title={
            <FormattedMessage id="admin.workspace.organization.page.organizationPage.organizationNotFound" />
          }
        />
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

      <ProjectsSection
        projects={projects}
        loading={projectsLoading}
        onProjectClick={handleProjectClick}
        onCreateProject={handleCreateProject}
      />

      <MembersSection
        members={members}
        roles={roles}
        loading={orgLoading}
        onInviteMember={handleInviteMember}
        onChangeRole={handleChangeRole}
        onRemoveMember={handleRemoveMember}
      />

      <RolesSection
        roles={roles}
        loading={orgLoading}
        onCreateRole={handleCreateRole}
        onEditRole={handleEditRole}
        onDeleteRole={handleDeleteRole}
      />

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
            onAction: handleTransferOwnership,
          },
          {
            key: "delete",
            confirmDisabled: true,
            title: adminIntl.formatMessage({
              id: "admin.workspace.organization.page.organizationPage.deleteOrganization",
            }),
            description: adminIntl.formatMessage({
              id: "admin.workspace.organization.page.organizationPage.permanentlyDeleteThisOrganizationAndAllIts",
            }),
            actionLabel: adminIntl.formatMessage({
              id: "admin.workspace.organization.page.organizationPage.delete",
            }),
            onAction: handleDeleteOrganization,
          },
        ]}
      />
    </SettingsLayout>
  );
}
