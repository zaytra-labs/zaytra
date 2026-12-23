"use client";

import { useRouter } from "next/navigation";
import type { ApiProject } from "@/graphql/types";
import { useDeleteProject } from "@/domains/workspace";
import { ConfirmError, Text, DangerZone, useToast } from "zaytra/admin";
import { LuTrash2 } from "react-icons/lu";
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
    if (!result.projectId || result.userErrors.length > 0) {
      const errorMessage =
        result.userErrors.map(({ message }) => message).join("\n") ||
        deleteMutation.error?.message ||
        adminIntl.formatMessage({
          id: "admin.system.generalSettings.projectDangerZoneCard.deleteFailed",
        });
      throw new ConfirmError(errorMessage);
    }
    toast.success("admin.system.generalSettings.projectDangerZoneCard.deletionRequested");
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
            id: "admin.system.generalSettings.projectDangerZoneCard.recoveryWindow",
          }),
          actionLabel: adminIntl.formatMessage({
            id: "admin.system.generalSettings.projectDangerZoneCard.deleteProject",
          }),
          icon: <LuTrash2 />,
          testId: "project-delete",
          loading: deleteMutation.loading,
          onAction: deleteProject,
          confirm: {
            kind: "typeToConfirm",
            confirmText: project.name,
            title: adminIntl.formatMessage({
              id: "admin.system.generalSettings.projectDangerZoneCard.requestDeletion",
            }),
            content: (
              <Text>
                {adminIntl.formatMessage(
                  {
                    id: "admin.system.generalSettings.projectDangerZoneCard.confirmRequest",
                  },
                  { name: project.name },
                )}
              </Text>
            ),
          },
        },
      ]}
    />
  );
};
