"use client";

import { useState, useMemo } from "react";
import { Button, Tabs } from "antd";
import { LuPlus as PlusOutlined, LuFolderKanban as ProjectOutlined } from "react-icons/lu";
import { EmptyState } from "zaytra/admin";
import { Section } from "zaytra/admin";
import { ProjectStatus, type ApiProject } from "@/graphql/types";
import { useStyles } from "../../organization-page.styles";
import type { ProjectsSectionProps } from "../../types";
import { ProjectItem } from "./project-item";
import { useIntl } from "react-intl";

export function ProjectsSection({
  projects,
  loading = false,
  onProjectClick,
  onCreateProject,
}: ProjectsSectionProps) {
  const adminIntl = useIntl();
  const { styles } = useStyles();
  const [activeTab, setActiveTab] = useState("active");

  const activeProjects = useMemo(
    () => projects.filter((s) => s.status === ProjectStatus.Active),
    [projects],
  );
  const inactiveProjects = useMemo(
    () => projects.filter((s) => s.status === ProjectStatus.Inactive),
    [projects],
  );

  const renderProjectList = (projectList: ApiProject[]) => {
    if (!projectList.length) {
      return (
        <EmptyState
          icon={<ProjectOutlined />}
          onClick={onCreateProject}
          title={adminIntl.formatMessage({
            id: "admin.workspace.organization.page.projectsSection.noProjectsFound",
          })}
        />
      );
    }

    return (
      <div className={styles.projectList}>
        {projectList.map((project) => (
          <ProjectItem key={project.id} project={project} onClick={() => onProjectClick(project)} />
        ))}
      </div>
    );
  };

  const tabItems = [
    {
      key: "active",
      label: adminIntl.formatMessage({
        id: "admin.workspace.organization.page.projectsSection.projectItem.active",
      }),
      children: renderProjectList(activeProjects),
    },
    {
      key: "inactive",
      label: adminIntl.formatMessage({
        id: "admin.workspace.organization.page.projectsSection.projectItem.inactive",
      }),
      children: renderProjectList(inactiveProjects),
    },
  ];

  return (
    <Section
      loading={loading}
      title={adminIntl.formatMessage({
        id: "admin.workspace.organization.page.projectsSection.projects",
      })}
      actions={
        <Button
          data-testid="projects-create-button"
          size="small"
          icon={<PlusOutlined />}
          onClick={onCreateProject}
          loading={loading}
        />
      }
    >
      <Tabs
        type="card"
        size="small"
        activeKey={activeTab}
        onChange={setActiveTab}
        items={tabItems}
      />
    </Section>
  );
}
