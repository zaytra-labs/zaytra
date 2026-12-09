"use client";

import { useRouter } from "next/navigation";
import { Typography } from "antd";
import type { ApiProject } from "@/graphql/types";
import { useDeleteProject } from "@/domains/workspace";
import { ConfirmError } from "zaytra/admin";
import { DangerZone } from "zaytra/admin";
import { useToast } from "zaytra/admin";
import { useIntl } from "react-intl";

interface ProjectDangerZoneCardProps {
  project: ApiProject;
}

export const ProjectDangerZoneCard = ({ project }: ProjectDangerZoneCardProps) => {
  const adminIntl = useIntl();
  const toast = useToast();
  const router = useRouter();
  const deleteMutation = useDeleteProject();

  const deleteProject = async () => {
    const result = await deleteMutation.deleteProject(project.id);
    if (!result.deletedProjectId || result.userErrors.length > 0) {
      const errorMessage =
        result.userErrors.map(({ message }) => message).join("\n") ||
        deleteMutation.error?.message ||
        adminIntl.formatMessage({
          id: "admin.system.generalSettings.projectDangerZoneCard.deleteFailed",
        });
      throw new ConfirmError(errorMessage);
    }
    toast.success("admin.system.generalSettings.projectDangerZoneCard.projectDeleted");
    router.push("/workspace");
  };

  return (
    <DangerZone
      testId="project-danger-zone-card"
      rows={[
        {
          key: "delete",
          title: adminIntl.formatMessage({
            id: "admin.system.generalSettings.projectDangerZoneCard.deleteProject",
          }),
          description: adminIntl.formatMessage({
            id: "admin.system.generalSettings.projectDangerZoneCard.permanentlyDeleteThisProjectAndAllOfItsDat",
          }),
          actionLabel: adminIntl.formatMessage({
            id: "admin.system.generalSettings.projectDangerZoneCard.deleteProject",
          }),
          testId: "project-delete",
          loading: deleteMutation.loading,
          onAction: deleteProject,
          confirm: {
            kind: "typeToConfirm",
            confirmText: project.name,
            title: adminIntl.formatMessage({
              id: "admin.system.generalSettings.projectDangerZoneCard.deleteProjectPermanently",
            }),
            content: (
              <Typography.Text>
                {adminIntl.formatMessage({
                  id: "admin.system.generalSettings.projectDangerZoneCard.thisPermanentlyDeletes",
                })}
                {project.name}
                {adminIntl.formatMessage({
                  id: "admin.system.generalSettings.projectDangerZoneCard.includingSettingsIntegrationsAndMedia",
                })}{" "}
                {adminIntl.formatMessage({
                  id: "admin.system.generalSettings.projectDangerZoneCard.thereIsNoRecoveryAfterDeletion",
                })}
              </Typography.Text>
            ),
          },
        },
      ]}
    />
  );
};
