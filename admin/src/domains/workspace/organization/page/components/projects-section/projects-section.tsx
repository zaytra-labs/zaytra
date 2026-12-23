/**
 * @e2eScope Projects
 * @e2e UI-prjl — List the active and the inactive projects apart
 */
"use client";

import { LuFolderKanban, LuPlus } from "react-icons/lu";
import { useIntl } from "react-intl";
import { Badge, Button, DataTable, ErrorState, Section, Text } from "zaytra/admin";
import { ProjectStatus, type ApiProject } from "@/graphql/types";
import { ItemTabs } from "@/ui-kit/item-tabs";
import type { ProjectsSectionProps } from "../../types";

export function ProjectsSection({
  projects,
  loading = false,
  error,
  onRetry,
  onProjectClick,
  onCreateProject,
}: ProjectsSectionProps) {
  const intl = useIntl();
  const label = (id: string) =>
    intl.formatMessage({ id: `admin.workspace.organization.page.projectsSection.${id}` });

  const renderProjects = (status: ProjectStatus) => (
    <DataTable
      label={label("projects")}
      rows={projects.filter((project) => project.status === status)}
      rowKey={(project) => project.id}
      loading={loading && !projects.length}
      onRowClick={onProjectClick}
      empty={label("noProjectsFound")}
      columns={[
        {
          key: "project",
          label: label("project"),
          className: "w-1/2",
          render: (project: ApiProject) => (
            <span className="flex min-w-0 items-center gap-2">
              <LuFolderKanban aria-hidden className="size-4 flex-none" />
              <Text strong truncate>
                {project.displayName}
              </Text>
            </span>
          ),
        },
        {
          key: "handle",
          label: label("handle"),
          render: (project: ApiProject) => (
            <Text tone="secondary" className="font-mono">
              {project.name}
            </Text>
          ),
        },
        {
          key: "status",
          label: label("status"),
          className: "w-[20%]",
          render: (project: ApiProject) =>
            project.status === ProjectStatus.Active ? (
              <Badge variant="success">{label("projectItem.active")}</Badge>
            ) : (
              <Badge variant="muted">{label("projectItem.inactive")}</Badge>
            ),
        },
      ]}
    />
  );

  return (
    <Section
      variant="plain"
      title={label("projects")}
      actions={
        <Button
          variant="outline"
          size="sm"
          type="button"
          data-testid="projects-create-button"
          onClick={onCreateProject}
          disabled={loading}
        >
          <LuPlus aria-hidden />
          {label("create")}
        </Button>
      }
    >
      {error ? (
        <ErrorState description={error.message} onRetry={onRetry} />
      ) : (
        <ItemTabs
          items={[
            {
              key: "active",
              label: label("projectItem.active"),
              children: renderProjects(ProjectStatus.Active),
            },
            {
              key: "inactive",
              label: label("projectItem.inactive"),
              children: renderProjects(ProjectStatus.Inactive),
            },
          ]}
        />
      )}
    </Section>
  );
}
